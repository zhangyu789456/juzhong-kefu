// v4.6.7 回归：客服请假与代班（提前登记请假并指定
// 代班人，请假期间不派新活、工单提醒有人承接）。
// 改前实测（v4.6.6 本地服务）：saveAgentLeave/
// listAgentLeaves/cancelAgentLeave 均 400 未知接口，
// 成员列表无请假字段。现登记/取消/清单唯一口径+
// 派单拦截/SLA 代班提醒/成员徽标同步。运行前先 build。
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
check("package.json 版本 4.6.7",
  JSON.parse(read("package.json")).version === "4.6.7");
check("update-core CURRENT_VERSION 4.6.7",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.6.7"'));
const site = read("website/index.html");
check("官网 v4.6.7 与 v4.6<em>.7</em> 且无旧版、含请假代班功能行",
  site.includes("v4.6.7") && site.includes("v4.6<em>.7</em>")
  && !site.includes("4.6.6") && site.includes("客服请假与代班"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.6.7、迁移至 0081",
  readme.includes("当前版本：**v4.6.7**")
  && readme.includes("## v4.6.7 发布说明")
  && readme.includes("0081_agent_leaves.sql")
  && readme.includes("drizzle/0001–0081"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.6.7",
  actions.indexOf('version: "4.6.7"') > 0
  && actions.indexOf('version: "4.6.7"')
    < actions.indexOf('version: "4.6.6"'));
check("AGENTS.md v4.6.7 口径行",
  read("AGENTS.md").includes("（v4.6.7）：客服请假唯一口径"));
check("唯一口径接线（登记/取消/清单/生效判定/派单拦截）",
  actions.includes("saveAgentLeave: defineAction")
  && actions.includes("cancelAgentLeave: defineAction")
  && actions.includes("listAgentLeaves: defineAction")
  && actions.includes("async function activeLeaveFor")
  && actions.includes("async function onLeaveKeys")
  && actions.includes("leaveBlockText(leave)"));
check("级联接线（改名/移除成员请假连带）",
  actions.includes("schema.agentLeaves).set({ agentName: newName })")
  && actions.includes("schema.agentLeaves).set({ delegateName: newName })")
  && actions.includes("db.delete(schema.agentLeaves)"));
check("迁移 0081 双份一致且建 agent_leaves",
  existsSync(join(root, "drizzle/0081_agent_leaves.sql"))
  && existsSync(join(root, "migrations/0081_agent_leaves.sql"))
  && read("drizzle/0081_agent_leaves.sql")
    === read("migrations/0081_agent_leaves.sql")
  && read("drizzle/0081_agent_leaves.sql")
    .includes("CREATE TABLE agent_leaves"));
const runner = read("server/src/runner.ts");
check("runner 审计登记+请假清单只读",
  runner.includes('saveAgentLeave: "登记客服请假"')
  && runner.includes('cancelAgentLeave: "取消客服请假"')
  && runner.includes('"listAgentLeaves", // v4.6.7'));
const app = read("client/src/App.tsx");
check("前端请假卡/登记取消/成员徽标/转接候选请假中",
  app.includes("api.listAgentLeaves")
  && app.includes("api.saveAgentLeave")
  && app.includes("api.cancelAgentLeave")
  && app.includes("请假与代班")
  && app.includes("请假中"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v467-"));
const dataDir = join(work, "data");
const port = 46750 + Math.floor(Math.random() * 200);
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
function dbRun(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { db.query(sql).run(...params); } finally { db.close(); }
}
const H = 3600000, D = 86400000;
const iso = (ms) => new Date(ms).toISOString();
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit467!",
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
  check("/health 版本 4.6.7", health?.version === "4.6.7",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit467!",
    "AdminPass467!") };
  for (const [n, label] of [[1, "甲"], [2, "乙"], [3, "丙"]]) {
    await action("createAccount", { ...S,
      account: `agent${n}-467@example.com`, name: `客服${label}467`,
      role: "agent", password: `Agent${n}Init467!` });
  }
  const A1 = { sessionToken: await loginAs("agent1-467@example.com",
    "Agent1Init467!", "Agent1Pass467!") };
  const A2 = { sessionToken: await loginAs("agent2-467@example.com",
    "Agent2Init467!", "Agent2Pass467!") };
  const A3 = { sessionToken: await loginAs("agent3-467@example.com",
    "Agent3Init467!", "Agent3Pass467!") };
  const now = Date.now();

  // A：登记立即生效请假（甲，代班乙）
  const saved = dataOf(await action("saveAgentLeave", { ...A1,
    startsAt: iso(now - H), endsAt: iso(now + D),
    delegateName: "客服乙467", reason: "年假467理由" }));
  check("登记立即生效请假成功", saved.ok === true
    && saved.status === "active" && saved.id > 0,
    JSON.stringify(saved));
  const mine = dataOf(await action("listAgentLeaves", A1));
  const myLeave = (mine.items ?? []).find((l) => l.id === saved.id);
  check("本人清单见请假中+理由+代班人",
    myLeave?.status === "active" && myLeave?.mine === true
    && myLeave?.reason === "年假467理由"
    && myLeave?.delegateName === "客服乙467",
    JSON.stringify(myLeave));
  const seenByA2 = dataOf(await action("listAgentLeaves", A2));
  const seenLeave = (seenByA2.items ?? []).find((l) => l.id === saved.id);
  check("同事见时段与代班人、理由不下发",
    seenLeave?.status === "active" && seenLeave?.reason === ""
    && seenLeave?.delegateName === "客服乙467",
    JSON.stringify(seenLeave));
  const accounts1 = dataOf(await action("listAccounts", S));
  const acctA1 = (accounts1.items ?? [])
    .find((a) => a.agentName === "客服甲467");
  check("成员列表请假徽标字段+坐席已置离线",
    acctA1?.leave?.status === "active"
    && acctA1?.leave?.delegateName === "客服乙467"
    && acctA1?.presence === "offline",
    JSON.stringify(acctA1));
  const onlineTry = await action("setMyPresence",
    { ...A1, presence: "online" });
  check("请假期间本人上线拒绝",
    onlineTry.status >= 400 && errOf(onlineTry).includes("正在请假"),
    errOf(onlineTry));
  const notesA2 = dataOf(await action("listNotifications", A2));
  const notesAdmin = dataOf(await action("listNotifications", S));
  check("代班人与管理员收登记通知且不带理由",
    (notesA2.items ?? []).some((x) => x.title.includes("请假代班安排")
      && !x.body.includes("年假467理由"))
    && (notesAdmin.items ?? []).some((x) =>
      x.title.includes("客服请假登记")
      && !x.body.includes("年假467理由")),
    JSON.stringify((notesA2.items ?? []).map((x) => x.title)));

  // B：校验边界
  const overlap = await action("saveAgentLeave", { ...A1,
    startsAt: iso(now + H), endsAt: iso(now + 2 * D) });
  check("时段重叠重复登记拒绝",
    overlap.status >= 400 && errOf(overlap).includes("重叠"),
    errOf(overlap));
  const selfDelegate = await action("saveAgentLeave", { ...A3,
    startsAt: iso(now + 3 * D), endsAt: iso(now + 4 * D),
    delegateName: "客服丙467" });
  check("代班人是本人拒绝",
    selfDelegate.status >= 400 && errOf(selfDelegate).includes("本人"),
    errOf(selfDelegate));
  const delegateOnLeave = await action("saveAgentLeave", { ...A3,
    startsAt: iso(now + H), endsAt: iso(now + 2 * H),
    delegateName: "客服甲467" });
  check("代班人同时段也在请假拒绝",
    delegateOnLeave.status >= 400
    && errOf(delegateOnLeave).includes("也在请假"),
    errOf(delegateOnLeave));
  const pastLeave = await action("saveAgentLeave", { ...A3,
    startsAt: iso(now - 2 * D), endsAt: iso(now - D) });
  check("已结束请假补登记拒绝", pastLeave.status >= 400,
    errOf(pastLeave));
  const longLeave = await action("saveAgentLeave", { ...A3,
    startsAt: iso(now + D), endsAt: iso(now + 100 * D) });
  check("单次超 90 天拒绝",
    longLeave.status >= 400 && errOf(longLeave).includes("90 天"),
    errOf(longLeave));
  const forOther = await action("saveAgentLeave", { ...A2,
    agentName: "客服丙467",
    startsAt: iso(now + 5 * D), endsAt: iso(now + 6 * D) });
  check("普通客服代同事登记拒绝",
    forOther.status >= 400 && errOf(forOther).includes("只能登记自己的"),
    errOf(forOther));
  const noAuth = await action("listAgentLeaves", {});
  check("未登录看请假清单拒绝", noAuth.status >= 400, errOf(noAuth));

  // C：派单拦截（直派/转接/自动分配/工单转交批量）
  const vis1 = dataOf(await action("visitorStart",
    { visitorName: "请假访客467甲", contact: "leave467a@example.com" }));
  const directAssign = await action("updateConversation",
    { ...S, id: vis1.id, assignee: "客服甲467" });
  check("管理员直派给请假人拒绝并明示代班人",
    directAssign.status >= 400
    && errOf(directAssign).includes("正在请假")
    && errOf(directAssign).includes("客服乙467"),
    errOf(directAssign));
  await action("updateConversation",
    { ...A2, id: vis1.id, intent: "accept", assignee: "客服乙467" });
  const transfer = await action("transferConversation", { ...A2,
    conversationId: vis1.id, toAgent: "客服甲467",
    reason: "问题类型不符", summary: "", todo: "" });
  check("转接给请假人拒绝",
    transfer.status >= 400 && errOf(transfer).includes("正在请假"),
    errOf(transfer));
  const vis2 = dataOf(await action("visitorStart",
    { visitorName: "请假访客467乙", contact: "leave467b@example.com" }));
  const auto = dataOf(await action("autoAssign",
    { ...S, conversationId: vis2.id }));
  check("自动分配不派请假人且详情明示请假中",
    auto.assigned !== "客服甲467"
    && (auto.assignDetail ?? "").includes("客服甲467请假中"),
    JSON.stringify(auto));
  const vis3 = dataOf(await action("visitorStart",
    { visitorName: "请假访客467丙", contact: "leave467c@example.com" }));
  const selfAccept = await action("updateConversation",
    { ...A1, id: vis3.id, intent: "accept", assignee: "客服甲467" });
  check("请假人本人自接不拦（提前回来处理）",
    selfAccept.status < 400, errOf(selfAccept));
  await action("updateConversation",
    { ...A1, id: vis3.id, status: "closed" });

  const ticket = dataOf(await action("saveTicket", { ...S,
    title: "请假工单467", description: "请处理",
    contact: "leave467a@example.com", priority: "普通",
    status: "处理中", conversationId: null, agentName: "" }));
  await action("claimTicket",
    { ...A2, id: ticket.id, agentName: "客服乙467" });
  const ticketTransfer = await action("transferTicket", { ...A2,
    id: ticket.id, agentName: "客服乙467", toAgent: "客服甲467" });
  check("工单转交请假人拒绝并明示代班人",
    ticketTransfer.status >= 400
    && errOf(ticketTransfer).includes("正在请假")
    && errOf(ticketTransfer).includes("客服乙467"),
    errOf(ticketTransfer));
  const batchAssign = await action("batchUpdateTickets", { ...S,
    ids: [ticket.id], action: "assign", toAgent: "客服甲467" });
  check("工单批量指派请假人拒绝",
    batchAssign.status >= 400
    && errOf(batchAssign).includes("正在请假"),
    errOf(batchAssign));

  // D：工单 SLA 逾期提醒改发代班人
  dbRun(`INSERT INTO tickets (title, description, contact, priority,
    status, owner, sla_resolve_due_at, created_at, updated_at)
    VALUES (?, '', '', '紧急', '处理中', '客服甲467', ?, ?, ?)`,
    "请假SLA工单467", now - 60000, now - H, now - H);
  await action("listTickets", A2);
  const notesA2b = dataOf(await action("listNotifications", A2));
  const notesA1 = dataOf(await action("listNotifications", A1));
  check("SLA 逾期提醒改发代班人、不发请假负责人",
    (notesA2b.items ?? []).some((x) =>
      x.title.includes("工单 SLA 已逾期")
      && x.body.includes("请假SLA工单467")
      && x.body.includes("代班人 客服乙467"))
    && !(notesA1.items ?? []).some((x) =>
      x.body.includes("请假SLA工单467")),
    JSON.stringify((notesA2b.items ?? []).map((x) => x.title)));

  // E：登录不自动上线
  await action("logout", A1);
  const A1b = { sessionToken: await loginAs("agent1-467@example.com",
    "Agent1Pass467!", "Agent1Pass467!") };
  const accounts2 = dataOf(await action("listAccounts", S));
  const acctA1b = (accounts2.items ?? [])
    .find((a) => a.agentName === "客服甲467");
  check("请假期间重新登录不自动上线",
    acctA1b?.presence === "offline" && acctA1b?.loggedIn === true,
    JSON.stringify(acctA1b));

  // F：未来请假/取消/管理员代登记
  const future = dataOf(await action("saveAgentLeave", { ...A3,
    startsAt: iso(now + 7 * D), endsAt: iso(now + 8 * D),
    delegateName: "客服乙467", reason: "事假467" }));
  check("登记未来请假为 upcoming",
    future.ok === true && future.status === "upcoming",
    JSON.stringify(future));
  const cancelOther = await action("cancelAgentLeave",
    { ...A2, id: future.id });
  check("普通客服取消同事请假拒绝",
    cancelOther.status >= 400
    && errOf(cancelOther).includes("只能取消自己的"),
    errOf(cancelOther));
  const cancelled = dataOf(await action("cancelAgentLeave",
    { ...A3, id: future.id }));
  const cancelledAgain = dataOf(await action("cancelAgentLeave",
    { ...A3, id: future.id }));
  check("本人取消成功、重复取消幂等",
    cancelled.ok === true && cancelled.alreadyCancelled === false
    && cancelledAgain.ok === true
    && cancelledAgain.alreadyCancelled === true,
    JSON.stringify({ cancelled, cancelledAgain }));
  const adminSaved = dataOf(await action("saveAgentLeave", { ...S,
    agentName: "客服丙467",
    startsAt: iso(now + 9 * D), endsAt: iso(now + 10 * D) }));
  const notesA3 = dataOf(await action("listNotifications", A3));
  check("管理员代登记成功并通知被登记者",
    adminSaved.ok === true
    && (notesA3.items ?? []).some((x) =>
      x.title.includes("管理员已为你登记请假")),
    JSON.stringify(adminSaved));
  dbRun(`INSERT INTO agent_leaves (agent_name, delegate_name, reason,
    starts_at, ends_at, created_by, created_at)
    VALUES ('客服丙467', '', '', ?, ?, '客服丙467', ?)`,
    now - 3 * D, now - 2 * D, now - 3 * D);
  const endedId = dbAll(
    "SELECT id FROM agent_leaves WHERE agent_name = '客服丙467'"
    + " ORDER BY id DESC LIMIT 1")[0].id;
  const cancelEnded = await action("cancelAgentLeave",
    { ...A3, id: endedId });
  check("已结束请假取消拒绝",
    cancelEnded.status >= 400 && errOf(cancelEnded).includes("已结束"),
    errOf(cancelEnded));

  // G：改名连带 + 移除成员连带
  if (acctA1?.id) {
    await action("updateAccount", { ...S, id: acctA1.id,
      name: "客服甲467新", role: "agent",
      email: "agent1-467@example.com" });
    const renamed = dbAll(
      "SELECT agent_name FROM agent_leaves WHERE id = ?", saved.id);
    check("成员改名连带请假人",
      renamed[0]?.agent_name === "客服甲467新",
      JSON.stringify(renamed));
  }
  const delegateLeave = dataOf(await action("saveAgentLeave", { ...A2,
    startsAt: iso(now + 11 * D), endsAt: iso(now + 12 * D),
    delegateName: "客服丙467" }));
  await action("createAccount", { ...S,
    account: "admin2-467@example.com", name: "客服丁467",
    role: "admin", password: "Admin2Init467!" });
  const S2 = { sessionToken: await loginAs("admin2-467@example.com",
    "Admin2Init467!", "Admin2Pass467!") };
  const accounts3 = dataOf(await action("listAccounts", S));
  const acctA3 = (accounts3.items ?? [])
    .find((a) => a.agentName === "客服丙467");
  if (acctA3?.id) {
    await action("deleteAccount", { ...S, id: acctA3.id });
    const ownLeaves = dbAll(
      "SELECT id FROM agent_leaves WHERE agent_name = '客服丙467'");
    const orphan = dbAll(
      "SELECT delegate_name FROM agent_leaves WHERE id = ?",
      delegateLeave.id);
    const notesAdmin2 = dataOf(await action("listNotifications", S2));
    check("移除成员删其请假、清其代班并通知管理员",
      ownLeaves.length === 0 && orphan[0]?.delegate_name === ""
      && (notesAdmin2.items ?? []).some((x) =>
        x.title.includes("请假代班人已移除")),
      JSON.stringify({ ownLeaves, orphan }));
  }

  // H：审计不带理由
  const audit = dataOf(await action("listAuditLogs", S));
  const auditText = JSON.stringify(audit);
  check("登记/取消进操作审计且不带理由",
    auditText.includes("登记客服请假")
    && auditText.includes("取消客服请假")
    && !auditText.includes("年假467理由")
    && !auditText.includes("事假467"),
    auditText.slice(0, 300));
} finally {
  if (proc) proc.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
