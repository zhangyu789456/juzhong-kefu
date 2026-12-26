/**
 * 聚众客服 —— 独立部署运行器（standalone runner）
 *
 * 把服务端动作（actions.ts）+ 特权宿主能力（privileged.ts）+ 前端静态产物
 * 跑在自己的服务器上，不依赖任何托管平台。构建时与业务代码一起打包为
 * 仓库根目录的 server.bundle.mjs（见 package.json 的 build:server）。
 *
 * 对外接口：
 *   GET  /            -> 前端页面（public/index.html）
 *   GET  /assets/*    -> 前端静态资源
 *   POST /actions     -> {action, args} / {data} | {error}
 *   GET  /blobs/<key>?exp&sig -> 上传的头像/图片（签名 URL，无签名/过期 404）
 *   GET  /health      -> {ok, version, ...}（含 DB/磁盘/备份细项，ok/version 兼容旧探活）
 *   POST /events/ticket -> 用 x-session-token/x-visitor-token 请求头换
 *                          60 秒一次性 SSE 订阅票（长期令牌不进 URL）
 *   GET  /events?ticket= -> SSE 变更通知（可选，SSE_ENABLED=true 才开启，
 *                          默认关；票一次性，断线须换新票重连）
 *   GET  /open-api/v1/tickets|conversations|stats -> 开放 API 只读同步
 *                          （x-api-key 头鉴权，管理员在设置页创建密钥）
 *   GET  /embed.js    -> 一行嵌入 SDK（客户站点 script 引入，悬浮按钮+iframe 聊天窗）
 *   GET  /?juzhong-embed=1 -> 嵌入访客窗（可被客户站点 iframe，其余页面仍禁止被嵌）
 *
 * 环境变量（见 .env.example，Bun 会自动读取工作目录下的 .env）：
 *   PORT / HOST / DATA_DIR / MIGRATIONS_DIR / PUBLIC_DIR
 *   LLM_BASE_URL / LLM_API_KEY / LLM_MODEL / LLM_TIMEOUT_MS
 *   LLM_DAILY_LIMIT / LLM_PER_MINUTE_LIMIT / LLM_MAX_CONCURRENT（AI 配额，0=不限）
 *   SECRET_ENCRYPTION_KEY（落库密钥主密钥，缺省自动生成 data/.master-key）
 *   BLOB_SIGNED_URL_TTL_SEC（图片签名 URL 有效期秒，默认 7 天）
 *   RATE_LIMIT_*_PER_MIN   请求限流（0=关闭该类）
 *   ACTION_TIMEOUT_MS      单个动作超时（默认 60000，含排队等待）
 *   BODY_READ_TIMEOUT_MS   请求体读取超时（默认 30000，防慢客户端楔死）
 *   SOCKET_IDLE_TIMEOUT_SEC 连接空闲超时秒（默认 60，SSE 心跳 15 秒保活）
 *   BACKUP_ENABLED / BACKUP_INTERVAL_HOURS / BACKUP_KEEP / BACKUP_BLOBS
 *   BACKUP_S3_*         备份异地同步到 S3 兼容对象存储（可选，未配置只本地备份）
 *   SSE_ENABLED            SSE 实时通知开关（默认 false，轮询照常兜底）
 *   TRUST_PROXY            信任 X-Forwarded-For 取真实 IP（本机 Nginx 反代时自动信任）
 *   STAFF_IP_ALLOWLIST_DISABLED  临时停用客服登录 IP 白名单（锁死自救，默认关）
 *   LOG_FORMAT             json（默认，结构化）| text
 * 配置不合法时启动直接报错退出并指明哪一项，不带病运行。
 */
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { z } from "zod";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  chmodSync, closeSync, createReadStream, createWriteStream,
  existsSync, fsyncSync, openSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  statfsSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { createGzip, createGunzip } from "node:zlib";
import {
  Actions, drainSearchIndexDb, handleInboundEmail, runRetentionCleanup,
} from "./actions";
import { updateHandlers } from "./privileged";
import { createPrivilegedExecutor, type Ctx, type PrivilegedContract } from "./sdk";
import { CURRENT_VERSION } from "./update-core";
import { embedScript, sanitizeEmbedDefaults } from "./embed";
import {
  decryptSecret, ensureMasterKey, signBlobUrl, verifyBlobSignature,
} from "./secret-core";
import {
  decryptWechatKfMessage, verifyWechatKfSignature, wechatKfStatus,
  wechatKfXmlField, type WechatKfConfig,
} from "./wechat-kf";
import { ipMatchesAllowlist } from "./ip-allowlist";

// ---------- 配置校验（启动时一次性校验，报错清晰、直接退出） ----------
const configErrors: string[] = [];
function envInt(name: string, dflt: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return dflt;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    configErrors.push(`${name}=${raw} 不合法，应为 ${min}–${max} 的整数`);
    return dflt;
  }
  return n;
}
function envBool(name: string, dflt: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return dflt;
  if (/^(1|true|yes|on)$/i.test(raw.trim())) return true;
  if (/^(0|false|no|off)$/i.test(raw.trim())) return false;
  configErrors.push(`${name}=${raw} 不合法，应为 true/false`);
  return dflt;
}
const VERSION = CURRENT_VERSION;
ensureMasterKey(); // v2.7.0 启动即落主密钥，备份/恢复指引始终成立
const PORT = envInt("PORT", 3000, 1, 65535);
const HOST = process.env.HOST || "0.0.0.0";
const DATA_DIR = resolve(process.env.DATA_DIR || "./data");
const DB_PATH = join(DATA_DIR, "juzhong.db");
const BLOBS_DIR = join(DATA_DIR, "blobs");
const MIGRATIONS_DIR = resolve(process.env.MIGRATIONS_DIR || "./migrations");
const PUBLIC_DIR = resolve(process.env.PUBLIC_DIR || "./public");
const LLM_BASE_URL = (process.env.LLM_BASE_URL || "").replace(/\/$/, "");
const LLM_API_KEY = process.env.LLM_API_KEY || "";
const LLM_MODEL = process.env.LLM_MODEL || "";
const LLM_TIMEOUT_MS = envInt("LLM_TIMEOUT_MS", 30000, 1000, 600000);
/* v2.5.1 AI 配额：此前大模型调用无上限，访客刷消息即可无上限烧
   额度。默认每日 5000 次（落库计数，重启不清零）、每分钟 120 次、
   并发 8；0 = 该项不限（管理员明确关闭才无上限）。超限抛错，
   业务层既有降级（知识库匹配/转人工/原样返回）自动接管。 */
const LLM_DAILY_LIMIT = envInt("LLM_DAILY_LIMIT", 5000, 0, 10000000);
const LLM_PER_MINUTE_LIMIT = envInt("LLM_PER_MINUTE_LIMIT", 120, 0, 100000);
const LLM_MAX_CONCURRENT = envInt("LLM_MAX_CONCURRENT", 8, 0, 1000);
const BLOB_SIGNED_URL_TTL_SEC = envInt("BLOB_SIGNED_URL_TTL_SEC", 604800, 60, 31536000);
const ACTION_TIMEOUT_MS = envInt("ACTION_TIMEOUT_MS", 60000, 1000, 600000);
/* 慢客户端防护（v2.2.0 超时专项）：请求体 trickle 上传、连接空闲
   不发不收都会长期占 socket 与内存。请求体读取设总时限，连接设
   空闲时限（Bun idleTimeout 上限 255 秒）；SSE 心跳 15 秒一发，
   正常订阅不会被空闲超时误杀。 */
const BODY_READ_TIMEOUT_MS = envInt("BODY_READ_TIMEOUT_MS", 30000, 1000, 300000);
const SOCKET_IDLE_TIMEOUT_SEC = envInt("SOCKET_IDLE_TIMEOUT_SEC", 60, 5, 255);
const RATE_GENERAL = envInt("RATE_LIMIT_GENERAL_PER_MIN", 3000, 0, 1000000);
const RATE_AUTH = envInt("RATE_LIMIT_AUTH_PER_MIN", 30, 0, 1000000); // v2.7.3 收紧
const RATE_VISITOR = envInt("RATE_LIMIT_VISITOR_PER_MIN", 3000, 0, 1000000);
const RATE_VISITOR_SENSITIVE = envInt("RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN", 30, 0, 1000000); // v2.7.3 建会话防刷收紧
const RATE_OPEN_API = envInt("RATE_LIMIT_OPEN_API_PER_MIN", 600, 0, 1000000); // v4.5.2 开放 API 按密钥限流
const BACKUP_ENABLED = envBool("BACKUP_ENABLED", true);
const BACKUP_INTERVAL_HOURS = envInt("BACKUP_INTERVAL_HOURS", 24, 1, 24 * 30);
const BACKUP_KEEP = envInt("BACKUP_KEEP", 7, 1, 365);
/* v2.0.0：备份默认包含上传文件 blobs（打成 .tar.gz 与数据库备份同
   时间戳配对，本地保留与 S3 异地同步都包含）；BACKUP_BLOBS=false
   可关（只备数据库，恢复后头像/聊天图片会缺失）。 */
const BACKUP_BLOBS = envBool("BACKUP_BLOBS", true);
/* v1.9.0 备份异地同步：S3 兼容对象存储（AWS S3 / MinIO / 阿里云 OSS /
   腾讯云 COS 等）。endpoint/bucket/accessKey/secretKey 四项全填才启用，
   全不填如实关闭（只本地备份），填一半启动报错指明缺哪项。密钥只从
   .env 读，绝不进日志/health/仓库。签名为自研 SigV4，不引 SDK。 */
const BACKUP_S3_ENDPOINT = (process.env.BACKUP_S3_ENDPOINT || "").replace(/\/$/, "");
const BACKUP_S3_BUCKET = (process.env.BACKUP_S3_BUCKET || "").trim();
const BACKUP_S3_ACCESS_KEY_ID = (process.env.BACKUP_S3_ACCESS_KEY_ID || "").trim();
const BACKUP_S3_SECRET_ACCESS_KEY = process.env.BACKUP_S3_SECRET_ACCESS_KEY || "";
const BACKUP_S3_PREFIX = (process.env.BACKUP_S3_PREFIX || "juzhong-kefu/backups/")
  .replace(/^\/+/, "");
const BACKUP_S3_REGION = (process.env.BACKUP_S3_REGION || "us-east-1").trim();
const BACKUP_S3_PATH_STYLE = envBool("BACKUP_S3_PATH_STYLE", true);
const BACKUP_S3_RETRIES = envInt("BACKUP_S3_RETRIES", 3, 1, 10);
const BACKUP_S3_RETRY_DELAY_MS = envInt("BACKUP_S3_RETRY_DELAY_MS", 5000, 0, 60000);
const BACKUP_S3_TIMEOUT_MS = envInt("BACKUP_S3_TIMEOUT_MS", 120000, 1000, 3600000);
const s3Parts: [string, string][] = [
  ["BACKUP_S3_ENDPOINT", BACKUP_S3_ENDPOINT],
  ["BACKUP_S3_BUCKET", BACKUP_S3_BUCKET],
  ["BACKUP_S3_ACCESS_KEY_ID", BACKUP_S3_ACCESS_KEY_ID],
  ["BACKUP_S3_SECRET_ACCESS_KEY", BACKUP_S3_SECRET_ACCESS_KEY],
];
const s3Filled = s3Parts.filter(([, v]) => v).length;
const BACKUP_S3_CONFIGURED = s3Filled === s3Parts.length;
if (s3Filled > 0 && !BACKUP_S3_CONFIGURED) {
  configErrors.push(
    `备份异地同步配置不完整：缺少 ${s3Parts.filter(([, v]) => !v).map(([k]) => k).join(" / ")}`
    + "（四项全填启用异地同步，全部留空只本地备份）");
}
if (BACKUP_S3_ENDPOINT && !/^https?:\/\//.test(BACKUP_S3_ENDPOINT)) {
  configErrors.push("BACKUP_S3_ENDPOINT 不合法，应以 http:// 或 https:// 开头");
}
if (BACKUP_S3_BUCKET && /[\s/]/.test(BACKUP_S3_BUCKET)) {
  configErrors.push("BACKUP_S3_BUCKET 不合法，应为存储桶名称（不含空格和斜杠）");
}
const SSE_ENABLED = envBool("SSE_ENABLED", false);
const TRUST_PROXY = envBool("TRUST_PROXY", false);
/* v4.4.3 客服登录 IP 白名单锁死自救：办公室出口 IP 变更
   把全员锁在门外时，运维在服务器 .env 设
   STAFF_IP_ALLOWLIST_DISABLED=true 重启即可临时停用白
   名单登录改名单，改完务必移除该项恢复拦截。默认关。 */
const STAFF_IP_ALLOWLIST_DISABLED = envBool("STAFF_IP_ALLOWLIST_DISABLED", false);
const LOG_FORMAT = (process.env.LOG_FORMAT || "json").toLowerCase();
if (!["json", "text"].includes(LOG_FORMAT)) configErrors.push(`LOG_FORMAT=${LOG_FORMAT} 不合法，应为 json 或 text`);
if (LLM_BASE_URL && !/^https?:\/\//.test(LLM_BASE_URL)) {
  configErrors.push(`LLM_BASE_URL=${LLM_BASE_URL} 不合法，应以 http:// 或 https:// 开头`);
}
const llmPartial = [LLM_BASE_URL, LLM_API_KEY, LLM_MODEL].filter(Boolean).length;
if (llmPartial > 0 && llmPartial < 3) {
  configErrors.push("大模型配置不完整：LLM_BASE_URL / LLM_API_KEY / LLM_MODEL 需同时填写，或全部留空（留空时 AI 降级为知识库关键词匹配）");
}
const MAX_BODY_BYTES = 10 * 1024 * 1024; // 头像/图片 base64 上限约 3MB，留足余量
if (configErrors.length) {
  for (const e of configErrors) console.error(`[配置错误] ${e}`);
  console.error("请修正 .env 后重新启动（参考 .env.example）。");
  process.exit(1);
}

// ---------- 结构化日志（JSON 行，方便 PM2/日志系统采集；LOG_FORMAT=text 切回人读） ----------
/* 日志脱敏：错误信息里可能带上游 URL 参数、签名或密钥（支付/更新/
   对象存储等），落日志与 /health 前统一打码，绝不记录明文密钥。 */
function redactSecrets(text: string): string {
  return text
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1***")
    .replace(/((?:api[_-]?key|secret|password|passwd|token|signature|authorization|access[_-]?key(?:[_-]?id)?)\s*[:=]\s*)[^\s&,;"']+/gi, "$1***")
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, "***")
    .replace(/(AWS4-HMAC-SHA256\s+Credential=)[^,\s]+/gi, "$1***");
}
function log(level: "info" | "warn" | "error", msg: string, fields?: Record<string, unknown>) {
  const safeFields = fields
    ? Object.fromEntries(Object.entries(fields).map(([k, v]) =>
      [k, typeof v === "string" ? redactSecrets(v) : v]))
    : undefined;
  if (LOG_FORMAT === "text") {
    console.log(`[juzhong ${new Date().toISOString()}] ${level} ${redactSecrets(msg)}`, safeFields ?? "");
  } else {
    console.log(JSON.stringify({
      ts: new Date().toISOString(), level, msg: redactSecrets(msg), ...safeFields,
    }));
  }
}

// ---------- 数据目录与数据库初始化（迁移启动时自动跑，幂等） ----------
mkdirSync(DATA_DIR, { recursive: true });
mkdirSync(BLOBS_DIR, { recursive: true });

const sqlite = new Database(DB_PATH);
/* v1.8.0 SQLite 调优：WAL + synchronous=NORMAL（WAL 下断电不丢已提交事务，
   仅极端断电可能丢最后数秒未 checkpoint 的事务；原 FULL 每写一次 fsync，
   轮询路径的每次写都要等磁盘，是单请求几十毫秒的主要来源）。
   cache/temp/mmap 提升读性能；busy_timeout 防并发写直接报错。 */
sqlite.exec("PRAGMA journal_mode=WAL;");
sqlite.exec("PRAGMA synchronous=NORMAL;");
sqlite.exec("PRAGMA busy_timeout=5000;");
sqlite.exec("PRAGMA cache_size=-64000;");
sqlite.exec("PRAGMA temp_store=MEMORY;");
sqlite.exec("PRAGMA mmap_size=268435456;");
sqlite.exec(
  "CREATE TABLE IF NOT EXISTS __migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL);",
);
const applied = new Set<string>(
  (sqlite.query("SELECT name FROM __migrations").all() as { name: string }[]).map((r) => r.name),
);
if (!existsSync(MIGRATIONS_DIR)) {
  log("error", "迁移目录不存在，请先 bun run build", { dir: MIGRATIONS_DIR }); process.exit(1);
} else {
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort()) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
    let failed = false;
    /* v1.8.0：每个迁移文件在一个事务里执行——要么全成要么全回滚，
       不再出现半应用后重试又撞「列已存在」的死局；同时大幅减少 fsync。 */
    sqlite.exec("BEGIN");
    try {
      for (const stmt of sql.split("--> statement-breakpoint")) {
        const s = stmt.trim();
        if (!s) continue;
        try {
          sqlite.exec(s);
        } catch (e) {
          // DROP TABLE 在全新库上会报错（表本就不存在），忽略；
          // 其他语句失败则整文件回滚，下次启动重试
          if (/^\s*DROP\s+TABLE/i.test(s)) {
            log("info", "迁移忽略不存在的 DROP TABLE", { file, stmt: s.slice(0, 40) });
          } else {
            failed = true;
            log("error", "迁移语句失败，整文件回滚", { file, error: (e as Error).message, stmt: s.slice(0, 120) });
            break;
          }
        }
      }
      if (!failed) {
        sqlite.query("INSERT INTO __migrations (name, applied_at) VALUES (?, ?)").run(file, Date.now());
        sqlite.exec("COMMIT");
        log("info", "已应用迁移", { file });
      } else {
        sqlite.exec("ROLLBACK");
        log("error", "迁移未完全成功，拒绝启动", { file }); process.exit(1);
      }
    } catch (e) {
      try { sqlite.exec("ROLLBACK"); } catch { /* 已回滚 */ }
      /* v2.7.10：迁移事务异常（COMMIT/登记失败等）此前只记日志
         继续启动，服务跑在半迁移的表结构上，后续动作随机报错且
         难排查；与语句失败同口径拒绝启动，修好后重启重试。 */
      log("error", "迁移事务异常，拒绝启动", { file, error: (e as Error).message });
      process.exit(1);
    }
  }
}
const db: any = drizzle(sqlite);

/* v1.9.0 全文检索索引维护：启动后后台分批排空 search_dirty（历史回填，
   每批 2000 条、批间隔 50ms 不堵请求），之后每 30 秒排空增量；
   searchAll 动作查询前也会排空，保证新写入立即可搜。 */
{
  let indexedTotal = 0;
  const drainStep = () => {
    try {
      const n = drainSearchIndexDb(db, 2000);
      indexedTotal += n;
      if (n >= 2000) { setTimeout(drainStep, 50).unref?.(); return; }
      if (indexedTotal > 0) {
        log("info", "全文检索索引已更新", { indexed: indexedTotal });
        indexedTotal = 0;
      }
    } catch (e) {
      log("warn", "全文检索索引排空失败（搜索仍可查已有索引）",
        { error: (e as Error).message });
    }
  };
  setTimeout(drainStep, 1000).unref?.();
  // 增量排空同样分批连排到空（大批量导入后不积压），30 秒一轮
  setInterval(() => { drainStep(); }, 30000).unref?.();
}

// ---------- 文件存储（本地文件系统，替代托管平台 blob 服务） ----------
const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  /* v4.5.3 语音消息内联播放：音频扩展名按音频类型下发
     （不加 attachment），CSP sandbox+nosniff 仍在，
     签名校验不变；其余非图片文件恒附件下载。 */
  ".webm": "audio/webm",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};
