// v4.8.9 回归：数据保全锁定。改前实测
// （v4.8.8 本地服务）：setLegalHold/listLegalHolds/
// releaseLegalHold 均回 400 未知接口、详情无
// legalHold 字段，已结束超期纠纷会话被保留清理
// 直接删除（conversationsRemoved=1），客户擦除
// 预览无保全拦截。现设置只经 setLegalHold、解除
// 只经 releaseLegalHold、台账只经 listLegalHolds/
// exportLegalHoldsCsv。迁移 0101。运行前先 build。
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
check("package.json 版本 4.8.9",
  JSON.parse(read("package.json")).version === "4.8.9");
check("update-core CURRENT_VERSION 4.8.9",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.8.9"'));
const site = read("website/index.html");
check("官网 v4.8.9 与 v4.8<em>.9</em> 且无旧版、含保全功能行",
  site.includes("v4.8.9") && site.includes("v4.8<em>.9</em>")
  && !site.includes("4.8.8") && site.includes("数据保全锁定"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.8.9、迁移至 0101",
  readme.includes("当前版本：**v4.8.9**")
  && readme.includes("## v4.8.9 发布说明")
  && readme.includes("0101_legal_holds.sql")
  && readme.includes("`drizzle/0001–0101`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.8.9",
  actions.indexOf('version: "4.8.9"') > 0
  && actions.indexOf('version: "4.8.9"')
    < actions.indexOf('version: "4.8.8"'));
check("AGENTS.md v4.8.9 口径行",
  read("AGENTS.md").includes("（v4.8.9）：数据保全锁定唯一口径"));
const runner = read("server/src/runner.ts");
check("唯一口径接线（设/解/台账/导出/审计/只读/全局锁）",
  actions.includes("setLegalHold: defineAction")
  && actions.includes("releaseLegalHold: defineAction")
  && actions.includes("listLegalHolds: defineAction")
  && actions.includes("exportLegalHoldsCsv: defineAction")
  && actions.includes("assertNoActiveLegalHold")
  && actions.includes("legalHoldByConversation")
  && runner.includes('setLegalHold: "设置数据保全锁定"')
  && runner.includes('exportLegalHoldsCsv: "导出数据保全台账"')
  && runner.includes('"listLegalHolds", "exportLegalHoldsCsv"')
  && runner.includes('actionName === "setLegalHold"'));
check("破坏性路径守卫接线（清理/擦除/合并/撤回/编辑/删工单）",
  actions.includes("legalHoldSkipped")
  && actions.includes("attachmentsLegalHoldSkipped")
  && actions.includes("legalHolds: z.number().default(0)")
  && (actions.match(/NOT EXISTS \(SELECT 1 FROM legal_holds/g) ?? []).length >= 5
  && actions.includes('"legal_holds"]) { // v4.8.9'));
check("迁移 0101 双份同名同内容",
  existsSync(join(root, "drizzle/0101_legal_holds.sql"))
  && read("drizzle/0101_legal_holds.sql")
    === read("migrations/0101_legal_holds.sql")
  && read("drizzle/0101_legal_holds.sql").includes("legal_holds"));
const app = read("client/src/App.tsx");
check("前端保全面板/台账/列表胶囊",
  app.includes("LegalHoldPanel")
  && app.includes("LegalHoldLedger")
  && app.includes("api.setLegalHold")
  && app.includes("api.releaseLegalHold")
  && app.includes("api.listLegalHolds")
  && app.includes("api.exportLegalHoldsCsv")
  && app.includes("已数据保全锁定"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v489-"));
const dataDir = join(work, "data");
const port = 48960 + Math.floor(Math.random() * 200);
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
      INITIAL_ADMIN_PASSWORD: "TestInit489!",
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
  check("/health 版本 4.8.9", health?.version === "4.8.9",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit489!",
    "AdminPass489!") };
  await action("createAccount", { ...S,
    account: "agent489@example.com", name: "客服甲489",
    role: "agent", password: "AgentInit489!" });
  const A1 = { sessionToken: await loginAs("agent489@example.com",
    "AgentInit489!", "AgentPass489!") };

  // 纠纷会话：访客投诉 + 客服承诺回复
  const vs = dataOf(await action("visitorStart", {
    visitorName: "纠纷客户489", contact: "dispute489@example.com" }));
  await action("visitorSend", { conversationId: vs.id,
    visitorToken: vs.visitorToken,
    body: "你们承诺全额退款，我要投诉并保留证据" });
  await action("agentSend", { ...A1, conversationId: vs.id,
    body: "已承诺全额退款，三个工作日内到账" });
  const detail0 = dataOf(await action("getConversation",
    { ...S, id: vs.id }));
  check("保全前详情 legalHold 为 null",
    detail0.conversation?.legalHold === null,
    JSON.stringify(detail0.conversation?.legalHold));
  const agentMsg = (detail0.messages ?? [])
    .find((m) => m.sender === "agent");
  const visitorMsg = (detail0.messages ?? [])
    .find((m) => m.sender === "visitor");

  // 权限：普通客服不能设保全/看台账
  const agentSet = await action("setLegalHold", { ...A1,
    conversationId: vs.id, reason: "客服想保全" });
  const agentList = await action("listLegalHolds", A1);
  check("普通客服不能设保全/看台账",
    Boolean(errOf(agentSet)) && Boolean(errOf(agentList)),
    errOf(agentSet) + errOf(agentList));

  // 管理员设保全：原因含银行卡号须打码、含公式前缀
  const set1 = dataOf(await action("setLegalHold", { ...S,
    conversationId: vs.id,
    reason: "=公式489 退款纠纷举证 6222021234567894" }));
  check("管理员设保全成功且原因号码打码",
    set1.ok === true && set1.changed === true
    && set1.legalHold?.reason?.includes("退款纠纷举证")
    && !set1.legalHold?.reason?.includes("6222021234567894")
    && set1.legalHold?.reason?.includes("*"),
    JSON.stringify(set1));
  const heldAt1 = set1.legalHold?.heldAt;

  // 下发口径：管理员见原因、普通客服只见时刻、访客恒 null
  const adminDetail = dataOf(await action("getConversation",
    { ...S, id: vs.id }));
  const agentDetail = dataOf(await action("getConversation",
    { ...A1, id: vs.id }));
  const visitorDetail = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken }));
  check("详情下发口径（管理员原因/客服只时刻/访客 null）",
    adminDetail.conversation?.legalHold?.reason?.includes("退款纠纷")
    && Boolean(adminDetail.conversation?.legalHold?.heldBy)
    && Boolean(agentDetail.conversation?.legalHold?.heldAt)
    && agentDetail.conversation?.legalHold?.reason === ""
    && agentDetail.conversation?.legalHold?.heldBy === ""
    && visitorDetail.conversation?.legalHold === null,
    JSON.stringify({
      a: adminDetail.conversation?.legalHold,
      g: agentDetail.conversation?.legalHold,
      v: visitorDetail.conversation?.legalHold }));
  const listAgent = dataOf(await action("listConversations", A1));
  const rowAgent = (listAgent.conversations ?? [])
    .find((c) => c.id === vs.id);
  check("列表行保全标记（客服不见原因）",
    Boolean(rowAgent?.legalHold?.heldAt)
    && rowAgent.legalHold.reason === "",
    JSON.stringify(rowAgent?.legalHold));

  // 接待客服收到通知且不带原因
  const notices = dataOf(await action("listNotifications", A1));
  const noticeText = JSON.stringify(notices);
  check("接待客服收保全通知且不带原因",
    noticeText.includes("数据保全锁定")
    && !noticeText.includes("退款纠纷举证"),
    noticeText.slice(0, 300));

  // 重复设置更新原因不重置时刻
  const set2 = dataOf(await action("setLegalHold", { ...S,
    conversationId: vs.id, reason: "退款纠纷举证（已立案）" }));
  check("重复设置更新原因不重置保全时刻",
    set2.changed === true
    && set2.legalHold?.heldAt === heldAt1
    && set2.legalHold?.reason?.includes("已立案"),
    JSON.stringify(set2));

  // 撤回/编辑拦截（客服+访客），正常接待照常
  const recallAgent = await action("recallMessage", { ...A1,
    conversationId: vs.id, messageId: agentMsg.id });
  const editAgent = await action("editMessage", { ...A1,
    conversationId: vs.id, messageId: agentMsg.id,
    body: "改口：只能退一半" });
  const recallVisitor = await action("recallMessage", {
    conversationId: vs.id, visitorToken: vs.visitorToken,
    messageId: visitorMsg.id });
  const editVisitor = await action("editMessage", {
    conversationId: vs.id, visitorToken: vs.visitorToken,
    messageId: visitorMsg.id, body: "改口不投诉了" });
  check("保全期间撤回/编辑全拦截（客服+访客）",
    [recallAgent, editAgent, recallVisitor, editVisitor]
      .every((r) => errOf(r).includes("数据保全锁定")),
    [recallAgent, editAgent, recallVisitor, editVisitor]
      .map(errOf).join(" | "));
  const sendAfter = dataOf(await action("agentSend", { ...A1,
    conversationId: vs.id, body: "保全期间正常接待跟进" }));
  const visitorAfter = await action("visitorSend", {
    conversationId: vs.id, visitorToken: vs.visitorToken,
    body: "保全期间访客继续补充证据" });
  check("保全期间正常接待照常",
    sendAfter.ok === true && visitorAfter.status === 200,
    JSON.stringify(sendAfter) + errOf(visitorAfter));

  // 关联工单不能删除
  const ticket = dataOf(await action("saveTicket", { ...S,
    title: "退款纠纷工单489", description: "举证关联工单",
    contact: "dispute489@example.com", priority: "高",
    status: "处理中", conversationId: vs.id, agentName: "" }));
  const delTicket = await action("deleteTicket",
    { ...S, id: ticket.id ?? ticket.ticket?.id });
  check("保全期间关联工单不能删除",
    errOf(delTicket).includes("数据保全锁定"),
    errOf(delTicket) + JSON.stringify(ticket).slice(0, 200));

  // 会话合并拦截（同联系方式第二会话）
  const vs2 = dataOf(await action("visitorStart", {
    visitorName: "纠纷客户489", contact: "dispute489@example.com" }));
  const merge = await action("mergeConversations", { ...S,
    sourceId: vs2.id, targetId: vs.id });
  check("保全期间会话合并拦截",
    errOf(merge).includes("数据保全锁定"), errOf(merge));

  // 客户擦除预览拦截 + 执行拒绝不删
  const preview = dataOf(await action("previewCustomerErasure",
    { ...S, customerKey: "contact:dispute489@example.com" }));
  const erase = await action("eraseCustomerData", { ...S,
    customerKey: "contact:dispute489@example.com",
    confirmName: "纠纷客户489" });
  const stillThere = dataOf(await action("getConversation",
    { ...S, id: vs.id }));
  check("擦除预览保全计数拦截且执行不删",
    preview.legalHolds === 1
    && (preview.blockers ?? []).some((b) => b.includes("保全"))
    && Boolean(errOf(erase))
    && stillThere.conversation?.id === vs.id,
    JSON.stringify(preview).slice(0, 300) + errOf(erase));

  // 台账/导出/CSV/开放 API
  const ledger = dataOf(await action("listLegalHolds", S));
  const ledgerRow = (ledger.items ?? [])
    .find((i) => i.conversationId === vs.id);
  check("台账保全中计数/脱敏/原因",
    ledger.activeCount === 1 && ledger.total === 1
    && Boolean(ledgerRow)
    && ledgerRow.contact !== "dispute489@example.com"
    && ledgerRow.reason.includes("已立案"),
    JSON.stringify(ledger).slice(0, 300));
  const ledgerSearch = dataOf(await action("listLegalHolds",
    { ...S, search: "已立案" }));
  const ledgerMiss = dataOf(await action("listLegalHolds",
    { ...S, search: "不存在489" }));
  check("台账搜索认原因/无匹配为 0",
    ledgerSearch.total === 1 && ledgerMiss.total === 0,
    JSON.stringify({ a: ledgerSearch.total, b: ledgerMiss.total }));
  const exp = dataOf(await action("exportLegalHoldsCsv", S));
  check("台账导出 CSV（保全中/脱敏/不带完整联系方式）",
    exp.count === 1 && exp.csv.includes("保全编号,会话ID")
    && exp.csv.includes("保全中")
    && !exp.csv.includes("dispute489@example.com"),
    (exp.csv ?? "").slice(0, 300));
  const convCsv = dataOf(await action("exportConversationsCsv", S));
  check("对话 CSV 含数据保全列且不带原因",
    (convCsv.csv ?? "").includes("数据保全,保全时间")
    && (convCsv.csv ?? "").split("\r\n")
      .some((l) => l.includes("纠纷客户489") && l.includes("已保全"))
    && !(convCsv.csv ?? "").includes("已立案"),
    (convCsv.csv ?? "").slice(0, 300));
  const created = dataOf(await action("createApiKey", { ...S,
    name: "保全同步489", scopes: ["conversations:read"],
    expiresInDays: 90 }));
  const openRes = await fetch(
    `${base}/open-api/v1/conversations?limit=500`,
    { headers: { "x-api-key": created.apiKey ?? "" } });
  const openBody = await openRes.json().catch(() => ({}));
  const openRow = (openBody.items ?? []).find((c) => c.id === vs.id);
  check("开放 API 同步保全标记不带原因",
    openRes.status === 200 && openRow?.legalHold === true
    && Boolean(openRow?.legalHoldAt)
    && !JSON.stringify(openRow).includes("已立案"),
    JSON.stringify(openRow).slice(0, 300));

  // 保留清理拦截：发图后关单、回拨时间、设保留期清理
  const pngB64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  const img = dataOf(await action("sendImageMessage", {
    conversationId: vs.id, visitorToken: vs.visitorToken,
    senderRole: "visitor", dataBase64: pngB64,
    mimeType: "image/png" }));
  check("保全期间访客发图照常", img.ok === true,
    JSON.stringify(img).slice(0, 200));
  await action("updateConversation",
    { ...S, id: vs.id, status: "closed" });
  const db = new Database(join(dataDir, "juzhong.db"));
  const old = Date.now() - 40 * 86400000;
  db.query("UPDATE conversations SET updated_at=? WHERE id=?")
    .run(old, vs.id);
  db.query("UPDATE messages SET created_at=? WHERE conversation_id=? AND kind='image'")
    .run(old, vs.id);
  db.close();
  const cur = dataOf(await action("getSettings", S)).settings;
  await action("saveSettings", { ...S, settings: { ...cur,
    conversationRetentionDays: 30, attachmentRetentionDays: 30 } });
  const cleaned = dataOf(await action("cleanupExpiredData", S));
  const afterClean = dataOf(await action("getConversation",
    { ...S, id: vs.id }));
  check("保留清理跳过保全会话与附件并单列计数",
    cleaned.legalHoldSkipped >= 1
    && cleaned.attachmentsLegalHoldSkipped >= 1
    && afterClean.conversation?.id === vs.id
    && (afterClean.messages ?? []).some((m) =>
      m.kind === "image" && m.imageUrl),
    JSON.stringify(cleaned));

  // 演示会话不可保全、清演示不影响台账
  await action("loadDemo", S);
  const listDemo = dataOf(await action("listConversations",
    { ...S, includeDemo: true }));
  const demoRow = (listDemo.conversations ?? []).find((c) => c.isDemo);
  const demoSet = demoRow
    ? await action("setLegalHold", { ...S,
        conversationId: demoRow.id, reason: "演示保全" })
    : null;
  check("演示会话不可保全且无保全标记",
    Boolean(demoRow) && demoRow.legalHold === null
    && Boolean(errOf(demoSet)),
    errOf(demoSet ?? {}));
  await action("clearDemo", S);
  const ledgerAfterDemo = dataOf(await action("listLegalHolds", S));
  check("清演示不影响真实保全台账",
    ledgerAfterDemo.activeCount === 1,
    JSON.stringify(ledgerAfterDemo.activeCount));

  // 改名连带保全人（管理员改名）
  const accounts = dataOf(await action("listAccounts", S));
  const adminAcct = (accounts.accounts ?? accounts.items ?? [])
    .find((a) => a.role === "admin");
  await action("updateAccount", { ...S, id: adminAcct.id,
    name: "管理员489新", role: "admin", phone: "", email: "" });
  const ledgerRenamed = dataOf(await action("listLegalHolds", S));
  check("改名连带保全人",
    (ledgerRenamed.items ?? [])[0]?.heldBy === "管理员489新",
    JSON.stringify(ledgerRenamed.items?.[0]?.heldBy));

  // 解除保全：幂等、历史保留、清理恢复
  const release1 = dataOf(await action("releaseLegalHold", { ...S,
    conversationId: vs.id, releaseReason: "纠纷已结案" }));
  const release2 = dataOf(await action("releaseLegalHold", { ...S,
    conversationId: vs.id, releaseReason: "重复解除" }));
  const ledgerReleased = dataOf(await action("listLegalHolds",
    { ...S, status: "released" }));
  check("解除保全幂等且历史保留",
    release1.changed === true && release2.changed === false
    && ledgerReleased.total === 1
    && ledgerReleased.items?.[0]?.releasedBy === "管理员489新"
    && ledgerReleased.items?.[0]?.releaseReason === "纠纷已结案",
    JSON.stringify({ release1, release2,
      r: ledgerReleased.items?.[0] }).slice(0, 300));
  // 解除保全会刷新会话更新时刻（列表同步），
  // 再次回拨超期后验清理恢复
  const db2 = new Database(join(dataDir, "juzhong.db"));
  db2.query("UPDATE conversations SET updated_at=? WHERE id=?")
    .run(old, vs.id);
  db2.close();
  const cleaned2 = dataOf(await action("cleanupExpiredData", S));
  const gone = dataOf(await action("getConversation",
    { ...S, id: vs.id }));
  check("解除后保留清理恢复删除超期会话",
    cleaned2.conversationsRemoved >= 1
    && cleaned2.legalHoldSkipped === 0
    && !gone.conversation,
    JSON.stringify(cleaned2));

  // 审计留痕不带原因
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "setLegalHold", outcome: "success" }));
  check("设保全审计留痕且不带原因",
    (audit.items ?? []).length > 0
    && !JSON.stringify(audit.items ?? []).includes("退款纠纷举证"),
    JSON.stringify(audit.items).slice(0, 300));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
