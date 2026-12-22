// v4.9.7 回归：同事私聊（坐席间点对点内部消息）。
// 改前实测（v4.9.6 本地服务）：sendStaffMessage/
// listStaffThreads/listStaffMessages 均回 400
// 未知接口，同事间无点对点入口。现三动作唯一
// 口径（迁移 0109）。运行前先 build。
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

// ---- 静态断言 ----
check("package.json 版本 4.9.7",
  JSON.parse(read("package.json")).version === "4.9.7");
check("update-core CURRENT_VERSION 4.9.7",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.7"'));
const site = read("website/index.html");
check("官网 v4.9.7 与 v4.9<em>.7</em> 且无旧版、含同事私聊功能行",
  site.includes("v4.9.7") && site.includes("v4.9<em>.7</em>")
  && !site.includes("4.9.6")
  && site.includes("同事私聊"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.7、迁移至 0109",
  readme.includes("当前版本：**v4.9.7**")
  && readme.includes("## v4.9.7 发布说明")
  && readme.includes("0109_staff_messages.sql")
  && readme.includes("`drizzle/0001–0109`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.7",
  actions.indexOf('version: "4.9.7"') > 0
  && actions.indexOf('version: "4.9.7"')
    < actions.indexOf('version: "4.9.6"'));
check("AGENTS.md v4.9.7 口径行",
  read("AGENTS.md")
    .includes("（v4.9.7）：同事私聊唯一口径"));
check("唯一口径接线（三动作/审计标签/只读清单/改名连带）",
  actions.includes("sendStaffMessage: defineAction")
  && actions.includes("listStaffThreads: defineAction")
  && actions.includes("listStaffMessages: defineAction")
  && actions.includes("schema.staffMessages).set({ senderName: newName })")
  && actions.includes("schema.staffMessages).set({ recipientName: newName })")
  && read("server/src/runner.ts")
    .includes('sendStaffMessage: "发送同事私聊"')
  && read("server/src/runner.ts").includes('"listStaffThreads"'));
check("迁移 0109 双份同名同内容",
  existsSync(join(root, "drizzle/0109_staff_messages.sql"))
  && read("drizzle/0109_staff_messages.sql")
    === read("migrations/0109_staff_messages.sql")
  && read("drizzle/0109_staff_messages.sql")
    .includes("CREATE TABLE IF NOT EXISTS staff_messages"));
const app = read("client/src/App.tsx");
check("前端同事私聊入口（卡片/名单/发送/未读角标）",
  app.includes("api.sendStaffMessage")
  && app.includes("api.listStaffThreads")
  && app.includes("api.listStaffMessages")
  && app.includes("同事私聊") && app.includes("发送私聊"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v497-"));
const dataDir = join(work, "data");
const port = 49760 + Math.floor(Math.random() * 200);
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
const errOf = (r) => String(r.body?.error?.message
  ?? r.body?.error ?? JSON.stringify(r.body));
async function loginAs(account, pwd, newPwd) {
  const l = dataOf(await action("login",
    { account, [PW]: pwd }));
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
      INITIAL_ADMIN_PASSWORD: "TestInit497!",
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
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.9.7", health?.version === "4.9.7",
    JSON.stringify(health));
  const tAdmin = await loginAs("admin", "TestInit497!",
    "AdminPass497!");
  const S = { sessionToken: tAdmin };
  for (const [acct, name] of [
    ["a497@example.com", "客服甲497"],
    ["b497@example.com", "客服乙497"],
    ["c497@example.com", "客服丙497"]]) {
    await action("createAccount", { ...S, account: acct,
      name, role: "agent", [PW]: "AgentInit497!" });
  }
  const A = { sessionToken: await loginAs("a497@example.com",
    "AgentInit497!", "AgentPass497!") };
  const B = { sessionToken: await loginAs("b497@example.com",
    "AgentInit497!", "AgentPass497!") };
  const C = { sessionToken: await loginAs("c497@example.com",
    "AgentInit497!", "AgentPass497!") };
  const threads = async (tok) =>
    dataOf(await action("listStaffThreads", tok));
  const peerOf = (t, name) =>
    (t.peers ?? []).find((p) => p.name === name);

  // 1) 甲给乙发私聊：敏感号码打码、乙未读+通知提醒不带正文
  const sent1 = dataOf(await action("sendStaffMessage",
    { ...A, recipientName: "客服乙497",
      body: "乙，退款单你跟一下497，客户身份证110101199003077758" }));
  check("甲给乙发私聊成功、敏感号码打码、回消息编号",
    sent1.ok === true && sent1.staffMessageId > 0
    && sent1.message?.recipientName === "客服乙497"
    && !sent1.message?.body.includes("110101199003077758")
    && sent1.message?.body.includes("退款单你跟一下497"),
    JSON.stringify(sent1).slice(0, 400));
  const bThreads = await threads(B);
  check("乙清单见甲未读 1、最近一条与总数",
    bThreads.totalUnread === 1
    && peerOf(bThreads, "客服甲497")?.unread === 1
    && peerOf(bThreads, "客服甲497")?.lastBody
      .includes("退款单你跟一下497"),
    JSON.stringify(bThreads).slice(0, 400));
  const bNotices = dataOf(await action("listNotifications", B));
  check("乙收站内私聊提醒且不带正文",
    (bNotices.items ?? []).some((n) =>
      n.title.includes("给你发了同事私聊"))
    && !(bNotices.items ?? []).some((n) =>
      n.body.includes("退款单你跟一下497")),
    JSON.stringify(bNotices.items ?? []).slice(0, 400));

  // 2) 隐私：丙与管理员看不到甲乙私聊
  const cThreads = await threads(C);
  const sThreads = await threads(S);
  check("丙清单无甲乙私聊内容与未读",
    cThreads.totalUnread === 0
    && (cThreads.peers ?? []).every((p) =>
      p.unread === 0 && p.lastBody === ""),
    JSON.stringify(cThreads).slice(0, 400));
  check("管理员清单看不到他人私聊（不偷看）",
    sThreads.totalUnread === 0
    && (sThreads.peers ?? []).every((p) =>
      p.unread === 0 && p.lastBody === ""),
    JSON.stringify(sThreads).slice(0, 400));
  const adminView = dataOf(await action("listStaffMessages",
    { ...S, peerName: "客服甲497" }));
  check("管理员打开与甲的私聊只有本人参与的（空）",
    adminView.total === 0 && (adminView.items ?? []).length === 0,
    JSON.stringify(adminView).slice(0, 300));

  // 3) 乙打开即标已读、提醒清除；甲看到已读
  const bView = dataOf(await action("listStaffMessages",
    { ...B, peerName: "客服甲497" }));
  check("乙打开私聊标已读 1 条、记录正序可见",
    bView.markedRead === 1 && bView.total === 1
    && bView.items?.[0]?.mine === false
    && Boolean(bView.items?.[0]?.readAt),
    JSON.stringify(bView).slice(0, 400));
  const bNotices2 = dataOf(await action("listNotifications", B));
  check("打开私聊后站内提醒清除、未读归零",
    !(bNotices2.items ?? []).some((n) =>
      n.title.includes("给你发了同事私聊"))
    && (await threads(B)).totalUnread === 0);
  const aView = dataOf(await action("listStaffMessages",
    { ...A, peerName: "客服乙497" }));
  check("甲看到自己消息已读、重复打开不重复标记",
    aView.markedRead === 0
    && aView.items?.[0]?.mine === true
    && Boolean(aView.items?.[0]?.readAt),
    JSON.stringify(aView).slice(0, 300));

  // 4) 守卫：给自己/不存在/未登录拒绝
  const toSelf = await action("sendStaffMessage",
    { ...A, recipientName: "客服甲497", body: "给自己497" });
  const toGhost = await action("sendStaffMessage",
    { ...A, recipientName: "不存在497", body: "给幽灵497" });
  const noAuth = await action("sendStaffMessage",
    { sessionToken: "", recipientName: "客服乙497",
      body: "未登录497" });
  const noAuthList = await action("listStaffThreads",
    { sessionToken: "" });
  check("给自己/不存在同事/未登录均拒绝",
    errOf(toSelf).includes("不能给自己")
    && errOf(toGhost).includes("不存在")
    && noAuth.status >= 400 && noAuthList.status >= 400,
    errOf(toSelf) + errOf(toGhost) + errOf(noAuth));

  // 5) 敏感词 needConfirm 不发送、确认后发送；乙回复甲
  const word = dataOf(await action("saveSensitiveWord",
    { ...S, word: "违禁词497" }));
  const needConfirm = dataOf(await action("sendStaffMessage",
    { ...A, recipientName: "客服乙497",
      body: "含违禁词497的私聊" }));
  check("敏感词命中未确认不发送回 needConfirm",
    needConfirm.ok === false
    && needConfirm.needConfirm === true
    && needConfirm.hits.includes("违禁词497")
    && (await threads(B)).totalUnread === 0,
    JSON.stringify(needConfirm));
  const confirmed = dataOf(await action("sendStaffMessage",
    { ...A, recipientName: "客服乙497",
      body: "含违禁词497的私聊", confirmSensitive: true }));
  check("确认坚持后私聊发送",
    confirmed.ok === true && confirmed.staffMessageId > 0,
    JSON.stringify(confirmed).slice(0, 300));
  await action("deleteSensitiveWord", { ...S, id: word.id });
  await action("listStaffMessages",
    { ...B, peerName: "客服甲497" });
  const reply = dataOf(await action("sendStaffMessage",
    { ...B, recipientName: "客服甲497",
      body: "收到，我来跟497" }));
  const aThreads = await threads(A);
  check("乙回复甲、甲未读 1",
    reply.ok === true && aThreads.totalUnread === 1
    && peerOf(aThreads, "客服乙497")?.unread === 1,
    JSON.stringify(aThreads).slice(0, 300));

  // 6) 改名连带：甲改名后乙清单与记录认新名
  const accounts = dataOf(await action("listAccounts", S))
    .items ?? [];
  const aAcct = accounts.find((a) => a.name === "客服甲497");
  await action("updateAccount", { ...S, id: aAcct.id,
    name: "客服甲497新", role: "agent", phone: "",
    email: "a497@example.com" });
  const bThreads2 = await threads(B);
  const bView2 = dataOf(await action("listStaffMessages",
    { ...B, peerName: "客服甲497新" }));
  check("改名连带私聊收发人、历史认新名",
    Boolean(peerOf(bThreads2, "客服甲497新"))
    && !peerOf(bThreads2, "客服甲497")
    && (bView2.items ?? []).some((m) =>
      m.senderName === "客服甲497新"),
    JSON.stringify(bThreads2).slice(0, 400));

  // 7) 停用/移除：不可新发、历史保留
  const cAcct = accounts.find((a) => a.name === "客服丙497");
  await action("setAccountEnabled",
    { ...S, id: cAcct.id, enabled: false });
  const toDisabled = await action("sendStaffMessage",
    { ...A, recipientName: "客服丙497", body: "停用还发497" });
  check("停用同事不可接收新私聊",
    errOf(toDisabled).includes("已停用"), errOf(toDisabled));
  await action("setAccountEnabled",
    { ...S, id: cAcct.id, enabled: true });
  const toC = dataOf(await action("sendStaffMessage",
    { ...A, recipientName: "客服丙497",
      body: "丙，队列帮我看一下497" }));
  await action("setAccountEnabled",
    { ...S, id: cAcct.id, enabled: false });
  const aThreads2 = await threads(A);
  check("停用后清单明示已停用且历史最近一条保留",
    toC.ok === true
    && peerOf(aThreads2, "客服丙497")?.exists === true
    && peerOf(aThreads2, "客服丙497")?.enabled === false
    && peerOf(aThreads2, "客服丙497")?.lastBody
      .includes("队列帮我看一下497"),
    JSON.stringify(aThreads2).slice(0, 400));
  await action("deleteAccount", { ...S, id: cAcct.id });
  const aThreads3 = await threads(A);
  const toRemoved = await action("sendStaffMessage",
    { ...A, recipientName: "客服丙497", body: "移除还发497" });
  const aViewC = dataOf(await action("listStaffMessages",
    { ...A, peerName: "客服丙497" }));
  check("移除后清单明示已移除、不可新发、历史可看",
    peerOf(aThreads3, "客服丙497")?.exists === false
    && errOf(toRemoved).includes("不存在")
    && aViewC.total === 1
    && aViewC.peer?.exists === false,
    JSON.stringify(aThreads3).slice(0, 400) + errOf(toRemoved));

  // 8) 审计只记编号不记正文
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "发送同事私聊", outcome: "all" }));
  check("发送私聊进操作审计且不含正文",
    (audit.items ?? []).some((i) =>
      i.action === "sendStaffMessage")
    && !JSON.stringify(audit.items ?? [])
      .includes("退款单你跟一下497"),
    JSON.stringify(audit.items ?? []).slice(0, 400));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
