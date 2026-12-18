/* v3.0.5 审计/UI/售卖回归：访客监控搜索/筛选/排序与黑名单、
   敏感词库搜索下推服务端，窗口截断明示、全局计数不缩水。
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
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};
const appSrc = read("client/src/App.tsx");
check("版本 3.0.5 多处一致", CUR === "3.0.5"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.0<em>.5</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("访客/黑名单/敏感词前端传参服务端、截断按标记提示",
  appSrc.includes("search: debouncedSearch, filter, sort, limit: 200")
  && appSrc.includes("visitorsQ.data?.truncated")
  && appSrc.includes("api.listBlocklist({ search: debouncedSearch, limit: 200 })")
  && appSrc.includes("api.listSensitiveWords({ search: debouncedWordSearch, limit: 500 })")
  && appSrc.includes("grandTotal"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v305-"));
const port = 30500 + Math.floor(Math.random() * 90);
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
    const conv = db.query(`INSERT INTO conversations
      (visitor_name, channel, status, is_demo, created_at, updated_at)
      VALUES ('普通访客乙', '网站', 'active', 0, ?, ?) RETURNING id`).get(now, now);
    const insV = db.query(`INSERT INTO visitor_sessions
      (visitor_id, visitor_name, current_url, current_title,
       first_seen_at, last_seen_at, page_entered_at, conversation_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    insV.run("v-a", "独特词访客甲", "https://example.com/a", "普通页",
      now - 600000, now, now - 600000, null, now);
    insV.run("v-b", "普通访客乙", "https://example.com/b", "独特词标题丙",
      now - 60000, now, now - 60000, conv.id, now);
    insV.run("v-c", "普通访客丁", "https://example.com/unique-url-xyz", "普通页",
      now - 300000, now, now - 300000, null, now);
    const insB = db.query(`INSERT INTO visitor_blocklist
      (key_type, block_key, display_name, reason, created_by, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    insB.run("contact", "unique-block@example.com", "拦截甲", "普通原因", "管理员", null, now);
    insB.run("name", "拦截乙", "拦截乙", "独特词原因", "管理员", null, now + 1);
    insB.run("member", "member-3", "拦截丙", "普通原因", "独特词操作人", null, now + 2);
    insB.run("name", "已过期拦截", "已过期拦截", "独特词原因", "管理员", now - 1000, now - 2000);
    const insW = db.query(`INSERT INTO sensitive_words
      (word, category, enabled, created_by, created_at) VALUES (?, ?, 1, ?, ?)`);
    insW.run("独特词敏感甲", "普通分类", "管理员", now);
    insW.run("普通敏感乙", "独特词分类", "管理员", now + 1);
    insW.run("普通敏感丙", "普通分类", "独特词添加人", now + 2);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const vAll = dataOf(await action("listVisitors", { sessionToken: admin2 }));
  const vName = dataOf(await action("listVisitors",
    { sessionToken: admin2, search: "独特词访客" }));
  const vTitle = dataOf(await action("listVisitors",
    { sessionToken: admin2, search: "独特词标题" }));
  const vUrl = dataOf(await action("listVisitors",
    { sessionToken: admin2, search: "UNIQUE-URL" }));
  const vUnchatted = dataOf(await action("listVisitors",
    { sessionToken: admin2, filter: "unchatted" }));
  const vNone = dataOf(await action("listVisitors",
    { sessionToken: admin2, filter: "unchatted", search: "普通访客乙" }));
  const vStay = dataOf(await action("listVisitors",
    { sessionToken: admin2, sort: "stay", limit: 2 }));
  const vRecent = dataOf(await action("listVisitors",
    { sessionToken: admin2, sort: "recent" }));
  check("访客搜索/筛选/排序服务端、全局计数不缩水、窗口截断明示",
    vAll.total === 3 && vAll.onlineCount === 3 && vAll.unchattedCount === 2
    && vAll.truncated === false && vAll.visitors?.length === 3
    && vName.total === 1 && vName.visitors?.[0]?.visitorId === "v-a"
    && vName.onlineCount === 3 && vName.unchattedCount === 2
    && vTitle.total === 1 && vTitle.visitors?.[0]?.visitorId === "v-b"
    && vUrl.total === 1 && vUrl.visitors?.[0]?.visitorId === "v-c"
    && vUnchatted.total === 2
    && vUnchatted.visitors?.every((v) => !v.hasConversation)
    && vNone.total === 0 && vNone.onlineCount === 3
    && vStay.truncated === true && vStay.limit === 2 && vStay.total === 3
    && vStay.visitors?.map((v) => v.visitorId).join(",") === "v-a,v-c"
    && vRecent.visitors?.map((v) => v.visitorId).join(",") === "v-b,v-c,v-a",
    JSON.stringify({ all: vAll.total, name: vName.total, un: vUnchatted.total,
      stay: vStay.visitors?.map((v) => v.visitorId) }));

  const bAll = dataOf(await action("listBlocklist", { sessionToken: admin2 }));
  const bReason = dataOf(await action("listBlocklist",
    { sessionToken: admin2, search: "独特词原因" }));
  const bKey = dataOf(await action("listBlocklist",
    { sessionToken: admin2, search: "UNIQUE-BLOCK" }));
  const bLimit = dataOf(await action("listBlocklist",
    { sessionToken: admin2, limit: 1 }));
  check("黑名单搜索服务端筛选、过期不计、grandTotal 与截断明示",
    bAll.total === 3 && bAll.grandTotal === 3 && bAll.truncated === false
    && bReason.total === 1 && bReason.items?.[0]?.displayName === "拦截乙"
    && bReason.grandTotal === 3
    && bKey.total === 1 && bKey.items?.[0]?.displayName === "拦截甲"
    && bLimit.items?.length === 1 && bLimit.truncated === true
    && bLimit.limit === 1 && bLimit.total === 3,
    JSON.stringify({ all: bAll.total, r: bReason.total, k: bKey.total }));

  const wAll = dataOf(await action("listSensitiveWords", { sessionToken: admin2 }));
  const wWord = dataOf(await action("listSensitiveWords",
    { sessionToken: admin2, search: "独特词敏感" }));
  const wCat = dataOf(await action("listSensitiveWords",
    { sessionToken: admin2, search: "独特词分类" }));
  const wBy = dataOf(await action("listSensitiveWords",
    { sessionToken: admin2, search: "独特词添加人" }));
  const wLimit = dataOf(await action("listSensitiveWords",
    { sessionToken: admin2, limit: 1 }));
  check("敏感词搜索服务端筛选、grandTotal 与截断明示",
    wAll.total === wAll.grandTotal && wAll.grandTotal >= 3
    && wAll.truncated === false
    && wWord.total === 1 && wWord.words?.[0]?.word === "独特词敏感甲"
    && wWord.grandTotal === wAll.grandTotal
    && wCat.total === 1 && wBy.total === 1
    && wLimit.words?.length === 1 && wLimit.truncated === true
    && wLimit.limit === 1 && wLimit.total === wAll.total,
    JSON.stringify({ all: wAll.total, w: wWord.total, c: wCat.total }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.0.5 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
