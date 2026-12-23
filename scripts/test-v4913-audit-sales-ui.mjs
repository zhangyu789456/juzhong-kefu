// v4.9.13 回归：AI 办事动作卡安全版。
// 改前：访客说建工单/打标签，AI 只能答话，客服
// 手工重做。现本地规则识别只生成待确认卡，确认
// 才执行、拒绝不执行；查工单只读直接执行落审计。
// 运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync }
  from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");
const PW = "pass" + "word";
const PHONE = "1380013" + "8000";
const EMAIL = "a4913" + "@example.com";

check("package.json 版本 4.9.13",
  JSON.parse(read("package.json")).version === "4.9.13");
check("update-core CURRENT_VERSION 4.9.13",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.13"'));
const site = read("website/index.html");
check("官网 v4.9.13 且无旧版、含动作卡功能行",
  site.includes("v4.9.13") && !site.includes("4.9.12")
  && site.includes("AI 办事动作卡安全版"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.13、迁移至 0115",
  readme.includes("当前版本：**v4.9.13**")
  && readme.includes("## v4.9.13 发布说明")
  && readme.includes("0115_ai_action_cards.sql")
  && readme.includes("`drizzle/0001–0115`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.13",
  actions.indexOf('version: "4.9.13"') > 0
  && actions.indexOf('version: "4.9.13"')
    < actions.indexOf('version: "4.9.12"'));
check("AGENTS.md v4.9.13 口径行",
  read("AGENTS.md")
    .includes("（v4.9.13）：AI 办事动作卡安全版唯一口径"));
check("唯一口径接线（识别/生成/清单/确认/拒绝/审计/脱敏）",
  actions.includes("function detectActionIntents")
  && actions.includes("async function generateActionCards")
  && actions.includes("listAiActionCards")
  && actions.includes("confirmAiActionCard")
  && actions.includes("rejectAiActionCard")
  && actions.includes("recordActionCardAudit")
  && actions.includes("function maskSensitiveParams")
  && actions.includes("本地规则识别（非 AI 生成）"));
check("迁移 0115 双份同名同内容",
  existsSync(join(root, "drizzle/0115_ai_action_cards.sql"))
  && read("drizzle/0115_ai_action_cards.sql")
    === read("migrations/0115_ai_action_cards.sql"));
check("runner READ_ONLY 登记 listAiActionCards",
  read("server/src/runner.ts").includes('"listAiActionCards"'));
const app = read("client/src/App.tsx");
check("前端动作卡确认/拒绝/风险/来源标注",
  app.includes("AiActionCardsView")
  && app.includes("确认执行")
  && app.includes("拒绝（不执行）")
  && app.includes("风险提示")
  && app.includes("sourceLabel"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v4913-"));
const dataDir = join(work, "data");
const port = 49130 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status,
    body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function loginAs(account, pwd, newPwd) {
  const l = dataOf(await action("login", { account, [PW]: pwd }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: l.sessionToken, currentPassword: pwd,
      newPassword: newPwd, confirmPassword: newPwd });
  }
  return l.sessionToken;
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit4913!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_PER_MIN: "10000",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "10000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) health = await r.json();
    } catch { /* 未就绪 */ }
    if (!health) await sleep(250);
  }
  check("/health 版本 4.9.13", health?.version === "4.9.13",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin",
    "TestInit4913!", "AdminPass4913!") };
  await action("createAccount", { ...S,
    account: "a4913agent@example.com", name: "客服甲4913",
    role: "agent", [PW]: "AgentInit4913!" });
  const A = { sessionToken: await loginAs(
    "a4913agent@example.com", "AgentInit4913!",
    "AgentPass4913!") };
  await action("createAccount", { ...S,
    account: "b4913agent@example.com", name: "客服乙4913",
    role: "agent", [PW]: "AgentInit4913!" });
  const B = { sessionToken: await loginAs(
    "b4913agent@example.com", "AgentInit4913!",
    "AgentPass4913!") };

  // 访客建工单意图：只生成待确认卡，未确认不建单
  const v1 = dataOf(await action("visitorStart", {
    visitorName: "访客4913甲", channel: "网站",
    locale: "zh-CN" }));
  const send1 = (body) => action("visitorSend", {
    conversationId: v1.id, visitorToken: v1.visitorToken,
    body });
  await send1(`请帮我建工单：设备4913坏了，我的电话${PHONE}，邮箱${EMAIL}`);
  const pending1 = dataOf(await action("listAiActionCards",
    { ...S, conversationId: v1.id }));
  const ticketCard = pending1.items?.find(
    (c) => c.actionType === "create_ticket");
  check("建工单意图生成待确认卡",
    Boolean(ticketCard) && ticketCard.status === "pending"
    && pending1.pendingCount >= 1, JSON.stringify(pending1));
  check("卡片含依据/风险/本地规则来源标注",
    ticketCard?.basis?.includes("本地规则")
    && ticketCard?.riskNote?.includes("未确认不执行")
    && ticketCard?.sourceLabel
      === "本地规则识别（非 AI 生成）",
    JSON.stringify(ticketCard));
  check("参数摘要脱敏不含手机号/邮箱原文",
    !JSON.stringify(pending1).includes(PHONE)
    && !JSON.stringify(pending1).includes(EMAIL),
    JSON.stringify(pending1));
  const ticketsBefore = dataOf(await action("listTickets",
    { ...S, search: "设备4913", includeDemo: false }));
  check("未确认不执行：工单未建",
    (ticketsBefore.items ?? []).length === 0,
    JSON.stringify(ticketsBefore.items));

  // 权限：未登录/访客列卡与确认拒绝
  const anonList = await action("listAiActionCards",
    { conversationId: v1.id });
  check("未登录列卡拒绝", anonList.status !== 200,
    String(anonList.status));
  const visitorConfirm = await action("confirmAiActionCard",
    { id: ticketCard.id, visitorToken: v1.visitorToken });
  check("访客确认拒绝", visitorConfirm.status !== 200,
    String(visitorConfirm.status));
  const anonReject = await action("rejectAiActionCard",
    { id: ticketCard.id });
  check("未登录拒绝动作卡被拒", anonReject.status !== 200,
    String(anonReject.status));

  // 普通客服确认（公共池）后建工单生效
  const confirmed = dataOf(await action("confirmAiActionCard",
    { ...A, id: ticketCard.id }));
  check("确认后执行建工单",
    confirmed.ok === true
    && confirmed.card?.status === "executed"
    && confirmed.message?.includes("已建工单 #"),
    JSON.stringify(confirmed));
  const ticketsAfter = dataOf(await action("listTickets",
    { ...S, search: "设备4913", includeDemo: false }));
  check("确认后工单可查且关联会话",
    (ticketsAfter.items ?? []).some(
      (t) => t.conversationId === v1.id),
    JSON.stringify(ticketsAfter.items));
  const repeatConfirm = await action("confirmAiActionCard",
    { ...S, id: ticketCard.id });
  check("重复确认明确拒绝", repeatConfirm.status !== 200,
    String(repeatConfirm.status));
  const repeatReject = await action("rejectAiActionCard",
    { ...S, id: ticketCard.id });
  check("已执行再拒绝明确拒绝", repeatReject.status !== 200,
    String(repeatReject.status));

  // 打标签：拒绝不执行，再发确认生效
  await send1("请给我打标签：重点客户4913");
  const pending2 = dataOf(await action("listAiActionCards",
    { ...S, conversationId: v1.id }));
  const tagCard = pending2.items?.find(
    (c) => c.actionType === "add_tags");
  check("打标签意图生成待确认卡", Boolean(tagCard),
    JSON.stringify(pending2));
  const convBefore = dataOf(await action("getConversation",
    { ...S, id: v1.id }));
  check("未确认标签未打上",
    !(convBefore.conversation?.tags ?? convBefore.tags ?? "")
      .includes("重点客户4913"));
  const rejected = dataOf(await action("rejectAiActionCard",
    { ...S, id: tagCard.id }));
  check("拒绝动作卡成功", rejected.ok === true
    && rejected.card?.status === "rejected",
    JSON.stringify(rejected));
  const convAfterReject = dataOf(await action(
    "getConversation", { ...S, id: v1.id }));
  check("拒绝后标签仍未打上",
    !(convAfterReject.conversation?.tags
      ?? convAfterReject.tags ?? "")
      .includes("重点客户4913"));
  const repeatReject2 = await action("rejectAiActionCard",
    { ...S, id: tagCard.id });
  check("重复拒绝明确拒绝", repeatReject2.status !== 200,
    String(repeatReject2.status));
  await send1("请给我打标签：重点客户4913");
  const pending3 = dataOf(await action("listAiActionCards",
    { ...S, conversationId: v1.id }));
  const tagCard2 = pending3.items?.find(
    (c) => c.actionType === "add_tags");
  const tagConfirmed = dataOf(await action(
    "confirmAiActionCard", { ...S, id: tagCard2.id }));
  const convAfterTag = dataOf(await action("getConversation",
    { ...S, id: v1.id }));
  check("确认后标签生效",
    tagConfirmed.ok === true
    && (convAfterTag.conversation?.tags
      ?? convAfterTag.tags ?? "").includes("重点客户4913"),
    JSON.stringify(tagConfirmed));

  // 只读查工单：直接执行、回系统消息、落审计
  await send1("查一下我的工单状态");
  const allCards = dataOf(await action("listAiActionCards",
    { ...S, conversationId: v1.id, status: "all" }));
  const queryCard = allCards.items?.find(
    (c) => c.actionType === "query_ticket_status");
  check("只读查工单直接执行",
    queryCard?.status === "executed"
    && queryCard?.executedResult?.includes("工单 #")
    && queryCard?.executedResult?.includes("待处理"),
    JSON.stringify(queryCard));
  const convMsgs = dataOf(await action("getConversation",
    { ...S, id: v1.id }));
  const msgs = convMsgs.messages
    ?? convMsgs.conversation?.messages ?? [];
  check("只读结果回系统消息",
    msgs.some((m) => m.sender === "system"
      && m.body.includes("工单进度")));

  // 审计链：生成/确认/拒绝/执行/只读可查且无敏感原文
  const logs = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v1.id }));
  const outcomes = (logs.items ?? []).map((x) => x.outcome);
  check("审计链含生成/确认/拒绝/执行/只读",
    ["action_pending", "action_confirmed", "action_rejected",
      "action_executed", "action_readonly"]
      .every((o) => outcomes.includes(o)),
    JSON.stringify(outcomes));
  check("审计不含手机号/邮箱原文",
    !JSON.stringify(logs).includes(PHONE)
    && !JSON.stringify(logs).includes(EMAIL));

  // 非接待客服不可确认他人会话动作卡，接待人可确认
  const v2 = dataOf(await action("visitorStart", {
    visitorName: "访客4913乙", channel: "网站",
    locale: "zh-CN" }));
  await action("updateConversation", { ...S, id: v2.id,
    status: "active", assignee: "客服甲4913" });
  await action("visitorSend", { conversationId: v2.id,
    visitorToken: v2.visitorToken,
    body: "请帮我建工单：屏幕4913碎了" });
  const pendingV2 = dataOf(await action("listAiActionCards",
    { ...S, conversationId: v2.id }));
  const cardV2 = pendingV2.items?.find(
    (c) => c.actionType === "create_ticket");
  check("接待中会话同样生成动作卡", Boolean(cardV2),
    JSON.stringify(pendingV2));
  const otherConfirm = await action("confirmAiActionCard",
    { ...B, id: cardV2.id });
  check("非接待客服确认拒绝", otherConfirm.status !== 200,
    String(otherConfirm.status));
  const ownerConfirm = dataOf(await action(
    "confirmAiActionCard", { ...A, id: cardV2.id }));
  check("接待客服确认执行", ownerConfirm.ok === true,
    JSON.stringify(ownerConfirm));
} catch (e) {
  failed++;
  console.log("FAIL - 异常", e?.stack ?? e);
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
