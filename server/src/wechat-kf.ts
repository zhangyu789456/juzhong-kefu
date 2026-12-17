/* 微信客服（企业微信「微信客服」API）渠道接口层（v2.8.2，原创实现）。
   接口先行：凭据模型、状态判定、回调验签/解密、access_token 获取、
   sync_msg 拉消息与 send_msg 发消息的客户端封装都在这里；没有企业
   微信资质/凭据时状态如实为未配置，任何调用都明确报未配置，绝不
   假装已接通、绝不伪造收发成功。凭据填齐也只代表「已配置」，是否
   真连通以 testWechatKfConnection 真实换取 access_token 的结果为准，
   回调地址还须在企业微信后台完成验证。消息收发与工作台会话的打通
   （外部联系人映射、客服回复回发）是后续增量，本层不冒充已打通。
   协议口径按企业微信公开文档：回调签名为 sha1(排序后
   token/timestamp/nonce/encrypt 拼接)，消息体 AES-256-CBC 加密
   （EncodingAESKey 补 '=' 后 base64 解码得 32 字节密钥，IV 取密钥
   前 16 字节，PKCS#7 以 32 字节块填充），明文为
   随机16字节 + 4字节大端长度 + 消息 + 企业ID。 */
import { createHash, createDecipheriv, timingSafeEqual } from "node:crypto";

export type WechatKfConfig = {
  enabled: boolean;
  corpId: string;
  secret: string;
  token: string;
  encodingAesKey: string;
  openKfid: string;
};

export type WechatKfStatus = {
  status: "disabled" | "unconfigured" | "configured";
  configured: boolean;
  missing: string[];
  message: string;
};

export function wechatKfStatus(cfg: WechatKfConfig): WechatKfStatus {
  const missing: string[] = [];
  if (!cfg.corpId.trim()) missing.push("企业ID（CorpID）");
  if (!cfg.secret.trim()) missing.push("微信客服 Secret");
  if (!cfg.token.trim()) missing.push("回调 Token");
  if (!cfg.encodingAesKey.trim()) missing.push("回调 EncodingAESKey");
  if (!cfg.openKfid.trim()) missing.push("客服账号ID（open_kfid）");
  if (!cfg.enabled) {
    return {
      status: "disabled", configured: false, missing,
      message: "微信客服渠道未启用：需企业微信资质，在企业微信后台开通微信客服并填齐凭据后启用；当前不会收发微信客服消息。",
    };
  }
  if (missing.length) {
    return {
      status: "unconfigured", configured: false, missing,
      message: `微信客服渠道未配置：还缺 ${missing.join("、")}。需企业微信资质开通后填齐；当前不会收发微信客服消息。`,
    };
  }
  return {
    status: "configured", configured: true, missing: [],
    message: "微信客服凭据已填齐（尚未验证连通）：请在企业微信后台把回调地址设为本站 /wechat-kf/callback 完成验证，并用「测试连接」真实换取 access_token 确认；消息与工作台会话打通为后续增量。",
  };
}

export class WechatKfNotConfiguredError extends Error {
  status = 409;
  constructor(cfg: WechatKfConfig) {
    super(wechatKfStatus(cfg).message);
    this.name = "WechatKfNotConfiguredError";
  }
}

