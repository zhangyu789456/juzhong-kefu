// v4.7.4 回归：客服月度绩效目标（管理员逐人定月度
// 考核，实际值与达成进度同屏对照）。改前实测
// （v4.7.3 本地服务）：listAgentGoals/saveAgentGoal/
// deleteAgentGoal 均 400 未知接口，绩效行无目标
// 字段。现设定只经 saveAgentGoal、删除只经
// deleteAgentGoal、清单只经 listAgentGoals、导出
// 只经 exportAgentGoalsCsv，实际值复用绩效聚合
// 月窗口。运行前先 build。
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
check("package.json 版本 4.7.4",
  JSON.parse(read("package.json")).version === "4.7.4");
check("update-core CURRENT_VERSION 4.7.4",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.7.4"'));
const site = read("website/index.html");
check("官网 v4.7.4 与 v4.7<em>.4</em> 且无旧版、含月度绩效目标功能行",
  site.includes("v4.7.4") && site.includes("v4.7<em>.4</em>")
  && !site.includes("4.7.3") && site.includes("客服月度绩效目标"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.7.4、迁移至 0088",
  readme.includes("当前版本：**v4.7.4**")
  && readme.includes("## v4.7.4 发布说明")
  && readme.includes("0088_agent_goals.sql")
  && readme.includes("drizzle/0001–0088"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.7.4",
  actions.indexOf('version: "4.7.4"') > 0
  && actions.indexOf('version: "4.7.4"')
    < actions.indexOf('version: "4.7.3"'));
check("AGENTS.md v4.7.4 口径行",
  read("AGENTS.md").includes("（v4.7.4）：客服月度绩效目标唯一口径"));
check("唯一口径接线（设定/删除/清单/导出/月窗口复用绩效聚合）",
  actions.includes("saveAgentGoal: defineAction")
  && actions.includes("deleteAgentGoal: defineAction")
  && actions.includes("listAgentGoals: defineAction")
  && actions.includes("exportAgentGoalsCsv: defineAction")
  && actions.includes("buildAgentGoalRows")
  && actions.includes("window?: { startUtc: number; endUtc: number }"));
check("级联接线（改名连带目标行/移除删目标）",
  actions.includes("db.update(schema.agentGoals)")
  && actions.includes("db.delete(schema.agentGoals)"));
check("迁移 0088 双份一致且建表与唯一索引",
  existsSync(join(root, "drizzle/0088_agent_goals.sql"))
  && existsSync(join(root, "migrations/0088_agent_goals.sql"))
  && read("drizzle/0088_agent_goals.sql")
    === read("migrations/0088_agent_goals.sql")
  && read("drizzle/0088_agent_goals.sql").includes("CREATE TABLE agent_goals")
  && read("drizzle/0088_agent_goals.sql")
    .includes("idx_agent_goals_agent_month"));
const runner = read("server/src/runner.ts");
check("runner 只读登记清单/导出、审计登记设定/删除/导出",
  runner.includes('"listAgentGoals", "exportAgentGoalsCsv"')
  && runner.includes('saveAgentGoal: "设定月度绩效目标"')
  && runner.includes('deleteAgentGoal: "删除月度绩效目标"'));
const app = read("client/src/App.tsx");
check("前端统计页月度绩效目标面板",
  app.includes("api.listAgentGoals")
  && app.includes("api.saveAgentGoal")
  && app.includes("api.deleteAgentGoal")
  && app.includes("月度绩效目标")
  && app.includes('aria-label="绩效目标月份"'));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v474-"));
const dataDir = join(work, "data");
const port = 47460 + Math.floor(Math.random() * 200);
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
const monthOf = (offset) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit",
  }).formatToParts(new Date());
  const y = Number(parts.find((x) => x.type === "year")?.value);
  const m = Number(parts.find((x) => x.type === "month")?.value);
  const idx = y * 12 + (m - 1) + offset;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
};
const MONTH = monthOf(0);

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit474!",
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
  check("/health 版本 4.7.4", health?.version === "4.7.4",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit474!",
    "AdminPass474!") };
  await action("createAccount", { ...S,
    account: "agent1-474@example.com", name: "客服甲474",
    role: "agent", password: "Agent1Init474!" });
  await action("createAccount", { ...S,
    account: "agent2-474@example.com", name: "客服乙474",
    role: "agent", password: "Agent2Init474!" });
  const A1 = { sessionToken: await loginAs("agent1-474@example.com",
    "Agent1Init474!", "Agent1Pass474!") };
  const A2 = { sessionToken: await loginAs("agent2-474@example.com",
    "Agent2Init474!", "Agent2Pass474!") };

  // A：未设目标清单与守卫
  const list0 = dataOf(await action("listAgentGoals",
    { ...S, month: MONTH }));
  const row0 = (list0.rows ?? []).find((r) => r.name === "客服甲474");
  check("管理员清单含现任坐席且未设目标明示",
    list0.scope === "all" && list0.month === MONTH
    && row0?.goalId === null
    && row0?.conversations.target === null
    && row0?.conversations.actual === 0,
    JSON.stringify(list0).slice(0, 400));
  const anonList = await action("listAgentGoals", { month: MONTH });
  const agentSave = await action("saveAgentGoal", { ...A1,
    agentName: "客服甲474", month: MONTH, targetConversations: 10 });
  const agentDelete = await action("deleteAgentGoal", { ...A1, id: 1 });
  check("未登录读清单、普通客服设定/删除一律拒绝",
    anonList.status >= 400 && agentSave.status >= 400
    && agentDelete.status >= 400,
    errOf(anonList) + errOf(agentSave) + errOf(agentDelete));
  const emptySave = await action("saveAgentGoal", { ...S,
    agentName: "客服甲474", month: MONTH });
  const badMonth = await action("saveAgentGoal", { ...S,
    agentName: "客服甲474", month: "2026-13", targetConversations: 10 });
  const farMonth = await action("saveAgentGoal", { ...S,
    agentName: "客服甲474", month: monthOf(13),
    targetConversations: 10 });
  const unknownAgent = await action("saveAgentGoal", { ...S,
    agentName: "不存在客服474", month: MONTH, targetConversations: 10 });
  const badRange = await action("saveAgentGoal", { ...S,
    agentName: "客服甲474", month: MONTH, targetSatisfaction: 6 });
  check("全空目标/非法月份/远期月份/未知客服/超范围一律拒绝不落库",
    emptySave.status >= 400 && badMonth.status >= 400
    && farMonth.status >= 400 && unknownAgent.status >= 400
    && badRange.status >= 400
    && dbAll("SELECT COUNT(*) AS c FROM agent_goals")[0]?.c === 0,
    errOf(emptySave) + errOf(farMonth) + errOf(unknownAgent));

  // B：甲接待一条并获 5 分评价后设定目标，达成口径
  const vis = dataOf(await action("visitorStart",
    { visitorName: "目标访客474", contact: "goal474@example.com" }));
  await action("visitorSend", { conversationId: vis.id,
    visitorToken: vis.visitorToken, body: "请问474" });
  await action("agentSend", { ...A1, conversationId: vis.id,
    body: "您好474" });
  await action("updateConversation", { ...A1, id: vis.id,
    status: "closed" });
  await action("updateConversation", { id: vis.id,
    visitorToken: vis.visitorToken, satisfaction: 5,
    satisfactionComment: "很好474" });
  const saved = dataOf(await action("saveAgentGoal", { ...S,
    agentName: "客服甲474", month: MONTH, targetConversations: 2,
    targetSatisfaction: 4.5, targetFirstResponseSeconds: 3600,
    targetSlaRate: 90 }));
  check("管理员设定目标成功回编号",
    saved.ok === true && saved.id > 0 && saved.agentName === "客服甲474",
    JSON.stringify(saved));
  const list1 = dataOf(await action("listAgentGoals",
    { ...S, month: MONTH }));
  const row1 = (list1.rows ?? []).find((r) => r.name === "客服甲474");
  check("达成口径（接待量50%未达标/满意度111.1%达标/首响越低越好/SLA无样本回空）",
    row1?.conversations.actual === 1
    && row1?.conversations.attainment === 50
    && row1?.conversations.met === false
    && row1?.satisfaction.actual === 5
    && row1?.satisfaction.attainment === 111.1
    && row1?.satisfaction.met === true
    && row1?.satisfaction.sampleCount === 1
    && row1?.firstResponse.actual != null
    && row1?.firstResponse.met === true
    && row1?.firstResponse.attainment > 100
    && row1?.sla.actual === null
    && row1?.sla.attainment === null && row1?.sla.met === null,
    JSON.stringify(row1));
  const notices = dataOf(await action("listNotifications", A1));
  check("设定目标站内通知目标客服本人",
    JSON.stringify(notices).includes("绩效目标已设定"),
    JSON.stringify(notices).slice(0, 300));

  // C：本人作用域、重复保存即修改、异写法归一
  const listMine = dataOf(await action("listAgentGoals",
    { ...A1, month: MONTH }));
  const listOther = dataOf(await action("listAgentGoals",
    { ...A2, month: MONTH }));
  check("普通客服只看自己一行、不下发同事目标",
    listMine.scope === "own" && listMine.rows.length === 1
    && listMine.rows[0].name === "客服甲474"
    && listOther.rows.length === 1
    && listOther.rows[0].name === "客服乙474"
    && listOther.rows[0].goalId === null,
    JSON.stringify(listMine).slice(0, 300)
    + JSON.stringify(listOther).slice(0, 300));
  const saved2 = dataOf(await action("saveAgentGoal", { ...S,
    agentName: "客服甲474", month: MONTH, targetConversations: 1 }));
  const list2 = dataOf(await action("listAgentGoals",
    { ...S, month: MONTH }));
  const row2 = (list2.rows ?? []).find((r) => r.name === "客服甲474");
  check("同人同月重复保存即修改（不新增行、留空项清目标）",
    saved2.id === saved.id
    && dbAll("SELECT COUNT(*) AS c FROM agent_goals")[0]?.c === 1
    && row2?.conversations.target === 1
    && row2?.conversations.met === true
    && row2?.satisfaction.target === null,
    JSON.stringify(row2));
  const prevMonth = dataOf(await action("listAgentGoals",
    { ...S, month: monthOf(-1) }));
  const prevRow = (prevMonth.rows ?? [])
    .find((r) => r.name === "客服甲474");
  check("上月窗口不串本月实际值与目标",
    prevRow?.goalId === null && prevRow?.conversations.actual === 0,
    JSON.stringify(prevRow));

  // D：CSV 导出同口径与审计不记目标值
  const csvAdmin = dataOf(await action("exportAgentGoalsCsv",
    { ...S, month: MONTH }));
  const csvMine = dataOf(await action("exportAgentGoalsCsv",
    { ...A2, month: MONTH }));
  check("导出 CSV 管理员全员、普通客服只导出自己",
    csvAdmin.csv.includes('"客服","月份","接待量目标"')
    && csvAdmin.csv.includes("客服甲474")
    && csvAdmin.csv.includes("客服乙474")
    && csvMine.count === 1 && csvMine.csv.includes("客服乙474")
    && !csvMine.csv.includes("客服甲474"),
    (csvAdmin.csv ?? "").slice(0, 300));
  const auditRows = dbAll("SELECT action, outcome, detail, target"
    + " FROM audit_logs WHERE action IN"
    + " ('saveAgentGoal','exportAgentGoalsCsv')");
  check("设定/导出进操作审计且不记目标值与客服姓名",
    auditRows.filter((r) => r.outcome === "success").length >= 3
    && auditRows.every((r) => !String(r.detail).includes("4.5")
      && !String(r.target).includes("客服甲474")),
    JSON.stringify(auditRows));

  // E：改名连带、删除、移除成员删目标
  const accounts = dataOf(await action("listAccounts", S));
  const acctA1 = (accounts.items ?? [])
    .find((a) => a.agentName === "客服甲474");
  const acctA2 = (accounts.items ?? [])
    .find((a) => a.agentName === "客服乙474");
  await action("updateAccount", { ...S, id: acctA1.id,
    name: "客服甲474新", role: "agent",
    email: "agent1-474@example.com" });
  check("改名连带目标行（含归一键）",
    dbAll("SELECT agent_name AS n, agent_name_key AS k"
      + " FROM agent_goals WHERE id = ?", saved.id)[0]?.n === "客服甲474新");
  const delMissing = await action("deleteAgentGoal", { ...S, id: 999999 });
  const del = dataOf(await action("deleteAgentGoal",
    { ...S, id: saved.id }));
  const list3 = dataOf(await action("listAgentGoals",
    { ...S, month: MONTH }));
  const row3 = (list3.rows ?? []).find((r) => r.name === "客服甲474新");
  check("删除目标后回未设目标、删不存在明示拒绝",
    delMissing.status >= 400 && del.ok === true && del.deleted === 1
    && row3?.goalId === null,
    errOf(delMissing) + JSON.stringify(row3));
  await action("saveAgentGoal", { ...S, agentName: "客服乙474",
    month: MONTH, targetConversations: 5 });
  await action("deleteAccount", { ...S, id: acctA2.id });
  check("移除成员连带删其月度目标（同名新账号不继承）",
    dbAll("SELECT COUNT(*) AS c FROM agent_goals"
      + " WHERE agent_name = '客服乙474'")[0]?.c === 0);
} catch (e) {
  failed++;
  console.log(`FAIL - 脚本异常 ${e instanceof Error ? e.stack : e}`);
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
