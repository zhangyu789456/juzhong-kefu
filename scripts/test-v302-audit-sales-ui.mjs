/* v3.0.2 审计/UI/售卖回归：资金订单搜索/状态、售后状态筛选接通
   前端，未匹配问题搜索接通、FAQ 候选新增服务端搜索。登录页未动；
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
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};
const appSrc = read("client/src/App.tsx");
check("版本 3.0.2 多处一致", CUR === "3.0.2"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.0<em>.2</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("资金/知识闭环筛选搜索前端传参服务端",
  appSrc.includes('queryKey: ["transactions", txStatus, txSearch.trim()]')
  && appSrc.includes('queryKey: ["afterSales", afterStatus]')
  && appSrc.includes("search: uSearch.trim()")
  && appSrc.includes("search: cSearch.trim()")
  && appSrc.includes('aria-label="搜索订单"')
  && appSrc.includes('aria-label="售后状态筛选"'));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v302-"));
const port = 30200 + Math.floor(Math.random() * 90);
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

let oldTxId = 0, oldAfterId = 0, oldUnmatchedId = 0, oldFaqId = 0;
try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR, JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  await stopServer();

  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  db.transaction(() => {
    /* 更早已退款订单（独特词）+ 505 笔近期已支付占满可退优先窗口 */
    const insTx = db.query(`INSERT INTO transactions
      (order_no, seller_name, buyer_name, product_name, amount_cents, status, created_at)
      VALUES (?, '卖家', '买家', ?, 1000, ?, ?) RETURNING id`);
    oldTxId = insTx.get("OLD-REF-1", "独特词订单甲", "refunded", now - 9000000).id;
    for (let i = 0; i < 505; i++) insTx.get(`PAID-${i}`, "近期商品", "paid", now + i);
    /* 更早已完成售后 + 505 张近期待处理占满待处理优先窗口 */
    const insAfter = db.query(`INSERT INTO after_sales
      (transaction_id, type, amount_cents, reason, status, created_at, updated_at)
      VALUES (?, 'refund', 100, ?, ?, ?, ?) RETURNING id`);
    oldAfterId = insAfter.get(oldTxId, "更早已完成", "completed", now - 9000000, now - 9000000).id;
    for (let i = 0; i < 505; i++) insAfter.get(oldTxId, `待处理${i}`, "pending", now + i, now + i);
    /* 低频独特未匹配 + 205 条高频占满 200 窗口 */
    const insU = db.query(`INSERT INTO unmatched_questions
      (question, normalized, reason, status, count, first_at, last_at, created_at, updated_at)
      VALUES (?, ?, 'no_match', 'pending', ?, ?, ?, ?, ?) RETURNING id`);
    oldUnmatchedId = insU.get("独特词未匹配乙怎么处理", "独特词未匹配乙怎么处理", 1,
      now - 9000000, now - 9000000, now - 9000000, now - 9000000).id;
    for (let i = 0; i < 205; i++) insU.get(`高频问题${i}`, `高频问题${i}`, 100 + i, now, now + i, now, now);
    /* 低频独特候选 + 205 条高频占满 200 窗口 */
    const insF = db.query(`INSERT INTO faq_candidates
      (question, normalized, answer, category, occurrences, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'pending', ?, ?) RETURNING id`);
    oldFaqId = insF.get("候选问题丙", "候选问题丙", "独特词答案丁", "独特类戊", 1,
      now - 9000000, now - 9000000).id;
    for (let i = 0; i < 205; i++) insF.get(`高频候选${i}`, `高频候选${i}`, "答案", "通用", 100 + i, now, now + i);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const plainTx = dataOf(await action("listTransactions", { sessionToken: admin2 }));
  check("订单不带参旧口径兼容（窗口外已退款不可见）",
    !plainTx.items?.some((x) => x.id === oldTxId) && plainTx.total === 506 && plainTx.truncated === true,
    JSON.stringify({ total: plainTx.total, n: plainTx.items?.length }));
  const searchedTx = dataOf(await action("listTransactions",
    { sessionToken: admin2, search: "独特词订单甲" }));
  const refundedTx = dataOf(await action("listTransactions",
    { sessionToken: admin2, status: "refunded" }));
  check("订单搜索/状态筛选命中窗口外已退款",
    searchedTx.items?.some((x) => x.id === oldTxId) && searchedTx.total === 1
    && refundedTx.items?.some((x) => x.id === oldTxId) && refundedTx.total === 1,
    JSON.stringify({ s: searchedTx.total, r: refundedTx.total }));

  const completedAfter = dataOf(await action("listAfterSales",
    { sessionToken: admin2, status: "completed" }));
  check("售后状态筛选命中窗口外已完成",
    completedAfter.items?.some((x) => x.id === oldAfterId) && completedAfter.total === 1,
    JSON.stringify({ total: completedAfter.total, n: completedAfter.items?.length }));

  const searchedU = dataOf(await action("listUnmatchedQuestions",
    { sessionToken: admin2, status: "pending", search: "独特词未匹配乙" }));
  check("未匹配搜索命中窗口外低频问题",
    searchedU.items?.some((x) => x.id === oldUnmatchedId) && searchedU.total === 1
    && searchedU.counts?.pending === 206,
    JSON.stringify({ total: searchedU.total, pending: searchedU.counts?.pending }));

  const byAnswer = dataOf(await action("listFaqCandidates",
    { sessionToken: admin2, status: "pending", search: "独特词答案丁" }));
  const byCategory = dataOf(await action("listFaqCandidates",
    { sessionToken: admin2, status: "pending", search: "独特类戊" }));
  const plainFaq = dataOf(await action("listFaqCandidates",
    { sessionToken: admin2, status: "pending" }));
  check("FAQ 候选搜索（答案/分类）命中窗口外低频候选",
    byAnswer.items?.some((x) => x.id === oldFaqId) && byAnswer.total === 1
    && byCategory.items?.some((x) => x.id === oldFaqId) && byCategory.total === 1
    && plainFaq.total === 206 && plainFaq.truncated === true
    && !plainFaq.items?.some((x) => x.id === oldFaqId),
    JSON.stringify({ a: byAnswer.total, c: byCategory.total, plain: plainFaq.total }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.0.2 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
