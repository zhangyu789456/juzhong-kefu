/* v3.5.9 审计/UI/售卖回归：历史订单售后防重复退款
   （此前订单按已退款/部分退款/已扣款补录历史订单后，售后
   剩余金额只按本系统售后单合计计算——历史已全额退款订单
   照样能再建全额退款售后单，凭证确认/渠道打款即重复退款；
   历史部分退款/已扣款金额不明同样可再退全额超退；存量待
   处理售后单凭证确认后还会把「已退款」改写成部分退款抹掉
   历史事实）。登录页未动；微信/QQ/在线支付未配置不变。
   用 bun 运行。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知问题，
   本脚本只钉当前版本。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const CUR = JSON.parse(read("package.json")).version;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 900)); }
};
const appSrc = read("client/src/App.tsx");
const actSrc = read("server/src/actions.ts");
check("版本 3.5.9 多处一致", CUR === "3.5.9"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.5<em>.9</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.5.9）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("历史售后拦截唯一辅助接线", actSrc.includes("historicalAfterSaleBlock")
  && appSrc.includes("已全额退款，不能再提交售后"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v359-"));
const port = 35900 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000" },
    stdio: ["ignore", "pipe", "pipe"],
  });
};
const stopServer = async () => {
  if (!proc) return;
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  proc = null;
};
const waitHealth = async () => {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return await r.json(); }
    catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
};
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (res) => res.body.data ?? {};
const errOf = (res) => String(res.body.error ?? "");

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const first = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  let admin = first.sessionToken;
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: admin,
      currentPassword: "TestPass123!", newPassword: "AgentPass456!",
      confirmPassword: "AgentPass456!" });
    admin = dataOf(await action("login",
      { account: "admin", password: "AgentPass456!" })).sessionToken;
  }
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const dbExec = (sql, ...params) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    const out = db.query(sql).all(...params);
    db.close();
    return out;
  };
  const mkTx = async (orderNo, status, amountCents = 10000) =>
    dataOf(await action("createTransaction", { ...S, orderNo,
      sellerName: "卖家359", buyerName: "买家359", productName: "商品359",
      amountCents, status })).transaction;
  const txStatus = async (id) => dataOf(await action("listTransactions",
    { ...S, search: "359" })).items?.find((t) => t.id === id)?.status;

  /* ---- A 历史状态订单拒绝建售后（退款/扣款都拒，不落单/账本） ---- */
  const hist = {};
  for (const status of ["refunded", "partially_refunded", "deducted"]) {
    hist[status] = await mkTx(`HIST359-${status}`, status);
    for (const type of ["refund", "deduction"]) {
      const res = await action("createAfterSale", { ...S,
        transactionId: hist[status].id, type, amountCents: 10000,
        reason: "历史订单重复售后359" });
      check(`历史 ${status} 订单拒绝再建${type === "refund" ? "退款" : "扣款"}售后`,
        !dataOf(res).ok && errOf(res).includes("不能再创建售后单"),
        JSON.stringify(res.body));
    }
  }
  check("历史订单拒绝建单不落售后单/账本",
    dbExec("SELECT COUNT(*) AS n FROM after_sales")[0].n === 0
    && dbExec("SELECT COUNT(*) AS n FROM ledger")[0].n === 0);

  /* ---- B 系统内售后推导状态不受影响：部分退→全额退→剩余为零 ---- */
  const paid = await mkTx("PAID359-A", "paid");
  const af1 = dataOf(await action("createAfterSale", { ...S,
    transactionId: paid.id, type: "refund", amountCents: 4000,
    reason: "部分退款359", clientRequestId: "v359-af1" })).afterSale;
  check("已支付订单可建部分退款售后", Boolean(af1?.id));
  const af1Retry = dataOf(await action("createAfterSale", { ...S,
    transactionId: paid.id, type: "refund", amountCents: 4000,
    reason: "部分退款359", clientRequestId: "v359-af1" })).afterSale;
  check("售后建单幂等重试回原单", af1Retry?.id === af1.id);
  await action("confirmAfterSaleVoucher", { ...S, afterSaleId: af1.id,
    voucherNo: "V359-A1" });
  check("部分退款完成订单状态=部分退款",
    await txStatus(paid.id) === "partially_refunded");
  const af2 = dataOf(await action("createAfterSale", { ...S,
    transactionId: paid.id, type: "refund", amountCents: 6000,
    reason: "退剩余359" })).afterSale;
  check("系统部分退款后可退剩余金额", Boolean(af2?.id));
  await action("confirmAfterSaleVoucher", { ...S, afterSaleId: af2.id,
    voucherNo: "V359-A2" });
  check("全额退款完成订单状态=已退款", await txStatus(paid.id) === "refunded");
  const af3 = await action("createAfterSale", { ...S,
    transactionId: paid.id, type: "refund", amountCents: 100,
    reason: "超退359" });
  check("系统全额退款后剩余为零拒绝再退",
    !dataOf(af3).ok && errOf(af3).includes("剩余"),
    JSON.stringify(af3.body));

  /* ---- C 系统扣款推导状态：扣款后可退剩余 ---- */
  const paid2 = await mkTx("PAID359-B", "paid");
  const ded = dataOf(await action("createAfterSale", { ...S,
    transactionId: paid2.id, type: "deduction", amountCents: 3000,
    reason: "扣款359" })).afterSale;
  await action("confirmAfterSaleVoucher", { ...S, afterSaleId: ded.id,
    voucherNo: "V359-B1" });
  check("扣款完成订单状态=已扣款", await txStatus(paid2.id) === "deducted");
  const afB = dataOf(await action("createAfterSale", { ...S,
    transactionId: paid2.id, type: "refund", amountCents: 7000,
    reason: "扣后退剩余359" })).afterSale;
  check("系统已扣款订单可退剩余金额", Boolean(afB?.id));

  /* ---- D 存量待处理售后单：渠道打款拒绝、凭证确认不降级 ---- */
  const now = Date.now();
  const db = new Database(join(dataDir, "juzhong.db"));
  const legacy = db.query(`INSERT INTO after_sales
    (transaction_id, type, amount_cents, reason, status, operator,
     created_at, updated_at) VALUES (?, 'refund', 10000, '旧版存量单359',
     'pending', 'admin', ?, ?) RETURNING id`)
    .get(hist.refunded.id, now, now);
  db.query(`INSERT INTO ledger
    (ref_type, ref_id, direction, amount_cents, reason, operator, status,
     created_at) VALUES ('refund', ?, 'out', 10000, '旧版存量账本359',
     'admin', 'pending', ?)`).run(legacy.id, now);
  db.close();
  const payout = await action("executeAfterSalePayout", { ...S,
    afterSaleId: legacy.id, payeeAccount: "buyer359@example.com" });
  check("历史已退款存量待处理单渠道打款拒绝（未配渠道也先明示）",
    errOf(payout).includes("已全额退款") && errOf(payout).includes("不能再打款"),
    JSON.stringify(payout.body));
  check("打款拒绝后售后单仍待处理（未误置处理中）",
    dbExec("SELECT status FROM after_sales WHERE id = ?",
      legacy.id)[0].status === "pending");
  const voucher = await action("confirmAfterSaleVoucher", { ...S,
    afterSaleId: legacy.id, voucherNo: "V359-LEGACY" });
  check("凭凭证确认存量单仍可记录完成",
    dataOf(voucher).afterSale?.status === "completed",
    JSON.stringify(voucher.body));
  check("凭证确认后历史已退款状态不降级",
    await txStatus(hist.refunded.id) === "refunded");

  /* ---- E 对账不报历史补录状态不一致 ---- */
  const rec = dataOf(await action("reconcileFunds", S));
  const mismatch = (rec.issues ?? [])
    .filter((i) => i.kind === "transaction_status_mismatch");
  check("资金对账不报历史补录状态不一致", mismatch.length === 0,
    JSON.stringify(mismatch));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.5.9 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
