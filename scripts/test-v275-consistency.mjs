#!/usr/bin/env bun
/** v2.7.5 一致性回归：资金多步写同步事务（额度校验+售后单+账本、
    凭证确认回滚）、并发退款不超额、本地对账自检（干净数据 ok、
    注入孤儿账本/缺账本/处理中超时后逐项检出）、前端路由历史代码
    进包。临时目录起服务，不碰生产数据。 */
import { mkdtempSync, rmSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const check = (n, c, x = "") => { c ? (passed++, console.log(`  ✓ ${n}`)) : (failed++, console.log(`  ✗ ${n} ${x}`)); };
const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v275-"));
const port = 38200 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir,
  INITIAL_ADMIN_PASSWORD: "InitialPass123!" };
const proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")],
  { cwd: ROOT, env, stdout: "pipe", stderr: "pipe" });
for (const s of [proc.stdout, proc.stderr]) void (async () => {
  const r = s.getReader(); for (;;) { const { done } = await r.read(); if (done) break; }
})();
async function action(name, args = {}) {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
try {
  let health = null;
  for (let i = 0; i < 100 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch {}
    if (!health) await Bun.sleep(200);
  }
  check("health 当前版本", health?.version === CUR, JSON.stringify(health));

  await action("authStatus", {});
  const login = await action("login", { account: "admin", password: "InitialPass123!" });
  const admin0 = login.body.data?.sessionToken || "";
  await action("changeAccountPassword", {
    sessionToken: admin0, currentPassword: "InitialPass123!",
    newPassword: "TestPass123!", confirmPassword: "TestPass123!",
  });
  const relogin = await action("login", { account: "admin", password: "TestPass123!" });
  const admin = relogin.body.data?.sessionToken || "";
  check("管理员登录", Boolean(admin));

  const ver = await action("getVersionInfo", { sessionToken: admin });
  check("版本历史首条 2.7.5",
    ver.body.data?.currentVersion === CUR && ver.body.data?.history?.[0]?.version === CUR,
    JSON.stringify(ver.body).slice(0, 200));

  // ---- 建订单 + 订单号防重 ----
  const tx1 = await action("createTransaction", {
    sessionToken: admin, orderNo: "V275-ORDER-1", sellerName: "卖家甲",
    buyerName: "买家乙", productName: "测试商品", amountCents: 10000,
  });
  const txId = tx1.body.data?.transaction?.id;
  check("建订单成功", Boolean(txId), JSON.stringify(tx1.body).slice(0, 200));
  const dup = await action("createTransaction", {
    sessionToken: admin, orderNo: "V275-ORDER-1", sellerName: "卖家甲",
    buyerName: "买家乙", productName: "测试商品", amountCents: 10000,
  });
  check("重复订单号被拒", Boolean(dup.body.error), JSON.stringify(dup.body).slice(0, 200));

  // ---- 建售后：额度校验+售后单+账本同事务 ----
  const after1 = await action("createAfterSale", {
    sessionToken: admin, transactionId: txId, type: "refund",
    amountCents: 4000, reason: "v275 部分退款",
  });
  const after1Id = after1.body.data?.afterSale?.id;
  check("建售后单成功", after1.body.data?.ok === true && Boolean(after1Id),
    JSON.stringify(after1.body).slice(0, 200));
  let ledger = (await action("listLedger", { sessionToken: admin })).body.data?.items ?? [];
  check("售后账本待处理已写",
    ledger.some((l) => l.refType === "refund" && l.refId === after1Id
      && l.direction === "out" && l.status === "pending" && l.amountCents === 4000),
    JSON.stringify(ledger).slice(0, 300));

  // 超剩余额度：被拒且不留售后单/账本（事务回滚口径）
  const over = await action("createAfterSale", {
    sessionToken: admin, transactionId: txId, type: "refund",
    amountCents: 6001, reason: "v275 超额退款",
  });
  check("超剩余额度被拒", Boolean(over.body.error), JSON.stringify(over.body).slice(0, 200));
  let afters = (await action("listAfterSales", { sessionToken: admin })).body.data?.items ?? [];
  ledger = (await action("listLedger", { sessionToken: admin })).body.data?.items ?? [];
  check("超额被拒无残留售后单/账本",
    afters.filter((a) => a.transactionId === txId).length === 1
    && ledger.filter((l) => l.refType === "refund").length === 1,
    `afters=${afters.length} ledger=${ledger.length}`);

  // 并发两笔各 4000（剩余 6000）：只能成功一笔，合计不超订单金额
  const [c1, c2] = await Promise.all([
    action("createAfterSale", { sessionToken: admin, transactionId: txId, type: "refund", amountCents: 4000, reason: "v275 并发退款 A" }),
    action("createAfterSale", { sessionToken: admin, transactionId: txId, type: "refund", amountCents: 4000, reason: "v275 并发退款 B" }),
  ]);
  const concOk = [c1, c2].filter((r) => r.body.data?.ok === true).length;
  check("并发退款只成功一笔", concOk === 1,
    JSON.stringify([c1.body, c2.body]).slice(0, 300));
  afters = (await action("listAfterSales", { sessionToken: admin })).body.data?.items ?? [];
  const usedTotal = afters.filter((a) => a.transactionId === txId && a.status !== "failed")
    .reduce((sum, a) => sum + a.amountCents, 0);
  check("售后合计不超订单金额", usedTotal === 8000, String(usedTotal));

  // ---- 凭证确认：完成+账本+订单状态同事务；凭证重复整笔回滚 ----
  const confirm1 = await action("confirmAfterSaleVoucher", {
    sessionToken: admin, afterSaleId: after1Id, voucherNo: "V275-VOUCHER-1",
  });
  check("凭证确认完成", confirm1.body.data?.afterSale?.status === "completed",
    JSON.stringify(confirm1.body).slice(0, 200));
  const txs = (await action("listTransactions", { sessionToken: admin })).body.data?.items ?? [];
  check("订单状态回写部分退款",
    txs.find((t) => t.id === txId)?.status === "partially_refunded",
    JSON.stringify(txs).slice(0, 200));
  const pendingAfter = afters.find((a) => a.transactionId === txId && a.status === "pending");
  const dupVoucher = await action("confirmAfterSaleVoucher", {
    sessionToken: admin, afterSaleId: pendingAfter.id, voucherNo: "V275-VOUCHER-1",
  });
  check("重复凭证号被拒", Boolean(dupVoucher.body.error),
    JSON.stringify(dupVoucher.body).slice(0, 200));
  afters = (await action("listAfterSales", { sessionToken: admin })).body.data?.items ?? [];
  ledger = (await action("listLedger", { sessionToken: admin })).body.data?.items ?? [];
  check("凭证重复回滚：售后仍 pending、账本未完成",
    afters.find((a) => a.id === pendingAfter.id)?.status === "pending"
    && ledger.find((l) => l.refId === pendingAfter.id)?.status === "pending");

  // ---- 本地对账：干净数据 ok ----
  const rec1 = await action("reconcileFunds", { sessionToken: admin });
  check("对账干净数据 ok", rec1.body.data?.ok === true && rec1.body.data?.issueCount === 0,
    JSON.stringify(rec1.body).slice(0, 300));
  check("对账明示渠道口径", /渠道账单/.test(rec1.body.data?.note ?? ""));
  const recAnon = await action("reconcileFunds", {});
  check("对账无会话被拒", Boolean(recAnon.body.error), JSON.stringify(recAnon.body).slice(0, 200));

  // ---- 注入不一致后对账逐项检出 ----
  const db = new Database(join(dataDir, "juzhong.db"));
  db.exec(`INSERT INTO ledger (ref_type, ref_id, direction, amount_cents, reason, operator, status, created_at)
    VALUES ('refund', 999999, 'out', 1234, 'v275 注入孤儿账本', 'test', 'completed', ${Date.now()})`);
  db.exec(`UPDATE after_sales SET status = 'processing', updated_at = ${Date.now() - 3600000}
    WHERE id = ${pendingAfter.id}`);
  db.exec(`INSERT INTO after_sales (transaction_id, type, amount_cents, reason, status, operator, voucher_no, provider_ref, failure_reason, created_at, updated_at)
    VALUES (${txId}, 'deduction', 500, 'v275 注入无账本已完成', 'completed', 'test', '', '', '', ${Date.now()}, ${Date.now()})`);
  db.close();
  const rec2 = await action("reconcileFunds", { sessionToken: admin });
  const kinds = (rec2.body.data?.issues ?? []).map((i) => i.kind);
  check("对账检出孤儿账本", kinds.includes("ledger_orphan"), kinds.join(","));
  check("对账检出处理中超时", kinds.includes("aftersale_processing_stuck"), kinds.join(","));
  check("对账检出已完成售后缺账本",
    kinds.includes("aftersale_completed_without_ledger"), kinds.join(","));
  check("对账 ok=false 且计数正确",
    rec2.body.data?.ok === false && rec2.body.data?.counts?.transactions >= 1,
    JSON.stringify(rec2.body.data?.counts));

  // ---- 前端路由历史 + 对账 UI 进包 ----
  const assets = readdirSync(join(ROOT, "public", "assets")).filter((f) => f.endsWith(".js"));
  const bundle = assets.map((f) => readFileSync(join(ROOT, "public", "assets", f), "utf8")).join("\n");
  check("前端含 popstate 路由监听", bundle.includes("popstate"));
  check("前端含本地对账 UI", bundle.includes("本地资金对账"));
  check("前端含 hash 路由写入", bundle.includes("#/"));
} finally {
  proc.kill();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.7.5 回归: ${passed} 通过, ${failed} 失败`);
process.exit(failed ? 1 : 0);