function safeBlobPath(key: string): string {
  if (!key || key.includes("..") || key.startsWith("/") || key.includes("\\")
    || key.includes("\0")) {
    throw new Error("非法的 blob key");
  }
  const full = resolve(join(BLOBS_DIR, ...key.split("/")));
  if (full !== BLOBS_DIR && !full.startsWith(BLOBS_DIR + sep)) {
    throw new Error("非法的 blob key");
  }
  return full;
}
const blobs: Ctx["blobs"] = {
  async put(key, data, options) {
    const file = safeBlobPath(key);
    mkdirSync(dirname(file), { recursive: true });
    const buf = typeof data === "string" ? Buffer.from(data) : Buffer.from(data as ArrayBuffer);
    /* v2.7.7 原子发布：先写同目录临时文件+fsync 再 rename，崩溃/断电
       或并发同 key 写入不再留下半截图片被签名 URL 正常下发。 */
    const tmp = `${file}.tmp-${randomBytes(6).toString("hex")}`;
    try {
      const fd = openSync(tmp, "w", 0o600);
      try { writeFileSync(fd, buf); fsyncSync(fd); } finally { closeSync(fd); }
      renameSync(tmp, file);
    } catch (e) {
      try { rmSync(tmp, { force: true }); } catch { /* 清理失败忽略 */ }
      throw e;
    }
    writeFileSync(
      file + ".meta.json",
      JSON.stringify({
        contentType: options?.contentType || MIME_BY_EXT[extname(key).toLowerCase()] || "application/octet-stream",
        size: buf.length,
        createdAtMs: Date.now(),
      }),
    );
  },
  async getUrl(key) {
    return signBlobUrl(key, BLOB_SIGNED_URL_TTL_SEC);
  },
  async get(key) {
    try { return new Uint8Array(readFileSync(safeBlobPath(key))); }
    catch { return null; }
  },
  async delete(key) {
    rmSync(safeBlobPath(key), { force: true });
    rmSync(safeBlobPath(key) + ".meta.json", { force: true });
  },
};

// ---------- 大模型推理（OpenAI 兼容接口；未配置时抛错，业务代码自动降级） ----------
function extractJson(text: string): unknown {
  const t = text.trim();
  try {
    return JSON.parse(t);
  } catch {
    const start = t.search(/[{[]/);
    if (start < 0) throw new Error("大模型未返回 JSON");
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < t.length; i++) {
      const c = t[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === "{" || c === "[") depth++;
      else if (c === "}" || c === "]") {
        depth--;
        if (depth === 0) return JSON.parse(t.slice(start, i + 1));
      }
    }
    throw new Error("大模型返回的 JSON 不完整");
  }
}
/* AI 配额计数：每日次数落 ai_usage 表（迁移 0028）原子递增，
   先占额再调用（失败也计数，防失败重试刷额度）；分钟窗口与并发
   为进程内计数。超限抛错走业务降级，不伪造 AI 回复。 */
let llmInFlight = 0;
let llmMinuteWindow = 0;
let llmMinuteCount = 0;
function aiUsageToday(): number {
  try {
    const day = new Date().toISOString().slice(0, 10);
    const row = sqlite.query("SELECT calls FROM ai_usage WHERE day = ?")
      .get(day) as { calls: number } | null;
    return row?.calls ?? 0;
  } catch { return 0; }
}
function reserveAiQuota(): void {
  if (LLM_MAX_CONCURRENT > 0 && llmInFlight >= LLM_MAX_CONCURRENT) {
    throw new Error("AI 调用并发已达上限，已降级处理");
  }
  const minute = Math.floor(Date.now() / 60000);
  if (minute !== llmMinuteWindow) { llmMinuteWindow = minute; llmMinuteCount = 0; }
  if (LLM_PER_MINUTE_LIMIT > 0 && llmMinuteCount >= LLM_PER_MINUTE_LIMIT) {
    throw new Error("AI 调用每分钟配额已用完，已降级处理");
  }
  if (LLM_DAILY_LIMIT > 0) {
    const day = new Date().toISOString().slice(0, 10);
    let reserved = true;
    try {
      // 条件递增：已达上限时不递增、不返回行，计数不虚增
      const row = sqlite.query(
        `INSERT INTO ai_usage (day, calls) VALUES (?, 1)
         ON CONFLICT(day) DO UPDATE SET calls = calls + 1
         WHERE ai_usage.calls < ?
         RETURNING calls`).get(day, LLM_DAILY_LIMIT) as { calls: number } | null;
      reserved = row != null;
    } catch { /* 表未迁移时不阻断 AI（分钟/并发配额仍生效） */ }
    if (!reserved) {
      throw new Error("AI 今日配额已用完，已降级为知识库匹配/转人工");
    }
  }
  llmMinuteCount++;
}
/* AI 额度余额（v2.8.5，迁移 0035）：/health 细项只报模式/余额/
   累计用量，流水与发放走动作层。表未迁移时回 null 不阻断。 */
function aiQuotaHealth(): { mode: string; balance: number; totalGranted: number; totalUsed: number } | null {
  try {
    const row = sqlite.query(
      "SELECT mode, balance, total_granted AS totalGranted, total_used AS totalUsed FROM ai_quota_account WHERE id = 1")
      .get() as { mode: string; balance: number; totalGranted: number; totalUsed: number } | null;
    return row ?? null;
  } catch { return null; }
}
const inference: Ctx["inference"] = {
  async complete(prompt, options) {
    if (!LLM_API_KEY || !LLM_BASE_URL || !LLM_MODEL) {
      throw new Error("未配置大模型服务（LLM_API_KEY/LLM_BASE_URL/LLM_MODEL）");
    }
    reserveAiQuota();
    llmInFlight++;
    try {
      return await completeWithLlm(prompt, options);
    } finally {
      llmInFlight--;
    }
  },
};
async function completeWithLlm<S extends z.ZodType>(
  prompt: string, options: { schema: S },
): Promise<z.output<S>> {
    const jsonSchema: any = z.toJSONSchema(options.schema as any);
    const res = await fetch(`${LLM_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${LLM_API_KEY}`,
      },
      body: JSON.stringify({
        model: LLM_MODEL,
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_object", json_schema: { name: "reply", schema: jsonSchema } },
        temperature: 0.3,
      }),
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`大模型接口返回 HTTP ${res.status}`);
    /* v2.7.7：上游响应流式限读（2MB），异常/恶意上游超大响应体
       不再全量进内存（与 HTTP 工具 readBodyCapped 同口径） */
    const raw = await (async (): Promise<Uint8Array | null> => {
      if (!res.body) {
        const b = new Uint8Array(await res.arrayBuffer());
        return b.byteLength > 2 * 1024 * 1024 ? null : b;
      }
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 2 * 1024 * 1024) { await reader.cancel().catch(() => {}); return null; }
        chunks.push(value);
      }
      const out = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) { out.set(c, off); off += c.byteLength; }
      return out;
    })();
    if (!raw) throw new Error("大模型接口响应体过大，已降级处理");
    const body: any = JSON.parse(new TextDecoder().decode(raw));
    const text: string = body?.choices?.[0]?.message?.content ?? "";
    if (!text) throw new Error("大模型返回为空");
    return options.schema.parse(extractJson(text));
}

// ---------- 特权接口（在线更新等宿主能力，同进程按契约名分发） ----------
const privilegedByName = new Map<string, (args: any) => Promise<unknown> | unknown>();
for (const entry of updateHandlers.entries) {
  privilegedByName.set(entry.contract.name, entry.handler);
}
const privilegedTransport = async (contract: PrivilegedContract, parsedArgs: unknown) => {
  const handler = privilegedByName.get(contract.name);
  if (!handler) throw new Error(`未实现的特权接口: ${contract.name}`);
  return handler(parsedArgs);
};

// ---------- SSE 实时通知（可选开关，默认关；只发「有变更」信号不带业务数据） ----------
type SseIdentity = { kind: "session" | "visitor"; idHash: string };
const sseClients = new Map<ReadableStreamDefaultController<Uint8Array>, SseIdentity>();
/* v2.7.11：订阅票——EventSource 不能带请求头，此前客服/访客长期令牌
   直接拼在 /events?token= 查询串里，会进反代访问日志与浏览器历史，
   泄露即可冒充登录会话。现在先 POST /events/ticket 用请求头带长期
   令牌换 60 秒一次性票（只存哈希、用过即废），/events 只认票。 */
const SSE_TICKET_TTL_MS = 60_000;
/* v2.7.12：票据绑定换票身份（只存令牌哈希）。此前票与身份无关：
   登出/停用/改密后 60 秒内票仍可用、已连上的 SSE 永不复检；且单
   身份可无限换票填满全局 2000 票池挡住所有人。现在换票/消费/
   心跳都复检身份仍有效（客服会话须账号启用且已改初始密码），
   单身份未用票上限 10 张。 */
const SSE_TICKETS_PER_IDENTITY = 10;
const sseTickets = new Map<string,
  { expiresAt: number; identity: SseIdentity }>(); // sha256(ticket) -> 票
function pruneSseTickets(now = Date.now()) {
  for (const [k, t] of sseTickets) if (t.expiresAt <= now) sseTickets.delete(k);
}
function sseIdentityOk(identity: SseIdentity): boolean {
  try {
    if (identity.kind === "session") {
      const row = sqlite.query(
        `SELECT s.expires_at AS expiresAt FROM sessions s
         JOIN accounts a ON a.id = s.account_id
         WHERE s.id = ? AND a.enabled = 1 AND a.must_change_password = 0`)
        .get(identity.idHash) as { expiresAt: number } | null;
      return Boolean(row && row.expiresAt > Date.now());
    }
    const row = sqlite.query(
      "SELECT expires_at FROM visitor_tokens WHERE id = ?")
      .get(identity.idHash) as { expires_at: number } | null;
    return Boolean(row && row.expires_at > Date.now());
  } catch { return false; }
}
function sseIdentityOf(
  sessionToken: string, visitorToken: string,
): SseIdentity | null {
  const candidates: [SseIdentity["kind"], string][] = [
    ["session", sessionToken], ["visitor", visitorToken],
  ];
  for (const [kind, value] of candidates) {
    if (!value) continue;
    const identity: SseIdentity = {
      kind, idHash: createHash("sha256").update(value).digest("hex"),
    };
    if (sseIdentityOk(identity)) return identity;
  }
  return null;
}
let sseCoalesce: ReturnType<typeof setTimeout> | null = null;
function broadcastInvalidate() {
  if (!SSE_ENABLED || sseClients.size === 0 || sseCoalesce) return;
  // 250ms 合并窗口：一批连续写入只推一条，避免客户端被通知风暴打爆
  sseCoalesce = setTimeout(() => {
    sseCoalesce = null;
    const payload = new TextEncoder().encode(`event: invalidate\ndata: {"at":${Date.now()}}\n\n`);
    for (const c of sseClients.keys()) {
      // 慢消费者背压：desiredSize<=0 说明上条还没被 socket 排空，
      // 继续 enqueue 只会无界堆内存；直接断开该订阅，客户端靠
      // 轮询兜底并可重连（EventSource 自动重连）。
      if (c.desiredSize != null && c.desiredSize <= 0) {
        sseClients.delete(c);
        try { c.close(); } catch { /* 已断开 */ }
        continue;
      }
      try { c.enqueue(payload); } catch { sseClients.delete(c); }
    }
  }, 250);
}

// ---------- Action 分发（与前端 ./actions 协议一致） ----------
/* v4.4.3 客服登录 IP 白名单拦截（唯一判定 ip-allowlist.ts）：
   管理员在设置开启后，登录类动作（密码/验证码/快捷/二步/
   注册/重置）与一切带登录会话的工作台动作只认白名单 IP，
   已登录会话换到名单外网络立即失效（不靠会话过期）；访客
   动作（无 sessionToken）永不拦截，访客咨询不受影响；
   logout 放行让名单外会话能干净退出。配置读 settings
   JSON 并缓存，saveSettings/importSettingsBundle 后失效
   重读（30 秒兜底过期防手改库不生效）。设置读不到按未开
   启处理不砖化登录；STAFF_IP_ALLOWLIST_DISABLED=true 为
   锁死自救临时停用（见 .env.example）。 */
const STAFF_AUTH_ACTIONS = new Set([
  "login", "register", "sendVerificationCode", "loginWithCode",
  "quickLogin", "resetPasswordWithCode", "verifyTwoFactorLogin",
  "wechatLoginExchange",
  "getMemberInvite", "acceptMemberInvite", // v4.9.3 邀请开通同登录口径认白名单
]);
let staffIpAllowlistCache: { enabled: boolean; list: string[]; at: number } | null = null;
function staffIpAllowlistConfig(): { enabled: boolean; list: string[] } {
  if (STAFF_IP_ALLOWLIST_DISABLED) return { enabled: false, list: [] };
  if (staffIpAllowlistCache
    && Date.now() - staffIpAllowlistCache.at < 30000) {
    return staffIpAllowlistCache;
  }
  let enabled = false;
  let list: string[] = [];
  try {
    const row = sqlite.query("SELECT data FROM settings WHERE id = 1").get() as
      { data: string } | null;
    if (row) {
      const raw = JSON.parse(row.data) as Record<string, unknown>;
      enabled = raw.staffIpAllowlistEnabled === true;
      list = Array.isArray(raw.staffIpAllowlist)
        ? raw.staffIpAllowlist.filter((v): v is string => typeof v === "string")
        : [];
    }
  } catch { /* 设置读不到按未开启，不砖化登录 */ }
  staffIpAllowlistCache = { enabled, list, at: Date.now() };
  return staffIpAllowlistCache;
}
function staffIpBlocked(ip: string): boolean {
  const cfg = staffIpAllowlistConfig();
  return cfg.enabled && !ipMatchesAllowlist(ip, cfg.list);
}
function assertStaffIpAllowed(ip: string): void {
  if (!staffIpBlocked(ip)) return;
  const err: any = new Error(
    `当前网络 IP（${ip || "未知"}）不在客服登录白名单内，无法登录或使用工作台；访客咨询不受影响。如需开通，请联系管理员把当前 IP 加入白名单`);
  err.status = 403;
  throw err;
}
function makeCtx(
  declared: readonly PrivilegedContract[] | undefined,
  requestHost = "", requestIp = "", requestUserAgent = "",
): Ctx {
  return {
    requestHost,
    requestIp,
    requestUserAgent,
    db: () => db,
    blobs,
    inference,
    invalidateQueries: broadcastInvalidate, // SSE 开启时推变更信号；关闭时为空操作，前端轮询兜底
    ...createPrivilegedExecutor(declared, privilegedTransport),
  };
}

/* v1.8.0 并发模型（原实现：一把全局锁串行化全部动作，一次 AI 调用或一个
   慢列表就能堵住所有人）：
   - 只读动作不加锁，完全并行（SQLite 单连接语句级原子，读不互相阻塞）；
   - 带 conversationId/id 的写动作按会话分锁：同一会话的读-改-写仍串行
     （未读数/占用/状态口径不变），不同会话互不等待，AI 调用只堵自己会话；
   - 其余写动作（账号/设置/资金/知识库等）走全局写锁，保住校验-写入原子性。 */
const READ_ONLY = new Set([
  "authStatus", "getSession", "getSettings", "getVersionInfo", "checkUpdate",
  "listMySessions", // v4.9.2 本人登录会话清单只读（下线走全局写锁）
  "listAccounts", "listAccountEvents", "mySummary", "listConversations",
  "listVisitors", "getVisitorHistory", "listSkillGroups", "listTransfers",
  "listConversationEvents", "listOccupancy", "listNotifications",
  "listKnowledge", "listKnowledgeImports", "listPhrases", "listTickets",
  "listUnmatchedQuestions", "listFaqCandidates", // v2.7.12 知识闭环只读列表
  "listMacros", "listTriggerRules", "listTriggerLogs", "getCustomerTimeline",
  "suggestReply", "polishReply", "getAiQuality", "getAiInsights",
  "listSensitiveWords", "listSensitiveLogs", "listQaSampleRules",
  "listQaQueue", "getQualityReport", "exportQualityReportCsv", "stats",
  "previewKnowledgeImport", "previewKnowledgeFileImport", "demoSummary",
  "testHttpTool", "listAiFlows", "testMcpServer", // v2.8.1
  "getPayStatus", "getPayConfig", "listChatTransfers", // v2.9.0 修复：此前被行尾注释吞掉、误走全局写锁
  "listTransactions", "listAfterSales", "listLedger", "exportLedgerCsv",
  "getFundsSummary", "reconcileFunds", // v2.7.5 本地对账只读
  "listCallHistory", "listRingingCalls", "getCallSignals", "getLiveKitToken", "searchAll",
  "listBlocklist", "listInternalNotes", "getLicence",
  // v2.2.0：客户字段/客户管理/工作时间/上下线记录只读
  "getVisitorConfig", "translateMessage", "listCustomerFieldDefs", "getCustomerFieldValues", "listCustomers",
  "getWechatKfStatus", // v2.8.2 微信客服状态只读
  "getCustomerProfile", "getWorkHoursStatus", "listPresenceEvents",
  // v2.8.4：条件导出/话术导出/链接预览只读（话术导入走全局写锁）
  "exportConversationsCsv", "exportPhrases", "getLinkPreview",
  "exportConversationTranscript", // v4.2.6 单会话聊天记录导出只读
  "listKnowledgeVersions", "listDeletedKnowledge", // v4.2.7 知识版本历史只读（恢复走全局写锁）
  "listTagUsage", // v4.2.8 标签用量只读（重命名/删除走全局写锁）
  "listMyReminders", // v4.2.9 我的跟进只读（到期懒扫描条件认领，同 listConversations 懒回流口径）
  "previewTriggerRule", // v4.3.0 触发器试运行只读模拟（零副作用，不占写锁）
  "exportSettingsBundle", // v4.3.1 设置迁移包导出只读（导入走全局写锁）
  "listAuditLogs", "exportAuditLogsCsv", // v4.3.3 操作审计只读（仅管理员）
  "agentPerformanceReport", "exportAgentPerformanceCsv", // v4.3.4 客服绩效明细只读聚合
  "previewCustomerErasure", // v4.3.7 客户擦除预览只读计数（执行走全局写锁）
  "searchHelpCenter", // v4.3.9 访客自助问答只读搜索（未登录可读）
  "exportKnowledgeCsv", // v3.2.8 知识库导出只读（CSV 导入走全局写锁）
  "exportTicketsCsv", // v3.3.6 工单导出只读（CSV 导入走全局写锁）
  "exportCustomersCsv", // v3.3.7 客户名单导出只读（CSV 导回走全局写锁）
  "getAiQuota", // v2.8.5 AI 额度余额只读（发放/调整走全局写锁）
  "getAppIntegrationStatus", // v2.8.9 APP 推送/OCR 状态只读（测试回调/提取走写锁）
  "setTyping", // v4.1.3 正在输入只写内存临时状态，不占会话锁（AI 回复堵会话时也能报）
  "listSavedViews", // v4.4.2 保存筛选视图列表只读（保存/删除走全局写锁）
  "previewSlaDue", // v4.4.8 SLA 到期试算只读（零副作用，不占写锁）
  "listRecurringTickets", // v4.4.9 周期工单列表（到期懒生成条件认领，同 listTickets 口径）
  "listTicketAttachments", // v4.5.1 工单附件列表只读（上传/删除走全局写锁）
  "listTicketTimeLogs", // v4.6.4 工单工时列表只读（登记/删除走全局写锁）
  "listApiKeys", // v4.5.2 开放 API 密钥列表只读（创建/吊销走全局写锁）
  "listCallbackRequests", // v4.5.6 预约回访清单（逾期懒扫描条件认领，同 listMyReminders 口径）
  "listCustomerOrganizations", // v4.5.7 客户组织清单只读聚合（维护/归属走全局写锁）
  "listEventWebhooks", // v4.5.8 事件通知通道清单只读（保存/删除/测试走全局写锁）
  "getInboundEmailConfig", // v4.6.0 邮件转工单配置只读（保存走全局写锁）
  "listMyQualityReviews", // v4.6.6 我的质检只读（申诉/裁定走会话锁）
  "listAgentLeaves", // v4.6.7 请假清单只读（登记/取消走全局写锁）
  "listTicketTemplates", // v4.6.8 工单模板清单只读（保存/删除走全局写锁）
  "listShiftHandovers", // v4.6.9 交接班清单只读（发布/确认/删除走全局写锁）
  "getReportDigestSubscription", "previewReportDigest", // v4.7.2 简报订阅读取/预览只读（保存走全局写锁，生成经通知轮询懒扫描条件认领）
  "getWrapupStats", // v4.7.3 结单小结统计只读聚合（填写走会话锁）
  "listAgentGoals", "exportAgentGoalsCsv", // v4.7.4 月度绩效目标清单/导出只读聚合（设定/删除走全局写锁）
  "listTicketAppointments", // v4.7.6 上门预约清单只读（新建/改期/状态走全局写锁）
  "listTicketApprovals", // v4.7.7 工单审批清单只读（申请/批复走全局写锁）
  "listTicketDependencies", // v4.7.9 工单依赖清单只读（设置/解除走全局写锁）
  "getSystemNoticeReceipts", // v4.8.3 系统通知已读回执只读聚合（催读走全局写锁）
  "listMissedCallCallbacks", // v4.8.5 未接来电待回拨清单只读（处理走全局写锁）
  "listVisitorConsents", "exportVisitorConsentsCsv", // v4.8.7 隐私同意台账只读（仅管理员）
  "listApiKeyUsage", "exportApiKeyUsageCsv", // v4.8.8 开放 API 调用台账只读（仅管理员）
  "listLegalHolds", "exportLegalHoldsCsv", // v4.8.9 数据保全台账只读（仅管理员）
  "listVisitorDataExports", "exportVisitorDataExportsCsv", // v4.9.0 数据副本导出台账只读（仅管理员）
  "listMemberInvites", "getMemberInvite", // v4.9.3 邀请清单/预览只读（创建/撤销/接受走全局写锁）
  "listStaffThreads", // v4.9.7 同事私聊清单只读（发送/打开标已读走全局写锁）
  "getAiLearningStatus", // v4.9.9 AI 知识自学状态只读（保存配置/手动提炼走全局写锁，自动提炼经通知轮询懒扫描认领）
  "listAiDecisionLogs", // v4.9.10 AI 判定依据审计链只读（落账在访客发送写锁内）
  "getAiFlowStats", // v4.9.12 AI 引导流程效果统计只读聚合（运行落账在访客发送写锁内）
  "listAiActionCards", // v4.9.13 AI 办事动作卡清单（生成在访客发送写锁内，确认/拒绝走写锁；v4.9.15 打开时懒回收超时 executing 卡，条件认领防并发）
  "getAiDecisionChain", // v4.9.15 AI 决策链时间线（判定/动作卡/流程/自学候选合并；打开时同口径懒回收超时卡）
  "getChannelAiConfig", // v4.9.19 渠道级 AI 配置清单只读（保存走全局写锁）
]);
const locks = new Map<string, Promise<unknown>>();
const lockDepths = new Map<string, number>();
/* 同一锁排队上限：写动作在锁后排队时参数常驻内存，慢/恶意客户端
   可无限堆积。超限直接 503 让客户端稍后重试，不再入队。 */
