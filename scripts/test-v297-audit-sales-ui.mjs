/* v2.9.7 审计/UI/售卖回归：待处理优先窗口补齐（会话/工单/质检）、
   精确角标计数、工单事件公平、长会话截断明示、技能组自动分配生效。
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
check("版本 2.9.7 多处一致", CUR === "2.9.7"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v2.9<em>.7</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("截断/精确计数界面明示",
  appSrc.includes("待接入/接待中优先显示")
  && appSrc.includes("未关闭优先显示")
  && appSrc.includes("待复核优先显示")
  && appSrc.includes("更早消息在此不可见")
  && appSrc.includes("每张工单时间线仅保留最近 100 条"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v297-"));
const port = 29700 + Math.floor(Math.random() * 200);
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

let waitingId = 0, openTicketId = 0, quietTicketId = 0, pendingQaConv = 0,
  longConv = 0, groupConv = 0, noGroupConv = 0;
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
    const insConv = db.query(`INSERT INTO conversations
      (visitor_name, status, assignee, unread, routing_group, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`);
    waitingId = insConv.get("久等访客", "waiting", "", 3, "", now - 9000000, now - 9000000).id;
    groupConv = insConv.get("售后访客", "waiting", "", 0, "售后组", now - 8000000, now - 8000000).id;
    noGroupConv = insConv.get("财务访客", "waiting", "", 0, "财务组", now - 7000000, now - 7000000).id;
    longConv = insConv.get("长聊访客", "active", "我", 0, "", now - 6000000, now - 6000000).id;
    const insMsg = db.query(`INSERT INTO messages
      (conversation_id, sender, body, created_at) VALUES (?, 'visitor', ?, ?)`);
    for (let i = 0; i < 505; i++) insMsg.run(longConv, `消息${i}`, now - 6000000 + i);
    for (let i = 0; i < 205; i++) {
      insConv.get(`已关闭访客${i}`, "closed", "我", 0, "", now + i, now + i);
    }
    /* 工单：更早未关闭 + 305 张近期已关闭 */
    const insTicket = db.query(`INSERT INTO tickets
      (title, status, created_at, updated_at) VALUES (?, ?, ?, ?) RETURNING id`);
    openTicketId = insTicket.get("久等工单", "待处理", now - 9000000, now - 9000000).id;
    quietTicketId = insTicket.get("安静工单", "处理中", now - 8000000, now - 8000000).id;
    const noisyId = insTicket.get("高频工单", "处理中", now, now).id;
    for (let i = 0; i < 305; i++) insTicket.get(`已关闭工单${i}`, "已关闭", now + i, now + i);
    const insEv = db.query(`INSERT INTO ticket_events
      (ticket_id, type, operator, detail, created_at) VALUES (?, 'note', '客服', ?, ?)`);
    insEv.run(quietTicketId, "安静工单唯一记录", now - 8000000);
    for (let i = 0; i < 150; i++) insEv.run(noisyId, `高频备注${i}`, now + i);
    /* 质检：更早待复核 + 505 条近期已复核（独有客服只在已复核里） */
    pendingQaConv = insConv.get("待复核访客", "closed", "我", 0, "", now - 9000000, now - 9000000).id;
    const insQa = db.query(`INSERT INTO ai_quality
      (conversation_id, review_status, created_at) VALUES (?, ?, ?)`);
    insQa.run(pendingQaConv, "pending_review", now - 9000000);
    for (let i = 0; i < 505; i++) {
      const cid = insConv.get(`已复核访客${i}`, "closed", "独有客服", 0, "", now + i, now + i).id;
      insQa.run(cid, "reviewed", now + i);
    }
    /* 技能组：售后组含小王（坐席名单默认小王属售后组且在线）；
       财务组成员为不存在的客服，组内无人可用 */
    const g1 = db.query(`INSERT INTO skill_groups (name, created_at)
      VALUES ('售后组', ?) RETURNING id`).get(now).id;
    db.query(`INSERT INTO group_members (group_id, agent_name, created_at)
      VALUES (?, '小王', ?)`).run(g1, now);
    const g2 = db.query(`INSERT INTO skill_groups (name, created_at)
      VALUES ('财务组', ?) RETURNING id`).get(now).id;
    db.query(`INSERT INTO group_members (group_id, agent_name, created_at)
      VALUES (?, '不存在客服', ?)`).run(g2, now);
    /* 分配策略改优先分配：旧口径必派名单第一位「我」（售前组） */
    const row = db.query("SELECT data FROM settings WHERE id = 1").get();
    if (row) {
      const s = JSON.parse(row.data);
      s.assignStrategy = "priority";
      db.query("UPDATE settings SET data = ? WHERE id = 1").run(JSON.stringify(s));
    }
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const convs = dataOf(await action("listConversations", { sessionToken: admin2 }));
  check("会话待接入优先入窗+精确计数",
    convs.conversations?.some((c) => c.id === waitingId)
    && convs.sync?.truncated === true && convs.total > 200 && convs.limit === 200
    && convs.counts?.waiting === 3 && convs.counts?.unread === 3
    && (convs.counts?.activeLoads?.["我"] ?? 0) >= 1,
    JSON.stringify({ n: convs.conversations?.length, total: convs.total, counts: convs.counts }));

  const tickets = dataOf(await action("listTickets", { sessionToken: admin2 }));
  const quiet = tickets.items?.find((t) => t.id === quietTicketId);
  check("工单未关闭优先+精确计数+事件公平",
    tickets.items?.some((t) => t.id === openTicketId)
    && tickets.openTotal === 3 && tickets.truncated === true
    && quiet?.events?.some((e) => e.detail.includes("唯一记录"))
    && tickets.eventsTruncated === true,
    JSON.stringify({ open: tickets.openTotal, quietEv: quiet?.events?.length }));

  const qa = dataOf(await action("listQaQueue", { sessionToken: admin2, status: "all" }));
  check("质检待复核优先+截断明示+客服全量名单",
    qa.items?.[0]?.conversationId === pendingQaConv
    && qa.total === 506 && qa.truncated === true && qa.limit === 500
    && qa.agents?.includes("独有客服"),
    JSON.stringify({ first: qa.items?.[0]?.conversationId, total: qa.total, agents: qa.agents }));

  const detail = dataOf(await action("getConversation",
    { sessionToken: admin2, id: longConv }));
  check("长会话消息截断明示",
    detail.sync?.messagesTotal === 505 && detail.sync?.messagesTruncated === true
    && detail.messages?.length === 500,
    JSON.stringify(detail.sync));

  const assigned = dataOf(await action("autoAssign",
    { sessionToken: admin2, conversationId: groupConv }));
  check("技能组自动分配只派组内", assigned.assigned === "小王",
    JSON.stringify(assigned).slice(0, 200));
  const noAssign = dataOf(await action("autoAssign",
    { sessionToken: admin2, conversationId: noGroupConv }));
  check("组内无人可用不派组外", noAssign.assigned === ""
    && String(noAssign.message).includes("组内暂无可分配"),
    JSON.stringify(noAssign).slice(0, 200));

  /* 降档：试用到期后存量指定组不影响派单（回退全员优先分配） */
  await stopServer();
  const db2 = new Database(join(dataDir, "juzhong.db"));
  const row2 = db2.query("SELECT data FROM settings WHERE id = 1").get();
  const s2 = JSON.parse(row2.data);
  s2.trialStartedAt = new Date(Date.now() - 30 * 86400000).toISOString();
  db2.query("UPDATE settings SET data = ? WHERE id = 1").run(JSON.stringify(s2));
  db2.close();
  startServer();
  await waitHealth();
  const admin3 = await loginAs("admin", "AgentPass456!");
  const downgraded = dataOf(await action("autoAssign",
    { sessionToken: admin3, conversationId: noGroupConv }));
  check("降档后存量指定组不拦派单", Boolean(downgraded.assigned),
    JSON.stringify(downgraded).slice(0, 200));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.9.7 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
