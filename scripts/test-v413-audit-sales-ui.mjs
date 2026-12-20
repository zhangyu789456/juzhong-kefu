// v4.1.3 回归：双向正在输入感知。
// 改前实测（v4.1.2 本地服务）：接待中会话访客/客服详情均无任何
// 输入状态字段，setTyping 接口不存在（400 未知接口），双方互相
// 看不到对方在输入。现草稿非空上报、6 秒过期、只存内存不传
// 内容，客服只认当前接待人，演示/已结束不报，发送自动清除。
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
check("package.json 版本 4.1.3", JSON.parse(read("package.json")).version === "4.1.3");
check("update-core CURRENT_VERSION 4.1.3",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.1.3"'));
const site = read("website/index.html");
check("官网 v4.1.3 与 v4.1<em>.3</em> 且无旧版",
  site.includes("v4.1.3") && site.includes("v4.1<em>.3</em>") && !site.includes("v4.1.2"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.1.3、无新迁移",
  readme.includes("当前版本：**v4.1.3**") && readme.includes("## v4.1.3 发布说明")
  && readme.includes("drizzle/0001–0045"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.1.3",
  actions.indexOf('version: "4.1.3"') > 0
  && actions.indexOf('version: "4.1.3"') < actions.indexOf('version: "4.1.2"'));
check("AGENTS.md v4.1.3 口径行",
  read("AGENTS.md").includes("（v4.1.3）：正在输入感知唯一口径"));
check("服务端临时状态 6 秒过期、只认接待人、发送清除",
  actions.includes("const TYPING_TTL_MS = 6000")
  && actions.includes("function typingStateOf")
  && actions.includes("clearTyping(conversationId, sender)")
  && actions.includes("setTyping: defineAction"));
const runner = read("server/src/runner.ts");
check("runner setTyping 只读并行 + 访客高频限流桶",
  runner.includes('"setTyping", // v4.1.3')
  && runner.includes('"getWorkHoursStatus", "setTyping"'));
const app = read("client/src/App.tsx");
const i18n = read("client/src/i18n.tsx");
check("前端三处输入框共用 useTypingReport、副标题显示输入中",
  (app.match(/useTypingReport\(/g) ?? []).length === 4
  && app.includes("vt.agentTyping(conv.typingAgent)")
  && app.includes("t.visitorTyping")
  && (i18n.match(/agentTyping/g) ?? []).length >= 10
  && i18n.includes("正在输入…") && i18n.includes("访客正在输入…"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v413-"));
const port = 41370 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const start = () => {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass413!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
};
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => r.body.error ?? "";
async function loginAs(account, password) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword: "NewPass413!",
      confirmPassword: "NewPass413!" });
  }
  return { token: l.sessionToken, name: l.user?.agentName ?? "" };
}
try {
  start();
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.1.3", health?.version === "4.1.3", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass413!");
  const S = { sessionToken: admin.token };
  await action("createAccount", { ...S, account: "li413@example.com",
    name: "小李413", role: "agent", password: "InitPass413!" });
  const li = await loginAs("li413@example.com", "InitPass413!");
  const L = { sessionToken: li.token };
  const settings = dataOf(await action("getSettings", S)).settings;
  await action("saveSettings", { ...S, settings: { ...settings, aiMode: "off" } });
  const agentView = async (id, who = S) =>
    dataOf(await action("getConversation", { ...who, id })).conversation ?? {};
  const visitorView = async (v) =>
    dataOf(await action("getConversation",
      { id: v.id, visitorToken: v.visitorToken })).conversation ?? {};

  // A：等待中访客输入，客服详情可见；访客自己不回自己的状态
  const v = dataOf(await action("visitorStart", { visitorName: "输入甲413" }));
  check("访客进等待队列", v.status === "waiting", JSON.stringify(v.status));
  const before = await agentView(v.id);
  check("改前口径：无人输入时两字段为空",
    before.typingVisitor === false && before.typingAgent === "",
    JSON.stringify([before.typingVisitor, before.typingAgent]));
  const rep = dataOf(await action("setTyping",
    { conversationId: v.id, visitorToken: v.visitorToken, typing: true }));
  check("访客上报输入被接受", rep.accepted === true, JSON.stringify(rep));
  check("客服详情看到访客正在输入",
    (await agentView(v.id)).typingVisitor === true);
  const vv = await visitorView(v);
  check("访客模式不回自己的输入状态、客服未输入为空",
    vv.typingVisitor === false && vv.typingAgent === "",
    JSON.stringify([vv.typingVisitor, vv.typingAgent]));
  const list = dataOf(await action("listConversations", S));
  check("列表行不下发输入状态",
    (list.conversations ?? []).length > 0
    && list.conversations.every((c) => c.typingVisitor === false && c.typingAgent === ""));
  await action("setTyping",
    { conversationId: v.id, visitorToken: v.visitorToken, typing: false });
  check("访客停止上报后客服侧立即消失",
    (await agentView(v.id)).typingVisitor === false);

  // B：未接入时客服打草稿不报；接入后接待人上报访客可见，
  //    非接待客服上报不接受
  const early = dataOf(await action("setTyping",
    { ...S, conversationId: v.id, typing: true }));
  check("未接入客服草稿不报（accepted=false）",
    early.accepted === false && (await visitorView(v)).typingAgent === "",
    JSON.stringify(early));
  await action("updateConversation", { ...S, id: v.id, status: "active",
    assignee: admin.name, intent: "accept" });
  const other = dataOf(await action("setTyping",
    { ...L, conversationId: v.id, typing: true }));
  check("非接待客服上报不接受、访客看不到",
    other.accepted === false && (await visitorView(v)).typingAgent === "",
    JSON.stringify(other));
  const mine = dataOf(await action("setTyping",
    { ...S, conversationId: v.id, typing: true }));
  check("接待人上报被接受、访客看到接待客服正在输入",
    mine.accepted === true
    && (await visitorView(v)).typingAgent === admin.name,
    JSON.stringify(mine));

  // C：客服发送消息自动清输入状态；访客发送同样清
  await action("agentSend", { ...S, conversationId: v.id,
    body: "您好，我来帮您看", agentName: admin.name });
  check("客服发送后输入状态自动清除",
    (await visitorView(v)).typingAgent === "");
  await action("setTyping",
    { conversationId: v.id, visitorToken: v.visitorToken, typing: true });
  await action("visitorSend", { conversationId: v.id,
    visitorToken: v.visitorToken, body: "好的，谢谢" });
  check("访客发送后输入状态自动清除",
    (await agentView(v.id)).typingVisitor === false);

  // D：伪造访客令牌不能冒充上报
  const forged = await action("setTyping",
    { conversationId: v.id, visitorToken: "forged-token-413", typing: true });
  check("伪造访客令牌上报被拒且不落状态",
    forged.status >= 400 && errOf(forged).length > 0
    && (await agentView(v.id)).typingVisitor === false,
    JSON.stringify(forged).slice(0, 200));

  // E：6 秒过期自动消失（不续报）
  await action("setTyping",
    { conversationId: v.id, visitorToken: v.visitorToken, typing: true });
  check("过期前可见", (await agentView(v.id)).typingVisitor === true);
  await new Promise((r) => setTimeout(r, 6500));
  check("6 秒不续报自动过期",
    (await agentView(v.id)).typingVisitor === false);

  // F：已结束会话不报；演示会话不报
  await action("updateConversation", { ...S, id: v.id, status: "closed" });
  const closedRep = dataOf(await action("setTyping",
    { conversationId: v.id, visitorToken: v.visitorToken, typing: true }));
  check("已结束会话访客上报不接受",
    closedRep.accepted === false
    && (await agentView(v.id)).typingVisitor === false,
    JSON.stringify(closedRep));
  await action("loadDemo", S);
  const demoList = dataOf(await action("listConversations", S));
  const demoRow = (demoList.conversations ?? []).find((c) => c.isDemo);
  const demoRep = demoRow ? dataOf(await action("setTyping",
    { ...S, conversationId: demoRow.id, typing: true })) : {};
  check("演示会话客服上报不接受",
    Boolean(demoRow) && demoRep.accepted === false,
    JSON.stringify(demoRep));
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
