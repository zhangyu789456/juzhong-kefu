/* v2.9.6 审计/UI/售卖回归：降档执行补齐（通话接听/信令、转账领取、
   转组接手、接受邀请）、待处理优先窗口、质检敏感全量、剩余截断明示。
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
const actionsSrc = read("server/src/actions.ts");
const appSrc = read("client/src/App.tsx");
const site = read("website/index.html");
check("版本多处一致（当前版）", CUR >= "2.9.6"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && site.includes(`v${CUR}`) && site.includes(`v${CUR.split(".").slice(0,2).join(".")}<em>.${CUR.split(".")[2]}</em>`)
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actionsSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("截断界面明示（通话/转账/时间线/画像）",
  appSrc.includes("响铃/通话中优先回")
  && appSrc.includes("此处优先显示未完结的")
  && appSrc.includes("更早事件在此不可见")
  && appSrc.includes("等待/接待中优先显示 50 次")
  && appSrc.includes("未关闭优先显示 50 个"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v296-"));
const port = 29600 + Math.floor(Math.random() * 400);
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
const errOf = (res) => String(res.body.error ?? res.body.message ?? "");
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

let convA = 0, convB = 0, ringingId = 0, pendingTransferId = 0,
  pendingChatId = 0, inviteId = 0;
try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR, JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  await action("saveSensitiveWord",
    { sessionToken: admin, word: "私下转账", category: "违规" });

  await stopServer();
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const agentName = db.query(
    "SELECT agent_name AS n FROM accounts WHERE username='admin'").get()?.n ?? "";
  db.transaction(() => {
    const insConv = db.query(`INSERT INTO conversations
      (visitor_name, contact, status, assignee, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?) RETURNING id`);
    convA = insConv.get("访客甲", "13900000001", "active", agentName, now, now).id;
    convB = insConv.get("访客乙", "13900000002", "active", agentName, now, now).id;
    /* 待处理优先：每类 1 条更早待处理 + 超窗口历史记录 */
    pendingTransferId = db.query(`INSERT INTO transfer_records
      (conversation_id, from_agent, to_group, reason, status, created_at)
      VALUES (?, ?, '售后组', '转组处理', 'pending', ?) RETURNING id`)
      .get(convA, agentName, now - 100000).id;
    const insTr = db.query(`INSERT INTO transfer_records
      (conversation_id, from_agent, reason, status, created_at)
      VALUES (?, ?, '历史', 'accepted', ?)`);
    for (let i = 0; i < 205; i++) insTr.run(convA, agentName, now + i);
    ringingId = db.query(`INSERT INTO call_sessions
      (conversation_id, type, caller_role, caller_name, callee_name, status, created_at)
      VALUES (?, 'voice', 'visitor', '访客甲', '客服', 'ringing', ?) RETURNING id`)
      .get(convA, now - 100000).id;
    const insCall = db.query(`INSERT INTO call_sessions
      (conversation_id, type, caller_role, caller_name, callee_name, status, created_at)
      VALUES (?, 'voice', 'visitor', '访客甲', '客服', 'ended', ?)`);
    for (let i = 0; i < 105; i++) insCall.run(convA, now + i);
    pendingChatId = db.query(`INSERT INTO chat_transfers
      (conversation_id, sender_role, sender_name, receiver_name, kind,
       amount_cents, status, created_at)
      VALUES (?, 'agent', ?, '访客甲', 'transfer', 1000, 'pending', ?)
      RETURNING id`).get(convA, agentName, now - 100000).id;
    const insChat = db.query(`INSERT INTO chat_transfers
      (conversation_id, sender_role, sender_name, receiver_name, kind,
       amount_cents, status, created_at)
      VALUES (?, 'visitor', '访客甲', '客服', 'transfer', 100, 'paid', ?)`);
    for (let i = 0; i < 105; i++) insChat.run(convA, now + i);
    /* 话术：目标话术最早 + 305 条填充（旧降级建议只看最新 300） */
    db.query(`INSERT INTO phrases (title, body, category, scope, owner, created_at)
      VALUES ('退款到账时间', '退款一般三到五个工作日到账，请耐心等待。', '售后', 'team', '', ?)`)
      .run(now - 100000);
    const insPhrase = db.query(`INSERT INTO phrases
      (title, body, category, scope, owner, created_at)
      VALUES (?, ?, '通用', 'team', '', ?)`);
    for (let i = 0; i < 305; i++) insPhrase.run(`填充话术${i}`, `填充内容${i}`, now + i);
    const insMsg = db.query(`INSERT INTO messages
      (conversation_id, sender, body, created_at) VALUES (?, ?, ?, ?)`);
    insMsg.run(convA, "visitor", "退款到账时间要多久", now);
    /* 质检：505 条填充后敏感词在最后（旧抽检无序取 500 漏报） */
    for (let i = 0; i < 505; i++) insMsg.run(convB, "visitor", `普通消息${i}`, now + i);
    insMsg.run(convB, "agent", "您可以私下转账给我", now + 1000);
    /* 客户画像/时间线：55 会话 + 55 工单 + 55 工单事件 */
    const insCustConv = db.query(`INSERT INTO conversations
      (visitor_name, contact, status, created_at, updated_at)
      VALUES ('老客户', '13800000000', 'closed', ?, ?) RETURNING id`);
    const insTicket = db.query(`INSERT INTO tickets
      (title, contact, status, conversation_id, created_at, updated_at)
      VALUES (?, '13800000000', '已关闭', ?, ?, ?) RETURNING id`);
    const insTicketEv = db.query(`INSERT INTO ticket_events
      (ticket_id, type, operator, detail, created_at) VALUES (?, 'note', '客服', '跟进备注', ?)`);
    for (let i = 0; i < 55; i++) {
      const cid = insCustConv.get(now - 86400000 + i * 1000, now - 86400000 + i * 1000).id;
      const tid = insTicket.get(`工单${i}`, cid, now - 86400000 + i * 1000, now - 86400000 + i * 1000).id;
      insTicketEv.run(tid, now - 86400000 + i * 1000);
    }
    /* FAQ 提炼截断：再加 160 个近 30 天会话，总数超 200 */
    const insFiller = db.query(`INSERT INTO conversations
      (visitor_name, status, created_at, updated_at) VALUES (?, 'closed', ?, ?)`);
    for (let i = 0; i < 160; i++) insFiller.run(`填充访客${i}`, now - 3600000, now - 3600000 + i);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const transfers = dataOf(await action("listTransfers",
    { sessionToken: admin2, conversationId: convA }));
  check("转接待接手优先+截断明示", transfers.items?.[0]?.id === pendingTransferId
    && transfers.total === 206 && transfers.truncated === true && transfers.limit === 200,
    JSON.stringify({ first: transfers.items?.[0]?.id, t: transfers.total }));
  const calls = dataOf(await action("listCallHistory",
    { sessionToken: admin2, conversationId: convA }));
  check("通话响铃优先+截断明示", calls.items?.[0]?.id === ringingId
    && calls.total === 106 && calls.truncated === true && calls.limit === 100,
    JSON.stringify({ first: calls.items?.[0]?.id, t: calls.total }));
  const chats = dataOf(await action("listChatTransfers",
    { sessionToken: admin2, conversationId: convA }));
  check("转账待领取优先+截断明示", chats.items?.[0]?.id === pendingChatId
    && chats.total === 106 && chats.truncated === true && chats.limit === 100,
    JSON.stringify({ first: chats.items?.[0]?.id, t: chats.total }));

  const suggest = dataOf(await action("suggestReply",
    { sessionToken: admin2, conversationId: convA, draft: "" }));
  check("回复建议降级命中 300 条外话术",
    (suggest.suggestions ?? []).some((x) => x.text.includes("三到五个工作日")),
    JSON.stringify(suggest).slice(0, 200));

  await action("sampleConversation", { sessionToken: admin2, conversationId: convB });
  const quality = dataOf(await action("getAiQuality",
    { sessionToken: admin2, conversationId: convB }));
  check("抽检敏感词扫全会话（500 条后命中）",
    String(quality.quality?.sensitiveHits ?? "").includes("私下转账"),
    JSON.stringify(quality).slice(0, 200));

  const profile = dataOf(await action("getCustomerProfile",
    { sessionToken: admin2, customerKey: "contact:13800000000" }));
  check("客户画像截断明示", profile.conversationsTruncated === true
    && profile.ticketsTruncated === true
    && profile.conversations?.length === 50 && profile.tickets?.length === 50
    && profile.ticketCount === 55,
    JSON.stringify({ c: profile.conversationsTruncated, t: profile.ticketsTruncated }));
  const timeline = dataOf(await action("getCustomerTimeline",
    { sessionToken: admin2, customerKey: "13800000000" }));
  check("客户时间线精确 total+截断明示", timeline.total === 220
    && timeline.truncated === true && timeline.limit === 200
    && timeline.events?.length === 200,
    JSON.stringify({ t: timeline.total, n: timeline.events?.length }));

  const extract = dataOf(await action("extractFaqCandidates",
    { sessionToken: admin2, days: 30 }));
  check("FAQ 提炼扫描截断明示", extract.truncated === true
    && String(extract.notice ?? "").includes("只扫描最近"),
    JSON.stringify({ tr: extract.truncated, n: extract.notice }).slice(0, 200));

  /* 降档：试用到期后存量专业版执行入口拦截、清理路径放行 */
  await stopServer();
  const db2 = new Database(join(dataDir, "juzhong.db"));
  const row = db2.query("SELECT data FROM settings WHERE id = 1").get();
  const settings = JSON.parse(row.data);
  settings.trialStartedAt = new Date(Date.now() - 30 * 86400000).toISOString();
  db2.query("UPDATE settings SET data = ? WHERE id = 1").run(JSON.stringify(settings));
  const now2 = Date.now();
  db2.query(`INSERT INTO visitor_sessions
    (visitor_id, visitor_name, first_seen_at, last_seen_at, page_entered_at, created_at)
    VALUES ('invite-visitor', '被邀访客', ?, ?, ?, ?)`)
    .run(now2, now2, now2, now2);
  inviteId = db2.query(`INSERT INTO visitor_invites
    (visitor_id, agent_name, status, created_at) VALUES ('invite-visitor', '客服', 'pending', ?)
    RETURNING id`).get(now2).id;
  db2.close();

  startServer();
  await waitHealth();
  const admin3 = await loginAs("admin", "AgentPass456!");
  check("降档后管理员仍可登录", Boolean(admin3));

  const acceptCall = await action("acceptCall",
    { sessionToken: admin3, sessionId: ringingId });
  check("降档后存量响铃不可接听", errOf(acceptCall).includes("专业版"),
    errOf(acceptCall));
  const signal = await action("sendCallSignal", {
    sessionToken: admin3, sessionId: ringingId, sender: "agent",
    kind: "offer", payload: "{}",
  });
  check("降档后协商信令拦截", errOf(signal).includes("专业版"), errOf(signal));
  const bye = await action("sendCallSignal", {
    sessionToken: admin3, sessionId: ringingId, sender: "agent",
    kind: "bye", payload: "",
  });
  check("降档后 bye 清理信令放行", bye.status < 400, errOf(bye));
  const rejectCall = await action("rejectCall",
    { sessionToken: admin3, sessionId: ringingId });
  check("降档后拒绝通话清理放行", rejectCall.status < 400, errOf(rejectCall));

  const claim = await action("claimChatTransfer",
    { sessionToken: admin3, transferId: pendingChatId, claimerRole: "agent" });
  check("降档后存量待领取不可领取", errOf(claim).includes("专业版"), errOf(claim));
  const ret = await action("returnChatTransfer",
    { sessionToken: admin3, transferId: pendingChatId, role: "agent" });
  check("降档后发起人退回清理放行", ret.status < 400, errOf(ret));

  const acceptTr = await action("acceptTransfer",
    { sessionToken: admin3, recordId: pendingTransferId });
  check("降档后转技能组待接手不可接手", errOf(acceptTr).includes("专业版"),
    errOf(acceptTr));
  const rejectTr = await action("rejectTransfer",
    { sessionToken: admin3, recordId: pendingTransferId, reason: "档位已降" });
  check("降档后拒绝转接清理放行", rejectTr.status < 400, errOf(rejectTr));

  const respond = await action("respondInvite", {
    inviteId, visitorId: "invite-visitor", response: "accepted",
  });
  check("降档后待回应邀请不可接受", errOf(respond).includes("专业版"),
    errOf(respond));
  const decline = await action("respondInvite", {
    inviteId, visitorId: "invite-visitor", response: "declined",
  });
  check("降档后拒绝邀请清理放行", decline.status < 400, errOf(decline));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.9.6 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
