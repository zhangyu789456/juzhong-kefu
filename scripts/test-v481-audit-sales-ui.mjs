// v4.8.1 回归：久未回复升级提醒（接待中/等待中
// 访客久未获回复先提醒接待客服、3 倍阈值升级
// 管理员）。改前实测（v4.8.0 本地服务）：接待中
// 会话待回复 3600 秒，接待客服与管理员站内通知
// 均为 0，会话无 unansweredAlertStage，设置保存
// unansweredAlertMinutes 被静默丢弃回读 undefined。
// 现唯一口径 scanUnansweredAlerts + 认领键锚定首封
// 未回复访客消息，迁移 0094。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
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
check("package.json 版本 4.8.1",
  JSON.parse(read("package.json")).version === "4.8.1");
check("update-core CURRENT_VERSION 4.8.1",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.8.1"'));
const site = read("website/index.html");
check("官网 v4.8.1 与 v4.8<em>.1</em> 且无旧版、含久未回复功能行",
  site.includes("v4.8.1") && site.includes("v4.8<em>.1</em>")
  && !site.includes("4.8.0") && site.includes("久未回复升级提醒"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.8.1、迁移至 0094",
  readme.includes("当前版本：**v4.8.1**")
  && readme.includes("## v4.8.1 发布说明")
  && readme.includes("0094_unanswered_alert.sql")
  && readme.includes("`drizzle/0001–0094`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.8.1",
  actions.indexOf('version: "4.8.1"') > 0
  && actions.indexOf('version: "4.8.1"')
    < actions.indexOf('version: "4.8.0"'));
check("AGENTS.md v4.8.1 口径行",
  read("AGENTS.md").includes("（v4.8.1）：久未回复升级提醒唯一口径"));
check("唯一口径接线（scanUnansweredAlerts/阈值/认领键/阶段下发）",
  actions.includes("async function scanUnansweredAlerts")
  && actions.includes("unansweredAlertMinutes: z.number().int().min(0).max(1440).default(0)")
  && actions.includes("unansweredAlertStage")
  && read("server/src/schema.ts").includes("unanswered_alert_key"));
check("迁移 0094 双份一致",
  existsSync(join(root, "drizzle/0094_unanswered_alert.sql"))
  && read("drizzle/0094_unanswered_alert.sql")
    === read("migrations/0094_unanswered_alert.sql"));
check("开放 API 带阶段不下发认领键",
  read("server/src/runner.ts").includes("unansweredAlertStage")
  && read("server/src/runner.ts").includes("unansweredAlertKey: undefined"));
const app = read("client/src/App.tsx");
check("前端设置字段与提醒胶囊",
  app.includes("久未回复提醒（分钟）")
  && app.includes("久未回复已升级管理员")
  && app.includes("unansweredAlertMinutes"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v481-"));
const dataDir = join(work, "data");
const port = 48160 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 300);
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword,
      confirmPassword: newPassword });
  }
  return l.sessionToken;
}
function dbRun(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { db.query(sql).run(...params); } finally { db.close(); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 扫描节流 3 秒：触发新一轮扫描前等节流窗口过
const waitScan = () => sleep(3300);

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit481!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_PER_MIN: "10000",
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
  check("/health 版本 4.8.1", health?.version === "4.8.1",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit481!",
    "AdminPass481!") };
  await action("createAccount", { ...S,
    account: "agent1-481@example.com", name: "客服甲481",
    role: "agent", password: "Agent1Init481!" });
  await action("createAccount", { ...S,
    account: "agent2-481@example.com", name: "客服乙481",
    role: "agent", password: "Agent2Init481!" });
  const A1 = { sessionToken: await loginAs("agent1-481@example.com",
    "Agent1Init481!", "Agent1Pass481!") };
  const A2 = { sessionToken: await loginAs("agent2-481@example.com",
    "Agent2Init481!", "Agent2Pass481!") };
  const getSettings = async () =>
    dataOf(await action("getSettings", S)).settings;
  const savePatch = async (patch) => {
    const cur = await getSettings();
    return action("saveSettings",
      { ...S, settings: { ...cur, ...patch } });
  };
  const noticesOf = async (who) =>
    dataOf(await action("listNotifications", who)).items ?? [];
  const clearNotices = async () => {
    await action("markNotificationsRead", { ...S });
    await action("markNotificationsRead", { ...A1 });
    await action("markNotificationsRead", { ...A2 });
  };
  const backdateVisitor = (convId, minutes, like) => {
    const old = Date.now() - minutes * 60000;
    if (like) {
      dbRun("UPDATE messages SET created_at = ? WHERE conversation_id = ?"
        + " AND sender = 'visitor' AND body LIKE ?",
        old, convId, `%${like}%`);
    } else {
      dbRun("UPDATE messages SET created_at = ? WHERE conversation_id = ?"
        + " AND sender = 'visitor'", old, convId);
    }
    dbRun("UPDATE conversations SET updated_at = ? WHERE id = ?",
      old, convId);
  };

  check("久未回复提醒默认关闭（0）",
    (await getSettings()).unansweredAlertMinutes === 0);
  const badSave = await savePatch({ unansweredAlertMinutes: 1441 });
  check("阈值超 1440 保存拒绝", badSave.status >= 400, errOf(badSave));
  const okSave = await savePatch({ unansweredAlertMinutes: 10 });
  check("阈值 10 分钟保存回读",
    okSave.status === 200
    && (await getSettings()).unansweredAlertMinutes === 10,
    errOf(okSave));

  // A：接待中达阈值先提醒接待客服，管理员不收
  const vis = dataOf(await action("visitorStart",
    { visitorName: "久等访客481", contact: "wait481@example.com" }));
  await action("visitorSend", { conversationId: vis.id,
    visitorToken: vis.visitorToken, body: "转人工客服" });
  await action("agentSend", { ...A1, conversationId: vis.id,
    body: "您好，我来帮您看" });
  await action("visitorSend", { conversationId: vis.id,
    visitorToken: vis.visitorToken, body: "订单到底发了没有481" });
  backdateVisitor(vis.id, 11, "订单到底");
  await clearNotices();
  await waitScan();
  const nA1 = await noticesOf(A1);
  check("接待中达阈值提醒接待客服（第一段）",
    nA1.some((n) => n.title === "访客久未获回复"
      && n.conversationId === vis.id
      && !n.body.includes("订单到底发了没有481")
      && !n.body.includes("wait481@example.com")),
    JSON.stringify(nA1.map((n) => n.title)));
  const nS1 = await noticesOf(S);
  check("第一段不提醒管理员",
    !nS1.some((n) => n.title.includes("久未获回复")),
    JSON.stringify(nS1.map((n) => n.title)));
  const detail1 = dataOf(await action("getConversation",
    { ...S, id: vis.id })).conversation;
  check("详情下发提醒阶段 1",
    detail1?.unansweredAlertStage === 1
    && detail1?.awaitingReply === true,
    JSON.stringify(detail1?.unansweredAlertStage));
  const visitorDetail = dataOf(await action("getConversation",
    { id: vis.id, visitorToken: vis.visitorToken })).conversation;
  check("访客模式提醒阶段恒 0",
    visitorDetail?.unansweredAlertStage === 0,
    JSON.stringify(visitorDetail?.unansweredAlertStage));
  await clearNotices();
  await waitScan();
  const nA1b = await noticesOf(A1);
  check("同一轮第一段不重复提醒",
    !nA1b.some((n) => n.title.includes("久未获回复")),
    JSON.stringify(nA1b.map((n) => n.title)));

  // B：达 3 倍升级管理员+接待客服
  backdateVisitor(vis.id, 31, "订单到底");
  await clearNotices();
  await waitScan();
  const nS2 = await noticesOf(S);
  check("达 3 倍阈值升级提醒管理员",
    nS2.some((n) => n.title === "访客久未获回复（已升级）"
      && n.conversationId === vis.id),
    JSON.stringify(nS2.map((n) => n.title)));
  const nA2 = await noticesOf(A1);
  check("升级同时提醒接待客服",
    nA2.some((n) => n.title === "访客久未获回复（已升级）"),
    JSON.stringify(nA2.map((n) => n.title)));
  const list1 = dataOf(await action("listConversations", { ...S }));
  const row1 = (list1.conversations ?? []).find((c) => c.id === vis.id);
  check("列表行下发提醒阶段 2", row1?.unansweredAlertStage === 2,
    JSON.stringify(row1?.unansweredAlertStage));
  await clearNotices();
  await waitScan();
  const nS2b = await noticesOf(S);
  check("升级不重复提醒",
    !nS2b.some((n) => n.title.includes("久未获回复")),
    JSON.stringify(nS2b.map((n) => n.title)));

  // C：回复后新一轮重新计时（阶段回 1，不误报旧升级）
  await action("agentSend", { ...A1, conversationId: vis.id,
    body: "已查到，正在派送" });
  await action("visitorSend", { conversationId: vis.id,
    visitorToken: vis.visitorToken, body: "那大概几点到481" });
  backdateVisitor(vis.id, 11, "几点到");
  await clearNotices();
  await waitScan();
  const nA3 = await noticesOf(A1);
  check("新一轮待回复重新提醒第一段",
    nA3.some((n) => n.title === "访客久未获回复"),
    JSON.stringify(nA3.map((n) => n.title)));
  const detail3 = dataOf(await action("getConversation",
    { ...S, id: vis.id })).conversation;
  check("新一轮阶段为 1 不误报旧升级",
    detail3?.unansweredAlertStage === 1,
    JSON.stringify(detail3?.unansweredAlertStage));

  // D：等待中无接待人提醒管理员
  const vis2 = dataOf(await action("visitorStart",
    { visitorName: "等待访客481", contact: "wait2-481@example.com" }));
  dbRun("UPDATE conversations SET status = 'waiting', assignee = '',"
    + " handled_at = NULL WHERE id = ?", vis2.id);
  await action("visitorSend", { conversationId: vis2.id,
    visitorToken: vis2.visitorToken, body: "有人吗481" });
  dbRun("UPDATE conversations SET status = 'waiting', assignee = '',"
    + " handled_at = NULL WHERE id = ?", vis2.id);
  backdateVisitor(vis2.id, 11, "有人吗");
  await clearNotices();
  await waitScan();
  const nS4 = await noticesOf(S);
  check("等待中无接待人提醒管理员",
    nS4.some((n) => n.title === "访客久未获回复"
      && n.conversationId === vis2.id),
    JSON.stringify(nS4.map((n) => n.title)));

  // E：演示会话不提醒
  const vis3 = dataOf(await action("visitorStart",
    { visitorName: "演示访客481", contact: "demo481@example.com" }));
  await action("visitorSend", { conversationId: vis3.id,
    visitorToken: vis3.visitorToken, body: "演示问题481" });
  await action("agentSend", { ...A1, conversationId: vis3.id,
    body: "演示回复" });
  await action("visitorSend", { conversationId: vis3.id,
    visitorToken: vis3.visitorToken, body: "演示追问481" });
  dbRun("UPDATE conversations SET is_demo = 1 WHERE id = ?", vis3.id);
  backdateVisitor(vis3.id, 60, "演示追问");
  await clearNotices();
  await waitScan();
  const nA5 = await noticesOf(A1);
  const nS5 = await noticesOf(S);
  check("演示会话不产生久未回复提醒",
    ![...nA5, ...nS5].some((n) => n.conversationId === vis3.id
      && n.title.includes("久未获回复")),
    JSON.stringify([...nA5, ...nS5].map((n) => n.title)));

  // F：关闭阈值不提醒；重开后已超 3 倍只发升级一条
  const vis4 = dataOf(await action("visitorStart",
    { visitorName: "直达升级481", contact: "esc481@example.com" }));
  await action("visitorSend", { conversationId: vis4.id,
    visitorToken: vis4.visitorToken, body: "转人工" });
  await action("agentSend", { ...A1, conversationId: vis4.id,
    body: "您好" });
  await action("visitorSend", { conversationId: vis4.id,
    visitorToken: vis4.visitorToken, body: "还没解决481" });
  backdateVisitor(vis4.id, 60, "还没解决");
  await savePatch({ unansweredAlertMinutes: 0 });
  await clearNotices();
  await waitScan();
  const nA6 = await noticesOf(A1);
  check("阈值关闭时不提醒",
    !nA6.some((n) => n.conversationId === vis4.id
      && n.title.includes("久未获回复")),
    JSON.stringify(nA6.map((n) => n.title)));
  await savePatch({ unansweredAlertMinutes: 10 });
  await clearNotices();
  await waitScan();
  const nA7 = (await noticesOf(A1))
    .filter((n) => n.conversationId === vis4.id);
  check("首次扫描已超 3 倍只发升级一条",
    nA7.length === 1
    && nA7[0].title === "访客久未获回复（已升级）",
    JSON.stringify(nA7.map((n) => n.title)));

  // G：接待人请假改发代班人
  const vis5 = dataOf(await action("visitorStart",
    { visitorName: "代班访客481", contact: "delegate481@example.com" }));
  await action("visitorSend", { conversationId: vis5.id,
    visitorToken: vis5.visitorToken, body: "转人工" });
  await action("agentSend", { ...A1, conversationId: vis5.id,
    body: "您好" });
  await action("visitorSend", { conversationId: vis5.id,
    visitorToken: vis5.visitorToken, body: "代班问题481" });
  backdateVisitor(vis5.id, 11, "代班问题");
  const now = Date.now();
  const leave = await action("saveAgentLeave", { ...A1,
    startsAt: new Date(now - 3600000).toISOString(),
    endsAt: new Date(now + 86400000).toISOString(),
    delegateName: "客服乙481", reason: "年假481" });
  check("登记请假成功（代班场景前置）", leave.status === 200,
    errOf(leave));
  await clearNotices();
  await waitScan();
  const nDelegate = await noticesOf(A2);
  check("接待人请假时提醒改发代班人",
    nDelegate.some((n) => n.title === "访客久未获回复"
      && n.conversationId === vis5.id),
    JSON.stringify(nDelegate.map((n) => n.title)));
  const nLeaveAgent = await noticesOf(A1);
  check("请假接待人不收第一段提醒",
    !nLeaveAgent.some((n) => n.conversationId === vis5.id
      && n.title.includes("久未获回复")),
    JSON.stringify(nLeaveAgent.map((n) => n.title)));

  // H：CSV 阶段列 + 开放 API 阶段 + 迁移包 + 旧客户端保留
  const csv = dataOf(await action("exportConversationsCsv",
    { ...S })).csv ?? "";
  check("对话 CSV 带久未回复提醒阶段列",
    csv.includes("久未回复提醒阶段")
    && csv.includes("已升级提醒管理员"),
    csv.slice(0, 200));
  const created = dataOf(await action("createApiKey", { ...S,
    name: "同步481", scopes: ["conversations:read"],
    expiresInDays: 90 }));
  const openRes = await fetch(`${base}/open-api/v1/conversations`,
    { headers: { "x-api-key": created.apiKey ?? "" } });
  const openBody = await openRes.json().catch(() => ({}));
  const openRow = (openBody.items ?? []).find((c) => c.id === vis4.id);
  check("开放 API 会话带提醒阶段 2 且不下发认领键",
    openRes.status === 200 && openRow?.unansweredAlertStage === 2
    && !("unansweredAlertKey" in (openRow ?? {})),
    JSON.stringify(openRow).slice(0, 300));
  const bundle = dataOf(await action("exportSettingsBundle",
    { ...S }));
  check("设置迁移包含久未回复阈值",
    JSON.stringify(bundle).includes("unansweredAlertMinutes"),
    JSON.stringify(bundle).slice(0, 200));
  const cur = await getSettings();
  const { unansweredAlertMinutes: _drop, ...legacy } = cur;
  const legacySave = await action("saveSettings",
    { ...S, settings: legacy });
  check("旧客户端不带阈值保存保留原值",
    legacySave.status === 200
    && (await getSettings()).unansweredAlertMinutes === 10,
    errOf(legacySave));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
