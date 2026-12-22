// v4.9.2 回归：登录会话管理（我的登录设备）。
// 改前实测（v4.9.1 本地服务）：同一账号双登录后调
// listMySessions/revokeMySession/revokeOtherSessions
// 均回 400 未知接口，sessions 表无 ip/user_agent 列，
// 本人看不到登录设备、陌生会话只能改密码全踢。现登录
// 记账只经 createSession（迁移 0104），清单/精准下线/
// 下线其他只认本人。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.9.2",
  JSON.parse(read("package.json")).version === "4.9.2");
check("update-core CURRENT_VERSION 4.9.2",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.9.2"'));
const site = read("website/index.html");
check("官网 v4.9.2 与 v4.9<em>.2</em> 且无旧版、含登录会话功能行",
  site.includes("v4.9.2") && site.includes("v4.9<em>.2</em>")
  && !site.includes("4.9.1") && site.includes("登录会话管理"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.2、迁移至 0104",
  readme.includes("当前版本：**v4.9.2**")
  && readme.includes("## v4.9.2 发布说明")
  && readme.includes("0104_session_devices.sql")
  && readme.includes("`drizzle/0001–0104`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.2",
  actions.indexOf('version: "4.9.2"') > 0
  && actions.indexOf('version: "4.9.2"')
    < actions.indexOf('version: "4.9.1"'));
check("AGENTS.md v4.9.2 口径行",
  read("AGENTS.md").includes("（v4.9.2）：登录会话管理唯一口径"));
check("唯一口径接线（记账/清单/下线/提醒文案/READ_ONLY）",
  actions.includes("function sessionDeviceLabel")
  && actions.includes("listMySessions: defineAction")
  && actions.includes("revokeMySession: defineAction")
  && actions.includes("revokeOtherSessions: defineAction")
  && actions.includes("账号与安全 → 登录设备")
  && read("server/src/runner.ts").includes('"listMySessions"')
  && read("server/src/sdk.ts").includes("requestUserAgent"));
check("迁移 0104 双份同名同内容",
  existsSync(join(root, "drizzle/0104_session_devices.sql"))
  && read("drizzle/0104_session_devices.sql")
    === read("migrations/0104_session_devices.sql")
  && read("drizzle/0104_session_devices.sql")
    .includes("ADD COLUMN ip")
  && read("drizzle/0104_session_devices.sql")
    .includes("ADD COLUMN user_agent"));
const app = read("client/src/App.tsx");
check("前端登录设备清单/下线/下线其他",
  app.includes("api.listMySessions({})")
  && app.includes("api.revokeMySession({ sessionId })")
  && app.includes("api.revokeOtherSessions({})")
  && app.includes("登录设备")
  && app.includes("下线其他设备")
  && app.includes("当前设备"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v492-"));
const dataDir = join(work, "data");
const port = 49260 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const UA = {
  chrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36",
  safari: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1",
  firefox: "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0",
  edge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0",
};
const action = async (name, args, ua = UA.chrome) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": ua },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => String(r.body?.error?.message
  ?? r.body?.error ?? JSON.stringify(r.body));
async function loginAs(account, password, newPassword, ua) {
  const l = dataOf(await action("login", { account, password }, ua));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: l.sessionToken, currentPassword: password,
      newPassword, confirmPassword: newPassword }, ua);
  }
  return l.sessionToken;
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit492!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_PER_MIN: "10000",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "10000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) health = await r.json();
    } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.9.2", health?.version === "4.9.2",
    JSON.stringify(health));

  const tChrome = await loginAs("admin", "TestInit492!",
    "AdminPass492!", UA.chrome);
  const tSafari = await loginAs("admin", "AdminPass492!",
    "AdminPass492!", UA.safari);
  const tFirefox = await loginAs("admin", "AdminPass492!",
    "AdminPass492!", UA.firefox);
  check("三设备登录令牌互不相同",
    tChrome && tSafari && tFirefox
    && new Set([tChrome, tSafari, tFirefox]).size === 3);

  const list1 = dataOf(await action("listMySessions",
    { sessionToken: tChrome }));
  check("清单共 3 个会话、当前设备标记唯一且排首位",
    list1.total === 3 && list1.items?.length === 3
    && list1.items[0].current === true
    && list1.items.filter((x) => x.current).length === 1,
    JSON.stringify(list1).slice(0, 300));
  const labels = (list1.items ?? []).map((x) => x.deviceLabel);
  check("设备名按 UA 推导（Chrome·Windows/Safari·iPhone/Firefox·Linux）",
    labels.includes("Chrome · Windows")
    && labels.includes("Safari · iPhone")
    && labels.includes("Firefox · Linux"), labels.join(","));
  check("清单带 IP 与时刻、标识为哈希前缀非令牌",
    list1.items.every((x) => x.ip && x.createdAt
      && x.lastSeenAt && x.expiresAt && x.id.length === 16
      && ![tChrome, tSafari, tFirefox].includes(x.id)),
    JSON.stringify(list1.items).slice(0, 300));
  const safariItem = list1.items.find(
    (x) => x.deviceLabel === "Safari · iPhone");
  const firefoxItem = list1.items.find(
    (x) => x.deviceLabel === "Firefox · Linux");
  const currentItem = list1.items[0];

  const revokeCurrent = await action("revokeMySession",
    { sessionToken: tChrome, sessionId: currentItem.id });
  check("当前会话不可自踢明示拒绝",
    revokeCurrent.status >= 400
    && errOf(revokeCurrent).includes("当前设备"),
    errOf(revokeCurrent));
  const revokeGhost = await action("revokeMySession",
    { sessionToken: tChrome, sessionId: "0123456789abcdef" });
  check("不存在会话明示拒绝不假报",
    revokeGhost.status >= 400
    && errOf(revokeGhost).includes("不存在或已失效"),
    errOf(revokeGhost));
  const unauth = await action("listMySessions",
    { sessionToken: "bogus-token-492" });
  check("未登录清单拒绝", unauth.status >= 400, errOf(unauth));

  // 普通客服只见自己、不能踢管理员会话
  await action("createAccount", { sessionToken: tChrome,
    account: "agent492@example.com", name: "客服甲492",
    role: "agent", password: "AgentInit492!" });
  const tAgent = await loginAs("agent492@example.com",
    "AgentInit492!", "AgentPass492!", UA.edge);
  const agentList = dataOf(await action("listMySessions",
    { sessionToken: tAgent }, UA.edge));
  check("普通客服只见自己 1 个会话（Edge·Windows）",
    agentList.total === 1
    && agentList.items[0].deviceLabel === "Edge · Windows"
    && agentList.items[0].current === true,
    JSON.stringify(agentList).slice(0, 200));
  const crossRevoke = await action("revokeMySession",
    { sessionToken: tAgent, sessionId: safariItem.id }, UA.edge);
  check("跨账号踢会话拒绝（属他人按不存在口径）",
    crossRevoke.status >= 400
    && errOf(crossRevoke).includes("不存在或已失效"),
    errOf(crossRevoke));
  const safariAlive = dataOf(await action("getSession",
    { sessionToken: tSafari }, UA.safari));
  check("跨账号踢后目标会话仍有效", Boolean(safariAlive.user));

  // 精准下线 Safari
  const revoked = dataOf(await action("revokeMySession",
    { sessionToken: tChrome, sessionId: safariItem.id }));
  check("精准下线陌生会话成功", revoked.ok === true
    && String(revoked.message).includes("Safari"),
    JSON.stringify(revoked));
  const safariDead = dataOf(await action("getSession",
    { sessionToken: tSafari }, UA.safari));
  const chromeAlive = dataOf(await action("getSession",
    { sessionToken: tChrome }));
  const firefoxAlive = dataOf(await action("getSession",
    { sessionToken: tFirefox }, UA.firefox));
  check("被下线会话失效、其余设备不受影响",
    !safariDead.user && Boolean(chromeAlive.user)
    && Boolean(firefoxAlive.user));
  const revokeAgain = await action("revokeMySession",
    { sessionToken: tChrome, sessionId: safariItem.id });
  check("重复下线已失效会话明示拒绝",
    revokeAgain.status >= 400
    && errOf(revokeAgain).includes("不存在或已失效"),
    errOf(revokeAgain));

  // 存量会话回填：手工插空 ip/ua 的会话行，首次请求回填
  const db = new Database(join(dataDir, "juzhong.db"));
  const cols = db.query("PRAGMA table_info(sessions)").all()
    .map((r) => r.name);
  check("sessions 表含 ip/user_agent 列（迁移 0104）",
    cols.includes("ip") && cols.includes("user_agent"),
    cols.join(","));
  const adminRow = db.query(
    "SELECT id FROM accounts WHERE username = 'admin'").get();
  const legacyToken = "legacy-token-v492-0123456789abcdef";
  const legacyId = createHash("sha256").update(legacyToken)
    .digest("hex");
  const now = Date.now();
  db.query(`INSERT INTO sessions
    (id, account_id, expires_at, created_at, last_seen_at, ip, user_agent)
    VALUES (?, ?, ?, ?, ?, '', '')`)
    .run(legacyId, adminRow.id, now + 86400000, now, now);
  const legacyList = dataOf(await action("listMySessions",
    { sessionToken: legacyToken }, UA.safari));
  const legacyItem = (legacyList.items ?? [])
    .find((x) => x.id === legacyId.slice(0, 16));
  check("存量会话首次请求回填 IP/设备",
    legacyItem?.current === true && Boolean(legacyItem.ip)
    && legacyItem.deviceLabel === "Safari · iPhone",
    JSON.stringify(legacyItem));
  db.query("DELETE FROM sessions WHERE id = ?").run(legacyId);

  // 一键下线其他设备
  const others = dataOf(await action("revokeOtherSessions",
    { sessionToken: tChrome }));
  check("下线其他设备只保留当前（revoked=1）",
    others.ok === true && others.revoked === 1,
    JSON.stringify(others));
  const firefoxDead = dataOf(await action("getSession",
    { sessionToken: tFirefox }, UA.firefox));
  const list2 = dataOf(await action("listMySessions",
    { sessionToken: tChrome }));
  check("其他设备失效、清单只剩当前",
    !firefoxDead.user && list2.total === 1
    && list2.items[0].current === true,
    JSON.stringify(list2).slice(0, 200));
  const othersAgain = dataOf(await action("revokeOtherSessions",
    { sessionToken: tChrome }));
  check("无其他会话时明示 0 个不假报",
    othersAgain.ok === true && othersAgain.revoked === 0
    && String(othersAgain.message).includes("没有其他"),
    JSON.stringify(othersAgain));

  // 成员操作记录留痕且不记令牌
  const events = db.query(`SELECT action, detail FROM account_events
    WHERE action IN ('下线登录会话', '下线其他登录会话')`).all();
  check("下线进成员操作记录（设备/IP、无令牌）",
    events.length >= 2
    && events.some((e) => e.action === "下线登录会话"
      && e.detail.includes("Safari"))
    && events.every((e) => ![tChrome, tSafari, tFirefox]
      .some((t) => e.detail.includes(t))),
    JSON.stringify(events));
  const stored = db.query(
    "SELECT ip, user_agent FROM sessions WHERE ip != ''").all();
  check("登录记账落库 IP 与 UA",
    stored.length >= 2
    && stored.every((r) => r.ip && r.user_agent),
    JSON.stringify(stored).slice(0, 200));
  db.close();
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
