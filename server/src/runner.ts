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
 *   GET  /blobs/<key> -> 上传的头像/图片（本地 data/blobs/）
 *   GET  /health      -> {ok:true, version}
 *
 * 环境变量（见 .env.example，Bun 会自动读取工作目录下的 .env）：
 *   PORT            监听端口，默认 3000（Nginx 反代到它）
 *   HOST            监听地址，默认 0.0.0.0；只走 Nginx 时可设 127.0.0.1
 *   DATA_DIR        数据目录，默认 ./data（含 juzhong.db 与 blobs/），
 *                   git pull 升级不碰它
 *   MIGRATIONS_DIR  数据库迁移 SQL 目录，默认 ./migrations（构建时由 drizzle/ 生成）
 *   PUBLIC_DIR      前端静态目录，默认 ./public（构建产物）
 *   LLM_BASE_URL / LLM_API_KEY / LLM_MODEL
 *                   大模型接口（OpenAI 兼容的 /chat/completions）；不配时
 *                   AI 自动降级为知识库关键词匹配+转人工
 *   LLM_TIMEOUT_MS  大模型调用超时毫秒，默认 30000
 */
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { z } from "zod";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { Actions } from "./actions";
import { updateHandlers } from "./privileged";
import { createPrivilegedExecutor, type Ctx, type PrivilegedContract } from "./sdk";
import { CURRENT_VERSION } from "./update-core";

const VERSION = CURRENT_VERSION;
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";
const DATA_DIR = resolve(process.env.DATA_DIR || "./data");
const DB_PATH = join(DATA_DIR, "juzhong.db");
const BLOBS_DIR = join(DATA_DIR, "blobs");
const MIGRATIONS_DIR = resolve(process.env.MIGRATIONS_DIR || "./migrations");
const PUBLIC_DIR = resolve(process.env.PUBLIC_DIR || "./public");
const LLM_BASE_URL = (process.env.LLM_BASE_URL || "").replace(/\/$/, "");
const LLM_API_KEY = process.env.LLM_API_KEY || "";
const LLM_MODEL = process.env.LLM_MODEL || "";
const LLM_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS || 30000);
const MAX_BODY_BYTES = 10 * 1024 * 1024; // 头像/图片 base64 上限约 3MB，留足余量

const log = (...a: unknown[]) => console.log(`[juzhong ${new Date().toISOString()}]`, ...a);

// ---------- 数据目录与数据库初始化（迁移启动时自动跑，幂等） ----------
mkdirSync(DATA_DIR, { recursive: true });
mkdirSync(BLOBS_DIR, { recursive: true });

const sqlite = new Database(DB_PATH);
sqlite.exec("PRAGMA journal_mode=WAL;");
sqlite.exec("PRAGMA busy_timeout=5000;");
sqlite.exec(
  "CREATE TABLE IF NOT EXISTS __migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL);",
);
const applied = new Set<string>(
  (sqlite.query("SELECT name FROM __migrations").all() as { name: string }[]).map((r) => r.name),
);
if (!existsSync(MIGRATIONS_DIR)) {
  log(`[migrate] 迁移目录不存在: ${MIGRATIONS_DIR}（请先 bun run build）`);
} else {
  for (const file of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort()) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(MIGRATIONS_DIR, file), "utf8");
    let failed = false;
    for (const stmt of sql.split("--> statement-breakpoint")) {
      const s = stmt.trim();
      if (!s) continue;
      try {
        sqlite.exec(s);
      } catch (e) {
        // DROP TABLE 在全新库上会报错（表本就不存在），忽略；
        // 其他语句失败则本轮不标记已应用，下次启动重试
        if (/^\s*DROP\s+TABLE/i.test(s)) {
          log(`[migrate] ${file}: 忽略 ${s.slice(0, 40)}`);
        } else {
          failed = true;
          log(`[migrate] ${file} 失败: ${(e as Error).message} | 语句: ${s.slice(0, 120)}`);
        }
      }
    }
    if (!failed) {
      sqlite.query("INSERT INTO __migrations (name, applied_at) VALUES (?, ?)").run(file, Date.now());
      log(`[migrate] 已应用 ${file}`);
    } else {
      log(`[migrate] ${file} 未完全成功，下次启动将重试`);
    }
  }
}
const db: any = drizzle(sqlite);

