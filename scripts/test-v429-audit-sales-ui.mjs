// v4.2.9 回归：跟进提醒（个人回访提醒）。
// 改前实测（v4.2.8 本地服务）：关闭会话后
// setConversationReminder/listMyReminders/
// completeConversationReminder 均 400 未知接口、详情无
// 提醒字段、通知 0——答应回访只能靠客服自己记。
// 现每位客服每会话一条未完成提醒（已关闭可设、不改
// 状态、访客不可见），到期懒扫描站内通知本人。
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
check("package.json 版本 4.2.9", JSON.parse(read("package.json")).version === "4.2.9");
check("update-core CURRENT_VERSION 4.2.9",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.2.9"'));
const site = read("website/index.html");
check("官网 v4.2.9 与 v4.2<em>.9</em> 且无旧版",
  site.includes("v4.2.9") && site.includes("v4.2<em>.9</em>") && !site.includes("4.2.8"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.2.9、迁移至 0052",
  readme.includes("当前版本：**v4.2.9**") && readme.includes("## v4.2.9 发布说明")
  && readme.includes("迁移 0052_conversation_reminders.sql"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.2.9",
  actions.indexOf('version: "4.2.9"') > 0
  && actions.indexOf('version: "4.2.9"') < actions.indexOf('version: "4.2.8"'));
check("AGENTS.md v4.2.9 口径行",
  read("AGENTS.md").includes("（v4.2.9）：跟进提醒唯一口径"));
check("服务端四动作+scanDueReminders 唯一口径",
  actions.includes("setConversationReminder: defineAction")
  && actions.includes("cancelConversationReminder: defineAction")
  && actions.includes("completeConversationReminder: defineAction")
  && actions.includes("listMyReminders: defineAction")
  && actions.includes("async function scanDueReminders"));
check("runner 只读登记我的跟进",
  read("server/src/runner.ts").includes('"listMyReminders"'));
check("迁移 0052 双份一致",
  read("drizzle/0052_conversation_reminders.sql")
  === read("migrations/0052_conversation_reminders.sql")
  && read("drizzle/0052_conversation_reminders.sql")
    .includes("conversation_reminders_active_uq"));
const app = read("client/src/App.tsx");
check("前端跟进提醒入口（更多/手机菜单/我的跟进/行标）",
  app.includes("跟进提醒") && app.includes("我的跟进")
  && app.includes("setConversationReminder")
  && app.includes("listMyReminders") && app.includes("myReminder"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v429-"));
const port = 42970 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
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
      currentPassword: password, newPassword: "NewPass429!",
      confirmPassword: "NewPass429!" });
  }
  return l.sessionToken;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass429!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.2.9", health?.version === "4.2.9", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass429!");
  const S = { sessionToken: admin };

  // A：关闭会话后设跟进提醒（改前 400），状态不变、详情/列表/清单同见
  const vs = dataOf(await action("visitorStart", { visitorName: "回访客户429" }));
  await action("updateConversation", { ...S, id: vs.id, status: "closed" });
  const tomorrow = new Date(Date.now() + 86400000).toISOString();
  const set1 = await action("setConversationReminder",
    { ...S, conversationId: vs.id, remindAt: tomorrow, note: "明天回访确认收货429" });
  const r1 = dataOf(set1).reminder ?? {};
  check("已关闭会话可设跟进提醒",
    set1.status === 200 && r1.id > 0 && r1.note === "明天回访确认收货429"
    && r1.due === false, JSON.stringify(set1.body));
  const detail = dataOf(await action("getConversation", { ...S, id: vs.id })).conversation;
  check("详情下发本人提醒且会话仍已关闭（不改状态）",
    detail?.status === "closed" && detail?.myReminder?.id === r1.id
    && detail?.myReminder?.note === "明天回访确认收货429",
    JSON.stringify(detail?.myReminder));
  const listRow = (dataOf(await action("listConversations",
    { ...S, bucket: "closed" })).conversations ?? []).find((c) => c.id === vs.id);
  check("列表行下发本人提醒", listRow?.myReminder?.id === r1.id,
    JSON.stringify(listRow?.myReminder));
  const mine1 = dataOf(await action("listMyReminders", S));
  check("我的跟进清单 1 条未到期",
    mine1.total === 1 && mine1.dueCount === 0
    && mine1.items?.[0]?.visitorName === "回访客户429"
    && mine1.items?.[0]?.conversationStatus === "closed",
    JSON.stringify(mine1));

  // B：重复设置=改期/改备注，同 id 不叠加
  const set2 = dataOf(await action("setConversationReminder",
    { ...S, conversationId: vs.id,
      remindAt: new Date(Date.now() + 2 * 86400000).toISOString(),
      note: "改期后回访429" })).reminder ?? {};
  const mine2 = dataOf(await action("listMyReminders", S));
  check("重复设置改期同 id、清单仍 1 条",
    set2.id === r1.id && set2.note === "改期后回访429" && mine2.total === 1,
    JSON.stringify({ set2, mine2 }));

  // C：非法时间/不存在会话拒绝且原提醒不动
  const past = await action("setConversationReminder",
    { ...S, conversationId: vs.id,
      remindAt: new Date(Date.now() - 60000).toISOString(), note: "过去429" });
  const tooFar = await action("setConversationReminder",
    { ...S, conversationId: vs.id,
      remindAt: new Date(Date.now() + 366 * 86400000).toISOString(), note: "" });
  const noConv = await action("setConversationReminder",
    { ...S, conversationId: 999999, remindAt: tomorrow, note: "" });
  const mine3 = dataOf(await action("listMyReminders", S));
  check("过去时间/超 365 天/不存在会话均拒绝、原提醒不动",
    errOf(past).includes("未来") && errOf(tooFar).includes("365")
    && errOf(noConv).includes("不存在")
    && mine3.items?.[0]?.note === "改期后回访429",
    JSON.stringify([past.body, tooFar.body, noConv.body]));

  // D：他人提醒不下发、不能完成他人提醒；本人可独立设/取消（幂等）
  await action("createAccount", { ...S, account: "agent429@example.com",
    name: "客服429", role: "agent", password: "InitPass429!" });
  const agentTok = await loginAs("agent429@example.com", "InitPass429!");
  const A = { sessionToken: agentTok };
  const agentDetail = dataOf(await action("getConversation",
    { ...A, id: vs.id })).conversation;
  const agentMine0 = dataOf(await action("listMyReminders", A));
  check("他人提醒不下发、清单只看自己的",
    agentDetail?.myReminder === null && agentMine0.total === 0,
    JSON.stringify({ agentDetail: agentDetail?.myReminder, agentMine0 }));
  const steal = await action("completeConversationReminder", { ...A, id: r1.id });
  check("不能完成他人提醒", errOf(steal).includes("不是你的"),
    JSON.stringify(steal.body));
  const agentSet = dataOf(await action("setConversationReminder",
    { ...A, conversationId: vs.id, remindAt: tomorrow, note: "客服429自己的429" })).reminder ?? {};
  const cancel1 = dataOf(await action("cancelConversationReminder",
    { ...A, conversationId: vs.id }));
  const cancel2 = dataOf(await action("cancelConversationReminder",
    { ...A, conversationId: vs.id }));
  check("非接待人可独立设提醒、取消幂等",
    agentSet.id > 0 && agentSet.id !== r1.id
    && cancel1.cancelled === true && cancel2.cancelled === false,
    JSON.stringify({ agentSet, cancel1, cancel2 }));

  // E：访客模式永不见提醒备注
  const visitorDetail = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken })).conversation;
  check("访客详情 myReminder 恒 null",
    visitorDetail?.myReminder === null
    && !JSON.stringify(visitorDetail ?? {}).includes("改期后回访429"),
    JSON.stringify(visitorDetail?.myReminder));

  // F：到期懒扫描发站内通知且不重复发；改期未来后重新到期再通知
  await action("setConversationReminder",
    { ...S, conversationId: vs.id,
      remindAt: new Date(Date.now() + 1200).toISOString(), note: "到期回访429" });
  await sleep(1600);
  const notifs1 = dataOf(await action("listNotifications", S));
  const dueNotifs = (notifs1.items ?? [])
    .filter((n) => n.title === "跟进提醒到期");
  check("到期后通知轮询收到跟进提醒（带备注与对话号）",
    dueNotifs.length === 1
    && dueNotifs[0].body.includes("到期回访429")
    && dueNotifs[0].conversationId === vs.id,
    JSON.stringify(notifs1.items));
  await action("markNotificationsRead", { ...S, ids: [] });
  const notifs2 = dataOf(await action("listNotifications", S));
  const mineDue = dataOf(await action("listMyReminders", S));
  check("重复轮询不重复发通知、清单标已到期",
    !(notifs2.items ?? []).some((n) => n.title === "跟进提醒到期")
    && mineDue.dueCount === 1 && mineDue.items?.[0]?.due === true,
    JSON.stringify({ notifs2: notifs2.items, mineDue }));
  await action("setConversationReminder",
    { ...S, conversationId: vs.id,
      remindAt: new Date(Date.now() + 1200).toISOString(), note: "改期再到期429" });
  await sleep(1600);
  const notifs3 = dataOf(await action("listNotifications", S));
  check("改期后重新到期再通知一条",
    (notifs3.items ?? []).filter((n) => n.title === "跟进提醒到期").length === 1
    && (notifs3.items ?? []).some((n) => n.body.includes("改期再到期429")),
    JSON.stringify(notifs3.items));

  // G：标完成清清单、重复完成拒绝、完成后可再设新提醒
  const done1 = await action("completeConversationReminder", { ...S, id: r1.id });
  const done2 = await action("completeConversationReminder", { ...S, id: r1.id });
  const mineAfterDone = dataOf(await action("listMyReminders", S));
  const set3 = dataOf(await action("setConversationReminder",
    { ...S, conversationId: vs.id, remindAt: tomorrow, note: "新一轮回访429" })).reminder ?? {};
  check("完成清清单、重复完成拒绝、完成后可再设",
    done1.status === 200 && errOf(done2).includes("已完成")
    && mineAfterDone.total === 0 && set3.id > r1.id,
    JSON.stringify({ done2: done2.body, mineAfterDone, set3 }));

  // H：改名连带提醒、移除成员删提醒（同名新账号不继承）
  const agentSet2 = dataOf(await action("setConversationReminder",
    { ...A, conversationId: vs.id, remindAt: tomorrow, note: "改名前提醒429" })).reminder ?? {};
  const accounts = dataOf(await action("listAccounts", S)).items ?? [];
  const agentRow = accounts.find((a) => a.name === "客服429");
  await action("updateAccount", { ...S, id: agentRow.id,
    name: "客服429新名", role: "agent" });
  const agentMineRenamed = dataOf(await action("listMyReminders", A));
  check("改名后本人提醒不丢",
    agentMineRenamed.total === 1
    && agentMineRenamed.items?.[0]?.id === agentSet2.id,
    JSON.stringify(agentMineRenamed));
  await action("deleteAccount", { ...S, id: agentRow.id });
  await action("createAccount", { ...S, account: "agent429b@example.com",
    name: "客服429新名", role: "agent", password: "InitPass429!" });
  const agentTok2 = await loginAs("agent429b@example.com", "InitPass429!");
  const agentMineNew = dataOf(await action("listMyReminders",
    { sessionToken: agentTok2 }));
  check("移除成员删提醒、同名新账号不继承前任提醒",
    agentMineNew.total === 0, JSON.stringify(agentMineNew));

  // I：演示会话拒绝设提醒，不产生真实通知
  await action("loadDemo", S);
  const demoConv = (dataOf(await action("listConversations",
    { ...S, bucket: "all", includeDemo: true })).conversations ?? [])
    .find((c) => c.isDemo);
  const demoSet = demoConv ? await action("setConversationReminder",
    { ...S, conversationId: demoConv.id, remindAt: tomorrow, note: "演示429" }) : null;
  check("演示会话拒绝设跟进提醒",
    Boolean(demoConv) && errOf(demoSet).includes("演示会话不能设跟进提醒"),
    JSON.stringify(demoSet?.body));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
