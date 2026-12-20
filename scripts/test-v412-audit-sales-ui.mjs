// v4.1.2 回归：访客等待队列位置提示（queueAhead）。
// 改前实测（v4.1.1 本地服务）：关 AI 后 3 位访客同时 waiting，
// 访客详情无任何队列字段，访客窗只显示「正在为您转接人工…」，
// 前面排几人、是不是下一位一概不知。现详情下发 queueAhead
// （只数非演示 waiting，等待起点与工作台等待最久同口径），
// 访客窗 8 种语言明示下一位/前面人数，只报人数不估时长。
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
check("package.json 版本 4.1.2", JSON.parse(read("package.json")).version === "4.1.2");
check("update-core CURRENT_VERSION 4.1.2",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.1.2"'));
const site = read("website/index.html");
check("官网 v4.1.2 与 v4.1<em>.2</em> 且无旧版",
  site.includes("v4.1.2") && site.includes("v4.1<em>.2</em>") && !site.includes("v4.1.1"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.1.2、无新迁移",
  readme.includes("当前版本：**v4.1.2**") && readme.includes("## v4.1.2 发布说明")
  && readme.includes("drizzle/0001–0045"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.1.2",
  actions.indexOf('version: "4.1.2"') > 0
  && actions.indexOf('version: "4.1.2"') < actions.indexOf('version: "4.1.1"'));
check("AGENTS.md v4.1.2 口径行",
  read("AGENTS.md").includes("（v4.1.2）：访客等待队列唯一口径"));
check("服务端队列计数只数非演示 waiting 且非等待回 null",
  actions.includes("function waitingQueueAhead")
  && actions.includes("o.is_demo = 0 AND o.status = 'waiting'")
  && actions.includes('row.status !== "waiting" || row.isDemo === 1'));
const app = read("client/src/App.tsx");
const i18n = read("client/src/i18n.tsx");
check("前端访客窗两处副标题显示队列位置、8 种语言文案齐",
  (app.match(/visitorQueueLabel\(vt, conv\.queueAhead\)/g) ?? []).length === 2
  && (i18n.match(/queueNext:/g) ?? []).length >= 8
  && (i18n.match(/queueAhead:/g) ?? []).length >= 8
  && i18n.includes("您是下一位") && i18n.includes("99+"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v412-"));
const port = 41270 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const start = () => {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass412!" },
    stdio: ["ignore", "pipe", "pipe"] });
};
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const waitHealth = async () => {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return await r.json(); } catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
};
try {
  start();
  const health = await waitHealth();
  check("/health 版本 4.1.2", health?.version === "4.1.2", JSON.stringify(health));
  const login = dataOf(await action("login",
    { account: "admin", password: "TestPass412!" }));
  await action("changeAccountPassword", { sessionToken: login.sessionToken,
    currentPassword: "TestPass412!", newPassword: "AdminPass412!",
    confirmPassword: "AdminPass412!" });
  const S = { sessionToken: login.sessionToken };
  const adminName = login.user?.agentName || "";
  const setAiMode = async (aiMode) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    return action("saveSettings", { ...S, settings: { ...settings, aiMode } });
  };
  const queueOf = async (v) => dataOf(await action("getConversation",
    { id: v.id, visitorToken: v.visitorToken })).conversation;

  // A：先载入演示（演示等待会话张小明 1 小时前），关 AI 后
  // 3 位访客依次进等待队列，位置应为 0/1/2（演示不计）
  await action("loadDemo", S);
  await setAiMode("off");
  const visitors = [];
  for (const name of ["排队甲412", "排队乙412", "排队丙412"]) {
    visitors.push(dataOf(await action("visitorStart", { visitorName: name })));
    await new Promise((r) => setTimeout(r, 30));
  }
  check("3 位访客均进等待队列",
    visitors.every((v) => v.status === "waiting"),
    JSON.stringify(visitors.map((v) => v.status)));
  const queues = [];
  for (const v of visitors) queues.push((await queueOf(v))?.queueAhead);
  check("访客详情队列位置 0/1/2（改前无此字段、演示不计）",
    JSON.stringify(queues) === "[0,1,2]", JSON.stringify(queues));
  const agentView = dataOf(await action("getConversation",
    { ...S, id: visitors[2].id })).conversation;
  check("客服模式详情同见队列位置",
    agentView?.queueAhead === 2, JSON.stringify(agentView?.queueAhead));
  const list = dataOf(await action("listConversations", S));
  check("列表行不下发队列位置（null，避免逐行计数）",
    (list.conversations ?? []).length > 0
    && list.conversations.every((c) => c.queueAhead === null),
    JSON.stringify((list.conversations ?? []).map((c) => c.queueAhead)));
  const demoRow = (list.conversations ?? []).find((c) => c.isDemo && c.status === "waiting");
  const demoDetail = demoRow
    ? dataOf(await action("getConversation", { ...S, id: demoRow.id })).conversation
    : null;
  check("演示等待会话队列位置为 null",
    Boolean(demoRow) && demoDetail?.queueAhead === null,
    JSON.stringify(demoDetail?.queueAhead));
  const visitorView = await queueOf(visitors[2]);
  check("访客内部字段仍清理、队列计数保留",
    visitorView?.priority === "普通" && visitorView?.routingGroup === ""
    && visitorView?.unread === 0 && visitorView?.queueAhead === 2,
    JSON.stringify(visitorView).slice(0, 300));

  // B：客服接入第一位后，后面两位自动前进；接入者本身不再排队
  await action("updateConversation", { ...S, id: visitors[0].id,
    status: "active", assignee: adminName, intent: "accept" });
  const afterAccept = [];
  for (const v of visitors) afterAccept.push((await queueOf(v))?.queueAhead);
  check("接入第一位后位置递减为 null/0/1",
    JSON.stringify(afterAccept) === "[null,0,1]", JSON.stringify(afterAccept));

  // C：关闭第二位后第三位成为下一位
  await action("updateConversation", { ...S, id: visitors[1].id, status: "closed" });
  check("关闭前一位后成为下一位（0）",
    (await queueOf(visitors[2]))?.queueAhead === 0);

  // D：AI 接待中不排队（null）；转人工后入队、排在第三位之后
  await setAiMode("always");
  const botVisitor = dataOf(await action("visitorStart", { visitorName: "排队丁412" }));
  const botView = await queueOf(botVisitor);
  check("AI 接待中队列位置为 null",
    botView?.status === "bot" && botView?.queueAhead === null,
    JSON.stringify(botView).slice(0, 200));
  await action("visitorSend", { conversationId: botVisitor.id,
    visitorToken: botVisitor.visitorToken, body: "转人工" });
  const handoffView = await queueOf(botVisitor);
  check("转人工入队排在先到者之后（1）",
    handoffView?.status === "waiting" && handoffView?.queueAhead === 1,
    JSON.stringify(handoffView).slice(0, 200));
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
