// v4.1.9 回归：双向已读回执。
// 改前实测（v4.1.8 本地服务）：接待中会话访客/客服详情均无
// 已读字段（agentReadMessageId/visitorReadMessageId undefined）、
// markConversationRead 双方均 400 未知接口——访客不知客服看没
// 看到、客服不知访客看没看到，只能反复催问。现双向水位落库
// （迁移 0048），打开会话前台上报、对方最后一条己方消息下
// 显示已读；等待旁观不报、钳制防预标、只进不退。
// 运行前先 build。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.1.9", JSON.parse(read("package.json")).version === "4.1.9");
check("update-core CURRENT_VERSION 4.1.9",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.1.9"'));
const site = read("website/index.html");
check("官网 v4.1.9 与 v4.1<em>.9</em> 且无旧版",
  site.includes("v4.1.9") && site.includes("v4.1<em>.9</em>") && !site.includes("4.1.8"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.1.9、迁移 0048",
  readme.includes("当前版本：**v4.1.9**") && readme.includes("## v4.1.9 发布说明")
  && readme.includes("drizzle/0001–0048"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.1.9",
  actions.indexOf('version: "4.1.9"') > 0
  && actions.indexOf('version: "4.1.9"') < actions.indexOf('version: "4.1.8"'));
check("AGENTS.md v4.1.9 口径行",
  read("AGENTS.md").includes("（v4.1.9）：双向已读回执唯一口径"));
check("服务端水位/动作/钳制唯一口径",
  actions.includes("markConversationRead: defineAction({")
  && actions.includes("agentReadMessageId: z.number().int().min(0).default(0)")
  && actions.includes("visitorReadMessageId: z.number().int().min(0).default(0)")
  && read("server/src/schema.ts").includes('integer("agent_read_message_id")')
  && read("server/src/schema.ts").includes('integer("visitor_read_message_id")'));
check("迁移 0048 drizzle/ 与 migrations/ 同步且含回填",
  read("drizzle/0048_read_receipts.sql")
    === read("migrations/0048_read_receipts.sql")
  && read("drizzle/0048_read_receipts.sql").includes("agent_read_message_id")
  && read("drizzle/0048_read_receipts.sql").includes("UPDATE conversations SET"));
check("runner 访客已读上报进 visitor 高频桶",
  read("server/src/runner.ts").includes('"markConversationRead"'));
const app = read("client/src/App.tsx");
check("前端三处上报+三处已读展示接线",
  (app.match(/useMarkConversationRead\(/g) ?? []).length === 4
  && (app.match(/readReceipt=\{\{/g) ?? []).length === 3
  && app.includes('label: "访客已读"')
  && (app.match(/label: vt\.readReceipt/g) ?? []).length === 2);
check("访客窗 8 种语言已读文案（类型+8 语言包）",
  (read("client/src/i18n.tsx").match(/readReceipt/g) ?? []).length === 9);
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
async function startServer(port, extraEnv = {}) {
  const work = mkdtempSync(join(tmpdir(), "juzhong-v419-"));
  const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass419!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "", ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"] });
  const base = `http://127.0.0.1:${port}`;
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  const action = async (name, args) => {
    const r = await fetch(`${base}/actions`, { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: name, args }) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  return { work, proc, base, health, action,
    stop: async () => { proc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 500));
      rmSync(work, { recursive: true, force: true }); } };
}
const dataOf = (r) => r.body.data ?? {};

const srv = await startServer(41980 + Math.floor(Math.random() * 20));
try {
  check("/health 版本 4.1.9", srv.health?.version === "4.1.9",
    JSON.stringify(srv.health));
  const login = dataOf(await srv.action("login",
    { account: "admin", password: "TestPass419!" }));
  if (login.user?.mustChangePassword) {
    await srv.action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass419!", newPassword: "NewPass419!",
      confirmPassword: "NewPass419!" });
  }
  const S = { sessionToken: login.sessionToken };
  const agentDetail = async (id) =>
    dataOf(await srv.action("getConversation", { ...S, id }));
  const visitorDetail = async (v) =>
    dataOf(await srv.action("getConversation",
      { id: v.id, visitorToken: v.visitorToken }));
  const lastId = (d, sender) => Math.max(0,
    ...(d.messages ?? []).filter((m) => m.sender === sender).map((m) => m.id));
  const maxId = (d) => Math.max(0, ...(d.messages ?? []).map((m) => m.id));

  // A：访客发消息转人工等待——访客水位随发送推进、客服未读
  const v1 = dataOf(await srv.action("visitorStart",
    { visitorName: "已读访客419", channel: "网站", contact: "read419@example.com" }));
  await srv.action("visitorSend", { conversationId: v1.id,
    visitorToken: v1.visitorToken, body: "请问退款多久到账419" });
  let d = await agentDetail(v1.id);
  const visitorMsg1 = lastId(d, "visitor");
  check("等待中详情下发双水位、访客发送推进访客水位、客服水位未覆盖",
    d.conversation?.status === "waiting" && visitorMsg1 > 0
    && d.conversation.visitorReadMessageId >= visitorMsg1
    && d.conversation.agentReadMessageId < visitorMsg1
    && d.conversation.unread > 0, JSON.stringify(d.conversation));

  // B：等待无接待人时管理员旁观上报不接受、不清未读不报已读
  const markWaiting = await srv.action("markConversationRead",
    { ...S, conversationId: v1.id, upToMessageId: 0 });
  d = await agentDetail(v1.id);
  check("等待无接待人旁观上报 accepted=false 且未读/水位不变",
    markWaiting.status === 200 && dataOf(markWaiting).accepted === false
    && d.conversation.unread > 0
    && d.conversation.agentReadMessageId < visitorMsg1,
    JSON.stringify(markWaiting.body));

  // C：访客伪造令牌上报被拒；超大 upTo 钳制到真实最大消息
  const markForged = await srv.action("markConversationRead",
    { conversationId: v1.id, visitorToken: "forged-token-419", upToMessageId: 999999 });
  const markClamp = await srv.action("markConversationRead",
    { conversationId: v1.id, visitorToken: v1.visitorToken, upToMessageId: 999999 });
  d = await visitorDetail(v1);
  check("访客伪造令牌拒绝、超大水位钳制到真实最大消息 id",
    markForged.status !== 200 && markClamp.status === 200
    && dataOf(markClamp).visitorReadMessageId === maxId(d)
    && d.conversation.visitorReadMessageId === maxId(d),
    JSON.stringify(markClamp.body));

  // D：客服接入回复——客服水位随回复覆盖访客消息，访客未读回复
  await srv.action("updateConversation",
    { ...S, id: v1.id, status: "active", intent: "accept" });
  await srv.action("agentSend",
    { ...S, conversationId: v1.id, body: "一般3个工作日到账419" });
  d = await visitorDetail(v1);
  const agentMsg1 = lastId(d, "agent");
  check("客服回复后访客详情见客服水位已覆盖己方消息、访客水位未覆盖回复",
    agentMsg1 > 0 && d.conversation.agentReadMessageId >= visitorMsg1
    && d.conversation.visitorReadMessageId < agentMsg1,
    JSON.stringify(d.conversation));

  // E：访客上报已读——客服详情见访客水位覆盖回复；回退上报不倒退
  const markV = await srv.action("markConversationRead",
    { conversationId: v1.id, visitorToken: v1.visitorToken, upToMessageId: agentMsg1 });
  const markBack = await srv.action("markConversationRead",
    { conversationId: v1.id, visitorToken: v1.visitorToken, upToMessageId: 1 });
  d = await agentDetail(v1.id);
  check("访客上报后客服见已读水位覆盖回复、回退上报只进不退",
    dataOf(markV).accepted === true
    && d.conversation.visitorReadMessageId >= agentMsg1
    && dataOf(markBack).visitorReadMessageId >= agentMsg1,
    JSON.stringify(markBack.body));

  // F：访客再发消息计未读；客服只报旧水位不清未读，报最新清未读
  await srv.action("visitorSend", { conversationId: v1.id,
    visitorToken: v1.visitorToken, body: "好的谢谢419" });
  d = await agentDetail(v1.id);
  const visitorMsg2 = lastId(d, "visitor");
  const unreadBefore = d.conversation.unread;
  await srv.action("markConversationRead",
    { ...S, conversationId: v1.id, upToMessageId: agentMsg1 });
  const dPartial = await agentDetail(v1.id);
  const markLatest = await srv.action("markConversationRead",
    { ...S, conversationId: v1.id, upToMessageId: 0 });
  d = await agentDetail(v1.id);
  check("客服报旧水位不清未读、读完最新访客消息清未读角标",
    unreadBefore > 0 && dPartial.conversation.unread === unreadBefore
    && dataOf(markLatest).accepted === true
    && d.conversation.agentReadMessageId >= visitorMsg2
    && d.conversation.unread === 0,
    JSON.stringify({ unreadBefore, partial: dPartial.conversation?.unread,
      after: d.conversation }));

  // G：非接待普通客服上报不接受（管理员有接待人时可报已在 F 验证）
  await srv.action("createAccount", { ...S, account: "agent419@example.com",
    name: "旁观客服419", role: "agent", password: "AgentPass419!" });
  const login2 = dataOf(await srv.action("login",
    { account: "agent419@example.com", password: "AgentPass419!" }));
  if (login2.user?.mustChangePassword) {
    await srv.action("changeAccountPassword",
      { sessionToken: login2.sessionToken, currentPassword: "AgentPass419!",
        newPassword: "NewAgent419!", confirmPassword: "NewAgent419!" });
  }
  await srv.action("visitorSend", { conversationId: v1.id,
    visitorToken: v1.visitorToken, body: "再问一下发票419" });
  const markOther = await srv.action("markConversationRead",
    { sessionToken: login2.sessionToken, conversationId: v1.id, upToMessageId: 0 });
  d = await agentDetail(v1.id);
  const visitorMsg3 = lastId(d, "visitor");
  check("非接待普通客服上报 accepted=false 且水位/未读不变",
    markOther.status === 200 && dataOf(markOther).accepted === false
    && d.conversation.agentReadMessageId < visitorMsg3
    && d.conversation.unread > 0, JSON.stringify(markOther.body));

  // H：带 visitorToken 时按访客模式（同浏览器客服会话不串身份）
  const markMixed = await srv.action("markConversationRead",
    { ...S, conversationId: v1.id, visitorToken: v1.visitorToken, upToMessageId: 0 });
  d = await agentDetail(v1.id);
  check("带访客令牌上报只推进访客水位、不冒充客服已读",
    dataOf(markMixed).accepted === true
    && d.conversation.agentReadMessageId < visitorMsg3
    && d.conversation.visitorReadMessageId >= visitorMsg3,
    JSON.stringify(markMixed.body));

  // I：演示会话不接受已读上报
  await srv.action("loadDemo", S);
  const list = dataOf(await srv.action("listConversations", S));
  const demo = (list.conversations ?? []).find((c) => c.isDemo);
  const markDemo = demo ? await srv.action("markConversationRead",
    { ...S, conversationId: demo.id, upToMessageId: 0 }) : null;
  check("演示会话上报 accepted=false",
    Boolean(demo) && markDemo.status === 200
    && dataOf(markDemo).accepted === false,
    JSON.stringify(markDemo?.body ?? {}));
} finally {
  await srv.stop();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
