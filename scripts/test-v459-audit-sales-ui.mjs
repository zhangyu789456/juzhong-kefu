// v4.5.9 回归：账号密码策略（复杂度/有效期/历史防复用）。
// 改前实测（v4.5.8 本地服务）：管理员以 123456 建号、
// 654321 重置成员均成功，改密为纯数字 12345678 成功、
// 再改回上一个密码成功，保存 passwordPolicy 被静默丢弃
// 回读无此字段。现一切设密入口只经 assertPasswordPolicy
// （迁移 0073），默认至少 8 位+弱口令拦截，复杂度/有效
// 期/历史防复用管理员可配。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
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
check("package.json 版本 4.5.9",
  JSON.parse(read("package.json")).version === "4.5.9");
check("update-core CURRENT_VERSION 4.5.9",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.5.9"'));
const site = read("website/index.html");
check("官网 v4.5.9 与 v4.5<em>.9</em> 且无旧版、含密码策略说明",
  site.includes("v4.5.9") && site.includes("v4.5<em>.9</em>")
  && !site.includes("v4.5.8") && site.includes("账号密码策略"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.5.9、迁移至 0073",
  readme.includes("当前版本：**v4.5.9**")
  && readme.includes("## v4.5.9 发布说明")
  && readme.includes("0073_password_policy.sql")
  && readme.includes("drizzle/0001–0073"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.5.9",
  actions.indexOf('version: "4.5.9"') > 0
  && actions.indexOf('version: "4.5.9"')
    < actions.indexOf('version: "4.5.8"'));
check("AGENTS.md v4.5.9 口径行",
  read("AGENTS.md").includes("（v4.5.9）：账号密码策略唯一口径"));
check("唯一口径接线（assertPasswordPolicy 五入口+过期/历史助手）",
  (actions.match(/assertPasswordPolicy\(ctx,/g) ?? []).length >= 6
  && actions.includes("async function assertPasswordPolicy")
  && actions.includes("function passwordExpired")
  && actions.includes("async function flagPasswordExpiry")
  && actions.includes("async function recordPasswordHistory")
  && actions.includes("passwordPolicy: args.settings.passwordPolicy"));
check("迁移 0073 双份一致",
  read("drizzle/0073_password_policy.sql")
    === read("migrations/0073_password_policy.sql")
  && read("drizzle/0073_password_policy.sql")
    .includes("ADD COLUMN password_changed_at")
  && read("drizzle/0073_password_policy.sql")
    .includes("CREATE TABLE IF NOT EXISTS password_history"));
const app = read("client/src/App.tsx");
check("前端策略面板+提示共用+随机密码按策略+过期徽标",
  app.includes("账号密码策略（成员建号 / 改密 / 重置统一校验）")
  && app.includes("function passwordPolicyHint")
  && app.includes("randomPassword(settings.passwordPolicy)")
  && app.includes("密码已过期未改")
  && app.includes("上次改密"));
check("强制改密页过期文案中英",
  read("client/src/i18n.tsx").includes("密码已过期，请先修改")
  && read("client/src/i18n.tsx").includes("Your password has expired"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v459-"));
const dataDir = join(work, "data");
const port = 45950 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 240);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function startServer() {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "InitPass459!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) return await r.json();
    } catch { /* 未就绪 */ }
    await sleep(500);
  }
  throw new Error("服务未启动");
}
async function stopServer() {
  if (!proc) return;
  const p = proc; proc = null;
  p.kill("SIGTERM");
  await Promise.race([
    new Promise((r) => p.once("exit", r)), sleep(5000)]);
  try { p.kill("SIGKILL"); } catch { /* 已退出 */ }
}
const login = async (account, password) =>
  dataOf(await action("login", { account, password }));
const getSettings = async (tok) =>
  dataOf(await action("getSettings", { sessionToken: tok })).settings;
async function savePolicy(tok, patch) {
  const s = await getSettings(tok);
  s.passwordPolicy = { ...s.passwordPolicy, ...patch };
  return action("saveSettings", { sessionToken: tok, settings: s });
}

try {
  const health = await startServer();
  check("health 版本 4.5.9", health.version === "4.5.9",
    JSON.stringify(health));

  // 管理员首登强制改密：弱口令/过短拒绝，强口令通过
  const adminLogin = await login("admin", "InitPass459!");
  const adminTok = adminLogin.sessionToken;
  check("管理员首登须改初始密码",
    adminLogin.ok && adminLogin.user?.mustChangePassword === true
    && adminLogin.user?.passwordExpired === false,
    JSON.stringify(adminLogin.user ?? {}));
  const weakChange = await action("changeAccountPassword", {
    sessionToken: adminTok, currentPassword: "InitPass459!",
    newPassword: "12345678", confirmPassword: "12345678" });
  check("改密纯数字弱口令 12345678 拒绝",
    weakChange.status >= 400 && errOf(weakChange).includes("弱口令"),
    errOf(weakChange));
  const shortChange = await action("changeAccountPassword", {
    sessionToken: adminTok, currentPassword: "InitPass459!",
    newPassword: "Ab1!xyz", confirmPassword: "Ab1!xyz" });
  check("改密 7 位拒绝并明示至少 8 位",
    shortChange.status >= 400 && errOf(shortChange).includes("至少 8 位"),
    errOf(shortChange));
  const okChange = await action("changeAccountPassword", {
    sessionToken: adminTok, currentPassword: "InitPass459!",
    newPassword: "AdminPass459!", confirmPassword: "AdminPass459!" });
  check("改密强口令通过", okChange.status === 200, errOf(okChange));

  // 默认策略回读
  const s0 = await getSettings(adminTok);
  check("默认策略 8 位/复杂度关/永不过期/不查历史",
    s0.passwordPolicy?.minLength === 8
    && s0.passwordPolicy?.requireLetterAndDigit === false
    && s0.passwordPolicy?.expiryDays === 0
    && s0.passwordPolicy?.historyCount === 0,
    JSON.stringify(s0.passwordPolicy ?? null));

  // 建号/重置 6 位与弱口令拒绝（改前均成功）
  const weakCreate = await action("createAccount", {
    sessionToken: adminTok, account: "13800138001",
    name: "成员甲", role: "agent", password: "123456" });
  check("建号初始密码 123456（6 位）拒绝",
    weakCreate.status >= 400 && errOf(weakCreate).includes("至少 8 位"),
    errOf(weakCreate));
  const weakCreate2 = await action("createAccount", {
    sessionToken: adminTok, account: "13800138001",
    name: "成员甲", role: "agent", password: "password" });
  check("建号弱口令 password 拒绝",
    weakCreate2.status >= 400 && errOf(weakCreate2).includes("弱口令"),
    errOf(weakCreate2));
  const createdA = dataOf(await action("createAccount", {
    sessionToken: adminTok, account: "13800138001",
    name: "成员甲", role: "agent", password: "MemberInit459!" }));
  const memberAId = createdA.user?.id;
  check("建号强口令通过且回上次设密时刻",
    Boolean(memberAId) && Boolean(createdA.user?.passwordChangedAt)
    && createdA.user?.passwordExpired === false,
    JSON.stringify(createdA.user ?? {}));
  const weakReset = await action("resetAccountPassword", {
    sessionToken: adminTok, id: memberAId, password: "654321" });
  check("管理员重置 654321（6 位）拒绝",
    weakReset.status >= 400 && errOf(weakReset).includes("至少 8 位"),
    errOf(weakReset));

  // 成员甲首登改密
  const aLogin = await login("13800138001", "MemberInit459!");
  const aTok = aLogin.sessionToken;
  check("成员甲首登须改初始密码",
    aLogin.ok && aLogin.user?.mustChangePassword === true);
  const aChange = await action("changeAccountPassword", {
    sessionToken: aTok, currentPassword: "MemberInit459!",
    newPassword: "MemberPass459!", confirmPassword: "MemberPass459!" });
  check("成员甲改密通过", aChange.status === 200, errOf(aChange));

  // 普通客服可见策略、不可保存设置；访客配置不下发策略
  const aSettings = await getSettings(aTok);
  check("普通客服可见密码策略（改密提示用）",
    aSettings.passwordPolicy?.minLength === 8);
  const aSave = await action("saveSettings",
    { sessionToken: aTok, settings: aSettings });
  check("普通客服保存设置拒绝（策略仅管理员可改）",
    aSave.status >= 400 && errOf(aSave).includes("管理员"),
    errOf(aSave));
  const visitorCfg = dataOf(await action("getVisitorConfig", {}));
  check("访客公开配置不下发密码策略",
    !("passwordPolicy" in visitorCfg)
    && !JSON.stringify(visitorCfg).includes("passwordPolicy"));

  // 开启严格策略：12 位+字母数字+大小写+符号+历史 2 次
  const strict = await savePolicy(adminTok, {
    minLength: 12, requireLetterAndDigit: true,
    requireMixedCase: true, requireSymbol: true,
    historyCount: 2, expiryDays: 0 });
  check("保存严格策略通过", strict.status === 200, errOf(strict));
  const s1 = await getSettings(adminTok);
  check("严格策略回读一致",
    s1.passwordPolicy.minLength === 12
    && s1.passwordPolicy.requireSymbol === true
    && s1.passwordPolicy.historyCount === 2,
    JSON.stringify(s1.passwordPolicy));

  // 严格策略下建号逐项拒绝/通过
  const shortCreate = await action("createAccount", {
    sessionToken: adminTok, account: "13800138002",
    name: "成员乙", role: "agent", password: "Bravo459!xy" });
  check("严格策略建号 11 位拒绝并明示至少 12 位",
    shortCreate.status >= 400
    && errOf(shortCreate).includes("至少 12 位"), errOf(shortCreate));
  const noSymbol = await action("createAccount", {
    sessionToken: adminTok, account: "13800138002",
    name: "成员乙", role: "agent", password: "BravoPass459x" });
  check("严格策略建号无符号拒绝",
    noSymbol.status >= 400 && errOf(noSymbol).includes("符号"),
    errOf(noSymbol));
  const noMixed = await action("createAccount", {
    sessionToken: adminTok, account: "13800138002",
    name: "成员乙", role: "agent", password: "bravopass459!" });
  check("严格策略建号无大写拒绝",
    noMixed.status >= 400 && errOf(noMixed).includes("大写"),
    errOf(noMixed));
  const createdB = dataOf(await action("createAccount", {
    sessionToken: adminTok, account: "13800138002",
    name: "成员乙", role: "agent", password: "BravoPass459!" }));
  const memberBId = createdB.user?.id;
  check("严格策略建号合规通过", Boolean(memberBId),
    JSON.stringify(createdB));

  // 历史防复用：管理员改回上一个被拒、换新通过、再改回最近被拒、
  // 窗口滑出后更早的可用
  const reuse1 = await action("changeAccountPassword", {
    sessionToken: adminTok, currentPassword: "AdminPass459!",
    newPassword: "InitPass459!", confirmPassword: "InitPass459!" });
  check("历史防复用：改回上一个密码拒绝",
    reuse1.status >= 400 && errOf(reuse1).includes("最近 2 次"),
    errOf(reuse1));
  const change2 = await action("changeAccountPassword", {
    sessionToken: adminTok, currentPassword: "AdminPass459!",
    newPassword: "AdminNew459!x", confirmPassword: "AdminNew459!x" });
  check("换全新密码通过", change2.status === 200, errOf(change2));
  const reuse2 = await action("changeAccountPassword", {
    sessionToken: adminTok, currentPassword: "AdminNew459!x",
    newPassword: "AdminPass459!", confirmPassword: "AdminPass459!" });
  check("历史防复用：改回最近一次拒绝",
    reuse2.status >= 400 && errOf(reuse2).includes("最近 2 次"),
    errOf(reuse2));
  const slide = await action("changeAccountPassword", {
    sessionToken: adminTok, currentPassword: "AdminNew459!x",
    newPassword: "InitPass459!", confirmPassword: "InitPass459!" });
  check("历史窗口滑出后更早密码可用",
    slide.status === 200, errOf(slide));
  // 管理员当前密码回到 InitPass459!

  // 管理员重置成员为其当前密码被历史策略拒绝
  const resetReuse = await action("resetAccountPassword", {
    sessionToken: adminTok, id: memberAId, password: "MemberPass459!" });
  check("管理员重置为成员当前密码拒绝（历史防复用）",
    resetReuse.status >= 400 && errOf(resetReuse).includes("最近 2 次"),
    errOf(resetReuse));

  // 旧客户端保存不带 passwordPolicy：保留严格策略不被放宽
  const sOld = await getSettings(adminTok);
  delete sOld.passwordPolicy;
  const oldSave = await action("saveSettings",
    { sessionToken: adminTok, settings: sOld });
  const s2 = await getSettings(adminTok);
  check("旧客户端不带策略保存保留原值",
    oldSave.status === 200 && s2.passwordPolicy.minLength === 12
    && s2.passwordPolicy.historyCount === 2,
    errOf(oldSave) + JSON.stringify(s2.passwordPolicy));

  // 注册入口同策略（开启开放注册后弱口令拒、合规过）
  const sReg = await getSettings(adminTok);
  sReg.allowOpenRegistration = true;
  await action("saveSettings", { sessionToken: adminTok, settings: sReg });
  const weakReg = await action("register", {
    account: "13800138009", name: "注册成员",
    password: "Reg12345", confirmPassword: "Reg12345" });
  check("注册弱/短密码按策略拒绝",
    weakReg.status >= 400 && errOf(weakReg).includes("至少 12 位"),
    errOf(weakReg));
  const okReg = dataOf(await action("register", {
    account: "13800138009", name: "注册成员",
    password: "RegPass459!x", confirmPassword: "RegPass459!x" }));
  check("注册合规密码通过", okReg.ok === true, JSON.stringify(okReg));

  // 设置迁移包：60 项含策略，导入带有效期警告明示
  const bundle = dataOf(await action("exportSettingsBundle",
    { sessionToken: adminTok }));
  const bundleObj = JSON.parse(bundle.content);
  check("迁移包 60 项含密码策略",
    bundle.fieldCount === 60
    && bundleObj.settings.passwordPolicy?.minLength === 12,
    `${bundle.fieldCount}`);
  bundleObj.settings.passwordPolicy.expiryDays = 90;
  const imported = dataOf(await action("importSettingsBundle", {
    sessionToken: adminTok, content: JSON.stringify(bundleObj) }));
  check("导入带有效期策略警告明示且生效",
    (imported.warnings ?? []).some((w) => w.includes("密码策略")
      && w.includes("90 天")),
    JSON.stringify(imported.warnings ?? []));
  const s3 = await getSettings(adminTok);
  check("导入后有效期 90 天回读",
    s3.passwordPolicy.expiryDays === 90,
    JSON.stringify(s3.passwordPolicy));

  // 审计：保存设置/改密留痕且不含任何密码明文
  const audit = dataOf(await action("listAuditLogs",
    { sessionToken: adminTok, search: "", outcome: "all" }));
  const auditText = JSON.stringify(audit.items ?? []);
  check("审计含保存设置/修改本人密码且不含密码明文",
    auditText.includes("保存系统设置")
    && auditText.includes("修改本人密码")
    && !auditText.includes("AdminPass459")
    && !auditText.includes("MemberPass459")
    && !auditText.includes("InitPass459"),
    auditText.slice(0, 300));

  // ---- 迁移升级：模拟旧库（无 0073）重启自动迁移+回填 ----
  await stopServer();
  {
    const db = new Database(join(dataDir, "juzhong.db"));
    db.exec("ALTER TABLE accounts DROP COLUMN password_changed_at");
    db.exec("DROP TABLE password_history");
    db.exec("DELETE FROM __migrations WHERE name LIKE '0073%'");
    db.close();
  }
  await startServer();
  const adminLogin2 = await login("admin", "InitPass459!");
  check("旧库升级后管理员可登录", adminLogin2.ok === true,
    JSON.stringify(adminLogin2).slice(0, 200));
  const adminTok2 = adminLogin2.sessionToken;
  const members = dataOf(await action("listAccounts",
    { sessionToken: adminTok2 }));
  const memberA = (members.items ?? []).find((a) => a.id === memberAId);
  check("迁移回填上次设密时刻（按创建时间近似）",
    Boolean(memberA?.passwordChangedAt),
    JSON.stringify(memberA ?? {}));

  // ---- 有效期：设 30 天，成员甲/乙密码回拨 40 天 ----
  await savePolicy(adminTok2, { expiryDays: 30 });
  const aLogin2 = await login("13800138001", "MemberPass459!");
  const aTok2 = aLogin2.sessionToken;
  check("未过期时成员甲正常登录不强制改密",
    aLogin2.ok && aLogin2.user?.mustChangePassword === false,
    JSON.stringify(aLogin2.user ?? {}));
  await stopServer();
  {
    const db = new Database(join(dataDir, "juzhong.db"));
    const old = Date.now() - 40 * 86400000;
    db.query("UPDATE accounts SET password_changed_at = ? WHERE id IN (?, ?)")
      .run(old, memberAId, memberBId);
    db.close();
  }
  await startServer();
  // 已登录会话（成员甲旧令牌）下一次请求即被拦到改密
  const aSession = dataOf(await action("getSession",
    { sessionToken: aTok2 }));
  check("已登录会话密码过期后 getSession 明示须改密+过期标记",
    aSession.user?.mustChangePassword === true
    && aSession.user?.passwordExpired === true,
    JSON.stringify(aSession.user ?? {}));
  const aBlocked = await action("listConversations",
    { sessionToken: aTok2 });
  check("过期会话调工作台接口被拒并明示有效期",
    aBlocked.status >= 400 && errOf(aBlocked).includes("有效期"),
    errOf(aBlocked));
  const aFix = await action("changeAccountPassword", {
    sessionToken: aTok2, currentPassword: "MemberPass459!",
    newPassword: "MemberNew459!x", confirmPassword: "MemberNew459!x" });
  check("过期后改密放行", aFix.status === 200, errOf(aFix));
  const aAfter = await action("listConversations",
    { sessionToken: aTok2 });
  check("改密后工作台恢复可用", aAfter.status === 200,
    errOf(aAfter));
  // 成员乙登录即明示过期（初始密码+过期，过期文案优先）
  const bLogin = await login("13800138002", "BravoPass459!");
  check("过期成员登录响应 mustChange+passwordExpired",
    bLogin.ok && bLogin.user?.mustChangePassword === true
    && bLogin.user?.passwordExpired === true,
    JSON.stringify(bLogin.user ?? {}));
  const bFix = await action("changeAccountPassword", {
    sessionToken: bLogin.sessionToken,
    currentPassword: "BravoPass459!",
    newPassword: "BravoNew459!x", confirmPassword: "BravoNew459!x" });
  check("成员乙过期改密通过", bFix.status === 200, errOf(bFix));

  // 删成员连带删历史哈希（DB 直查）
  const adminLogin3 = await login("admin", "InitPass459!");
  const del = await action("deleteAccount",
    { sessionToken: adminLogin3.sessionToken, id: memberBId });
  check("移除成员乙通过", del.status === 200, errOf(del));
  await stopServer();
  {
    const db = new Database(join(dataDir, "juzhong.db"),
      { readonly: true });
    const hist = db.query(
      "SELECT COUNT(*) AS c FROM password_history WHERE account_id = ?")
      .get(memberBId);
    const histA = db.query(
      "SELECT COUNT(*) AS c FROM password_history WHERE account_id = ?")
      .get(memberAId);
    const mig = db.query(
      "SELECT COUNT(*) AS c FROM __migrations WHERE name LIKE '0073%'")
      .get();
    check("删成员历史哈希连带删除、他人历史保留、迁移已登记",
      hist.c === 0 && histA.c >= 1 && mig.c === 1,
      JSON.stringify({ hist, histA, mig }));
    db.close();
  }
} finally {
  await stopServer();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
