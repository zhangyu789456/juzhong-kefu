/**
 * 聚众客服独立部署版 —— 前端本地 SDK（原创实现，替代托管平台运行时）。
 *
 * - createActionClient：把 api.xxx(args) 变成 POST ./actions {action, args}，
 *   服务端返回 {data} 或 {error}；类型直接来自 server/src/actions.ts。
 * - spaceQueryClient：React Query 客户端（轮询间隔由各查询自己声明）。
 * - fileToBase64：文件转 base64（头像/图片上传）。
 * - actionFields：给表单控件生成 name 属性的深层代理，
 *   如 {...FIELDS.login.account} 展开为 {name: "login.account"}。
 */
import { QueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import type { ActionDef } from "../../server/src/sdk";

export const spaceQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: true,
    },
  },
});

type ClientOf<T> = {
  [K in keyof T]: T[K] extends ActionDef<infer Req, infer Res>
    ? (args: z.input<Req>) => Promise<z.infer<Res>>
    : never;
};

export type ApiRequest<T, K extends keyof T> = T[K] extends (args: infer A) => unknown ? A : never;
export type ApiResponse<T, K extends keyof T> = T[K] extends (...args: any[]) => Promise<infer R> ? R : never;

/* 长动作：含 AI/外部渠道调用、批量落库、导出对账或大文件上传，
   服务端动作超时默认 60 秒（含排队），前端 30 秒先掐断会误报失败、
   诱发重复提交（导入/打款/导出）。与服务端 ACTION_TIMEOUT_MS 对齐给 65 秒。 */
const LONG_ACTIONS = new Set([
  "visitorSend", "suggestReply", "polishReply", "getAiInsights",
  "previewKnowledgeImport", "previewKnowledgeFileImport",
  "confirmKnowledgeFileImport", "undoKnowledgeImport",
  "exportKnowledgeCsv", "importKnowledgeCsv", // v3.2.8 整库导出/导回批量落库
  "exportTicketsCsv", "importTicketsCsv", // v3.3.6 工单整份导出/导回
  "exportCustomersCsv", "importCustomersCsv", // v3.3.7 客户名单导出/档案导回
  "executeMacro", "batchUpdateConversations", "batchUpdateTickets", // v4.2.5 工单批量处理
  "exportConversationTranscript", // v4.2.6 单会话完整记录导出（上限 5000 条）
  "exportSettingsBundle", "importSettingsBundle", // v4.3.1 设置迁移包导出/导入
  "mergeConversations", // v4.3.2 重复会话合并批量迁移
  "exportAuditLogsCsv", // v4.3.3 审计日志导出上限 5000 条
  "exportAgentPerformanceCsv", // v4.3.4 客服绩效明细导出
  "listTagUsage", "renameTag", "deleteTag", // v4.2.8 标签治理全量扫描/批量连带
  "testHttpTool",
  "checkUpdate", "applyUpdate", "runQaSampling",
  "exportLedgerCsv", "exportQualityReportCsv", "reconcileFunds",
  "executeAfterSalePayout", "executeTransferPayout",
  "sendVerificationCode", "sendImageMessage", "sendFileMessage",
  "sendVoiceMessage", "loadDemo",
  "uploadTicketAttachment", // v4.5.1 工单附件大文件上传
  "extractImageText", "testPushCallback", // v2.8.9 外部 Webhook 调用
]);

export function createActionClient<T extends Record<string, ActionDef<any, any>>>(): ClientOf<T> {
  return new Proxy({} as ClientOf<T>, {
    get(_target, prop) {
      if (typeof prop !== "string") return undefined;
      return async (args: Record<string, unknown> = {}) => {
        let res: Response;
        try {
          res = await fetch("./actions", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: prop, args }),
            /* v2.7.10：含 AI/工具调用的动作服务端最长跑 60 秒
               （ACTION_TIMEOUT_MS 默认值），前端 30 秒先掐断会让
               访客以为没发出去重发、客服看到假失败；长动作给
               65 秒，其余仍 30 秒快失败。 */
            signal: AbortSignal.timeout(
              LONG_ACTIONS.has(prop) ? 65000 : 30000),
          });
        } catch (e) {
          /* 超时不等于失败：服务端可能已落库生效。文案明示先确认再重试，
             避免导入/打款/发送类动作被盲目重发造成重复副作用。 */
          if (e instanceof DOMException && e.name === "TimeoutError") throw new Error("请求超时未确认结果，可能已生效，请先刷新确认再重试");
          throw new Error("网络连接失败，请检查网络后重试");
        }
        let body: { data?: unknown; error?: string } = {};
        try {
          body = (await res.json()) as { data?: unknown; error?: string };
        } catch {
          throw new Error(`服务响应异常（HTTP ${res.status}）`);
        }
        if (!res.ok || body.error) {
          throw new Error(body.error || `请求失败（HTTP ${res.status}）`);
        }
        return body.data;
      };
    },
  });
}

export async function fileToBase64(file: File): Promise<{ dataBase64: string; mimeType: string }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return { dataBase64: btoa(bin), mimeType: file.type || "application/octet-stream" };
}

/**
 * 表单字段名代理：任意深度的属性访问都返回一个可展开的 {name} 对象，
 * 同时还能继续往下取嵌套字段。类型上放宽为 any，运行时行为如上所述。
 */
export function actionFields<T = unknown>(_typeHint?: T): any {
  const make = (path: string): any =>
    new Proxy(
      { name: path },
      {
        get(target, prop) {
          if (prop === "name") return target.name;
          if (typeof prop !== "string") return undefined;
          return make(path ? `${path}.${prop}` : prop);
        },
        ownKeys() {
          return ["name"];
        },
        getOwnPropertyDescriptor(target, prop) {
          if (prop === "name") {
            return { enumerable: true, configurable: true, value: target.name };
          }
          return undefined;
        },
      },
    );
  return make("");
}