const MAX_LOCK_QUEUE = 200;
function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const depth = lockDepths.get(key) ?? 0;
  if (depth >= MAX_LOCK_QUEUE) {
    const err: any = new Error("服务繁忙（写队列已满），请稍后重试");
    err.status = 503;
    return Promise.reject(err);
  }
  lockDepths.set(key, depth + 1);
  const prev = locks.get(key) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => {});
  locks.set(key, tail);
  void tail.then(() => {
    if (locks.get(key) === tail) locks.delete(key);
    const d = (lockDepths.get(key) ?? 1) - 1;
    if (d <= 0) lockDepths.delete(key); else lockDepths.set(key, d);
  });
  return run;
}
function lockKeyFor(actionName: string, args: any): string | null {
  if (READ_ONLY.has(actionName)) return null;
  /* v4.8.9：设/解数据保全走全局写锁，与保留清理/
     客户擦除/删工单（全局写锁）串行，防保全刚设
     上就被清理/擦除/删工单竞态删掉证据；撤回/
     编辑走会话锁，靠条件更新认无保全兜底。 */
  if (actionName === "setLegalHold"
    || actionName === "releaseLegalHold") return "write";
  const convId = Number(args?.conversationId ?? (actionName === "getConversation" || actionName === "updateConversation" ? args?.id : NaN));
  if (Number.isInteger(convId) && convId > 0) return `conv:${convId}`;
  if (actionName === "getConversation") return null; // id 不合法时让校验报错，不占锁
  return "write";
}

/* v4.3.3 操作审计日志：此前只有成员操作记录（账号类），改设置/
   删知识/导出客户与对话/授权/额度/支付配置/清演示等敏感操作
   成功失败都不留痕，越权尝试也无记录。现分发层对下表敏感动作
   统一落 audit_logs（成功/失败都记，含登录与越权失败）；只存
   操作人/角色/动作/结果/对象编号/安全计数或失败原因/IP，绝不
   读 args 的正文/密码/密钥/令牌/联系方式/导出内容字段。审计
   落库失败只吞掉不影响业务动作本身。保留 365 天（prune 清理），
   仅管理员经 listAuditLogs/exportAuditLogsCsv 查看。 */
