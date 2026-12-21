// v4.4.3 回归：客服登录 IP 白名单（只认公司网络登录
// 工作台）。改前实测（v4.4.2 本地服务）：设置无白名单
// 字段、保存 staffIpAllowlistEnabled/staffIpAllowlist 被
// 静默丢弃，异地 IP 203.0.113.9 密码登录成功、已有会话
// 换该 IP 继续调工作台接口也放行。现开启后登录类动作与
// 带登录会话动作只认名单内 IP，访客咨询不受影响，保存
// 须含当前 IP 防自锁。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.4.3", JSON.parse(read("package.json")).version === "4.4.3");
check("update-core CURRENT_VERSION 4.4.3",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.4.3"'));
const site = read("website/index.html");
check("官网 v4.4.3 与 v4.4<em>.3</em> 且无旧版、含 IP 白名单说明",
  site.includes("v4.4.3") && site.includes("v4.4<em>.3</em>")
  && !site.includes("v4.4.2") && site.includes("客服登录 IP 白名单"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.4.3、无迁移至 0059",
  readme.includes("当前版本：**v4.4.3**")
  && readme.includes("## v4.4.3 发布说明")
  && readme.includes("drizzle/0001–0059"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.4.3",
  actions.indexOf('version: "4.4.3"') > 0
  && actions.indexOf('version: "4.4.3"') < actions.indexOf('version: "4.4.2"'));
check("AGENTS.md v4.4.3 口径行",
  read("AGENTS.md").includes("（v4.4.3）：客服登录 IP 白名单唯一口径"));
check("服务端白名单校验与当前 IP 展示接线",
  actions.includes("normalizeStaffIpAllowlist")
  && actions.includes("staffCurrentIp")
  && actions.includes("防自锁"));
const runner = read("server/src/runner.ts");
check("runner 分发层拦截与自救开关接线",
  runner.includes("STAFF_AUTH_ACTIONS")
  && runner.includes("assertStaffIpAllowed")
  && runner.includes("STAFF_IP_ALLOWLIST_DISABLED"));
check("ip-allowlist 唯一判定模块",
  read("server/src/ip-allowlist.ts").includes("export function ipMatchesAllowlist"));
const app = read("client/src/App.tsx");
check("前端白名单编辑区+当前 IP 明示",
  app.includes('aria-label="客服登录 IP 白名单"')
  && app.includes("你当前网络的 IP")
  && app.includes("STAFF_IP_ALLOWLIST_DISABLED"));
check(".env.example 自救开关说明",
  read(".env.example").includes("STAFF_IP_ALLOWLIST_DISABLED"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v443-"));
const port = 44443 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args, ip = "") => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json",
      ...(ip ? { "x-real-ip": ip } : {}) },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => r.body.error ?? "";
async function loginAs(account, password, newPassword, ip = "") {
  const l = dataOf(await action("login", { account, password }, ip));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword }, ip);
  }
  return l.sessionToken;
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass443!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.4.3", health?.version === "4.4.3", JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestPass443!", "NewPass443!") };
  await action("createAccount", { ...S, account: "a443@example.com",
    name: "客服甲443", role: "agent", password: "AgentInit443!" });
  const A = { sessionToken: await loginAs("a443@example.com", "AgentInit443!", "AgentPass443!") };

  const settingsOf = async (tok) =>
    dataOf(await action("getSettings", tok)).settings ?? {};
  const saveAllowlist = async (enabled, list) => {
    const s = await settingsOf(S);
    return action("saveSettings", { ...S,
      settings: { ...s, staffIpAllowlistEnabled: enabled, staffIpAllowlist: list } });
  };

  // 默认关闭 + 当前 IP 展示 + 普通客服不下发名单
  const s0 = await settingsOf(S);
  check("默认关闭、名单为空、管理员可见当前 IP",
    s0.staffIpAllowlistEnabled === false
    && Array.isArray(s0.staffIpAllowlist) && s0.staffIpAllowlist.length === 0
    && s0.staffCurrentIp === "127.0.0.1", JSON.stringify(s0.staffCurrentIp));
  const sAgent = await settingsOf(A);
  check("普通客服不下发名单与当前 IP",
    sAgent.staffIpAllowlistEnabled === false
    && sAgent.staffIpAllowlist.length === 0
    && sAgent.staffCurrentIp === "");

  // 保存校验：坏条目/全放行/空名单/不含当前 IP 一律拒绝且不生效
  const bad = await saveAllowlist(true, ["127.0.0.1", "not-an-ip"]);
  check("坏条目拒绝并点名", bad.status >= 400 && errOf(bad).includes("not-an-ip"), errOf(bad));
  const full = await saveAllowlist(true, ["0.0.0.0/0"]);
  check("全放行网段拒绝", full.status >= 400 && errOf(full).includes("0.0.0.0/0"), errOf(full));
  const empty = await saveAllowlist(true, []);
  check("开启但名单为空拒绝", empty.status >= 400 && errOf(empty).includes("至少一条"), errOf(empty));
  const selfLock = await saveAllowlist(true, ["203.0.113.0/24"]);
  check("不含当前 IP 防自锁拒绝",
    selfLock.status >= 400 && errOf(selfLock).includes("127.0.0.1"), errOf(selfLock));
  check("拒绝后仍未开启", (await settingsOf(S)).staffIpAllowlistEnabled === false);

  // 开启：去重规范化
  const on = await saveAllowlist(true,
    ["127.0.0.1", "203.0.113.0/24", "::1", "127.0.0.1", "203.0.113.99/24"]);
  check("开启保存成功", on.status === 200, errOf(on));
  const s1 = await settingsOf(S);
  check("名单规范化去重（主机位清零）",
    s1.staffIpAllowlistEnabled === true
    && JSON.stringify(s1.staffIpAllowlist)
      === JSON.stringify(["127.0.0.1", "203.0.113.0/24", "::1"]),
    JSON.stringify(s1.staffIpAllowlist));

  // 名单外：登录/已有会话/设置/验证码/备份全拦，访客不受影响
  const FOREIGN = "198.51.100.9";
  const foreignLogin = await action("login",
    { account: "admin", password: "NewPass443!" }, FOREIGN);
  check("名单外密码登录 403 且明示白名单",
    foreignLogin.status === 403 && errOf(foreignLogin).includes("白名单"),
    `${foreignLogin.status} ${errOf(foreignLogin)}`);
  const foreignUse = await action("listConversations", A, FOREIGN);
  check("已有会话换名单外网络立即失效", foreignUse.status === 403, String(foreignUse.status));
  const foreignSettings = await action("getSettings", S, FOREIGN);
  check("名单外读设置 403", foreignSettings.status === 403, String(foreignSettings.status));
  const foreignCode = await action("sendVerificationCode",
    { target: "a443@example.com", purpose: "login" }, FOREIGN);
  check("名单外发验证码 403", foreignCode.status === 403, String(foreignCode.status));
  const backupForeign = await fetch(`${base}/admin/backup`, { method: "POST",
    headers: { "x-session-token": S.sessionToken, "x-real-ip": FOREIGN } });
  check("名单外手动备份 403", backupForeign.status === 403, String(backupForeign.status));
  const healthForeign = await (await fetch(`${base}/health`,
    { headers: { "x-session-token": S.sessionToken, "x-real-ip": FOREIGN } })).json();
  check("名单外 /health 只回公开探活",
    healthForeign.ok === true && !("backup" in healthForeign)
    && !("db" in healthForeign), JSON.stringify(Object.keys(healthForeign)));
  const visitor = await action("visitorStart", {
    visitorName: "访客443", contact: "v443@example.com",
    channel: "网站", message: "名单外访客咨询443" }, FOREIGN);
  check("名单外访客咨询不受影响",
    visitor.status === 200 && Boolean(dataOf(visitor).id),
    `${visitor.status} ${errOf(visitor)}`);

  // 名单内 CIDR 可登录；被拦登录进审计
  const cidrToken = await loginAs("admin", "NewPass443!", "NewPass443!", "203.0.113.9");
  check("CIDR 网段内 IP 可登录", Boolean(cidrToken));
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "登录", outcome: "failure" })).items ?? [];
  check("被拦登录进操作审计（含来源 IP）",
    audit.some((i) => i.ip === FOREIGN), JSON.stringify(audit.slice(0, 3)));

  // 迁移包不带白名单
  const bundle = dataOf(await action("exportSettingsBundle", S));
  check("设置迁移包不带白名单且明示排除",
    !String(bundle.content ?? "").includes("staffIpAllowlist")
    && (bundle.excluded ?? []).some((x) => x.includes("IP 白名单")),
    JSON.stringify(bundle.excluded));

  // 旧客户端保存不带字段保留原值
  const sOld = await settingsOf(S);
  delete sOld.staffIpAllowlistEnabled;
  delete sOld.staffIpAllowlist;
  delete sOld.staffCurrentIp;
  const oldSave = await action("saveSettings", { ...S, settings: sOld });
  const s2 = await settingsOf(S);
  check("旧客户端保存保留白名单原值",
    oldSave.status === 200 && s2.staffIpAllowlistEnabled === true
    && s2.staffIpAllowlist.length === 3, errOf(oldSave));

  // 退出登录名单外放行
  const logoutForeign = await action("logout",
    { sessionToken: cidrToken }, FOREIGN);
  check("名单外退出登录放行", logoutForeign.status === 200, String(logoutForeign.status));

  // IPv6 网段
  const v6 = await saveAllowlist(true, ["127.0.0.1", "2001:db8::/32"]);
  check("IPv6 网段保存成功", v6.status === 200, errOf(v6));
  const v6Token = await loginAs("admin", "NewPass443!", "NewPass443!", "2001:db8::5");
  check("IPv6 网段内可登录", Boolean(v6Token));
  const v6Foreign = await action("login",
    { account: "admin", password: "NewPass443!" }, "2001:db9::5");
  check("IPv6 网段外登录 403", v6Foreign.status === 403, String(v6Foreign.status));

  // 全角写法折半角规范化
  const fullWidth = await saveAllowlist(true, ["１２７．０．０．１"]);
  const s3 = await settingsOf(S);
  check("全角 IP 规范化落库",
    fullWidth.status === 200
    && JSON.stringify(s3.staffIpAllowlist) === JSON.stringify(["127.0.0.1"]),
    JSON.stringify(s3.staffIpAllowlist));

  // 关闭后恢复任意网络登录
  const off = await saveAllowlist(false, ["127.0.0.1"]);
  check("关闭保存成功", off.status === 200, errOf(off));
  const foreignAgain = await action("login",
    { account: "admin", password: "NewPass443!" }, FOREIGN);
  check("关闭后名单外可登录",
    foreignAgain.status === 200 && Boolean(dataOf(foreignAgain).sessionToken),
    String(foreignAgain.status));
} finally {
  if (proc) proc.kill("SIGTERM");
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
