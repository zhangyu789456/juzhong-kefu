/* v3.1.9 审计/UI/售卖回归：资金凭证/订单号身份统一（大小写+
   内部空格不敏感防重，收款交易号账本后缀精确比对）。登录页未动；
   微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.1.9 多处一致", CUR === "3.1.9"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.1<em>.9</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("凭证归一口径已改",
  actSrc.includes("function normalizeRefKey")
  && actSrc.includes("function refKeySql")
  && appSrc.includes("大小写/空格不敏感"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v319-"));
const port = 31900 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!" },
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
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return "";
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    return dataOf(await action("login",
      { account, password: "AgentPass456!" })).sessionToken ?? "";
  }
  return first.sessionToken;
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  /* AI 额度付款凭证：换大小写/加空格不能重复发放 */
  const grant1 = dataOf(await action("grantAiQuotaPack",
    { ...S, packCode: "pack99", paymentRef: "WX319ABC" }));
  check("额度包首次发放", grant1.quota?.balance === 10000,
    JSON.stringify(grant1.quota));
  const grantDup = await action("grantAiQuotaPack",
    { ...S, packCode: "pack99", paymentRef: "wx319 abc" });
  check("付款凭证异写法重复发放被拒",
    errOf(grantDup).includes("已入账"), errOf(grantDup));
  const grant2 = dataOf(await action("grantAiQuotaPack",
    { ...S, packCode: "pack99", paymentRef: "WX319ABD" }));
  check("不同凭证正常发放", grant2.quota?.balance === 20000,
    JSON.stringify(grant2.quota));

  /* 订单号：ORD319 与 ord 319 不能建成两张订单 */
  const tx1 = dataOf(await action("createTransaction", { ...S,
    orderNo: "ORD319A", sellerName: "卖家319", buyerName: "买家319",
    productName: "商品319", amountCents: 10000 }));
  check("订单创建", tx1.transaction?.orderNo === "ORD319A",
    JSON.stringify(tx1));
  const txDup = await action("createTransaction", { ...S,
    orderNo: "ord319 a", sellerName: "卖家319", buyerName: "买家319",
    productName: "商品319", amountCents: 10000 });
  check("订单号异写法重复建单被拒",
    errOf(txDup).includes("已存在"), errOf(txDup));

  /* 打款凭证：两张售后单不能共用同一凭证的异写法 */
  const txId = tx1.transaction.id;
  const as1 = dataOf(await action("createAfterSale", { ...S,
    transactionId: txId, type: "refund", amountCents: 1000,
    reason: "退款319甲" }));
  const as2 = dataOf(await action("createAfterSale", { ...S,
    transactionId: txId, type: "refund", amountCents: 1000,
    reason: "退款319乙" }));
  const conf1 = dataOf(await action("confirmAfterSaleVoucher", { ...S,
    afterSaleId: as1.afterSale.id, voucherNo: "VOU319XYZ" }));
  check("售后单凭凭证确认完成",
    conf1.afterSale?.status === "completed", JSON.stringify(conf1));
  const confDup = await action("confirmAfterSaleVoucher", { ...S,
    afterSaleId: as2.afterSale.id, voucherNo: "vou319 xyz" });
  check("打款凭证异写法确认第二张被拒",
    errOf(confDup).includes("已用于其他售后单"), errOf(confDup));

  /* 收款交易号：子串不误拦、异写法真重复被拒 */
  await action("savePayConfig",
    { ...S, provider: "alipay", merchantId: "test-app-id", apiKey: "test-key" });
  const start = dataOf(await action("visitorStart", { visitorName: "访客319" }));
  const mkTransfer = async (amount) => dataOf(await action("createChatTransfer",
    { ...S, conversationId: start.id, kind: "redpacket", amount,
      message: "", senderRole: "agent" })).transfer;
  const t1 = await mkTransfer(1);
  const t2 = await mkTransfer(2);
  const t3 = await mkTransfer(3);
  const c1 = dataOf(await action("confirmChatTransferCollection",
    { ...S, transferId: t1.id, collectionRef: "COL319ABC4" }));
  check("收款确认第一笔", c1.transfer?.status === "pending",
    JSON.stringify(c1));
  const cSub = dataOf(await action("confirmChatTransferCollection",
    { ...S, transferId: t2.id, collectionRef: "COL319ABC" }));
  check("交易号为另一笔子串不误拦",
    cSub.transfer?.status === "pending", JSON.stringify(cSub));
  const cDup = await action("confirmChatTransferCollection",
    { ...S, transferId: t3.id, collectionRef: "col319 abc4" });
  check("收款交易号异写法重复确认被拒",
    errOf(cDup).includes("不能重复使用"), errOf(cDup));

  /* 存量异写法行：订单号/凭证存异写法仍防重，对账报重复凭证 */
  const db = new Database(join(dataDir, "juzhong.db"));
  db.query(`UPDATE transactions SET order_no = 'LEGACY 319B'
    WHERE id = ?`).run(txId);
  db.query(`UPDATE after_sales SET voucher_no = 'vou319 xyz',
    status = 'completed' WHERE id = ?`).run(as2.afterSale.id);
  db.close();
  const txLegacyDup = await action("createTransaction", { ...S,
    orderNo: "legacy319b", sellerName: "卖家319", buyerName: "买家319",
    productName: "商品319", amountCents: 5000 });
  check("存量异写法订单号防重兼容",
    errOf(txLegacyDup).includes("已存在"), errOf(txLegacyDup));
  const rec = dataOf(await action("reconcileFunds", S));
  check("对账报异写法重复打款凭证",
    (rec.issues ?? []).some((i) => i.kind === "duplicate_voucher"),
    JSON.stringify(rec.issues?.map((i) => i.kind)));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.1.9 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