const AUDIT_LABELS: Record<string, string> = {
  login: "登录", loginWithCode: "验证码登录", resetPasswordWithCode: "验证码重置密码",
  saveSettings: "保存系统设置", importSettingsBundle: "导入设置迁移包",
  exportSettingsBundle: "导出设置迁移包", cleanupExpiredData: "清理过期数据",
  maskHistoricalPii: "补打历史敏感号码",
  activateLicence: "激活授权", removeLicence: "移除授权", applyUpdate: "应用在线更新",
  createAccount: "添加成员", updateAccount: "修改成员", resetAccountPassword: "重置成员密码",
  createMemberInvite: "生成成员邀请", revokeMemberInvite: "撤销成员邀请",
  acceptMemberInvite: "接受成员邀请开通", // v4.9.3 只记账号/编号，令牌永不进审计
  setAccountEnabled: "停用/启用成员", deleteAccount: "移除成员",
  forceOfflineAccount: "强制下线成员", changeAccountPassword: "修改本人密码",
  changeAccountPhone: "修改绑定手机", changeAccountEmail: "修改绑定邮箱",
  setTwoFactorEnabled: "双重认证开关", setMemberLevel: "设置会员等级",
  beginTwoFactorSetup: "开始绑定双重认证", confirmTwoFactorSetup: "开启双重认证",
  regenerateTwoFactorRecoveryCodes: "重新生成恢复码",
  resetAccountTwoFactor: "重置成员双重认证",
  verifyTwoFactorLogin: "双重认证登录验证", // v4.3.8 只记结果不记码/令牌
  exportConversationsCsv: "导出对话 CSV", exportConversationTranscript: "导出聊天记录",
  exportCustomersCsv: "导出客户名单", importCustomersCsv: "导入客户档案",
  exportKnowledgeCsv: "导出知识库", importKnowledgeCsv: "导入知识库 CSV",
  confirmKnowledgeFileImport: "导入知识文件", undoKnowledgeImport: "撤销知识导入",
  exportTicketsCsv: "导出工单", importTicketsCsv: "导入工单",
  exportPhrases: "导出话术", importPhrases: "导入话术",
  exportLedgerCsv: "导出资金流水", exportQualityReportCsv: "导出质检报告",
  saveKnowledge: "保存知识条目", deleteKnowledge: "删除知识条目",
  restoreKnowledgeVersion: "恢复知识版本", deletePhrase: "删除话术",
  deleteTicket: "删除工单", deleteMacro: "删除宏",
  createTriggerRule: "新建触发器", updateTriggerRule: "修改触发器",
  deleteTriggerRule: "删除触发器", clearTriggerLogs: "清空触发器日志",
  renameTag: "重命名/合并标签", deleteTag: "删除标签",
  saveSensitiveWord: "保存敏感词", deleteSensitiveWord: "删除敏感词",
  setSensitiveWordEnabled: "启停敏感词",
  blockVisitor: "拉黑访客", unblockVisitor: "解除拉黑",
  grantAiQuotaPack: "发放 AI 额度包", adjustAiQuota: "调整 AI 额度",
  setAiQuotaMode: "AI 额度模式开关",
  savePayConfig: "保存支付配置", executeTransferPayout: "执行转账打款",
  executeAfterSalePayout: "执行售后打款",
  createAfterSale: "创建售后单", // v4.9.4 对象只记订单编号，不记原因（大额二次确认提示含金额）
  cancelAfterSale: "作废售后单", // v4.9.4 只记售后单编号，不记作废原因
  cancelTransfer: "撤回待接手转接", // v4.9.5 只记转接记录编号，不记撤回原因
  confirmAfterSaleVoucher: "凭证确认售后单", // v4.9.4 只记售后单编号，不记凭证号
  mergeConversations: "合并重复会话", batchUpdateConversations: "批量处理会话",
  batchUpdateTickets: "批量处理工单",
  saveCustomerFieldDef: "保存客户字段", deleteCustomerFieldDef: "删除客户字段",
  deleteSkillGroup: "删除技能组",
  publishSystemNotice: "发布系统公告", deactivateSystemNotice: "停用系统公告",
  remindSystemNoticeUnread: "催读系统通知", // v4.8.3 只记通知编号与催读人数
  saveAiFlow: "保存 AI 流程", deleteAiFlow: "删除 AI 流程",
  validateAiFlow: "校验 AI 流程", dryRunAiFlow: "AI 流程试运行", // v4.9.19 只记结果，不记模拟消息原文
  saveChannelAiConfig: "保存渠道 AI 配置", // v4.9.19 只记结果
  loadDemo: "载入演示数据", clearDemo: "清除演示数据", loadStarter: "载入入门数据",
  exportAuditLogsCsv: "导出审计日志",
  exportAgentPerformanceCsv: "导出客服绩效明细", // v4.3.4
  manualBackup: "手动备份数据", verifyBackup: "校验备份与恢复演练", // v4.3.6
  eraseCustomerData: "擦除客户数据", // v4.3.7 只记计数不记客户标识
  scheduleMessage: "创建定时发送", cancelScheduledMessage: "取消定时发送", // v4.4.1 只记会话编号不记正文
  updateScheduledMessage: "改期编辑定时发送", // v4.9.6 只记定时消息/会话编号，不记正文
  sendStaffMessage: "发送同事私聊", // v4.9.7 只记消息编号，不记正文/收件人
  saveSavedView: "保存筛选视图", deleteSavedView: "删除筛选视图", // v4.4.2 只记视图编号不记名称/关键词
  saveRecurringTicket: "保存周期工单计划", deleteRecurringTicket: "删除周期工单计划", // v4.4.9 只记计划编号不记标题/联系方式
  mergeTickets: "合并重复工单", // v4.5.0 只记 sourceId/targetId 编号与迁入计数，不记标题/描述/联系方式
  uploadTicketAttachment: "上传工单附件", // v4.5.1 只记 ticketId 编号，不记文件名
  deleteTicketAttachment: "删除工单附件", // v4.5.1 只记附件编号，不记文件名
  createApiKey: "创建开放 API 密钥", // v4.5.2 只记结果，不记明文/名称/范围
  revokeApiKey: "吊销开放 API 密钥", // v4.5.2 只记密钥编号
  editMessage: "编辑消息", // v4.5.5 只记 conversationId/messageId 编号，不记正文/原文
  requestCallback: "访客预约回访", // v4.5.6 只记 conversationId 编号，不记联系方式/主题
  claimCallbackRequest: "认领预约回访", // v4.5.6 只记预约编号
  releaseCallbackRequest: "释放预约回访", // v4.5.6 只记预约编号
  completeCallbackRequest: "完成预约回访", // v4.5.6 只记预约编号，不记结果备注
  cancelCallbackRequest: "取消预约回访", // v4.5.6 只记编号，不记联系方式
  saveCustomerOrganization: "保存客户组织", // v4.5.7 只记组织编号，不记备注（重名失败回显输入名）
  deleteCustomerOrganization: "删除客户组织", // v4.5.7 只记组织编号与解除归属计数
  assignCustomerOrganization: "客户组织归属", // v4.5.7 只记组织编号，不记客户标识
  saveEventWebhook: "保存事件通知通道", // v4.5.8 只记通道编号，不记地址/密钥/名称
  deleteEventWebhook: "删除事件通知通道", // v4.5.8 只记通道编号与投递记录计数
  testEventWebhook: "测试事件通知", // v4.5.8 只记通道编号与投递结果
  retryEventWebhookDelivery: "重试事件通知投递", // v4.9.8 只记投递编号与结果，不记标题正文/地址
  discardEventWebhookRetry: "放弃事件通知重试", // v4.9.8 只记投递编号
  saveAiLearningConfig: "保存 AI 知识自学配置", // v4.9.9 只记结果，不记时刻/天数
  extractFaqCandidates: "手动提炼 FAQ 候选", // v4.9.9 只记候选计数，不记问答正文
  saveInboundEmailConfig: "保存邮件转工单配置", // v4.6.0 只记结果，不记入站密钥
  setTicketWaitingCustomer: "工单等待客户标记", // v4.6.3 只记工单编号
  addTicketTimeLog: "登记工单工时", // v4.6.4 只记工单编号，不记工作说明
  deleteTicketTimeLog: "删除工单工时", // v4.6.4 只记登记编号
  rateTicket: "访客评价工单", // v4.6.5 只记工单编号，不记评价留言
  urgeTicket: "访客催单", // v4.7.5 只记工单编号，不记催单留言
  respondTicketResolution: "访客确认工单解决", // v4.8.4 只记工单编号，不记确认/重开说明
  handleMissedCallCallback: "处理未接来电回拨", // v4.8.5 只记待办编号，不记处理备注/联系方式
  setMessagePinned: "置顶/取消置顶消息", // v4.8.6 只记会话/消息编号，不记消息正文
  exportVisitorConsentsCsv: "导出隐私同意台账", // v4.8.7 只记条数，不记访客标识/说明内容
  exportApiKeyUsageCsv: "导出开放 API 调用台账", // v4.8.8 只记条数，不记密钥/IP/客户端标识
  setLegalHold: "设置数据保全锁定", // v4.8.9 只记会话编号，不记保全原因
  releaseLegalHold: "解除数据保全锁定", // v4.8.9 只记会话编号，不记解除说明
  exportLegalHoldsCsv: "导出数据保全台账", // v4.8.9 只记条数，不记原因/联系方式
  exportMyData: "访客导出个人数据副本", // v4.9.0 只记会话编号，不记副本内容/联系方式
  exportVisitorDataExportsCsv: "导出数据副本导出台账", // v4.9.0 只记条数，不记访客标识
  saveTicketAppointment: "保存上门预约", // v4.7.6 只记工单编号，不记地址/备注
  setTicketAppointmentStatus: "标记上门预约状态", // v4.7.6 只记预约编号
  requestTicketApproval: "申请工单审批", // v4.7.7 只记工单编号，不记金额/理由
  decideTicketApproval: "批复工单审批", // v4.7.7 只记审批编号，不记批复意见
  setTicketDependency: "设置工单依赖", // v4.7.9 只记工单/前置编号，不记标题
  appealQuality: "质检申诉", // v4.6.6 只记会话编号，不记申诉理由
  adjudicateQualityAppeal: "裁定质检申诉", // v4.6.6 只记会话编号，不记裁定评语
  saveAgentLeave: "登记客服请假", // v4.6.7 只记结果，不记请假理由
  cancelAgentLeave: "取消客服请假", // v4.6.7 只记请假编号
  saveTicketTemplate: "保存工单模板", deleteTicketTemplate: "删除工单模板", // v4.6.8 只记模板编号不记文案
  saveShiftHandover: "保存交接班记录", ackShiftHandover: "确认交接班记录", deleteShiftHandover: "删除交接班记录", // v4.6.9 只记记录编号不记标题正文
  setTicketWatcher: "设置工单关注人", // v4.7.0 只记 ticketId 编号，不记关注人姓名
  saveTicketFieldDef: "保存工单字段", deleteTicketFieldDef: "删除工单字段", // v4.7.1 只记编号不记字段名
  setTicketFieldValues: "填写工单字段", // v4.7.1 只记 ticketId 编号，不记字段值
  saveReportDigestSubscription: "保存每日运营简报订阅", // v4.7.2 只记结果，不记发送时刻
  setConversationWrapup: "填写结单小结", // v4.7.3 成功只记 conversationId 编号，不记分类/结果
  saveAgentGoal: "设定月度绩效目标", deleteAgentGoal: "删除月度绩效目标", exportAgentGoalsCsv: "导出月度绩效目标", // v4.7.4 只记编号/条数，不记目标值与客服姓名
};
const AUDIT_TARGET_NUM_FIELDS = [
  "id", "conversationId", "messageId", "sourceId", "targetId", "ticketId",
  "dependsOnTicketId", // v4.7.9 工单依赖审计只记编号
  "accountId", "fieldId", "ruleId", "macroId", "groupId", "organizationId",
  "afterSaleId", "transactionId", // v4.9.4 资金审计只记编号
  "recordId", // v4.9.5 转接撤回审计只记记录编号
];
const AUDIT_DETAIL_NUM_FIELDS = [
  "count", "total", "updated", "deleted", "removed", "created",
  "imported", "skipped", "invalid", "notFound", "unchanged",
  "movedMessages", "movedNotes", "movedTickets", "movedEvents", "movedChildren", "movedAttachments", "movedTimeLogs", "ticketTimeLogs", "ticketAppointments", "ticketApprovals", "fieldValuesSkipped", "movedFieldValues", "movedAppointments", "movedApprovals", "movedDependencies", "ticketDependencies", "deletedValues",
  "conversations", "messages", "tickets", "notes", "fieldValues",
  "derivedQuestions", "financeRetained", "blocklistRetained", "removedMembers",
  "remindedCount", // v4.8.3 催读只记人数不记名单/正文
  "staffMessageId", // v4.9.7 同事私聊审计只记消息编号不记正文/收件人
  "skippedSensitive", // v4.9.9 提炼敏感跳过只记组数不记问答正文
];
function auditTargetOf(actionName: string, args: any): string {
  const parts: string[] = [];
  for (const f of AUDIT_TARGET_NUM_FIELDS) {
    const v = Number(args?.[f]);
    if (Number.isInteger(v) && v > 0) parts.push(`${f}=#${v}`);
  }
  if (Array.isArray(args?.ids) && args.ids.length) {
    parts.push(`ids=${args.ids.length}条`);
  }
  /* 登录/添加成员的对象是登录账号（成员操作记录同口径存账号）；
     其余动作不取 name/account，避免把客户姓名联系方式写进审计 */
  if (["login", "loginWithCode", "resetPasswordWithCode", "createAccount",
    "createMemberInvite"]
      .includes(actionName) && typeof args?.account === "string" && args.account) {
    parts.push(`account=${args.account.slice(0, 80)}`);
  }
  /* v4.3.6 备份时间戳是系统生成的安全标识，可进审计对象 */
  if (["manualBackup", "verifyBackup"].includes(actionName)
      && typeof args?.stamp === "string" && /^\d{8}-\d{6}$/.test(args.stamp)) {
    parts.push(`stamp=${args.stamp}`);
  }
  if (["renameTag", "deleteTag"].includes(actionName)
      && typeof args?.from === "string" && args.from) {
    parts.push(`tag=${args.from.slice(0, 60)}`);
  }
  return parts.join(" ").slice(0, 200);
}
function auditDetailOf(result: any, error: unknown): string {
  /* 登录失败等以 ok:false 正常返回（不抛错），审计同样记失败，
     详情取其 message（本系统文案，长令牌样串隐藏） */
  if (!error && result?.ok === false) {
    return String(result.message || result.note || "执行失败")
      .replace(/[A-Za-z0-9_\-+/=]{24,}/g, "[已隐藏]").slice(0, 200);
  }
  if (error) {
    const raw = Array.isArray((error as any)?.issues)
      ? "参数校验失败"
      : String((error as any)?.message || "执行失败");
    /* 失败原因只留本系统文案：长令牌样串一律隐藏，截断 200 字 */
    return raw.replace(/[A-Za-z0-9_\-+/=]{24,}/g, "[已隐藏]").slice(0, 200);
  }
  const parts: string[] = [];
  for (const f of AUDIT_DETAIL_NUM_FIELDS) {
    const v = result?.[f];
    if (typeof v === "number" && Number.isFinite(v)) parts.push(`${f}=${v}`);
  }
  if (result?.truncated === true) parts.push("truncated=true");
  /* v4.3.6 备份审计只记时间戳与文件/校验计数，不记文件名清单
     之外的路径、哈希与任何密钥材料 */
  if (typeof result?.stamp === "string" && /^\d{8}-\d{6}$/.test(result.stamp)) {
    parts.push(`stamp=${result.stamp}`);
  }
  if (Array.isArray(result?.files)) parts.push(`files=${result.files.length}`);
  if (Array.isArray(result?.checks)) {
    parts.push(`checks=${result.checks.length}`);
    parts.push(`failedChecks=${result.checks.filter((c: any) => !c?.ok).length}`);
  }
  return parts.join(" ").slice(0, 200);
}
function recordAuditLog(actionName: string, args: any, result: any,
    error: unknown, ip: string) {
  const label = AUDIT_LABELS[actionName];
  if (!label) return;
  try {
    let actorId = 0, actorName = "", actorRole = "";
    const token = typeof args?.sessionToken === "string" ? args.sessionToken : "";
    if (token) {
      const hash = createHash("sha256").update(token).digest("hex");
      const row = sqlite.query(
        `SELECT a.id AS id, a.name AS name, a.role AS role
         FROM sessions s JOIN accounts a ON a.id = s.account_id
         WHERE s.id = ?`).get(hash) as any;
      if (row) { actorId = Number(row.id) || 0; actorName = String(row.name || ""); actorRole = String(row.role || ""); }
    }
    if (!actorName && result?.user?.name) {
      actorId = Number(result.user.id) || 0;
      actorName = String(result.user.name);
      actorRole = String(result.user.role || "");
    }
    if (!actorName) {
      actorName = args?.visitorToken ? "访客" : "未登录";
    }
    sqlite.query(
      `INSERT INTO audit_logs (actor_account_id, actor_name, actor_role,
         action, action_label, outcome, target, detail, ip, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      actorId, actorName.slice(0, 80), actorRole, actionName, label,
      error || result?.ok === false ? "failure" : "success",
      auditTargetOf(actionName, args),
      auditDetailOf(result, error), (ip || "").slice(0, 45), Date.now());
  } catch { /* 审计落库失败不影响业务动作 */ }
}

let inFlight = 0;
async function dispatch(actionName: string, args: unknown, requestHost = "", ip = "", userAgent = "") {
  const def: any = (Actions as Record<string, any>)[actionName];
  if (!def || typeof def.handler !== "function" || !def.request || !def.response) {
    const err: any = new Error(`未知接口: ${actionName}`);
    err.status = 400;
    throw err;
  }
  let parsedArgs: any;
  try {
    parsedArgs = def.request.parse(args ?? {});
  } catch (e) {
    recordAuditLog(actionName, args ?? {}, null, e, ip);
    throw e;
  }
  /* v4.4.3 客服登录 IP 白名单：登录类动作与带登录会话的
     动作在执行前拦截（logout 放行），被拦尝试经既有审计
     清单留痕（登录/保存设置等）；访客动作不带
     sessionToken 永不拦截。 */
  const hasSessionToken = typeof parsedArgs?.sessionToken === "string"
    && parsedArgs.sessionToken.trim() !== "";
  if (actionName !== "logout"
    && (STAFF_AUTH_ACTIONS.has(actionName) || hasSessionToken)) {
    try {
      assertStaffIpAllowed(ip);
    } catch (e) {
      recordAuditLog(actionName, parsedArgs, null, e, ip);
      throw e;
    }
  }
  const key = lockKeyFor(actionName, parsedArgs);
  /* 超时口径含排队等待。关键：排队中已超时的动作轮到执行时直接
     跳过不再落库——旧实现客户端已收到 504，动作却在锁释放后照常
     执行，客户端重试即重复副作用（重复发消息/重复扣款类风险）。
     已开始执行的动作无法安全中断，仍等它收尾释放锁。 */
  let expired = false;
  const exec = () => {
    if (expired) {
      const err: any = new Error(`接口执行超时（>${ACTION_TIMEOUT_MS}ms），请稍后重试`);
      err.status = 504;
      throw err;
    }
    return def.handler(makeCtx(def.privileged, requestHost, ip, userAgent), parsedArgs);
  };
  /* v4.3.2 重复会话合并同时占两条会话锁（按 id 升序防
     死锁）：合并迁消息期间访客/客服对任一会话发消息须
     排队等合并完成再判（已合并守卫明示去向），禁止
     消息落进被合并会话后被静默吞掉。 */
  const mergeIds = actionName === "mergeConversations"
    ? [Number(parsedArgs?.sourceId), Number(parsedArgs?.targetId)]
      .filter((n) => Number.isInteger(n) && n > 0)
      .sort((a, b) => a - b)
    : [];
  const run = mergeIds.length === 2 && mergeIds[0] !== mergeIds[1]
    ? withLock(`conv:${mergeIds[0]}`, () => withLock(`conv:${mergeIds[1]}`, exec))
    : key ? withLock(key, exec) : exec();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      const err: any = new Error(`接口执行超时（>${ACTION_TIMEOUT_MS}ms），请稍后重试`);
      err.status = 504;
      reject(err);
    }, ACTION_TIMEOUT_MS);
  });
  try {
    const result = await Promise.race([run, timeout]);
    const parsed = def.response.parse(result);
    recordAuditLog(actionName, parsedArgs, parsed, null, ip);
    return parsed;
  } catch (e) {
    recordAuditLog(actionName, parsedArgs, null, e, ip);
    throw e;
  } finally {
    clearTimeout(timer);
    /* v4.4.3：保存/导入设置后白名单配置缓存失效，下一次
       请求即按新名单判定（开启后名单外会话立即失效）。 */
    if (actionName === "saveSettings"
      || actionName === "importSettingsBundle") {
      staffIpAllowlistCache = null;
    }
  }
}

// ---------- 请求限流（按 IP 分三类固定窗口；0=关闭） ----------
const AUTH_ACTIONS = new Set([
  "login", "register", "loginWithCode", "sendVerificationCode",
  "resetPasswordWithCode", "quickLogin", "wechatLoginExchange", "verifyAccountPassword",
  /* v2.7.10：改密/改绑/双重认证开关同样要验当前密码，此前不在
     auth 限流组（走 general 3000/分），会话被窃后可高速试当前
     密码再改密接管账号；与 verifyAccountPassword 同口径收紧。 */
  "changeAccountPassword", "changeAccountPhone", "changeAccountEmail",
  "setTwoFactorEnabled",
  /* v4.3.8：双重认证绑定/确认/恢复码/重置/二步登录校验
     与登录同口径进 auth 限流，防高速试 6 位码。 */
  "beginTwoFactorSetup", "confirmTwoFactorSetup",
  "regenerateTwoFactorRecoveryCodes", "resetAccountTwoFactor",
  "verifyTwoFactorLogin",
  "getMemberInvite", "acceptMemberInvite", // v4.9.3 邀请令牌试探进 auth 限流
]);
/* 访客高频动作（发消息/心跳，多访客共用出口 IP 时量大）与低频敏感动作
   （建会话/领令牌/回应邀请，防刷）分开限流 */
/* v4.1.3：setTyping 访客每 2.5 秒续报，与发消息/心跳同高频桶
   （只写进程内存临时状态、不落库，防刷面与心跳同级）。 */
const VISITOR_ACTIONS = new Set(["visitorSend", "visitorHeartbeat", "sendImageMessage", "getVisitorConfig", "getWorkHoursStatus", "setTyping",
  /* v4.1.9：访客已读上报只推进本会话水位（前端按新消息去重
     上报），与发消息/心跳同高频桶；客服上报走 general。 */
  "markConversationRead"]);
const VISITOR_SENSITIVE_ACTIONS = new Set([
  "visitorStart", "respondInvite", "getVisitorToken",
  "createChatTransfer", "claimChatTransfer", "returnChatTransfer",
  /* v4.1.7：AI 回答反馈「没解决」会转人工+记未匹配问题，
     低频敏感动作进敏感桶（默认 30 次/分钟/IP），防刷转人工。 */
  "submitAiFeedback",
  /* v4.3.9：访客自助问答未登录可搜全库启用条目，进敏感桶
     （默认 30 次/分钟/IP）防整库拖取刷屏；前端按提交搜索
     不逐字请求，正常访客够用。 */
  "searchHelpCenter",
  /* v4.4.4：自助问答展开计数是写动作（不进 READ_ONLY），
     未登录可调，进敏感桶防刷知识命中数。 */
  "recordHelpCenterView",
  /* v4.7.8：自助答案反馈未登录可写，进敏感桶防刷
     解决率（同一访客同条目唯一一行兜底）。 */
  "submitHelpCenterFeedback",
  /* v4.5.6：访客预约回访留联系方式进敏感桶防刷回访池。 */
  "requestCallback",
  "rateTicket", // v4.6.5 访客评价工单进敏感桶防刷评价
  "urgeTicket", // v4.7.5 访客催单进敏感桶防刷催单
  "respondTicketResolution", // v4.8.4 访客确认/重开进敏感桶防刷重开
  /* v4.6.0：邮件入站建工单进敏感桶（默认 30 次/
     分钟/IP）防刷单，邮件服务商正常转发够用。 */
  "inboundEmail",
]);
const rateBuckets = new Map<string, { windowStart: number; count: number }>();
/* v2.7.12：访客模式（无登录会话）的留言工单/结束评价/撤回此前走
   general 3000/分，访客可高速刷工单与评价；按 visitor-sensitive
   收紧。客服带会话调用同名动作不受影响。
   v4.0.5：访客模式翻译/发起通话同口径收紧——翻译每次真实调用
   管理员自备的翻译 Webhook（外部服务成本），发起通话每次建响铃
   记录+系统消息并弹全局来电，此前同走 general 3000/分（实测
   敏感限流设 5/分时访客翻译/发起通话各 8 次全 200）。客服带
   登录会话翻译/发起通话不带 visitorToken，不受影响；信令/轮询
   等高频通话动作不收紧。
   v4.0.6：访客发真实图片同口径收紧——每张 ≤5MB 落盘 blobs
   （附件保留默认永久），配了 OCR 时还自动调用管理员自备 OCR
   Webhook，此前 sendImageMessage 整入口同走 visitor 3000/分
   高频桶（实测敏感限流设 5/分时访客连发 8 张真实图片全 200、
   落盘 8 份），单个访客令牌即可高速刷满免费托管磁盘与 OCR
   成本。表情不落盘不提取、客服发图带登录会话，均不收紧。 */
const VISITOR_MODE_SENSITIVE_ACTIONS = new Set([
  "saveTicket", "updateConversation", "recallMessage",
  "editMessage", // v4.5.5 访客编辑同撤回进敏感桶，客服带会话不受影响
  "cancelCallbackRequest", // v4.5.6 访客取消预约进敏感桶，客服带会话不带令牌不受影响
  "translateMessage", "startCall",
  /* v4.2.6：访客导出完整聊天记录是低频大响应，进敏感桶防刷；
     带 visitorToken 一律访客模式计，客服导出不带令牌不受影响。 */
  "exportConversationTranscript",
  /* v4.9.0：访客导出个人数据副本是低频大响应，
     进敏感桶防刷（带 visitorToken 一律访客模式
     计，无令牌的代导尝试同样进桶）。 */
  "exportMyData",
]);
function rateLimit(
  ip: string, action: string, args?: any,
): { ok: boolean; retryAfterSec: number } {
  /* v4.0.5：访客模式判定认 visitorToken——翻译/发起通话的动作层
     对无效 sessionToken 按访客模式回退（optionalAuthStrict），
     只看 sessionToken 是否为空时，访客塞一个伪造 sessionToken
     即可绕回 general 限流；带 visitorToken 的调用一律按访客
     模式计，客服正常调用不带 visitorToken 不受影响。 */
  const visitorModeSensitive = VISITOR_MODE_SENSITIVE_ACTIONS.has(action)
    && (!args?.sessionToken || Boolean(args?.visitorToken));
  /* v4.0.6：访客真实图片（非表情）进敏感桶。访客模式判定认
     senderRole="visitor"（动作层 resolvePartyRole 对显式访客
     角色不看 sessionToken，塞伪造/真实会话都按访客落盘）与
     visitorToken（成功发图必须出示本对话令牌），无会话亦然；
     客服发图 senderRole="agent"/只带登录会话不带访客令牌，
     不受影响；表情 sticker 不落盘不提取，走原 visitor 桶。 */
  const visitorImageSensitive = action === "sendImageMessage"
    && !args?.sticker
    && (args?.senderRole === "visitor" || Boolean(args?.visitorToken)
      || !args?.sessionToken);
  /* v4.1.8：访客发文件同口径进敏感桶——每份 ≤5MB 落盘 blobs，
     与发真实图片同防刷磁盘面；访客模式判定认 senderRole/令牌，
     塞伪造 sessionToken 不能绕回高频桶，客服发文件不受影响。 */
  const visitorFileSensitive = action === "sendFileMessage"
    && (args?.senderRole === "visitor" || Boolean(args?.visitorToken)
      || !args?.sessionToken);
  /* v4.5.3：访客发语音同口径进敏感桶——每条 ≤5MB 落盘
     blobs，与发文件同防刷磁盘面；客服发语音不受影响。 */
  const visitorVoiceSensitive = action === "sendVoiceMessage"
    && (args?.senderRole === "visitor" || Boolean(args?.visitorToken)
      || !args?.sessionToken);
  const limit = AUTH_ACTIONS.has(action) ? RATE_AUTH
    : VISITOR_SENSITIVE_ACTIONS.has(action) || visitorModeSensitive
      || visitorImageSensitive || visitorFileSensitive
      || visitorVoiceSensitive
      ? RATE_VISITOR_SENSITIVE
    : VISITOR_ACTIONS.has(action) ? RATE_VISITOR : RATE_GENERAL;
  if (!limit) return { ok: true, retryAfterSec: 0 };
  const cls = AUTH_ACTIONS.has(action) ? "auth"
    : VISITOR_SENSITIVE_ACTIONS.has(action) || visitorModeSensitive
      || visitorImageSensitive || visitorFileSensitive
      || visitorVoiceSensitive
      ? "visitor-sensitive"
    : VISITOR_ACTIONS.has(action) ? "visitor" : "general";
  const key = `${ip}|${cls}`;
  const now = Date.now();
  let b = rateBuckets.get(key);
  if (!b || now - b.windowStart >= 60000) {
    b = { windowStart: now, count: 0 };
    rateBuckets.set(key, b);
  }
  b.count++;
  if (b.count > limit) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((b.windowStart + 60000 - now) / 1000)) };
  }
  return { ok: true, retryAfterSec: 0 };
}
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of rateBuckets) if (now - b.windowStart >= 120000) rateBuckets.delete(k);
}, 60000).unref?.();
/* v2.7.7 过期数据清理：此前过期会话只在本人再访问时删、验证码行
   永不删，长期运行两表无界增长（每次登录/发码留一行）。
   每小时清：已过期会话；7 天前的验证码（频控只看 24 小时窗口，
   留 7 天不影响口径）；v2.7.8 起加 7 天前的通话信令。
   visitor_tokens 过期行故意保留（删了 getVisitorToken 会误判
   从未签发可枚举补发，见 actions 注释）。 */
function pruneExpiredAuthRows() {
  try {
    const now = Date.now();
    sqlite.query("DELETE FROM sessions WHERE expires_at <= ?").run(now);
    /* v4.3.8：过期二步挑战一并清理，不无界堆积 */
    try {
      sqlite.query("DELETE FROM two_factor_challenges WHERE expires_at <= ?").run(now);
    } catch { /* 迁移未跑时表不存在，忽略 */ }
    sqlite.query("DELETE FROM verification_codes WHERE created_at < ?")
      .run(now - 7 * 86400000);
    /* v2.7.8：通话信令（SDP/ICE，含双方 IP）只在通话期间有用，
       此前永不清理、无界堆积且长期留存网络地址；7 天前的删掉，
       通话历史（call_sessions）不受影响 */
    sqlite.query("DELETE FROM call_signals WHERE created_at < ?")
      .run(now - 7 * 86400000);
    /* v2.7.10：访客事件/邀请/已读通知此前永不清理——心跳是未
       鉴权接口，刷随机 visitorId 即可无界写 visitor_events
       撑爆磁盘。180 天前的访客事件、已处理邀请、已读通知删掉
       （历史画像只看近 100 条事件，口径不受影响）。 */
    sqlite.query("DELETE FROM visitor_events WHERE created_at < ?")
      .run(now - 180 * 86400000);
    sqlite.query(
      "DELETE FROM visitor_invites WHERE status <> 'pending' AND created_at < ?")
      .run(now - 180 * 86400000);
    sqlite.query(
      "DELETE FROM agent_notifications WHERE is_read = 1 AND created_at < ?")
      .run(now - 180 * 86400000);
    /* v4.3.3：操作审计保留 365 天，超期清理防无界增长 */
    sqlite.query("DELETE FROM audit_logs WHERE created_at < ?")
      .run(now - 365 * 86400000);
  } catch { /* 表未迁移等异常不影响服务，下轮再试 */ }
}
setTimeout(pruneExpiredAuthRows, 1000).unref?.();
setInterval(pruneExpiredAuthRows, 3600000).unref?.();
/* v2.8.8 数据保留：按设置 conversationRetentionDays /
   attachmentRetentionDays 每小时清理（0=永久保留默认不删）；
   与过期行清理同节奏，失败下轮再试不影响服务。 */
function pruneRetention() {
  void runRetentionCleanup(makeCtx(undefined)).catch(() => { /* 下轮再试 */ });
}
setTimeout(pruneRetention, 5000).unref?.();
setInterval(pruneRetention, 3600000).unref?.();

function clientIp(req: Request, server: any): string {
  const peer: string = server?.requestIP?.(req)?.address ?? "";
  const peerIsLoopback = peer === "127.0.0.1" || peer === "::1" || peer === "::ffff:127.0.0.1";
  // 本机 Nginx 反代时对端是 loopback，X-Forwarded-For 只能由本机代理写入，可信；
  // 直连部署时对端是真实 IP，忽略可伪造的 XFF（除非显式 TRUST_PROXY=true）
  if (TRUST_PROXY || peerIsLoopback) {
    // 本机 Nginx 配置 X-Real-IP 为 $remote_addr（覆写，不可伪造）优先；
    // X-Forwarded-For 是追加式（$proxy_add_x_forwarded_for），首项可由
    // 客户端伪造绕过限流，只能取最后一跳（本机代理写入的真实地址）。
    const validIp = (v: string | undefined): string =>
      v && v.length <= 45 && /^[0-9a-fA-F.:]+$/.test(v) ? v : "";
    const real = validIp(req.headers.get("x-real-ip")?.trim());
    if (real) return real;
    const hops = (req.headers.get("x-forwarded-for") ?? "")
      .split(",").map((h) => h.trim()).filter(Boolean);
    const last = validIp(hops[hops.length - 1]);
    if (last) return last;
  }
  return peer || "unknown";
}

// ---------- 自动备份（VACUUM INTO 在线一致性备份，保留最近 N 份） ----------
const BACKUP_DIR = join(DATA_DIR, "backups");
let lastBackupAt: string | null = null;
let lastBlobsBackupAt: string | null = null;
/* v2.7.6 最近一次备份校验/恢复演练结果（进程内，/health 细项可见） */
let lastBackupVerify: { at: string; stamp: string; ok: boolean } | null = null;
let backupVerifyInFlight = false;
function listBackups(): string[] {
  if (!existsSync(BACKUP_DIR)) return [];
  return readdirSync(BACKUP_DIR).filter((f) => /^juzhong-\d{8}-\d{6}\.db$/.test(f)).sort();
}
function listBlobBackups(): string[] {
  if (!existsSync(BACKUP_DIR)) return [];
  return readdirSync(BACKUP_DIR)
    .filter((f) => /^juzhong-blobs-\d{8}-\d{6}\.tar\.gz$/.test(f)).sort();
}
function listBackupManifests(): string[] {
  if (!existsSync(BACKUP_DIR)) return [];
  return readdirSync(BACKUP_DIR)
    .filter((f) => /^juzhong-\d{8}-\d{6}\.manifest\.json$/.test(f)).sort();
}
/* v2.0.0：把 data/blobs/ 打成 ustar.gz（自研打包，不依赖系统 tar，
   Windows/精简镜像也能跑）。条目路径为 blobs/<相对路径>，恢复时在
   data/ 下解开即还原 data/blobs/。符号链接不跟随（防备份把数据目录
   外的文件带出去），只打普通文件与目录。 */
function tarHeader(name: string, size: number, type: "0" | "5", mtimeSec: number): Buffer {
  const buf = Buffer.alloc(512, 0);
  let prefix = "";
  let field = name;
  if (Buffer.byteLength(name) > 100) {
    const idx = name.lastIndexOf("/", name.length - 2);
    prefix = name.slice(0, idx);
    field = name.slice(idx + 1);
    if (Buffer.byteLength(field) > 100 || Buffer.byteLength(prefix) > 155) {
      throw new Error(`备份文件路径过长，无法打包: ${name}`);
    }
  }
  buf.write(field, 0, 100, "utf8");
  buf.write(type === "5" ? "0000755\0" : "0000644\0", 100, 8, "ascii");
  buf.write("0000000\0", 108, 8, "ascii");
  buf.write("0000000\0", 116, 8, "ascii");
  buf.write(size.toString(8).padStart(11, "0") + "\0", 124, 12, "ascii");
  buf.write(mtimeSec.toString(8).padStart(11, "0") + "\0", 136, 12, "ascii");
  buf.write("        ", 148, 8, "ascii");
  buf.write(type, 156, 1, "ascii");
  buf.write("ustar\0", 257, 6, "ascii");
  buf.write("00", 263, 2, "ascii");
  if (prefix) buf.write(prefix, 345, 155, "utf8");
  let sum = 0;
  for (const b of buf) sum += b;
  buf.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8, "ascii");
  return buf;
}
async function packBlobsTarGz(outFile: string): Promise<{ files: number; bytes: number }> {
  const entries: { abs: string; name: string; isDir: boolean; size: number; mtimeSec: number }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const abs = join(dir, name);
      const st = statSync(abs);
      const rel = relative(BLOBS_DIR, abs).split(sep).join("/");
      if (st.isDirectory()) {
        entries.push({ abs, name: `blobs/${rel}/`, isDir: true, size: 0,
          mtimeSec: Math.floor(st.mtimeMs / 1000) });
        walk(abs);
      } else if (st.isFile()) {
        entries.push({ abs, name: `blobs/${rel}`, isDir: false, size: st.size,
          mtimeSec: Math.floor(st.mtimeMs / 1000) });
      }
    }
  };
  if (existsSync(BLOBS_DIR)) walk(BLOBS_DIR);
  const tmpFile = `${outFile}.tmp-${process.pid}`;
  const gzip = createGzip({ level: 6 });
  const out = createWriteStream(tmpFile, { mode: 0o600 });
  const done = new Promise<void>((resolveDone, rejectDone) => {
    out.on("finish", resolveDone);
    out.on("error", rejectDone);
    gzip.on("error", rejectDone);
  });
  gzip.pipe(out);
  const write = async (chunk: Buffer) => {
    if (!gzip.write(chunk)) await new Promise((r) => gzip.once("drain", r));
  };
  let files = 0;
  let bytes = 0;
  for (const e of entries) {
    await write(tarHeader(e.name, e.isDir ? 0 : e.size, e.isDir ? "5" : "0", e.mtimeSec));
    if (!e.isDir) {
      files++;
      bytes += e.size;
      for await (const chunk of createReadStream(e.abs)) {
        await write(chunk as Buffer);
      }
      const pad = (512 - (e.size % 512)) % 512;
      if (pad) await write(Buffer.alloc(pad, 0));
    }
  }
  await write(Buffer.alloc(1024, 0)); // tar 结束双零块
  gzip.end();
  await done;
  renameSync(tmpFile, outFile);
  try { chmodSync(outFile, 0o600); } catch { /* 非 POSIX 平台忽略 */ }
  return { files, bytes };
}
type BackupResult = {
  stamp: string; manifest: string;
  files: { name: string; sizeBytes: number; sha256: string }[];
} | null;
/* v2.7.12 备份串行队列：手动备份撞上自动备份（启动/定时）时排队
   等待前一份完成后再备一份新的，不再直接 409 让管理员重试；
   每位调用方都拿到自己那一份的结果。队列只串行备份本身，
   不阻塞其他请求。 */
let backupQueue: Promise<unknown> = Promise.resolve();
function runBackup(reason: string): Promise<BackupResult> {
  const run = backupQueue.then(
    () => runBackupOnce(reason),
    () => runBackupOnce(reason),
  );
  backupQueue = run.catch(() => null);
  return run;
}
async function runBackupOnce(reason: string): Promise<BackupResult> {
  const tmpFiles: string[] = [];
  try {
    mkdirSync(BACKUP_DIR, { recursive: true });
    /* v2.7.4 备份原子发布：先清上次崩溃残留的 .tmp-* 半成品，
       正式备份名只在文件完整落盘+校验通过后经 rename 出现，
       轮转/恢复/异地同步永远看不到半成品。 */
    for (const f of readdirSync(BACKUP_DIR)) {
      if (/\.tmp-\d+$/.test(f)) rmSync(join(BACKUP_DIR, f), { force: true });
    }
    let stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
    // 同一秒内已有备份（定时与手动撞车）时等到下一秒，避免清单哈希
    // 对应旧数据库、误以为新数据已备份
    while (existsSync(join(BACKUP_DIR, `juzhong-${stamp}.db`))) {
      await new Promise((r) => setTimeout(r, 1100));
      stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
    }
    const file = join(BACKUP_DIR, `juzhong-${stamp}.db`);
    if (!existsSync(file)) {
      const tmpDb = `${file}.tmp-${process.pid}`;
      tmpFiles.push(tmpDb);
      sqlite.exec(`VACUUM INTO '${tmpDb.replace(/'/g, "''")}'`);
      // 发布前完整性校验：坏备份宁可本次失败，也不能顶掉轮转里的好备份
      const check = new Database(tmpDb, { readonly: true });
      try {
        const row = check.query("PRAGMA integrity_check").get() as { integrity_check?: string } | null;
        if (row?.integrity_check !== "ok") {
          throw new Error(`备份完整性校验未通过: ${row?.integrity_check ?? "无结果"}`);
        }
      } finally { check.close(); }
      const fd = openSync(tmpDb, "r");
      try { fsyncSync(fd); } finally { closeSync(fd); }
      renameSync(tmpDb, file);
      tmpFiles.splice(tmpFiles.indexOf(tmpDb), 1);
    }
    // 备份含账号哈希与渠道密钥，只给属主读写
    try { chmodSync(file, 0o600); } catch { /* 非 POSIX 平台忽略 */ }
    let blobsFile: string | null = null;
    let blobsInfo: { files: number; bytes: number } | null = null;
    if (BACKUP_BLOBS) {
      blobsFile = join(BACKUP_DIR, `juzhong-blobs-${stamp}.tar.gz`);
      if (!existsSync(blobsFile)) {
        blobsInfo = await packBlobsTarGz(blobsFile);
      }
      lastBlobsBackupAt = new Date().toISOString();
    }
    lastBackupAt = new Date().toISOString();
    /* v2.7.0 备份校验清单：与数据库/blobs 包同时间戳，记录大小与
       SHA-256，恢复前可验完整性。主密钥故意不进备份（与数据库放
       一起会抵消落库加密），清单与 /health 明示须单独保管。 */
    const manifestFile = join(BACKUP_DIR, `juzhong-${stamp}.manifest.json`);
    const manifestFiles = [];
    for (const f of [file, ...(blobsFile ? [blobsFile] : [])]) {
      manifestFiles.push({
        name: f.split(/[\\/]/).pop(),
        sizeBytes: statSync(f).size,
        sha256: await sha256FileHex(f),
      });
    }
    const tmpManifest = `${manifestFile}.tmp-${process.pid}`;
    tmpFiles.push(tmpManifest);
    writeFileSync(tmpManifest, JSON.stringify({
      product: "juzhong-kefu", version: VERSION, createdAt: lastBackupAt,
      stamp, files: manifestFiles,
      masterKeyIncluded: false,
      masterKeyNote: "主密钥不在备份内：换机恢复须单独带走 data/.master-key（或 .env 的 SECRET_ENCRYPTION_KEY），否则已加密密钥无法解密、需重新录入",
    }, null, 2) + "\n", { mode: 0o600 });
    const mfd = openSync(tmpManifest, "r");
    try { fsyncSync(mfd); } finally { closeSync(mfd); }
    renameSync(tmpManifest, manifestFile);
    tmpFiles.splice(tmpFiles.indexOf(tmpManifest), 1);
    try { chmodSync(manifestFile, 0o600); } catch { /* 非 POSIX 平台忽略 */ }
    const all = listBackups();
    for (const old of all.slice(0, Math.max(0, all.length - BACKUP_KEEP))) {
      rmSync(join(BACKUP_DIR, old), { force: true });
      const oldStamp = old.slice(8, 23);
      rmSync(join(BACKUP_DIR, `juzhong-blobs-${oldStamp}.tar.gz`), { force: true });
      rmSync(join(BACKUP_DIR, `juzhong-${oldStamp}.manifest.json`), { force: true });
      // v1.9.0 及以前 BACKUP_BLOBS 的目录式拷贝一并轮转清理
      rmSync(join(BACKUP_DIR, `blobs-${oldStamp}`), { recursive: true, force: true });
    }
    // blobs 包与数据库同保留份数（单独轮转，防时间戳错位时无限积压）
    const blobAll = listBlobBackups();
    for (const old of blobAll.slice(0, Math.max(0, blobAll.length - BACKUP_KEEP))) {
      rmSync(join(BACKUP_DIR, old), { force: true });
    }
    log("info", "数据库备份完成", {
      reason, file, kept: Math.min(all.length, BACKUP_KEEP),
      blobs: BACKUP_BLOBS
        ? { file: blobsFile, files: blobsInfo?.files ?? null, bytes: blobsInfo?.bytes ?? null }
        : "关（BACKUP_BLOBS=false）",
    });
    uploadBackupRemote(file, "db");
    if (blobsFile) uploadBackupRemote(blobsFile, "blobs");
    uploadBackupRemote(manifestFile, "manifest");
    return {
      stamp,
      manifest: manifestFile.split(/[\\/]/).pop() as string,
      files: manifestFiles as { name: string; sizeBytes: number; sha256: string }[],
    };
  } catch (e) {
    // 失败清掉本次临时文件，不留半成品；已发布的好备份不受影响
    for (const f of tmpFiles) { try { rmSync(f, { force: true }); } catch { /* 清理失败下次备份再清 */ } }
    log("error", "数据库备份失败", { reason, error: (e as Error).message });
    return null;
  }
}
/* v2.7.6 备份完整性校验 + 恢复演练（管理员 POST /admin/backup/verify）：
   按校验清单逐文件验大小与 SHA-256，数据库做 integrity_check/
   foreign_key_check 与核心表计数，blobs 包流式解压验 tar 头校验和与
   条目路径安全，最后把数据库拷到隔离演练目录实际打开读一遍（不碰
   线上库），演练目录用完即删。任一项不过 ok=false 并逐项说明，
   不把「文件在」冒充「能恢复」。 */
