#!/usr/bin/env bun
/**
 * 聚众客服压测/基准脚本（v1.8.0 架构升级留档，可复现）。
 *
 * 前置：服务已启动且数据库已完成迁移（先启动一次再跑本脚本种子）。
 * 用法：
 *   bun scripts/bench.mjs --base http://127.0.0.1:3100 --db ./data/juzhong.db \
 *     --seconds 30 [--incremental] [--label baseline]
 * 种子（幂等）：200 个进行中对话 × 每对话 100 条消息 + 100 条知识库，
 * 直接写 SQLite（只用于压测库，切勿对生产库执行）。
 * 负载：20 坐席每 3 秒轮询对话列表+详情、每 6 秒回复一条；
 *       50 访客每 2 秒发一条消息（v2.0.0 带 visitorToken）、每 3 秒轮询详情；
 *       5 路每 5 秒轮换全文检索/统计/资金汇总/质检报表。
 * 输出：各动作请求数/错误数/p50/p95/平均响应字节，及总吞吐与总流量。
 * --incremental 时轮询带增量游标（v1.8.0+），与全量轮询对比流量。
 */
import { Database } from "bun:sqlite";

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : dflt;
};
const BASE = arg("base", "http://127.0.0.1:3100");
const DB_PATH = arg("db", "./data/juzhong.db");
const SECONDS = Number(arg("seconds", "30"));
const INCREMENTAL = process.argv.includes("--incremental");
const LABEL = arg("label", INCREMENTAL ? "incremental" : "full");
const CONVS = 200, MSGS_PER_CONV = 100, AGENTS = 20, VISITORS = 50;

// ---------- 种子 ----------
{
  const db = new Database(DB_PATH);
  const n = db.query("SELECT COUNT(*) c FROM conversations").get().c;
  if (n < CONVS) {
    const now = Date.now();
    const insC = db.prepare(
      "INSERT INTO conversations (visitor_name, contact, channel, status, assignee, unread, tags, note, source_page, routing_group, member_id, is_demo, created_at, updated_at) VALUES (?,?,?,?,?,0,'','','','','',0,?,?)");
    const insM = db.prepare(
      "INSERT INTO messages (conversation_id, sender, body, created_at) VALUES (?,?,?,?)");
    const insK = db.prepare(
      "INSERT INTO knowledge (question, answer, category, enabled, hits, is_demo, created_at, updated_at) VALUES (?,?,?,1,0,0,?,?)");
    db.exec("BEGIN");
    for (let i = n; i < CONVS; i++) {
      const t = now - (CONVS - i) * 60000;
      const r = insC.run(`访客${i}`, "", "网站", "active", "我", t, t);
      const cid = Number(r.lastInsertRowid);
      for (let j = 0; j < MSGS_PER_CONV; j++) {
        insM.run(cid, j % 2 ? "agent" : "visitor",
          `第${j}条消息：关于订单物流与退款政策的咨询内容，麻烦客服帮忙确认一下处理进度，谢谢。`, t + j * 1000);
      }
    }
    for (let i = 0; i < 100; i++) insK.run(`常见问题${i}怎么处理`, `这是第${i}条知识库答案，包含退款、物流、发票等说明文字。`, "通用", now, now);
    db.exec("COMMIT");
    console.log(`[seed] 已写入 ${CONVS} 对话 × ${MSGS_PER_CONV} 消息 + 100 知识库`);
  } else {
    console.log(`[seed] 已有 ${n} 个对话，跳过种子`);
  }
  // v2.0.0：访客令牌只签发一次，压测重跑前清掉旧令牌以便重新补发（仅压测库）
  try { db.exec("DELETE FROM visitor_tokens"); } catch { /* 老库无此表 */ }
  db.close();
}

// ---------- HTTP 客户端与统计 ----------
const stats = new Map();
function record(action, ms, bytes, ok) {
  let s = stats.get(action);
  if (!s) stats.set(action, s = { n: 0, err: 0, bytes: 0, times: [] });
  s.n++; s.bytes += bytes; s.times.push(ms); if (!ok) s.err++;
}
async function call(action, args) {
  const t0 = performance.now();
  try {
    const res = await fetch(`${BASE}/actions`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, args }),
    });
    const text = await res.text();
    const ms = performance.now() - t0;
    let data = null, ok = res.ok;
    try { const j = JSON.parse(text); data = j.data ?? null; if (j.error) { ok = false; if (!call.seenErr?.has(action)) { (call.seenErr ??= new Set()).add(action); console.log(`[err] ${action}: ${res.status} ${j.error}`); } } } catch { ok = false; }
    record(action, ms, text.length, ok);
    return data;
  } catch {
    record(action, performance.now() - t0, 0, false);
    return null;
  }
}

