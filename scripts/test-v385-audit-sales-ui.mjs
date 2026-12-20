/* v3.8.5 审计/售卖回归：定时更新认维护期门控
   （改前实测：试用过期状态下手动 checkUpdate 被拒、更新服务
   零请求，但部署版定时检查不查授权，60 秒窗口内照常向更新
   服务查询 1 次；有新版时还会下载，开自动安装时维护/试用
   到期凌晨仍自动装，与「到期停更不停系统」售卖口径对不上。
   现手动检查、立即更新、定时检查共用 licenceAllowsOnlineUpdate
   （维护期内或试用中才可更新），定时检查不在维护期/试用中
   直接跳过不发请求；试用中定时检查照常查询原路径不变。）
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行
   （需先 bun run build 生成当前 server.bundle.mjs）。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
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
const privSrc = read("server/src/privileged.ts");
const licSrc = read("server/src/licence-core.ts");
check("版本 3.8.5 多处一致", CUR === "3.8.5"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.8<em>.5</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.8.5）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("在线更新门控唯一判定在授权核心",
  licSrc.includes("export function licenceAllowsOnlineUpdate")
  && licSrc.includes('state.maintenanceActive || state.status === "trial"'));
check("手动检查与立即更新共用门控判定",
  (actSrc.match(/licenceAllowsOnlineUpdate\(s\.licence\)/g) ?? []).length === 2);
check("定时检查查更新前先过授权门控",
  privSrc.includes("licenceAllowsOnlineUpdate(licence)")
  && privSrc.indexOf("licenceAllowsOnlineUpdate(licence)")
    < privSrc.indexOf("fetchUpdateCheck(config, instanceId)"));
check("定时检查授权码解密后推导",
  privSrc.includes("decryptSecret(state.raw.licenceCode)"));
check("设置页明示维护期定时检查同停",
  appSrc.includes("维护期/试用到期后在线更新停止：手动检查与定时检查都不再查询、下载或安装"));

/* ---- 本地更新服务 mock：记录查询次数，回「已是最新」 ---- */
let hits = [];
const mock = createServer((req, res) => {
  hits.push(req.url);
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok: true, updateAvailable: false,
    latestVersion: CUR, message: "已是最新版本" }));
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
const mockPort = mock.address().port;

const work = mkdtempSync(join(tmpdir(), "juzhong-v385-"));
const dataDir = join(work, "data");
const port = 38500 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
const startServer = () => spawn("bun", ["server.bundle.mjs"], {
  cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
    INITIAL_ADMIN_PASSWORD: "TestPass123!",
    RATE_LIMIT_AUTH_PER_MIN: "1000",
    /* 首次定时检查提前到 1.5 秒，回归不等 60 秒 */
    UPDATE_CHECK_INITIAL_DELAY_MS: "1500" },
  stdio: ["ignore", "pipe", "pipe"],
});
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (res) => res.body.data ?? {};
const waitHealth = async () => {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) return r.json();
    } catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
};
const setTrialAndUpdateUrl = (trialStartedAt) => {
  const db = new Database(join(dataDir, "juzhong.db"));
  try {
    const row = db.query("SELECT data FROM settings WHERE id=1").get();
    const raw = row ? JSON.parse(row.data) : {};
    raw.trialStartedAt = trialStartedAt;
    raw.updateServerUrl = `http://127.0.0.1:${mockPort}`;
    raw.licenceCode = "";
    if (row) db.query("UPDATE settings SET data=? WHERE id=1")
      .run(JSON.stringify(raw));
    else db.query("INSERT INTO settings (id,data) VALUES (1,?)")
      .run(JSON.stringify(raw));
  } finally { db.close(); }
};

let proc = startServer();
try {
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const login = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  const token = login.sessionToken;
  check("管理员登录", Boolean(token));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: token,
      currentPassword: "TestPass123!", newPassword: "AgentPass456!",
      confirmPassword: "AgentPass456!" });
  }
  /* 阶段一：试用 30 天前开始（已到期）。注意首次定时检查在
     启动 1.5 秒后、改库前可能已按试用中查询过——先等它跑完
     并清零计数，再改库重启进入到期状态测第二轮。 */
  await new Promise((r) => setTimeout(r, 3000));
  proc.kill("SIGTERM");
  await new Promise((r) => proc.on("exit", r));
  setTrialAndUpdateUrl(new Date(Date.now() - 30 * 86400000).toISOString());
  hits = [];
  proc = startServer();
  await waitHealth();
  const lic = dataOf(await action("getLicence", { sessionToken: token }));
  check("试用已到期状态", lic.licence?.status === "trial_expired",
    JSON.stringify(lic.licence));
  const chk = dataOf(await action("checkUpdate", { sessionToken: token }));
  check("到期手动检查更新被拒", chk.status === "error"
    && String(chk.message).includes("在线更新不可用"),
    JSON.stringify(chk));
  const apply = dataOf(await action("applyUpdate",
    { sessionToken: token, version: "" }));
  check("到期立即更新被拒", apply.ok === false
    && String(apply.message).includes("在线更新已停止"),
    JSON.stringify(apply));
  await new Promise((r) => setTimeout(r, 4000));
  check("到期定时检查不向更新服务发请求", hits.length === 0,
    JSON.stringify(hits));

  /* 阶段二：试用恢复（起始改回今天）重启，定时检查照常查询，
     手动检查照常回已是最新——门控不误伤维护期/试用中原路径。 */
  proc.kill("SIGTERM");
  await new Promise((r) => proc.on("exit", r));
  setTrialAndUpdateUrl(new Date().toISOString());
  hits = [];
  proc = startServer();
  await waitHealth();
  const lic2 = dataOf(await action("getLicence", { sessionToken: token }));
  check("试用中状态恢复", lic2.licence?.status === "trial",
    JSON.stringify(lic2.licence));
  await new Promise((r) => setTimeout(r, 4000));
  check("试用中定时检查照常查询更新服务", hits.length >= 1
    && hits[0].includes("/api/updates/check"), JSON.stringify(hits));
  const chk2 = dataOf(await action("checkUpdate", { sessionToken: token }));
  check("试用中手动检查照常回已是最新", chk2.status === "up_to_date",
    JSON.stringify(chk2));
} finally {
  proc.kill("SIGTERM");
  mock.close();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\ntest-v385: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
