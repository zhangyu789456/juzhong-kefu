// v4.4.1 回归：客服定时发送（非工作时间先写好、到点
// 自动送达访客）。改前实测（v4.4.0 本地服务）：客服
// 接待中会话调 scheduleMessage/listScheduledMessages
// 均 400 未知接口，工作台输入区无定时入口。现当前
// 接待客服可约未来时刻自动送达，到期发不出标 failed
// 并通知作者，绝不静默丢弃。
// 运行前先 build。
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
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
check("package.json 版本 4.4.1", JSON.parse(read("package.json")).version === "4.4.1");
check("update-core CURRENT_VERSION 4.4.1",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.4.1"'));
const site = read("website/index.html");
check("官网 v4.4.1 与 v4.4<em>.1</em> 且无旧版、含定时发送说明",
  site.includes("v4.4.1") && site.includes("v4.4<em>.1</em>")
  && !site.includes("v4.4.0") && site.includes("客服定时发送"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.4.1、迁移至 0058",
  readme.includes("当前版本：**v4.4.1**")
  && readme.includes("## v4.4.1 发布说明")
  && readme.includes("drizzle/0001–0058"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.4.1",
  actions.indexOf('version: "4.4.1"') > 0
  && actions.indexOf('version: "4.4.1"') < actions.indexOf('version: "4.4.0"'));
check("AGENTS.md v4.4.1 口径行",
  read("AGENTS.md").includes("（v4.4.1）：客服定时发送唯一口径"));
check("迁移 0058 双份同步",
  existsSync(join(root, "drizzle/0058_scheduled_messages.sql"))
  && existsSync(join(root, "migrations/0058_scheduled_messages.sql"))
  && read("drizzle/0058_scheduled_messages.sql")
    === read("migrations/0058_scheduled_messages.sql"));
check("服务端定时发送三动作与投递扫描接线",
  actions.includes("scheduleMessage: defineAction")
  && actions.includes("listScheduledMessages: defineAction")
  && actions.includes("cancelScheduledMessage: defineAction")
  && actions.includes("async function dispatchDueScheduledMessages")
  && actions.includes("await dispatchDueScheduledMessages(ctx);")
  && actions.includes("await dispatchDueScheduledMessages(ctx, args.id)"));
const app = read("client/src/App.tsx");
check("前端定时发送按钮+弹窗+待发清单",
  app.includes("定时发送</button>")
  && app.includes('aria-label="定时发送"')
  && app.includes('aria-label="定时消息清单"')
  && app.includes("确认坚持定时发送"));
check("runner 审计登记定时发送",
  read("server/src/runner.ts").includes('scheduleMessage: "创建定时发送"'));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v441-"));
const port = 44441 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
  }
  return l.sessionToken;
}
const inMs = (ms) => new Date(Date.now() + ms).toISOString();
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass441!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.4.1", health?.version === "4.4.1", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass441!", "NewPass441!");
  const S = { sessionToken: admin };
  await action("createAccount", { ...S, account: "a441@example.com",
    name: "客服甲441", role: "agent", password: "AgentInit441!" });
  await action("createAccount", { ...S, account: "b441@example.com",
    name: "客服乙441", role: "agent", password: "AgentInit441!" });
  const A = { sessionToken: await loginAs("a441@example.com", "AgentInit441!", "AgentPass441!") };
  const B = { sessionToken: await loginAs("b441@example.com", "AgentInit441!", "AgentPass441!") };

  const newConv = async (name, contact) => {
    const v = dataOf(await action("visitorStart", {
      visitorName: name, contact, channel: "网站",
      message: "我的订单明天能发货吗441" }));
    await action("agentSend", { ...A, conversationId: v.id,
      body: "您好，我先帮您确认仓库排期441" });
    return v;
  };
  const listSched = async (tok, convId) =>
    dataOf(await action("listScheduledMessages", { ...tok, conversationId: convId })).items ?? [];
  const noticesOf = async (tok) =>
    dataOf(await action("listNotifications", tok)).items ?? [];
  const backdate = (id) => {
    const db = new Database(join(work, "data", "juzhong.db"));
    db.query("UPDATE scheduled_messages SET send_at = ? WHERE id = ?")
      .run(Date.now() - 60000, id);
    db.close();
  };

  // 创建校验与权限隔离
  const v1 = await newConv("访客一441", "v1-441@example.com");
  const byOther = await action("scheduleMessage", { ...B, conversationId: v1.id,
    body: "乙越权定时441", sendAt: inMs(3600e3) });
  check("非当前接待客服不能定时发送", byOther.status >= 400,
    JSON.stringify(byOther.body).slice(0, 200));
  const past = await action("scheduleMessage", { ...A, conversationId: v1.id,
    body: "过去时间441", sendAt: inMs(-3600e3) });
  check("过去时间拒绝", past.status >= 400, JSON.stringify(past.body).slice(0, 200));
  const tooFar = await action("scheduleMessage", { ...A, conversationId: v1.id,
    body: "太久441", sendAt: inMs(8 * 86400e3) });
  check("超过 7 天拒绝", tooFar.status >= 400, JSON.stringify(tooFar.body).slice(0, 200));
  const made = dataOf(await action("scheduleMessage", { ...A, conversationId: v1.id,
    body: "您好，仓库已确认，您的订单今天发出441", sendAt: inMs(3600e3) }));
  check("当前接待客服定时发送创建成功",
    made.ok === true && made.scheduled?.status === "pending",
    JSON.stringify(made).slice(0, 200));
  check("列表隔离：作者可见、他人不可见、管理员可见",
    (await listSched(A, v1.id)).length === 1
    && (await listSched(B, v1.id)).length === 0
    && (await listSched(S, v1.id)).length === 1);
  const visitorView = dataOf(await action("getConversation",
    { id: v1.id, visitorToken: v1.visitorToken }));
  check("访客看不到待发内容",
    !(visitorView.messages ?? []).some((m) => m.body.includes("今天发出441")));
  const cancelByOther = await action("cancelScheduledMessage",
    { ...B, id: made.scheduled.id, conversationId: v1.id });
  check("他人不能取消", cancelByOther.status >= 400,
    JSON.stringify(cancelByOther.body).slice(0, 200));
  check("作者取消成功、重复取消拒绝",
    (await action("cancelScheduledMessage",
      { ...A, id: made.scheduled.id, conversationId: v1.id })).status === 200
    && (await action("cancelScheduledMessage",
      { ...A, id: made.scheduled.id, conversationId: v1.id })).status >= 400);

  // 到期投递：访客轮询详情触发，客服离线照样送达且不重复
  const made2 = dataOf(await action("scheduleMessage", { ...A, conversationId: v1.id,
    body: "您好，仓库已确认，您的订单今天发出441", sendAt: inMs(3600e3) }));
  backdate(made2.scheduled.id);
  const afterDue = dataOf(await action("getConversation",
    { id: v1.id, visitorToken: v1.visitorToken }));
  const delivered = (afterDue.messages ?? [])
    .filter((m) => m.body.includes("今天发出441"));
  check("到期后访客轮询触发投递、访客收到定时消息",
    delivered.length === 1 && delivered[0].sender === "agent",
    JSON.stringify(afterDue.messages?.map((m) => m.body)).slice(0, 300));
  const again = dataOf(await action("getConversation",
    { id: v1.id, visitorToken: v1.visitorToken }));
  check("重复轮询不重复发送",
    (again.messages ?? []).filter((m) => m.body.includes("今天发出441")).length === 1
    && (await listSched(A, v1.id)).find((m) => m.id === made2.scheduled.id)?.status === "sent");
  check("作者收到已发送站内通知",
    (await noticesOf(A)).some((n) => n.title === "定时消息已发送"));

  // 到期会话已结束：标 failed + 通知作者 + 访客收不到
  const v2 = await newConv("访客二441", "v2-441@example.com");
  const made3 = dataOf(await action("scheduleMessage", { ...A, conversationId: v2.id,
    body: "已结束不应发出441", sendAt: inMs(3600e3) }));
  await action("updateConversation", { ...A, id: v2.id, status: "closed" });
  backdate(made3.scheduled.id);
  await action("listConversations", S);
  const failed3 = (await listSched(A, v2.id))
    .find((m) => m.id === made3.scheduled.id);
  check("到期会话已结束标未发出并写明原因",
    failed3?.status === "failed" && failed3.failReason.includes("已结束"),
    JSON.stringify(failed3));
  check("未发出通知作者、访客收不到该消息",
    (await noticesOf(A)).some((n) => n.title === "定时消息未能发出"
      && n.body.includes("已结束"))
    && !(dataOf(await action("getConversation",
      { id: v2.id, visitorToken: v2.visitorToken })).messages ?? [])
      .some((m) => m.body.includes("已结束不应发出441")));

  // 到期已被他人接待：不抢发
  const v3 = await newConv("访客三441", "v3-441@example.com");
  const made4 = dataOf(await action("scheduleMessage", { ...A, conversationId: v3.id,
    body: "他人接待不应发出441", sendAt: inMs(3600e3) }));
  await action("updateConversation", { ...S, id: v3.id,
    assignee: "客服乙441", intent: "transfer" });
  backdate(made4.scheduled.id);
  const failed4 = (await listSched(S, v3.id))
    .find((m) => m.id === made4.scheduled.id);
  check("到期已被他人接待标未发出不抢发",
    failed4?.status === "failed" && failed4.failReason.includes("客服乙441"),
    JSON.stringify(failed4));

  // 敏感词：创建先确认、确认后到期发出；期间新增词到期复检拦截
  const word1 = dataOf(await action("saveSensitiveWord",
    { ...S, word: "违禁词441" }));
  const needConfirm = dataOf(await action("scheduleMessage",
    { ...A, conversationId: v1.id, body: "含违禁词441的内容", sendAt: inMs(3600e3) }));
  check("命中敏感词未确认不保存、回 needConfirm",
    needConfirm.ok === false && needConfirm.needConfirm === true
    && needConfirm.hits.includes("违禁词441"),
    JSON.stringify(needConfirm));
  const confirmed = dataOf(await action("scheduleMessage",
    { ...A, conversationId: v1.id, body: "含违禁词441的内容",
      sendAt: inMs(3600e3), confirmSensitive: true }));
  check("确认坚持后保存成功", confirmed.ok === true);
  backdate(confirmed.scheduled.id);
  await action("listScheduledMessages", { ...A, conversationId: v1.id });
  check("已确认敏感词到期照常发出",
    (await listSched(A, v1.id))
      .find((m) => m.id === confirmed.scheduled.id)?.status === "sent");
  const clean = dataOf(await action("scheduleMessage",
    { ...A, conversationId: v1.id, body: "含新词441的内容", sendAt: inMs(3600e3) }));
  const word2 = dataOf(await action("saveSensitiveWord",
    { ...S, word: "新词441" }));
  backdate(clean.scheduled.id);
  await action("listScheduledMessages", { ...A, conversationId: v1.id });
  const failedClean = (await listSched(A, v1.id))
    .find((m) => m.id === clean.scheduled.id);
  check("期间新增敏感词到期复检拦截未发出",
    failedClean?.status === "failed"
    && failedClean.failReason.includes("敏感词"),
    JSON.stringify(failedClean));
  await action("deleteSensitiveWord", { ...S, id: word1.id });
  await action("deleteSensitiveWord", { ...S, id: word2.id });

  // 停用成员取消待发并留痕
  const v4 = await newConv("访客四441", "v4-441@example.com");
  const made5 = dataOf(await action("scheduleMessage", { ...A, conversationId: v4.id,
    body: "停用应取消441", sendAt: inMs(3600e3) }));
  const accounts = dataOf(await action("listAccounts", S)).items ?? [];
  const accA = accounts.find((a) => a.account === "a441@example.com"
    || a.email === "a441@example.com" || a.name === "客服甲441");
  await action("setAccountEnabled", { ...S, id: accA.id, enabled: false });
  const cancelled5 = (await listSched(S, v4.id))
    .find((m) => m.id === made5.scheduled.id);
  check("停用成员取消其待发定时消息并写明原因",
    cancelled5?.status === "cancelled"
    && cancelled5.failReason.includes("停用"),
    JSON.stringify(cancelled5));
  await action("setAccountEnabled", { ...S, id: accA.id, enabled: true });

  // 审计：创建/取消留痕且不记正文
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "定时发送" }));
  check("创建/取消定时发送进操作审计且不含正文",
    (audit.items ?? []).some((i) => i.actionLabel === "创建定时发送")
    && (audit.items ?? []).some((i) => i.actionLabel === "取消定时发送")
    && !(audit.items ?? []).some((i) => JSON.stringify(i).includes("今天发出441")),
    JSON.stringify(audit.items?.slice(0, 3)).slice(0, 300));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
