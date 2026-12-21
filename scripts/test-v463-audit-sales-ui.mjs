// v4.6.3 回归：工单等待客户回复（等客户补资料时 SLA
// 暂停，不再把客户等待算成客服逾期）。改前实测
// （v4.6.2 本地服务）：建处理中工单调
// setTicketWaitingCustomer 回 400 未知接口、tickets 无
// waiting_customer_since 列，把解决到期回拨到过去后
// listTickets sla=overdue 且负责人收到「工单 SLA 已
// 逾期」通知。现标记等待后 SLA 暂停不提醒，恢复/客户
// 回复/解决时暂停时长顺延到期。运行前先 build。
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
check("package.json 版本 4.6.3",
  JSON.parse(read("package.json")).version === "4.6.3");
check("update-core CURRENT_VERSION 4.6.3",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.6.3"'));
const site = read("website/index.html");
check("官网 v4.6.3 与 v4.6<em>.3</em> 且无旧版、含等待客户功能行",
  site.includes("v4.6.3") && site.includes("v4.6<em>.3</em>")
  && !site.includes("v4.6.2") && site.includes("工单等待客户回复"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.6.3、迁移至 0077",
  readme.includes("当前版本：**v4.6.3**")
  && readme.includes("## v4.6.3 发布说明")
  && readme.includes("0077_ticket_waiting_customer.sql")
  && readme.includes("drizzle/0001–0077"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.6.3",
  actions.indexOf('version: "4.6.3"') > 0
  && actions.indexOf('version: "4.6.3"')
    < actions.indexOf('version: "4.6.2"'));
check("AGENTS.md v4.6.3 口径行",
  read("AGENTS.md").includes("（v4.6.3）：工单等待客户回复唯一口径"));
check("唯一口径接线（结束等待/改优先级/访客回消息自动恢复）",
  actions.includes("function ticketWaitingEndPatch")
  && actions.includes("function ticketPriorityDuePatch")
  && actions.includes("async function resumeWaitingTicketsForConversation")
  && actions.includes("setTicketWaitingCustomer: defineAction")
  && (actions.match(/ticketWaitingEndPatch\(/g) ?? []).length >= 6
  && actions.includes("isNull(schema.tickets.waitingCustomerSince)"));
check("迁移 0077 双份一致且加两列",
  existsSync(join(root, "drizzle/0077_ticket_waiting_customer.sql"))
  && existsSync(join(root, "migrations/0077_ticket_waiting_customer.sql"))
  && read("drizzle/0077_ticket_waiting_customer.sql")
    === read("migrations/0077_ticket_waiting_customer.sql")
  && read("drizzle/0077_ticket_waiting_customer.sql")
    .includes("ADD COLUMN waiting_customer_since")
  && read("drizzle/0077_ticket_waiting_customer.sql")
    .includes("ADD COLUMN sla_paused_total_ms"));
check("runner 审计登记+开放 API 等待字段",
  read("server/src/runner.ts")
    .includes('setTicketWaitingCustomer: "工单等待客户标记"')
  && read("server/src/runner.ts").includes("waiting_customer_since"));
const app = read("client/src/App.tsx");
check("前端等待按钮/页签/暂停胶囊",
  app.includes("SLA 已暂停（等待客户）")
  && app.includes('"等待客户"')
  && app.includes("setTicketWaitingCustomer")
  && app.includes("等待客户自"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v463-"));
const dataDir = join(work, "data");
const port = 46350 + Math.floor(Math.random() * 200);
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
function dbRun(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { db.query(sql).run(...params); } finally { db.close(); }
}
function dbAll(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { return db.query(sql).all(...params); } finally { db.close(); }
}
const HOUR = 3600000;
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit463!",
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
  check("/health 版本 4.6.3", health?.version === "4.6.3",
    JSON.stringify(health));
  const adminTok = await loginAs("admin", "TestInit463!", "AdminPass463!");
  const S = { sessionToken: adminTok };
  await action("createAccount", { ...S,
    account: "agent1-463@example.com", name: "客服甲463",
    role: "agent", password: "Agent1Init463!" });
  await action("createAccount", { ...S,
    account: "agent2-463@example.com", name: "客服乙463",
    role: "agent", password: "Agent2Init463!" });
  const agent1Tok = await loginAs("agent1-463@example.com",
    "Agent1Init463!", "Agent1Pass463!");
  const agent2Tok = await loginAs("agent2-463@example.com",
    "Agent2Init463!", "Agent2Pass463!");
  const A1 = { sessionToken: agent1Tok };
  const A2 = { sessionToken: agent2Tok };
  const ticketOf = async (id, tok = adminTok) => {
    const list = dataOf(await action("listTickets",
      { sessionToken: tok, search: "" }));
    return (list.items ?? []).find((t) => t.id === id);
  };

  // A：建单认领后标记等待；他人不能标记；重复标记幂等
  const a = dataOf(await action("saveTicket", { ...S,
    title: "退货补照片463", description: "已请客户补破损照片",
    contact: "13800000463", priority: "普通", status: "处理中",
    conversationId: null, agentName: "" }));
  await action("claimTicket", { ...A1, id: a.id, agentName: "客服甲463" });
  const otherMark = await action("setTicketWaitingCustomer",
    { ...A2, id: a.id, waiting: true });
  check("他人已认领工单普通客服不能标记等待",
    otherMark.status >= 400 && errOf(otherMark).includes("只有负责人或管理员"),
    errOf(otherMark));
  const visitorMark = await action("setTicketWaitingCustomer",
    { id: a.id, waiting: true });
  check("访客无入口标记等待（未登录拒绝）",
    visitorMark.status >= 400, errOf(visitorMark));
  const marked = dataOf(await action("setTicketWaitingCustomer",
    { ...A1, id: a.id, waiting: true }));
  check("负责人标记等待成功且回等待起点",
    marked.ok === true && marked.waiting === true
    && Boolean(marked.waitingCustomerSince), JSON.stringify(marked));
  const markedAgain = dataOf(await action("setTicketWaitingCustomer",
    { ...A1, id: a.id, waiting: true }));
  check("重复标记幂等（等待起点不变）",
    markedAgain.waitingCustomerSince === marked.waitingCustomerSince,
    JSON.stringify(markedAgain));
  const listA = dataOf(await action("listTickets", S));
  const tA = (listA.items ?? []).find((t) => t.id === a.id);
  check("列表胶囊已暂停+waitingTotal 计数",
    tA?.sla === "paused" && Boolean(tA?.waitingCustomerSince)
    && listA.waitingTotal >= 1,
    JSON.stringify({ sla: tA?.sla, waitingTotal: listA.waitingTotal }));
  const onlyWaiting = dataOf(await action("listTickets",
    { ...S, waitingOnly: true }));
  check("waitingOnly 只看等待客户工单",
    (onlyWaiting.items ?? []).some((t) => t.id === a.id)
    && (onlyWaiting.items ?? []).every((t) => t.waitingCustomerSince),
    JSON.stringify((onlyWaiting.items ?? []).map((t) => t.id)));

  // B：等待中到期已过也不报逾期、不发提醒；恢复顺延到期
  const now0 = Date.now();
  dbRun(`UPDATE tickets SET waiting_customer_since = ?,
    sla_resolve_due_at = ?, sla_first_response_at = ?,
    sla_first_response_due_at = ?, sla_reminded_keys = ''
    WHERE id = ?`,
    now0 - 2 * HOUR, now0 - HOUR, now0 - 3 * HOUR, now0 - 2 * HOUR, a.id);
  const tB = await ticketOf(a.id);
  check("等待中解决到期已过仍标已暂停不报逾期",
    tB?.sla === "paused", JSON.stringify(tB?.sla));
  const notesB = dataOf(await action("listNotifications", A1));
  check("等待中不发 SLA 逾期提醒",
    !(notesB.items ?? []).some((n) => n.title.includes("SLA")
      && n.body.includes(`工单 #${a.id}`)),
    JSON.stringify((notesB.items ?? []).map((n) => n.title)));
  const resumed = dataOf(await action("setTicketWaitingCustomer",
    { ...A1, id: a.id, waiting: false }));
  const dueAfter = Date.parse(resumed.slaResolveDueAt ?? "");
  check("恢复处理后解决到期顺延约 2 小时（回到未来约 1 小时）",
    resumed.waiting === false
    && Math.abs(dueAfter - (now0 + HOUR)) < 5 * 60000
    && Math.abs(resumed.slaPausedTotalMs - 2 * HOUR) < 5 * 60000,
    JSON.stringify(resumed));
  const resumedAgain = dataOf(await action("setTicketWaitingCustomer",
    { ...A1, id: a.id, waiting: false }));
  check("重复恢复幂等（累计暂停不变）",
    resumedAgain.slaPausedTotalMs === resumed.slaPausedTotalMs,
    JSON.stringify(resumedAgain));
  const tB2 = await ticketOf(a.id);
  check("处理记录留标记与恢复痕迹",
    (tB2?.events ?? []).some((e) => e.detail.includes("已标记等待客户回复"))
    && (tB2?.events ?? []).some((e) => e.detail.includes("已恢复处理")),
    JSON.stringify((tB2?.events ?? []).map((e) => e.detail)));

  // C：访客在关联会话回消息自动恢复+通知负责人+访客回流
  const vis = dataOf(await action("visitorStart",
    { visitorName: "等待访客463", contact: "wait463@example.com" }));
  const c = dataOf(await action("saveTicket", { ...S,
    title: "确认地址463", description: "等客户确认收货地址",
    contact: "wait463@example.com", priority: "普通", status: "处理中",
    conversationId: vis.id, agentName: "" }));
  await action("claimTicket", { ...A1, id: c.id, agentName: "客服甲463" });
  await action("setTicketWaitingCustomer", { ...A1, id: c.id, waiting: true });
  const visDetail1 = dataOf(await action("getConversation",
    { id: vis.id, visitorToken: vis.visitorToken }));
  check("标记等待回流访客会话系统消息（只报工单号）",
    (visDetail1.messages ?? []).some((m) => m.sender === "system"
      && m.body.includes(`工单 #${c.id}`)
      && m.body.includes("等待您补充信息")),
    JSON.stringify((visDetail1.messages ?? []).map((m) => m.body)));
  dbRun("UPDATE tickets SET waiting_customer_since = ? WHERE id = ?",
    Date.now() - HOUR, c.id);
  await action("visitorSend", { conversationId: vis.id,
    visitorToken: vis.visitorToken, body: "地址确认好了463" });
  const tC = await ticketOf(c.id);
  check("访客回消息自动结束等待且累计暂停约 1 小时",
    !tC?.waitingCustomerSince
    && Math.abs((tC?.slaPausedTotalMs ?? 0) - HOUR) < 5 * 60000
    && (tC?.events ?? []).some((e) => e.detail.includes("客户已在会话回复")),
    JSON.stringify({ since: tC?.waitingCustomerSince,
      total: tC?.slaPausedTotalMs }));
  const notesC = dataOf(await action("listNotifications", A1));
  check("自动恢复通知负责人",
    (notesC.items ?? []).some((n) => n.title === "客户已回复，工单恢复处理"
      && n.body.includes(`工单 #${c.id}`)),
    JSON.stringify((notesC.items ?? []).map((n) => n.title)));

  // D：等待中解决先顺延到期再判按时；已解决不能再标记
  const d = dataOf(await action("saveTicket", { ...S,
    title: "等待中解决463", description: "", contact: "",
    priority: "普通", status: "处理中", conversationId: null,
    agentName: "" }));
  await action("setTicketWaitingCustomer", { ...S, id: d.id, waiting: true });
  const nowD = Date.now();
  dbRun(`UPDATE tickets SET waiting_customer_since = ?,
    sla_resolve_due_at = ?, sla_first_response_at = ? WHERE id = ?`,
    nowD - 3 * HOUR, nowD - HOUR, nowD - 4 * HOUR, d.id);
  await action("updateTicketStatus",
    { ...S, id: d.id, status: "已解决", agentName: "我" });
  const tD = await ticketOf(d.id);
  check("等待中解决：等待结束、到期顺延后按时解决不报逾期",
    !tD?.waitingCustomerSince && tD?.sla === "normal"
    && Math.abs((tD?.slaPausedTotalMs ?? 0) - 3 * HOUR) < 5 * 60000,
    JSON.stringify({ sla: tD?.sla, total: tD?.slaPausedTotalMs }));
  const markDone = await action("setTicketWaitingCustomer",
    { ...S, id: d.id, waiting: true });
  check("已解决工单不能标记等待",
    markDone.status >= 400 && errOf(markDone).includes("不能标记等待"),
    errOf(markDone));

  // E：等待中改优先级重算到期认暂停累计、不重复顺延
  const e = dataOf(await action("saveTicket", { ...S,
    title: "等待改优先级463", description: "", contact: "",
    priority: "普通", status: "处理中", conversationId: null,
    agentName: "" }));
  await action("setTicketWaitingCustomer", { ...S, id: e.id, waiting: true });
  dbRun("UPDATE tickets SET waiting_customer_since = ? WHERE id = ?",
    Date.now() - 2 * HOUR, e.id);
  const createdE = dbAll(
    "SELECT created_at AS c FROM tickets WHERE id = ?", e.id)[0].c;
  await action("saveTicket", { ...S, id: e.id,
    title: "等待改优先级463", description: "", contact: "",
    priority: "紧急", status: "处理中", conversationId: null,
    agentName: "" });
  const rowE = dbAll(`SELECT sla_resolve_due_at AS due,
    sla_paused_total_ms AS total, waiting_customer_since AS since
    FROM tickets WHERE id = ?`, e.id)[0];
  // 紧急解决时限以设置默认 4 小时计：到期 ≈ 建单+4h+已等待2h
  check("等待中改紧急：到期含已等待 2 小时且仍在等待",
    Math.abs(rowE.due - (createdE + 6 * HOUR)) < 10 * 60000
    && Math.abs(rowE.total - 2 * HOUR) < 5 * 60000
    && rowE.since != null,
    JSON.stringify({ due: rowE.due, createdE, total: rowE.total }));
  const resumedE = dataOf(await action("setTicketWaitingCustomer",
    { ...S, id: e.id, waiting: false }));
  check("改优先级后恢复不重复顺延（累计仍约 2 小时）",
    Math.abs(resumedE.slaPausedTotalMs - 2 * HOUR) < 5 * 60000,
    JSON.stringify(resumedE));

  // F：合并继承等待状态
  const f1 = dataOf(await action("saveTicket", { ...S,
    title: "合并源等待463", description: "源", contact: "merge463@example.com",
    priority: "普通", status: "处理中", conversationId: null,
    agentName: "" }));
  const f2 = dataOf(await action("saveTicket", { ...S,
    title: "合并保留463", description: "保留", contact: "merge463@example.com",
    priority: "普通", status: "处理中", conversationId: null,
    agentName: "" }));
  await action("setTicketWaitingCustomer", { ...S, id: f1.id, waiting: true });
  dbRun("UPDATE tickets SET waiting_customer_since = ? WHERE id = ?",
    Date.now() - HOUR, f1.id);
  await action("mergeTickets", { ...S, sourceId: f1.id, targetId: f2.id });
  const tF2 = await ticketOf(f2.id);
  const tF1 = await ticketOf(f1.id);
  check("合并后保留单继承等待、源单清标记只作历史",
    Boolean(tF2?.waitingCustomerSince) && tF2?.sla === "paused"
    && !tF1?.waitingCustomerSince && tF1?.mergedIntoId === f2.id,
    JSON.stringify({ f2: tF2?.waitingCustomerSince,
      f1: tF1?.waitingCustomerSince }));
  const markMerged = await action("setTicketWaitingCustomer",
    { ...S, id: f1.id, waiting: true });
  check("已合并源单不能标记等待",
    markMerged.status >= 400 && errOf(markMerged).includes("已合并"),
    errOf(markMerged));

  // G：邮件回信自动结束等待
  await action("saveInboundEmailConfig", { ...S, enabled: true,
    secret: "inbound-secret-463-test", defaultOwner: "",
    defaultPriority: "普通" });
  const inbound = async (payload) => {
    const r = await fetch(`${base}/inbound/email`, { method: "POST",
      headers: { "Content-Type": "application/json",
        "x-juzhong-inbound-secret": "inbound-secret-463-test" },
      body: JSON.stringify(payload) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const mail1 = await inbound({ from: "mail463@example.com",
    subject: "邮件等待463", text: "请查订单", messageId: "m463-1@example.com" });
  const mailTicketId = mail1.body.ticketId;
  await action("setTicketWaitingCustomer",
    { ...S, id: mailTicketId, waiting: true });
  dbRun("UPDATE tickets SET waiting_customer_since = ? WHERE id = ?",
    Date.now() - HOUR, mailTicketId);
  const mail2 = await inbound({ from: "mail463@example.com",
    subject: "Re: 邮件等待463", text: "照片补上了",
    messageId: "m463-2@example.com", inReplyTo: "m463-1@example.com" });
  const tG = await ticketOf(mailTicketId);
  check("客户邮件回信自动结束等待并累计暂停",
    mail2.body.appended === true && !tG?.waitingCustomerSince
    && Math.abs((tG?.slaPausedTotalMs ?? 0) - HOUR) < 5 * 60000,
    JSON.stringify({ mail2: mail2.body, total: tG?.slaPausedTotalMs }));

  // H：CSV 导出带等待列且可整份导回不报错
  await action("setTicketWaitingCustomer",
    { ...S, id: f2.id, waiting: true });
  const csvOut = dataOf(await action("exportTicketsCsv", S));
  check("CSV 导出含等待客户自/SLA暂停累计分钟列",
    (csvOut.csv ?? "").includes("等待客户自")
    && (csvOut.csv ?? "").includes("SLA暂停累计分钟"),
    (csvOut.csv ?? "").slice(0, 200));
  const csvIn = dataOf(await action("importTicketsCsv",
    { ...S, csv: csvOut.csv }));
  check("带等待列 CSV 整份导回不重复建单",
    csvIn.imported === 0 && csvIn.invalid === 0,
    JSON.stringify(csvIn));

  // I：操作审计留痕只记编号
  const audit = dataOf(await action("listAuditLogs", S));
  const auditText = JSON.stringify(audit);
  check("标记等待进操作审计且不带联系方式",
    auditText.includes("工单等待客户标记")
    && !auditText.includes("13800000463"),
    auditText.slice(0, 300));
} finally {
  if (proc) proc.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
