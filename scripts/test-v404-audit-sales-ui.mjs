// v4.0.4 回归：已停用管理员可降级、重复停用自愈不被保底误拦。
// 改前实测（v4.0.3 本地服务）：建副管理员并停用后，唯一启用
// 管理员在场时 updateAccount 把已停用副管理员降为普通客服回
// 500「不能把唯一的管理员改成普通客服」，setAccountEnabled
// 重复停用回 500「不能停用唯一的管理员」，存量会话接待人卡在
// 停用管理员名下未释放（v3.8.1 幂等自愈走不通）。现保底只认
// 目标本身启用；唯一启用管理员本人降级/停用仍拒绝。
// 运行前先 bun run build。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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
check("package.json 版本 4.0.4", JSON.parse(read("package.json")).version === "4.0.4");
check("update-core CURRENT_VERSION 4.0.4",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.0.4"'));
const site = read("website/index.html");
check("官网 v4.0.4 与 v4.0<em>.4</em> 且无旧版",
  site.includes("v4.0.4") && site.includes("v4.0<em>.4</em>") && !site.includes("v4.0.3"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.0.4",
  readme.includes("当前版本：**v4.0.4**") && readme.includes("## v4.0.4 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.0.4",
  actions.indexOf('version: "4.0.4"') > 0
  && actions.indexOf('version: "4.0.4"') < actions.indexOf('version: "4.0.3"'));
check("AGENTS.md v4.0.4 口径行",
  read("AGENTS.md").includes("（v4.0.4）：启用管理员保底唯一口径"));
check("降级/停用保底只认目标启用接线",
  actions.includes('target.role === "admin" && target.enabled === 1 && args.role !== "admin"')
  && actions.includes('target.role === "admin" && target.enabled === 1\n          && (await db.select'));
const app = read("client/src/App.tsx");
check("前端成员页明示已停用管理员可降级",
  app.includes("已停用的管理员可直接降为普通客服；唯一启用的管理员受保护"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言 ----
const work = mkdtempSync(join(tmpdir(), "juzhong-v404-"));
const dataDir = join(work, "data");
const port = 40460 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
    INITIAL_ADMIN_PASSWORD: "TestPass123!", RATE_LIMIT_AUTH_PER_MIN: "1000" },
  stdio: ["ignore", "pipe", "pipe"] });
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => (typeof r.body.error === "string" ? r.body.error : r.body.error?.message) ?? "";
const dbExec = (sql, ...params) => {
  const db = new Database(join(dataDir, "juzhong.db"));
  const out = db.query(sql).all(...params);
  db.close();
  return out;
};
try {
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.0.4", health?.version === "4.0.4", JSON.stringify(health));
  const login = dataOf(await action("login", { account: "admin", password: "TestPass123!" }));
  await action("changeAccountPassword", { sessionToken: login.sessionToken,
    currentPassword: "TestPass123!", newPassword: "AdminPass456!",
    confirmPassword: "AdminPass456!" });
  const S = { sessionToken: login.sessionToken };
  const accountsOf = async () =>
    dataOf(await action("listAccounts", { ...S })).items ?? [];
  const me = (await accountsOf()).find((a) => a.username === "admin");
  check("初始管理员在场", Boolean(me?.id && me.role === "admin" && me.enabled));

  /* 1 建副管理员并停用（原路径） */
  const sub = dataOf(await action("createAccount", { ...S,
    account: "13800000404", name: "副管理员404", role: "admin",
    password: "SubAdmin123!" })).user;
  check("副管理员已建", Boolean(sub?.id && sub.role === "admin" && sub.enabled),
    JSON.stringify(sub));
  const dis = await action("setAccountEnabled", { ...S, id: sub.id, enabled: false });
  check("停用启用中的副管理员成功（原路径）", dis.status === 200, errOf(dis));

  /* 2 存量卡死归属 + 重复停用自愈（改前 500 且不释放） */
  const vs = dataOf(await action("visitorStart", { visitorName: "自愈访客404" }));
  dbExec("UPDATE conversations SET assignee='副管理员404', status='active' WHERE id=?", vs.id);
  const redis = await action("setAccountEnabled", { ...S, id: sub.id, enabled: false });
  check("已停用管理员重复停用放行（改前保底误拦 500）",
    redis.status === 200, `${redis.status} ${errOf(redis)}`);
  const convRow = dbExec("SELECT assignee, status FROM conversations WHERE id=?", vs.id)[0];
  check("重复停用重跑释放存量接待归属回等待",
    convRow?.assignee === "" && convRow?.status === "waiting",
    JSON.stringify(convRow));

  /* 3 已停用管理员直接降级（改前 500） */
  const demote = await action("updateAccount", { ...S, id: sub.id,
    name: "副管理员404", role: "agent" });
  check("已停用管理员直接降为普通客服（改前保底误拦 500）",
    demote.status === 200, `${demote.status} ${errOf(demote)}`);
  const subAfter = (await accountsOf()).find((a) => a.id === sub.id);
  check("降级后角色普通客服且仍停用",
    subAfter?.role === "agent" && subAfter?.enabled === false,
    JSON.stringify(subAfter));
  const meAfter = (await accountsOf()).find((a) => a.id === me.id);
  check("唯一启用管理员不受影响", meAfter?.role === "admin" && meAfter?.enabled === true);

  /* 4 保底不放松：唯一启用管理员本人降级/停用仍拒绝 */
  const selfDemote = await action("updateAccount", { ...S, id: me.id,
    name: me.name, role: "agent" });
  check("唯一启用管理员降级仍拒绝",
    selfDemote.status !== 200 && errOf(selfDemote).includes("至少保留一个"),
    `${selfDemote.status} ${errOf(selfDemote)}`);
  const selfDis = await action("setAccountEnabled", { ...S, id: me.id, enabled: false });
  check("停用自己仍拒绝",
    selfDis.status !== 200 && errOf(selfDis).includes("不能停用自己"),
    `${selfDis.status} ${errOf(selfDis)}`);

  /* 5 两名启用管理员时降级/停用启用中的另一名照常（原路径） */
  const sub2 = dataOf(await action("createAccount", { ...S,
    account: "13800000405", name: "副管理员405", role: "admin",
    password: "SubAdmin123!" })).user;
  const demoteEnabled = await action("updateAccount", { ...S, id: sub2.id,
    name: "副管理员405", role: "agent" });
  check("两名启用管理员时降级启用中的另一名成功",
    demoteEnabled.status === 200, errOf(demoteEnabled));
  const promote = await action("updateAccount", { ...S, id: sub2.id,
    name: "副管理员405", role: "admin" });
  check("普通客服升管理员照常", promote.status === 200, errOf(promote));
  const disEnabled = await action("setAccountEnabled", { ...S, id: sub2.id, enabled: false });
  check("两名启用管理员时停用启用中的另一名成功",
    disEnabled.status === 200, errOf(disEnabled));

  /* 6 已停用管理员改名保留角色、再降级，均放行 */
  const renameKeep = await action("updateAccount", { ...S, id: sub2.id,
    name: "副管理员405改", role: "admin" });
  check("已停用管理员改名保留管理员角色成功",
    renameKeep.status === 200, errOf(renameKeep));
  const demoteRenamed = await action("updateAccount", { ...S, id: sub2.id,
    name: "副管理员405改", role: "agent" });
  check("改名后已停用管理员降级成功", demoteRenamed.status === 200, errOf(demoteRenamed));

  /* 7 普通客服停用/重复停用/启用原路径不变 */
  const agent = dataOf(await action("createAccount", { ...S,
    account: "13800000406", name: "普通客服406", role: "agent",
    password: "AgentPass123!" })).user;
  check("普通客服停用成功",
    (await action("setAccountEnabled", { ...S, id: agent.id, enabled: false })).status === 200);
  check("普通客服重复停用幂等成功",
    (await action("setAccountEnabled", { ...S, id: agent.id, enabled: false })).status === 200);
  check("普通客服重新启用成功",
    (await action("setAccountEnabled", { ...S, id: agent.id, enabled: true })).status === 200);
  const agentAfter = (await accountsOf()).find((a) => a.id === agent.id);
  check("重新启用后状态正确",
    agentAfter?.enabled === true && agentAfter?.role === "agent",
    JSON.stringify(agentAfter));
} finally {
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  rmSync(work, { recursive: true, force: true });
}
console.log(`test-v404: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
