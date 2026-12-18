/* v3.2.4 审计/UI/售卖回归：金额精确口径
   （十进制字符串精确解析成整数分：科学计数/十六进制/正负号/
   超两位小数拒绝，¥ 前缀/千分位/全角写法识别；服务端拦截
   0 分转账、订单/售后单笔上限 ¥100 亿；整数分拼串显示）。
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
check("版本 3.2.4 多处一致", CUR === "3.2.4"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.2<em>.4</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("金额入口不再走 Number()*100 / toFixed(2) 浮点",
  !appSrc.includes("Number(amount)") && !appSrc.includes("Number(txForm.amount)")
  && !appSrc.includes("Number(afterForm.amount)")
  && !actSrc.includes("(cents / 100).toFixed(2)")
  && !actSrc.includes("(args.amountCents / 100).toFixed(2)")
  && !actSrc.includes("(Number(r.amount_cents) / 100).toFixed(2)"));

/* 抽前端金额函数原文转译后实跑（测交付代码本身）。 */
const fnStart = appSrc.indexOf("const MAX_AMOUNT_CENTS");
const fnEnd = appSrc.indexOf("type CurrentUser");
const fnJs = new Bun.Transpiler({ loader: "ts" })
  .transformSync(appSrc.slice(fnStart, fnEnd));
const { parseYuanToCents, centsText, yuan } = new Function(
  `${fnJs}; return { parseYuanToCents, centsText, yuan };`)();

check("十进制精确解析（0.29/2.67/大额不差分）",
  parseYuanToCents("0.29") === 29
  && parseYuanToCents("2.67") === 267
  && parseYuanToCents("9999999999.99") === 999999999999
  && parseYuanToCents("10000000000.00") === 1000000000000,
  [parseYuanToCents("0.29"), parseYuanToCents("9999999999.99")].join("/"));
check("粘贴写法识别（¥/￥ 前缀、千分位、全角、.5、5.）",
  parseYuanToCents("¥1,234.56") === 123456
  && parseYuanToCents("￥1,234.56") === 123456
  && parseYuanToCents("１２．３４") === 1234
  && parseYuanToCents("１，２３４．５６") === 123456
  && parseYuanToCents(" .5 ") === 50
  && parseYuanToCents("5.") === 500);
check("非十进制/超精度/超上限拒绝（1e2、0x10、0b101、+5、-5、1.005、千分位错位、超 ¥100 亿）",
  ["1e2", "0x10", "0b101", "+5", "-5", "1.005", "0.000000001",
    "12,34.56", "1,00", "10000000000.01", "99999999999999999.99",
    "", "abc", "1 000.00", "¥", "1.2.3"]
    .every((x) => parseYuanToCents(x) === null),
  ["1e2", "0x10", "1.005"].map((x) => parseYuanToCents(x)).join("/"));
check("整数分拼串显示（大额/负数/零）",
  centsText(999999999999) === "9999999999.99"
  && centsText(5) === "0.05" && centsText(0) === "0.00"
  && centsText(-123) === "-1.23" && yuan(123456) === "¥1234.56");

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v324-"));
const port = 32400 + Math.floor(Math.random() * 90);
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

  /* 订单：上限内大额原样落库、超上限拒绝 */
  const bigTx = await action("createTransaction", { ...S,
    orderNo: "JZ324-BIG", sellerName: "卖家324", buyerName: "买家324",
    productName: "大额订单324", amountCents: 999999999999 });
  check("大额订单整数分原样落库（¥9,999,999,999.99）",
    dataOf(bigTx).transaction?.amountCents === 999999999999, errOf(bigTx));
  const overTx = await action("createTransaction", { ...S,
    orderNo: "JZ324-OVER", sellerName: "卖家324", buyerName: "买家324",
    productName: "超上限订单324", amountCents: 1000000000001 });
  check("订单超 ¥100 亿上限被拒", errOf(overTx).includes("上限"),
    errOf(overTx));

  /* 售后：超上限拒绝、上限内正常建单 */
  const overAfter = await action("createAfterSale", { ...S,
    transactionId: dataOf(bigTx).transaction.id, type: "refund",
    amountCents: 1000000000001, reason: "超上限售后324", confirmed: true });
  check("售后超 ¥100 亿上限被拒", errOf(overAfter).includes("上限"),
    errOf(overAfter));
  const okAfter = await action("createAfterSale", { ...S,
    transactionId: dataOf(bigTx).transaction.id, type: "refund",
    amountCents: 29, reason: "正常售后324", confirmed: false });
  check("正常售后建单（¥0.29）",
    dataOf(okAfter).afterSale?.amountCents === 29, errOf(okAfter));

  /* 聊天转账：临时库内配置支付渠道只为走到金额校验（不调渠道、
     不伪造到账）；极小金额取整 0 分必须拒绝且不建记录 */
  const pay = await action("savePayConfig", { ...S, provider: "alipay",
    merchantId: "test-app-324", apiKey: "test-key-324" });
  check("临时库支付配置保存（仅测试校验路径）",
    dataOf(pay).configured === true, errOf(pay));
  const conv = dataOf(await action("visitorStart",
    { visitorName: "访客324", contact: "", channel: "网站" }));
  check("访客建会话", Boolean(conv.id), JSON.stringify(conv));
  const tiny = await action("createChatTransfer", { ...S,
    conversationId: conv.id, kind: "redpacket", amount: 0.000000001,
    message: "", senderRole: "agent" });
  check("极小金额（取整 0 分）转账被拒",
    errOf(tiny).includes("至少 0.01"), errOf(tiny));
  const subCent = await action("createChatTransfer", { ...S,
    conversationId: conv.id, kind: "transfer", amount: 0.004,
    message: "", senderRole: "agent" });
  check("不足 1 分金额被拒（最多两位小数）",
    errOf(subCent).includes("两位小数"), errOf(subCent));
  const listAfterReject = dataOf(await action("listChatTransfers",
    { ...S, conversationId: conv.id }));
  check("被拒金额不建转账记录",
    (listAfterReject.items ?? []).length === 0,
    JSON.stringify(listAfterReject.items ?? []));
  const oneCent = await action("createChatTransfer", { ...S,
    conversationId: conv.id, kind: "redpacket", amount: 0.01,
    message: "一分红包324", senderRole: "agent" });
  check("1 分红包正常建待付款记录",
    dataOf(oneCent).transfer?.amountCents === 1
    && dataOf(oneCent).transfer?.status === "awaiting_payment",
    errOf(oneCent));
  const overRed = await action("createChatTransfer", { ...S,
    conversationId: conv.id, kind: "redpacket", amount: 200.01,
    message: "", senderRole: "agent" });
  check("红包超 200 元上限仍被拒", errOf(overRed).includes("200"),
    errOf(overRed));

  /* 账本导出金额精确拼串（售后 ¥0.29 / 红包入账 ¥0.01） */
  const ledgerCsv = dataOf(await action("exportLedgerCsv", { ...S }));
  check("账本 CSV 金额精确（0.29 / 0.01）",
    String(ledgerCsv.csv ?? "").includes(",0.29,")
    && String(ledgerCsv.csv ?? "").includes(",0.01,"),
    String(ledgerCsv.csv ?? "").slice(0, 400));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.2.4 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
