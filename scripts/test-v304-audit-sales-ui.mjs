/* v3.0.4 审计/UI/售卖回归：知识库搜索/分类与成员搜索下推服务端、
   客户列表截断明示。登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.0.4 多处一致", CUR === "3.0.4"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.0<em>.4</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("知识库/成员搜索前端传参服务端、客户截断按标记提示",
  appSrc.includes("api.listKnowledge({")
  && appSrc.includes("search: debouncedSearch, ...(cat !== \"全部\" ? { category: cat } : {})")
  && appSrc.includes("q.data?.categories")
  && appSrc.includes("api.listAccounts({ search: debouncedSearch })")
  && appSrc.includes("accountsQ.data.memberCount")
  && appSrc.includes("listQ.data.truncated"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v304-"));
const port = 30400 + Math.floor(Math.random() * 90);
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
  await stopServer();

  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  db.transaction(() => {
    const insK = db.query(`INSERT INTO knowledge
      (question, answer, category, aliases, enabled, hits, is_demo, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, 0, 0, ?, ?)`);
    insK.run("独特词问题甲", "答案甲", "售后类", JSON.stringify(["独特词别名乙"]), now, now);
    insK.run("普通问题", "独特词答案丙", "售前类", "[]", now, now + 1);
    insK.run("另一问题", "普通答案", "售前类", "[]", now, now + 2);
    const insA = db.query(`INSERT INTO accounts
      (username, name, phone, email, role, password_hash, must_change_password,
       enabled, agent_name, auth_provider, auth_subject, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'agent', 'x', 0, 1, ?, ?, '', ?, ?)`);
    insA.run("13800001111", "独特词成员甲", "13800001111", "", "独特词成员甲", "", now, now);
    insA.run("wechat-abc", "微信成员乙", "", "", "微信成员乙", "wechat", now, now);
    insA.run("member@example.com", "普通成员丙", "", "member@example.com", "普通成员丙", "", now, now);
    /* 默认管理员未改密警告全局口径：admin 置回待改密，另建
       同密码哈希的第二管理员登录核查（待改密会话被业务拦截） */
    db.query("UPDATE accounts SET must_change_password = 1 WHERE username = 'admin'").run();
    db.query(`INSERT INTO accounts (username, name, phone, email, role,
      password_hash, must_change_password, enabled, agent_name,
      auth_provider, auth_subject, created_at, updated_at)
      SELECT 'admin2@example.com', '第二管理员', '', 'admin2@example.com',
      'admin', password_hash, 0, 1, '第二管理员', '', '', ?, ?
      FROM accounts WHERE username = 'admin'`).run(now, now);
    const insC = db.query(`INSERT INTO conversations
      (visitor_name, contact, channel, status, is_demo, created_at, updated_at)
      VALUES (?, ?, '网站', 'closed', 0, ?, ?)`);
    insC.run("客户甲", "a@example.com", now, now);
    insC.run("客户乙", "b@example.com", now, now + 1);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin2@example.com", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const kbAll = dataOf(await action("listKnowledge", { sessionToken: admin2 }));
  const kbSearch = dataOf(await action("listKnowledge",
    { sessionToken: admin2, search: "独特词别名乙" }));
  const kbAnswer = dataOf(await action("listKnowledge",
    { sessionToken: admin2, search: "独特词答案丙" }));
  const kbCat = dataOf(await action("listKnowledge",
    { sessionToken: admin2, category: "售前类" }));
  const kbBoth = dataOf(await action("listKnowledge",
    { sessionToken: admin2, search: "独特词", category: "售前类" }));
  check("知识库搜索（别名/答案）与分类服务端筛选、分类名单全量",
    kbAll.total === kbAll.grandTotal && kbAll.grandTotal >= 3
    && kbSearch.total === 1 && kbSearch.items?.[0]?.question === "独特词问题甲"
    && kbAnswer.total === 1
    && kbCat.total === 2 && kbCat.categories?.includes("售后类")
    && kbCat.categories?.includes("售前类") && kbCat.grandTotal === kbAll.grandTotal
    && kbBoth.total === 1,
    JSON.stringify({ all: kbAll.total, s: kbSearch.total, c: kbCat.total, b: kbBoth.total }));

  const accAll = dataOf(await action("listAccounts", { sessionToken: admin2 }));
  const accSearch = dataOf(await action("listAccounts",
    { sessionToken: admin2, search: "独特词成员甲" }));
  const accWechat = dataOf(await action("listAccounts",
    { sessionToken: admin2, search: "微信" }));
  const accMail = dataOf(await action("listAccounts",
    { sessionToken: admin2, search: "MEMBER@example.com" }));
  check("成员搜索服务端筛选、总数与默认管理员警告全局口径",
    accAll.total === accAll.memberCount && accAll.memberCount >= 4
    && accSearch.total === 1 && accSearch.memberCount === accAll.memberCount
    && accSearch.defaultAdminPending === true
    && accWechat.total === 1 && accWechat.items?.[0]?.name === "微信成员乙"
    && accMail.total === 1,
    JSON.stringify({ all: accAll.total, s: accSearch.total, w: accWechat.total, m: accMail.total }));

  const cust = dataOf(await action("listCustomers",
    { sessionToken: admin2, limit: 1 }));
  check("客户列表 truncated/limit 明示",
    cust.total === 2 && cust.items?.length === 1
    && cust.truncated === true && cust.limit === 1,
    JSON.stringify({ total: cust.total, truncated: cust.truncated, limit: cust.limit }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.0.4 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
