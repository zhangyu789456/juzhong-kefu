/**
 * APP 接入与图片文字提取的纯规则层（v2.8.9，接口先行，原创实现）。
 *
 * 现状口径（诚实标注，不冒充已接通）：
 * - 本系统不发布原生 APP SDK 包，也不直连 APNs / FCM / 厂商推送通道。
 *   APP 侧按 docs/APP-SDK与离线推送.md 用现有访客接口接入；离线推送
 *   由管理员自备的推送服务接收本系统的签名回调，再由其转发到各推送
 *   通道。未启用/未配置回调地址时不发任何请求，状态如实回
 *   disabled / not_configured。
 * - 本系统不内置 OCR 引擎。图片文字提取经管理员自备的 OCR Webhook
 *   完成；未启用/未配置时图片照常收发，提取状态如实记
 *   disabled / not_configured，绝不编造提取文字。
 * 本文件只放无 IO 的判定/组装/签名/清洗规则，网络与落库在 actions.ts。
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export type IntegrationStatus = "disabled" | "not_configured" | "configured";

/* 启用开关 + 地址两段判定：关=disabled，开了没填地址=not_configured，
   两者都填齐才算 configured（是否真能连通要实际调用才知道，不预判）。 */
export function integrationStatus(enabled: boolean, url: string): IntegrationStatus {
  if (!enabled) return "disabled";
  return url.trim() ? "configured" : "not_configured";
}

/* Webhook 地址格式：仅公网 https、无账号密码（内网解析在调用时另行
   SSRF 复检，与翻译/AI 工具同一口径）。 */
export function isHttpsWebhookUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" && !u.username && !u.password;
  } catch { return false; }
}

/* ---- 离线推送回调 ---- */

export type PushCallbackPayload = {
  version: 1;
  event: "message_created" | "push_test";
  /* 幂等键：同一条消息只生成一个 eventId，接收方按它去重 */
  eventId: string;
  conversationId: number;
  messageId: number;
  sender: "agent" | "ai" | "system";
  kind: string;
  /* 预览截断 120 字：推送通知只带摘要，全文回 APP 内拉取 */
  preview: string;
  channel: string;
  /* 商家自有用户标识（visitorStart 的 memberId），推送服务据此找设备；
     访客未带 memberId 时为空串，接收方应跳过推送 */
  memberId: string;
  visitorName: string;
  createdAt: string;
};

export function pushPreview(body: string, kind: string): string {
  if (kind === "image") return body === "[表情]" ? "[表情]" : "[图片]";
  return body.replace(/\s+/g, " ").trim().slice(0, 120);
}

export function buildPushPayload(input: {
  conversationId: number; messageId: number;
  sender: "agent" | "ai"; kind: string; body: string;
  channel: string; memberId: string; visitorName: string;
  createdAt: Date;
}): PushCallbackPayload {
  return {
    version: 1,
    event: "message_created",
    eventId: `msg-${input.messageId}`,
    conversationId: input.conversationId,
    messageId: input.messageId,
    sender: input.sender,
    kind: input.kind,
    preview: pushPreview(input.body, input.kind),
    channel: input.channel,
    memberId: input.memberId,
    visitorName: input.visitorName,
    createdAt: input.createdAt.toISOString(),
  };
}

export function buildPushTestPayload(now = new Date()): PushCallbackPayload {
  return {
    version: 1,
    event: "push_test",
    eventId: `test-${now.getTime()}`,
    conversationId: 0, messageId: 0,
    sender: "system", kind: "text",
    preview: "聚众客服离线推送回调测试",
    channel: "APP", memberId: "", visitorName: "",
    createdAt: now.toISOString(),
  };
}

/* 回调签名：HMAC-SHA256(token, "<unix秒>.<请求体原文>")，请求头
   X-Juzhong-Signature: sha256=<hex>，X-Juzhong-Timestamp: <unix秒>。
   接收方用同一 token 重算比对，并拒绝时间偏差过大的请求防重放。 */
export function signPushPayload(token: string, timestampSec: number, body: string): string {
  return createHmac("sha256", token).update(`${timestampSec}.${body}`).digest("hex");
}
export function verifyPushSignature(
  token: string, timestampSec: number, body: string, signatureHex: string,
): boolean {
  if (!token || !/^[0-9a-f]{64}$/i.test(signatureHex)) return false;
  const expected = Buffer.from(signPushPayload(token, timestampSec, body), "hex");
  const actual = Buffer.from(signatureHex, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/* ---- 图片文字提取（OCR 规则）---- */

/* 提取状态机（落 messages.ocr_status）：
   ""            非图片/旧数据，未判定
   skipped       按规则不提取（客服发的图、表情贴纸）
   disabled      OCR 未启用
   not_configured 已启用但未配置 OCR Webhook
   pending       已提交提取、等待结果
   done          提取完成（ocr_text 可为空=图中无文字，属正常结果）
   failed        调用失败/原图不可读，可由客服手动重新提取 */
export type OcrStatus = "" | "skipped" | "disabled" | "not_configured"
  | "pending" | "done" | "failed";

export function ocrInitialStatus(input: {
  sender: "visitor" | "agent"; isSticker: boolean;
  enabled: boolean; url: string;
}): Exclude<OcrStatus, "" | "done" | "failed"> {
  /* 只提取访客发的真实图片：客服截图/表情不提取，避免无谓外发图片 */
  if (input.sender !== "visitor" || input.isSticker) return "skipped";
  const st = integrationStatus(input.enabled, input.url);
  return st === "configured" ? "pending" : st;
}

/* 提取文本清洗：去控制字符、压缩空行、上限 4000 字；非字符串回 null
   表示响应不合法（调用方记 failed，不把垃圾落库）。 */
export function cleanOcrText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned.slice(0, 4000);
}
