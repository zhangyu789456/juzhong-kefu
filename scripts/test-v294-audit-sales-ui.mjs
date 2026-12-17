/* v2.9.4 审计/UI/售卖回归：窗口占用型截断修复（保留清理保账排除/
   占用释放只扫失效坐席/等待超时轮转分页/转账过期与显示窗口分离）、
   资金三列表截断明示。登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
const actionsSrc = read("server/src/actions.ts");
const appSrc = read("client/src/App.tsx");
const site = read("website/index.html");
check("版本多处一致", CUR === CUR
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && site.includes(`v${CUR}`)
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actionsSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("窗口占用旧写法已除（占用全扫/等待固定窗口）",
  !actionsSrc.includes('eq(schema.conversations.status, "active"))\n    .orderBy(asc(schema.conversations.updatedAt)).limit(500)')
  && actionsSrc.includes("waitScanCursor")
  && actionsSrc.includes("NOT EXISTS (SELECT 1 FROM chat_transfers"));
check("资金列表截断界面明示（订单/售后/账本/选单下拉）",
  appSrc.includes("更早的订单在此不可见")
  && appSrc.includes("更早的售后单在此不可见")
  && appSrc.includes("更早的记录在此不可见")
  && appSrc.includes("更早订单暂不能在此选单建售后"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v294-"));
const port = 29400 + Math.floor(Math.random() * 500);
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
  check("服务启动版本一致", health?.ok && health?.version === CUR, JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const conv = dataOf(await action("visitorStart", { visitorName: "窗口测试访客" }));
  check("访客建会话", Boolean(conv.id), JSON.stringify(conv).slice(0, 200));

  /* 停服种子：每类都让“占窗口记录”占满旧窗口 */
  await stopServer();
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const old = now - 40 * 86400000;
  let targetConvId = 0;
  db.transaction(() => {
    const insConv = db.query(
      `INSERT INTO conversations (visitor_name, status, created_at, updated_at)
       VALUES (?, 'closed', ?, ?) RETURNING id`);
    const insTransfer = db.query(
      `INSERT INTO chat_transfers (conversation_id, sender_role, kind, amount_cents, status, created_at)
       VALUES (?, 'visitor', 'transfer', 100, 'paid', ?)`);
    for (let i = 0; i < 205; i++) {
      const row = insConv.get(`保账${i}`, old, old);
      insTransfer.run(row.id, old);
    }
    targetConvId = insConv.get("可清目标", old, old).id;
    /* 转账过期：最旧一条待领取超 24h + 105 条新已完成挤出显示窗口 */
    db.query(`INSERT INTO chat_transfers
      (conversation_id, sender_role, kind, amount_cents, status, created_at)
      VALUES (?, 'visitor', 'transfer', 500, 'pending', ?)`)
      .run(conv.id, now - 25 * 3600000);
    for (let i = 0; i < 105; i++) insTransfer.run(conv.id, now - i * 1000);
    /* 资金三表超限 */
    const insTx = db.query(`INSERT INTO transactions
      (order_no, seller_name, buyer_name, product_name, amount_cents, status, created_at)
      VALUES (?, '卖家', '买家', '商品', 1000, 'paid', ?) RETURNING id`);
    let txId = 0;
    for (let i = 0; i < 501; i++) txId = insTx.get(`JZ294-${i}`, now + i).id;
    const insAfter = db.query(`INSERT INTO after_sales
      (transaction_id, type, amount_cents, reason, status, created_at, updated_at)
      VALUES (?, 'refund', 100, '测试', 'pending', ?, ?)`);
    for (let i = 0; i < 501; i++) insAfter.run(txId, now + i, now + i);
    const insLedger = db.query(`INSERT INTO ledger
      (ref_type, ref_id, direction, amount_cents, reason, operator, status, created_at)
      VALUES ('refund', ?, 'out', 100, '测试', '系统', 'completed', ?)`);
    for (let i = 0; i < 1001; i++) insLedger.run(i + 1, now + i);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const cur = dataOf(await action("getSettings", { sessionToken: admin2 })).settings;
  await action("saveSettings", { sessionToken: admin2,
    settings: { ...cur, conversationRetentionDays: 30 } });
  const cleaned = dataOf(await action("cleanupExpiredData", { sessionToken: admin2 }));
  check("保账占满窗口时可清会话照常清理", cleaned.conversationsRemoved >= 1,
    JSON.stringify(cleaned));
  check("保账跳过数精确统计 205", cleaned.conversationsSkipped === 205,
    JSON.stringify(cleaned));
  const gone = await action("getConversation", { sessionToken: admin2, id: targetConvId });
  check("可清目标已删", Boolean(gone.body?.error) || !(dataOf(gone).messages?.length),
    JSON.stringify(gone.body).slice(0, 200));

  const transfersRes = await action("listChatTransfers",
    { sessionToken: admin2, conversationId: conv.id });
  const transfers = dataOf(transfersRes);
  check("显示窗口外待领取转账已过期", (transfers.items ?? []).length === 100,
    JSON.stringify(transfersRes.body).slice(0, 300));
  const db2 = new Database(join(dataDir, "juzhong.db"), { readonly: true });
  const pendingLeft = db2.query(
    "SELECT COUNT(*) AS c FROM chat_transfers WHERE conversation_id=? AND status='pending'")
    .get(conv.id).c;
  db2.close();
  check("库内无残留待领取转账", pendingLeft === 0, pendingLeft);

  const txs = dataOf(await action("listTransactions", { sessionToken: admin2 }));
  check("订单列表截断明示", txs.total >= 501 && txs.truncated === true
    && txs.limit === 500 && txs.items.length === 500, JSON.stringify(txs).slice(0, 200));
  const afters = dataOf(await action("listAfterSales", { sessionToken: admin2 }));
  check("售后列表截断明示", afters.total >= 501 && afters.truncated === true
    && afters.limit === 500 && afters.items.length === 500,
    JSON.stringify(afters).slice(0, 200));
  const ledger = dataOf(await action("listLedger", { sessionToken: admin2 }));
  check("账本列表截断明示", ledger.total >= 1001 && ledger.truncated === true
    && ledger.limit === 1000 && ledger.items.length === 1000,
    JSON.stringify(ledger).slice(0, 200));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.9.4 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
