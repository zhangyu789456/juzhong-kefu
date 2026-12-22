/**
 * 聚众客服独立部署版 —— 本地动作 SDK（原创实现，替代托管平台运行时）。
 *
 * 提供与业务代码约定一致的最小接口：
 * - defineAction：声明一个接口（请求/响应 zod 校验 + handler）
 * - Ctx：handler 的运行上下文（数据库、文件存储、大模型、特权契约执行）
 * - definePrivilegedContracts / definePrivilegedHandlers：宿主能力契约
 *   （在线更新等需要文件系统/子进程的操作，见 privileged.ts）
 *
 * 实际的 HTTP 分发、SQLite、文件存储与大模型适配在 runner.ts 里注入。
 */
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { z } from "zod";

export { z };

/** 文件存储（头像、聊天图片）：独立部署时落在 data/blobs/ 本地文件。 */
export interface BlobStore {
  put(key: string, data: Uint8Array | ArrayBuffer | string, options?: { contentType?: string }): Promise<void>;
  getUrl(key: string): Promise<string>;
  /* 读回原文件字节（v2.8.9 图片文字提取重试用）；不存在回 null */
  get(key: string): Promise<Uint8Array | null>;
  delete(key: string): Promise<void>;
}

/** 大模型推理：独立部署时走可配置的 OpenAI 兼容接口，未配置时抛错，业务层自动降级。 */
export interface Inference {
  complete<S extends z.ZodType>(prompt: string, options: { schema: S }): Promise<z.infer<S>>;
}

/** 特权契约描述符：name 为契约名，request/response 为校验 schema。 */
export interface PrivilegedContract<Req extends z.ZodType = z.ZodType, Res extends z.ZodType = z.ZodType> {
  name: string;
  request: Req;
  response: Res;
  timeoutMs?: number;
}

export interface Ctx {
  /** Drizzle 数据库句柄（bun:sqlite）。泛型参数为 schema 模块，仅作类型提示。 */
  db<T extends Record<string, unknown> = Record<string, unknown>>(): BunSQLiteDatabase<T>;
  blobs: BlobStore;
  inference: Inference;
  /** 当前请求域名（Host 头），授权域名绑定校验用；无则为空。 */
  requestHost?: string;
  /** 当前请求来源 IP（runner 按可信代理口径识别，v4.4.3
      客服登录 IP 白名单保存校验与当前 IP 展示用）；无则为空。 */
  requestIp?: string;
  /** 当前请求 User-Agent（v4.9.2 登录会话记账用，截断后落
      sessions.user_agent 供本人辨认登录设备）；无则为空。 */
  requestUserAgent?: string;
  /** 独立部署无跨客户端推送通道，前端靠轮询刷新；保留为空操作。 */
  invalidateQueries(): void;
  /** 执行本动作声明过的特权契约（未声明的契约会被拒绝）。 */
  executePrivileged<Req extends z.ZodType, Res extends z.ZodType>(
    contract: PrivilegedContract<Req, Res>,
    args: z.infer<Req>,
  ): Promise<z.infer<Res>>;
}

export interface ActionDef<Req extends z.ZodType = z.ZodType, Res extends z.ZodType = z.ZodType> {
  description?: string;
  request: Req;
  response: Res;
  privileged?: readonly PrivilegedContract<any, any>[];
  handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>> | z.infer<Res>;
}

export type ActionsModule = Record<string, ActionDef<any, any>>;

export function defineAction<Req extends z.ZodType, Res extends z.ZodType>(
  def: ActionDef<Req, Res>,
): ActionDef<Req, Res> {
  return def;
}

/** 把 { 契约名: {request, response, timeoutMs} } 变成带 name 的描述符表。 */
export function definePrivilegedContracts<
  T extends Record<string, { request: z.ZodType; response: z.ZodType; timeoutMs?: number }>,
>(contracts: T): { [K in keyof T]: PrivilegedContract<T[K]["request"], T[K]["response"]> } {
  const out: Record<string, PrivilegedContract> = {};
  for (const [name, c] of Object.entries(contracts)) {
    out[name] = { name, request: c.request, response: c.response, timeoutMs: c.timeoutMs };
  }
  return out as { [K in keyof T]: PrivilegedContract<T[K]["request"], T[K]["response"]> };
}

export interface PrivilegedHandlerEntry {
  contract: PrivilegedContract;
  handler: (args: any) => Promise<unknown> | unknown;
}

/** 把契约表与实现函数配对，供 runner 按契约名分发。 */
export function definePrivilegedHandlers(
  contracts: Record<string, PrivilegedContract>,
  handlers: Record<string, (args: any) => Promise<unknown> | unknown>,
): { entries: PrivilegedHandlerEntry[] } {
  const entries: PrivilegedHandlerEntry[] = [];
  for (const [name, handler] of Object.entries(handlers)) {
    const contract = contracts[name];
    if (!contract) throw new Error(`特权处理函数 ${name} 没有对应的契约声明`);
    entries.push({ contract, handler });
  }
  return { entries };
}

/**
 * 生成 ctx.executePrivileged：只允许调用本动作在 privileged 里声明过的契约，
 * 请求与响应都过 zod 校验，传输层由 runner 提供（同进程直调 handler）。
 */
export function createPrivilegedExecutor(
  declared: readonly PrivilegedContract[] | undefined,
  transport: (contract: PrivilegedContract, args: unknown) => Promise<unknown>,
): Pick<Ctx, "executePrivileged"> {
  const allowed = new Set((declared ?? []).map((c) => c.name));
  return {
    async executePrivileged(contract, args) {
      if (!allowed.has(contract.name)) {
        throw new Error(`动作未声明特权契约: ${contract.name}`);
      }
      const parsedArgs = contract.request.parse(args);
      const result = await transport(contract, parsedArgs);
      return contract.response.parse(result);
    },
  };
}
