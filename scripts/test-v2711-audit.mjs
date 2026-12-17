/* v2.7.11 审计修复回归：
   已关闭会话客服回复/发图/自动分配/宏/接入不静默复活（访客重开不变、
   显式改状态重开留系统消息）、访客工单自设状态/优先级被服务端固定、
   SSE 长期令牌不进 URL（请求头换一次性票、旧 query 令牌拒绝、票重放
   拒绝）、会话列表搜索文本按会话公平取数不被单会话 1000 条占满、
   官网/README/package 版本同步。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败

const root = new URL("..", import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, extra); }
};

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v2711-"));
const port = 22000 + Math.floor(Math.random() * 2000);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: {
      ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!", SSE_ENABLED: "true",
    },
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
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) return await r.json();
    } catch { /* 未就绪 */ }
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
const errOf = (res) => String(res.body?.error?.message ?? res.body?.error ?? "");

try {
  startServer();
  const health = await waitHealth();
  check("health version（当前版本）", health?.version === CUR, JSON.stringify(health));

  const login = await action("login", { account: "admin", password: "TestPass123!" });
  const t0 = login.body.data?.sessionToken;
  await action("changeAccountPassword", {
    sessionToken: t0, currentPassword: "TestPass123!", newPassword: "TestPass456!",
    confirmPassword: "TestPass456!",
  });
  const login2 = await action("login", { account: "admin", password: "TestPass456!" });
  const admin = login2.body.data?.sessionToken;
  check("管理员登录", Boolean(admin));

  const ver = await action("getVersionInfo", { sessionToken: admin });
  check("版本历史首条（当前版本）",
    ver.body.data?.currentVersion === CUR
    && ver.body.data?.history?.[0]?.version === CUR,
    JSON.stringify(ver.body).slice(0, 200));
  const site = readFileSync(join(root, "website/index.html"), "utf8");
  check("官网版本（当前版本） 且无 v2.7.11 残留",
    site.includes(`v${CUR}`) && !site.includes("v2.7.11"));
  const readme = readFileSync(join(root, "README.md"), "utf8");
  check("README 当前版本（当前版本） 且含发布说明",
    readme.includes(`当前版本：**v${CUR}**`) && readme.includes(`## v${CUR} 发布说明`));
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  check("package.json 版本（当前版本）", pkg.version === CUR);
  const apiTs = readFileSync(join(root, "client/src/api.ts"), "utf8");
  check("前端 SSE 不再把长期令牌拼进 URL",
    apiTs.includes("./events/ticket") && !apiTs.includes("events?token="));

  /* ---- 已关闭会话：客服侧不静默复活 ---- */
  const vs = await action("visitorStart", { visitorName: "关闭访客" });
  const convId = vs.body.data?.id;
  const visitorToken = vs.body.data?.visitorToken;
  await action("visitorSend", { conversationId: convId, visitorToken, body: "你好，需要帮助" });
  const sent = await action("agentSend", {
    sessionToken: admin, conversationId: convId, body: "您好，我来处理",
    clientMessageId: "v2711-msg-1",
  });
  check("关闭前客服回复成功", sent.body.data?.ok === true, JSON.stringify(sent.body).slice(0, 200));
  await action("updateConversation", { sessionToken: admin, id: convId, status: "closed" });
  // 重复关闭不重复刷系统消息
  await action("updateConversation", { sessionToken: admin, id: convId, status: "closed" });
  let detail = await action("getConversation", { sessionToken: admin, id: convId });
  const endMsgs = (detail.body.data?.messages ?? [])
    .filter((m) => m.body === "对话已结束，感谢您的咨询");
  check("重复关闭只留一条结束系统消息", endMsgs.length === 1, `count=${endMsgs.length}`);

  const replyClosed = await action("agentSend", {
    sessionToken: admin, conversationId: convId, body: "关闭后误发",
  });
  check("已关闭会话客服回复被拒", errOf(replyClosed).includes("已结束"),
    JSON.stringify(replyClosed.body).slice(0, 200));
  const retryDup = await action("agentSend", {
    sessionToken: admin, conversationId: convId, body: "您好，我来处理",
    clientMessageId: "v2711-msg-1",
  });
  check("已关闭后幂等重试仍返回原送达结果",
    retryDup.body.data?.ok === true && retryDup.body.data?.delivered === true,
    JSON.stringify(retryDup.body).slice(0, 200));
  const imgClosed = await action("sendImageMessage", {
    sessionToken: admin, conversationId: convId, senderRole: "agent", sticker: "hello",
  });
  check("已关闭会话客服发表情被拒", errOf(imgClosed).includes("已结束"),
    JSON.stringify(imgClosed.body).slice(0, 200));
  const autoClosed = await action("autoAssign", { sessionToken: admin, conversationId: convId });
  check("已关闭会话自动分配被拒", errOf(autoClosed).includes("已结束"),
    JSON.stringify(autoClosed.body).slice(0, 200));
  const macro = await action("createMacro", {
    sessionToken: admin, name: "v2711宏", replyBody: "宏回复",
  });
  const macroClosed = await action("executeMacro", {
    sessionToken: admin, macroId: macro.body.data?.id, conversationId: convId,
  });
  check("已关闭会话执行宏被拒", errOf(macroClosed).includes("已结束"),
    JSON.stringify(macroClosed.body).slice(0, 200));
  const acceptClosed = await action("updateConversation", {
    sessionToken: admin, id: convId, status: "active", intent: "accept",
  });
  check("已关闭会话直接接入被拒", errOf(acceptClosed).includes("已结束"),
    JSON.stringify(acceptClosed.body).slice(0, 200));
  detail = await action("getConversation", { sessionToken: admin, id: convId });
  check("上述拒绝后会话仍为已关闭且无误发消息落库",
    detail.body.data?.conversation?.status === "closed"
    && !(detail.body.data?.messages ?? []).some((m) => m.body === "关闭后误发" || m.body === "宏回复"),
    JSON.stringify(detail.body.data?.conversation?.status));

  /* 访客再发消息重新开启（D8 口径不变），之后客服可回复 */
  const reopen = await action("visitorSend", {
    conversationId: convId, visitorToken, body: "我还有个问题",
  });
  detail = await action("getConversation", { sessionToken: admin, id: convId });
  check("访客再发消息重新开启转等待中",
    reopen.body.data?.status === "waiting"
    && detail.body.data?.conversation?.status === "waiting",
    JSON.stringify([reopen.body, detail.body.data?.conversation?.status]).slice(0, 200));
  const replyAfter = await action("agentSend", {
    sessionToken: admin, conversationId: convId, body: "好的，请讲",
  });
  check("重开后客服回复成功", replyAfter.body.data?.ok === true,
    JSON.stringify(replyAfter.body).slice(0, 200));

  /* 客服显式改状态重开留系统消息 */
  await action("updateConversation", { sessionToken: admin, id: convId, status: "closed" });
  await action("updateConversation", { sessionToken: admin, id: convId, status: "waiting" });
  detail = await action("getConversation", { sessionToken: admin, id: convId });
  check("显式改状态重开留系统消息",
    detail.body.data?.conversation?.status === "waiting"
    && (detail.body.data?.messages ?? []).some((m) => m.body === "对话已重新开启"),
    JSON.stringify(detail.body.data?.conversation?.status));

  /* ---- 访客工单自设状态/优先级 ---- */
  const vTicket = await action("saveTicket", {
    visitorToken, conversationId: convId, title: "访客留言工单",
    description: "请回电", contact: "13800000000",
    status: "已关闭", priority: "紧急",
  });
  check("访客新建工单成功", Boolean(vTicket.body.data?.id),
    JSON.stringify(vTicket.body).slice(0, 200));
  const aTicket = await action("saveTicket", {
    sessionToken: admin, title: "客服工单", status: "处理中", priority: "高",
  });
  const tickets = await action("listTickets", { sessionToken: admin });
  const mineV = (tickets.body.data?.items ?? []).find((t) => t.id === vTicket.body.data?.id);
  const mineA = (tickets.body.data?.items ?? []).find((t) => t.id === aTicket.body.data?.id);
  check("访客工单状态/优先级被固定为待处理/普通",
    mineV?.status === "待处理" && mineV?.priority === "普通",
    JSON.stringify(mineV).slice(0, 300));
  check("客服工单状态/优先级口径不变",
    mineA?.status === "处理中" && mineA?.priority === "高",
    JSON.stringify(mineA).slice(0, 300));

  /* ---- SSE 一次性票 ---- */
  const oldQuery = await fetch(`${base}/events?token=${encodeURIComponent(admin)}`);
  check("旧版长期令牌走 query 订阅被拒 401", oldQuery.status === 401,
    `status=${oldQuery.status}`);
  await oldQuery.text().catch(() => "");
  const noAuthTicket = await fetch(`${base}/events/ticket`, { method: "POST" });
  check("无令牌换票被拒 401", noAuthTicket.status === 401, `status=${noAuthTicket.status}`);
  const crossTicket = await fetch(`${base}/events/ticket`, {
    method: "POST",
    headers: { "x-session-token": admin, origin: "http://evil.example.com" },
  });
  check("跨站换票被拒 403", crossTicket.status === 403, `status=${crossTicket.status}`);
  const ticketRes = await fetch(`${base}/events/ticket`, {
    method: "POST", headers: { "x-session-token": admin },
  });
  const ticketBody = await ticketRes.json().catch(() => ({}));
  check("请求头换票成功且 60 秒有效",
    ticketRes.status === 200 && Boolean(ticketBody.ticket) && ticketBody.expiresInSec === 60,
    JSON.stringify(ticketBody).slice(0, 200));
  const sseRes = await fetch(`${base}/events?ticket=${encodeURIComponent(ticketBody.ticket)}`);
  const reader = sseRes.body?.getReader();
  const first = reader
    ? await Promise.race([
      reader.read(),
      new Promise((r) => setTimeout(() => r(null), 3000)),
    ]) : null;
  const firstText = first?.value ? new TextDecoder().decode(first.value) : "";
  check("带票订阅成功并收到 ready",
    sseRes.status === 200 && firstText.includes("event: ready")
    && firstText.includes(`"version":"${CUR}"`),
    `status=${sseRes.status} first=${firstText.slice(0, 120)}`);
  await reader?.cancel().catch(() => {});
  const replay = await fetch(`${base}/events?ticket=${encodeURIComponent(ticketBody.ticket)}`);
  check("同一票重放被拒 401", replay.status === 401, `status=${replay.status}`);
  await replay.text().catch(() => "");
  const visitorTicketRes = await fetch(`${base}/events/ticket`, {
    method: "POST", headers: { "x-visitor-token": visitorToken },
  });
  check("访客令牌请求头换票成功", visitorTicketRes.status === 200,
    `status=${visitorTicketRes.status}`);

  /* ---- 会话列表搜索公平取数 ---- */
  const vsQuiet = await action("visitorStart", { visitorName: "安静访客" });
  const quietId = vsQuiet.body.data?.id;
  await action("visitorSend", {
    conversationId: quietId, visitorToken: vsQuiet.body.data?.visitorToken,
    body: "我的订单号是 QUIETKEYWORD123 请帮忙查",
  });
  const db = new Database(join(dataDir, "juzhong.db"));
  const insertMsg = db.prepare(
    "INSERT INTO messages (conversation_id, sender, body, created_at) VALUES (?, 'visitor', ?, ?)");
  db.transaction(() => {
    for (let i = 0; i < 1100; i++) insertMsg.run(convId, `刷屏消息第${i}条`, Date.now());
  })();
  db.close();
  const list = await action("listConversations", { sessionToken: admin, bucket: "all" });
  const quiet = (list.body.data?.conversations ?? []).find((c) => c.id === quietId);
  const noisy = (list.body.data?.conversations ?? []).find((c) => c.id === convId);
  check("话痨会话刷满 1100 条后安静会话仍可被列表搜索命中",
    Boolean(quiet) && quiet.searchText.includes("QUIETKEYWORD123")
    && quiet.lastMessage.length > 0,
    JSON.stringify({lastMessage:quiet?.lastMessage,searchText:quiet?.searchText}).slice(0, 500));
  check("话痨会话预览为其最后一条消息",
    Boolean(noisy) && noisy.lastMessage === "刷屏消息第1099条",
    JSON.stringify(noisy?.lastMessage));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.7.11 审计回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
