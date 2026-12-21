// v4.6.2 回归：账号新网络地址登录提醒（密码泄露异地
// 登录不再静默成功）。改前实测（v4.6.1 本地服务）：
// 客服账号先从常用地址 203.0.113.10 登录，再从全新
// 地址 198.51.100.77 登录回「登录成功」，本人与管理
// 员未读通知均为 0、成员操作记录无此事。现首个地址
// 静默作基线，新地址登录成功通知本人+全部启用管理
// 员并记成员操作记录，同一地址只提醒一次。运行前
// 先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.6.2",
  JSON.parse(read("package.json")).version === "4.6.2");
check("update-core CURRENT_VERSION 4.6.2",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.6.2"'));
const site = read("website/index.html");
check("官网 v4.6.2 与 v4.6<em>.2</em> 且无旧版、含登录提醒说明",
  site.includes("v4.6.2") && site.includes("v4.6<em>.2</em>")
  && !site.includes("v4.6.1") && site.includes("新网络地址登录提醒"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.6.2、迁移至 0076",
  readme.includes("当前版本：**v4.6.2**")
  && readme.includes("## v4.6.2 发布说明")
  && readme.includes("0076_account_login_ips.sql")
  && readme.includes("drizzle/0001–0076"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.6.2",
  actions.indexOf('version: "4.6.2"') > 0
  && actions.indexOf('version: "4.6.2"')
    < actions.indexOf('version: "4.6.1"'));
check("AGENTS.md v4.6.2 口径行",
  read("AGENTS.md").includes("（v4.6.2）：账号新网络地址登录提醒唯一口径"));
check("唯一口径接线（completeLogin 一处记账+归一+删成员连带）",
  actions.includes("async function recordLoginIp")
  && actions.includes("function normalizeLoginIp")
  && (actions.match(/recordLoginIp\(ctx, account\)/g) ?? []).length === 1
  && actions.includes("delete(schema.accountLoginIps)"));
check("迁移 0076 双份一致且建表+唯一索引",
  existsSync(join(root, "drizzle/0076_account_login_ips.sql"))
  && existsSync(join(root, "migrations/0076_account_login_ips.sql"))
  && read("drizzle/0076_account_login_ips.sql")
    === read("migrations/0076_account_login_ips.sql")
  && read("drizzle/0076_account_login_ips.sql")
    .includes("CREATE TABLE IF NOT EXISTS account_login_ips")
  && read("drizzle/0076_account_login_ips.sql")
    .includes("account_login_ips_account_ip_idx"));
const app = read("client/src/App.tsx");
check("前端账号安全登录提醒行+设置兜底明示",
  app.includes('row("登录提醒"')
  && app.includes("提醒是事后告知、不会拦截本次登录")
  && app.includes("密码泄露异地登录不再静默成功"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v462-"));
const dataDir = join(work, "data");
const port = 46250 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const IP_A = "203.0.113.10";   // 常用地址（文档保留段）
const IP_B = "198.51.100.77";  // 陌生地址
const IP_C = "192.0.2.55";
const action = async (name, args, ip) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json",
      ...(ip ? { "x-real-ip": ip } : {}) },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
async function loginRaw(account, password, ip) {
  return dataOf(await action("login", { account, password }, ip));
}
async function loginAs(account, password, newPassword, ip) {
  const l = await loginRaw(account, password, ip);
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword,
      confirmPassword: newPassword }, ip);
  }
  return l.sessionToken;
}
const alertsOf = async (token, ip = IP_A) => {
  const n = dataOf(await action("listNotifications",
    { sessionToken: token }, ip));
  return (n.items ?? []).filter(
    (x) => x.title === "账号在新网络地址登录");
};
function startServer() {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit462!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
}
async function waitHealth() {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) return await r.json();
    } catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}