type BackupCheck = { name: string; ok: boolean; detail: string };
async function inspectBlobsTarGz(
  file: string,
): Promise<{ files: number; bytes: number; unsafe: string[] }> {
  let files = 0;
  let bytes = 0;
  const unsafe: string[] = [];
  let buf = Buffer.alloc(0);
  let dataLeft = 0; // 当前条目数据+填充剩余字节
  let sawEnd = false;
  const gunzip = createGunzip();
  const source = createReadStream(file);
  source.pipe(gunzip);
  for await (const chunk of gunzip) {
    buf = Buffer.concat([buf, chunk as Buffer]);
    for (;;) {
      if (dataLeft > 0) {
        const take = Math.min(dataLeft, buf.length);
        buf = buf.subarray(take);
        dataLeft -= take;
        if (dataLeft > 0) break;
        continue;
      }
      if (buf.length < 512) break;
      const header = buf.subarray(0, 512);
      buf = buf.subarray(512);
      if (header.every((b) => b === 0)) { sawEnd = true; continue; }
      // tar 头校验和：chksum 字段按空格计
      let sum = 0;
      for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 0x20 : (header[i] ?? 0);
      const stored = parseInt(
        header.subarray(148, 156).toString("ascii").replace(/\0.*$/, "").trim(), 8);
      const nameField = header.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
      const prefix = header.subarray(345, 500).toString("utf8").replace(/\0.*$/, "");
      const name = prefix ? `${prefix}/${nameField}` : nameField;
      const size = parseInt(
        header.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim() || "0", 8);
      const type = String.fromCharCode(header[156] ?? 0);
      if (!Number.isFinite(size) || size < 0) throw new Error(`blobs 包条目大小不合法: ${name}`);
      if (stored !== sum) throw new Error(`blobs 包 tar 头校验和不符: ${name}`);
      if (!name.startsWith("blobs/") || name.split("/").some((s) => s === "..")
        || name.startsWith("/")) {
        unsafe.push(name);
      }
      if (type === "0" || type === "\0") { files++; bytes += size; }
      dataLeft = size + ((512 - (size % 512)) % 512);
    }
  }
  if (!sawEnd) throw new Error("blobs 包缺少 tar 结束标记（可能截断）");
  return { files, bytes, unsafe };
}
async function verifyBackup(requestedStamp: string): Promise<
  | { status: 200; body: Record<string, unknown> }
  | { status: 400 | 404 | 409; body: { error: string } }
> {
  if (backupVerifyInFlight) {
    return { status: 409, body: { error: "备份校验正在进行，请稍后再试" } };
  }
  const manifests = listBackupManifests();
  const stamp = requestedStamp
    || (manifests.at(-1)?.slice(8, 23) ?? "");
  if (!stamp) {
    return { status: 404, body: { error: "尚无带校验清单的备份可校验，请先做一次备份" } };
  }
  if (!/^\d{8}-\d{6}$/.test(stamp)) {
    return { status: 400, body: { error: "stamp 格式应为 YYYYMMDD-HHmmss" } };
  }
  const manifestFile = join(BACKUP_DIR, `juzhong-${stamp}.manifest.json`);
  if (!existsSync(manifestFile)) {
    return { status: 404, body: { error: `找不到 ${stamp} 的备份校验清单` } };
  }
  backupVerifyInFlight = true;
  const checks: BackupCheck[] = [];
  const add = (name: string, ok: boolean, detail: string) =>
    checks.push({ name, ok, detail });
  let manifest: any = null;
  let counts: Record<string, number> | null = null;
  const drillDir = join(BACKUP_DIR, `.drill-${process.pid}-${Date.now()}`);
  try {
    try {
      manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
      add("清单可解析", manifest?.product === "juzhong-kefu" && manifest?.stamp === stamp,
        `版本 ${manifest?.version ?? "?"}，备份时间 ${manifest?.createdAt ?? "?"}`);
    } catch (e) {
      add("清单可解析", false, (e as Error).message);
    }
    add("主密钥不在备份内", manifest?.masterKeyIncluded === false,
      "换机恢复须单独带走 data/.master-key 或 .env 的 SECRET_ENCRYPTION_KEY");
    const files: any[] = Array.isArray(manifest?.files) ? manifest.files : [];
    add("清单含数据库文件", files.some((f) => String(f?.name ?? "").endsWith(".db")),
      `清单共 ${files.length} 个文件`);
    let dbEntry: any = null;
    let blobsEntry: any = null;
    for (const f of files) {
      const name = String(f?.name ?? "");
      if (!/^juzhong-(blobs-)?\d{8}-\d{6}\.(db|tar\.gz)$/.test(name)
        || !name.includes(stamp)) {
        add(`清单条目 ${name || "(空)"}`, false, "文件名与时间戳不匹配，拒绝校验该条目");
        continue;
      }
      if (name.endsWith(".db")) dbEntry = f;
      if (name.endsWith(".tar.gz")) blobsEntry = f;
      const file = join(BACKUP_DIR, name);
      if (!existsSync(file)) { add(name, false, "文件缺失"); continue; }
      const size = statSync(file).size;
      if (size !== f.sizeBytes) {
        add(name, false, `大小不一致：清单 ${f.sizeBytes}，实际 ${size}`);
        continue;
      }
      const digest = await sha256FileHex(file);
      add(name, digest === String(f.sha256 ?? "").toLowerCase(),
        digest === String(f.sha256 ?? "").toLowerCase()
          ? `大小与 SHA-256 一致（${size} 字节）` : "SHA-256 不一致，文件已损坏或被替换");
    }
    if (dbEntry && existsSync(join(BACKUP_DIR, dbEntry.name))) {
      const dbFile = join(BACKUP_DIR, dbEntry.name);
      try {
        const check = new Database(dbFile, { readonly: true });
        try {
          const integrity = (check.query("PRAGMA integrity_check").get() as any)
            ?.integrity_check;
          add("数据库 integrity_check", integrity === "ok", String(integrity ?? "无结果"));
          const fk = check.query("PRAGMA foreign_key_check").all() as unknown[];
          add("数据库 foreign_key_check", fk.length === 0,
            fk.length === 0 ? "无外键违规" : `${fk.length} 处外键违规`);
          const tables = new Set((check.query(
            "SELECT name FROM sqlite_master WHERE type = 'table'").all() as any[])
            .map((r) => r.name));
          const core = ["accounts", "conversations", "settings", "__migrations"];
          const missing = core.filter((t) => !tables.has(t));
          add("核心表齐全", missing.length === 0,
            missing.length === 0 ? core.join(" / ") : `缺 ${missing.join(" / ")}`);
          if (missing.length === 0) {
            const countOf = (t: string) =>
              (check.query(`SELECT COUNT(*) AS c FROM ${t}`).get() as any).c as number;
            counts = {
              accounts: countOf("accounts"), conversations: countOf("conversations"),
              migrations: countOf("__migrations"),
            };
          }
        } finally { check.close(); }
      } catch (e) {
        add("数据库可打开", false, (e as Error).message);
      }
      /* 恢复演练：拷到隔离目录按恢复后的样子打开读核心数据，
         证明这份备份真能当数据库用；线上库全程不碰。 */
      try {
        mkdirSync(drillDir, { recursive: true });
        const drillDb = join(drillDir, "juzhong.db");
        writeFileSync(drillDb, readFileSync(dbFile), { mode: 0o600 });
        const drillHash = await sha256FileHex(drillDb);
        const drill = new Database(drillDb, { readonly: true });
        try {
          const integrity = (drill.query("PRAGMA integrity_check").get() as any)
            ?.integrity_check;
          const settingsRow = drill.query("SELECT COUNT(*) AS c FROM settings").get() as any;
          add("恢复演练（隔离目录打开备份库）",
            integrity === "ok" && drillHash === String(dbEntry.sha256).toLowerCase(),
            `integrity=${integrity}，settings 行数=${settingsRow?.c ?? "?"}，演练副本哈希与清单一致=${drillHash === String(dbEntry.sha256).toLowerCase()}`);
        } finally { drill.close(); }
      } catch (e) {
        add("恢复演练（隔离目录打开备份库）", false, (e as Error).message);
      }
    }
    if (blobsEntry && existsSync(join(BACKUP_DIR, blobsEntry.name))) {
      try {
        const info = await inspectBlobsTarGz(join(BACKUP_DIR, blobsEntry.name));
        add("blobs 包可解开且路径安全", info.unsafe.length === 0,
          info.unsafe.length === 0
            ? `${info.files} 个文件，共 ${info.bytes} 字节`
            : `不安全条目: ${info.unsafe.slice(0, 3).join(", ")}`);
      } catch (e) {
        add("blobs 包可解开且路径安全", false, (e as Error).message);
      }
    } else if (BACKUP_BLOBS) {
      add("blobs 包", false,
        "清单无 blobs 包（备份时 BACKUP_BLOBS=false？）：恢复后头像/聊天图片会缺失");
    }
    const ok = checks.length > 0 && checks.every((c) => c.ok);
    lastBackupVerify = { at: new Date().toISOString(), stamp, ok };
    log(ok ? "info" : "warn", "备份校验/恢复演练完成", { stamp, ok });
    return {
      status: 200,
      body: {
        ok, stamp, version: manifest?.version ?? null,
        createdAt: manifest?.createdAt ?? null, checks, counts,
        masterKeyIncluded: false,
        note: ok
          ? "这份备份可用于恢复；换机恢复仍须单独带走主密钥"
          : "这份备份有校验未通过项，不要用它恢复；请先做一份新备份并排查原因",
      },
    };
  } finally {
    backupVerifyInFlight = false;
    try { rmSync(drillDir, { recursive: true, force: true }); } catch { /* 演练目录清理失败不影响结论 */ }
  }
}
/* v1.9.0 备份异地同步：本地备份成功后自动上传到 S3 兼容存储。
   自研 SigV4 签名 PUT（不引重型 SDK），失败按指数退避重试
   BACKUP_S3_RETRIES 次；状态进 /health 的 backup.remote，日志只记
   对象 key 与错误摘要，绝不记录密钥/签名。未配置时如实关闭。 */
