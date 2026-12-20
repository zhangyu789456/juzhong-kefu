// v4.1.5 回归：复用文案变量统一替换。
// 改前实测（v4.1.4 本地服务）：触发器自动回复
// 「您好{访客}，我是{客服}，对话号{对话号}，渠道{渠道}，
// 订单{订单号}稍后同步」与宏「您好{访客名}，我是{客服名}，
// 对话{对话号}，渠道{渠道}」访客收到的全是字面占位符，
// 未知占位宏「您的订单{订单号}已发货」也照样发出；话术
// 插入 setDraft(p.body) 原样填。只有触发器建工单标题认
// {访客}{渠道}{消息}。现话术/宏/触发器共用
// {访客}/{客服}/{渠道}/{对话号}，直发文案未解析占位不发送。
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
check("package.json 版本 4.1.5", JSON.parse(read("package.json")).version === "4.1.5");
check("update-core CURRENT_VERSION 4.1.5",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.1.5"'));
const site = read("website/index.html");
check("官网 v4.1.5 与 v4.1<em>.5</em> 且无旧版",
  site.includes("v4.1.5") && site.includes("v4.1<em>.5</em>") && !site.includes("v4.1.4"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.1.5、无新迁移",
  readme.includes("当前版本：**v4.1.5**") && readme.includes("## v4.1.5 发布说明")
  && readme.includes("drizzle/0001–0045"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.1.5",
  actions.indexOf('version: "4.1.5"') > 0
  && actions.indexOf('version: "4.1.5"') < actions.indexOf('version: "4.1.4"'));
check("AGENTS.md v4.1.5 口径行",
  read("AGENTS.md").includes("（v4.1.5）：复用文案变量唯一口径"));
check("服务端统一 fillTemplateVars/unresolvedTemplateVars",
  actions.includes("function fillTemplateVars(")
  && actions.includes("function unresolvedTemplateVars(")
  && (actions.match(/fillTemplateVars\(/g) ?? []).length >= 5);
const app = read("client/src/App.tsx");
check("话术插入两处（桌面/手机）都替换变量、无原样 setDraft(p.body)",
  (app.match(/fillPhraseVars\(p\.body, conv, currentUser\.agentName\)/g) ?? []).length === 2
  && !app.includes("setDraft(p.body)"));
check("话术/宏/触发器设置区明示变量口径",
  app.includes("TEMPLATE_VAR_HINT")
  && app.includes("含未知占位时不发送并记失败日志")
  && app.includes("整宏拒绝、不发送"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v415-"));
const port = 41580 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => String(r.body.error ?? r.body.message ?? "");
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass415!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.1.5", health?.version === "4.1.5", JSON.stringify(health));
  const login = dataOf(await action("login", { account: "admin", password: "TestPass415!" }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass415!", newPassword: "NewPass415!",
      confirmPassword: "NewPass415!" });
  }
  const S = { sessionToken: login.sessionToken };
  const adminName = login.user?.agentName ?? "";
  const msgsOf = async (id) =>
    dataOf(await action("getConversation", { ...S, id })).messages ?? [];

  // A：触发器自动回复已知变量替换（{客服} 无接待人用 AI 名字）
  await action("createTriggerRule", { ...S, name: "变量回复415", enabled: true,
    matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["查单415"] }],
    actions: [{ type: "auto_reply",
      body: "您好{访客}，我是{客服}，对话{对话号}，渠道{渠道}" }] });
  const v1 = dataOf(await action("visitorStart", { visitorName: "变量访客415", channel: "网站" }));
  await action("visitorSend", { conversationId: v1.id, visitorToken: v1.visitorToken, body: "查单415" });
  const m1 = await msgsOf(v1.id);
  check("触发器自动回复变量已替换、无字面占位",
    m1.some((m) => m.body === `您好变量访客415，我是AI 客服，对话${v1.id}，渠道网站`),
    JSON.stringify(m1.map((m) => m.body)));

  // B：触发器自动回复未知占位不发送、记失败日志
  await action("createTriggerRule", { ...S, name: "未知占位415", enabled: true,
    matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["未知415"] }],
    actions: [{ type: "auto_reply", body: "您的订单{订单号}稍后同步" }] });
  const v2 = dataOf(await action("visitorStart", { visitorName: "未知访客415", channel: "网站" }));
  await action("visitorSend", { conversationId: v2.id, visitorToken: v2.visitorToken, body: "未知415" });
  const m2 = await msgsOf(v2.id);
  check("触发器未知占位不发给访客",
    !m2.some((m) => String(m.body).includes("{订单号}")),
    JSON.stringify(m2.map((m) => m.body)));
  const logs = dataOf(await action("listTriggerLogs",
    { ...S, conversationId: v2.id, status: "failed" })).items ?? [];
  check("触发器未知占位记失败日志并指明占位",
    logs.some((l) => JSON.stringify(l.actions).includes("未解析占位")
      && JSON.stringify(l.actions).includes("{订单号}")),
    JSON.stringify(logs).slice(0, 300));

  // C：宏回复已知变量替换（{客服名} 为执行客服）
  const macro = dataOf(await action("createMacro", { ...S, name: "变量宏415",
    replyBody: "您好{访客名}，我是{客服名}，对话{对话号}，渠道{渠道}" }));
  const ex = await action("executeMacro", { ...S, macroId: macro.id, conversationId: v1.id });
  const m3 = await msgsOf(v1.id);
  check("宏回复变量已替换",
    dataOf(ex).ok === true
    && m3.some((m) => m.body === `您好变量访客415，我是${adminName}，对话${v1.id}，渠道网站`),
    JSON.stringify([ex.body, m3.map((m) => m.body)]).slice(0, 400));

  // D：宏未知占位整宏拒绝、不半执行（带标签步也不生效）
  const macro2 = dataOf(await action("createMacro", { ...S, name: "未知宏415",
    replyBody: "您的订单{订单号}已发货", addTags: "不应生效415" }));
  const before = (await msgsOf(v1.id)).length;
  const ex2 = await action("executeMacro", { ...S, macroId: macro2.id, conversationId: v1.id });
  const convAfter = dataOf(await action("getConversation", { ...S, id: v1.id })).conversation ?? {};
  check("宏未知占位整宏拒绝并指明占位",
    errOf(ex2).includes("未解析占位") && errOf(ex2).includes("{订单号}"),
    JSON.stringify(ex2.body).slice(0, 300));
  check("宏拒绝不半执行（无新消息、标签未加）",
    (await msgsOf(v1.id)).length === before
    && !String(convAfter.tags ?? "").includes("不应生效415"),
    JSON.stringify([before, convAfter.tags]));

  // E：触发器建工单标题/描述同口径（含既有 {消息}）
  await action("createTriggerRule", { ...S, name: "变量工单415", enabled: true,
    matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["建单415"] }],
    actions: [{ type: "create_ticket", title: "跟进-{访客}-对话{对话号}",
      priority: "普通", description: "渠道{渠道}，原话：{消息}" }] });
  const v3 = dataOf(await action("visitorStart", { visitorName: "工单访客415", channel: "网站" }));
  await action("visitorSend", { conversationId: v3.id, visitorToken: v3.visitorToken, body: "建单415请处理" });
  const tickets = dataOf(await action("listTickets", { ...S })).items
    ?? dataOf(await action("listTickets", { ...S })).tickets ?? [];
  const mine = tickets.find((t) => String(t.title).includes("工单访客415"));
  check("触发器工单标题/描述变量已替换",
    Boolean(mine) && mine.title === `跟进-工单访客415-对话${v3.id}`
    && String(mine.description).includes("渠道网站")
    && String(mine.description).includes("建单415请处理"),
    JSON.stringify(tickets.map((t) => [t.title, t.description])).slice(0, 400));

  // F：版本清单首条 4.1.5
  const ver = dataOf(await action("getVersionInfo", S));
  const history = ver.history ?? ver.versions ?? [];
  check("getVersionInfo 首条 4.1.5",
    (ver.currentVersion ?? ver.version) === "4.1.5"
    || history[0]?.version === "4.1.5",
    JSON.stringify(ver).slice(0, 200));
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
