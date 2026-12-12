/* LiveKit 通话接入（可选）：配置 LIVEKIT_URL/API_KEY/API_SECRET 后，
   通话媒体走 LiveKit SFU（含 TURN 中继，解决 P2P 公共 STUN 穿不透 NAT 的问题）；
   未配置时前端自动回退原 WebRTC P2P。密钥只读 .env，永不下发前端/日志。 */
import { createHmac, randomUUID } from "node:crypto";

export interface LiveKitConfig { url: string; apiKey: string; apiSecret: string }

export function liveKitConfig(env: Record<string, string | undefined> = process.env): LiveKitConfig | null {
  const url = (env.LIVEKIT_URL ?? "").trim();
  const apiKey = (env.LIVEKIT_API_KEY ?? "").trim();
  const apiSecret = (env.LIVEKIT_API_SECRET ?? "").trim();
  if (!url && !apiKey && !apiSecret) return null;
  if (!url || !apiKey || !apiSecret) {
    throw new Error("LiveKit 配置不完整：LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET 须三项全填或全不填");
  }
  if (!/^wss?:\/\//.test(url)) throw new Error("LIVEKIT_URL 须以 wss:// 开头（LiveKit Cloud 项目页的 WebSocket 地址）");
  return { url, apiKey, apiSecret };
}

const b64url = (input: string | Buffer) =>
  Buffer.from(input).toString("base64url");

/** 签发 LiveKit 参与者令牌（HS256 JWT，video grant 限定单房间、2 小时有效）。 */
export function mintLiveKitToken(
  cfg: LiveKitConfig,
  opts: { room: string; identity: string; name: string; ttlSeconds?: number },
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify({
    iss: cfg.apiKey,
    sub: opts.identity,
    name: opts.name,
    jti: randomUUID(),
    nbf: now - 5,
    exp: now + (opts.ttlSeconds ?? 7200),
    video: {
      roomJoin: true,
      room: opts.room,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
    },
  }));
  const sig = createHmac("sha256", cfg.apiSecret).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${sig}`;
}