/* 回调签名校验：sha1 排序拼接，恒时比较防时序探测。 */
export function verifyWechatKfSignature(
  token: string, timestamp: string, nonce: string,
  encrypt: string, signature: string,
): boolean {
  if (!token || !timestamp || !nonce || !encrypt || !signature) return false;
  const joined = [token, timestamp, nonce, encrypt].sort().join("");
  const digest = createHash("sha1").update(joined).digest("hex");
  const a = Buffer.from(digest);
  const b = Buffer.from(signature.trim().toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

function aesKeyOf(encodingAesKey: string): Buffer {
  const key = Buffer.from(`${encodingAesKey.trim()}=`, "base64");
  if (key.length !== 32) throw new Error("EncodingAESKey 不合法（应为 43 位）");
  return key;
}

/* 解密回调消息体，返回明文消息与尾部企业ID（调用方应核对企业ID）。 */
export function decryptWechatKfMessage(
  encodingAesKey: string, encryptBase64: string,
): { message: string; corpId: string } {
  const key = aesKeyOf(encodingAesKey);
  const decipher = createDecipheriv("aes-256-cbc", key, key.subarray(0, 16));
  decipher.setAutoPadding(false);
  const plain = Buffer.concat([
    decipher.update(Buffer.from(encryptBase64, "base64")),
    decipher.final(),
  ]);
  // PKCS#7（32 字节块）：末字节为填充长度
  const pad = plain[plain.length - 1] ?? 0;
  if (pad < 1 || pad > 32 || pad > plain.length) throw new Error("回调消息解密失败");
  const body = plain.subarray(0, plain.length - pad);
  if (body.length < 20) throw new Error("回调消息解密失败");
  const msgLen = body.readUInt32BE(16);
  if (20 + msgLen > body.length) throw new Error("回调消息解密失败");
  return {
    message: body.subarray(20, 20 + msgLen).toString("utf8"),
    corpId: body.subarray(20 + msgLen).toString("utf8"),
  };
}

/* 回调 XML 取字段（只认 CDATA/纯文本两种公开格式，不引 XML 解析器）。 */
export function wechatKfXmlField(xml: string, field: string): string {
  const cdata = new RegExp(`<${field}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></${field}>`).exec(xml);
  if (cdata) return cdata[1] ?? "";
  const plain = new RegExp(`<${field}>([\\s\\S]*?)</${field}>`).exec(xml);
  return (plain?.[1] ?? "").trim();
}

/* ---- 企业微信 API 客户端（接口层）：未配置直接抛未配置错误，
   不发请求、不伪造结果；配置后真实调用官方接口，失败如实抛错。 ---- */
const QYAPI = "https://qyapi.weixin.qq.com/cgi-bin";
let tokenCache: { corpId: string; token: string; expiresAt: number } | null = null;

async function qyapiJson(url: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) });
  const text = await res.text();
  if (text.length > 1024 * 1024) throw new Error("企业微信接口响应过大");
  let data: Record<string, unknown>;
  try { data = JSON.parse(text) as Record<string, unknown>; }
  catch { throw new Error(`企业微信接口响应不合法（HTTP ${res.status}）`); }
  const errcode = Number(data.errcode ?? 0);
  if (errcode !== 0) {
    throw new Error(`企业微信接口报错 ${errcode}：${String(data.errmsg ?? "")}`.slice(0, 200));
  }
  return data;
}

export async function wechatKfAccessToken(cfg: WechatKfConfig): Promise<string> {
  if (!wechatKfStatus(cfg).configured) throw new WechatKfNotConfiguredError(cfg);
  if (tokenCache && tokenCache.corpId === cfg.corpId
    && tokenCache.expiresAt > Date.now() + 60000) return tokenCache.token;
  const data = await qyapiJson(
    `${QYAPI}/gettoken?corpid=${encodeURIComponent(cfg.corpId.trim())}`
    + `&corpsecret=${encodeURIComponent(cfg.secret.trim())}`);
  const token = String(data.access_token ?? "");
  if (!token) throw new Error("企业微信未返回 access_token");
  tokenCache = {
    corpId: cfg.corpId,
    token,
    expiresAt: Date.now() + Math.max(60, Number(data.expires_in ?? 7200)) * 1000,
  };
  return token;
}

/* 拉取微信客服消息（sync_msg）：cursor 为上次返回的 next_cursor，
   首次传空。返回官方原始结构，映射到工作台会话是后续增量。 */
export async function wechatKfSyncMessages(
  cfg: WechatKfConfig, cursor = "", limit = 100,
): Promise<Record<string, unknown>> {
  const token = await wechatKfAccessToken(cfg);
  return qyapiJson(`${QYAPI}/kf/sync_msg?access_token=${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      cursor, token: "", limit: Math.max(1, Math.min(1000, limit)),
      voice_format: 0, open_kfid: cfg.openKfid.trim(),
    }),
  });
}

/* 发送微信客服文本消息（send_msg）：touser 为外部联系人 ID。 */
export async function wechatKfSendText(
  cfg: WechatKfConfig, touser: string, content: string,
): Promise<Record<string, unknown>> {
  const token = await wechatKfAccessToken(cfg);
  return qyapiJson(`${QYAPI}/kf/send_msg?access_token=${encodeURIComponent(token)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      touser, open_kfid: cfg.openKfid.trim(), msgtype: "text",
      text: { content: content.slice(0, 2048) },
    }),
  });
}