const remoteBackup = {
  configured: BACKUP_S3_CONFIGURED,
  pending: false,
  lastAttemptAt: null as string | null,
  lastUploadAt: null as string | null,
  lastUploadKey: "",
  lastError: "",
  attempts: 0,
  // v2.0.0：blobs 包异地同步状态（与数据库分开记，任一失败不掩盖另一个）
  blobs: {
    pending: false,
    lastUploadAt: null as string | null,
    lastUploadKey: "",
    lastError: "",
  },
  manifest: {
    pending: false,
    lastUploadAt: null as string | null,
    lastUploadKey: "",
    lastError: "",
  },
};
let remoteUploadChain: Promise<void> = Promise.resolve();
function uploadBackupRemote(file: string, kind: "db" | "blobs" | "manifest" = "db") {
  if (!BACKUP_S3_CONFIGURED) return;
  remoteUploadChain = remoteUploadChain
    .then(() => doUploadBackupRemote(file, kind))
    .catch(() => { /* doUpload 内部已记录状态与日志 */ });
}
async function sha256FileHex(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}
async function doUploadBackupRemote(file: string, kind: "db" | "blobs" | "manifest" = "db") {
  const key = BACKUP_S3_PREFIX + file.split(/[\\/]/).pop();
  const size = statSync(file).size;
  const payloadHash = await sha256FileHex(file);
  const encodedKey = key.split("/").map(encodeURIComponent).join("/");
  const endpoint = new URL(BACKUP_S3_ENDPOINT);
  const url = BACKUP_S3_PATH_STYLE
    ? `${BACKUP_S3_ENDPOINT}/${encodeURIComponent(BACKUP_S3_BUCKET)}/${encodedKey}`
    : `${endpoint.protocol}//${BACKUP_S3_BUCKET}.${endpoint.host}${endpoint.pathname.replace(/\/$/, "")}/${encodedKey}`;
  remoteBackup.pending = true;
  if (kind === "blobs") remoteBackup.blobs.pending = true;
  if (kind === "manifest") remoteBackup.manifest.pending = true;
  remoteBackup.attempts = 0;
  let lastError = "";
  try {
    for (let attempt = 1; attempt <= BACKUP_S3_RETRIES; attempt++) {
      remoteBackup.attempts = attempt;
      remoteBackup.lastAttemptAt = new Date().toISOString();
      try {
        const now = new Date();
        const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
        const dateStamp = amzDate.slice(0, 8);
        const parsed = new URL(url);
        const canonicalHeaders =
          `host:${parsed.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
        const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
        const canonicalRequest = [
          "PUT", parsed.pathname, "", canonicalHeaders, signedHeaders, payloadHash,
        ].join("\n");
        const scope = `${dateStamp}/${BACKUP_S3_REGION}/s3/aws4_request`;
        const stringToSign = [
          "AWS4-HMAC-SHA256", amzDate, scope,
          createHash("sha256").update(canonicalRequest).digest("hex"),
        ].join("\n");
        const hmac = (k: Buffer | string, data: string) =>
          createHmac("sha256", k).update(data).digest();
        const signingKey = hmac(
          hmac(hmac(hmac(`AWS4${BACKUP_S3_SECRET_ACCESS_KEY}`, dateStamp),
            BACKUP_S3_REGION), "s3"), "aws4_request");
        const signature = createHmac("sha256", signingKey)
          .update(stringToSign).digest("hex");
        const res = await fetch(url, {
          method: "PUT",
          headers: {
            authorization: `AWS4-HMAC-SHA256 Credential=${BACKUP_S3_ACCESS_KEY_ID}/${scope}, `
              + `SignedHeaders=${signedHeaders}, Signature=${signature}`,
            "x-amz-content-sha256": payloadHash,
            "x-amz-date": amzDate,
            "content-type": kind === "blobs"
              ? "application/gzip" : kind === "manifest" ? "application/json" : "application/octet-stream",
            "content-length": String(size),
          },
          body: Bun.file(file),
          signal: AbortSignal.timeout(BACKUP_S3_TIMEOUT_MS),
        });
        if (res.ok) {
          if (kind === "blobs") {
            remoteBackup.blobs.lastUploadAt = new Date().toISOString();
            remoteBackup.blobs.lastUploadKey = key;
            remoteBackup.blobs.lastError = "";
          } else if (kind === "manifest") {
            remoteBackup.manifest.lastUploadAt = new Date().toISOString();
            remoteBackup.manifest.lastUploadKey = key;
            remoteBackup.manifest.lastError = "";
          } else {
            remoteBackup.lastUploadAt = new Date().toISOString();
            remoteBackup.lastUploadKey = key;
            remoteBackup.lastError = "";
          }
          log("info", "备份已同步到异地存储", { key, kind, bytes: size, attempt });
          return;
        }
        const detail = (await res.text().catch(() => "")).slice(0, 200);
        lastError = `HTTP ${res.status}${detail ? ` ${detail}` : ""}`;
        // 4xx（鉴权/桶不存在等）重试无意义，立即停；429/408 与 5xx 重试
        const retryable = res.status >= 500 || res.status === 429 || res.status === 408;
        if (!retryable) break;
      } catch (e) {
        lastError = (e as Error).message;
      }
      if (attempt < BACKUP_S3_RETRIES) {
        log("warn", "备份异地同步失败，稍后重试", { key, attempt, error: lastError });
        const delay = Math.min(60000, BACKUP_S3_RETRY_DELAY_MS * 2 ** (attempt - 1));
        await new Promise((r) => setTimeout(r, delay));
      }
    }
    if (kind === "blobs") remoteBackup.blobs.lastError = redactSecrets(lastError);
    else if (kind === "manifest") remoteBackup.manifest.lastError = redactSecrets(lastError);
    else remoteBackup.lastError = redactSecrets(lastError);
    log("error", "备份异地同步失败（本地备份不受影响）",
      { key, kind, attempts: remoteBackup.attempts, error: lastError });
  } finally {
    remoteBackup.pending = false;
    if (kind === "blobs") remoteBackup.blobs.pending = false;
    if (kind === "manifest") remoteBackup.manifest.pending = false;
  }
}
if (BACKUP_ENABLED) {
  const existing = listBackups();
  const newest = existing[existing.length - 1];
  const newestAgeMs = newest
    ? Date.now() - statSync(join(BACKUP_DIR, newest)).mtimeMs
    : Infinity;
  if (newest) lastBackupAt = new Date(statSync(join(BACKUP_DIR, newest)).mtimeMs).toISOString();
  const blobBackups = listBlobBackups();
  const newestBlobs = blobBackups[blobBackups.length - 1];
  if (newestBlobs) {
    lastBlobsBackupAt = new Date(statSync(join(BACKUP_DIR, newestBlobs)).mtimeMs).toISOString();
  }
  if (newestAgeMs > BACKUP_INTERVAL_HOURS * 3600000) {
    setTimeout(() => void runBackup("startup"), newest ? 15000 : 1000).unref?.();
  }
  setInterval(() => void runBackup("schedule"), BACKUP_INTERVAL_HOURS * 3600000).unref?.();
  // 刚配好异地同步时不必等下一次定时备份：启动后先把最新一份本地备份传上去
  if (BACKUP_S3_CONFIGURED && newest) {
    setTimeout(() => uploadBackupRemote(join(BACKUP_DIR, newest), "db"), 5000).unref?.();
  }
  if (BACKUP_S3_CONFIGURED && BACKUP_BLOBS && newestBlobs) {
    setTimeout(() => uploadBackupRemote(join(BACKUP_DIR, newestBlobs), "blobs"), 6000).unref?.();
  }
} else if (BACKUP_S3_CONFIGURED) {
  log("warn", "已配置备份异地同步但 BACKUP_ENABLED=false，本地备份关闭则无可同步");
}

// ---------- 静态文件 ----------
const STATIC_MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
};
const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  // 通话需要同源摄像头/麦克风；定位等一律关。工作台禁止被任意网站
  // iframe 嵌入（SDK 在客户站点内运行、不嵌本页），防冒充客服发消息。
  "permissions-policy": "camera=(self), microphone=(self), geolocation=()",
  "x-frame-options": "SAMEORIGIN",
  "content-security-policy": "frame-ancestors 'self'",
};
function serveFile(file: string, immutable: boolean,
  headerOverrides: Record<string, string> = {}): Response {
  const ext = extname(file).toLowerCase();
  const merged: Record<string, string> = { ...SECURITY_HEADERS, ...headerOverrides };
  // 覆盖值为空串表示删除该头（如嵌入访客窗去掉 X-Frame-Options）
  for (const k of Object.keys(merged)) if (!merged[k]) delete merged[k];
  return new Response(Bun.file(file), {
    headers: {
      ...merged,
      "content-type": STATIC_MIME[ext] || "application/octet-stream",
      "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    },
  });
}
function safePublicPath(urlPath: string): string | null {
  // v2.7.7：畸形百分号编码（/%zz 等）decodeURIComponent 会抛 URIError
  // 把请求打成未处理异常，改为按不存在处理回落首页
  let decoded: string;
  try { decoded = decodeURIComponent(urlPath); } catch { return null; }
  if (decoded.includes("\0")) return null;
  const full = join(PUBLIC_DIR, decoded);
  if (!full.startsWith(PUBLIC_DIR + sep) && full !== PUBLIC_DIR) return null;
  return full;
}

// ---------- 健康检查（ok/version 兼容旧探活，细项供运维排查） ----------
const startedAt = Date.now();
function healthBody() {
  let dbOk = false;
  let migrations = 0;
  try {
    sqlite.query("SELECT 1").get();
    dbOk = true;
    migrations = (sqlite.query("SELECT COUNT(*) AS c FROM __migrations").get() as { c: number }).c;
  } catch { /* dbOk 保持 false */ }
  const sizeOf = (f: string) => { try { return statSync(f).size; } catch { return 0; } };
  let diskFreeBytes: number | null = null;
  try {
    const st = statfsSync(DATA_DIR);
    diskFreeBytes = st.bavail * st.bsize;
  } catch { /* 某些平台不支持 statfs，留 null 不编造 */ }
  return {
    ok: dbOk,
    version: VERSION,
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    db: { ok: dbOk, sizeBytes: sizeOf(DB_PATH), walBytes: sizeOf(DB_PATH + "-wal"), migrations },
    disk: { dataDirFreeBytes: diskFreeBytes },
    memory: { rssBytes: process.memoryUsage().rss },
    sse: { enabled: SSE_ENABLED, clients: sseClients.size },
    backup: {
      enabled: BACKUP_ENABLED, lastBackupAt, retained: listBackups().length,
      keep: BACKUP_KEEP,
      blobs: {
        enabled: BACKUP_BLOBS, lastBackupAt: lastBlobsBackupAt,
        retained: listBlobBackups().length,
      },
      manifest: {
        retained: listBackupManifests().length,
        latest: listBackupManifests().at(-1) ?? null,
      },
      verify: lastBackupVerify,
      masterKey: {
        present: existsSync(join(DATA_DIR, ".master-key"))
          || Boolean(process.env.SECRET_ENCRYPTION_KEY),
        includedInBackup: false,
      },
      remote: {
        ...remoteBackup,
        blobs: { ...remoteBackup.blobs },
        manifest: { ...remoteBackup.manifest },
      },
    },
    ai: {
      configured: Boolean(LLM_API_KEY && LLM_BASE_URL && LLM_MODEL),
      dailyLimit: LLM_DAILY_LIMIT, usedToday: aiUsageToday(),
      perMinuteLimit: LLM_PER_MINUTE_LIMIT, maxConcurrent: LLM_MAX_CONCURRENT,
      inFlight: llmInFlight,
      quota: aiQuotaHealth(),
    },
    inFlight,
    locks: { keys: locks.size, queued: [...lockDepths.values()].reduce((a, b) => a + b, 0) },
  };
}

/* 管理员会话判定（令牌哈希查库+角色+未改初始密码不放行）：
   /health 细项与 /admin/backup 共用。 */
function isAdminSession(req: Request): boolean {
  const token = req.headers.get("x-session-token") ?? "";
  if (!token) return false;
  try {
    const id = createHash("sha256").update(token).digest("hex");
    const row = sqlite.query(
      `SELECT a.role AS role, a.enabled AS enabled,
              a.must_change_password AS mustChange
       FROM sessions s JOIN accounts a ON a.id = s.account_id
       WHERE s.id = ? AND s.expires_at > ?`).get(id, Date.now()) as
      { role: string; enabled: number; mustChange: number } | null;
    return Boolean(row && row.role === "admin" && row.enabled === 1
      && row.mustChange === 0);
  } catch { return false; }
}

/* v2.7.7：管理接口与 /actions 同口径跨站校验（自定义头本已挡简单
   CSRF，再加 Origin 同源校验防 DNS rebinding 类跨站触发备份/校验） */
function crossSiteRejected(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).host !== (req.headers.get("host") || ""); }
  catch { return true; }
}

/* v4.5.2 开放 API（只读）：客户自有 CRM/ERP 用管理员
   创建的 API 密钥同步工单/会话/统计，不再共用客服
   账号密码或人工导 CSV。唯一口径：只认 x-api-key 头
   （或 Authorization: Bearer），明文只比 SHA-256
   哈希，缺失/伪造/已吊销/已过期同文案 401 不区分
   防枚举，范围不足 403；只读 GET，演示数据与已合并
   会话不下发，不带消息正文/内部备注/交接摘要；按
   密钥限流（无效密钥按 IP），最近使用时刻节流落库。
   写操作一律不开放，外部系统不能借此改数据。 */
const openApiBuckets = new Map<string, { windowStart: number; count: number }>();
function openApiRateOk(bucketKey: string): boolean {
  if (!RATE_OPEN_API) return true;
  const now = Date.now();
  let b = openApiBuckets.get(bucketKey);
  if (!b || now - b.windowStart >= 60000) {
    b = { windowStart: now, count: 0 };
    openApiBuckets.set(bucketKey, b);
  }
  b.count++;
  return b.count <= RATE_OPEN_API;
}
function openApiJson(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { ...SECURITY_HEADERS, "cache-control": "no-store" },
  });
}
const OPEN_API_SCOPES: Record<string, string> = {
  "/open-api/v1/tickets": "tickets:read",
  "/open-api/v1/conversations": "conversations:read",
  "/open-api/v1/stats": "stats:read",
};
function handleOpenApi(req: Request, url: URL, ip: string): Response {
  const path = url.pathname;
  const scope = OPEN_API_SCOPES[path] ?? "";
  /* v4.8.8 开放 API 调用审计台账：先认密钥再判定，
     每次调用尝试只经 logOpenApiUsage 落一行（迁移
     0100 api_key_usage_logs）——成功/无效密钥/已吊
     销/已过期/范围不足/限流/参数错/路径不存在/方
     法不允许都记，只记密钥编号与前缀、接口、范围、
     状态码、结果、下发条数、来源 IP 与客户端标识，
     绝不存密钥明文/哈希与下发内容；未知密钥不存
     所呈密钥任何片段。对外错误文案不变（无效/吊
     销/过期同回 401 不向调用方泄露区分，台账内部
     区分供管理员排查）。落账失败不阻断同步（与
     last_used_at 同口径，界面明示）。保留 180 天且
     总量上限 20000 条，落账时每 100 条节流清理，
     防伪造密钥洪泛把台账刷爆。 */
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();
  const plain = (req.headers.get("x-api-key") ?? "").trim() || bearer;
  let keyRow: any = null;
  if (plain && plain.length <= 200) {
    try {
      const hash = createHash("sha256").update(plain).digest("hex");
      keyRow = sqlite.query(
        `SELECT id, key_prefix AS keyPrefix, scopes,
                expires_at AS expiresAt,
                revoked_at AS revokedAt, last_used_at AS lastUsedAt
         FROM api_keys WHERE key_hash = ?`).get(hash) as any;
    } catch { keyRow = null; }
  }
  const now = Date.now();
  const logOpenApiUsage = (statusCode: number, outcome: string,
    itemCount: number | null = null) => {
    try {
      const userAgent = (req.headers.get("user-agent") ?? "")
        .replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200);
      const inserted = sqlite.query(
        `INSERT INTO api_key_usage_logs
           (api_key_id, key_prefix, endpoint, scope, status_code,
            outcome, item_count, ip, user_agent, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING id`).get(
        keyRow ? Number(keyRow.id) : null,
        keyRow ? String(keyRow.keyPrefix ?? "") : "",
        path.slice(0, 200), scope, statusCode, outcome,
        itemCount, String(ip ?? "").slice(0, 100), userAgent,
        now) as any;
      if (Number(inserted?.id ?? 0) % 100 === 0) {
        sqlite.query(
          "DELETE FROM api_key_usage_logs WHERE created_at < ?")
          .run(now - 180 * 86400000);
        sqlite.query(
          `DELETE FROM api_key_usage_logs WHERE id NOT IN
             (SELECT id FROM api_key_usage_logs
              ORDER BY id DESC LIMIT 20000)`).run();
      }
    } catch { /* 台账落库失败不阻断开放 API 读取 */ }
  };
  if (!scope) {
    logOpenApiUsage(404, "not_found");
    return openApiJson({ error: "开放 API 路径不存在，可用：/open-api/v1/tickets、/open-api/v1/conversations、/open-api/v1/stats" }, 404);
  }
  if (req.method !== "GET") {
    logOpenApiUsage(405, "method_not_allowed");
    return openApiJson({ error: "开放 API 只读，只支持 GET" }, 405);
  }
  const valid = Boolean(keyRow && !keyRow.revokedAt
    && (!keyRow.expiresAt || Number(keyRow.expiresAt) > now));
  if (!openApiRateOk(valid ? `key:${keyRow.id}` : `ip:${ip}`)) {
    logOpenApiUsage(429, "rate_limited");
    return openApiJson({ error: "开放 API 请求过于频繁，请稍后重试" }, 429);
  }
  if (!valid) {
    logOpenApiUsage(401, !keyRow ? "invalid_key"
      : keyRow.revokedAt ? "revoked" : "expired");
    return openApiJson({ error: "API 密钥无效或已过期" }, 401);
  }
  const scopes = String(keyRow.scopes || "").split(",").filter(Boolean);
  if (!scopes.includes(scope)) {
    logOpenApiUsage(403, "scope_denied");
    return openApiJson({ error: `该密钥没有 ${scope} 范围，请管理员重新创建带此范围的密钥` }, 403);
  }
  try {
    if (!keyRow.lastUsedAt || now - Number(keyRow.lastUsedAt) > 60000) {
      sqlite.query("UPDATE api_keys SET last_used_at = ? WHERE id = ?")
        .run(now, keyRow.id);
    }
  } catch { /* 最近使用落库失败不阻断读取 */ }
  const limitRaw = Number(url.searchParams.get("limit") || 100);
  const limit = Number.isInteger(limitRaw)
    ? Math.min(500, Math.max(1, limitRaw)) : 100;
  const offsetRaw = Number(url.searchParams.get("offset") || 0);
  const offset = Number.isInteger(offsetRaw) && offsetRaw >= 0
    ? Math.min(100000, offsetRaw) : 0;
  const sinceRaw = (url.searchParams.get("updatedSince") ?? "").trim();
  let sinceMs = 0;
  if (sinceRaw) {
    sinceMs = /^\d+$/.test(sinceRaw) ? Number(sinceRaw) : Date.parse(sinceRaw);
    if (!Number.isFinite(sinceMs) || sinceMs < 0) {
      logOpenApiUsage(400, "bad_request");
      return openApiJson({ error: "updatedSince 应为 ISO 时间或毫秒时间戳" }, 400);
    }
  }
  const iso = (v: unknown) => v == null ? null
    : new Date(Number(v)).toISOString();
  if (path === "/open-api/v1/tickets") {
    const status = (url.searchParams.get("status") ?? "").trim();
    if (status && !["待处理", "处理中", "已解决", "已关闭"].includes(status)) {
      logOpenApiUsage(400, "bad_request");
      return openApiJson({ error: "status 只认：待处理/处理中/已解决/已关闭" }, 400);
    }
    const where = ["is_demo = 0"];
    const params: unknown[] = [];
    if (status) { where.push("status = ?"); params.push(status); }
    if (sinceMs) { where.push("updated_at >= ?"); params.push(sinceMs); }
    const total = Number((sqlite.query(
      `SELECT COUNT(*) AS c FROM tickets WHERE ${where.join(" AND ")}`)
      .get(...(params as any[])) as any)?.c ?? 0);
    const rows = sqlite.query(
      `SELECT id, title, description, contact, priority, status,
              conversation_id AS conversationId, owner, source,
              parent_id AS parentId, merged_into_id AS mergedIntoId,
              sla_first_response_due_at AS slaFirstResponseDueAt,
              sla_resolve_due_at AS slaResolveDueAt,
              sla_first_response_at AS slaFirstResponseAt,
              sla_resolved_at AS slaResolvedAt,
              waiting_customer_since AS waitingCustomerSince,
              sla_paused_total_ms AS slaPausedTotalMs,
              satisfaction,
              satisfaction_comment AS satisfactionComment,
              satisfaction_at AS satisfactionAt,
              satisfaction_owner AS satisfactionOwner,
              urge_count AS urgeCount,
              last_urge_at AS lastUrgeAt,
              resolution_confirmed_at AS resolutionConfirmedAt,
              reopen_count AS reopenCount,
              last_reopen_at AS lastReopenAt,
              (SELECT service_type FROM ticket_appointments
                WHERE ticket_id = tickets.id
                  AND status = 'scheduled'
                ORDER BY starts_at ASC, id ASC LIMIT 1)
                AS nextAppointmentType,
              (SELECT starts_at FROM ticket_appointments
                WHERE ticket_id = tickets.id
                  AND status = 'scheduled'
                ORDER BY starts_at ASC, id ASC LIMIT 1)
                AS nextAppointmentStartsAt,
              (SELECT ends_at FROM ticket_appointments
                WHERE ticket_id = tickets.id
                  AND status = 'scheduled'
                ORDER BY starts_at ASC, id ASC LIMIT 1)
                AS nextAppointmentEndsAt,
              (SELECT assignee_name FROM ticket_appointments
                WHERE ticket_id = tickets.id
                  AND status = 'scheduled'
                ORDER BY starts_at ASC, id ASC LIMIT 1)
                AS nextAppointmentAssignee,
              (SELECT type FROM ticket_approvals
                WHERE ticket_id = tickets.id
                  AND status = 'pending'
                ORDER BY id ASC LIMIT 1)
                AS pendingApprovalType,
              (SELECT approver_name FROM ticket_approvals
                WHERE ticket_id = tickets.id
                  AND status = 'pending'
                ORDER BY id ASC LIMIT 1)
                AS pendingApprovalApprover,
              (SELECT created_at FROM ticket_approvals
                WHERE ticket_id = tickets.id
                  AND status = 'pending'
                ORDER BY id ASC LIMIT 1)
                AS pendingApprovalCreatedAt,
              (SELECT GROUP_CONCAT(depends_on_ticket_id)
                 FROM ticket_dependencies
                WHERE ticket_id = tickets.id)
                AS dependencyIdsRaw,
              (SELECT COUNT(*) FROM ticket_dependencies
                WHERE ticket_id = tickets.id)
                AS dependencyCount,
              (SELECT COUNT(*) FROM ticket_dependencies d
                 JOIN tickets pt ON pt.id = d.depends_on_ticket_id
                WHERE d.ticket_id = tickets.id
                  AND pt.status IN ('待处理', '处理中'))
                AS openDependencyCount,
              (SELECT COUNT(*) FROM ticket_dependencies
                WHERE depends_on_ticket_id = tickets.id)
                AS dependentCount,
              (SELECT COALESCE(SUM(minutes), 0)
                 FROM ticket_time_logs
                WHERE ticket_id = tickets.id)
                AS timeLogTotalMinutes,
              (SELECT COUNT(*) FROM ticket_time_logs
                WHERE ticket_id = tickets.id)
                AS timeLogCount,
              created_at AS createdAt, updated_at AS updatedAt
       FROM tickets WHERE ${where.join(" AND ")}
       ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...(params as any[]), limit, offset) as any[];
    /* v4.7.1：工单自定义字段值随开放 API 同步
       （fieldValues 只带已填项，外部 CRM/ERP 按
       订单号/故障类型对账） */
    const fvRows = rows.length ? sqlite.query(
      `SELECT fv.ticket_id AS ticketId, fv.field_id AS fieldId,
              fd.name AS name, fd.type AS type, fv.value AS value
       FROM ticket_field_values fv
       JOIN ticket_field_defs fd ON fd.id = fv.field_id
       WHERE fv.value <> '' AND fv.ticket_id IN (${rows.map(() => "?").join(",")})
       ORDER BY fd.sort_order, fd.id`)
      .all(...rows.map((r) => r.id)) as any[] : [];
    const fvByTicket = new Map<number, any[]>();
    for (const f of fvRows) {
      const arr = fvByTicket.get(f.ticketId) ?? [];
      arr.push({ fieldId: f.fieldId, name: f.name,
        type: f.type, value: f.value });
      fvByTicket.set(f.ticketId, arr);
    }
    logOpenApiUsage(200, "success", rows.length);
    return openApiJson({
      items: rows.map((r) => ({
        ...r,
        fieldValues: fvByTicket.get(r.id) ?? [],
        slaFirstResponseDueAt: iso(r.slaFirstResponseDueAt),
        slaResolveDueAt: iso(r.slaResolveDueAt),
        slaFirstResponseAt: iso(r.slaFirstResponseAt),
        slaResolvedAt: iso(r.slaResolvedAt),
        // v4.6.3：等待客户回复中（SLA 暂停）供外部系统同步
        waitingCustomerSince: iso(r.waitingCustomerSince),
        // v4.6.5 工单满意度供外部系统同步（空=未评价）
        satisfactionAt: iso(r.satisfactionAt),
        // v4.7.5 访客催单供外部系统同步（空=未催）
        lastUrgeAt: iso(r.lastUrgeAt),
        // v4.8.4 访客确认解决/未解决重开供外部系统
        // 同步（确认时刻空=未确认，重开说明不下发）
        resolutionConfirmedAt: iso(r.resolutionConfirmedAt),
        lastReopenAt: iso(r.lastReopenAt),
        // v4.7.6 下一上门预约供外部派单系统同步
        // （类型/时段/上门人，地址永不进开放 API）
        nextAppointmentStartsAt: iso(r.nextAppointmentStartsAt),
        nextAppointmentEndsAt: iso(r.nextAppointmentEndsAt),
        // v4.7.7 待审批供外部系统同步（类型/审批人/
        // 申请时刻，金额与理由永不进开放 API）
        pendingApprovalCreatedAt: iso(r.pendingApprovalCreatedAt),
        // v4.7.9 工单依赖供外部系统同步处理顺序
        // （前置编号数组/未完成数，不带标题与联系方式）
        dependencyIds: r.dependencyIdsRaw
          ? String(r.dependencyIdsRaw).split(",").map(Number)
          : [],
        dependencyIdsRaw: undefined,
        createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt),
      })),
      total, limit, offset, truncated: offset + rows.length < total,
    });
  }
  if (path === "/open-api/v1/conversations") {
    const status = (url.searchParams.get("status") ?? "").trim();
    if (status && !["bot", "waiting", "active", "closed", "snoozed"].includes(status)) {
      logOpenApiUsage(400, "bad_request");
      return openApiJson({ error: "status 只认：bot/waiting/active/closed/snoozed" }, 400);
    }
    const where = ["is_demo = 0", "merged_into_id IS NULL"];
    const params: unknown[] = [];
    if (status) { where.push("status = ?"); params.push(status); }
    if (sinceMs) { where.push("updated_at >= ?"); params.push(sinceMs); }
    const total = Number((sqlite.query(
      `SELECT COUNT(*) AS c FROM conversations WHERE ${where.join(" AND ")}`)
      .get(...(params as any[])) as any)?.c ?? 0);
    const rows = sqlite.query(
      `SELECT id, visitor_name AS visitorName, contact,
              member_id AS memberId, channel, status, priority,
              assignee, tags, satisfaction, locale,
              utm_source AS utmSource, utm_medium AS utmMedium,
              utm_campaign AS utmCampaign,
              wrapup_category AS wrapupCategory,
              wrapup_outcome AS wrapupOutcome,
              wrapup_by AS wrapupBy, wrapup_at AS wrapupAt,
              unanswered_alert_key AS unansweredAlertKey,
              (SELECT MIN(id) FROM messages
                WHERE conversation_id = conversations.id
                  AND sender = 'visitor' AND recalled_at IS NULL
                  AND id > COALESCE((SELECT MAX(id) FROM messages
                    WHERE conversation_id = conversations.id
                      AND sender IN ('agent', 'ai')
                      AND recalled_at IS NULL
                      AND delivery_status <> 'failed'), 0))
                AS unansweredAnchorId,
              (SELECT sender FROM messages
                WHERE conversation_id = conversations.id
                  AND sender <> 'system' AND recalled_at IS NULL
                  AND delivery_status <> 'failed'
                ORDER BY id DESC LIMIT 1) AS lastSender,
              (SELECT COUNT(*) FROM missed_call_callbacks
                WHERE conversation_id = conversations.id
                  AND status = 'pending')
                AS missedCallbackPendingCount,
              (SELECT COUNT(*) FROM pinned_messages
                WHERE conversation_id = conversations.id)
                AS pinnedMessageCount,
              (SELECT policy_version FROM visitor_consents
                WHERE conversation_id = conversations.id
                ORDER BY created_at DESC, id DESC LIMIT 1)
                AS privacyConsentVersion,
              (SELECT MAX(created_at) FROM visitor_consents
                WHERE conversation_id = conversations.id)
                AS privacyConsentAt,
              (SELECT held_at FROM legal_holds
                WHERE conversation_id = conversations.id
                  AND status = 'active' LIMIT 1)
                AS legalHoldAt,
              (SELECT COUNT(*) FROM visitor_data_exports
                WHERE conversation_id = conversations.id)
                AS dataExportCount,
              (SELECT MAX(created_at) FROM visitor_data_exports
                WHERE conversation_id = conversations.id)
                AS lastDataExportAt,
              created_at AS createdAt, updated_at AS updatedAt
       FROM conversations WHERE ${where.join(" AND ")}
       ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...(params as any[]), limit, offset) as any[];
    logOpenApiUsage(200, "success", rows.length);
    return openApiJson({
      items: rows.map((r) => ({
        ...r,
        tags: String(r.tags || "").split(",").map((t: string) => t.trim()).filter(Boolean),
        // v4.7.3 结单小结供外部 CRM/报表按分类与结果同步
        wrapupAt: iso(r.wrapupAt),
        // v4.8.7 隐私同意版本/时刻供外部系统同步
        // （说明快照/链接不下发外部系统）
        privacyConsentVersion: r.privacyConsentVersion ?? "",
        privacyConsentAt: iso(r.privacyConsentAt),
        // v4.8.9 数据保全标记供外部系统同步（原因/
        // 保全人不下发外部系统）
        legalHold: r.legalHoldAt != null,
        legalHoldAt: iso(r.legalHoldAt),
        // v4.9.0 数据副本导出次数/最近时刻供外部
        // 系统同步（副本内容/台账明细不下发）
        dataExportCount: Number(r.dataExportCount ?? 0),
        lastDataExportAt: iso(r.lastDataExportAt),
        // v4.8.1 久未回复提醒阶段（0/1/2，只认本轮锚点，
        // 旧轮次键不误报；认领键原文不下发外部系统）
        unansweredAlertStage:
          (r.status === "waiting" || r.status === "active")
            && r.lastSender === "visitor" && r.unansweredAnchorId != null
            && r.unansweredAlertKey === `${r.unansweredAnchorId}:2` ? 2
            : (r.status === "waiting" || r.status === "active")
              && r.lastSender === "visitor" && r.unansweredAnchorId != null
              && r.unansweredAlertKey === `${r.unansweredAnchorId}:1` ? 1 : 0,
        unansweredAlertKey: undefined,
        unansweredAnchorId: undefined, lastSender: undefined,
        createdAt: iso(r.createdAt), updatedAt: iso(r.updatedAt),
      })),
      total, limit, offset, truncated: offset + rows.length < total,
    });
  }
  const convByStatus: Record<string, number> = {};
  for (const r of sqlite.query(
    `SELECT status, COUNT(*) AS c FROM conversations
     WHERE is_demo = 0 AND merged_into_id IS NULL GROUP BY status`)
    .all() as any[]) convByStatus[String(r.status)] = Number(r.c);
  const ticketByStatus: Record<string, number> = {};
  for (const r of sqlite.query(
    `SELECT status, COUNT(*) AS c FROM tickets
     WHERE is_demo = 0 GROUP BY status`).all() as any[]) {
    ticketByStatus[String(r.status)] = Number(r.c);
  }
  /* v4.7.8 自助问答反馈汇总供外部报表同步解决率
     （非演示公开条目，无样本解决率回 null）。 */
  const helpFb = sqlite.query(
    `SELECT SUM(CASE WHEN f.result = 'resolved' THEN 1 ELSE 0 END) AS resolved,
            SUM(CASE WHEN f.result = 'unresolved' THEN 1 ELSE 0 END) AS unresolved
     FROM help_center_feedback f
     JOIN knowledge k ON k.id = f.knowledge_id
     WHERE k.is_demo = 0 AND k.visibility = 'public'`).get() as any;
  const helpResolved = Number(helpFb?.resolved ?? 0);
  const helpUnresolved = Number(helpFb?.unresolved ?? 0);
  const sat = sqlite.query(
    `SELECT COUNT(satisfaction) AS c, AVG(satisfaction) AS avg
     FROM conversations WHERE is_demo = 0 AND merged_into_id IS NULL
       AND satisfaction IS NOT NULL`).get() as any;
  logOpenApiUsage(200, "success");
  return openApiJson({
    version: VERSION,
    conversations: {
      total: Object.values(convByStatus).reduce((a, b) => a + b, 0),
      byStatus: convByStatus,
    },
    tickets: {
      total: Object.values(ticketByStatus).reduce((a, b) => a + b, 0),
      open: (ticketByStatus["待处理"] ?? 0) + (ticketByStatus["处理中"] ?? 0),
      byStatus: ticketByStatus,
    },
    helpCenter: {
      resolved: helpResolved,
      unresolved: helpUnresolved,
      resolutionRate: helpResolved + helpUnresolved > 0
        ? Math.round(helpResolved / (helpResolved + helpUnresolved) * 1000) / 10
        : null,
    },
    satisfaction: {
      count: Number(sat?.c ?? 0),
      average: sat?.avg == null ? null
        : Math.round(Number(sat.avg) * 100) / 100,
    },
    note: "演示数据与已合并会话不计；本接口只读，不含消息正文与内部备注。",
  });
}

// ---------- HTTP 服务 ----------
const server = Bun.serve({
  port: PORT,
  hostname: HOST,
  // 空闲连接超时：慢客户端占 socket 不活动到时限即断（SSE 靠 15 秒心跳保活）
  idleTimeout: SOCKET_IDLE_TIMEOUT_SEC,
  // 无 Content-Length 的分块请求也受上限约束，防超大请求体占内存
  maxRequestBodySize: MAX_BODY_BYTES,
  async fetch(req, srv) {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === "/health") {
      const body = healthBody();
      /* v2.7.3 健康检查脱敏：公开探活只回 ok/version/uptime（DB 大小、
         磁盘、备份、AI 用量、锁队列等运维细项不再裸奔）。细项须带
         管理员会话令牌（x-session-token）或运维令牌
         （x-health-token = 环境变量 HEALTH_DETAIL_TOKEN）。 */
      const detailToken = process.env.HEALTH_DETAIL_TOKEN || "";
      // v2.7.7：运维令牌恒时比较（先哈希再 timingSafeEqual，长度差不泄露）
      const givenHealth = req.headers.get("x-health-token") ?? "";
      const healthTokenOk = Boolean(detailToken && givenHealth
        && timingSafeEqual(
          createHash("sha256").update(givenHealth).digest(),
          createHash("sha256").update(detailToken).digest()));
      /* v4.4.3：管理员会话在白名单外网络只回公开探活，
         运维细项不下发（运维令牌路径不受白名单影响）。 */
      const wantDetail = healthTokenOk
        || (isAdminSession(req) && !staffIpBlocked(clientIp(req, srv)));
      const out = wantDetail ? body
        : { ok: body.ok, version: body.version, uptimeSeconds: body.uptimeSeconds };
      return Response.json(out, { status: body.ok ? 200 : 503, headers: SECURITY_HEADERS });
    }

    if (path === "/admin/backup") {
      // v2.7.0 管理员手动备份：升级/迁移前不等定时任务，立即生成一份
      // 带校验清单的备份。只认管理员登录会话（令牌哈希查库+角色校验，
      // 初始密码未改的账号不放行），普通客服/访客一律拒绝。
      /* v4.3.6 数据备份进设置页 + 审计留痕：此前手动备份/校验只有
         命令行接口，管理员在产品里无入口（前端零引用），且这两条
         宿主层路径绕过动作分发审计，成功/失败/越权尝试都不留痕
         （实测 v4.3.5 备份+校验成功后审计仍只有登录/改密）。
         现 POST 尝试统一经 recordAuditLog 落审计（只记操作人/
         结果/备份时间戳/文件数/IP，不记令牌与密钥）；非 POST
         探活不记，防扫描刷屏。 */
      const auditArgs = { sessionToken: req.headers.get("x-session-token") ?? "" };
      const auditIp = clientIp(req, srv);
      if (req.method !== "POST") {
        return Response.json({ error: "请用 POST 触发备份" },
          { status: 405, headers: SECURITY_HEADERS });
      }
      if (crossSiteRejected(req)) {
        recordAuditLog("manualBackup", auditArgs, null,
          new Error("跨站请求已拒绝"), auditIp);
        return Response.json({ error: "跨站请求已拒绝" },
          { status: 403, headers: SECURITY_HEADERS });
      }
      if (staffIpBlocked(auditIp)) {
        recordAuditLog("manualBackup", auditArgs, null,
          new Error("当前 IP 不在客服登录白名单内"), auditIp);
        return Response.json(
          { error: "当前网络 IP 不在客服登录白名单内，无法使用工作台" },
          { status: 403, headers: SECURITY_HEADERS });
      }
      const isAdmin = isAdminSession(req);
      if (!isAdmin) {
        recordAuditLog("manualBackup", auditArgs, null,
          new Error("需要管理员登录会话"), auditIp);
        return Response.json({ error: "需要管理员登录会话" },
          { status: 401, headers: SECURITY_HEADERS });
      }
      if (!BACKUP_ENABLED) {
        recordAuditLog("manualBackup", auditArgs, null,
          new Error("备份已关闭（BACKUP_ENABLED=false）"), auditIp);
        return Response.json({ error: "备份已关闭（BACKUP_ENABLED=false）" },
          { status: 409, headers: SECURITY_HEADERS });
      }
      const result = await runBackup("manual");
      if (!result) {
        recordAuditLog("manualBackup", auditArgs, null,
          new Error("备份失败，请看服务日志后重试"), auditIp);
        return Response.json({ error: "备份失败，请看服务日志后重试" },
          { status: 500, headers: SECURITY_HEADERS });
      }
      const body = { ok: true, ...result, masterKeyIncluded: false };
      recordAuditLog("manualBackup",
        { ...auditArgs, stamp: result.stamp }, body, null, auditIp);
      return Response.json(body, { headers: SECURITY_HEADERS });
    }

    if (path === "/admin/backup/verify") {
      /* v2.7.6 备份完整性校验+恢复演练：管理员带会话令牌 POST，
         可选 JSON 体 {"stamp":"YYYYMMDD-HHmmss"} 指定某份，缺省验
         最新一份。只读校验+隔离目录演练，不碰线上数据。
         v4.3.6 同手动备份进审计：校验未通过（ok=false）记失败，
         只记时间戳与校验项计数，不记哈希与路径。 */
      const auditArgs = { sessionToken: req.headers.get("x-session-token") ?? "" };
      const auditIp = clientIp(req, srv);
      if (req.method !== "POST") {
        return Response.json({ error: "请用 POST 触发备份校验" },
          { status: 405, headers: SECURITY_HEADERS });
      }
      if (crossSiteRejected(req)) {
        recordAuditLog("verifyBackup", auditArgs, null,
          new Error("跨站请求已拒绝"), auditIp);
        return Response.json({ error: "跨站请求已拒绝" },
          { status: 403, headers: SECURITY_HEADERS });
      }
      if (staffIpBlocked(auditIp)) {
        recordAuditLog("verifyBackup", auditArgs, null,
          new Error("当前 IP 不在客服登录白名单内"), auditIp);
        return Response.json(
          { error: "当前网络 IP 不在客服登录白名单内，无法使用工作台" },
          { status: 403, headers: SECURITY_HEADERS });
      }
      if (!isAdminSession(req)) {
        recordAuditLog("verifyBackup", auditArgs, null,
          new Error("需要管理员登录会话"), auditIp);
        return Response.json({ error: "需要管理员登录会话" },
          { status: 401, headers: SECURITY_HEADERS });
      }
      let stamp = "";
      const text = await req.text().catch(() => "");
      if (text.trim()) {
        if (text.length > 4096) {
          recordAuditLog("verifyBackup", auditArgs, null,
            new Error("请求体过大"), auditIp);
          return Response.json({ error: "请求体过大" },
            { status: 413, headers: SECURITY_HEADERS });
        }
        try {
          const parsed = JSON.parse(text) as { stamp?: unknown };
          stamp = typeof parsed.stamp === "string" ? parsed.stamp.trim() : "";
        } catch {
          recordAuditLog("verifyBackup", auditArgs, null,
            new Error("请求不是合法 JSON"), auditIp);
          return Response.json({ error: "请求不是合法 JSON" },
            { status: 400, headers: SECURITY_HEADERS });
        }
      }
      const result = await verifyBackup(stamp);
      const resultBody: any = result.body;
      recordAuditLog("verifyBackup",
        { ...auditArgs, stamp: resultBody?.stamp || stamp },
        result.status === 200 ? resultBody : null,
        result.status === 200 ? null
          : new Error(String(resultBody?.error || "备份校验失败")),
        auditIp);
      return Response.json(result.body,
        { status: result.status, headers: SECURITY_HEADERS });
    }

    if (path === "/events/ticket") {
      // v2.7.11：长期令牌只走请求头换一次性订阅票，不再进 URL。
      if (crossSiteRejected(req)) {
        return Response.json({ error: "跨站请求已拒绝" },
          { status: 403, headers: SECURITY_HEADERS });
      }
      if (req.method !== "POST") {
        return Response.json({ error: "请用 POST 换取订阅票" },
          { status: 405, headers: SECURITY_HEADERS });
      }
      if (!SSE_ENABLED) {
        return Response.json({ error: "SSE 未开启（服务端 SSE_ENABLED=false），请使用轮询" },
          { status: 404, headers: SECURITY_HEADERS });
      }
      /* v4.4.3：带客服登录令牌换 SSE 票同样认白名单，
         纯访客令牌不受影响。 */
      if ((req.headers.get("x-session-token") ?? "")
        && staffIpBlocked(clientIp(req, srv))) {
        return Response.json(
          { error: "当前网络 IP 不在客服登录白名单内，无法使用工作台" },
          { status: 403, headers: SECURITY_HEADERS });
      }
      const identity = sseIdentityOf(
        req.headers.get("x-session-token") ?? "",
        req.headers.get("x-visitor-token") ?? "");
      if (!identity) {
        return Response.json({ error: "令牌无效或已过期" },
          { status: 401, headers: SECURITY_HEADERS });
      }
      pruneSseTickets();
      let mine = 0;
      for (const t of sseTickets.values()) {
        if (t.identity.kind === identity.kind
          && t.identity.idHash === identity.idHash) mine++;
      }
      if (mine >= SSE_TICKETS_PER_IDENTITY) {
        return Response.json(
          { error: "SSE 订阅票换取过于频繁，请稍后重试或使用轮询" },
          { status: 429, headers: SECURITY_HEADERS });
      }
      if (sseTickets.size >= 2000) {
        return Response.json({ error: "SSE 订阅票过多，请稍后重试或使用轮询" },
          { status: 503, headers: SECURITY_HEADERS });
      }
      const ticket = randomBytes(32).toString("base64url");
      sseTickets.set(createHash("sha256").update(ticket).digest("hex"),
        { expiresAt: Date.now() + SSE_TICKET_TTL_MS, identity });
      return Response.json(
        { ticket, expiresInSec: SSE_TICKET_TTL_MS / 1000 },
        { headers: { ...SECURITY_HEADERS, "cache-control": "no-store" } });
    }

    if (path === "/events") {
      if (!SSE_ENABLED) {
        return Response.json({ error: "SSE 未开启（服务端 SSE_ENABLED=false），请使用轮询" },
          { status: 404, headers: SECURITY_HEADERS });
      }
      if (sseClients.size >= 500) {
        return Response.json({ error: "SSE 连接数已满，请使用轮询" }, { status: 503, headers: SECURITY_HEADERS });
      }
      /* v2.7.11：只认一次性订阅票（?ticket=），长期令牌放查询串
         （旧版 ?token=/?visitorToken=）一律拒绝——旧客户端收到 401
         后自动回退轮询，升级前端后经 /events/ticket 恢复 SSE。
         票校验即消费：重放同一票、过期票都拒绝。 */
      const ticket = url.searchParams.get("ticket") ?? "";
      const ticketHash = ticket
        ? createHash("sha256").update(ticket).digest("hex") : "";
      const ticketEntry = ticketHash ? sseTickets.get(ticketHash) : undefined;
      if (ticketHash) sseTickets.delete(ticketHash);
      // 消费时复检换票身份：换票后登出/停用/令牌轮换的票立即失效
      if (!ticketEntry || ticketEntry.expiresAt <= Date.now()
        || !sseIdentityOk(ticketEntry.identity)) {
        return Response.json({ error: "订阅票无效或已过期，请重新换票" },
          { status: 401, headers: SECURITY_HEADERS });
      }
      const sseIdentity = ticketEntry.identity;
      let controller: ReadableStreamDefaultController<Uint8Array>;
      let heartbeat: ReturnType<typeof setInterval>;
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          controller = c;
          sseClients.set(c, sseIdentity);
          c.enqueue(new TextEncoder().encode(`event: ready\ndata: {"version":"${VERSION}"}\n\n`));
          heartbeat = setInterval(() => {
            // 心跳 15 秒 < 空闲超时，正常订阅不被误杀；背压（慢消费者
            // 连心跳都排不空）直接断开，防缓冲无界堆积
            // 身份复检：登出/停用/访客令牌轮换后断开订阅，不再推送
            if (!sseIdentityOk(sseIdentity)
              || (c.desiredSize != null && c.desiredSize <= 0)) {
              clearInterval(heartbeat);
              sseClients.delete(c);
              try { c.close(); } catch { /* 已断开 */ }
              return;
            }
            try { c.enqueue(new TextEncoder().encode(": ping\n\n")); }
            catch { clearInterval(heartbeat); sseClients.delete(c); }
          }, 15000);
        },
        cancel() {
          clearInterval(heartbeat);
          sseClients.delete(controller);
        },
      });
      return new Response(stream, {
        headers: {
          ...SECURITY_HEADERS,
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
          connection: "keep-alive",
          "x-accel-buffering": "no",
        },
      });
    }

    /* 微信客服回调（v2.8.2 接口先行）：企业微信后台把回调地址设为
       本站 /wechat-kf/callback。未配置（无资质/凭据未填齐）如实
       503，不假装接通；配置后 GET 验签解密 echostr 完成后台验证，
       POST 验签解密事件只记事件类型日志并回 success——消息拉取与
       工作台会话打通为后续增量，不冒充已收发。 */
    if (path === "/wechat-kf/callback") {
      const ip = clientIp(req, srv);
      const rl = rateLimit(ip, "wechatKfCallback");
      if (!rl.ok) return new Response("too many requests", { status: 429, headers: SECURITY_HEADERS });
      let cfg: WechatKfConfig = {
        enabled: false, corpId: "", secret: "", token: "",
        encodingAesKey: "", openKfid: "",
      };
      try {
        const row = sqlite.query("SELECT data FROM settings WHERE id = 1").get() as
          { data: string } | null;
        if (row) {
          const raw = JSON.parse(row.data) as Record<string, unknown>;
          const str = (v: unknown) => (typeof v === "string" ? v : "");
          cfg = {
            enabled: raw.wechatKfEnabled === true,
            corpId: str(raw.wechatKfCorpId),
            secret: decryptSecret(str(raw.wechatKfSecret)),
            token: decryptSecret(str(raw.wechatKfToken)),
            encodingAesKey: decryptSecret(str(raw.wechatKfEncodingAesKey)),
            openKfid: str(raw.wechatKfOpenKfid),
          };
        }
      } catch { /* 设置读不到按未配置处理 */ }
      const st = wechatKfStatus(cfg);
      if (!st.configured) {
        return new Response(st.message, { status: 503, headers: SECURITY_HEADERS });
      }
      const signature = url.searchParams.get("msg_signature") ?? "";
      const timestamp = url.searchParams.get("timestamp") ?? "";
      const nonce = url.searchParams.get("nonce") ?? "";
      if (req.method === "GET") {
        const echostr = url.searchParams.get("echostr") ?? "";
        if (!verifyWechatKfSignature(cfg.token, timestamp, nonce, echostr, signature)) {
          return new Response("signature mismatch", { status: 403, headers: SECURITY_HEADERS });
        }
        try {
          const { message, corpId } = decryptWechatKfMessage(cfg.encodingAesKey, echostr);
          if (corpId !== cfg.corpId.trim()) {
            return new Response("corp mismatch", { status: 403, headers: SECURITY_HEADERS });
          }
          return new Response(message, { headers: SECURITY_HEADERS });
        } catch {
          return new Response("decrypt failed", { status: 400, headers: SECURITY_HEADERS });
        }
      }
      if (req.method === "POST") {
        const declaredLen = Number(req.headers.get("content-length") || 0);
        if (declaredLen > 256 * 1024) {
          return new Response("body too large", { status: 413, headers: SECURITY_HEADERS });
        }
        const bodyText = await req.text().catch(() => "");
        if (bodyText.length > 256 * 1024) {
          return new Response("body too large", { status: 413, headers: SECURITY_HEADERS });
        }
        const encrypt = wechatKfXmlField(bodyText, "Encrypt");
        if (!encrypt
          || !verifyWechatKfSignature(cfg.token, timestamp, nonce, encrypt, signature)) {
          return new Response("signature mismatch", { status: 403, headers: SECURITY_HEADERS });
        }
        try {
          const { message, corpId } = decryptWechatKfMessage(cfg.encodingAesKey, encrypt);
          if (corpId !== cfg.corpId.trim()) {
            return new Response("corp mismatch", { status: 403, headers: SECURITY_HEADERS });
          }
          // 只记事件类型，不落消息内容；拉消息/进工作台为后续增量
          log("info", "微信客服回调事件", {
            event: wechatKfXmlField(message, "Event").slice(0, 60),
            msgType: wechatKfXmlField(message, "MsgType").slice(0, 60),
          });
          return new Response("success", { headers: SECURITY_HEADERS });
        } catch {
          return new Response("decrypt failed", { status: 400, headers: SECURITY_HEADERS });
        }
      }
      return new Response("method not allowed", { status: 405, headers: SECURITY_HEADERS });
    }


    /* 邮件转工单入站（v4.6.0）：管理员自备邮件服务商
       把客服邮箱邮件以 JSON 转发到本站 /inbound/email，
       请求头 x-juzhong-inbound-secret 凭共享密钥鉴权
       （只存哈希、恒时比较在 actions.handleInboundEmail
       唯一口径）。未开通如实 503、错密钥 401，不落到
       SPA 首页假装送达（此前正是如此静默丢单）。 */
    if (path === "/inbound/email") {
      if (req.method !== "POST") {
        return Response.json({ ok: false, error: "只支持 POST" },
          { status: 405, headers: SECURITY_HEADERS });
      }
      const ip = clientIp(req, srv);
      const rl = rateLimit(ip, "inboundEmail");
      if (!rl.ok) {
        return Response.json(
          { ok: false, error: `请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
          { status: 429, headers: { ...SECURITY_HEADERS, "retry-after": String(rl.retryAfterSec) } });
      }
      const declaredLen = Number(req.headers.get("content-length") || 0);
      if (declaredLen > 512 * 1024) {
        return Response.json({ ok: false, error: "邮件内容过大" },
          { status: 413, headers: SECURITY_HEADERS });
      }
      const bodyText = await req.text().catch(() => "");
      if (bodyText.length > 512 * 1024) {
        return Response.json({ ok: false, error: "邮件内容过大" },
          { status: 413, headers: SECURITY_HEADERS });
      }
      let payload: unknown;
      try {
        payload = JSON.parse(bodyText || "{}");
      } catch {
        return Response.json({ ok: false, error: "请求不是合法 JSON" },
          { status: 400, headers: SECURITY_HEADERS });
      }
      const secretHeader =
        req.headers.get("x-juzhong-inbound-secret") || "";
      const requestHost =
        (req.headers.get("host") || "").split(",")[0]?.trim() ?? "";
      try {
        const result = await withLock("write", () =>
          handleInboundEmail(
            makeCtx(undefined, requestHost, ip), secretHeader, payload));
        return Response.json(result.body,
          { status: result.status, headers: SECURITY_HEADERS });
      } catch (e: any) {
        log("error", "邮件入站处理失败", { error: e?.message || "未知错误" });
        return Response.json({ ok: false, error: "邮件入站处理失败，请稍后重试" },
          { status: 500, headers: SECURITY_HEADERS });
      }
    }

    if (path.startsWith("/open-api/")) {
      return handleOpenApi(req, url, clientIp(req, srv));
    }

    if (path === "/actions") {
      if (req.method !== "POST") {
        return Response.json({ error: "只支持 POST" }, { status: 405, headers: SECURITY_HEADERS });
      }
      // v2.7.2 审计 M3：防跨站简单请求触发副作用
      if (!(req.headers.get("content-type") || "").includes("application/json")) return Response.json({ error: "只支持 application/json" }, { status: 415, headers: SECURITY_HEADERS });
      const origin = req.headers.get("origin");
      if (origin) { try { if (new URL(origin).host !== (req.headers.get("host") || "")) return Response.json({ error: "跨站请求已拒绝" }, { status: 403, headers: SECURITY_HEADERS }); } catch { return Response.json({ error: "跨站请求已拒绝" }, { status: 403, headers: SECURITY_HEADERS }); } }
      const declaredLen = Number(req.headers.get("content-length") || 0);
      if (declaredLen > MAX_BODY_BYTES) {
        return Response.json({ error: "请求体过大" }, { status: 413, headers: SECURITY_HEADERS });
      }
      let bodyText: string;
      try {
        // 请求体读取总时限：trickle 慢上传（每隔几秒发一字节）能绕过
        // 空闲超时长期占连接与内存，超时直接 408 断开
        bodyText = await Promise.race([
          req.text(),
          new Promise<string>((_, reject) => {
            setTimeout(() => reject(new Error("body-read-timeout")),
              BODY_READ_TIMEOUT_MS).unref?.();
          }),
        ]);
      } catch (e) {
        const timedOut = e instanceof Error && e.message === "body-read-timeout";
        if (timedOut) log("warn", "请求体读取超时（慢客户端）", { ip: clientIp(req, srv) });
        return Response.json(
          { error: timedOut ? "请求发送超时，请检查网络后重试" : "读取请求失败" },
          { status: timedOut ? 408 : 400, headers: SECURITY_HEADERS });
      }
      if (bodyText.length > MAX_BODY_BYTES) {
        return Response.json({ error: "请求体过大" }, { status: 413, headers: SECURITY_HEADERS });
      }
      let body: any;
      try {
        body = JSON.parse(bodyText || "{}");
      } catch {
        return Response.json({ error: "请求不是合法 JSON" }, { status: 400, headers: SECURITY_HEADERS });
      }
      const actionName = String(body.action || "");
      const ip = clientIp(req, srv);
      const rl = rateLimit(ip, actionName, body.args ?? {});
      if (!rl.ok) {
        log("warn", "请求被限流", { action: actionName, ip, retryAfterSec: rl.retryAfterSec });
        return Response.json(
          { error: `请求过于频繁，请 ${rl.retryAfterSec} 秒后再试` },
          { status: 429, headers: { ...SECURITY_HEADERS, "retry-after": String(rl.retryAfterSec) } },
        );
      }
      const t0 = performance.now();
      inFlight++;
      try {
        const requestHost = (req.headers.get("host") || "").split(",")[0]?.trim() ?? "";
        const data = await dispatch(actionName, body.args ?? {}, requestHost, ip,
          (req.headers.get("user-agent") ?? "").slice(0, 300));
        const ms = performance.now() - t0;
        if (ms > 1000) log("warn", "慢动作", { action: actionName, ms: Math.round(ms) });
        return Response.json({ data }, { headers: SECURITY_HEADERS });
      } catch (e: any) {
        const isZod = Array.isArray(e?.issues);
        const msg = isZod
          ? `参数校验失败: ${e.issues.map((i: any) => `${i.path?.join(".") || ""} ${i.message}`).join("; ")}`
          : e?.message || "接口执行失败";
        log("error", "动作执行失败", { action: actionName, error: msg, ms: Math.round(performance.now() - t0) });
        return Response.json({ error: msg },
          { status: e?.status || (isZod ? 400 : 500), headers: SECURITY_HEADERS });
      } finally {
        inFlight--;
      }
    }

    if (path.startsWith("/blobs/")) {
      // v2.7.7：畸形百分号编码不再抛 URIError，与无签名同为 404
      let key = "";
      try { key = decodeURIComponent(path.slice("/blobs/".length)); }
      catch { return new Response("Not found", { status: 404, headers: SECURITY_HEADERS }); }
      // v2.5.1：图片直链须带有效签名（getUrl 下发，读时现签）；
      // 无签名/篡改/过期与不存在同为 404，不泄露文件是否存在。
      // 旧无签名 URL 不再可用，刷新页面即拿到新签名 URL。
      if (!verifyBlobSignature(key, url.searchParams.get("exp"),
        url.searchParams.get("sig"))) {
        return new Response("Not found", { status: 404, headers: SECURITY_HEADERS });
      }
      try {
        const file = safeBlobPath(key);
        if (!existsSync(file) || !statSync(file).isFile()) {
          return new Response("Not found", { status: 404, headers: SECURITY_HEADERS });
        }
        // 只按图片类型下发：meta 里的 contentType 不可信（文件可被替换），
        // 非图片一律 octet-stream + 附件下载；CSP sandbox 中和任何
        // 伪装成图片的 HTML/SVG 在本域执行脚本的可能。
        const byExt = MIME_BY_EXT[extname(key).toLowerCase()];
        const contentType = byExt || "application/octet-stream";
        return new Response(Bun.file(file), {
          headers: {
            ...SECURITY_HEADERS,
            "content-type": contentType,
            "content-security-policy": "sandbox",
            ...(byExt ? {} : { "content-disposition": "attachment" }),
            "cache-control": "private, max-age=3600",
          },
        });
      } catch {
        return new Response("Not found", { status: 404, headers: SECURITY_HEADERS });
      }
    }

    // 一行嵌入 SDK：后台保存的悬浮样式在下发时烘焙进脚本（no-cache，
    // 改完设置客户站点刷新即生效）；data-* 属性在浏览器端逐站覆盖。
    // 跨站 script 引入不需要 CORS；nosniff 下 content-type 必须为 JS。
    if (path === "/embed.js") {
      let defaults = sanitizeEmbedDefaults(null);
      try {
        const row = sqlite.query("SELECT data FROM settings WHERE id = 1").get() as
          { data: string } | null;
        if (row) defaults = sanitizeEmbedDefaults(JSON.parse(row.data));
      } catch { /* 设置读不到时用默认样式，不阻断客户站点加载 */ }
      return new Response(embedScript(defaults), {
        headers: {
          "x-content-type-options": "nosniff",
          "referrer-policy": "strict-origin-when-cross-origin",
          "content-type": "text/javascript; charset=utf-8",
          "cache-control": "no-cache",
          "access-control-allow-origin": "*",
        },
      });
    }

    // 嵌入访客窗：仅 ?juzhong-embed=1 的 index 放开 frame-ancestors，
    // 供客户站点 iframe 悬浮对话框；该模式前端只渲染访客聊天、不带
    // 登录会话（见 App EmbedVisitor / api.ts），工作台其余页面仍
    // frame-ancestors 'self' + XFO SAMEORIGIN，防冒充客服。
    if (path === "/" && url.searchParams.get("juzhong-embed") === "1") {
      const index = join(PUBLIC_DIR, "index.html");
      if (existsSync(index)) {
        /* v2.7.3 嵌入域名白名单：后台填了 allowedOrigins 就只放行
           这些 origin 框入访客窗；空=任意站点（兼容旧部署）。
           白名单值在保存时已按 origin 格式校验，这里再过滤一遍防
           旧数据/手改库注入 CSP。 */
        let ancestors = "*";
        try {
          const row = sqlite.query("SELECT data FROM settings WHERE id = 1").get() as
            { data: string } | null;
          const list = row
            ? (JSON.parse(row.data)?.embed?.allowedOrigins as unknown) : null;
          if (Array.isArray(list) && list.length) {
            const clean = list.filter((o): o is string => typeof o === "string"
              && /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o)
              || (typeof o === "string"
                && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o)));
            ancestors = clean.length ? `'self' ${clean.join(" ")}` : "'self'";
          }
        } catch { ancestors = "'self'"; }
        return serveFile(index, false, {
          "x-frame-options": "",
          "content-security-policy": `frame-ancestors ${ancestors}`,
        });
      }
    }

    // 前端静态资源；其余路径回落到 index.html（单页应用）
    const file = safePublicPath(path === "/" ? "/index.html" : path);
    if (file && existsSync(file) && statSync(file).isFile()) {
      return serveFile(file, path.startsWith("/assets/"));
    }
    const index = join(PUBLIC_DIR, "index.html");
    if (existsSync(index)) {
      return serveFile(index, false);
    }
    return new Response("前端文件缺失，请先执行 bun run build", { status: 500, headers: SECURITY_HEADERS });
  },
});

