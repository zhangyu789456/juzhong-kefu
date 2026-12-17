/* v2.9.5 审计/UI/售卖回归：懒扫描分批排空（邀请/离线访客/暂停回流/
   保留清理）、未读与访客聚合精确计数、剩余列表截断明示。登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
const actionsSrc = read("server/src/actions.ts");
const appSrc = read("client/src/App.tsx");
const site = read("website/index.html");
check("版本多处一致（动态当前版）", Boolean(CUR)
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && site.includes(`v${CUR}`) && site.includes(`v${CUR.split(".").slice(0,2).join(".")}<em>.${CUR.split(".")[2]}</em>`)
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actionsSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("懒扫描排空写法在位", actionsSrc.includes("分批排空")
  && (actionsSrc.match(/batch < (100|200)/g) ?? []).length >= 6);
check("截断界面明示（导入/访客/额度/操作记录）",
  appSrc.includes("更早批次在此不可见")
  && appSrc.includes("访问次数为全量统计")
  && appSrc.includes("更早流水在此不可见")
  && appSrc.includes("更早记录在此不可见"));
check("角标用服务端精确未读", appSrc.includes("serverNotifsQ.data?.total"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v295-"));
const port = 29500 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!" },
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

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR, JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));

  await stopServer();
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const agentName = db.query("SELECT agent_name AS n FROM accounts WHERE username='admin'").get()?.n ?? "";
  db.transaction(() => {
    /* 懒扫描积压：每类都超过旧单批上限 */
    const insSess = db.query(`INSERT INTO visitor_sessions
      (visitor_id, first_seen_at, last_seen_at, page_entered_at, created_at) VALUES (?, ?, ?, ?, ?)`);
    for (let i = 0; i < 250; i++) insSess.run(`ghost-${i}`, now - 3600000, now - 3600000, now - 3600000, now - 3600000);
    const insInv = db.query(`INSERT INTO visitor_invites
      (visitor_id, agent_name, status, created_at) VALUES (?, '客服', 'pending', ?)`);
    for (let i = 0; i < 250; i++) insInv.run(`ghost-${i}`, now - 3600000);
    const insSnooze = db.query(`INSERT INTO conversations
      (visitor_name, status, snoozed_until, created_at, updated_at)
      VALUES (?, 'snoozed', ?, ?, ?)`);
    for (let i = 0; i < 550; i++) insSnooze.run(`暂停${i}`, now - 60000, now - 3600000, now - 3600000);
    const insClosed = db.query(`INSERT INTO conversations
      (visitor_name, status, created_at, updated_at) VALUES (?, 'closed', ?, ?)`);
    for (let i = 0; i < 250; i++) insClosed.run(`超期${i}`, now - 40 * 86400000, now - 40 * 86400000);
    /* 未读超窗口 */
    const insNotice = db.query(`INSERT INTO system_notices
      (kind, severity, title, body, audience, is_active, created_by, created_at)
      VALUES ('manual', 'info', ?, '', 'all', 1, 'admin', ?)`);
    for (let i = 0; i < 105; i++) insNotice.run(`通知${i}`, now + i);
    const insNotif = db.query(`INSERT INTO agent_notifications
      (agent_name, type, title, is_read, created_at) VALUES (?, 'system', ?, 0, ?)`);
    for (let i = 0; i < 60; i++) insNotif.run(agentName, `提醒${i}`, now + i);
    /* 访客事件超 100 */
    const insEv = db.query(`INSERT INTO visitor_events
      (visitor_id, type, detail, created_at) VALUES ('old-visitor', 'page_view', '', ?)`);
    for (let i = 0; i < 150; i++) insEv.run(now - 86400000 + i * 1000);
    /* 剩余列表超限 */
    const insAe = db.query(`INSERT INTO account_events
      (actor, target, action, created_at) VALUES ('a', 'b', '测试', ?)`);
    for (let i = 0; i < 105; i++) insAe.run(now + i);
    const insKi = db.query(`INSERT INTO knowledge_imports
      (file_name, created_at) VALUES (?, ?)`);
    for (let i = 0; i < 55; i++) insKi.run(`f${i}.txt`, now + i);
    const insQl = db.query(`INSERT INTO ai_quota_ledger
      (delta, balance_after, kind, created_at) VALUES (1, 1, 'grant', ?)`);
    for (let i = 0; i < 55; i++) insQl.run(now + i);
    const insSl = db.query(`INSERT INTO sensitive_logs
      (conversation_id, word, created_at) VALUES (1, '词', ?)`);
    for (let i = 0; i < 505; i++) insSl.run(now + i);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const visitors = dataOf(await action("listVisitors", { sessionToken: admin2 }));
  check("离线幽灵访客一次排空", visitors.onlineCount === 0,
    JSON.stringify(visitors).slice(0, 200));
  const db2 = new Database(join(dataDir, "juzhong.db"), { readonly: true });
  const pendingInv = db2.query(
    "SELECT COUNT(*) AS c FROM visitor_invites WHERE status='pending'").get().c;
  check("过期邀请一次排空", pendingInv === 0, pendingInv);

  await action("listConversations", { sessionToken: admin2 });
  const snoozedLeft = db2.query(
    "SELECT COUNT(*) AS c FROM conversations WHERE status='snoozed'").get().c;
  check("到期暂停一次排空回流", snoozedLeft === 0, snoozedLeft);
  db2.close();

  const cur = dataOf(await action("getSettings", { sessionToken: admin2 })).settings;
  await action("saveSettings", { sessionToken: admin2,
    settings: { ...cur, conversationRetentionDays: 30 } });
  const cleaned = dataOf(await action("cleanupExpiredData", { sessionToken: admin2 }));
  check("保留清理一次排空 250", cleaned.conversationsRemoved === 250,
    JSON.stringify(cleaned));

  const notices = dataOf(await action("listSystemNotices", { sessionToken: admin2 }));
  check("系统通知未读精确计数", notices.unreadCount >= 105 && notices.total >= 105
    && notices.truncated === true && notices.items.length === 100,
    JSON.stringify({ u: notices.unreadCount, t: notices.total }));
  const notifs = dataOf(await action("listNotifications", { sessionToken: admin2 }));
  check("站内通知未读精确计数", notifs.total >= 60 && notifs.truncated === true
    && notifs.items.length === 50, JSON.stringify({ t: notifs.total }));

  const hist = dataOf(await action("getVisitorHistory",
    { sessionToken: admin2, visitorId: "old-visitor" }));
  check("访客访问次数全量聚合", hist.visitor?.visitCount === 150
    && hist.eventsTotal === 150 && hist.eventsTruncated === true
    && hist.events.length === 100, JSON.stringify(hist.visitor));

  const ae = dataOf(await action("listAccountEvents", { sessionToken: admin2 }));
  check("操作记录截断明示", ae.total >= 105 && ae.truncated === true && ae.limit === 100,
    JSON.stringify({ t: ae.total }));
  const ki = dataOf(await action("listKnowledgeImports", { sessionToken: admin2 }));
  check("导入记录截断明示", ki.total >= 55 && ki.truncated === true && ki.limit === 50,
    JSON.stringify({ t: ki.total }));
  const quota = dataOf(await action("getAiQuota", { sessionToken: admin2 }));
  check("额度流水截断明示", quota.ledgerTotal >= 55
    && quota.ledgerTruncated === true && quota.ledgerLimit === 50,
    JSON.stringify({ t: quota.ledgerTotal }));
  const sl = dataOf(await action("listSensitiveLogs", { sessionToken: admin2 }));
  check("敏感词日志截断明示", sl.total >= 505 && sl.truncated === true && sl.limit === 500,
    JSON.stringify({ t: sl.total }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.9.5 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
