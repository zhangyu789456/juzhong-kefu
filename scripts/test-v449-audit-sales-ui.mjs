// v4.4.9 回归：周期工单（每月巡检/对账/回访自动建单）。
// 改前实测（v4.4.8 本地服务）：管理员调
// listRecurringTickets/saveRecurringTicket/
// deleteRecurringTicket 均 400 未知接口，重复性跟进只能
// 逐次手动新建工单、漏建即漏跟进。现专业版周期计划
// 到期懒扫描生成（错过多个周期只补一张）。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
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
check("package.json 版本 4.4.9",
  JSON.parse(read("package.json")).version === "4.4.9");
check("update-core CURRENT_VERSION 4.4.9",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.4.9"'));
const site = read("website/index.html");
check("官网 v4.4.9 与 v4.4<em>.9</em> 且无旧版、含周期工单说明",
  site.includes("v4.4.9") && site.includes("v4.4<em>.9</em>")
  && !site.includes("v4.4.8") && site.includes("周期工单"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.4.9、迁移至 0063",
  readme.includes("当前版本：**v4.4.9**")
  && readme.includes("## v4.4.9 发布说明")
  && readme.includes("0063_recurring_tickets.sql"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.4.9",
  actions.indexOf('version: "4.4.9"') > 0
  && actions.indexOf('version: "4.4.9"')
    < actions.indexOf('version: "4.4.8"'));
check("AGENTS.md v4.4.9 口径行",
  read("AGENTS.md").includes("（v4.4.9）：周期工单唯一口径"));
check("唯一口径接线（scanRecurringTickets+三接口+擦除连带）",
  actions.includes("async function scanRecurringTicketsInner")
  && actions.includes("listRecurringTickets: defineAction")
  && actions.includes("saveRecurringTicket: defineAction")
  && actions.includes("deleteRecurringTicket: defineAction")
  && actions.includes("recurringIds"));
check("迁移 0063 双份一致",
  read("drizzle/0063_recurring_tickets.sql")
    === read("migrations/0063_recurring_tickets.sql")
  && read("drizzle/0063_recurring_tickets.sql")
    .includes("CREATE TABLE IF NOT EXISTS recurring_tickets"));
const runner = read("server/src/runner.ts");
check("runner 只读登记+审计标签",
  runner.includes('"listRecurringTickets"')
  && runner.includes('saveRecurringTicket: "保存周期工单计划"'));
check("专业版门控 recurringTickets",
  read("server/src/licence-core.ts").includes('"recurringTickets"')
  && actions.includes('requirePro(ctx, "recurringTickets")'));
const app = read("client/src/App.tsx");
check("前端周期区+徽标接线",
  app.includes("周期工单")
  && app.includes("api.listRecurringTickets")
  && app.includes("api.saveRecurringTicket")
  && app.includes('source === "recurring"'));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v449-"));
const port = 44900 + Math.floor(Math.random() * 300);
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
const iso = (ms) => new Date(ms).toISOString();
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass449!",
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
  check("/health 版本 4.4.9", health?.version === "4.4.9",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs(
    "admin", "TestPass449!", "NewPass449!") };
  await action("createAccount", { ...S,
    account: "a449@example.com", name: "客服甲449",
    role: "agent", password: "AgentInit449!" });
  const A = { sessionToken: await loginAs(
    "a449@example.com", "AgentInit449!", "AgentPass449!") };
  const now = Date.now();
  const day = 86400000;

  const empty = dataOf(await action("listRecurringTickets", S));
  check("试用期专业版全开、计划为空",
    empty.proFeatures === true && empty.total === 0,
    JSON.stringify(empty));

  // 权限与校验
  const agentSave = await action("saveRecurringTicket", { ...A,
    title: "客服自建449", cadence: "monthly",
    nextRunAt: iso(now + day) });
  check("普通客服不能新建周期计划", agentSave.status !== 200,
    errOf(agentSave));
  const visitorList = await action("listRecurringTickets", {});
  check("访客无周期计划入口", visitorList.status !== 200,
    errOf(visitorList));
  const badVar = await action("saveRecurringTicket", { ...S,
    title: "{订单号} 对账449", cadence: "monthly",
    nextRunAt: iso(now + day) });
  check("未知占位保存拒绝并指明变量口径",
    badVar.status !== 200 && errOf(badVar).includes("{日期}"),
    errOf(badVar));
  const badOwner = await action("saveRecurringTicket", { ...S,
    title: "巡检449", owner: "不存在的人449", cadence: "monthly",
    nextRunAt: iso(now + day) });
  check("负责人不在坐席名单拒绝",
    badOwner.status !== 200 && errOf(badOwner).includes("坐席名单"),
    errOf(badOwner));
  const badTime = await action("saveRecurringTicket", { ...S,
    title: "巡检449", cadence: "monthly", nextRunAt: "不是时间" });
  check("下次生成时刻格式不对拒绝",
    badTime.status !== 200 && errOf(badTime).includes("格式"),
    errOf(badTime));
  const farTime = await action("saveRecurringTicket", { ...S,
    title: "巡检449", cadence: "monthly",
    nextRunAt: iso(now + 400 * day) });
  check("下次生成超过一年拒绝",
    farTime.status !== 200 && errOf(farTime).includes("一年"),
    errOf(farTime));

  // 每月计划错过约 3 个周期：只补一张、变量替换、通知负责人
  const monthly = dataOf(await action("saveRecurringTicket", { ...S,
    title: "{月份} 客户回访巡检449",
    description: "{日期} 回访重点客户449",
    priority: "高", owner: "客服甲449", cadence: "monthly",
    intervalCount: 1, nextRunAt: iso(now - 95 * day), enabled: true }));
  check("保存到期计划立即补建一张",
    monthly.id > 0 && monthly.generatedTicketId > 0
    && new Date(monthly.nextRunAt).getTime() > now,
    JSON.stringify(monthly));
  const tickets1 = dataOf(await action("listTickets",
    { ...S, search: "客户回访巡检449" }));
  const gen = (tickets1.items ?? [])[0];
  const beijingMonth = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit",
  }).format(new Date()).slice(0, 7);
  check("生成工单来源/负责人/状态/SLA/月份变量正确",
    tickets1.total === 1 && gen?.source === "recurring"
    && gen?.owner === "客服甲449" && gen?.status === "待处理"
    && gen?.title === `${beijingMonth} 客户回访巡检449`
    && gen?.slaResolveDueAt
    && new Date(gen.slaResolveDueAt) > new Date(gen.createdAt),
    JSON.stringify(gen).slice(0, 400));
  check("处理记录明示错过周期只补一张",
    (gen?.events ?? []).some((e) => e.detail.includes("只补本张")),
    JSON.stringify(gen?.events));
  const agentNotices = dataOf(await action("listNotifications", A));
  check("负责人收到周期工单生成通知",
    (agentNotices.items ?? []).some(
      (n) => n.title === "周期工单已生成"
        && n.body.includes(`#${gen?.id}`)),
    JSON.stringify(agentNotices).slice(0, 300));

  // 重复读取不重复生成
  await action("listRecurringTickets", S);
  await action("listTickets", S);
  const plans1 = dataOf(await action("listRecurringTickets", A));
  const plan1 = (plans1.items ?? []).find((x) => x.id === monthly.id);
  const ticketsAgain = dataOf(await action("listTickets",
    { ...S, search: "客户回访巡检449" }));
  check("普通客服可见计划、重复扫描不重复生成",
    plan1?.runCount === 1 && plan1?.lastTicketId === gen?.id
    && ticketsAgain.total === 1,
    JSON.stringify({ plan1, total: ticketsAgain.total }));

  // 停用计划到期不生成；启用后补建未认领并通知管理员
  const paused = dataOf(await action("saveRecurringTicket", { ...S,
    title: "每周对账449", cadence: "weekly", intervalCount: 1,
    nextRunAt: iso(now - day), enabled: false }));
  check("停用计划到期不生成",
    paused.id > 0 && !paused.generatedTicketId,
    JSON.stringify(paused));
  const resumed = dataOf(await action("saveRecurringTicket", { ...S,
    id: paused.id, title: "每周对账449", cadence: "weekly",
    intervalCount: 1, nextRunAt: iso(now - day), enabled: true }));
  const weeklyTickets = dataOf(await action("listTickets",
    { ...S, search: "每周对账449" }));
  check("启用后补建未认领工单进公共池",
    resumed.generatedTicketId > 0 && weeklyTickets.total === 1
    && weeklyTickets.items?.[0]?.owner === ""
    && weeklyTickets.items?.[0]?.source === "recurring",
    JSON.stringify(weeklyTickets).slice(0, 300));
  const adminNotices = dataOf(await action("listNotifications", S));
  check("未认领生成通知管理员",
    (adminNotices.items ?? []).some(
      (n) => n.title === "周期工单已生成"
        && n.body.includes("每周对账449")),
    JSON.stringify(adminNotices).slice(0, 300));

  // 每 2 天间隔推进
  const daily = dataOf(await action("saveRecurringTicket", { ...S,
    title: "隔日巡检449", cadence: "daily", intervalCount: 2,
    nextRunAt: iso(now - day), enabled: true }));
  check("每 2 天计划生成且下次推进到未来 2 天内",
    daily.generatedTicketId > 0
    && new Date(daily.nextRunAt).getTime() > now
    && new Date(daily.nextRunAt).getTime() <= now + 2 * day + 60000,
    JSON.stringify(daily));

  // 删除计划：普通客服拒绝、管理员删除后已生成工单保留
  const agentDelete = await action("deleteRecurringTicket",
    { ...A, id: daily.id });
  check("普通客服不能删除周期计划", agentDelete.status !== 200,
    errOf(agentDelete));
  const deleted = await action("deleteRecurringTicket",
    { ...S, id: daily.id });
  const dailyTickets = dataOf(await action("listTickets",
    { ...S, search: "隔日巡检449" }));
  check("删除计划后已生成工单保留",
    deleted.status === 200 && dailyTickets.total === 1,
    errOf(deleted));

  // CSV 来源往返
  const exp = dataOf(await action("exportTicketsCsv",
    { ...S, search: "客户回访巡检449" }));
  check("工单 CSV 导出来源为周期工单",
    typeof exp.csv === "string" && exp.csv.includes("周期工单"),
    JSON.stringify(exp).slice(0, 200));
  const impCsv = "工单ID,标题,描述,联系方式,优先级,状态,负责人,来源,关联对话ID,父工单ID,创建时间,更新时间\n"
    + ",导入周期单449,导回核对,,普通,待处理,,周期工单,,,,\n";
  const imp = dataOf(await action("importTicketsCsv",
    { ...S, csv: impCsv }));
  const imported = dataOf(await action("listTickets",
    { ...S, search: "导入周期单449" }));
  check("工单 CSV 导回来源周期工单不丢",
    imp.imported === 1
    && imported.items?.[0]?.source === "recurring",
    JSON.stringify({ imp, imported }).slice(0, 300));

  // 客户擦除连带删同联系方式计划
  const visitor = dataOf(await action("visitorStart",
    { visitorName: "擦除客户449", memberId: "M449",
      contact: "13800000449" }));
  check("擦除对照客户建会话", visitor.id > 0,
    JSON.stringify(visitor).slice(0, 200));
  const erasePlan = dataOf(await action("saveRecurringTicket", { ...S,
    title: "擦除客户月访449", contact: "+86 138-0000-0449",
    cadence: "monthly", nextRunAt: iso(now + 30 * day),
    enabled: true }));
  const preview = dataOf(await action("previewCustomerErasure",
    { ...S, customerKey: "member:M449" }));
  check("擦除预览计周期计划",
    preview.recurringTickets === 1, JSON.stringify(preview));
  const erased = dataOf(await action("eraseCustomerData",
    { ...S, customerKey: "member:M449", confirmName: "擦除客户449" }));
  const plansAfter = dataOf(await action("listRecurringTickets", S));
  check("擦除后同联系方式计划删除、其他计划保留",
    erased.recurringTickets === 1
    && !(plansAfter.items ?? []).some((x) => x.id === erasePlan.id)
    && (plansAfter.items ?? []).some((x) => x.id === monthly.id),
    JSON.stringify({ erased, total: plansAfter.total }));

  // 审计：只记编号不记标题/联系方式
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "周期工单" }));
  const auditText = JSON.stringify(audit);
  check("保存/删除进审计且不记标题联系方式",
    (audit.items ?? []).some(
      (x) => x.action === "saveRecurringTicket")
    && (audit.items ?? []).some(
      (x) => x.action === "deleteRecurringTicket")
    && !auditText.includes("客户回访巡检449")
    && !auditText.includes("13800000449"),
    auditText.slice(0, 400));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
