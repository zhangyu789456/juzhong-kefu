// v4.6.4 回归：工单处理工时登记（实际处理时长有账
// 可查，售后按工时对账、绩效按人汇总）。改前实测
// （v4.6.3 本地服务）：建工单调 addTicketTimeLog/
// listTicketTimeLogs/deleteTicketTimeLog 均回 400
// 未知接口，工单列表无 timeLogTotalMinutes、客服
// 绩效无工时字段。现登记/列表/删除三动作+总工时
// 聚合+绩效/CSV/开放 API 同步。运行前先 build。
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
check("package.json 版本 4.6.4",
  JSON.parse(read("package.json")).version === "4.6.4");
check("update-core CURRENT_VERSION 4.6.4",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.6.4"'));
const site = read("website/index.html");
check("官网 v4.6.4 与 v4.6<em>.4</em> 且无旧版、含工时功能行",
  site.includes("v4.6.4") && site.includes("v4.6<em>.4</em>")
  && !site.includes("4.6.3") && site.includes("工单处理工时登记"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.6.4、迁移至 0078",
  readme.includes("当前版本：**v4.6.4**")
  && readme.includes("## v4.6.4 发布说明")
  && readme.includes("0078_ticket_time_logs.sql")
  && readme.includes("drizzle/0001–0078"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.6.4",
  actions.indexOf('version: "4.6.4"') > 0
  && actions.indexOf('version: "4.6.4"')
    < actions.indexOf('version: "4.6.3"'));
check("AGENTS.md v4.6.4 口径行",
  read("AGENTS.md").includes("（v4.6.4）：工单处理工时唯一口径"));
check("唯一口径接线（三动作/登记人认登录身份/聚合认工时表）",
  actions.includes("addTicketTimeLog: defineAction")
  && actions.includes("listTicketTimeLogs: defineAction")
  && actions.includes("deleteTicketTimeLog: defineAction")
  && actions.includes("agentName: authUser.agentName,\n        minutes: args.minutes")
  && actions.includes("FROM ticket_time_logs")
  && actions.includes("ticketTimeMinutes"));
check("迁移 0078 双份一致且建工时表",
  existsSync(join(root, "drizzle/0078_ticket_time_logs.sql"))
  && existsSync(join(root, "migrations/0078_ticket_time_logs.sql"))
  && read("drizzle/0078_ticket_time_logs.sql")
    === read("migrations/0078_ticket_time_logs.sql")
  && read("drizzle/0078_ticket_time_logs.sql")
    .includes("CREATE TABLE IF NOT EXISTS ticket_time_logs"));
const runner = read("server/src/runner.ts");
check("runner 审计登记+只读登记+开放 API 工时字段",
  runner.includes('addTicketTimeLog: "登记工单工时"')
  && runner.includes('deleteTicketTimeLog: "删除工单工时"')
  && runner.includes('"listTicketTimeLogs"')
  && runner.includes("timeLogTotalMinutes"));
const app = read("client/src/App.tsx");
check("前端工时区/胶囊/绩效列",
  app.includes("处理工时（")
  && app.includes("登记工时")
  && app.includes("api.addTicketTimeLog")
  && app.includes("工单工时"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v464-"));
const dataDir = join(work, "data");
const port = 46450 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 240);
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
const DAY = 86400000;
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit464!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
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
  check("/health 版本 4.6.4", health?.version === "4.6.4",
    JSON.stringify(health));
  const adminTok = await loginAs("admin", "TestInit464!", "AdminPass464!");
  const S = { sessionToken: adminTok };
  await action("createAccount", { ...S,
    account: "agent1-464@example.com", name: "客服甲464",
    role: "agent", password: "Agent1Init464!" });
  await action("createAccount", { ...S,
    account: "agent2-464@example.com", name: "客服乙464",
    role: "agent", password: "Agent2Init464!" });
  const A1 = { sessionToken: await loginAs("agent1-464@example.com",
    "Agent1Init464!", "Agent1Pass464!") };
  const A2 = { sessionToken: await loginAs("agent2-464@example.com",
    "Agent2Init464!", "Agent2Pass464!") };
  const ticketOf = async (id) => {
    const list = dataOf(await action("listTickets", S));
    return (list.items ?? []).find((t) => t.id === id);
  };

  // A：负责人+协作者登记，登记人认登录身份，总工时聚合
  const a = dataOf(await action("saveTicket", { ...S,
    title: "售后维修464", description: "设备异响排查",
    contact: "13800000464", priority: "高", status: "处理中",
    conversationId: null, agentName: "" }));
  await action("claimTicket", { ...A1, id: a.id, agentName: "客服甲464" });
  const log1 = dataOf(await action("addTicketTimeLog", { ...A1,
    ticketId: a.id, minutes: 45, note: "远程排查异响464" }));
  check("负责人登记工时成功、登记人认登录身份、总工时 45",
    log1.ok === true && log1.log?.agentName === "客服甲464"
    && log1.totalMinutes === 45 && log1.total === 1,
    JSON.stringify(log1));
  const log2 = dataOf(await action("addTicketTimeLog", { ...A2,
    ticketId: a.id, minutes: 30, note: "协助查配件库存" }));
  check("协作者可登记自己协助他人工单的工时（总工时 75）",
    log2.ok === true && log2.log?.agentName === "客服乙464"
    && log2.totalMinutes === 75, JSON.stringify(log2));
  const yesterday = new Date(Date.now() - DAY).toISOString();
  const log3 = dataOf(await action("addTicketTimeLog", { ...A1,
    ticketId: a.id, minutes: 20, note: "昨日电话回访补记",
    workedAt: yesterday }));
  check("补记昨日工时成功（总工时 95）",
    log3.ok === true && log3.totalMinutes === 95
    && log3.log?.workedAt === yesterday, JSON.stringify(log3));
  const listLogs = dataOf(await action("listTicketTimeLogs",
    { ...A2, ticketId: a.id }));
  const tA = await ticketOf(a.id);
  check("工时列表合计与工单列表总工时一致（95 分钟/3 条）",
    listLogs.totalMinutes === 95 && listLogs.total === 3
    && tA?.timeLogTotalMinutes === 95 && tA?.timeLogCount === 3,
    JSON.stringify({ listLogs: listLogs.totalMinutes, tA: tA?.timeLogTotalMinutes }));
  check("登记留处理记录（备注时间线可见）",
    (tA?.events ?? []).some((e) =>
      e.detail.includes("登记处理工时 45 分钟")),
    JSON.stringify(tA?.events?.map((e) => e.detail)));

  // B：边界与权限
  for (const [name, args, frag] of [
    ["分钟为 0 拒绝", { ...A1, ticketId: a.id, minutes: 0, note: "x" }, ""],
    ["分钟超 1440 拒绝", { ...A1, ticketId: a.id, minutes: 1441, note: "x" }, ""],
    ["工作说明为空拒绝", { ...A1, ticketId: a.id, minutes: 10, note: " " }, ""],
    ["未来工作时刻拒绝", { ...A1, ticketId: a.id, minutes: 10, note: "x",
      workedAt: new Date(Date.now() + DAY).toISOString() }, "未来"],
    ["补记超 365 天拒绝", { ...A1, ticketId: a.id, minutes: 10, note: "x",
      workedAt: new Date(Date.now() - 400 * DAY).toISOString() }, "365"],
    ["不存在工单拒绝", { ...A1, ticketId: 999999, minutes: 10, note: "x" }, "不存在"],
  ]) {
    const r = await action("addTicketTimeLog", args);
    check(name, r.status >= 400
      && (!frag || errOf(r).includes(frag)), errOf(r));
  }
  const visitorAdd = await action("addTicketTimeLog",
    { ticketId: a.id, minutes: 10, note: "访客刷工时" });
  const visitorList = await action("listTicketTimeLogs",
    { ticketId: a.id });
  check("访客无入口登记/查看工时（未登录拒绝）",
    visitorAdd.status >= 400 && visitorList.status >= 400,
    `${errOf(visitorAdd)} ${errOf(visitorList)}`);

  // C：绩效按人汇总（演示未计、普通客服只看自己）+ CSV
  const perf = dataOf(await action("agentPerformanceReport",
    { ...S, range: "all" }));
  const row1 = (perf.rows ?? []).find((r) => r.name === "客服甲464");
  const row2 = (perf.rows ?? []).find((r) => r.name === "客服乙464");
  check("绩效按人工时：甲 65 分钟/2 条、乙 30 分钟/1 条",
    row1?.ticketTimeMinutes === 65 && row1?.ticketTimeLogCount === 2
    && row2?.ticketTimeMinutes === 30 && row2?.ticketTimeLogCount === 1,
    JSON.stringify({ row1, row2 }));
  const perfOwn = dataOf(await action("agentPerformanceReport",
    { ...A2, range: "all" }));
  check("普通客服绩效只看自己一行（含自己工时）",
    perfOwn.scope === "own" && perfOwn.rows?.length === 1
    && perfOwn.rows[0]?.ticketTimeMinutes === 30,
    JSON.stringify(perfOwn).slice(0, 240));
  const perfCsv = dataOf(await action("exportAgentPerformanceCsv",
    { ...S, range: "all" }));
  check("绩效 CSV 含工单工时列与甲 65 分钟",
    (perfCsv.csv ?? "").includes("工单工时(分钟)")
    && (perfCsv.csv ?? "").includes("客服甲464")
    && /,65,2/.test(perfCsv.csv ?? ""),
    (perfCsv.csv ?? "").slice(0, 300));

  // D：删除权限（同事不能删、本人可删、重复删不报假成功、管理员可删）
  const otherDel = await action("deleteTicketTimeLog",
    { ...A2, id: log1.log.id });
  check("同事不能删他人登记的工时",
    otherDel.status >= 400 && errOf(otherDel).includes("登记人本人或管理员"),
    errOf(otherDel));
  const ownDel = dataOf(await action("deleteTicketTimeLog",
    { ...A1, id: log3.log.id }));
  const ownDelAgain = dataOf(await action("deleteTicketTimeLog",
    { ...A1, id: log3.log.id }));
  check("本人删除成功、重复删除回 deleted=false",
    ownDel.deleted === true && ownDelAgain.deleted === false,
    JSON.stringify({ ownDel, ownDelAgain }));
  const adminDel = dataOf(await action("deleteTicketTimeLog",
    { ...S, id: log2.log.id }));
  const afterDel = dataOf(await action("listTicketTimeLogs",
    { ...S, ticketId: a.id }));
  check("管理员可删同事工时，删除后总工时 45",
    adminDel.deleted === true && afterDel.totalMinutes === 45
    && afterDel.total === 1, JSON.stringify(afterDel));

  // E：已解决工单事后补记
  const b = dataOf(await action("saveTicket", { ...S,
    title: "已解决补记464", description: "", contact: "",
    priority: "普通", status: "处理中", conversationId: null,
    agentName: "" }));
  await action("updateTicketStatus",
    { ...S, id: b.id, status: "已解决", agentName: "我" });
  const logB = dataOf(await action("addTicketTimeLog", { ...A1,
    ticketId: b.id, minutes: 15, note: "解决后补记回访" }));
  check("已解决工单可事后补记工时",
    logB.ok === true && logB.totalMinutes === 15,
    JSON.stringify(logB));

  // F：合并迁入保留单、源单拒绝登记
  const f1 = dataOf(await action("saveTicket", { ...S,
    title: "合并源工时464", description: "源", contact: "m464@example.com",
    priority: "普通", status: "处理中", conversationId: null,
    agentName: "" }));
  const f2 = dataOf(await action("saveTicket", { ...S,
    title: "合并保留工时464", description: "保留", contact: "m464@example.com",
    priority: "普通", status: "处理中", conversationId: null,
    agentName: "" }));
  await action("addTicketTimeLog", { ...A1, ticketId: f1.id,
    minutes: 15, note: "源单排查" });
  await action("addTicketTimeLog", { ...A2, ticketId: f2.id,
    minutes: 10, note: "保留单排查" });
  const merged = dataOf(await action("mergeTickets",
    { ...S, sourceId: f1.id, targetId: f2.id }));
  const tF2 = await ticketOf(f2.id);
  const srcLogs = dataOf(await action("listTicketTimeLogs",
    { ...S, ticketId: f1.id }));
  check("合并工时迁入保留单（movedTimeLogs=1、保留单总工时 25、源单 0）",
    merged.movedTimeLogs === 1 && tF2?.timeLogTotalMinutes === 25
    && srcLogs.total === 0,
    JSON.stringify({ merged, tF2: tF2?.timeLogTotalMinutes, srcLogs }));
  const addMerged = await action("addTicketTimeLog", { ...A1,
    ticketId: f1.id, minutes: 5, note: "源单再登记" });
  check("已合并源单不能登记工时",
    addMerged.status >= 400 && errOf(addMerged).includes("已合并"),
    errOf(addMerged));

  // G：工单 CSV 工时列+整份导回不重复；开放 API 带总工时
  const csvOut = dataOf(await action("exportTicketsCsv", S));
  check("工单 CSV 含工时总分钟列与售后单 45",
    (csvOut.csv ?? "").includes("工时总分钟")
    && (csvOut.csv ?? "").split("\r\n")
      .some((l) => l.includes("售后维修464") && l.includes(",45,")),
    (csvOut.csv ?? "").slice(0, 300));
  const csvIn = dataOf(await action("importTicketsCsv",
    { ...S, csv: csvOut.csv }));
  check("带工时列 CSV 整份导回不重复建单",
    csvIn.imported === 0 && csvIn.invalid === 0,
    JSON.stringify(csvIn));
  const created = dataOf(await action("createApiKey", { ...S,
    name: "工时同步464", scopes: ["tickets:read"], expiresInDays: 90 }));
  const openRes = await fetch(`${base}/open-api/v1/tickets?limit=500`,
    { headers: { "x-api-key": created.apiKey ?? "" } });
  const openBody = await openRes.json().catch(() => ({}));
  const openItem = (openBody.items ?? []).find((t) => t.id === a.id);
  check("开放 API 工单同步带总工时 45 分钟/1 条",
    openRes.status === 200
    && openItem?.timeLogTotalMinutes === 45
    && openItem?.timeLogCount === 1,
    JSON.stringify(openItem).slice(0, 240));

  // H：演示隔离（演示工单工时不进绩效、清演示连带删）
  await action("loadDemo", S);
  const withDemo = dataOf(await action("listTickets",
    { ...S, includeDemo: true }));
  const demoTicket = (withDemo.items ?? []).find((t) => t.isDemo);
  check("演示工单存在可登记", Boolean(demoTicket),
    JSON.stringify(withDemo.items?.length));
  if (demoTicket) {
    await action("addTicketTimeLog", { ...S,
      ticketId: demoTicket.id, minutes: 600, note: "演示工时不进绩效" });
    const perf2 = dataOf(await action("agentPerformanceReport",
      { ...S, range: "all" }));
    const adminRow = (perf2.rows ?? [])
      .find((r) => r.ticketTimeMinutes >= 600);
    check("演示工单 600 分钟不进任何人绩效",
      !adminRow, JSON.stringify(perf2.rows).slice(0, 300));
    await action("clearDemo", S);
    const left = dbAll(
      "SELECT COUNT(*) AS c FROM ticket_time_logs WHERE ticket_id = ?",
      demoTicket.id)[0].c;
    const realLeft = dbAll(
      "SELECT COUNT(*) AS c FROM ticket_time_logs WHERE ticket_id = ?",
      a.id)[0].c;
    check("清演示连带删演示工时、真实工时保留",
      left === 0 && realLeft === 1,
      JSON.stringify({ left, realLeft }));
  }

  // I：删工单连带删工时；审计只记编号不记工作说明
  await action("deleteTicket", { ...S, id: f2.id });
  const afterTicketDel = dbAll(
    "SELECT COUNT(*) AS c FROM ticket_time_logs WHERE ticket_id = ?",
    f2.id)[0].c;
  check("删工单连带删工时登记", afterTicketDel === 0,
    String(afterTicketDel));
  const audit = dataOf(await action("listAuditLogs", S));
  const auditText = JSON.stringify(audit);
  check("登记/删除工时进操作审计且不带工作说明/联系方式",
    auditText.includes("登记工单工时")
    && auditText.includes("删除工单工时")
    && !auditText.includes("远程排查异响464")
    && !auditText.includes("13800000464"),
    auditText.slice(0, 300));
} finally {
  if (proc) proc.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
