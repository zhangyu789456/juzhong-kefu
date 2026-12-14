/* 密钥加密与图片签名核心（v2.5.1，中危安全清仓）：
   - 落库密钥（支付 apiKey、微信/QQ 密钥、验证码 token、HTTP 工具
     authValue、授权码）以 AES-256-GCM 加密后存储，格式
     enc:v1:<iv base64url>.<密文+tag base64url>；旧明文读取时自动
     识别并由调用方迁移重写，解密失败（如主密钥丢失）返回空串，
     系统照常运行、管理员重新录入即可，不砖化。
   - 主密钥来源：.env 的 SECRET_ENCRYPTION_KEY（32 字节 base64/hex，
     或任意口令经 SHA-256 派生）；未配置时自动生成存
     data/.master-key（0600），与数据库同目录备份时须一并备份，
     丢失后已加密密钥不可恢复（需重新录入）。主密钥永不进仓库/
     日志/health/前端。
   - /blobs 图片直链签名：HMAC-SHA256（派生子密钥）绑定 key+过期
     时间，getUrl 下发签名 URL，runner 校验后才发文件；无签名/
     篡改/过期一律 404（与不存在同口径，不泄露文件是否存在）。 */
import {
  createCipheriv, createDecipheriv, createHash, createHmac,
  randomBytes, timingSafeEqual,
} from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const ENC_PREFIX = "enc:v1:";
let cachedKey: Buffer | null = null;

function masterKey(): Buffer {
  if (cachedKey) return cachedKey;
  const fromEnv = (process.env.SECRET_ENCRYPTION_KEY || "").trim();
  if (fromEnv) {
    const asB64 = /^[A-Za-z0-9+/=_-]+$/.test(fromEnv)
      ? Buffer.from(fromEnv, "base64") : Buffer.alloc(0);
    const asHex = /^[0-9a-fA-F]{64}$/.test(fromEnv)
      ? Buffer.from(fromEnv, "hex") : Buffer.alloc(0);
    cachedKey = asHex.length === 32 ? asHex
      : asB64.length === 32 ? asB64
      : createHash("sha256").update(fromEnv).digest();
    return cachedKey;
  }
  const dataDir = resolve(process.env.DATA_DIR || "./data");
  const keyFile = join(dataDir, ".master-key");
  try {
    if (existsSync(keyFile)) {
      const raw = readFileSync(keyFile, "utf8").trim();
      const buf = Buffer.from(raw, "base64");
      if (buf.length === 32) { cachedKey = buf; return cachedKey; }
    }
  } catch { /* 读不到则重新生成（旧密文将不可解，管理员重新录入） */ }
  const generated = randomBytes(32);
  try {
    mkdirSync(dirname(keyFile), { recursive: true });
    writeFileSync(keyFile, generated.toString("base64") + "\n", { mode: 0o600 });
    try { chmodSync(keyFile, 0o600); } catch { /* Windows 等平台忽略 */ }
  } catch { /* 数据目录不可写时退化为进程内密钥，重启后密钥失效需重录 */ }
  cachedKey = generated;
  return cachedKey;
}

/* v2.7.0：启动时即生成/加载主密钥（此前懒生成，全新安装在首次
   加密密钥前 data/.master-key 不存在，交付与备份指引无从落地，
   /health 也报 present:false 误导运维）。 */
export function ensureMasterKey(): void { masterKey(); }

export function isEncryptedSecret(value: string): boolean {
  return typeof value === "string" && value.startsWith(ENC_PREFIX);
}

export function encryptSecret(plain: string): string {
  if (!plain || isEncryptedSecret(plain)) return plain;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString("base64url")}.${Buffer.concat([ct, tag]).toString("base64url")}`;
}

/* 旧明文原样返回（调用方负责迁移重写）；密文解密失败返回空串。 */
export function decryptSecret(value: string): string {
  if (!value || !isEncryptedSecret(value)) return value ?? "";
  try {
    const [ivB64, bodyB64] = value.slice(ENC_PREFIX.length).split(".");
    if (!ivB64 || !bodyB64) return "";
    const iv = Buffer.from(ivB64, "base64url");
    const body = Buffer.from(bodyB64, "base64url");
    if (iv.length !== 12 || body.length <= 16) return "";
    const decipher = createDecipheriv("aes-256-gcm", masterKey(), iv);
    decipher.setAuthTag(body.subarray(body.length - 16));
    return Buffer.concat([
      decipher.update(body.subarray(0, body.length - 16)), decipher.final(),
    ]).toString("utf8");
  } catch {
    return "";
  }
}

/* ---- /blobs 签名 URL ---- */
function blobSigningKey(): Buffer {
  return createHmac("sha256", masterKey()).update("juzhong-blob-url-v1").digest();
}
export function signBlobUrl(key: string, ttlSeconds: number): string {
  const exp = Math.floor(Date.now() / 1000) + Math.max(60, ttlSeconds);
  const sig = createHmac("sha256", blobSigningKey())
    .update(`${key}\n${exp}`).digest("base64url");
  return `/blobs/${key}?exp=${exp}&sig=${sig}`;
}
export function verifyBlobSignature(
  key: string, expRaw: string | null, sigRaw: string | null,
): boolean {
  const exp = Number(expRaw);
  if (!Number.isInteger(exp) || exp <= Math.floor(Date.now() / 1000)) return false;
  if (!sigRaw) return false;
  const expected = createHmac("sha256", blobSigningKey())
    .update(`${key}\n${exp}`).digest();
  let actual: Buffer;
  try { actual = Buffer.from(sigRaw, "base64url"); } catch { return false; }
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
