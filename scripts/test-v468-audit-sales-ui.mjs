// v4.6.8 回归：工单模板（高频售后一键套用建单，
// 默认负责人直接接单）。改前实测（v4.6.7 本地服务）：
// listTicketTemplates/saveTicketTemplate/
// deleteTicketTemplate 均 400 未知接口，saveTicket 带
// templateId 且标题留空被标题校验拒绝。现管理员维护、
// 全员套用唯一口径+负责人复检/请假回落公共池同步。
// 运行前先 build。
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
check("package.json 版本 4.6.8",
  JSON.parse(read("package.json")).version === "4.6.8");
check("update-core CURRENT_VERSION 4.6.8",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.6.8"'));
const site = read("website/index.html");
check("官网 v4.6.8 与 v4.6<em>.8</em> 且无旧版、含工单模板功能行",
  site.includes("v4.6.8") && site.includes("v4.6<em>.8</em>")
  && !site.includes("4.6.7") && site.includes("工单模板"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.6.8、迁移至 0082",
  readme.includes("当前版本：**v4.6.8**")
  && readme.includes("## v4.6.8 发布说明")
  && readme.includes("0082_ticket_templates.sql")
  && readme.includes("drizzle/0001–0082"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.6.8",
  actions.indexOf('version: "4.6.8"') > 0
  && actions.indexOf('version: "4.6.8"')
    < actions.indexOf('version: "4.6.7"'));
check("AGENTS.md v4.6.8 口径行",
  read("AGENTS.md").includes("（v4.6.8）：工单模板唯一口径"));
check("唯一口径接线（维护/清单/套用/负责人复检）",
  actions.includes("listTicketTemplates: defineAction")
  && actions.includes("saveTicketTemplate: defineAction")
  && actions.includes("deleteTicketTemplate: defineAction")
  && actions.includes("async function resolveTicketTemplateOwner")
  && actions.includes("templateId: z.number().int().positive().optional()"));
check("级联接线（改名/移除成员模板连带）",
  actions.includes("schema.ticketTemplates).set({ defaultOwner: newName })")
  && actions.includes("schema.ticketTemplates)\n        .set({ defaultOwner: \"\""));
check("迁移 0082 双份一致且建 ticket_templates",
  existsSync(join(root, "drizzle/0082_ticket_templates.sql"))
  && existsSync(join(root, "migrations/0082_ticket_templates.sql"))
  && read("drizzle/0082_ticket_templates.sql")
    === read("migrations/0082_ticket_templates.sql")
  && read("drizzle/0082_ticket_templates.sql")
    .includes("CREATE TABLE ticket_templates"));
const runner = read("server/src/runner.ts");
check("runner 审计登记+模板清单只读",
  runner.includes('saveTicketTemplate: "保存工单模板"')
  && runner.includes('deleteTicketTemplate: "删除工单模板"')
  && runner.includes('"listTicketTemplates", // v4.6.8'));
const app = read("client/src/App.tsx");
check("前端模板面板/套用建单/表单选择",
  app.includes("api.listTicketTemplates")
  && app.includes("api.saveTicketTemplate")
  && app.includes("api.deleteTicketTemplate")
  && app.includes("工单模板")
  && app.includes("套用建单")
  && app.includes("选择工单模板"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v468-"));
const dataDir = join(work, "data");
const port = 46850 + Math.floor(Math.random() * 200);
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
const H = 3600000, D = 86400000;
const iso = (ms) => new Date(ms).toISOString();
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit468!",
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
  check("/health 版本 4.6.8", health?.version === "4.6.8",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit468!",
    "AdminPass468!") };
  for (const [n, label] of [[1, "甲"], [2, "乙"]]) {
    await action("createAccount", { ...S,
      account: `agent${n}-468@example.com`, name: `客服${label}468`,
      role: "agent", password: `Agent${n}Init468!` });
  }
  const A1 = { sessionToken: await loginAs("agent1-468@example.com",
    "Agent1Init468!", "Agent1Pass468!") };
  const A2 = { sessionToken: await loginAs("agent2-468@example.com",
    "Agent2Init468!", "Agent2Pass468!") };

  // A：权限与保存校验
  const agentSave = await action("saveTicketTemplate", { ...A2,
    name: "普通客服模板468", title: "不该建成" });
  check("普通客服维护模板拒绝", agentSave.status >= 400,
    errOf(agentSave));
  const noAuth = await action("listTicketTemplates", {});
  check("未登录看模板清单拒绝", noAuth.status >= 400, errOf(noAuth));
  const tpl = dataOf(await action("saveTicketTemplate", { ...S,
    name: "退货退款468", title: "退货退款处理 {月份}",
    description: "先核对订单号468要点，再确认退款原路返回",
    priority: "高", defaultOwner: "客服甲468" }));
  check("管理员新建模板成功", tpl.id > 0, JSON.stringify(tpl));
  const dupName = await action("saveTicketTemplate", { ...S,
    name: "退货退款468", title: "另一张" });
  check("同名模板拒绝",
    dupName.status >= 400 && errOf(dupName).includes("同名"),
    errOf(dupName));
  const latin = dataOf(await action("saveTicketTemplate", { ...S,
    name: "Refund468", title: "Refund follow-up" }));
  const dupCase = await action("saveTicketTemplate", { ...S,
    name: "refund468", title: "dup" });
  check("大小写异写法同名拒绝",
    latin.id > 0 && dupCase.status >= 400
    && errOf(dupCase).includes("同名"), errOf(dupCase));
  const badVar = await action("saveTicketTemplate", { ...S,
    name: "坏变量468", title: "处理 {订单号}" });
  check("未知占位保存拒绝",
    badVar.status >= 400 && errOf(badVar).includes("未知占位"),
    errOf(badVar));
  const badOwner = await action("saveTicketTemplate", { ...S,
    name: "坏负责人468", title: "标题", defaultOwner: "不存在的人468" });
  check("默认负责人不在坐席名单拒绝",
    badOwner.status >= 400 && errOf(badOwner).includes("不在启用坐席"),
    errOf(badOwner));
  const disabledTpl = dataOf(await action("saveTicketTemplate", { ...S,
    name: "停用模板468", title: "停用标题468", enabled: false }));
  const agentList = dataOf(await action("listTicketTemplates", A2));
  const adminList = dataOf(await action("listTicketTemplates", S));
  check("普通客服只见启用模板、管理员见停用模板",
    (agentList.items ?? []).some((x) => x.id === tpl.id)
    && !(agentList.items ?? []).some((x) => x.id === disabledTpl.id)
    && (adminList.items ?? []).some((x) => x.id === disabledTpl.id
      && x.enabled === false),
    JSON.stringify((agentList.items ?? []).map((x) => x.name)));

  // B：套用建单（留空认模板+变量替换+负责人挂名通知）
  const applied = dataOf(await action("saveTicket", { ...A2,
    templateId: tpl.id, title: "", description: "",
    contact: "buyer468@example.com" }));
  check("套用建单回负责人与模板名",
    applied.id > 0 && applied.owner === "客服甲468"
    && applied.templateName === "退货退款468",
    JSON.stringify(applied));
  const tickets1 = dataOf(await action("listTickets", S));
  const t1 = (tickets1.items ?? []).find((x) => x.id === applied.id);
  check("套用工单标题变量替换/描述/优先级/负责人",
    /^退货退款处理 \d{4}-\d{2}$/.test(t1?.title ?? "")
    && (t1?.description ?? "").includes("订单号468要点")
    && t1?.priority === "高" && t1?.owner === "客服甲468"
    && t1?.contact === "buyer468@example.com",
    JSON.stringify(t1));
  check("处理记录留模板名与负责人",
    (t1?.events ?? []).some((e) => e.detail.includes("套用工单模板")
      && e.detail.includes("退货退款468")
      && e.detail.includes("客服甲468")),
    JSON.stringify(t1?.events));
  const notesA1 = dataOf(await action("listNotifications", A1));
  check("默认负责人收指派通知",
    (notesA1.items ?? []).some((x) =>
      x.title.includes("有新工单指派给你")
      && x.body.includes(`#${applied.id}`)),
    JSON.stringify((notesA1.items ?? []).map((x) => x.title)));
  const listAfter1 = dataOf(await action("listTicketTemplates", S));
  const tplAfter1 = (listAfter1.items ?? []).find((x) => x.id === tpl.id);
  check("套用次数记 1 且有最近套用时刻",
    tplAfter1?.useCount === 1 && !!tplAfter1?.lastUsedAt,
    JSON.stringify(tplAfter1));

  // C：显式填写优先 + 幂等重试不重复计数
  const overrideArgs = { ...A2, templateId: tpl.id,
    title: "显式标题468", description: "显式描述468",
    priority: "紧急", contact: "buyer468@example.com",
    clientRequestId: "tpl468-override-1" };
  const overridden = dataOf(await action("saveTicket", overrideArgs));
  const retry = dataOf(await action("saveTicket", overrideArgs));
  const tickets2 = dataOf(await action("listTickets", S));
  const t2 = (tickets2.items ?? []).find((x) => x.id === overridden.id);
  check("显式标题/描述/优先级优先、负责人仍认模板",
    t2?.title === "显式标题468" && t2?.description === "显式描述468"
    && t2?.priority === "紧急" && t2?.owner === "客服甲468",
    JSON.stringify(t2));
  const listAfter2 = dataOf(await action("listTicketTemplates", S));
  check("幂等重试同单且套用次数只记 2",
    retry.id === overridden.id
    && (listAfter2.items ?? []).find((x) => x.id === tpl.id)
      ?.useCount === 2,
    JSON.stringify(retry));

  // D：边界拒绝
  const emptyTitle = await action("saveTicket", { ...A2, title: "" });
  check("无模板空标题建单拒绝",
    emptyTitle.status >= 400 && errOf(emptyTitle).includes("标题不能为空"),
    errOf(emptyTitle));
  const editWithTpl = await action("saveTicket", { ...S,
    id: applied.id, templateId: tpl.id, title: t1.title,
    description: t1.description, contact: t1.contact,
    priority: t1.priority, status: t1.status });
  check("编辑已有工单带模板拒绝",
    editWithTpl.status >= 400 && errOf(editWithTpl).includes("只用于新建"),
    errOf(editWithTpl));
  const applyDisabled = await action("saveTicket", { ...A2,
    templateId: disabledTpl.id, title: "" });
  check("套用停用模板拒绝",
    applyDisabled.status >= 400 && errOf(applyDisabled).includes("已停用"),
    errOf(applyDisabled));
  const applyMissing = await action("saveTicket", { ...A2,
    templateId: 999999, title: "" });
  check("套用不存在模板拒绝",
    applyMissing.status >= 400 && errOf(applyMissing).includes("不存在"),
    errOf(applyMissing));
  const agentDelete = await action("deleteTicketTemplate",
    { ...A2, id: latin.id });
  check("普通客服删除模板拒绝", agentDelete.status >= 400,
    errOf(agentDelete));

  // E：访客隔离（templateId 剥离、标题仍必填、优先级固定）
  const vis = dataOf(await action("visitorStart",
    { visitorName: "模板访客468", contact: "vis468@example.com" }));
  const visTicket = dataOf(await action("saveTicket", {
    visitorToken: vis.visitorToken, conversationId: vis.id,
    templateId: tpl.id, title: "访客留言468", priority: "紧急" }));
  const tickets3 = dataOf(await action("listTickets", S));
  const t3 = (tickets3.items ?? []).find((x) => x.id === visTicket.id);
  check("访客留言不认模板（无负责人/优先级固定普通）",
    visTicket.id > 0 && t3?.owner === "" && t3?.priority === "普通"
    && t3?.title === "访客留言468",
    JSON.stringify(t3));
  const visEmpty = await action("saveTicket", {
    visitorToken: vis.visitorToken, conversationId: vis.id,
    templateId: tpl.id, title: "" });
  check("访客空标题留言拒绝（模板不替访客填）",
    visEmpty.status >= 400 && errOf(visEmpty).includes("标题不能为空"),
    errOf(visEmpty));

  // F：默认负责人请假时套用回落公共池
  const now = Date.now();
  const leave = dataOf(await action("saveAgentLeave", { ...A1,
    startsAt: iso(now - H), endsAt: iso(now + D) }));
  const appliedLeave = dataOf(await action("saveTicket", { ...A2,
    templateId: tpl.id, title: "", contact: "buyer468@example.com" }));
  const tickets4 = dataOf(await action("listTickets", S));
  const t4 = (tickets4.items ?? []).find((x) => x.id === appliedLeave.id);
  check("默认负责人请假时未认领进公共池并留痕",
    appliedLeave.owner === "" && t4?.owner === ""
    && (t4?.events ?? []).some((e) =>
      e.detail.includes("正在请假") && e.detail.includes("未认领")),
    JSON.stringify(t4));
  await action("cancelAgentLeave", { ...A1, id: leave.id });

  // G：删模板不影响已建工单 + 改名/移除连带
  const delLatin = await action("deleteTicketTemplate",
    { ...S, id: latin.id });
  const listAfterDel = dataOf(await action("listTicketTemplates", S));
  check("管理员删模板成功且清单不再下发",
    delLatin.status < 400
    && !(listAfterDel.items ?? []).some((x) => x.id === latin.id),
    errOf(delLatin));
  const accounts = dataOf(await action("listAccounts", S));
  const acctA2 = (accounts.items ?? [])
    .find((a) => a.agentName === "客服乙468");
  const tpl2 = dataOf(await action("saveTicketTemplate", { ...S,
    name: "发票重开468", title: "发票重开处理",
    defaultOwner: "客服乙468" }));
  if (acctA2?.id) {
    await action("updateAccount", { ...S, id: acctA2.id,
      name: "客服乙468新", role: "agent",
      email: "agent2-468@example.com" });
    const renamed = dbAll(
      "SELECT default_owner FROM ticket_templates WHERE id = ?",
      tpl2.id);
    check("成员改名连带模板默认负责人",
      renamed[0]?.default_owner === "客服乙468新",
      JSON.stringify(renamed));
    await action("deleteAccount", { ...S, id: acctA2.id });
    const cleared = dbAll(
      "SELECT default_owner FROM ticket_templates WHERE id = ?",
      tpl2.id);
    const tickets5 = dataOf(await action("listTickets", S));
    check("移除成员清模板默认负责人、已建工单保留",
      cleared[0]?.default_owner === ""
      && (tickets5.items ?? []).some((x) => x.id === applied.id),
      JSON.stringify(cleared));
  }

  // H：审计不带模板文案
  const audit = dataOf(await action("listAuditLogs", S));
  const auditText = JSON.stringify(audit);
  check("保存/删除进操作审计且不带模板文案",
    auditText.includes("保存工单模板")
    && auditText.includes("删除工单模板")
    && !auditText.includes("订单号468要点"),
    auditText.slice(0, 300));
} finally {
  if (proc) proc.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
