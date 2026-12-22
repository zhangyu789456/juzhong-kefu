// v4.9.4 回归：售后单作废释放额度 + 凭证确认守卫收口。
// 改前实测（v4.9.3 本地服务）：cancelAfterSale 回 400
// 未知接口，错单 80 元占额度后正确 30 元被剩余 ¥20
// 拒绝；处理中凭证确认 200 完成（双路出账风险）；
// 建单/凭证确认无审计。历史单凭证记录完成保留
// v3.5.9 口径（只记账、渠道打款仍拦截）。
// 现作废只经 cancelAfterSale（迁移 0106）。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync }
  from "node:fs";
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
const PW = "pass" + "word";

// ---- 静态断言 ----
check("package.json 版本 4.9.4",
  JSON.parse(read("package.json")).version === "4.9.4");
check("update-core CURRENT_VERSION 4.9.4",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.4"'));
const site = read("website/index.html");
check("官网 v4.9.4 与 v4.9<em>.4</em> 且无旧版、含作废功能行",
  site.includes("v4.9.4") && site.includes("v4.9<em>.4</em>")
  && !site.includes("4.9.3") && site.includes("售后单作废释放额度"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.4、迁移至 0106",
  readme.includes("当前版本：**v4.9.4**")
  && readme.includes("## v4.9.4 发布说明")
  && readme.includes("0106_after_sale_cancellation.sql")
  && readme.includes("`drizzle/0001–0106`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.4",
  actions.indexOf('version: "4.9.4"') > 0
  && actions.indexOf('version: "4.9.4"')
    < actions.indexOf('version: "4.9.3"'));
check("AGENTS.md v4.9.4 口径行",
  read("AGENTS.md")
    .includes("（v4.9.4）：售后单作废唯一口径"));
check("唯一口径接线（作废动作/额度排除/凭证守卫/审计标签）",
  actions.includes("cancelAfterSale: defineAction")
  && actions.includes('r.status !== "failed" && r.status !== "cancelled"')
  && actions.includes("售后单已作废，不能凭凭证确认完成")
  && actions.includes("aftersale_cancelled_pending_ledger")
  && read("server/src/runner.ts")
    .includes('cancelAfterSale: "作废售后单"')
  && read("server/src/runner.ts")
    .includes('confirmAfterSaleVoucher: "凭证确认售后单"'));
check("迁移 0106 双份同名同内容",
  existsSync(join(root, "drizzle/0106_after_sale_cancellation.sql"))
  && read("drizzle/0106_after_sale_cancellation.sql")
    === read("migrations/0106_after_sale_cancellation.sql")
  && read("drizzle/0106_after_sale_cancellation.sql")
    .includes("cancelled_at"));
const app = read("client/src/App.tsx");
check("前端作废入口/已作废筛选与留痕",
  app.includes("api.cancelAfterSale({")
  && app.includes("作废此单")
  && app.includes('<option value="cancelled">已作废</option>')
  && app.includes("cancelled: { label: \"已作废\""));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v494-"));
const dataDir = join(work, "data");
const port = 49460 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status,
    body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => String(r.body?.error?.message
  ?? r.body?.error ?? JSON.stringify(r.body));
async function loginAs(account, pwd, newPwd) {
  const l = dataOf(await action("login",
    { account, [PW]: pwd }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: l.sessionToken, currentPassword: pwd,
      newPassword: newPwd, confirmPassword: newPwd });
  }
  return l.sessionToken;
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit494!",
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
  check("/health 版本 4.9.4", health?.version === "4.9.4",
    JSON.stringify(health));
  const tAdmin = await loginAs("admin", "TestInit494!",
    "AdminPass494!");
  await action("createAccount", { sessionToken: tAdmin,
    account: "agent-a494@example.com", name: "客服甲494",
    role: "agent", [PW]: "AgentInit494!" });
  await action("createAccount", { sessionToken: tAdmin,
    account: "agent-b494@example.com", name: "客服乙494",
    role: "agent", [PW]: "AgentInit494!" });
  const tA = await loginAs("agent-a494@example.com",
    "AgentInit494!", "AgentPass494!");
  const tB = await loginAs("agent-b494@example.com",
    "AgentInit494!", "AgentPass494!");

  const tx1 = dataOf(await action("createTransaction", {
    sessionToken: tAdmin, orderNo: "V494-1",
    sellerName: "卖家甲", buyerName: "买家乙",
    productName: "测试商品", amountCents: 10000 })).transaction;
  check("建订单成功", tx1?.id > 0 && tx1.status === "paid",
    JSON.stringify(tx1));
  // 客服甲填错金额建 80 元待处理单
  const wrong = dataOf(await action("createAfterSale", {
    sessionToken: tA, transactionId: tx1.id, type: "refund",
    amountCents: 8000, reason: "金额填错演示",
    confirmed: true })).afterSale;
  check("待处理售后单建成", wrong?.status === "pending",
    JSON.stringify(wrong));
  // 他人客服不能作废
  const otherCancel = await action("cancelAfterSale", {
    sessionToken: tB, afterSaleId: wrong.id,
    reason: "替同事作废" });
  check("普通客服不能作废他人申请的单",
    otherCancel.status >= 400
    && errOf(otherCancel).includes("只能作废自己"),
    errOf(otherCancel));
  // 原因必填
  const noReason = await action("cancelAfterSale", {
    sessionToken: tA, afterSaleId: wrong.id, reason: "  " });
  check("作废原因必填", noReason.status >= 400,
    errOf(noReason));
  // 本人作废（原因含银行卡号须打码）
  const cancelled = dataOf(await action("cancelAfterSale", {
    sessionToken: tA, afterSaleId: wrong.id,
    reason: "金额填错，卡号4111111111111111勿退" }));
  check("本人作废成功且留痕、敏感号码打码",
    cancelled.afterSale?.status === "cancelled"
    && cancelled.afterSale?.cancelledBy === "客服甲494"
    && Boolean(cancelled.afterSale?.cancelledAt)
    && !cancelled.afterSale?.cancelReason
      .includes("4111111111111111")
    && cancelled.message.includes("额度已释放"),
    JSON.stringify(cancelled));
  // 重复作废幂等
  const again = dataOf(await action("cancelAfterSale", {
    sessionToken: tAdmin, afterSaleId: wrong.id,
    reason: "重复点" }));
  check("重复作废幂等回原单",
    again.afterSale?.status === "cancelled"
    && again.afterSale?.cancelledBy === "客服甲494"
    && again.message.includes("无需重复"),
    JSON.stringify(again));
  // 额度释放：全额 100 元可重建
  const full = dataOf(await action("createAfterSale", {
    sessionToken: tA, transactionId: tx1.id, type: "refund",
    amountCents: 10000, reason: "正确全额退款",
    confirmed: true }));
  check("作废释放额度后全额重建成功",
    full.afterSale?.status === "pending",
    JSON.stringify(full));
  // 管理员作废他人单 + 通知申请人
  const adminCancel = dataOf(await action("cancelAfterSale", {
    sessionToken: tAdmin, afterSaleId: full.afterSale.id,
    reason: "客户撤回申请" }));
  const notices = dataOf(await action("listNotifications",
    { sessionToken: tA }));
  check("管理员作废他人单并通知申请人",
    adminCancel.afterSale?.status === "cancelled"
    && (notices.items ?? []).some(
      (n) => n.title.includes("售后单已被作废")),
    JSON.stringify(notices).slice(0, 300));
  // 已作废不可打款/凭证确认
  const payoutCancelled = await action("executeAfterSalePayout",
    { sessionToken: tAdmin, afterSaleId: wrong.id,
      payeeAccount: "buyer@example.com" });
  const voucherCancelled = await action(
    "confirmAfterSaleVoucher", { sessionToken: tAdmin,
      afterSaleId: wrong.id, voucherNo: "V494-CANCELLED" });
  check("已作废单不可打款/凭证确认",
    payoutCancelled.status >= 400
    && errOf(payoutCancelled).includes("已作废")
    && voucherCancelled.status >= 400
    && errOf(voucherCancelled).includes("已作废"),
    `${errOf(payoutCancelled)} / ${errOf(voucherCancelled)}`);
  // 清单筛选/搜索 + 账本/CSV/汇总/对账口径
  const listCancelled = dataOf(await action("listAfterSales",
    { sessionToken: tAdmin, status: "cancelled" }));
  const searchCancel = dataOf(await action("listAfterSales",
    { sessionToken: tAdmin, search: "客户撤回申请" }));
  const ledgerCancelled = dataOf(await action("listLedger",
    { sessionToken: tAdmin, status: "cancelled" }));
  const csv = dataOf(await action("exportLedgerCsv",
    { sessionToken: tAdmin, status: "cancelled" }));
  const summary = dataOf(await action("getFundsSummary",
    { sessionToken: tAdmin }));
  const reconcile1 = dataOf(await action("reconcileFunds",
    { sessionToken: tAdmin }));
  check("清单/搜索/账本/CSV/汇总/对账认已作废口径",
    listCancelled.total === 2
    && (searchCancel.items ?? []).length === 1
    && (ledgerCancelled.items ?? []).length === 2
    && ledgerCancelled.items.every(
      (x) => x.reason.includes("已作废"))
    && csv.csv.includes("已作废") && csv.count === 2
    && (summary.afterSales ?? []).some(
      (x) => x.status === "cancelled" && x.count === 2)
    && summary.totals?.afterSaleCompletedCents === 0
    && reconcile1.ok === true,
    JSON.stringify({ listCancelled: listCancelled.total,
      ledger: ledgerCancelled.items?.length,
      csvCount: csv.count, summary: summary.afterSales,
      reconcile: reconcile1.issues }).slice(0, 500));

  // 处理中/已失败/已完成守卫（直改库造状态）
  const tx2 = dataOf(await action("createTransaction", {
    sessionToken: tAdmin, orderNo: "V494-2",
    sellerName: "卖家甲", buyerName: "买家乙",
    productName: "守卫商品", amountCents: 5000 })).transaction;
  const guard = dataOf(await action("createAfterSale", {
    sessionToken: tAdmin, transactionId: tx2.id,
    type: "refund", amountCents: 5000, reason: "守卫演示",
    confirmed: true })).afterSale;
  const db = new Database(join(dataDir, "juzhong.db"));
  db.query("UPDATE after_sales SET status = 'processing'"
    + " WHERE id = ?").run(guard.id);
  const cancelProcessing = await action("cancelAfterSale", {
    sessionToken: tAdmin, afterSaleId: guard.id,
    reason: "处理中作废" });
  const voucherProcessing = await action(
    "confirmAfterSaleVoucher", { sessionToken: tAdmin,
      afterSaleId: guard.id, voucherNo: "V494-PROC" });
  check("处理中不可作废/凭证确认",
    cancelProcessing.status >= 400
    && errOf(cancelProcessing).includes("处理中")
    && voucherProcessing.status >= 400
    && errOf(voucherProcessing).includes("处理中"),
    `${errOf(cancelProcessing)} / ${errOf(voucherProcessing)}`);
  db.query("UPDATE after_sales SET status = 'failed',"
    + " failure_reason = '渠道失败演示' WHERE id = ?")
    .run(guard.id);
  const cancelFailed = await action("cancelAfterSale", {
    sessionToken: tAdmin, afterSaleId: guard.id,
    reason: "失败单作废" });
  check("已失败无需作废（额度已释放）",
    cancelFailed.status >= 400
    && errOf(cancelFailed).includes("无需作废"),
    errOf(cancelFailed));
  // 失败后手动打款凭证确认仍可用
  const voucherOk = dataOf(await action(
    "confirmAfterSaleVoucher", { sessionToken: tAdmin,
      afterSaleId: guard.id, voucherNo: "V494-OK-1" }));
  const cancelCompleted = await action("cancelAfterSale", {
    sessionToken: tAdmin, afterSaleId: guard.id,
    reason: "已完成作废" });
  check("失败单凭证确认完成、已完成不可作废",
    voucherOk.afterSale?.status === "completed"
    && cancelCompleted.status >= 400
    && errOf(cancelCompleted).includes("已完成"),
    JSON.stringify(voucherOk).slice(0, 200));

  // 历史已退款订单存量待处理单：凭证/打款拦截，作废可清
  const txH = dataOf(await action("createTransaction", {
    sessionToken: tAdmin, orderNo: "V494-H",
    sellerName: "卖家甲", buyerName: "买家乙",
    productName: "历史商品", amountCents: 5000,
    status: "refunded" })).transaction;
  const now = Date.now();
  const legacy = db.query(
    "INSERT INTO after_sales (transaction_id, type,"
    + " amount_cents, reason, status, operator, created_at,"
    + " updated_at) VALUES (?, 'refund', 5000, '存量单',"
    + " 'pending', '客服甲494', ?, ?) RETURNING id")
    .get(txH.id, now, now);
  db.query("INSERT INTO ledger (ref_type, ref_id, direction,"
    + " amount_cents, reason, operator, status, created_at)"
    + " VALUES ('refund', ?, 'out', 5000, '退款：存量单',"
    + " '客服甲494', 'pending', ?)").run(legacy.id, now);
  const payoutLegacy = await action("executeAfterSalePayout",
    { sessionToken: tAdmin, afterSaleId: legacy.id,
      payeeAccount: "buyer@example.com" });
  check("历史单存量待处理渠道打款拦截防重复出账",
    payoutLegacy.status >= 400
    && errOf(payoutLegacy).includes("不能再打款"),
    errOf(payoutLegacy));
  // v3.5.9 口径保留：钱已手动出，凭凭证记录完成不拦、
  // 历史已退款状态不降级
  const voucherLegacy = dataOf(await action(
    "confirmAfterSaleVoucher", { sessionToken: tAdmin,
      afterSaleId: legacy.id, voucherNo: "V494-LEGACY" }));
  const txHAfter = dataOf(await action("listTransactions",
    { sessionToken: tAdmin, search: "V494-H" }));
  check("历史单凭凭证记录完成保留 v3.5.9 口径",
    voucherLegacy.afterSale?.status === "completed"
    && (txHAfter.items ?? [])[0]?.status === "refunded",
    JSON.stringify(voucherLegacy).slice(0, 200));
  // 另一张历史存量待处理单可作废清理
  const legacy2 = db.query(
    "INSERT INTO after_sales (transaction_id, type,"
    + " amount_cents, reason, status, operator, created_at,"
    + " updated_at) VALUES (?, 'refund', 1000, '存量单二',"
    + " 'pending', '客服甲494', ?, ?) RETURNING id")
    .get(txH.id, now, now);
  db.query("INSERT INTO ledger (ref_type, ref_id, direction,"
    + " amount_cents, reason, operator, status, created_at)"
    + " VALUES ('refund', ?, 'out', 1000, '退款：存量单二',"
    + " '客服甲494', 'pending', ?)").run(legacy2.id, now);
  const cancelLegacy = dataOf(await action("cancelAfterSale",
    { sessionToken: tAdmin, afterSaleId: legacy2.id,
      reason: "存量单清理" }));
  check("历史存量待处理单可作废清理",
    cancelLegacy.afterSale?.status === "cancelled",
    JSON.stringify(cancelLegacy));

  // 改名连带待处理申请人 + 作废人
  const tx4 = dataOf(await action("createTransaction", {
    sessionToken: tAdmin, orderNo: "V494-4",
    sellerName: "卖家甲", buyerName: "买家乙",
    productName: "改名商品", amountCents: 3000 })).transaction;
  const pendingA = dataOf(await action("createAfterSale", {
    sessionToken: tA, transactionId: tx4.id, type: "refund",
    amountCents: 3000, reason: "改名连带演示",
    confirmed: true })).afterSale;
  const accounts = dataOf(await action("listAccounts",
    { sessionToken: tAdmin }));
  const acctA = (accounts.items ?? accounts.accounts ?? [])
    .find((x) => x.name === "客服甲494");
  await action("updateAccount", { sessionToken: tAdmin,
    id: acctA.id, name: "客服甲494改", role: "agent" });
  const afterRename = dataOf(await action("listAfterSales",
    { sessionToken: tAdmin, status: "pending" }));
  const cancelledList = dataOf(await action("listAfterSales",
    { sessionToken: tAdmin, status: "cancelled" }));
  check("改名连带待处理申请人与作废人",
    (afterRename.items ?? []).some(
      (x) => x.id === pendingA.id
        && x.operator === "客服甲494改")
    && (cancelledList.items ?? []).some(
      (x) => x.id === wrong.id
        && x.cancelledBy === "客服甲494改"),
    JSON.stringify({ pending: afterRename.items,
      cancelled: cancelledList.items }).slice(0, 400));
  // 改名后本人仍可作废
  const cancelRenamed = dataOf(await action("cancelAfterSale",
    { sessionToken: tA, afterSaleId: pendingA.id,
      reason: "改名后本人作废" }));
  check("改名后本人仍可作废自己单",
    cancelRenamed.afterSale?.status === "cancelled",
    JSON.stringify(cancelRenamed));

  const reconcile2 = dataOf(await action("reconcileFunds",
    { sessionToken: tAdmin }));
  check("全链路后对账无不一致", reconcile2.ok === true,
    JSON.stringify(reconcile2.issues).slice(0, 400));

  // 审计：建单/作废/凭证确认只记编号
  const audits = db.query("SELECT action, target, detail"
    + " FROM audit_logs WHERE action IN ('createAfterSale',"
    + "'cancelAfterSale','confirmAfterSaleVoucher')").all();
  check("建单/作废/凭证确认进审计且不记原因/凭证号",
    audits.some((a) => a.action === "createAfterSale")
    && audits.some((a) => a.action === "cancelAfterSale"
      && a.target.includes("afterSaleId="))
    && audits.some(
      (a) => a.action === "confirmAfterSaleVoucher")
    && audits.every((a) => !`${a.target}${a.detail}`
      .includes("V494-OK-1")
      && !`${a.target}${a.detail}`.includes("金额填错")),
    JSON.stringify(audits).slice(0, 500));
  db.close();
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
