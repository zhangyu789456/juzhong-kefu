// v4.7.7 回归：工单审批（退款/补偿/优惠/换货先
// 申请后执行，禁止自批、待审批不能办结）。改前实测
// （v4.7.6 本地服务）：requestTicketApproval/
// listTicketApprovals/decideTicketApproval 均回 400
// 未知接口、工单列表无审批字段，退款单可直接改
// 已解决。现审批只经三动作，金额/理由分级下发、
// CSV/开放 API 同步（无金额理由）。另含 v4.7.4
// 首响实际 0 秒达成率封顶修复。运行前先 build。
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
check("package.json 版本 4.7.7",
  JSON.parse(read("package.json")).version === "4.7.7");
check("update-core CURRENT_VERSION 4.7.7",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.7.7"'));
const site = read("website/index.html");
check("官网 v4.7.7 与 v4.7<em>.7</em> 且无旧版、含工单审批功能行",
  site.includes("v4.7.7") && site.includes("v4.7<em>.7</em>")
  && !site.includes("4.7.6") && site.includes("工单审批"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.7.7、迁移至 0091",
  readme.includes("当前版本：**v4.7.7**")
  && readme.includes("## v4.7.7 发布说明")
  && readme.includes("0091_ticket_approvals.sql")
  && readme.includes("drizzle/0001–0091"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.7.7",
  actions.indexOf('version: "4.7.7"') > 0
  && actions.indexOf('version: "4.7.7"')
    < actions.indexOf('version: "4.7.6"'));
check("AGENTS.md v4.7.7 口径行",
  read("AGENTS.md").includes("（v4.7.7）：工单审批唯一口径"));
check("唯一口径接线（三动作/办结守卫/超时提醒/合并迁入）",
  actions.includes("requestTicketApproval: defineAction")
  && actions.includes("listTicketApprovals: defineAction")
  && actions.includes("decideTicketApproval: defineAction")
  && actions.includes("assertNoPendingTicketApproval")
  && actions.includes("scanTicketApprovalReminders")
  && actions.includes("movedApprovals"));
check("迁移 0091 双份一致且建审批表与单待审批唯一索引",
  existsSync(join(root, "drizzle/0091_ticket_approvals.sql"))
  && existsSync(join(root, "migrations/0091_ticket_approvals.sql"))
  && read("drizzle/0091_ticket_approvals.sql")
    === read("migrations/0091_ticket_approvals.sql")
  && read("drizzle/0091_ticket_approvals.sql")
    .includes("CREATE TABLE ticket_approvals")
  && read("drizzle/0091_ticket_approvals.sql")
    .includes("idx_ticket_approvals_one_pending"));
const runner = read("server/src/runner.ts");
check("runner 审计登记审批、清单只读、开放 API 待审批（无金额列）",
  runner.includes('requestTicketApproval: "申请工单审批"')
  && runner.includes('decideTicketApproval: "批复工单审批"')
  && runner.includes('"listTicketApprovals"')
  && runner.includes("pendingApprovalType")
  && !runner.includes("amount_cents"));
const app = read("client/src/App.tsx");
check("前端审批页签/胶囊/审批区/未配置支付明示",
  app.includes("api.requestTicketApproval")
  && app.includes("api.listTicketApprovals")
  && app.includes("api.decideTicketApproval")
  && app.includes('"待审批"')
  && app.includes("approvalOnly: true")
  && app.includes("未配置在线支付"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v477-"));
const dataDir = join(work, "data");
const port = 47760 + Math.floor(Math.random() * 200);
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
function dbRun(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { db.query(sql).run(...params); } finally { db.close(); }
}
function dbAll(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { return db.query(sql).all(...params); } finally { db.close(); }
}
const REASON = "破损全额退款理由477";
const AMOUNT = 500.25;

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit477!",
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
  check("/health 版本 4.7.7", health?.version === "4.7.7",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit477!",
    "AdminPass477!") };
  for (const [acct, name, pw] of [
    ["agent1-477@example.com", "客服甲477", "Agent1Init477!"],
    ["agent2-477@example.com", "客服乙477", "Agent2Init477!"],
    ["agent3-477@example.com", "客服丙477", "Agent3Init477!"],
  ]) {
    await action("createAccount", { ...S, account: acct, name,
      role: "agent", password: pw });
  }
  const A1 = { sessionToken: await loginAs("agent1-477@example.com",
    "Agent1Init477!", "Agent1Pass477!") };
  const A2 = { sessionToken: await loginAs("agent2-477@example.com",
    "Agent2Init477!", "Agent2Pass477!") };
  const A3 = { sessionToken: await loginAs("agent3-477@example.com",
    "Agent3Init477!", "Agent3Pass477!") };
  const mkTicket = async (vis, title, ownerTok, ownerName) => {
    const t = dataOf(await action("saveTicket", { ...S,
      title, description: "售后处理", contact: "visit477@example.com",
      priority: "普通", status: "处理中",
      conversationId: vis?.id ?? null, agentName: "" }));
    if (ownerTok) {
      await action("claimTicket",
        { ...ownerTok, id: t.id, agentName: ownerName });
    }
    return t;
  };
  const noticesOf = async (tok) =>
    JSON.stringify(dataOf(await action("listNotifications", tok)));

  // A：申请守卫 + 正常申请 + 分级下发 + 访客不可见
  const vis1 = dataOf(await action("visitorStart",
    { visitorName: "审批访客477甲", contact: "visit477@example.com" }));
  const a = await mkTicket(vis1, "退款工单477甲", A1, "客服甲477");
  await action("setTicketWatcher",
    { ...A3, ticketId: a.id, watching: true });
  const outsider = await action("requestTicketApproval",
    { ...A3, ticketId: a.id, type: "退款审批", amount: AMOUNT,
      reason: REASON, approverName: "客服乙477" });
  const selfReq = await action("requestTicketApproval",
    { ...A1, ticketId: a.id, type: "退款审批", amount: AMOUNT,
      reason: REASON, approverName: "客服甲477" });
  const noAmount = await action("requestTicketApproval",
    { ...A1, ticketId: a.id, type: "退款审批", amount: null,
      reason: REASON, approverName: "客服乙477" });
  const badAmount = await action("requestTicketApproval",
    { ...A1, ticketId: a.id, type: "退款审批", amount: 10.123,
      reason: REASON, approverName: "客服乙477" });
  check("非负责人申请/自批指定/退款无金额/金额三位小数拒绝",
    outsider.status >= 400 && errOf(outsider).includes("只有负责人或管理员")
    && selfReq.status >= 400 && errOf(selfReq).includes("不能自己审批")
    && noAmount.status >= 400 && errOf(noAmount).includes("必须填写金额")
    && badAmount.status >= 400 && errOf(badAmount).includes("两位小数"),
    [errOf(outsider), errOf(selfReq), errOf(noAmount),
      errOf(badAmount)].join(" | "));
  const created = dataOf(await action("requestTicketApproval",
    { ...A1, ticketId: a.id, type: "退款审批", amount: AMOUNT,
      reason: REASON, approverName: "客服乙477" }));
  check("负责人申请审批成功回类型/金额/审批人/待审批",
    created.ok === true && created.changed === true
    && created.approval?.type === "退款审批"
    && created.approval?.amount === AMOUNT
    && created.approval?.approverName === "客服乙477"
    && created.approval?.status === "pending",
    JSON.stringify(created).slice(0, 300));
  const approvalId = created.approval.id;
  const again = dataOf(await action("requestTicketApproval",
    { ...A1, ticketId: a.id, type: "退款审批", amount: AMOUNT,
      reason: REASON, approverName: "客服乙477" }));
  const second = await action("requestTicketApproval",
    { ...A1, ticketId: a.id, type: "补偿审批", amount: 50,
      reason: "再补五十477", approverName: "客服丙477" });
  check("同内容重复申请幂等、第二条待审批拒绝",
    again.changed === false && again.approval?.id === approvalId
    && second.status >= 400 && errOf(second).includes("只能有一条待审批"),
    JSON.stringify({ again: again.changed, second: errOf(second) }));
  const listAsWatcher = dataOf(await action("listTicketApprovals",
    { ...A3, ticketId: a.id }));
  const listAsApprover = dataOf(await action("listTicketApprovals",
    { ...A2, ticketId: a.id }));
  check("金额理由只对审批人下发、关注人明示隐藏",
    listAsWatcher.items?.[0]?.detailHidden === true
    && listAsWatcher.items?.[0]?.amount === null
    && listAsWatcher.items?.[0]?.reason === ""
    && listAsApprover.items?.[0]?.amount === AMOUNT
    && listAsApprover.items?.[0]?.reason === REASON,
    JSON.stringify({ w: listAsWatcher.items?.[0],
      a: listAsApprover.items?.[0]?.amount }).slice(0, 300));
  check("审批人收申请通知带金额理由、关注人通知不带",
    (await noticesOf(A2)).includes("有工单审批等你处理")
    && (await noticesOf(A2)).includes(REASON)
    && (await noticesOf(A3)).includes("申请了「退款审批」")
    && !(await noticesOf(A3)).includes(REASON),
    (await noticesOf(A3)).slice(0, 240));
  const visDetail = dataOf(await action("getConversation",
    { id: vis1.id, visitorToken: vis1.visitorToken }));
  const visText = JSON.stringify(visDetail);
  check("访客永不可见审批金额与理由",
    !visText.includes(REASON) && !visText.includes("退款审批"),
    visText.slice(0, 240));
  const approvalList = dataOf(await action("listTickets",
    { ...S, approvalOnly: true }));
  const itemA = (approvalList.items ?? []).find((t) => t.id === a.id);
  check("待审批筛选/计数/胶囊字段且列表不带金额理由",
    approvalList.approvalTotal === 1
    && itemA?.pendingApproval?.type === "退款审批"
    && itemA?.pendingApproval?.approverName === "客服乙477"
    && !JSON.stringify(approvalList).includes(REASON),
    JSON.stringify({ total: approvalList.approvalTotal,
      p: itemA?.pendingApproval }));
  const searchType = dataOf(await action("listTickets",
    { ...S, search: "退款审批" }));
  const searchReason = dataOf(await action("listTickets",
    { ...S, search: "破损全额退款理由477" }));
  check("搜索认审批类型不认理由",
    (searchType.items ?? []).some((t) => t.id === a.id)
    && !(searchReason.items ?? []).some((t) => t.id === a.id),
    JSON.stringify({ t: searchType.items?.length,
      r: searchReason.items?.length }));

  // B：待审批三入口办结守卫 + 批复权限 + 批准后办结
  const resolveTry = await action("updateTicketStatus",
    { ...A1, id: a.id, status: "已解决", agentName: "客服甲477" });
  const editTry = await action("saveTicket", { ...A1, id: a.id,
    title: "退款工单477甲", description: "售后处理",
    contact: "visit477@example.com", priority: "普通",
    status: "已关闭", conversationId: vis1.id,
    agentName: "客服甲477" });
  const batchTry = dataOf(await action("batchUpdateTickets",
    { ...S, ids: [a.id], action: "status", status: "已解决" }));
  check("待审批期间单条/编辑/批量三入口都不能办结",
    resolveTry.status >= 400 && errOf(resolveTry).includes("待审批")
    && editTry.status >= 400 && errOf(editTry).includes("待审批")
    && batchTry.succeeded?.length === 0
    && String(batchTry.failed?.[0]?.reason ?? "").includes("待审批"),
    [errOf(resolveTry), errOf(editTry),
      JSON.stringify(batchTry)].join(" | "));
  const selfDecide = await action("decideTicketApproval",
    { ...A1, id: approvalId, status: "approved", note: "" });
  const outsiderDecide = await action("decideTicketApproval",
    { ...A3, id: approvalId, status: "approved", note: "" });
  const rejectNoNote = await action("decideTicketApproval",
    { ...A2, id: approvalId, status: "rejected", note: "" });
  check("申请人自批/非审批人批复/驳回无意见拒绝",
    selfDecide.status >= 400 && errOf(selfDecide).includes("不能自己审批")
    && outsiderDecide.status >= 400
      && errOf(outsiderDecide).includes("只有审批人本人")
    && rejectNoNote.status >= 400
      && errOf(rejectNoNote).includes("驳回必须写明意见"),
    [errOf(selfDecide), errOf(outsiderDecide),
      errOf(rejectNoNote)].join(" | "));
  const approved = dataOf(await action("decideTicketApproval",
    { ...A2, id: approvalId, status: "approved",
      note: "同意按实付退款477" }));
  const approveAgain = dataOf(await action("decideTicketApproval",
    { ...A2, id: approvalId, status: "approved", note: "" }));
  const changeDecision = await action("decideTicketApproval",
    { ...A2, id: approvalId, status: "rejected", note: "改主意477" });
  check("审批人批准成功、同结果幂等、改结果拒绝",
    approved.changed === true
    && approved.approval?.status === "approved"
    && approved.approval?.decisionNote === "同意按实付退款477"
    && approveAgain.changed === false
    && changeDecision.status >= 400
    && errOf(changeDecision).includes("不能改批复结果"),
    JSON.stringify({ a: approved.approval?.status,
      again: approveAgain.changed, ch: errOf(changeDecision) }));
  check("申请人收批准通知明示打款走原渠道",
    (await noticesOf(A1)).includes("工单审批已批准")
    && (await noticesOf(A1)).includes("退款打款仍走商家原渠道"),
    (await noticesOf(A1)).slice(0, 240));
  const resolved = dataOf(await action("updateTicketStatus",
    { ...A1, id: a.id, status: "已解决", agentName: "客服甲477" }));
  const resolvedReq = await action("requestTicketApproval",
    { ...A1, ticketId: a.id, type: "补偿审批", amount: 20,
      reason: "再申请477", approverName: "客服乙477" });
  check("批准后可办结、已解决不能新申请",
    resolved.ok === true && resolved.status === "已解决"
    && resolvedReq.status >= 400
    && errOf(resolvedReq).includes("已解决"),
    JSON.stringify({ resolved, req: errOf(resolvedReq) }));

  // C：驳回/撤销/重新申请 + 超时提醒一次
  const b = await mkTicket(null, "补偿工单477乙", A1, "客服甲477");
  const bReq = dataOf(await action("requestTicketApproval",
    { ...A1, ticketId: b.id, type: "补偿审批", amount: 80,
      reason: "补偿理由477", approverName: "客服乙477" }));
  const rejected = dataOf(await action("decideTicketApproval",
    { ...A2, id: bReq.approval.id, status: "rejected",
      note: "补偿金额过高477" }));
  check("审批人驳回带意见、申请人收通知",
    rejected.approval?.status === "rejected"
    && (await noticesOf(A1)).includes("补偿金额过高477"),
    JSON.stringify(rejected.approval).slice(0, 200));
  const bReq2 = dataOf(await action("requestTicketApproval",
    { ...A1, ticketId: b.id, type: "补偿审批", amount: 30,
      reason: "调整后补偿477", approverName: "客服乙477" }));
  const cancelled = dataOf(await action("decideTicketApproval",
    { ...A1, id: bReq2.approval.id, status: "cancelled", note: "" }));
  check("驳回后可重新申请、申请人可撤销",
    bReq2.changed === true
    && cancelled.approval?.status === "cancelled",
    JSON.stringify({ r: bReq2.changed,
      c: cancelled.approval?.status }));
  const c = await mkTicket(null, "优惠工单477丙", A1, "客服甲477");
  const cReq = dataOf(await action("requestTicketApproval",
    { ...A1, ticketId: c.id, type: "优惠审批", amount: 15,
      reason: "优惠理由477", approverName: "客服乙477" }));
  dbRun("UPDATE ticket_approvals SET created_at = ? WHERE id = ?",
    Date.now() - 25 * 60 * 60 * 1000, cReq.approval.id);
  await action("listNotifications", A2);
  await action("listNotifications", A2);
  const remindRows = dbAll(
    "SELECT COUNT(*) AS n FROM agent_notifications"
    + " WHERE agent_name = '客服乙477'"
    + " AND title LIKE '%等待超过 24 小时%'");
  check("待审批超 24 小时提醒审批人一次不重复",
    remindRows[0]?.n === 1, JSON.stringify(remindRows));

  // D：合并双待审批 + 子工单/低分守卫
  const dTgt = await mkTicket(null, "保留工单477丁", A1, "客服甲477");
  const dSrc = await mkTicket(null, "重复工单477戊", A1, "客服甲477");
  await action("requestTicketApproval",
    { ...A1, ticketId: dTgt.id, type: "换货审批", amount: null,
      reason: "换货理由477", approverName: "客服乙477" });
  await action("requestTicketApproval",
    { ...A1, ticketId: dSrc.id, type: "退款审批", amount: 60,
      reason: "源单退款477", approverName: "客服丙477" });
  const merged = dataOf(await action("mergeTickets",
    { ...S, sourceId: dSrc.id, targetId: dTgt.id }));
  const listTgt = dataOf(await action("listTicketApprovals",
    { ...S, ticketId: dTgt.id }));
  const listSrc = dataOf(await action("listTicketApprovals",
    { ...S, ticketId: dSrc.id }));
  check("合并迁入审批、双待审批源单自动撤销只剩一条待审批",
    merged.movedApprovals === 1 && listTgt.total === 2
    && listTgt.pendingCount === 1 && listSrc.total === 0
    && listTgt.items.some((x) => x.status === "cancelled"),
    JSON.stringify({ m: merged.movedApprovals,
      tgt: listTgt.total, pending: listTgt.pendingCount,
      src: listSrc.total }));
  const mergedReq = await action("requestTicketApproval",
    { ...S, ticketId: dSrc.id, type: "退款审批", amount: 10,
      reason: "合并后申请477", approverName: "客服乙477" });
  const child = dataOf(await action("saveTicket", { ...A1,
    title: "子工单477", description: "仓库确认", contact: "",
    priority: "普通", status: "待处理", conversationId: null,
    agentName: "客服甲477", parentId: dTgt.id }));
  const childReq = await action("requestTicketApproval",
    { ...S, ticketId: child.id, type: "退款审批", amount: 10,
      reason: "子单申请477", approverName: "客服乙477" });
  dbRun("UPDATE tickets SET source = 'low_rating' WHERE id = ?", b.id);
  const lowReq = await action("requestTicketApproval",
    { ...S, ticketId: b.id, type: "退款审批", amount: 10,
      reason: "低分申请477", approverName: "客服乙477" });
  dbRun("UPDATE tickets SET source = '' WHERE id = ?", b.id);
  check("已合并/子工单/低分内部跟进不能申请审批",
    mergedReq.status >= 400 && childReq.status >= 400
    && errOf(childReq).includes("子工单")
    && lowReq.status >= 400 && errOf(lowReq).includes("内部跟进"),
    [errOf(mergedReq), errOf(childReq), errOf(lowReq)].join(" | "));

  // E：CSV 待审批三列（无金额理由）+ 导回不伪造；开放 API
  const csvOut = dataOf(await action("exportTicketsCsv", S));
  check("工单 CSV 含待审批三列且不带金额理由",
    (csvOut.csv ?? "").includes("待审批类型,待审批审批人,待审批申请时间")
    && (csvOut.csv ?? "").includes("优惠审批")
    && !(csvOut.csv ?? "").includes("优惠理由477"),
    (csvOut.csv ?? "").slice(0, 300));
  const apprBefore = dbAll(
    "SELECT COUNT(*) AS n FROM ticket_approvals")[0]?.n;
  const csvIn = dataOf(await action("importTicketsCsv",
    { ...S, csv: csvOut.csv }));
  const apprAfter = dbAll(
    "SELECT COUNT(*) AS n FROM ticket_approvals")[0]?.n;
  check("带待审批列 CSV 整份导回不重复建单不伪造审批",
    csvIn.imported === 0 && csvIn.invalid === 0
    && apprAfter === apprBefore,
    JSON.stringify({ csvIn, apprBefore, apprAfter }));
  const createdKey = dataOf(await action("createApiKey", { ...S,
    name: "审批同步477", scopes: ["tickets:read"],
    expiresInDays: 90 }));
  const openRes = await fetch(`${base}/open-api/v1/tickets?limit=500`,
    { headers: { "x-api-key": createdKey.apiKey ?? "" } });
  const openBody = await openRes.json().catch(() => ({}));
  const openItem = (openBody.items ?? []).find((t) => t.id === c.id);
  check("开放 API 同步待审批类型审批人时刻且无金额理由",
    openRes.status === 200
    && openItem?.pendingApprovalType === "优惠审批"
    && openItem?.pendingApprovalApprover === "客服乙477"
    && Boolean(openItem?.pendingApprovalCreatedAt)
    && !JSON.stringify(openBody).includes("优惠理由477"),
    JSON.stringify(openItem).slice(0, 300));

  // F：客户擦除连带审批
  const visErase = dataOf(await action("visitorStart",
    { visitorName: "擦除客户477", memberId: "M477" }));
  const e = await mkTicket(visErase, "擦除工单477", A1, "客服甲477");
  await action("requestTicketApproval",
    { ...A1, ticketId: e.id, type: "退款审批", amount: 33,
      reason: "擦除理由477", approverName: "客服丙477" });
  const preview = dataOf(await action("previewCustomerErasure",
    { ...S, customerKey: "member:M477" }));
  const erased = dataOf(await action("eraseCustomerData",
    { ...S, customerKey: "member:M477", confirmName: "擦除客户477" }));
  const erasedRows = dbAll(
    "SELECT COUNT(*) AS n FROM ticket_approvals WHERE ticket_id = ?",
    e.id);
  check("擦除预览计数并连带删审批行",
    preview.ticketApprovals === 1 && erased.ok === true
    && erased.ticketApprovals === 1 && erasedRows[0]?.n === 0,
    JSON.stringify({ preview: preview.ticketApprovals,
      erased: erased.ticketApprovals, rows: erasedRows }));

  // G：改名连带 + 停用清审批人 + 管理员接批 + 停用不可选
  const accounts = dataOf(await action("listAccounts", S));
  const acctA2 = (accounts.items ?? [])
    .find((x) => x.agentName === "客服乙477");
  await action("updateAccount", { ...S, id: acctA2.id,
    name: "客服乙477新", role: "agent",
    email: "agent2-477@example.com" });
  const renamed = dbAll(
    "SELECT approver_name FROM ticket_approvals WHERE id = ?",
    cReq.approval.id);
  check("成员改名连带审批人",
    renamed[0]?.approver_name === "客服乙477新",
    JSON.stringify(renamed));
  await action("createAccount", { ...S,
    account: "admin2-477@example.com", name: "管理员乙477",
    role: "admin", password: "Admin2Init477!" });
  const S2 = { sessionToken: await loginAs("admin2-477@example.com",
    "Admin2Init477!", "Admin2Pass477!") };
  await action("setAccountEnabled",
    { ...S, id: acctA2.id, enabled: false });
  const released = dbAll(
    "SELECT approver_name FROM ticket_approvals WHERE id = ?",
    cReq.approval.id);
  check("停用成员清待审批审批人并通知管理员接批",
    released[0]?.approver_name === ""
    && (await noticesOf(S2)).includes("工单审批待接批"),
    JSON.stringify(released));
  const fallback = dataOf(await action("decideTicketApproval",
    { ...S, id: cReq.approval.id, status: "approved",
      note: "管理员接批477" }));
  const disabledPick = await action("requestTicketApproval",
    { ...A1, ticketId: b.id, type: "退款审批", amount: 10,
      reason: "选停用人477", approverName: "客服乙477新" });
  check("审批人不可用时管理员接批、停用账号不能选作审批人",
    fallback.approval?.status === "approved"
    && disabledPick.status >= 400
    && errOf(disabledPick).includes("已停用"),
    JSON.stringify({ f: fallback.approval?.status,
      d: errOf(disabledPick) }));

  // H：演示隔离 + 清演示级联 + 删单级联
  await action("loadDemo", S);
  const withDemo = dataOf(await action("listTickets",
    { ...S, includeDemo: true }));
  const demoTicket = (withDemo.items ?? []).find((t) => t.isDemo);
  check("演示工单存在", Boolean(demoTicket),
    JSON.stringify(withDemo.items?.length));
  if (demoTicket) {
    const demoReq = await action("requestTicketApproval",
      { ...S, ticketId: demoTicket.id, type: "退款审批",
        amount: 10, reason: "演示申请477",
        approverName: "客服甲477" });
    check("演示工单不能申请审批",
      demoReq.status >= 400 && errOf(demoReq).includes("演示"),
      errOf(demoReq));
    const nowMs = Date.now();
    dbRun("INSERT INTO ticket_approvals (ticket_id, type,"
      + " amount_cents, reason, requester_name, approver_name,"
      + " created_at, updated_at)"
      + " VALUES (?, '退款审批', 1000, '演示理由477', '客服甲477',"
      + " '客服丙477', ?, ?)", demoTicket.id, nowMs, nowMs);
    await action("clearDemo", S);
    const demoRows = dbAll(
      "SELECT COUNT(*) AS n FROM ticket_approvals"
      + " WHERE ticket_id = ?", demoTicket.id);
    check("清演示连带删审批行", demoRows[0]?.n === 0,
      JSON.stringify(demoRows));
  }
  await action("deleteTicket", { ...S, id: dTgt.id });
  const deletedRows = dbAll(
    "SELECT COUNT(*) AS n FROM ticket_approvals WHERE ticket_id = ?",
    dTgt.id);
  check("删工单连带删审批行", deletedRows[0]?.n === 0,
    JSON.stringify(deletedRows));

  // I：v4.7.4 首响实际 0 秒达成率封顶（顺手修复）
  const month = new Intl.DateTimeFormat("en-CA",
    { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit" })
    .format(new Date());
  await action("saveAgentGoal", { ...S, agentName: "客服甲477",
    month, targetFirstResponseSeconds: 60 });
  dbRun("INSERT INTO stats_conv_agg (bucket, assignee, channel,"
    + " status, is_demo, conv_count, first_resp_sum_ms,"
    + " first_resp_count) VALUES (?, '客服甲477', 'web', 'closed',"
    + " 0, 1, 0, 1)", Date.now());
  const goals = dataOf(await action("listAgentGoals",
    { ...S, month }));
  const goalRow = (goals.rows ?? [])
    .find((r) => r.name === "客服甲477");
  check("首响实际 0 秒有样本达成率封顶 1000% 且达标",
    goalRow?.firstResponse?.actual === 0
    && goalRow?.firstResponse?.sampleCount >= 1
    && goalRow?.firstResponse?.attainment === 1000
    && goalRow?.firstResponse?.met === true,
    JSON.stringify(goalRow?.firstResponse));

  // J：审计只记编号不记金额理由
  const auditRows = dbAll("SELECT action, outcome, detail, target"
    + " FROM audit_logs WHERE action IN"
    + " ('requestTicketApproval', 'decideTicketApproval')");
  check("审批申请/批复进操作审计且不记金额理由意见",
    auditRows.filter((r) => r.outcome === "success").length >= 5
    && auditRows.every((r) =>
      !String(r.detail).includes(REASON)
      && !String(r.target).includes(REASON)
      && !String(r.detail).includes("同意按实付退款477")),
    JSON.stringify(auditRows).slice(0, 300));
} catch (e) {
  failed++;
  console.log(`FAIL - 脚本异常 ${e instanceof Error ? e.stack : e}`);
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
