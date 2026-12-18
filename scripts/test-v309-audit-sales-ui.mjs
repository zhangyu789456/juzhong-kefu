/* v3.0.9 审计/UI/售卖回归：售后单/资金账本/账本导出/坐席上下线
   记录关键词搜索下推服务端 + 工单搜索去前端大小写二次过滤。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.0.9 多处一致", CUR === "3.0.9"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.0<em>.9</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("前端三处搜索传参服务端 + 工单无大小写二次过滤",
  appSrc.includes("search: afterSearch.trim()")
  && appSrc.includes("search: fundsLedgerSearch.trim()")
  && appSrc.includes("search: presenceSearch.trim()")
  && !appSrc.includes("t.title.includes(search)"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v309-"));
const port = 30900 + Math.floor(Math.random() * 90);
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

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  await stopServer();

  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  let txId = 0, afterId = 0, ledgerId = 0;
  db.transaction(() => {
    txId = db.query(`INSERT INTO transactions
      (order_no, seller_name, buyer_name, product_name, amount_cents,
       status, created_at) VALUES (?, ?, ?, ?, 9900, 'refunded', ?)
      RETURNING id`).get("JZORDER309", "出售方甲", "购买方乙",
      "靠后核账商品", now - 86400000).id;
    const insAfter = db.query(`INSERT INTO after_sales
      (transaction_id, type, amount_cents, reason, status, operator,
       voucher_no, provider_ref, failure_reason, created_at, updated_at)
      VALUES (?, 'refund', 100, ?, 'completed', ?, ?, ?, '', ?, ?)`);
    afterId = Number(db.query(`INSERT INTO after_sales
      (transaction_id, type, amount_cents, reason, status, operator,
       voucher_no, provider_ref, failure_reason, created_at, updated_at)
      VALUES (?, 'refund', 9900, '靠后售后原因', 'completed', '客服甲',
       'VOUCHER309', 'PROVIDER309', '', ?, ?) RETURNING id`)
      .get(txId, now - 86400000, now - 86400000).id);
    // 505 张近期已完成刷满 500 窗口，靠后已完成旧单在窗口外
    for (let i = 0; i < 505; i++) {
      insAfter.run(txId, `常规退款${i}`, "客服乙", "", "",
        now - 1000 - i, now - 1000 - i);
    }
    const insLedger = db.query(`INSERT INTO ledger
      (ref_type, ref_id, direction, amount_cents, reason, operator,
       status, created_at) VALUES ('refund', ?, 'out', 100, ?, ?,
       'completed', ?)`);
    ledgerId = Number(db.query(`INSERT INTO ledger
      (id, ref_type, ref_id, direction, amount_cents, reason, operator,
       status, created_at) VALUES (309309, 'refund', ?, 'out', 9900,
       '靠后账本核账', '客服甲', 'completed', ?) RETURNING id`)
      .get(afterId, now - 86400000).id);
    // 1005 条近期已完成刷满 1000 窗口
    for (let i = 0; i < 1005; i++) {
      insLedger.run(txId, `常规账本${i}`, "客服乙", now - 1000 - i);
    }
    const insPresence = db.query(`INSERT INTO presence_events
      (agent_name, presence, source, created_at) VALUES (?, ?, ?, ?)`);
    insPresence.run("已移除客服309", "offline", "forced", now - 86400000);
    for (let i = 0; i < 105; i++) {
      insPresence.run("现存客服", "online", "login", now - 1000 - i);
    }
    db.query(`INSERT INTO tickets
      (title, description, contact, priority, status, owner, source,
       is_demo, created_at, updated_at)
      VALUES ('refund case abc', '', '', '普通', '待处理', '', '', 0, ?, ?)`)
      .run(now - 1000, now - 1000);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const afterAll = dataOf(await action("listAfterSales",
    { sessionToken: admin2 }));
  const afterByOrder = dataOf(await action("listAfterSales",
    { sessionToken: admin2, search: "jzorder309" }));
  const afterByVoucher = dataOf(await action("listAfterSales",
    { sessionToken: admin2, status: "completed", search: "VOUCHER309" }));
  const afterNone = dataOf(await action("listAfterSales",
    { sessionToken: admin2, search: "不存在的凭证" }));
  check("售后单搜索服务端全量（订单号大小写/凭证号窗口外可定位、空与无匹配区分）",
    afterAll.total === 506 && afterAll.grandTotal === 506
    && afterAll.truncated === true && afterAll.limit === 500
    && !afterAll.items?.some((x) => x.id === afterId)
    && afterByOrder.total === 506
    && afterByVoucher.total === 1
    && afterByVoucher.items?.[0]?.id === afterId
    && afterNone.total === 0 && afterNone.grandTotal === 506,
    JSON.stringify({ all: afterAll.total, order: afterByOrder.total,
      voucher: afterByVoucher.total, none: afterNone.total }));

  const ledgerAll = dataOf(await action("listLedger",
    { sessionToken: admin2 }));
  const ledgerHit = dataOf(await action("listLedger",
    { sessionToken: admin2, search: "靠后账本" }));
  const ledgerByRef = dataOf(await action("listLedger",
    { sessionToken: admin2, search: String(ledgerId) }));
  const ledgerNone = dataOf(await action("listLedger",
    { sessionToken: admin2, search: "不存在的原因" }));
  check("资金账本搜索服务端全量（原因/账本号窗口外可定位）",
    ledgerAll.total === 1006 && ledgerAll.grandTotal === 1006
    && ledgerAll.truncated === true && ledgerAll.limit === 1000
    && !ledgerAll.items?.some((x) => x.id === ledgerId)
    && ledgerHit.total === 1 && ledgerHit.items?.[0]?.id === ledgerId
    && ledgerByRef.total === 1 && ledgerByRef.items?.[0]?.id === ledgerId
    && ledgerNone.total === 0 && ledgerNone.grandTotal === 1006,
    JSON.stringify({ all: ledgerAll.total, hit: ledgerHit.total,
      ref: ledgerByRef.total, none: ledgerNone.total }));

  const exported = dataOf(await action("exportLedgerCsv",
    { sessionToken: admin2, search: "靠后账本" }));
  check("账本导出与列表同搜索口径",
    exported.count === 1 && exported.csv?.includes("靠后账本核账")
    && !exported.csv?.includes("常规账本0"),
    JSON.stringify({ count: exported.count }));

  const presenceAll = dataOf(await action("listPresenceEvents",
    { sessionToken: admin2, limit: 100 }));
  const presenceHit = dataOf(await action("listPresenceEvents",
    { sessionToken: admin2, search: "已移除客服309" }));
  const presenceNone = dataOf(await action("listPresenceEvents",
    { sessionToken: admin2, search: "不存在的客服" }));
  check("上下线记录搜索（已移除坐席窗口外可定位、汇总口径不变）",
    presenceAll.total === 106 && presenceAll.grandTotal === 106
    && presenceAll.truncated === true
    && presenceHit.total === 1
    && presenceHit.items?.[0]?.source === "forced"
    && Array.isArray(presenceHit.summary)
    && presenceNone.total === 0 && presenceNone.grandTotal === 106,
    JSON.stringify({ all: presenceAll.total, hit: presenceHit.total,
      none: presenceNone.total }));

  const ticketHit = dataOf(await action("listTickets",
    { sessionToken: admin2, search: "REFUND CASE", includeDemo: false }));
  check("工单大写关键词服务端匹配（前端不再二次误杀）",
    ticketHit.total === 1
    && ticketHit.items?.[0]?.title === "refund case abc",
    JSON.stringify({ total: ticketHit.total }));

  const unauth = await action("listAfterSales", { sessionToken: "" });
  check("未登录拒绝售后单", unauth.status >= 400,
    JSON.stringify({ status: unauth.status }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.0.9 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
