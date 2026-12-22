// v4.9.0 回归：访客个人数据副本导出。改前实测
// （v4.8.9 本地服务）：exportMyData/
// listVisitorDataExports/exportVisitorDataExportsCsv
// 均回 400 未知接口、详情无 dataExport 字段，
// 访客只能下载聊天记录 txt，资料/工单/评价/
// 同意/回访无结构化副本、导出无台账。现导出只经
// exportMyData、台账只经 listVisitorDataExports/
// exportVisitorDataExportsCsv。迁移 0102。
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
check("package.json 版本 4.9.0",
  JSON.parse(read("package.json")).version === "4.9.0");
check("update-core CURRENT_VERSION 4.9.0",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.9.0"'));
const site = read("website/index.html");
check("官网 v4.9.0 与 v4.9<em>.0</em> 且无旧版、含数据副本功能行",
  site.includes("v4.9.0") && site.includes("v4.9<em>.0</em>")
  && !site.includes("4.8.9") && site.includes("访客个人数据副本导出"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.0、迁移至 0102",
  readme.includes("当前版本：**v4.9.0**")
  && readme.includes("## v4.9.0 发布说明")
  && readme.includes("0102_visitor_data_exports.sql")
  && readme.includes("`drizzle/0001–0102`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.0",
  actions.indexOf('version: "4.9.0"') > 0
  && actions.indexOf('version: "4.9.0"')
    < actions.indexOf('version: "4.8.9"'));
check("AGENTS.md v4.9.0 口径行",
  read("AGENTS.md").includes("（v4.9.0）：访客个人数据副本导出唯一口径"));
const runner = read("server/src/runner.ts");
check("唯一口径接线（导出/台账/审计/只读/敏感限流/开放API）",
  actions.includes("exportMyData: defineAction")
  && actions.includes("listVisitorDataExports: defineAction")
  && actions.includes("exportVisitorDataExportsCsv: defineAction")
  && actions.includes("dataExportByConversation")
  && runner.includes('exportMyData: "访客导出个人数据副本"')
  && runner.includes('exportVisitorDataExportsCsv: "导出数据副本导出台账"')
  && runner.includes('"listVisitorDataExports", "exportVisitorDataExportsCsv"')
  && runner.includes('"exportMyData",\n]);')
  && runner.includes("dataExportCount"));
check("生命周期接线（合并/删会话/擦除/CSV）",
  actions.includes("UPDATE visitor_data_exports")
  && actions.includes("visitorDataExports: visitorDataExportRows.length")
  && actions.includes('"visitor_data_exports", // v4.9.0')
  && actions.includes("data_export_count")
  && actions.includes("数据副本导出次数,最近导出时间"));
check("迁移 0102 双份同名同内容",
  existsSync(join(root, "drizzle/0102_visitor_data_exports.sql"))
  && read("drizzle/0102_visitor_data_exports.sql")
    === read("migrations/0102_visitor_data_exports.sql")
  && read("drizzle/0102_visitor_data_exports.sql")
    .includes("visitor_data_exports"));
const app = read("client/src/App.tsx");
const i18n = read("client/src/i18n.tsx");
check("前端访客窗双入口/台账/资料区（8 语）",
  app.includes("VisitorDataExportLedger")
  && app.includes("api.exportMyData")
  && app.includes("api.listVisitorDataExports")
  && app.includes("api.exportVisitorDataExportsCsv")
  && (app.match(/vt\.dataExport\}/g) ?? []).length === 2
  && (i18n.match(/dataExport: "/g) ?? []).length === 8);
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v490-"));
const dataDir = join(work, "data");
const port = 49060 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => String(r.body?.error?.message
  ?? r.body?.error ?? "");
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: l.sessionToken, currentPassword: password,
      newPassword, confirmPassword: newPassword });
  }
  return l.sessionToken;
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit490!",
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
  check("/health 版本 4.9.0", health?.version === "4.9.0",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit490!",
    "AdminPass490!") };
  await action("createAccount", { ...S,
    account: "agent490@example.com", name: "客服甲490",
    role: "agent", password: "AgentInit490!" });
  const A1 = { sessionToken: await loginAs("agent490@example.com",
    "AgentInit490!", "AgentPass490!") };

  // 开隐私同意门，访客勾选建会话（同意进副本）
  const cur = dataOf(await action("getSettings", S)).settings;
  await action("saveSettings", { ...S, settings: { ...cur,
    privacyConsentEnabled: true,
    privacyConsentVersion: "2026-490",
    privacyConsentText: "隐私说明490：收集称呼与咨询内容",
    privacyConsentUrl: "" } });
  const vs = dataOf(await action("visitorStart", {
    visitorName: "导出客户490", contact: "export490@example.com",
    memberId: "M490", channel: "网站",
    consentAccepted: true, consentVersion: "2026-490" }));
  check("访客勾选同意建会话", Boolean(vs.id && vs.visitorToken),
    JSON.stringify(vs).slice(0, 200));
  await action("visitorSend", { conversationId: vs.id,
    visitorToken: vs.visitorToken, body: "我的订单还没到490" });
  await action("agentSend", { ...A1, conversationId: vs.id,
    body: "已帮您催仓库490" });
  // 内部数据：标签/备注/内部备注/AI 摘要不得进副本
  await action("updateConversation", { ...A1, id: vs.id,
    tags: "内部标签490", note: "内部备注490" });
  await action("addInternalNote", { ...A1, conversationId: vs.id,
    body: "内部协备注490" });
  const ticket = dataOf(await action("saveTicket", { ...S,
    title: "订单未到工单490", description: "访客订单未到",
    contact: "export490@example.com", priority: "高",
    status: "处理中", conversationId: vs.id, agentName: "" }));
  const ticketId = ticket.id ?? ticket.ticket?.id;
  const lowTicket = dataOf(await action("saveTicket", { ...S,
    title: "低分跟进490", description: "内部跟进",
    contact: "export490@example.com", priority: "普通",
    status: "待处理", conversationId: vs.id, agentName: "" }));
  const lowTicketId = lowTicket.id ?? lowTicket.ticket?.id;
  await action("requestCallback", { conversationId: vs.id,
    visitorToken: vs.visitorToken,
    contact: "export490@example.com",
    preferredAt: new Date(Date.now() + 86400000).toISOString(),
    topic: "回访主题490" });
  // 直改 DB：低分来源、未送达消息、AI 摘要
  const db = new Database(join(dataDir, "juzhong.db"));
  db.query("UPDATE tickets SET source='low_rating' WHERE id=?")
    .run(lowTicketId);
  db.query(`INSERT INTO messages (conversation_id, sender, body,
    kind, delivery_status, failure_reason, created_at)
    VALUES (?, 'agent', '未送达正文490', 'text', 'failed',
    '内容被拦截490', ?)`).run(vs.id, Date.now());
  db.query("UPDATE conversations SET ai_summary='AI摘要490' WHERE id=?")
    .run(vs.id);
  db.close();

  const detail0 = dataOf(await action("getConversation",
    { ...S, id: vs.id }));
  check("导出前详情 dataExport 为 null",
    detail0.conversation?.dataExport === null,
    JSON.stringify(detail0.conversation?.dataExport));

  // 守卫：管理员代导、无令牌、伪造令牌、普通客服看台账
  const byAdmin = await action("exportMyData",
    { ...S, conversationId: vs.id });
  const byFake = await action("exportMyData",
    { conversationId: vs.id, visitorToken: "fake490token" });
  const agentLedger = await action("listVisitorDataExports", A1);
  const visitorLedger = await action("listVisitorDataExports",
    { visitorToken: vs.visitorToken });
  check("管理员不能代导/伪造令牌拒绝/台账仅管理员",
    errOf(byAdmin).includes("不能代访客导出")
    && Boolean(errOf(byFake))
    && Boolean(errOf(agentLedger))
    && Boolean(errOf(visitorLedger)),
    [byAdmin, byFake, agentLedger, visitorLedger]
      .map(errOf).join(" | "));

  // 访客本人导出
  const exp1 = dataOf(await action("exportMyData",
    { conversationId: vs.id, visitorToken: vs.visitorToken }));
  let copy = {};
  try { copy = JSON.parse(exp1.json ?? "{}"); } catch { /* 断言兜底 */ }
  const copyText = exp1.json ?? "";
  check("访客导出结构化副本（资料/消息/工单/同意/回访）",
    exp1.exportId > 0 && exp1.truncated === false
    && copy.format === "juzhong-visitor-data-export"
    && copy.visitor?.name === "导出客户490"
    && copy.visitor?.contact === "export490@example.com"
    && copy.visitor?.memberId === "M490"
    && (copy.messages ?? []).some((m) =>
      m.body?.includes("我的订单还没到490"))
    && (copy.messages ?? []).some((m) =>
      m.body?.includes("已帮您催仓库490"))
    && (copy.tickets ?? []).length === 1
    && copy.tickets[0]?.id === ticketId
    && (copy.privacyConsents ?? []).length === 1
    && copy.privacyConsents[0]?.policyVersion === "2026-490"
    && copy.privacyConsents[0]?.policyText?.includes("隐私说明490")
    && (copy.callbackRequests ?? []).length === 1
    && copy.callbackRequests[0]?.topic === "回访主题490"
    && exp1.ticketCount === 1 && exp1.consentCount === 1
    && exp1.callbackCount === 1,
    copyText.slice(0, 400));
  check("副本不含内部数据（备注/标签/AI摘要/未送达/低分单）",
    !copyText.includes("内部备注490")
    && !copyText.includes("内部标签490")
    && !copyText.includes("内部协备注490")
    && !copyText.includes("AI摘要490")
    && !copyText.includes("未送达正文490")
    && !copyText.includes("内容被拦截490")
    && !copyText.includes("低分跟进490"),
    copyText.slice(0, 400));

  // 详情/列表/访客模式导出状态
  const detail1 = dataOf(await action("getConversation",
    { ...S, id: vs.id }));
  const visitorDetail = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken }));
  const list1 = dataOf(await action("listConversations", A1));
  const row1 = (list1.conversations ?? []).find((c) => c.id === vs.id);
  check("详情/列表/访客模式 dataExport 计数",
    detail1.conversation?.dataExport?.count === 1
    && Boolean(detail1.conversation?.dataExport?.lastAt)
    && visitorDetail.conversation?.dataExport?.count === 1
    && row1?.dataExport?.count === 1,
    JSON.stringify({ d: detail1.conversation?.dataExport,
      v: visitorDetail.conversation?.dataExport,
      l: row1?.dataExport }));

  // 数据保全不拦截副本导出（复制非删除改写）
  await action("setLegalHold", { ...S, conversationId: vs.id,
    reason: "导出保全并行490" });
  const exp2 = dataOf(await action("exportMyData",
    { conversationId: vs.id, visitorToken: vs.visitorToken }));
  check("保全期间访客仍可导出副本",
    exp2.exportId > exp1.exportId, JSON.stringify(exp2).slice(0, 200));
  await action("releaseLegalHold", { ...S, conversationId: vs.id,
    releaseReason: "并行验证完490" });

  // 台账/搜索/导出 CSV/对话 CSV/开放 API
  const ledger = dataOf(await action("listVisitorDataExports", S));
  const ledgerRow = (ledger.items ?? [])
    .find((i) => i.conversationId === vs.id);
  check("台账计数/脱敏/条数快照",
    ledger.total === 2 && Boolean(ledgerRow)
    && ledgerRow.contact !== "export490@example.com"
    && ledgerRow.memberId === "M490"
    && ledgerRow.ticketCount === 1
    && ledgerRow.consentCount === 1,
    JSON.stringify(ledger).slice(0, 300));
  const ledgerSearch = dataOf(await action("listVisitorDataExports",
    { ...S, search: "M490" }));
  const ledgerMiss = dataOf(await action("listVisitorDataExports",
    { ...S, search: "不存在490" }));
  check("台账搜索认会员标识/无匹配为 0",
    ledgerSearch.total === 2 && ledgerMiss.total === 0,
    JSON.stringify({ a: ledgerSearch.total, b: ledgerMiss.total }));
  const ledgerCsv = dataOf(await action(
    "exportVisitorDataExportsCsv", S));
  check("台账导出 CSV（表头/脱敏/不带完整联系方式）",
    ledgerCsv.count === 2
    && ledgerCsv.csv.includes("导出编号,会话ID")
    && !ledgerCsv.csv.includes("export490@example.com"),
    (ledgerCsv.csv ?? "").slice(0, 300));
  const convCsv = dataOf(await action("exportConversationsCsv", S));
  check("对话 CSV 含数据副本导出列与次数",
    (convCsv.csv ?? "").includes("数据副本导出次数,最近导出时间")
    && (convCsv.csv ?? "").split("\r\n")
      .some((l) => l.includes("导出客户490") && /,2,20/.test(l)),
    (convCsv.csv ?? "").slice(0, 300));
  const created = dataOf(await action("createApiKey", { ...S,
    name: "数据副本同步490", scopes: ["conversations:read"],
    expiresInDays: 90 }));
  const openRes = await fetch(
    `${base}/open-api/v1/conversations?limit=500`,
    { headers: { "x-api-key": created.apiKey ?? "" } });
  const openBody = await openRes.json().catch(() => ({}));
  const openRow = (openBody.items ?? []).find((c) => c.id === vs.id);
  check("开放 API 同步导出次数不带副本内容",
    openRes.status === 200 && openRow?.dataExportCount === 2
    && Boolean(openRow?.lastDataExportAt)
    && !JSON.stringify(openRow).includes("隐私说明490"),
    JSON.stringify(openRow).slice(0, 300));

  // 合并：源会话导出台账迁入保留会话、源会话不可再导
  const vs2 = dataOf(await action("visitorStart", {
    visitorName: "导出客户490", contact: "export490@example.com",
    memberId: "M490", channel: "网站",
    consentAccepted: true, consentVersion: "2026-490" }));
  const exp3 = dataOf(await action("exportMyData",
    { conversationId: vs2.id, visitorToken: vs2.visitorToken }));
  const merged = await action("mergeConversations", { ...S,
    sourceId: vs2.id, targetId: vs.id });
  const ledgerMerged = dataOf(await action(
    "listVisitorDataExports", S));
  const expMerged = await action("exportMyData",
    { conversationId: vs2.id, visitorToken: vs2.visitorToken });
  check("合并台账迁入保留会话且源会话不可再导",
    exp3.exportId > 0 && merged.status === 200
    && ledgerMerged.total === 3
    && (ledgerMerged.items ?? [])
      .every((i) => i.conversationId === vs.id)
    && errOf(expMerged).includes("已合并"),
    errOf(merged) + errOf(expMerged)
    + JSON.stringify(ledgerMerged.items).slice(0, 200));

  // 演示会话无导出状态、清演示不影响台账
  await action("loadDemo", S);
  const listDemo = dataOf(await action("listConversations",
    { ...S, includeDemo: true }));
  const demoRow = (listDemo.conversations ?? []).find((c) => c.isDemo);
  check("演示会话无导出状态",
    Boolean(demoRow) && demoRow.dataExport === null,
    JSON.stringify(demoRow?.dataExport));
  await action("clearDemo", S);
  const ledgerAfterDemo = dataOf(await action(
    "listVisitorDataExports", S));
  check("清演示不影响真实导出台账",
    ledgerAfterDemo.total === 3,
    JSON.stringify(ledgerAfterDemo.total));

  // 擦除预览计数 + 执行连带删台账
  const preview = dataOf(await action("previewCustomerErasure",
    { ...S, customerKey: "member:M490" }));
  check("擦除预览含导出台账计数",
    preview.visitorDataExports === 3,
    JSON.stringify(preview).slice(0, 300));
  const erased = dataOf(await action("eraseCustomerData", { ...S,
    customerKey: "member:M490", confirmName: "导出客户490" }));
  const ledgerAfterErase = dataOf(await action(
    "listVisitorDataExports", S));
  check("擦除连带删导出台账",
    erased.visitorDataExports === 3
    && ledgerAfterErase.total === 0,
    JSON.stringify({ e: erased.visitorDataExports,
      l: ledgerAfterErase.total }));

  // 审计留痕不带联系方式/副本内容
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "exportMyData", outcome: "success" }));
  check("访客导出审计留痕且不带联系方式",
    (audit.items ?? []).length > 0
    && !JSON.stringify(audit.items ?? [])
      .includes("export490@example.com"),
    JSON.stringify(audit.items).slice(0, 300));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
