/* v3.2.2 审计/UI/售卖回归：日期筛选时区口径统一
   （纯日期/无时区时刻按查看者时区、夏令时切换日、非法日历日期；
   服务端以 TZ=UTC 启动，证明结果与服务器时区无关）。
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
const actSrc = read("server/src/actions.ts");
check("版本 3.2.2 多处一致", CUR === "3.2.2"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.2<em>.2</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("服务端时区口径已改（9 动作带 timeZone 并透传）",
  actSrc.includes("function parseTimeFilter(")
  && actSrc.includes("zonedWallTimeUtc")
  && (actSrc.match(/timeZone: z\.string\(\)\.max\(64\)\.default\("Asia\/Shanghai"\),/g) ?? []).length === 9
  && (actSrc.match(/parseTimeFilter\(args\.(?:from|to), "(?:开始|结束)", args\.timeZone\)/g) ?? []).length === 18
  && !actSrc.includes("d.getTime() + 86400000 - 1"));
check("前端传查看者时区且导出不再拼 T23:59:59",
  appSrc.includes("function viewerTimeZone()")
  && appSrc.includes("to: exportForm.to, timeZone: viewerTimeZone()")
  && !appSrc.includes("T23:59:59")
  && appSrc.includes("日期按你所在时区计算，结束日含全天"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v322-"));
const port = 32200 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    /* 服务器时区钉 UTC：旧口径下上海日期筛选会差 8 小时 */
    env: { ...process.env, TZ: "UTC", PORT: String(port), DATA_DIR: dataDir,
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

/* 固定时刻样本（UTC 毫秒）：
   A 上海 12-10 00:30 / B 上海 12-10 23:30 / C 上海 12-11 00:30
   D 纽约 2026-03-08 23:30 EDT（春进 23 小时日）/ E 纽约 03-09 00:30 EDT
   F 纽约 2026-11-01 23:30 EST（秋退 25 小时日）/ G 纽约 11-02 00:30 EST
   H 纽约 03-08 03:45 EDT / I 纽约 03-08 03:15 EDT */
const T = {
  A: Date.parse("2026-12-09T16:30:00Z"),
  B: Date.parse("2026-12-10T15:30:00Z"),
  C: Date.parse("2026-12-10T16:30:00Z"),
  D: Date.parse("2026-03-09T03:30:00Z"),
  E: Date.parse("2026-03-09T04:30:00Z"),
  F: Date.parse("2026-11-02T04:30:00Z"),
  G: Date.parse("2026-11-02T05:30:00Z"),
  H: Date.parse("2026-03-08T07:45:00Z"),
  I: Date.parse("2026-03-08T07:15:00Z"),
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致（TZ=UTC）", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin0 = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin0));
  await stopServer();

  const db = new Database(join(dataDir, "juzhong.db"));
  db.transaction(() => {
    const ins = db.query(`INSERT INTO conversations
      (visitor_name, contact, channel, status, assignee, routing_group,
       source_page, is_demo, created_at, updated_at)
      VALUES (?, '', '网站', 'closed', '', '', '', 0, ?, ?)`);
    for (const k of Object.keys(T)) ins.run(`访客322${k}`, T[k], T[k]);
    /* 资金样本：账本/售后各一条落在 A（上海 12-10 凌晨）与 C（上海 12-11 凌晨） */
    const tx = db.query(`INSERT INTO transactions
      (order_no, seller_name, buyer_name, product_name, amount_cents, status, created_at)
      VALUES ('ORD322', '卖家322', '买家322', '商品322', 10000, 'paid', ?)`).run(T.A);
    const txId = Number(tx.lastInsertRowid);
    const as = db.query(`INSERT INTO after_sales
      (transaction_id, type, amount_cents, reason, status, operator, created_at, updated_at)
      VALUES (?, 'refund', 1000, ?, 'completed', 'admin', ?, ?)`);
    as.run(txId, "售后322甲", T.A, T.A);
    as.run(txId, "售后322乙", T.C, T.C);
    const lg = db.query(`INSERT INTO ledger
      (ref_type, ref_id, direction, amount_cents, reason, operator, status, created_at)
      VALUES ('refund', ?, 'out', 1000, ?, 'admin', 'completed', ?)`);
    lg.run(txId, "账本322甲", T.A);
    lg.run(txId, "账本322乙", T.C);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin));
  const S = { sessionToken: admin };
  const names = (csv) => Object.keys(T).filter((k) => csv.includes(`访客322${k}`));

  const sh = dataOf(await action("exportConversationsCsv",
    { ...S, from: "2026-12-10", to: "2026-12-10", timeZone: "Asia/Shanghai" }));
  check("上海时区选 12-10 含凌晨/深夜、不含次日凌晨（UTC 服务器）",
    names(sh.csv ?? "").join("") === "AB", names(sh.csv ?? "").join(""));
  const utc = dataOf(await action("exportConversationsCsv",
    { ...S, from: "2026-12-10", to: "2026-12-10", timeZone: "UTC" }));
  check("UTC 时区选 12-10 含 B/C、不含 A（按查看者时区区分）",
    names(utc.csv ?? "").join("") === "BC", names(utc.csv ?? "").join(""));
  const dflt = dataOf(await action("exportConversationsCsv",
    { ...S, from: "2026-12-10", to: "2026-12-10" }));
  check("旧客户端不传时区默认上海口径",
    names(dflt.csv ?? "").join("") === "AB", names(dflt.csv ?? "").join(""));
  const badTz = dataOf(await action("exportConversationsCsv",
    { ...S, from: "2026-12-10", to: "2026-12-10", timeZone: "Mars/Olympus" }));
  check("非法时区回退上海不报错",
    names(badTz.csv ?? "").join("") === "AB", names(badTz.csv ?? "").join(""));

  const naive = dataOf(await action("exportConversationsCsv",
    { ...S, from: "2026-12-10T00:00:00", to: "2026-12-10T23:59:59",
      timeZone: "Asia/Shanghai" }));
  check("无时区时刻按查看者时区解释（旧 T23:59:59 写法兼容）",
    names(naive.csv ?? "").join("") === "AB", names(naive.csv ?? "").join(""));
  const offset = dataOf(await action("exportConversationsCsv",
    { ...S, from: "2026-12-09T16:00:00Z", to: "2026-12-10T16:00:00+00:00",
      timeZone: "Asia/Shanghai" }));
  check("带 Z/偏移 ISO 时刻口径不变",
    names(offset.csv ?? "").join("") === "AB", names(offset.csv ?? "").join(""));

  const spring = dataOf(await action("exportConversationsCsv",
    { ...S, from: "2026-03-08", to: "2026-03-08", timeZone: "America/New_York" }));
  check("夏令时春进日（23 小时）结束日不差 1 小时：含 D/H/I 不含 E",
    names(spring.csv ?? "").join("") === "DHI", names(spring.csv ?? "").join(""));
  const fall = dataOf(await action("exportConversationsCsv",
    { ...S, from: "2026-11-01", to: "2026-11-01", timeZone: "America/New_York" }));
  check("夏令时秋退日（25 小时）结束日不差 1 小时：含 F 不含 G",
    names(fall.csv ?? "").join("") === "F", names(fall.csv ?? "").join(""));
  const dstNaive = dataOf(await action("exportConversationsCsv",
    { ...S, from: "2026-03-08T03:30:00", to: "2026-03-08",
      timeZone: "America/New_York" }));
  check("夏令时日无时区墙钟时刻折算正确：含 H/D 不含 I",
    names(dstNaive.csv ?? "").join("") === "DH", names(dstNaive.csv ?? "").join(""));

  for (const [label, from] of [
    ["纯日期 2 月 30 日", "2026-02-30"],
    ["带时刻 2 月 30 日（此前静默滚到 3 月 2 日）", "2026-02-30T10:00:00"],
    ["带偏移 2 月 30 日", "2026-02-30T10:00:00+08:00"],
    ["24 点时刻", "2026-12-10T24:00:00"],
    ["非 ISO 写法", "12/10/2026"],
  ]) {
    const bad = await action("exportConversationsCsv",
      { ...S, from, to: "", timeZone: "Asia/Shanghai" });
    check(`非法日期明确报错：${label}`,
      errOf(bad).includes("格式不正确"), errOf(bad));
  }

  /* 资金同口径：账本/售后列表与账本导出按上海 12-10 只含甲 */
  const ledger = dataOf(await action("listLedger",
    { ...S, from: "2026-12-10", to: "2026-12-10", timeZone: "Asia/Shanghai" }));
  check("账本列表上海 12-10 只含甲",
    (ledger.items ?? []).length === 1
    && ledger.items[0].reason === "账本322甲",
    JSON.stringify(ledger.items?.map((x) => x.reason)));
  const ledgerCsv = dataOf(await action("exportLedgerCsv",
    { ...S, from: "2026-12-10", to: "2026-12-10", timeZone: "Asia/Shanghai" }));
  check("账本导出与列表同口径",
    (ledgerCsv.csv ?? "").includes("账本322甲")
    && !(ledgerCsv.csv ?? "").includes("账本322乙"),
    String(ledgerCsv.count));
  const after = dataOf(await action("listAfterSales",
    { ...S, from: "2026-12-10", to: "2026-12-10", timeZone: "Asia/Shanghai" }));
  check("售后列表上海 12-10 只含甲",
    (after.items ?? []).length === 1
    && after.items[0].reason === "售后322甲",
    JSON.stringify(after.items?.map((x) => x.reason)));
  const summary = dataOf(await action("getFundsSummary",
    { ...S, from: "2026-12-10", to: "2026-12-10", timeZone: "Asia/Shanghai" }));
  check("资金汇总上海 12-10 账本出账只计甲 1000 分",
    summary.totals?.ledgerOutCompletedCents === 1000,
    JSON.stringify(summary.totals));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.2.2 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
