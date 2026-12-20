// v4.0.3 回归：未送达消息访客不可见、不算已回复。
// 改前实测（v4.0.2 本地服务）：客服消息 simulateFailure=blocked
// 标未送达后，访客 getConversation 照样读到正文+失败原因/分类/
// 处理建议、conversation.lastMessage 露正文，访客引用它快照原文
// 带出、翻译不拒绝；listConversations 待回复被清、关联工单
// slaFirstResponseAt 被标记。现访客模式不下发未送达（全量/增量/
// 预览/计数），未送达不能引用/翻译，待回复与工单 SLA 首响应
// 只认已送达，重发成功后访客增量可见并补记 SLA；客服侧原样
// 可见可重发。
// 运行前先 bun run build。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.0.3", JSON.parse(read("package.json")).version === "4.0.3");
check("update-core CURRENT_VERSION 4.0.3",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.0.3"'));
const site = read("website/index.html");
check("官网 v4.0.3 与 v4.0<em>.3</em> 且无旧版",
  site.includes("v4.0.3") && site.includes("v4.0<em>.3</em>") && !site.includes("v4.0.2"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.0.3",
  readme.includes("当前版本：**v4.0.3**") && readme.includes("## v4.0.3 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.0.3",
  actions.indexOf('version: "4.0.3"') > 0
  && actions.indexOf('version: "4.0.3"') < actions.indexOf('version: "4.0.2"'));
check("AGENTS.md v4.0.3 口径行",
  read("AGENTS.md").includes("（v4.0.3）：未送达不算已回复唯一口径"));
check("访客模式排除未送达接线",
  actions.includes('ne(schema.messages.deliveryStatus, "failed")')
  && actions.includes("也不下发未送达消息正文与失败原因（v4.0.3"));
check("引用/翻译未送达守卫接线",
  actions.includes("引用的消息未送达，不能引用")
  && actions.includes("未送达消息不可翻译（v4.0.3）"));
check("待回复只认已送达接线",
  (actions.match(/delivery_status <> 'failed'/g) ?? []).length >= 5);
check("SLA 未送达不记/重发补记接线",
  actions.includes("if (!failureReason) await markLinkedTicketsFirstResponse(ctx, conv.id)")
  && actions.includes("if (!failureReason) await markLinkedTicketsFirstResponse(ctx, msg.conversationId)"));
const app = read("client/src/App.tsx");
check("前端未送达块仅客服视角、未送达无引用入口",
  app.includes('m.deliveryStatus === "failed" && perspective !== "visitor"')
  && app.includes('onQuote && m.deliveryStatus !== "failed"'));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言 ----
const work = mkdtempSync(join(tmpdir(), "juzhong-v403-"));
const dataDir = join(work, "data");
const port = 40360 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
    INITIAL_ADMIN_PASSWORD: "TestPass123!", RATE_LIMIT_AUTH_PER_MIN: "1000" },
  stdio: ["ignore", "pipe", "pipe"] });
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => (typeof r.body.error === "string" ? r.body.error : r.body.error?.message) ?? "";
const dbExec = (sql, ...params) => {
  const db = new Database(join(dataDir, "juzhong.db"));
  const out = db.query(sql).all(...params);
  db.close();
  return out;
};
const SECRET = "内部未送达正文403秘密";
try {
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.0.3", health?.version === "4.0.3", JSON.stringify(health));
  const login = dataOf(await action("login", { account: "admin", password: "TestPass123!" }));
  await action("changeAccountPassword", { sessionToken: login.sessionToken,
    currentPassword: "TestPass123!", newPassword: "AdminPass456!",
    confirmPassword: "AdminPass456!" });
  const S = { sessionToken: login.sessionToken };
  const vs = dataOf(await action("visitorStart", { visitorName: "未送达访客403" }));
  check("访客建会话", Boolean(vs.id && vs.visitorToken), JSON.stringify(vs).slice(0, 200));
  await action("visitorSend", { conversationId: vs.id, visitorToken: vs.visitorToken,
    body: "请帮我查一下订单403到哪了" });
  /* 客服先接入、访客再发一句：此时最后一封可见消息是访客，
     待回复为真，后面未送达回复不应把它清掉。 */
  await action("agentSend", { ...S, conversationId: vs.id, body: "您好403我来帮您查" });
  await action("visitorSend", { conversationId: vs.id, visitorToken: vs.visitorToken,
    body: "订单号是403XYZ麻烦了" });
  const ticket = dataOf(await action("saveTicket", { ...S,
    title: "未送达SLA工单403", description: "关联会话", conversationId: vs.id }));
  check("关联工单已建", Boolean(ticket.id), JSON.stringify(ticket));
  const visBefore = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken }));
  const cursor0 = visBefore.sync?.lastMessageId ?? 0;
  check("访客游标已建立", cursor0 > 0, JSON.stringify(visBefore.sync));

  /* 1 客服发未送达消息 */
  const send = dataOf(await action("agentSend", { ...S, conversationId: vs.id,
    body: SECRET, simulateFailure: "blocked" }));
  check("客服发送如实未送达", send.delivered === false && Boolean(send.failureReason),
    JSON.stringify(send));
  const agentConv = dataOf(await action("getConversation", { ...S, id: vs.id }));
  const failedMsg = (agentConv.messages ?? []).find((m) => m.body === SECRET);
  check("客服侧仍可见未送达正文与失败分类（原路径）",
    failedMsg?.deliveryStatus === "failed"
    && failedMsg?.failureCategory === "blocked_content"
    && Boolean(failedMsg?.failureReason), JSON.stringify(failedMsg));

  /* 2 访客全量/增量/预览/计数都不见未送达 */
  const visConv = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken }));
  check("访客全量不见未送达正文与失败原因（改前全可见）",
    !JSON.stringify(visConv).includes(SECRET)
    && !JSON.stringify(visConv).includes("内容被拦截")
    && !(visConv.messages ?? []).some((m) => m.id === failedMsg.id),
    JSON.stringify(visConv.messages).slice(0, 400));
  check("访客会话预览不露未送达正文",
    visConv.conversation?.lastMessage !== SECRET,
    visConv.conversation?.lastMessage);
  check("访客消息计数不含未送达",
    visConv.sync?.messagesTotal === (agentConv.sync?.messagesTotal ?? 0) - 1,
    JSON.stringify([visConv.sync, agentConv.sync]));
  check("访客游标推进到真实最大 id（含未送达）",
    (visConv.sync?.lastMessageId ?? 0) >= failedMsg.id,
    JSON.stringify(visConv.sync));
  const visIncr = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken, sinceMessageId: cursor0 }));
  check("访客增量不见未送达且游标推进",
    !JSON.stringify(visIncr).includes(SECRET)
    && (visIncr.sync?.lastMessageId ?? 0) >= failedMsg.id,
    JSON.stringify(visIncr).slice(0, 300));

  /* 3 待回复不清、工单 SLA 首响应不记 */
  const awaiting = dataOf(await action("listConversations", { ...S, awaitingOnly: true }));
  check("未送达不清待回复（改前 awaitingOnly 为空）",
    (awaiting.conversations ?? []).some((c) => c.id === vs.id),
    JSON.stringify((awaiting.conversations ?? []).map((c) => c.id)));
  const list = dataOf(await action("listConversations", { ...S }));
  check("列表行 awaitingReply 仍为真",
    (list.conversations ?? []).find((c) => c.id === vs.id)?.awaitingReply === true);
  const ticketOf = async () => (dataOf(await action("listTickets",
    { ...S, search: "未送达SLA工单403" })).items ?? [])[0];
  check("未送达不记工单 SLA 首次响应（改前已标记）",
    (await ticketOf())?.slaFirstResponseAt == null,
    JSON.stringify(await ticketOf()).slice(0, 300));

  /* 4 未送达不能引用/翻译（访客与客服同口径） */
  const vQuote = await action("visitorSend", { conversationId: vs.id,
    visitorToken: vs.visitorToken, body: "引用未送达403",
    quotedMessageId: failedMsg.id });
  check("访客引用未送达被拒绝（改前快照原文带出）",
    vQuote.status !== 200 && errOf(vQuote).includes("未送达"),
    JSON.stringify(vQuote.body).slice(0, 300));
  const aQuote = await action("agentSend", { ...S, conversationId: vs.id,
    body: "客服引用未送达403", quotedMessageId: failedMsg.id });
  check("客服引用未送达同样被拒绝",
    aQuote.status !== 200 && errOf(aQuote).includes("未送达"),
    JSON.stringify(aQuote.body).slice(0, 300));
  const vTrans = await action("translateMessage", { conversationId: vs.id,
    messageId: failedMsg.id, visitorToken: vs.visitorToken, targetLocale: "en" });
  check("访客翻译未送达被拒绝", vTrans.status !== 200,
    JSON.stringify(vTrans.body).slice(0, 300));
  const aTrans = await action("translateMessage", { ...S, conversationId: vs.id,
    messageId: failedMsg.id, targetLocale: "en" });
  check("客服翻译未送达被拒绝", aTrans.status !== 200,
    JSON.stringify(aTrans.body).slice(0, 300));

  /* 5 存量引用快照指向未送达：访客侧清空、客服侧保留 */
  const visMsg = (visConv.messages ?? []).find((m) => m.sender === "visitor");
  dbExec("UPDATE messages SET quoted_message_id=?, quoted_body=?, quoted_sender='agent' WHERE id=?",
    failedMsg.id, SECRET, visMsg.id);
  const visStock = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken }));
  check("存量引用快照访客侧清空不漏正文",
    !JSON.stringify(visStock).includes(SECRET),
    JSON.stringify((visStock.messages ?? []).find((m) => m.id === visMsg.id)));
  dbExec("UPDATE messages SET quoted_message_id=NULL, quoted_body='' WHERE id=?", visMsg.id);

  /* 6 重发仍失败：访客仍不见、SLA 仍不记、待回复仍在 */
  const retryFail = dataOf(await action("retryMessage", { ...S,
    messageId: failedMsg.id, simulateFailure: "platform" }));
  check("重发仍未送达如实回报", retryFail.delivered === false, JSON.stringify(retryFail));
  const visRetryFail = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken }));
  check("重发仍失败访客仍不见正文",
    !JSON.stringify(visRetryFail).includes(SECRET));
  check("重发仍失败 SLA 仍不记",
    (await ticketOf())?.slaFirstResponseAt == null);

  /* 7 重发成功：访客增量可见、SLA 补记、待回复清除 */
  const retryOk = dataOf(await action("retryMessage", { ...S,
    messageId: failedMsg.id, simulateFailure: "none" }));
  check("重发成功已送达", retryOk.delivered === true, JSON.stringify(retryOk));
  const visAfter = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken, sinceMessageId: failedMsg.id }));
  check("重发成功访客增量可见该消息",
    (visAfter.messages ?? []).some((m) => m.id === failedMsg.id
      && m.body === SECRET && m.deliveryStatus === "sent"),
    JSON.stringify(visAfter.messages).slice(0, 400));
  check("重发成功补记工单 SLA 首次响应",
    (await ticketOf())?.slaFirstResponseAt != null,
    JSON.stringify(await ticketOf()).slice(0, 300));
  const awaitingAfter = dataOf(await action("listConversations",
    { ...S, awaitingOnly: true }));
  check("已送达后待回复清除",
    !(awaitingAfter.conversations ?? []).some((c) => c.id === vs.id));

  /* 8 原路径：正常已送达消息访客可见、可引用 */
  await action("agentSend", { ...S, conversationId: vs.id, body: "正常回复403已送达" });
  const visNormal = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken }));
  const normalMsg = (visNormal.messages ?? []).find((m) => m.body === "正常回复403已送达");
  check("正常已送达消息访客可见", Boolean(normalMsg), JSON.stringify(visNormal.messages).slice(0, 300));
  const quoteOk = await action("visitorSend", { conversationId: vs.id,
    visitorToken: vs.visitorToken, body: "引用正常消息403",
    quotedMessageId: normalMsg.id });
  check("引用已送达消息照常成功", quoteOk.status === 200,
    JSON.stringify(quoteOk.body).slice(0, 300));
} finally {
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  rmSync(work, { recursive: true, force: true });
}
console.log(`test-v403: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
