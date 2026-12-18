/* v3.0.3 审计/UI/售卖回归：人工通知按类型筛选、成员操作记录与
   敏感词命中日志关键词搜索接通前端。登录页未动；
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
check("版本 3.0.3 多处一致", CUR === "3.0.3"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.0<em>.3</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("通知/审计日志筛选搜索前端传参服务端",
  appSrc.includes('api.listSystemNotices({ kind: "manual" })')
  && appSrc.includes("api.listAccountEvents({ search: eventSearch.trim() })")
  && appSrc.includes("api.listSensitiveLogs({ search: logSearch.trim() })")
  && appSrc.includes('aria-label="搜索操作记录"')
  && appSrc.includes('aria-label="搜索命中日志"'));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v303-"));
const port = 30300 + Math.floor(Math.random() * 90);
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

let oldNoticeId = 0, oldEventId = 0, oldLogId = 0;
try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR, JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  await stopServer();

  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const agentName = db.query("SELECT agent_name AS n FROM accounts WHERE username='admin'").get()?.n ?? "";
  db.transaction(() => {
    /* 更早已读人工通知 + 105 条未读派生通知占满未读优先窗口 */
    const insN = db.query(`INSERT INTO system_notices
      (kind, severity, title, body, audience, dedupe_key, is_active, created_by, created_at)
      VALUES (?, 'info', ?, '', 'all', ?, 1, '管理员', ?) RETURNING id`);
    oldNoticeId = insN.get("manual", "独特词人工通知甲", "", now - 9000000).id;
    db.query("INSERT INTO system_notice_reads (notice_id, agent_name, read_at) VALUES (?, ?, ?)")
      .run(oldNoticeId, agentName, now - 8000000);
    for (let i = 0; i < 105; i++) insN.get("derived", `派生通知${i}`, `seed:${i}`, now + i);
    /* 更早独特操作记录 + 105 条近期记录占满 100 窗口 */
    const insE = db.query(`INSERT INTO account_events
      (actor, target, action, detail, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id`);
    oldEventId = insE.get("管理员", "独特词成员乙", "停用成员", "审计核查", now - 9000000).id;
    for (let i = 0; i < 105; i++) insE.get("管理员", `成员${i}`, "添加成员", "", now + i);
    /* 更早独特命中日志 + 505 条近期日志占满 500 窗口 */
    const insL = db.query(`INSERT INTO sensitive_logs
      (conversation_id, message_id, sender, word, action, operator, created_at)
      VALUES (1, 0, 'visitor', ?, 'flagged', ?, ?) RETURNING id`);
    oldLogId = insL.get("独特词命中丙", "独特词操作人丁", now - 9000000).id;
    for (let i = 0; i < 505; i++) insL.get(`近期词${i}`, "", now + i);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const plainN = dataOf(await action("listSystemNotices", { sessionToken: admin2 }));
  const manualN = dataOf(await action("listSystemNotices",
    { sessionToken: admin2, kind: "manual" }));
  check("人工通知按类型筛选命中窗口外已读通知（不带参旧口径兼容）",
    !plainN.items?.some((x) => x.id === oldNoticeId)
    && manualN.items?.some((x) => x.id === oldNoticeId) && manualN.total === 1,
    JSON.stringify({ plain: plainN.total, manual: manualN.total }));

  const plainE = dataOf(await action("listAccountEvents", { sessionToken: admin2 }));
  const searchedE = dataOf(await action("listAccountEvents",
    { sessionToken: admin2, search: "独特词成员乙" }));
  check("操作记录搜索命中窗口外更早记录",
    !plainE.items?.some((x) => x.id === oldEventId) && plainE.truncated === true
    && searchedE.items?.some((x) => x.id === oldEventId) && searchedE.total === 1,
    JSON.stringify({ plain: plainE.total, searched: searchedE.total }));

  const byWord = dataOf(await action("listSensitiveLogs",
    { sessionToken: admin2, search: "独特词命中丙" }));
  const byOperator = dataOf(await action("listSensitiveLogs",
    { sessionToken: admin2, search: "独特词操作人丁" }));
  const plainL = dataOf(await action("listSensitiveLogs", { sessionToken: admin2 }));
  check("命中日志搜索（命中词/操作人）命中窗口外更早日志",
    byWord.logs?.some((x) => x.id === oldLogId) && byWord.total === 1
    && byOperator.logs?.some((x) => x.id === oldLogId) && byOperator.total === 1
    && plainL.total === 506 && plainL.truncated === true
    && !plainL.logs?.some((x) => x.id === oldLogId),
    JSON.stringify({ w: byWord.total, o: byOperator.total, plain: plainL.total }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.0.3 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
