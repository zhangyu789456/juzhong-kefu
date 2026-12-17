/* v3.0.1 审计/UI/售卖回归：工单筛选/搜索下推服务端、账本筛选
   前端传参、订单已支付/部分退款优先。登录页未动；微信/QQ/在线
   支付未配置不变。用 bun 运行。 */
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
check("版本多处一致", Boolean(CUR)
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
    && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("工单/账本筛选前端传参服务端",
  appSrc.includes("search: search.trim(), includeDemo: showDemo")
  && appSrc.includes('queryKey: ["ledger", ledgerStatus, ledgerType]')
  && !appSrc.includes("visibleLedger = ledgerItems.filter"));
check("订单可退优先界面明示",
  appSrc.includes("已支付/部分退款优先显示 {txListQ.data.limit} 笔"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v301-"));
const port = 30100 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!", HEALTH_DETAIL_TOKEN: "test-health" },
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

let paidTxId = 0, oldTicketId = 0, failedLedgerId = 0;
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
    /* 更早已支付订单 + 505 笔近期已退款 */
    const insTx = db.query(`INSERT INTO transactions
      (order_no, seller_name, buyer_name, product_name, amount_cents, status, created_at)
      VALUES (?, '卖家', '买家', '商品', 1000, ?, ?) RETURNING id`);
    paidTxId = insTx.get("OLD-PAID-1", "paid", now - 9000000).id;
    for (let i = 0; i < 505; i++) insTx.get(`REF-${i}`, "refunded", now + i);
    /* 更早已关闭工单（独特关键词）+ 305 张近期待处理 + 1 张演示 */
    const insTk = db.query(`INSERT INTO tickets
      (title, description, status, is_demo, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?) RETURNING id`);
    oldTicketId = insTk.get("旧工单独特词甲", "历史问题", "已关闭", 0,
      now - 9000000, now - 9000000).id;
    for (let i = 0; i < 305; i++) insTk.get(`近期工单${i}`, "", "待处理", 0, now + i, now + i);
    insTk.get("演示工单独特词乙", "", "待处理", 1, now + 9999, now + 9999);
    /* 更早失败账本 + 1005 条近期已完成 */
    const insLedger = db.query(`INSERT INTO ledger
      (ref_type, ref_id, direction, amount_cents, reason, status, created_at)
      VALUES ('refund', 1, 'out', 100, ?, ?, ?) RETURNING id`);
    failedLedgerId = insLedger.get("更早失败", "failed", now - 9000000).id;
    for (let i = 0; i < 1005; i++) insLedger.get(`已完成${i}`, "completed", now + i);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const tx = dataOf(await action("listTransactions", { sessionToken: admin2 }));
  check("订单已支付优先入窗",
    tx.items?.[0]?.id === paidTxId && tx.items?.length === 500
    && tx.truncated === true && tx.total === 506,
    JSON.stringify({ first: tx.items?.[0]?.id, total: tx.total }));

  const searched = dataOf(await action("listTickets",
    { sessionToken: admin2, search: "独特词甲", includeDemo: false }));
  check("工单关键词全量搜索命中更早已关闭",
    searched.items?.some((t) => t.id === oldTicketId) && searched.total === 1,
    JSON.stringify({ total: searched.total, n: searched.items?.length }));
  const closed = dataOf(await action("listTickets",
    { sessionToken: admin2, status: "已关闭", includeDemo: false }));
  check("工单状态筛选下推",
    closed.items?.some((t) => t.id === oldTicketId) && closed.total === 1
    && closed.openTotal === 305,
    JSON.stringify({ total: closed.total, open: closed.openTotal }));
  const noDemo = dataOf(await action("listTickets",
    { sessionToken: admin2, search: "独特词乙", includeDemo: false }));
  const withDemo = dataOf(await action("listTickets",
    { sessionToken: admin2, search: "独特词乙", includeDemo: true }));
  check("演示开关下推",
    noDemo.total === 0 && withDemo.total === 1 && withDemo.demoTotal >= 1,
    JSON.stringify({ no: noDemo.total, with: withDemo.total }));
  const plain = dataOf(await action("listTickets", { sessionToken: admin2 }));
  check("工单不带参旧口径兼容",
    plain.items?.length === 300 && plain.total === 307 && plain.truncated === true,
    JSON.stringify({ total: plain.total, n: plain.items?.length }));

  const failed = dataOf(await action("listLedger",
    { sessionToken: admin2, status: "failed", refType: "refund" }));
  check("账本筛选命中窗口外失败记录",
    failed.items?.some((x) => x.id === failedLedgerId) && failed.total === 1,
    JSON.stringify({ total: failed.total, n: failed.items?.length }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.0.1 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
