/* v3.5.2 审计/UI/售卖回归：开场卡片/说明与留言表单入口
   状态机同口径（此前新会话开场卡片只落消息：AI 中带说明
   不答不转人工不计未读、夜间不转工单、触发器/敏感词/打
   标全漏，contextNote 无卡片被丢弃；被拉黑访客换留言表
   单照样建工单、打码模式表单原样落库）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const CUR = JSON.parse(read("package.json")).version;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 900)); }
};
const appSrc = read("client/src/App.tsx");
const actSrc = read("server/src/actions.ts");
check("版本 3.5.2 多处一致", CUR === "3.5.2"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.5<em>.2</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.5.2）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("开场卡片/表单同口径接线",
  actSrc.includes("processVisitorMessage")
  && actSrc.includes("开场卡片/说明与已有会话发卡同口径")
  && actSrc.includes("留言表单拉黑/敏感词同口径")
  && appSrc.includes("开场卡片/说明非工作时间已转工单"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v352-"));
const port = 35200 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000" },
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
const errOf = (res) => String(res.body.error ?? "");
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return "";
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    const again = dataOf(await action("login",
      { account, password: "AgentPass456!" }));
    return again.sessionToken ?? "";
  }
  return first.sessionToken;
};
const card352 = { type: "product", title: "测试商品352", priceCents: 9900,
  sku: "SKU352", stockLabel: "有货" };

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const detailOf = async (id) => dataOf(await action("getConversation", { ...S, id }));
  const convOf = async (id) => (await detailOf(id)).conversation ?? {};
  const ticketsOf = async (id) =>
    (dataOf(await action("listTickets", S)).items ?? [])
      .filter((t) => t.conversationId === id);
  const patchSettings = async (fn) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    fn(settings);
    return action("saveSettings", { ...S, settings });
  };

  /* AI 接待中开场卡片带转人工说明：转人工+交接+未读+卡片落库 */
  const vs1 = dataOf(await action("visitorStart", {
    visitorName: "访客352开场卡", card: card352,
    contextNote: "这款有货吗？转人工" }));
  const d1 = await detailOf(vs1.id);
  check("AI 中开场卡片转人工等待落交接计未读",
    vs1.status === "waiting" && vs1.offHours === false
    && d1.conversation?.status === "waiting"
    && d1.conversation.unread >= 1
    && d1.conversation.handoffQuestion.includes("测试商品352")
    && d1.messages.some((m) => m.sender === "visitor"
      && m.card?.title === "测试商品352")
    && d1.messages.some((m) => m.sender === "system"
      && m.body.includes("已转人工")),
    JSON.stringify([vs1, d1.conversation?.status,
      d1.conversation?.handoffQuestion, d1.conversation?.unread,
      d1.messages.map((m) => `${m.sender}:${m.body}`)]));

  /* 只带说明无卡片：作首条消息不丢弃 */
  const vs2 = dataOf(await action("visitorStart", {
    visitorName: "访客352只说明", contextNote: "转人工352" }));
  const d2 = await detailOf(vs2.id);
  check("开场只带说明作首条消息转人工",
    vs2.status === "waiting"
    && d2.messages.some((m) => m.sender === "visitor"
      && m.body === "转人工352")
    && d2.conversation.unread >= 1,
    JSON.stringify([vs2, d2.messages.map((m) => `${m.sender}:${m.body}`)]));

  /* 无卡无说明：不造访客消息，status 回读 */
  const vs0 = dataOf(await action("visitorStart", { visitorName: "访客352无卡" }));
  const d0 = await detailOf(vs0.id);
  check("无卡无说明不造消息状态回读",
    vs0.status === "bot" && vs0.ticketId === null
    && !d0.messages.some((m) => m.sender === "visitor"),
    JSON.stringify([vs0, d0.messages.map((m) => m.sender)]));

  /* 等待中开场卡片触发器 message_received 同跑 */
  const rule = dataOf(await action("createTriggerRule", { ...S,
    name: "开场卡打标352", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["开场卡352"] }],
    actions: [{ type: "add_tags", tags: ["开场卡352"] }],
  }));
  check("建开场卡触发器", Boolean(rule.id), JSON.stringify(rule));
  await patchSettings((s) => { s.aiMode = "off"; });
  const vs3 = dataOf(await action("visitorStart", {
    visitorName: "访客352等待卡", card: card352,
    contextNote: "开场卡352咨询" }));
  const c3 = await convOf(vs3.id);
  check("等待中开场卡片触发器打标计未读补交接",
    vs3.status === "waiting" && c3.tags.includes("开场卡352")
    && c3.unread >= 1 && c3.handoffQuestion.includes("测试商品352"),
    JSON.stringify([vs3, c3.tags, c3.unread, c3.handoffQuestion]));
  await patchSettings((s) => { s.aiMode = "always"; });
  await action("deleteTriggerRule", { ...S, id: rule.id });

  /* 敏感词打码：开场卡片与留言表单同口径 */
  const sw = dataOf(await action("saveSensitiveWord",
    { ...S, word: "禁词352", category: "违规" }));
  check("建敏感词", sw.id > 0, JSON.stringify(sw));
  await patchSettings((s) => { s.sensitiveMode = "mask"; });
  const vs4 = dataOf(await action("visitorStart", {
    visitorName: "访客352敏感卡",
    card: { ...card352, title: "禁词352商品" },
    contextNote: "禁词352转人工" }));
  const d4 = await detailOf(vs4.id);
  const visitorMsg4 = d4.messages.find((m) => m.sender === "visitor");
  check("开场卡片敏感词打码落库",
    visitorMsg4 && !visitorMsg4.body.includes("禁词352")
    && visitorMsg4.body.includes("***")
    && !(visitorMsg4.card?.title ?? "").includes("禁词352"),
    JSON.stringify(visitorMsg4));
  const formTicket = dataOf(await action("saveTicket", {
    title: "禁词352留言", description: "禁词352描述",
    contact: "13800000352", conversationId: vs4.id,
    visitorToken: vs4.visitorToken, clientRequestId: "form-352-mask" }));
  const tk4 = (await ticketsOf(vs4.id)).find((t) => t.id === formTicket.id);
  check("留言表单敏感词打码落库",
    tk4 && !tk4.title.includes("禁词352") && tk4.title.includes("***")
    && !tk4.description.includes("禁词352"),
    JSON.stringify(tk4));
  await patchSettings((s) => { s.sensitiveMode = "confirm"; });
  await action("deleteSensitiveWord", { ...S, id: sw.id });

  /* 被拉黑访客留言表单拒绝建工单（幂等回原单不受影响） */
  const vs5 = dataOf(await action("visitorStart", { visitorName: "访客352拉黑" }));
  const okTicket = dataOf(await action("saveTicket", {
    title: "拉黑前留言352", description: "正常留言",
    conversationId: vs5.id, visitorToken: vs5.visitorToken,
    clientRequestId: "form-352-before-block" }));
  check("拉黑前留言表单正常建单", okTicket.id > 0, JSON.stringify(okTicket));
  await action("blockVisitor", { ...S, conversationId: vs5.id, reason: "测试352" });
  const blockedForm = await action("saveTicket", {
    title: "拉黑后留言352", description: "换表单骚扰",
    conversationId: vs5.id, visitorToken: vs5.visitorToken,
    clientRequestId: "form-352-after-block" });
  const retryForm = dataOf(await action("saveTicket", {
    title: "拉黑前留言352", description: "正常留言",
    conversationId: vs5.id, visitorToken: vs5.visitorToken,
    clientRequestId: "form-352-before-block" }));
  check("被拉黑留言表单拒绝且幂等回原单",
    errOf(blockedForm).includes("当前无法发起咨询")
    && retryForm.id === okTicket.id
    && (await ticketsOf(vs5.id)).length === 1,
    JSON.stringify([blockedForm.body, retryForm,
      (await ticketsOf(vs5.id)).length]));

  /* 非工作时间开场卡片自动转工单并明示工单号 */
  const todayUtc = new Date().getUTCDay();
  const saveWh = await patchSettings((s) => {
    s.workHours = { ...s.workHours, enabled: true, timezone: "UTC",
      days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday, enabled: weekday !== todayUtc,
        start: "00:00", end: "23:59" })) };
  });
  check("设非工作时间", !errOf(saveWh), errOf(saveWh));
  const vs6 = dataOf(await action("visitorStart", {
    visitorName: "访客352夜间卡", card: card352,
    contextNote: "夜间咨询352" }));
  const d6 = await detailOf(vs6.id);
  const tk6 = await ticketsOf(vs6.id);
  check("非工作时间开场卡片转工单明示工单号",
    vs6.offHours === true && vs6.ticketId > 0
    && vs6.status === "waiting"
    && tk6.length === 1 && tk6[0].id === vs6.ticketId
    && tk6[0].source === "off_hours"
    && tk6[0].description.includes("测试商品352")
    && d6.conversation.unread >= 1
    && d6.messages.some((m) => m.sender === "system"
      && m.body.includes(`工单 #${vs6.ticketId}`)),
    JSON.stringify([vs6, tk6, d6.messages.map((m) => m.body)]));
  await patchSettings((s) => { s.workHours = { ...s.workHours, enabled: false }; });
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.5.2 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
