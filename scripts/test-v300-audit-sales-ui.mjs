/* v3.0.0 审计/UI/售卖回归：售后/账本待处理优先、黑名单/知识库/话术
   去截断、关联工单首次响应去 20 截断、通话占用 SQL 判定。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const CUR = JSON.parse(read("package.json")).version;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};
const appSrc = read("client/src/App.tsx");
check("版本 3.0.0 多处一致", CUR === "3.0.0"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.0<em>.0</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("资金待处理优先界面明示",
  appSrc.includes("待处理/处理中优先显示 {afterQ.data.limit} 张")
  && appSrc.includes("待处理/处理中优先显示 {ledgerQ.data.limit} 条"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v300-"));
const port = 30000 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!", HEALTH_DETAIL_TOKEN: "test-health" },
    stdio: ["ignore", "pipe", "pipe"],
  });
};
const stopServer = async () => {
  if (!proc) return;
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  proc = null;
};
const waitHealth = async () => {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return await r.json(); }
    catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
};
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (res) => res.body.data ?? {};
const errOf = (res) => res.body.error ?? res.body.message ?? "";
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return "";
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    return dataOf(await action("login",
      { account, password: "AgentPass456!" })).sessionToken ?? "";
  }
  return first.sessionToken;
};

let pendingAfterId = 0, pendingLedgerId = 0, firstBlockId = 0;
let firstKbId = 0, firstPhraseId = 0, convId = 0, callConvId = 0;
try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR, JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  await stopServer();

  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  db.transaction(() => {
    /* 更早待处理售后 + 505 张近期已完成 */
    const insAfter = db.query(`INSERT INTO after_sales
      (transaction_id, type, amount_cents, reason, status, created_at, updated_at)
      VALUES (1, 'refund', 100, ?, ?, ?, ?) RETURNING id`);
    pendingAfterId = insAfter.get("更早待打款", "pending", now - 9000000, now - 9000000).id;
    for (let i = 0; i < 505; i++) insAfter.get(`已完成${i}`, "completed", now + i, now + i);
    /* 更早待处理账本 + 1005 条近期已完成 */
    const insLedger = db.query(`INSERT INTO ledger
      (ref_type, ref_id, direction, amount_cents, reason, status, created_at)
      VALUES ('refund', 1, 'out', 100, ?, ?, ?) RETURNING id`);
    pendingLedgerId = insLedger.get("更早待处理", "pending", now - 9000000).id;
    for (let i = 0; i < 1005; i++) insLedger.get(`已完成${i}`, "completed", now + i);
    /* 黑名单 505：最早一条此前不可见无法解除 */
    const insBlock = db.query(`INSERT INTO visitor_blocklist
      (key_type, block_key, display_name, created_at)
      VALUES ('name', ?, ?, ?) RETURNING id`);
    for (let i = 0; i < 505; i++) {
      const id = insBlock.get(`访客${i}`, `访客${i}`, now + i).id;
      if (i === 0) firstBlockId = id;
    }
    /* 知识库 505：最早更新一条此前搜索查不到 */
    const insKb = db.query(`INSERT INTO knowledge
      (question, answer, created_at, updated_at) VALUES (?, '答', ?, ?) RETURNING id`);
    for (let i = 0; i < 505; i++) {
      const id = insKb.get(`问题${i}`, now + i, now + i).id;
      if (i === 0) firstKbId = id;
    }
    /* 团队话术 305：最早一条此前不可见 */
    const insPhrase = db.query(`INSERT INTO phrases
      (title, body, scope, owner, created_at) VALUES (?, '内容', 'team', '', ?) RETURNING id`);
    for (let i = 0; i < 305; i++) {
      const id = insPhrase.get(`话术${i}`, now + i).id;
      if (i === 0) firstPhraseId = id;
    }
    /* 会话 + 25 张关联工单未记首次响应 */
    convId = db.query(`INSERT INTO conversations
      (visitor_name, status, is_demo, created_at, updated_at)
      VALUES ('工单客户', 'waiting', 0, ?, ?) RETURNING id`).get(now, now).id;
    const insTk = db.query(`INSERT INTO tickets
      (title, status, conversation_id, is_demo, created_at, updated_at)
      VALUES (?, '待处理', ?, 0, ?, ?)`);
    for (let i = 0; i < 25; i++) insTk.run(`关联工单${i}`, convId, now + i, now + i);
    /* 通话：更早响铃 + 25 通近期已结束 */
    callConvId = db.query(`INSERT INTO conversations
      (visitor_name, status, is_demo, created_at, updated_at)
      VALUES ('通话客户', 'waiting', 0, ?, ?) RETURNING id`).get(now, now).id;
    const insCall = db.query(`INSERT INTO call_sessions
      (conversation_id, status, created_at) VALUES (?, ?, ?)`);
    insCall.run(callConvId, "ringing", now - 9000000);
    for (let i = 0; i < 25; i++) insCall.run(callConvId, "ended", now + i);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const after = dataOf(await action("listAfterSales", { sessionToken: admin2 }));
  check("售后待处理优先入窗",
    after.items?.[0]?.id === pendingAfterId && after.items?.length === 500
    && after.truncated === true && after.total === 506,
    JSON.stringify({ first: after.items?.[0]?.id, total: after.total }));
  const ledger = dataOf(await action("listLedger", { sessionToken: admin2 }));
  check("账本待处理优先入窗",
    ledger.items?.[0]?.id === pendingLedgerId && ledger.items?.length === 1000
    && ledger.truncated === true && ledger.total === 1006,
    JSON.stringify({ first: ledger.items?.[0]?.id, total: ledger.total }));
  const block = dataOf(await action("listBlocklist", { sessionToken: admin2 }));
  check("黑名单去截断最早可见",
    block.items?.some((b) => b.id === firstBlockId)
    && block.total === block.items?.length && block.truncated === false,
    JSON.stringify({ total: block.total, n: block.items?.length }));
  const kb = dataOf(await action("listKnowledge", { sessionToken: admin2 }));
  check("知识库去截断最早可见",
    kb.items?.some((k) => k.id === firstKbId)
    && kb.total === kb.items?.length && kb.truncated === false,
    JSON.stringify({ total: kb.total, n: kb.items?.length }));
  const phrases = dataOf(await action("listPhrases", { sessionToken: admin2 }));
  check("话术去截断最早可见",
    phrases.items?.some((p) => p.id === firstPhraseId)
    && phrases.total === phrases.items?.length && phrases.truncated === false,
    JSON.stringify({ total: phrases.total, n: phrases.items?.length }));

  const reply = await action("agentSend", {
    sessionToken: admin2, conversationId: convId, body: "您好，我来处理。",
  });
  check("客服回复成功", !errOf(reply), errOf(reply));
  const tickets = dataOf(await action("listTickets", { sessionToken: admin2 }));
  const linked = (tickets.items ?? []).filter((t) => t.conversationId === convId);
  check("关联工单 25 张全记首次响应",
    linked.length === 25 && linked.every((t) => t.slaFirstResponseAt),
    JSON.stringify({ n: linked.length,
      marked: linked.filter((t) => t.slaFirstResponseAt).length }));

  const call = await action("startCall", {
    sessionToken: admin2, conversationId: callConvId, type: "voice", callerRole: "agent",
  });
  check("窗口外响铃通话仍拦截新建",
    errOf(call).includes("已有通话响铃中"), errOf(call));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.0.0 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
