// v4.7.1 回归：工单自定义字段（订单号/产品型号/
// 故障类型/保修状态结构化填写，可必填、可筛选）。
// 改前实测（v4.7.0 本地服务）：listTicketFieldDefs/
// saveTicketFieldDef/setTicketFieldValues 均 400 未知
// 接口，saveTicket 带 fieldValues 静默丢弃，列表无
// fieldValues 字段，按订单号搜索 0 张。现定义只经
// saveTicketFieldDef/deleteTicketFieldDef、填写只经
// setTicketFieldValues 与 saveTicket.fieldValues 同一
// 助手唯一口径。运行前先 build。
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
check("package.json 版本 4.7.1",
  JSON.parse(read("package.json")).version === "4.7.1");
check("update-core CURRENT_VERSION 4.7.1",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.7.1"'));
const site = read("website/index.html");
check("官网 v4.7.1 与 v4.7<em>.1</em> 且无旧版、含工单自定义字段功能行",
  site.includes("v4.7.1") && site.includes("v4.7<em>.1</em>")
  && !site.includes("4.7.0") && site.includes("工单自定义字段"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.7.1、迁移至 0085",
  readme.includes("当前版本：**v4.7.1**")
  && readme.includes("## v4.7.1 发布说明")
  && readme.includes("0085_ticket_fields.sql")
  && readme.includes("drizzle/0001–0085"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.7.1",
  actions.indexOf('version: "4.7.1"') > 0
  && actions.indexOf('version: "4.7.1"')
    < actions.indexOf('version: "4.7.0"'));
check("AGENTS.md v4.7.1 口径行",
  read("AGENTS.md").includes("（v4.7.1）：工单自定义字段唯一口径"));
check("唯一口径接线（定义/填写/校验/列表下发）",
  actions.includes("listTicketFieldDefs: defineAction")
  && actions.includes("saveTicketFieldDef: defineAction")
  && actions.includes("deleteTicketFieldDef: defineAction")
  && actions.includes("setTicketFieldValues: defineAction")
  && actions.includes("function validateTicketFieldValues")
  && actions.includes("async function writeTicketFieldValues")
  && actions.includes("fieldValues: fieldValueMap.get(r.id)"));
check("级联接线（合并/删单/清演示/擦除/改名/CSV/访客剥离）",
  actions.includes("movedFieldValues")
  && actions.includes("DELETE FROM ticket_field_values")
  && actions.includes("db.delete(schema.ticketFieldValues)")
  && actions.includes("字段:${d.name}")
  && actions.includes("fieldValues: undefined"));
check("迁移 0085 双份一致且建两表与唯一索引",
  existsSync(join(root, "drizzle/0085_ticket_fields.sql"))
  && existsSync(join(root, "migrations/0085_ticket_fields.sql"))
  && read("drizzle/0085_ticket_fields.sql")
    === read("migrations/0085_ticket_fields.sql")
  && read("drizzle/0085_ticket_fields.sql")
    .includes("CREATE TABLE ticket_field_defs")
  && read("drizzle/0085_ticket_fields.sql")
    .includes("CREATE TABLE ticket_field_values")
  && read("drizzle/0085_ticket_fields.sql")
    .includes("idx_ticket_field_values_unique"));
const runner = read("server/src/runner.ts");
check("runner 审计登记字段定义/填写且开放 API 带 fieldValues",
  runner.includes('saveTicketFieldDef: "保存工单字段"')
  && runner.includes('setTicketFieldValues: "填写工单字段"')
  && runner.includes("fieldValues: fvByTicket.get(r.id)"));
const app = read("client/src/App.tsx");
check("前端工单字段面板/表单填写/字段筛选/卡片胶囊",
  app.includes("api.listTicketFieldDefs")
  && app.includes("api.saveTicketFieldDef")
  && app.includes("工单自定义字段")
  && app.includes("按工单字段筛选")
  && app.includes("t.fieldValues.map"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v471-"));
const dataDir = join(work, "data");
const port = 47160 + Math.floor(Math.random() * 200);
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
const ticketOf = async (S, id, extra = {}) => {
  const list = dataOf(await action("listTickets", { ...S, ...extra }));
  return (list.items ?? []).find((t) => t.id === id);
};

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit471!",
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
  check("/health 版本 4.7.1", health?.version === "4.7.1",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit471!",
    "AdminPass471!") };
  await action("createAccount", { ...S,
    account: "agent1-471@example.com", name: "客服甲471",
    role: "agent", password: "Agent1Init471!" });
  await action("createAccount", { ...S,
    account: "agent2-471@example.com", name: "客服乙471",
    role: "agent", password: "Agent2Init471!" });
  const A1 = { sessionToken: await loginAs("agent1-471@example.com",
    "Agent1Init471!", "Agent1Pass471!") };
  const A2 = { sessionToken: await loginAs("agent2-471@example.com",
    "Agent2Init471!", "Agent2Pass471!") };

  // A：定义权限与校验
  const anon = await action("listTicketFieldDefs", {});
  check("未登录列字段定义拒绝", anon.status >= 400, errOf(anon));
  const agentDef = await action("saveTicketFieldDef", { ...A1,
    name: "订单号", type: "text", required: true });
  check("普通客服不能定义工单字段", agentDef.status >= 400,
    errOf(agentDef));
  const noOpt = await action("saveTicketFieldDef", { ...S,
    name: "故障类型", type: "select", options: [] });
  check("单选无选项拒绝", noOpt.status >= 400
    && errOf(noOpt).includes("至少需要一个选项"), errOf(noOpt));
  const dOrder = dataOf(await action("saveTicketFieldDef", { ...S,
    name: "订单号", type: "text", required: true })).id;
  const dFault = dataOf(await action("saveTicketFieldDef", { ...S,
    name: "故障类型", type: "select",
    options: ["硬件故障", "软件问题"] })).id;
  const dAmount = dataOf(await action("saveTicketFieldDef", { ...S,
    name: "保修金额", type: "number" })).id;
  check("管理员建三型字段（文本必填/单选/数字）",
    dOrder > 0 && dFault > 0 && dAmount > 0,
    JSON.stringify({ dOrder, dFault, dAmount }));
  const dupName = await action("saveTicketFieldDef", { ...S,
    name: "订单号", type: "text" });
  check("字段名重复拒绝", dupName.status >= 400
    && errOf(dupName).includes("已有名为"), errOf(dupName));
  const defsA1 = dataOf(await action("listTicketFieldDefs", A1));
  check("全员可读定义含必填/选项/已填数",
    defsA1.items?.length === 3
    && defsA1.items[0].required === true
    && defsA1.items[1].options.includes("硬件故障")
    && defsA1.items[0].valueCount === 0,
    JSON.stringify(defsA1.items));

  // B：必填建单 + 填写校验 + 列表/搜索/筛选
  const noRequired = await action("saveTicket", { ...A1,
    title: "换货471缺订单号", description: "x",
    contact: "13800000471", priority: "普通" });
  check("手工建单缺必填字段拒绝且不建单",
    noRequired.status >= 400
    && errOf(noRequired).includes("必填字段"),
    errOf(noRequired));
  const badSelect = await action("saveTicket", { ...A1,
    title: "换货471坏选项", description: "x",
    contact: "13800000471", priority: "普通",
    fieldValues: [{ fieldId: dOrder, value: "DD471001" },
      { fieldId: dFault, value: "不存在的选项" }] });
  check("单选值不在选项内拒绝", badSelect.status >= 400
    && errOf(badSelect).includes("请选择已有选项"), errOf(badSelect));
  const t1 = dataOf(await action("saveTicket", { ...A1,
    title: "换货471甲", description: "屏幕碎裂换货",
    contact: "13800000471", priority: "高",
    fieldValues: [{ fieldId: dOrder, value: "DD471001" },
      { fieldId: dFault, value: "硬件故障" },
      { fieldId: dAmount, value: "0123.50" }] }));
  check("带字段值建单成功", t1.id > 0, JSON.stringify(t1));
  await action("claimTicket", { ...A1, id: t1.id, agentName: "客服甲471" });
  const item1 = await ticketOf(S, t1.id);
  check("列表下发 fieldValues（数字规范化）",
    item1?.fieldValues?.length === 3
    && item1.fieldValues.find((f) => f.fieldId === dOrder)
      ?.value === "DD471001"
    && item1.fieldValues.find((f) => f.fieldId === dAmount)
      ?.value === "123.5",
    JSON.stringify(item1?.fieldValues));
  const searchOrder = dataOf(await action("listTickets",
    { ...S, search: "DD471001" }));
  check("按订单号搜索命中", searchOrder.total === 1
    && searchOrder.items[0].id === t1.id,
    JSON.stringify(searchOrder.total));
  const filterSelect = dataOf(await action("listTickets",
    { ...S, fieldId: dFault, fieldValue: "硬件故障" }));
  const filterSelectMiss = dataOf(await action("listTickets",
    { ...S, fieldId: dFault, fieldValue: "软件问题" }));
  const filterText = dataOf(await action("listTickets",
    { ...S, fieldId: dOrder, fieldValue: "47100" }));
  const filterFilled = dataOf(await action("listTickets",
    { ...S, fieldId: dAmount, fieldValue: "" }));
  const filterBadField = await action("listTickets",
    { ...S, fieldId: 99999, fieldValue: "x" });
  check("按字段筛选（单选精确/文本包含/留空看已填/未知字段拒绝）",
    filterSelect.total === 1 && filterSelectMiss.total === 0
    && filterText.total === 1 && filterFilled.total === 1
    && filterBadField.status >= 400,
    JSON.stringify({ a: filterSelect.total,
      b: filterSelectMiss.total, c: filterText.total,
      d: filterFilled.total }));

  // C：填写权限/必填不可清空/处理记录与关注通知不带值
  await action("setTicketWatcher", { ...A2, ticketId: t1.id,
    watching: true });
  const otherSet = await action("setTicketFieldValues", { ...A2,
    ticketId: t1.id,
    values: [{ fieldId: dFault, value: "软件问题" }] });
  check("他人名下工单不能填字段", otherSet.status >= 400,
    errOf(otherSet));
  const clearRequired = await action("setTicketFieldValues", { ...A1,
    ticketId: t1.id, values: [{ fieldId: dOrder, value: "" }] });
  check("必填字段不可清空", clearRequired.status >= 400
    && errOf(clearRequired).includes("必填字段"),
    errOf(clearRequired));
  const setOk = dataOf(await action("setTicketFieldValues", { ...A1,
    ticketId: t1.id,
    values: [{ fieldId: dFault, value: "软件问题" }] }));
  check("负责人改字段值成功并回下发",
    setOk.ok === true
    && setOk.fieldValues.find((f) => f.fieldId === dFault)
      ?.value === "软件问题",
    JSON.stringify(setOk));
  const item1b = await ticketOf(S, t1.id);
  check("处理记录只记字段名不记值",
    (item1b?.events ?? []).some((e) =>
      e.detail.includes("更新了工单字段：故障类型"))
    && !(item1b?.events ?? []).some((e) =>
      e.detail.includes("DD471001")),
    JSON.stringify((item1b?.events ?? []).map((e) => e.detail)));
  const notesA2 = dataOf(await action("listNotifications", A2))
    .items ?? [];
  const watcherNote = notesA2.find((x) =>
    x.title === "关注的工单有新进展"
    && x.body.includes("更新了工单字段"));
  check("关注人收字段更新通知且不带字段值",
    Boolean(watcherNote) && !watcherNote.body.includes("软件问题")
    && !watcherNote.body.includes("DD471001"),
    JSON.stringify(notesA2.map((x) => x.body)));

  // D：编辑带值 / 访客剥离不拦截
  const editOk = await action("saveTicket", { ...A1, id: t1.id,
    title: "换货471甲", description: "屏幕碎裂换货",
    contact: "13800000471", priority: "高", status: "处理中",
    fieldValues: [{ fieldId: dOrder, value: "DD471001" },
      { fieldId: dFault, value: "硬件故障" },
      { fieldId: dAmount, value: "200" }] });
  const item1c = await ticketOf(S, t1.id);
  check("编辑工单带 fieldValues 同步更新",
    editOk.status < 400
    && item1c?.fieldValues.find((f) => f.fieldId === dAmount)
      ?.value === "200",
    errOf(editOk) + JSON.stringify(item1c?.fieldValues));
  const vis = dataOf(await action("visitorStart",
    { visitorName: "字段访客471", contact: "field471@example.com" }));
  const visTicket = dataOf(await action("saveTicket", {
    visitorToken: vis.visitorToken, conversationId: vis.id,
    title: "访客留言471", description: "想换货",
    contact: "field471@example.com",
    fieldValues: [{ fieldId: dOrder, value: "FAKE471" }] }));
  const visItem = await ticketOf(S, visTicket.id);
  check("访客留言不被必填拦截且自填字段值被剥离",
    visTicket.id > 0 && (visItem?.fieldValues ?? []).length === 0,
    JSON.stringify({ visTicket, fv: visItem?.fieldValues }));

  // E：停用/改类型/删在用选项/删定义
  const retype = await action("saveTicketFieldDef", { ...S,
    id: dOrder, name: "订单号", type: "number", required: true });
  check("已有填写值不能改类型", retype.status >= 400
    && errOf(retype).includes("不能修改类型"), errOf(retype));
  const dropOption = await action("saveTicketFieldDef", { ...S,
    id: dFault, name: "故障类型", type: "select",
    options: ["软件问题"] });
  check("不能删在用选项", dropOption.status >= 400
    && errOf(dropOption).includes("已有工单填写"),
    errOf(dropOption));
  await action("saveTicketFieldDef", { ...S, id: dAmount,
    name: "保修金额", type: "number", enabled: false });
  const setDisabled = await action("setTicketFieldValues", { ...A1,
    ticketId: t1.id, values: [{ fieldId: dAmount, value: "300" }] });
  const item1d = await ticketOf(S, t1.id);
  check("停用字段不能新填但存量值保留展示",
    setDisabled.status >= 400
    && errOf(setDisabled).includes("已停用")
    && item1d?.fieldValues.find((f) => f.fieldId === dAmount)
      ?.value === "200",
    errOf(setDisabled));
  const delDef = dataOf(await action("deleteTicketFieldDef",
    { ...S, id: dAmount }));
  const item1e = await ticketOf(S, t1.id);
  check("删定义连带删填写值并明示计数",
    delDef.ok === true && delDef.deletedValues === 1
    && !(item1e?.fieldValues ?? []).some((f) => f.fieldId === dAmount),
    JSON.stringify(delDef));

  // F：合并迁入空缺处、冲突认保留单
  const t2 = dataOf(await action("saveTicket", { ...A1,
    title: "换货471乙重复", description: "重复单",
    contact: "13800000471", priority: "普通",
    fieldValues: [{ fieldId: dOrder, value: "DD471002" },
      { fieldId: dFault, value: "软件问题" }] }));
  const t3 = dataOf(await action("saveTicket", { ...A1,
    title: "换货471丙保留", description: "保留单",
    contact: "13800000471", priority: "普通",
    fieldValues: [{ fieldId: dOrder, value: "DD471003" }] }));
  const merged = dataOf(await action("mergeTickets", { ...A1,
    sourceId: t2.id, targetId: t3.id }));
  const item3 = await ticketOf(S, t3.id);
  check("合并字段值迁入空缺处、冲突保留保留单",
    merged.movedFieldValues === 1
    && item3?.fieldValues.find((f) => f.fieldId === dOrder)
      ?.value === "DD471003"
    && item3?.fieldValues.find((f) => f.fieldId === dFault)
      ?.value === "软件问题",
    JSON.stringify({ merged: merged.movedFieldValues,
      fv: item3?.fieldValues }));
  const setMerged = await action("setTicketFieldValues", { ...A1,
    ticketId: t2.id, values: [{ fieldId: dFault, value: "硬件故障" }] });
  check("已合并源单不能填字段", setMerged.status >= 400,
    errOf(setMerged));

  // G：CSV 往返 + 开放 API
  const exported = dataOf(await action("exportTicketsCsv", { ...S }));
  check("CSV 导出含字段列与值",
    exported.csv?.includes("字段:订单号")
    && exported.csv?.includes("DD471001"),
    (exported.csv ?? "").slice(0, 200));
  const reimport = dataOf(await action("importTicketsCsv",
    { ...S, csv: exported.csv }));
  check("CSV 整份导回同字段值跳过不重复建单",
    reimport.imported === 0 && reimport.skipped >= 3,
    JSON.stringify(reimport));
  const badCsv = "标题,字段:订单号,字段:故障类型,字段:未知字段471\r\n"
    + "坏值工单471,DD471009,不存在的选项,x\r\n"
    + "好值工单471,DD471010,硬件故障,y";
  const badImport = dataOf(await action("importTicketsCsv",
    { ...S, csv: badCsv }));
  const goodSearch = dataOf(await action("listTickets",
    { ...S, search: "DD471010" }));
  check("CSV 字段值不合类型整行 invalid、未知列忽略、好行导入可搜",
    badImport.imported === 1 && badImport.invalid === 1
    && goodSearch.total === 1,
    JSON.stringify({ badImport, total: goodSearch.total }));
  const apiKey = dataOf(await action("createApiKey", { ...S,
    name: "字段同步471", scopes: ["tickets:read"],
    expiresInDays: 90 }));
  const openRes = await fetch(`${base}/open-api/v1/tickets?limit=50`,
    { headers: { "x-api-key": apiKey.apiKey ?? "" } });
  const openBody = await openRes.json().catch(() => ({}));
  const openItem = (openBody.items ?? []).find((x) => x.id === t1.id);
  check("开放 API 工单同步带 fieldValues",
    openRes.status === 200
    && (openItem?.fieldValues ?? []).some((f) =>
      f.name === "订单号" && f.value === "DD471001"),
    JSON.stringify(openItem?.fieldValues));

  // H：演示拒绝 + 删单级联 + 审计
  await action("loadDemo", S);
  const withDemo = dataOf(await action("listTickets",
    { ...S, includeDemo: true }));
  const demoTicket = (withDemo.items ?? []).find((t) => t.isDemo);
  const setDemo = demoTicket
    ? await action("setTicketFieldValues", { ...S,
        ticketId: demoTicket.id,
        values: [{ fieldId: dFault, value: "硬件故障" }] })
    : { status: 0, body: {} };
  check("演示工单不能填字段",
    Boolean(demoTicket) && setDemo.status >= 400,
    errOf(setDemo));
  await action("deleteTicket", { ...S, id: t1.id });
  const deletedRows = dbAll(
    "SELECT COUNT(*) AS n FROM ticket_field_values WHERE ticket_id = ?",
    t1.id);
  check("删工单连带删字段值", deletedRows[0]?.n === 0,
    JSON.stringify(deletedRows));
  const audit = dataOf(await action("listAuditLogs", S));
  const auditText = JSON.stringify(audit);
  check("字段定义/填写进操作审计只记编号不记值",
    auditText.includes("保存工单字段")
    && auditText.includes("填写工单字段")
    && auditText.includes(`ticketId=#${t1.id}`)
    && !auditText.includes("DD471001"),
    auditText.slice(0, 300));
} finally {
  if (proc) proc.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