// ---------- 优雅停机（PM2 restart/stop 发 SIGINT/SIGTERM 时等在途请求收尾） ----------
let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  log("info", "收到停机信号，等待在途请求收尾", { signal, inFlight });
  server.stop(false); // 不再接新连接，在途请求继续
  const deadline = Date.now() + 10000;
  while (inFlight > 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
  }
  await Promise.race([
    remoteUploadChain,
    new Promise((r) => setTimeout(r, 5000)),
  ]);
  try { sqlite.exec("PRAGMA wal_checkpoint(TRUNCATE);"); } catch { /* 忽略 */ }
  try { sqlite.close(); } catch { /* 忽略 */ }
  log("info", "已优雅停机", { signal, remainingInFlight: inFlight });
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

log("info", `聚众客服 v${VERSION} 已启动`, { host: HOST, port: PORT, dataDir: DATA_DIR });
log("info", LLM_API_KEY && LLM_BASE_URL && LLM_MODEL
  ? `大模型已配置 (${LLM_MODEL})`
  : "大模型未配置，AI 将降级为知识库关键词匹配+转人工");
log("info", "运行参数", {
  sse: SSE_ENABLED, backup: BACKUP_ENABLED ? `每 ${BACKUP_INTERVAL_HOURS} 小时保留 ${BACKUP_KEEP} 份` : "关",
  backupRemote: BACKUP_S3_CONFIGURED ? "S3 异地同步已配置" : "未配置（只本地备份）",
  rateLimitPerMin: { general: RATE_GENERAL, auth: RATE_AUTH, visitor: RATE_VISITOR, visitorSensitive: RATE_VISITOR_SENSITIVE },
  actionTimeoutMs: ACTION_TIMEOUT_MS,
  bodyReadTimeoutMs: BODY_READ_TIMEOUT_MS,
  socketIdleTimeoutSec: SOCKET_IDLE_TIMEOUT_SEC,
});
