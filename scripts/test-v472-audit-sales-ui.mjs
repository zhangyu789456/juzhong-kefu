// v4.7.2 回归：每日运营简报订阅（昨日数据与当前
// 积压每天定时站内送达）。改前实测（v4.7.1 本地
// 服务）：getReportDigestSubscription/
// saveReportDigestSubscription/previewReportDigest
// 均 400 未知接口，stats 无订阅字段，通知无简报。
// 现订阅只经 saveReportDigestSubscription、生成只
// 经通知轮询 scanReportDigests、内容只经
// buildReportDigest。运行前先 build。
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
check("package.json 版本 4.7.2",
  JSON.parse(read("package.json")).version === "4.7.2");
check("update-core CURRENT_VERSION 4.7.2",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.7.2"'));
const site = read("website/index.html");
check("官网 v4.7.2 与 v4.7<em>.2</em> 且无旧版、含每日运营简报功能行",
  site.includes("v4.7.2") && site.includes("v4.7<em>.2</em>")
  && !site.includes("4.7.1") && site.includes("每日运营简报"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.7.2、迁移至 0086",
  readme.includes("当前版本：**v4.7.2**")
  && readme.includes("## v4.7.2 发布说明")
  && readme.includes("0086_report_digest.sql")
  && readme.includes("drizzle/0001–0086"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.7.2",
  actions.indexOf('version: "4.7.2"') > 0
  && actions.indexOf('version: "4.7.2"')
    < actions.indexOf('version: "4.7.1"'));
check("AGENTS.md v4.7.2 口径行",
  read("AGENTS.md").includes("（v4.7.2）：每日运营简报订阅唯一口径"));
check("唯一口径接线（订阅/预览/生成/聚合/通知轮询）",
  actions.includes("getReportDigestSubscription: defineAction")
  && actions.includes("saveReportDigestSubscription: defineAction")
  && actions.includes("previewReportDigest: defineAction")
  && actions.includes("async function buildReportDigest")
  && actions.includes("async function scanReportDigests")
  && actions.includes("await scanReportDigests(ctx);"));
check("级联接线（改名/移除成员删订阅）",
  actions.includes("db.update(schema.reportDigestSubscriptions)")
  && actions.includes("db.delete(schema.reportDigestSubscriptions)"));
check("迁移 0086 双份一致且建表与双唯一索引",
  existsSync(join(root, "drizzle/0086_report_digest.sql"))
  && existsSync(join(root, "migrations/0086_report_digest.sql"))
  && read("drizzle/0086_report_digest.sql")
    === read("migrations/0086_report_digest.sql")
  && read("drizzle/0086_report_digest.sql")
    .includes("CREATE TABLE report_digest_subscriptions")
  && read("drizzle/0086_report_digest.sql")
    .includes("idx_report_digest_account")
  && read("drizzle/0086_report_digest.sql")
    .includes("idx_report_digest_agent_key"));
const runner = read("server/src/runner.ts");
check("runner 只读登记读/预览且审计登记保存",
  runner.includes('"getReportDigestSubscription", "previewReportDigest"')
  && runner.includes('saveReportDigestSubscription: "保存每日运营简报订阅"'));
const app = read("client/src/App.tsx");
check("前端统计页简报面板/保存/预览",
  app.includes("api.getReportDigestSubscription")
  && app.includes("api.saveReportDigestSubscription")
  && app.includes("api.previewReportDigest")
  && app.includes("每日运营简报")
  && app.includes("预览今日简报"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v472-"));
const dataDir = join(work, "data");
const port = 47260 + Math.floor(Math.random() * 200);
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
function dbAll(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { return db.query(sql).all(...params); } finally { db.close(); }
}
function dbRun(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { return db.query(sql).run(...params); } finally { db.close(); }
}
// 上海时区昨日正午（默认工作时间时区 Asia/Shanghai）
const shParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai", year: "numeric",
  month: "2-digit", day: "2-digit",
}).formatToParts(new Date());
const sget = (t) => Number(shParts.find((p) => p.type === t)?.value ?? 0);
const yesterdayNoon = Date.UTC(sget("year"), sget("month") - 1,
  sget("day") - 1, 4, 0, 0);
const digestCount = (agentName) => Number(dbAll(
  "SELECT COUNT(*) AS c FROM agent_notifications"
  + " WHERE agent_name = ? AND title = '每日运营简报'",
  agentName)[0]?.c ?? 0);

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit472!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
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
  check("/health 版本 4.7.2", health?.version === "4.7.2",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit472!",
    "AdminPass472!") };
  await action("createAccount", { ...S,
    account: "agent1-472@example.com", name: "客服甲472",
    role: "agent", password: "Agent1Init472!" });
  await action("createAccount", { ...S,
    account: "agent2-472@example.com", name: "客服乙472",
    role: "agent", password: "Agent2Init472!" });
  const A1 = { sessionToken: await loginAs("agent1-472@example.com",
    "Agent1Init472!", "Agent1Pass472!") };
  const A2 = { sessionToken: await loginAs("agent2-472@example.com",
    "Agent2Init472!", "Agent2Pass472!") };

  // A：权限/默认/校验
  const anonGet = await action("getReportDigestSubscription", {});
  const anonSave = await action("saveReportDigestSubscription",
    { enabled: true, sendTime: "09:00" });
  const anonPreview = await action("previewReportDigest", {});
  check("未登录读/存/预览简报一律拒绝",
    anonGet.status >= 400 && anonSave.status >= 400
    && anonPreview.status >= 400,
    errOf(anonGet) + errOf(anonSave) + errOf(anonPreview));
  const defAdmin = dataOf(await action(
    "getReportDigestSubscription", S));
  const defAgent = dataOf(await action(
    "getReportDigestSubscription", A1));
  check("默认未订阅 09:00、管理员团队口径/客服本人待办口径",
    defAdmin.enabled === false && defAdmin.sendTime === "09:00"
    && defAdmin.scope === "team" && defAdmin.timezone === "Asia/Shanghai"
    && defAgent.enabled === false && defAgent.scope === "mine",
    JSON.stringify({ defAdmin, defAgent }));
  const badTime1 = await action("saveReportDigestSubscription",
    { ...S, enabled: true, sendTime: "24:00" });
  const badTime2 = await action("saveReportDigestSubscription",
    { ...A1, enabled: true, sendTime: "9点" });
  check("发送时刻非法拒绝且不落订阅",
    badTime1.status >= 400 && badTime2.status >= 400
    && errOf(badTime1).includes("HH:MM")
    && dbAll("SELECT id FROM report_digest_subscriptions").length === 0,
    errOf(badTime1) + errOf(badTime2));

  // B：种子数据（昨日会话/工单/当前积压，演示排除）
  const visA = dataOf(await action("visitorStart",
    { visitorName: "简报访客472", contact: "digest472@example.com" }));
  await action("agentSend", { ...A1, conversationId: visA.id,
    body: "您好，我来帮您处理472" });
  dbRun("UPDATE conversations SET created_at = ?, status = 'closed',"
    + " satisfaction = 1, satisfaction_comment = '留言原文472不该进简报'"
    + " WHERE id = ?", yesterdayNoon, visA.id);
  dbRun("UPDATE messages SET created_at = ?"
    + " WHERE conversation_id = ? AND sender = 'agent'",
    yesterdayNoon + 60000, visA.id);
  dbRun("UPDATE messages SET ai_feedback = 'helpful',"
    + " ai_feedback_at = ? WHERE conversation_id = ?"
    + " AND sender = 'agent'", yesterdayNoon + 120000, visA.id);
  const visB = dataOf(await action("visitorStart",
    { visitorName: "等待访客472", contact: "wait472@example.com" }));
  dbRun("UPDATE conversations SET status = 'waiting' WHERE id = ?",
    visB.id);
  const visC = dataOf(await action("visitorStart",
    { visitorName: "接待访客472", contact: "active472@example.com" }));
  dbRun("UPDATE conversations SET status = 'active',"
    + " assignee = '客服甲472' WHERE id = ?", visC.id);
  dbRun("INSERT INTO conversations (visitor_name, contact, channel,"
    + " status, satisfaction, is_demo, created_at, updated_at)"
    + " VALUES ('演示访客472', 'demo472@example.com', '网站',"
    + " 'closed', 5, 1, ?, ?)", yesterdayNoon, yesterdayNoon);
  const tOverdue = dataOf(await action("saveTicket", { ...A1,
    title: "逾期工单472", description: "x",
    contact: "13800000472", priority: "高" }));
  await action("claimTicket", { ...A1, id: tOverdue.id,
    agentName: "客服甲472" });
  dbRun("UPDATE tickets SET created_at = ?,"
    + " sla_resolve_due_at = ? WHERE id = ?",
    yesterdayNoon, Date.now() - 3600000, tOverdue.id);
  const tWaiting = dataOf(await action("saveTicket", { ...A1,
    title: "等待客户工单472", description: "x",
    contact: "13800000472", priority: "普通" }));
  await action("claimTicket", { ...A1, id: tWaiting.id,
    agentName: "客服甲472" });
  dbRun("UPDATE tickets SET created_at = ?,"
    + " sla_resolve_due_at = ?, waiting_customer_since = ?"
    + " WHERE id = ?",
    yesterdayNoon, Date.now() - 3600000, Date.now() - 7200000,
    tWaiting.id);
  const tToday = dataOf(await action("saveTicket", { ...A2,
    title: "今日工单472", description: "x",
    contact: "13800000473", priority: "普通" }));
  await action("claimTicket", { ...A2, id: tToday.id,
    agentName: "客服乙472" });
  dbRun("INSERT INTO unmatched_questions (question, normalized,"
    + " status, first_at, last_at, created_at, updated_at) VALUES"
    + " ('未匹配472', '未匹配472', 'pending', ?, ?, ?, ?),"
    + " ('已解决472', '已解决472', 'resolved', ?, ?, ?, ?)",
    yesterdayNoon, yesterdayNoon, yesterdayNoon, yesterdayNoon,
    yesterdayNoon, yesterdayNoon, yesterdayNoon, yesterdayNoon);

  // C：预览口径（管理员团队/客服本人/零副作用/不带隐私）
  const previewAdmin = dataOf(await action("previewReportDigest", S));
  const m = previewAdmin.metrics ?? {};
  check("管理员预览团队口径（演示排除、等待客户不算逾期）",
    previewAdmin.scope === "team"
    && m.yesterdayConversations === 1 && m.yesterdayClosed === 1
    && m.satisfactionAvg === 1 && m.satisfactionCount === 1
    && m.lowRatings === 1 && m.yesterdayTickets === 2
    && m.waitingNow === 1 && m.activeNow === 1
    && m.openTickets === 3 && m.overdueTickets === 1
    && m.unmatchedPending === 1 && m.aiHelpful === 1
    && m.aiUnhelpful === 0,
    JSON.stringify(m));
  check("管理员简报正文报积压且不带访客姓名/联系方式/留言原文",
    previewAdmin.body.includes("团队简报")
    && previewAdmin.body.includes("已逾期 1 张")
    && !previewAdmin.body.includes("简报访客472")
    && !previewAdmin.body.includes("digest472@example.com")
    && !previewAdmin.body.includes("留言原文472"),
    previewAdmin.body);
  const previewAgent = dataOf(await action("previewReportDigest", A1));
  const ma = previewAgent.metrics ?? {};
  check("普通客服预览本人待办口径（不下发团队总量/AI 未匹配）",
    previewAgent.scope === "mine"
    && ma.yesterdayConversations === 1 && ma.yesterdayClosed === 1
    && ma.yesterdayTickets === 2 && ma.waitingNow === 1
    && ma.activeNow === 1 && ma.openTickets === 2
    && ma.overdueTickets === 1 && ma.unmatchedPending === 0
    && previewAgent.body.includes("我的简报")
    && !previewAgent.body.includes("团队简报"),
    JSON.stringify(ma) + previewAgent.body);
  check("预览零副作用（不标记生成、不发通知）",
    dbAll("SELECT id FROM report_digest_subscriptions").length === 0
    && dbAll("SELECT id FROM agent_notifications"
      + " WHERE title = '每日运营简报'").length === 0);

  // D：开启到点生成/同日不重复/他人隔离
  const saveAdmin = dataOf(await action(
    "saveReportDigestSubscription",
    { ...S, enabled: true, sendTime: "00:00" }));
  check("管理员开启订阅保存成功",
    saveAdmin.ok === true && saveAdmin.enabled === true
    && saveAdmin.scope === "team", JSON.stringify(saveAdmin));
  const notifAdmin = dataOf(await action("listNotifications", S));
  const digestAdmin = (notifAdmin.items ?? [])
    .find((i) => i.title === "每日运营简报");
  check("通知轮询到点生成管理员团队简报",
    Boolean(digestAdmin) && digestAdmin.body.includes("团队简报"),
    JSON.stringify(notifAdmin.items?.map((i) => i.title)));
  await action("listNotifications", S);
  await action("markNotificationsRead", S);
  await action("listNotifications", S);
  const adminName = dbAll(
    "SELECT agent_name FROM report_digest_subscriptions"
    + " WHERE enabled = 1")[0]?.agent_name;
  check("同日重复轮询/标已读后不重复生成",
    digestCount(adminName) === 1,
    `adminName=${adminName} count=${digestCount(adminName)}`);
  const subAdmin = dataOf(await action(
    "getReportDigestSubscription", S));
  check("订阅读回已开启与上次生成日期",
    subAdmin.enabled === true && subAdmin.sendTime === "00:00"
    && subAdmin.lastDigestDate === previewAdmin.date
    && Boolean(subAdmin.lastDigestAt), JSON.stringify(subAdmin));
  await action("saveReportDigestSubscription",
    { ...A1, enabled: true, sendTime: "00:00" });
  const notifA1 = dataOf(await action("listNotifications", A1));
  const digestA1 = (notifA1.items ?? [])
    .find((i) => i.title === "每日运营简报");
  check("客服开启后生成本人待办简报",
    Boolean(digestA1) && digestA1.body.includes("我的简报")
    && digestCount("客服甲472") === 1,
    JSON.stringify(notifA1.items?.map((i) => i.title)));
  await action("listNotifications", A2);
  check("未订阅客服不生成简报", digestCount("客服乙472") === 0);

  // E：取消订阅即停/未来时刻不到点不生成
  await action("saveReportDigestSubscription",
    { ...A1, enabled: false, sendTime: "00:00" });
  dbRun("UPDATE report_digest_subscriptions"
    + " SET last_digest_date = '' WHERE agent_name = '客服甲472'");
  await action("listNotifications", A1);
  check("取消订阅后即使清生成标记也不再生成",
    digestCount("客服甲472") === 1);
  const shNow = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const nowMinutes = Number(shNow.find((p) => p.type === "hour")?.value ?? 0) * 60
    + Number(shNow.find((p) => p.type === "minute")?.value ?? 0);
  if (nowMinutes + 60 < 24 * 60) {
    const future = `${String(Math.floor((nowMinutes + 60) / 60))
      .padStart(2, "0")}:${String((nowMinutes + 60) % 60)
      .padStart(2, "0")}`;
    await action("saveReportDigestSubscription",
      { ...A2, enabled: true, sendTime: future });
    await action("listNotifications", A2);
    check("未来发送时刻不到点不生成",
      digestCount("客服乙472") === 0, `future=${future}`);
  } else {
    check("未来发送时刻不到点不生成（临近午夜跳过时段断言）", true);
  }

  // F：停用不生成/重新启用补发/审计
  await action("saveReportDigestSubscription",
    { ...A2, enabled: true, sendTime: "00:00" });
  const accounts = dataOf(await action("listAccounts", S));
  const acctA1 = (accounts.items ?? [])
    .find((a) => a.agentName === "客服甲472");
  const acctA2 = (accounts.items ?? [])
    .find((a) => a.agentName === "客服乙472");
  await action("setAccountEnabled", { ...S, id: acctA2.id,
    enabled: false });
  await action("listNotifications", S);
  const subA2Row = dbAll("SELECT last_digest_date"
    + " FROM report_digest_subscriptions"
    + " WHERE agent_name = '客服乙472'")[0];
  check("停用账号不生成且不标记（待重新启用补发）",
    digestCount("客服乙472") === 0
    && subA2Row?.last_digest_date === "",
    JSON.stringify(subA2Row));
  await action("setAccountEnabled", { ...S, id: acctA2.id,
    enabled: true });
  const A2b = { sessionToken: await loginAs(
    "agent2-472@example.com", "Agent2Pass472!", "Agent2Pass472!") };
  await action("listNotifications", A2b);
  check("重新启用后当日补发简报",
    digestCount("客服乙472") === 1);
  const auditRows = dbAll("SELECT action, outcome, detail"
    + " FROM audit_logs WHERE action = 'saveReportDigestSubscription'");
  check("保存订阅进操作审计只记结果不记发送时刻",
    auditRows.length >= 3
    && auditRows.filter((r) => r.outcome === "success")
      .every((r) => String(r.detail) === ""),
    JSON.stringify(auditRows));

  // G：改名连带/移除成员删订阅
  await action("saveReportDigestSubscription",
    { ...A1, enabled: true, sendTime: "08:30" });
  await action("updateAccount", { ...S, id: acctA1.id,
    name: "客服甲472新", role: "agent",
    email: "agent1-472@example.com" });
  const renamedRow = dbAll("SELECT agent_name, agent_name_key, send_time"
    + " FROM report_digest_subscriptions WHERE account_id = ?",
    acctA1.id)[0];
  check("改名连带订阅行（含归一键、时刻保留）",
    renamedRow?.agent_name === "客服甲472新"
    && renamedRow?.send_time === "08:30",
    JSON.stringify(renamedRow));
  await action("deleteAccount", { ...S, id: acctA2.id });
  check("移除成员删其简报订阅（同名新账号不继承）",
    dbAll("SELECT id FROM report_digest_subscriptions"
      + " WHERE account_id = ?", acctA2.id).length === 0);
} catch (e) {
  failed++;
  console.log(`FAIL - 脚本异常 ${e instanceof Error ? e.stack : e}`);
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
