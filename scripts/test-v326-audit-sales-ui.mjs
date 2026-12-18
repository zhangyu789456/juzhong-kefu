/* v3.2.6 审计/UI/售卖回归：写操作幂等补齐
   （建工单/新增订单/售后退款扣款建单/AI 额度发放与调整
   clientRequestId：同一次提交并发双发+响应丢失重试只落
   一条、账本/余额不翻倍；不同键照常新建、旧客户端不带键
   行为不变；全额退款/同付款凭证/大额二次确认后同键重试
   回原记录不误拒）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
check("版本 3.2.6 多处一致", CUR === "3.2.6"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.2<em>.6</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("前端一次提交意图一键接线（requestKeyFor 五类写操作）",
  appSrc.includes("function requestKeyFor(")
  && (appSrc.match(/requestKeyFor\(/g) ?? []).length >= 8
  && appSrc.includes("afterKeyRef.current = null")
  && appSrc.includes("grantKeyRef.current = null"));
check("服务端幂等查重与作用域键+迁移 0038",
  actSrc.includes("function scopedRequestKey(")
  && (actSrc.match(/clientRequestId: z\.string\(\)\.trim\(\)\.max\(64\)/g) ?? []).length >= 6
  && read("drizzle/0038_write_idempotency.sql")
    .includes("idx_after_sales_client_request")
  && read("drizzle/0038_write_idempotency.sql")
    .includes("idx_ai_quota_ledger_client_request"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v326-"));
const port = 32600 + Math.floor(Math.random() * 90);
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

  const conv = dataOf(await action("visitorStart",
    { visitorName: "访客326", contact: "", channel: "网站" }));
  check("访客建会话", Boolean(conv.id && conv.visitorToken),
    JSON.stringify(conv));

  /* 访客留言工单：同键并发+重试只建一张 */
  const leaveArgs = { visitorToken: conv.visitorToken,
    title: "留言326", description: "想问退款进度", contact: "",
    priority: "普通", status: "待处理", conversationId: conv.id,
    clientRequestId: "ticket-326-a" };
  const [tk1, tk2] = await Promise.all([
    action("saveTicket", leaveArgs), action("saveTicket", leaveArgs)]);
  const tk3 = await action("saveTicket", leaveArgs);
  check("访客留言同键并发+重试回同一工单",
    dataOf(tk1).id > 0 && dataOf(tk1).id === dataOf(tk2).id
    && dataOf(tk1).id === dataOf(tk3).id,
    [errOf(tk1), errOf(tk2), errOf(tk3)].join("/"));
  const tkList = dataOf(await action("listTickets",
    { ...S, search: "留言326", includeDemo: true }));
  check("留言工单只建一张", tkList.total === 1, `total=${tkList.total}`);
  const tkB = await action("saveTicket",
    { ...leaveArgs, clientRequestId: "ticket-326-b" });
  check("不同幂等键留言照常新建",
    dataOf(tkB).id > 0 && dataOf(tkB).id !== dataOf(tk1).id, errOf(tkB));
  const noKeyTk = { ...leaveArgs };
  delete noKeyTk.clientRequestId;
  const nk1 = await action("saveTicket", noKeyTk);
  const nk2 = await action("saveTicket", noKeyTk);
  check("旧客户端不带键留言两次两张（行为不变）",
    dataOf(nk1).id > 0 && dataOf(nk2).id !== dataOf(nk1).id,
    [errOf(nk1), errOf(nk2)].join("/"));

  /* 客服建工单：同键重试回原单，带 id 更新不受影响 */
  const agentTk = { ...S, title: "客服工单326", description: "跟进",
    contact: "", priority: "普通", status: "待处理",
    conversationId: null, clientRequestId: "ticket-326-c" };
  const at1 = await action("saveTicket", agentTk);
  const at2 = await action("saveTicket", agentTk);
  check("客服建工单同键重试回同一工单",
    dataOf(at1).id > 0 && dataOf(at1).id === dataOf(at2).id,
    [errOf(at1), errOf(at2)].join("/"));
  const atUpd = await action("saveTicket",
    { ...agentTk, id: dataOf(at1).id, title: "客服工单326改" });
  check("带 id 更新工单照常（幂等键不拦截更新）",
    dataOf(atUpd).id === dataOf(at1).id, errOf(atUpd));

  /* 新增订单：订单号留空自动生成，同键重试不建第二张 */
  const txArgs = { ...S, orderNo: "", sellerName: "卖家326",
    buyerName: "买家326", productName: "商品326", amountCents: 10000,
    clientRequestId: "tx-326-a" };
  const [tx1, tx2] = await Promise.all([
    action("createTransaction", txArgs), action("createTransaction", txArgs)]);
  const tx3 = await action("createTransaction", txArgs);
  check("新增订单同键并发+重试回同一订单",
    dataOf(tx1).transaction?.id > 0
    && dataOf(tx1).transaction.id === dataOf(tx2).transaction?.id
    && dataOf(tx1).transaction.id === dataOf(tx3).transaction?.id
    && dataOf(tx1).transaction.orderNo === dataOf(tx3).transaction.orderNo,
    [errOf(tx1), errOf(tx2), errOf(tx3)].join("/"));
  const txList = dataOf(await action("listTransactions",
    { ...S, search: "商品326" }));
  check("订单只建一张", txList.total === 1, `total=${txList.total}`);
  const orderId = dataOf(tx1).transaction.id;

  /* 填订单号同键重试回原单（不误报已存在）；不同键同号仍拦截 */
  const txExplicit = { ...txArgs, orderNo: "ORD326A",
    productName: "商品326乙", clientRequestId: "tx-326-b" };
  const te1 = await action("createTransaction", txExplicit);
  const te2 = await action("createTransaction", txExplicit);
  check("填订单号同键重试回原订单",
    dataOf(te1).transaction?.id > 0
    && dataOf(te1).transaction.id === dataOf(te2).transaction?.id,
    [errOf(te1), errOf(te2)].join("/"));
  const teDup = await action("createTransaction",
    { ...txExplicit, clientRequestId: "tx-326-c" });
  check("不同键同订单号仍拦截防重", errOf(teDup).includes("已存在"),
    errOf(teDup));

  /* 售后全额退款：同键重试回原单，不误报超剩余、不写第二笔账本 */
  const afterArgs = { ...S, transactionId: orderId, type: "refund",
    amountCents: 10000, reason: "全额退款326", confirmed: false,
    clientRequestId: "after-326-a" };
  const [af1, af2] = await Promise.all([
    action("createAfterSale", afterArgs), action("createAfterSale", afterArgs)]);
  const af3 = await action("createAfterSale", afterArgs);
  check("全额退款同键并发+重试回同一售后单",
    dataOf(af1).afterSale?.id > 0
    && dataOf(af1).afterSale.id === dataOf(af2).afterSale?.id
    && dataOf(af1).afterSale.id === dataOf(af3).afterSale?.id,
    [errOf(af1), errOf(af2), errOf(af3)].join("/"));
  const afList = dataOf(await action("listAfterSales",
    { ...S, transactionId: orderId }));
  check("售后单只建一张", afList.total === 1, `total=${afList.total}`);
  const ledger = dataOf(await action("listLedger",
    { ...S, search: "全额退款326" }));
  check("账本只记一笔退款", ledger.total === 1, `total=${ledger.total}`);
  const afOver = await action("createAfterSale",
    { ...afterArgs, amountCents: 1, clientRequestId: "after-326-b" });
  check("不同键超剩余可退仍拦截", errOf(afOver).includes("超过"),
    errOf(afOver));

  /* 大额二次确认：确认前不落库、确认后同键重试回原单 */
  const bigTx = dataOf(await action("createTransaction",
    { ...txArgs, productName: "大额商品326", amountCents: 200000,
      clientRequestId: "tx-326-big" })).transaction;
  const bigAfter = { ...S, transactionId: bigTx.id, type: "refund",
    amountCents: 150000, reason: "大额退款326", confirmed: false,
    clientRequestId: "after-326-big" };
  const needC = await action("createAfterSale", bigAfter);
  check("大额未确认只提示不建单", dataOf(needC).needConfirm === true
    && !dataOf(needC).afterSale, errOf(needC));
  const big1 = await action("createAfterSale",
    { ...bigAfter, confirmed: true });
  const big2 = await action("createAfterSale", bigAfter);
  check("大额确认建单后同键重试回原单（不重走确认）",
    dataOf(big1).afterSale?.id > 0
    && dataOf(big2).afterSale?.id === dataOf(big1).afterSale.id,
    [errOf(big1), errOf(big2)].join("/"));

  /* AI 额度发放：不填付款凭证同键重试不重复入账 */
  const grantArgs = { ...S, packCode: "pack99", paymentRef: "",
    clientRequestId: "grant-326-a" };
  const [g1, g2] = await Promise.all([
    action("grantAiQuotaPack", grantArgs), action("grantAiQuotaPack", grantArgs)]);
  const g3 = await action("grantAiQuotaPack", grantArgs);
  check("额度发放同键并发+重试只入账一包",
    dataOf(g1).quota?.balance === 10000
    && dataOf(g2).quota?.balance === 10000
    && dataOf(g3).quota?.balance === 10000,
    [errOf(g1), errOf(g2), errOf(g3),
      dataOf(g3).quota?.balance].join("/"));
  const gB = await action("grantAiQuotaPack",
    { ...grantArgs, clientRequestId: "grant-326-b" });
  check("不同幂等键发放照常再入账一包",
    dataOf(gB).quota?.balance === 20000, errOf(gB));

  /* 带付款凭证：同键同凭证重试回余额不误报；不同键同凭证仍拦截 */
  const grantRef = { ...S, packCode: "pack99", paymentRef: "PAY326X",
    clientRequestId: "grant-326-c" };
  const gr1 = await action("grantAiQuotaPack", grantRef);
  const gr2 = await action("grantAiQuotaPack", grantRef);
  check("同键同凭证重试不误报凭证已入账",
    dataOf(gr1).quota?.balance === 30000
    && dataOf(gr2).quota?.balance === 30000,
    [errOf(gr1), errOf(gr2)].join("/"));
  const grDup = await action("grantAiQuotaPack",
    { ...grantRef, clientRequestId: "grant-326-d" });
  check("不同键同付款凭证仍拦截防重",
    errOf(grDup).includes("已入账"), errOf(grDup));

  /* 额度调整：同键重试只调一遍，流水只一条 */
  const adjArgs = { ...S, delta: 500, note: "补额326",
    clientRequestId: "adjust-326-a" };
  const [ad1, ad2] = await Promise.all([
    action("adjustAiQuota", adjArgs), action("adjustAiQuota", adjArgs)]);
  const ad3 = await action("adjustAiQuota", adjArgs);
  check("额度调整同键并发+重试只调一遍",
    dataOf(ad1).quota?.balance === 30500
    && dataOf(ad2).quota?.balance === 30500
    && dataOf(ad3).quota?.balance === 30500,
    [errOf(ad1), errOf(ad2), errOf(ad3)].join("/"));
  const quotaQ = dataOf(await action("getAiQuota",
    { ...S, search: "补额326" }));
  check("调整流水只记一条", quotaQ.ledgerTotal === 1,
    `ledgerTotal=${quotaQ.ledgerTotal}`);
  const adjB = await action("adjustAiQuota",
    { ...adjArgs, clientRequestId: "adjust-326-b" });
  check("不同幂等键调整照常再调",
    dataOf(adjB).quota?.balance === 31000, errOf(adjB));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.2.6 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