try {
  startServer();
  const health = await waitHealth();
  check("/health 版本 4.6.2", health?.version === "4.6.2",
    JSON.stringify(health));
  const adminTok = await loginAs("admin", "TestInit462!",
    "AdminPass462!", IP_A);
  const mk = async (account, name, role, password) => {
    await action("createAccount", { sessionToken: adminTok,
      account, name, role, password }, IP_A);
  };
  await mk("admin2-462@example.com", "管理员乙462", "admin", "Admin2Init462!");
  await mk("agent1-462@example.com", "客服甲462", "agent", "Agent1Init462!");
  await mk("agent2-462@example.com", "客服乙462", "agent", "Agent2Init462!");
  const admin2Tok = await loginAs("admin2-462@example.com",
    "Admin2Init462!", "Admin2Pass462!", IP_A);
  const agent1Tok = await loginAs("agent1-462@example.com",
    "Agent1Init462!", "Agent1Pass462!", IP_A);
  const agent2Tok = await loginAs("agent2-462@example.com",
    "Agent2Init462!", "Agent2Pass462!", IP_A);

  check("首个地址静默作基线（本人/双管理员均无提醒）",
    (await alertsOf(agent1Tok)).length === 0
    && (await alertsOf(adminTok)).length === 0
    && (await alertsOf(admin2Tok)).length === 0
    && (await alertsOf(agent2Tok)).length === 0);

  // 常用地址再登录：不提醒、计数递增
  await loginRaw("agent1-462@example.com", "Agent1Pass462!", IP_A);
  check("常用地址再登录不提醒",
    (await alertsOf(agent1Tok)).length === 0
    && (await alertsOf(adminTok)).length === 0);

  // 输错密码从陌生地址：不记不提醒
  const wrong = await loginRaw("agent1-462@example.com",
    "WrongPass462!", IP_B);
  check("输错密码不登录不提醒",
    wrong.ok === false
    && (await alertsOf(agent1Tok)).length === 0
    && (await alertsOf(adminTok)).length === 0);

  // 陌生地址登录成功：本人+双管理员各一条，无关客服无
  const stranger = await loginRaw("agent1-462@example.com",
    "Agent1Pass462!", IP_B);
  const a1 = await alertsOf(agent1Tok);
  const ad1 = await alertsOf(adminTok);
  const ad2 = await alertsOf(admin2Tok);
  const a2 = await alertsOf(agent2Tok);
  check("新地址登录成功且本人收到提醒（带地址与处置指引）",
    stranger.ok === true && a1.length === 1
    && a1[0].body.includes(IP_B) && a1[0].body.includes("密码泄露")
    && a1[0].body.includes("客服甲462"),
    JSON.stringify(a1));
  check("全部启用管理员收到提醒、无关客服看不到他人地址",
    ad1.length === 1 && ad2.length === 1 && a2.length === 0
    && ad1[0].body.includes(IP_B));
  const events = dataOf(await action("listAccountEvents",
    { sessionToken: adminTok }, IP_A));
  check("成员操作记录留痕「新地址登录提醒」+地址",
    (events.items ?? []).some((e) => e.action === "新地址登录提醒"
      && e.detail === IP_B && e.target === "客服甲462"),
    JSON.stringify(events.items ?? []).slice(0, 300));

  // 同一新地址再登录 + IPv4 映射写法：不重复提醒
  await loginRaw("agent1-462@example.com", "Agent1Pass462!", IP_B);
  await loginRaw("agent1-462@example.com", "Agent1Pass462!",
    `::ffff:${IP_B}`);
  check("同一地址（含 ::ffff: 映射写法）只提醒一次",
    (await alertsOf(agent1Tok)).length === 1
    && (await alertsOf(adminTok)).length === 1);

  // IPv6 新地址提醒、大小写同认不重复
  await loginRaw("agent1-462@example.com", "Agent1Pass462!",
    "2001:db8::5");
  await loginRaw("agent1-462@example.com", "Agent1Pass462!",
    "2001:DB8::5");
  const a1v6 = await alertsOf(agent1Tok);
  check("IPv6 新地址提醒一次、大小写同认",
    a1v6.length === 2
    && a1v6.some((x) => x.body.includes("2001:db8::5")));

  // 管理员本人新地址：自己一条（去重不双发）、另一管理员一条
  const adBefore = (await alertsOf(adminTok)).length;
  const ad2Before = (await alertsOf(admin2Tok)).length;
  const a1Before = (await alertsOf(agent1Tok)).length;
  await loginRaw("admin", "AdminPass462!", IP_C);
  check("管理员新地址登录本人去重一条、其他管理员一条、客服无",
    (await alertsOf(adminTok)).length === adBefore + 1
    && (await alertsOf(admin2Tok)).length === ad2Before + 1
    && (await alertsOf(agent1Tok)).length === a1Before);

  // 隔离：访客公开配置与设置迁移包不带登录地址
  const visitorCfg = await action("getVisitorConfig", {}, IP_B);
  const bundle = dataOf(await action("exportSettingsBundle",
    { sessionToken: adminTok }, IP_A));
  check("访客配置与设置迁移包不泄露登录地址",
    !JSON.stringify(visitorCfg.body).includes(IP_B)
    && !(bundle.content ?? "").includes(IP_B));

  // 常用地址上限 20：直写种子 20 条旧地址后新地址登录修剪
  const db = new Database(join(dataDir, "juzhong.db"));
  const agent2Row = db.query(
    "SELECT id FROM accounts WHERE username=?")
    .get("agent2-462@example.com");
  const now = Date.now();
  for (let i = 1; i <= 20; i++) {
    db.query(`INSERT INTO account_login_ips
      (account_id, ip, login_count, first_seen_at, last_seen_at)
      VALUES (?, ?, 1, ?, ?)`)
      .run(agent2Row.id, `10.0.0.${i}`,
        now - (30 - i) * 86400000, now - (30 - i) * 86400000);
  }
  const agent1Ips = db.query(
    `SELECT ip, login_count AS c FROM account_login_ips
     WHERE account_id = (SELECT id FROM accounts WHERE username=?)`)
    .all("agent1-462@example.com");
  check("常用地址落库计数（A/B 各多次、IPv6 一条）",
    agent1Ips.length === 3
    && agent1Ips.find((r) => r.ip === IP_B)?.c === 3,
    JSON.stringify(agent1Ips));
  db.close();
  const a2Before = (await alertsOf(agent2Tok)).length;
  await loginRaw("agent2-462@example.com", "Agent2Pass462!",
    "198.51.100.99");
  const db2 = new Database(join(dataDir, "juzhong.db"));
  const agent2Ips = db2.query(
    "SELECT ip FROM account_login_ips WHERE account_id=?")
    .all(agent2Row.id).map((r) => r.ip);
  db2.close();
  check("超 20 个常用地址修剪最旧、新地址照常提醒",
    agent2Ips.length === 20 && !agent2Ips.includes("10.0.0.1")
    && agent2Ips.includes("198.51.100.99")
    && (await alertsOf(agent2Tok)).length === a2Before + 1,
    JSON.stringify(agent2Ips));
  await loginRaw("agent2-462@example.com", "Agent2Pass462!",
    "10.0.0.1");
  check("被修剪的旧地址再登录重新提醒",
    (await alertsOf(agent2Tok)).length === a2Before + 2);

  // 删成员连带删常用地址；同名新账号不继承基线
  await action("deleteAccount",
    { sessionToken: adminTok, id: agent2Row.id }, IP_A);
  const db3 = new Database(join(dataDir, "juzhong.db"));
  const left = db3.query(
    "SELECT COUNT(*) AS c FROM account_login_ips WHERE account_id=?")
    .get(agent2Row.id);
  db3.close();
  check("删成员连带删除常用登录地址", Number(left.c) === 0);
  await mk("agent2-462@example.com", "客服乙462", "agent",
    "Agent2Init462!");
  const adBeforeRejoin = (await alertsOf(adminTok)).length;
  const rejoinTok = await loginAs("agent2-462@example.com",
    "Agent2Init462!", "Agent2Pass462!", IP_B);
  check("同名新账号首登静默建基线、不继承前任地址",
    (await alertsOf(rejoinTok)).length === 0
    && (await alertsOf(adminTok)).length === adBeforeRejoin);

  // 重启持久化：已知地址不提醒、新地址仍提醒
  proc.kill();
  await new Promise((r) => setTimeout(r, 600));
  startServer();
  const health2 = await waitHealth();
  check("重启后版本仍 4.6.2", health2?.version === "4.6.2");
  const a1BeforeRestart = (await alertsOf(agent1Tok)).length;
  await loginRaw("agent1-462@example.com", "Agent1Pass462!", IP_B);
  check("重启后已知地址不重复提醒",
    (await alertsOf(agent1Tok)).length === a1BeforeRestart);
  await loginRaw("agent1-462@example.com", "Agent1Pass462!",
    "198.51.100.200");
  check("重启后新地址仍提醒",
    (await alertsOf(agent1Tok)).length === a1BeforeRestart + 1);
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