// ---------- 文件存储（本地文件系统，替代托管平台 blob 服务） ----------
const MIME_BY_EXT: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};
function safeBlobPath(key: string): string {
  if (!key || key.includes("..") || key.startsWith("/") || key.includes("\\")) {
    throw new Error("非法的 blob key");
  }
  return join(BLOBS_DIR, ...key.split("/"));
}
const blobs: Ctx["blobs"] = {
  async put(key, data, options) {
    const file = safeBlobPath(key);
    mkdirSync(dirname(file), { recursive: true });
    const buf = typeof data === "string" ? Buffer.from(data) : Buffer.from(data as ArrayBuffer);
    writeFileSync(file, buf);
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
    return `/blobs/${key}`;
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
const inference: Ctx["inference"] = {
  async complete(prompt, options) {
    if (!LLM_API_KEY || !LLM_BASE_URL || !LLM_MODEL) {
      throw new Error("未配置大模型服务（LLM_API_KEY/LLM_BASE_URL/LLM_MODEL）");
    }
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
    const body: any = await res.json();
    const text: string = body?.choices?.[0]?.message?.content ?? "";
    if (!text) throw new Error("大模型返回为空");
    return options.schema.parse(extractJson(text));
  },
};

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

// ---------- Action 分发（与前端 ./actions 协议一致） ----------
function makeCtx(declared: readonly PrivilegedContract[] | undefined): Ctx {
  return {
    db: () => db,
    blobs,
    inference,
    invalidateQueries: () => {}, // 独立部署无跨客户端推送；前端轮询兜底
    ...createPrivilegedExecutor(declared, privilegedTransport),
  };
}

// SQLite 写操作串行化，避免并发写冲突
let queue: Promise<unknown> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

async function dispatch(actionName: string, args: unknown) {
  const def: any = (Actions as Record<string, any>)[actionName];
  if (!def || typeof def.handler !== "function" || !def.request || !def.response) {
    const err: any = new Error(`未知接口: ${actionName}`);
    err.status = 400;
    throw err;
  }
  const parsedArgs = def.request.parse(args ?? {});
  const result = await withLock(() => def.handler(makeCtx(def.privileged), parsedArgs));
  return def.response.parse(result);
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
function serveFile(file: string, immutable: boolean): Response {
  const ext = extname(file).toLowerCase();
  return new Response(Bun.file(file), {
    headers: {
      "content-type": STATIC_MIME[ext] || "application/octet-stream",
      "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    },
  });
}
function safePublicPath(urlPath: string): string | null {
  const decoded = decodeURIComponent(urlPath);
  const full = join(PUBLIC_DIR, decoded);
  if (!full.startsWith(PUBLIC_DIR + sep) && full !== PUBLIC_DIR) return null;
  return full;
}

// ---------- HTTP 服务 ----------
Bun.serve({
  port: PORT,
  hostname: HOST,
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === "/health") {
      return Response.json({ ok: true, version: VERSION });
    }

    if (path === "/actions") {
      if (req.method !== "POST") {
        return Response.json({ error: "只支持 POST" }, { status: 405 });
      }
      let bodyText: string;
      try {
        bodyText = await req.text();
      } catch {
        return Response.json({ error: "读取请求失败" }, { status: 400 });
      }
      if (bodyText.length > MAX_BODY_BYTES) {
        return Response.json({ error: "请求体过大" }, { status: 413 });
      }
      let body: any;
      try {
        body = JSON.parse(bodyText || "{}");
      } catch {
        return Response.json({ error: "请求不是合法 JSON" }, { status: 400 });
      }
      try {
        const data = await dispatch(String(body.action || ""), body.args ?? {});
        return Response.json({ data });
      } catch (e: any) {
        const msg = e?.issues
          ? `参数校验失败: ${e.issues.map((i: any) => `${i.path?.join(".") || ""} ${i.message}`).join("; ")}`
          : e?.message || "接口执行失败";
        log(`[actions] ${body.action} 失败: ${msg}`);
        return Response.json({ error: msg }, { status: e?.status || 500 });
      }
    }

    if (path.startsWith("/blobs/")) {
      const key = decodeURIComponent(path.slice("/blobs/".length));
      try {
        const file = safeBlobPath(key);
        if (!existsSync(file) || !statSync(file).isFile()) {
          return new Response("Not found", { status: 404 });
        }
        let contentType = MIME_BY_EXT[extname(key).toLowerCase()] || "application/octet-stream";
        try {
          const meta = JSON.parse(readFileSync(file + ".meta.json", "utf8"));
          if (meta.contentType) contentType = meta.contentType;
        } catch { /* 无 meta 时用扩展名判断 */ }
        return new Response(Bun.file(file), {
          headers: { "content-type": contentType, "cache-control": "public, max-age=86400" },
        });
      } catch {
        return new Response("Not found", { status: 404 });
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
    return new Response("前端文件缺失，请先执行 bun run build", { status: 500 });
  },
});

log(`聚众客服 v${VERSION} 已启动: http://${HOST}:${PORT}`);
log(`数据目录: ${DATA_DIR} | 数据库: ${DB_PATH}`);
log(`大模型: ${LLM_API_KEY && LLM_BASE_URL && LLM_MODEL ? `已配置 (${LLM_MODEL})` : "未配置，AI 将降级为知识库关键词匹配+转人工"}`);
log(`接口: POST /actions | 健康检查: GET /health`);