// 登录（默认管理员首次登录强制改密，压测库统一改成 Bench123456）
let token = "";
{
  let r = await call("login", { account: "admin", password: "Bench123456", remember: true });
  if (!r?.sessionToken) {
    r = await call("login", { account: "admin", password: "admin123456", remember: true });
    token = r?.sessionToken || "";
    if (token) await call("changeAccountPassword", {
      sessionToken: token, currentPassword: "admin123456",
      newPassword: "Bench123456", confirmPassword: "Bench123456",
    });
    r = await call("login", { account: "admin", password: "Bench123456", remember: true });
  }
  token = r?.sessionToken || token;
  if (!token) { console.error("登录失败，压测中止"); process.exit(1); }
}
const first = await call("listConversations", { sessionToken: token });
const convIds = (first?.conversations ?? []).map((c) => c.id);
console.log(`[bench] ${LABEL} base=${BASE} 对话=${convIds.length} 时长=${SECONDS}s 增量=${INCREMENTAL}`);
stats.clear();

const deadline = Date.now() + SECONDS * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = () => Math.random() * 500;

async function agentLoop(idx) {
  await sleep(jitter());
  let since = 0, lastFull = 0;
  const cursors = new Map();
  let tick = 0;
  while (Date.now() < deadline) {
    const t0 = Date.now();
    const args = { sessionToken: token };
    if (INCREMENTAL && since && t0 - lastFull < 30000) { args.sinceUpdatedAt = since; args.includeSearchText = false; }
    else lastFull = t0;
    const r = await call("listConversations", args);
    if (r?.sync?.serverTime) since = r.sync.serverTime;
    const cid = convIds[(idx * 7 + tick) % Math.min(50, convIds.length)];
    const dArgs = { sessionToken: token, id: cid };
    if (INCREMENTAL && cursors.get(cid)) dArgs.sinceMessageId = cursors.get(cid);
    const d = await call("getConversation", dArgs);
    if (d?.sync?.lastMessageId) cursors.set(cid, d.sync.lastMessageId);
    if (tick % 2 === 0) {
      await call("agentSend", { sessionToken: token, conversationId: cid, body: "好的，我来帮您确认一下进度。" });
    }
    tick++;
    await sleep(Math.max(0, 3000 - (Date.now() - t0)));
  }
}
async function visitorLoop(idx) {
  await sleep(jitter());
  const cid = convIds[idx % convIds.length];
  // v2.0.0 访客动作须带 visitorToken：种子对话从未签发，先补发一次
  const tk = await call("getVisitorToken", { conversationId: cid, visitorToken: "" });
  const visitorToken = tk?.visitorToken ?? "";
  let cursor = 0, tick = 0;
  while (Date.now() < deadline) {
    const t0 = Date.now();
    await call("visitorSend", { conversationId: cid, visitorToken, body: `访客${idx}追问：我的订单到哪一步了？（${tick}）` });
    if (tick % 2 === 0 || tick === 0) {
      const dArgs = { sessionToken: token, id: cid };
      if (INCREMENTAL && cursor) dArgs.sinceMessageId = cursor;
      const d = await call("getConversation", dArgs);
      if (d?.sync?.lastMessageId) cursor = d.sync.lastMessageId;
    }
    tick++;
    await sleep(Math.max(0, 2000 - (Date.now() - t0)));
  }
}

async function queryLoop(idx) {
  await sleep(jitter());
  let tick = idx;
  while (Date.now() < deadline) {
    const t0 = Date.now();
    const pick = tick++ % 5;
    if (pick === 0) await call("searchAll", { sessionToken: token, keyword: "退款" });
    else if (pick === 1) await call("stats", { sessionToken: token, range: "30d", timeZone: "Asia/Shanghai" });
    else if (pick === 2) await call("getFundsSummary", { sessionToken: token, from: "", to: "" });
    else if (pick === 3) await call("getQualityReport", { sessionToken: token, agent: "", group: "", from: "", to: "" });
    else await call("listCustomers", { sessionToken: token, limit: 200 });
    await sleep(Math.max(0, 5000 - (Date.now() - t0)));
  }
}

const t0 = Date.now();
await Promise.all([
  ...Array.from({ length: AGENTS }, (_, i) => agentLoop(i)),
  ...Array.from({ length: VISITORS }, (_, i) => visitorLoop(i)),
  ...Array.from({ length: 5 }, (_, i) => queryLoop(i)),
]);
const elapsed = (Date.now() - t0) / 1000;
const pct = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0;
};
let totalN = 0, totalErr = 0, totalBytes = 0;
console.log(`\n=== ${LABEL}（${elapsed.toFixed(1)}s，${AGENTS} 坐席轮询 + ${VISITORS} 访客发消息 + 5 路搜索/统计）===`);
console.log("action            n     err   p50ms   p95ms   avgKB");
for (const [action, s] of [...stats.entries()].sort()) {
  totalN += s.n; totalErr += s.err; totalBytes += s.bytes;
  console.log(
    `${action.padEnd(18)}${String(s.n).padEnd(6)}${String(s.err).padEnd(6)}` +
    `${pct(s.times, 50).toFixed(1).padEnd(8)}${pct(s.times, 95).toFixed(1).padEnd(8)}` +
    `${(s.bytes / s.n / 1024).toFixed(1)}`);
}
console.log(`合计 ${totalN} 请求，错误 ${totalErr}，吞吐 ${(totalN / elapsed).toFixed(1)} req/s，响应流量 ${(totalBytes / 1024 / 1024).toFixed(2)} MB（${(totalBytes / elapsed / 1024).toFixed(0)} KB/s）`);
