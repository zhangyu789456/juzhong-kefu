// v4.3.8 回归：双重认证真实落地（身份验证器 TOTP+恢复码）。
// 改前实测（v4.3.7 本地服务）：管理员调
// setTwoFactorEnabled(true) 回 ok:false「双重认证登录验证
// 尚未开通，开关保持关闭」、beginTwoFactorSetup 400 未知
// 接口，状态存全局设置不分账号，密码泄露即可直接登录。
// 现按账号绑定验证器，开启后三条登录路径第一步只签发
// 二步挑战，输验证器码/恢复码才发会话。
// 运行前先 build。
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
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
check("package.json 版本 4.3.8", JSON.parse(read("package.json")).version === "4.3.8");
check("update-core CURRENT_VERSION 4.3.8",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.3.8"'));
const site = read("website/index.html");
check("官网 v4.3.8 与 v4.3<em>.8</em> 且无旧版",
  site.includes("v4.3.8") && site.includes("v4.3<em>.8</em>")
  && !site.includes("v4.3.7"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.3.8、迁移至 0056",
  readme.includes("当前版本：**v4.3.8**")
  && readme.includes("## v4.3.8 发布说明")
  && readme.includes("0056_two_factor_totp.sql")
  && readme.includes("drizzle/0001–0056"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.3.8",
  actions.indexOf('version: "4.3.8"') > 0
  && actions.indexOf('version: "4.3.8"') < actions.indexOf('version: "4.3.7"'));
check("AGENTS.md v4.3.8 口径行",
  read("AGENTS.md").includes("（v4.3.8）：双重认证唯一口径"));
check("迁移 0056 双份同步",
  existsSync(join(root, "drizzle/0056_two_factor_totp.sql"))
  && existsSync(join(root, "migrations/0056_two_factor_totp.sql"))
  && read("drizzle/0056_two_factor_totp.sql")
    === read("migrations/0056_two_factor_totp.sql"));
check("双重认证六接口与三条登录路径共用 finishLogin 分流",
  ["beginTwoFactorSetup", "confirmTwoFactorSetup", "setTwoFactorEnabled",
    "regenerateTwoFactorRecoveryCodes", "resetAccountTwoFactor",
    "verifyTwoFactorLogin"].every((n) => actions.includes(`${n}: defineAction`))
  && (actions.match(/return finishLogin\(ctx/g) ?? []).length >= 4
  && actions.includes("totpLastCounter"));
const runner = read("server/src/runner.ts");
check("双重认证进审计清单与 auth 限流",
  runner.includes('confirmTwoFactorSetup: "开启双重认证"')
  && runner.includes('resetAccountTwoFactor: "重置成员双重认证"')
  && runner.includes('"verifyTwoFactorLogin"'));
const app = read("client/src/App.tsx");
check("前端登录二步/账号安全绑定/成员徽标重置",
  app.includes("verifyTwoFactorLogin")
  && app.includes("beginTwoFactorSetup")
  && app.includes("保存恢复码")
  && app.includes("双重认证已开启")
  && app.includes("重置双重认证")
  && !app.includes("登录二次验证尚未开通"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 独立 TOTP 实现（RFC 6238，与服务端互验）----
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function base32Decode(text) {
  let bits = 0, value = 0; const out = [];
  for (const ch of text.toUpperCase().replace(/[^A-Z2-7]/g, "")) {
    value = (value << 5) | B32.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
function totpAt(secret, counter) {
  const msg = Buffer.alloc(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) { msg[i] = c & 255; c = Math.floor(c / 256); }
  const sig = createHmac("sha1", base32Decode(secret)).update(msg).digest();
  const off = sig[sig.length - 1] & 15;
  const bin = ((sig[off] & 127) << 24) | (sig[off + 1] << 16)
    | (sig[off + 2] << 8) | sig[off + 3];
  return String(bin % 1000000).padStart(6, "0");
}
const nowCounter = () => Math.floor(Date.now() / 1000 / 30);
const codeAt = (secret, delta = 0) => totpAt(secret, nowCounter() + delta);
function wrongCode(secret) {
  const valid = new Set([-1, 0, 1].map((d) => codeAt(secret, d)));
  for (const cand of ["000000", "111111", "222222", "333333", "444444",
    "555555", "666666", "777777", "888888", "999999", "123456"]) {
    if (!valid.has(cand)) return cand;
  }
  return "000001";
}

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v438-"));
const port = 44138 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
  }
  return l.sessionToken;
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass438!",
      // 本脚本 1 分钟内连跑数十次登录/二步校验，放宽 auth
      // 限流桶（生产默认 30/分/IP 不变，限流接线静态断言覆盖）
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.3.8", health?.version === "4.3.8", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass438!", "NewPass438!");
  const S = { sessionToken: admin };
  await action("createAccount", { ...S, account: "a438@example.com",
    name: "客服甲438", role: "agent", password: "AgentInit438!" });
  await action("createAccount", { ...S, account: "b438@example.com",
    name: "客服乙438", role: "agent", password: "AgentInit438!" });
  const tokA = await loginAs("a438@example.com", "AgentInit438!", "AgentPass438!");
  const tokB = await loginAs("b438@example.com", "AgentInit438!", "AgentPass438!");
  const A = { sessionToken: tokA }, B = { sessionToken: tokB };

  // 基线：未开启、直接开启被拒并指明绑定路径、未登录无入口
  const setA0 = dataOf(await action("getSettings", A)).settings;
  check("甲初始双重认证关闭、恢复码 0",
    setA0.twoFactorEnabled === false && setA0.twoFactorRecoveryRemaining === 0);
  const direct = dataOf(await action("setTwoFactorEnabled",
    { ...A, enabled: true, currentPassword: "AgentPass438!" }));
  check("直接开启被拒并指明绑定流程",
    direct.ok === false && direct.twoFactorEnabled === false
    && direct.message.includes("绑定身份验证器"), JSON.stringify(direct));
  const anon = await action("beginTwoFactorSetup",
    { sessionToken: "", currentPassword: "x" });
  check("未登录不能开始绑定", anon.status >= 400, JSON.stringify(anon.body));

  // 绑定：错密码拒绝、待确认不影响登录、错码不生效
  const badPw = await action("beginTwoFactorSetup",
    { ...A, currentPassword: "WrongPass438!" });
  check("绑定先验当前密码", badPw.status >= 400, JSON.stringify(badPw.body));
  const begin = dataOf(await action("beginTwoFactorSetup",
    { ...A, currentPassword: "AgentPass438!" }));
  check("绑定回密钥与 otpauth 链接",
    /^[A-Z2-7]{32}$/.test(begin.secret ?? "")
    && begin.otpauthUrl?.startsWith("otpauth://totp/")
    && begin.otpauthUrl.includes(begin.secret), JSON.stringify(begin).slice(0, 160));
  const secretA = begin.secret;
  const pendingLogin = dataOf(await action("login",
    { account: "a438@example.com", password: "AgentPass438!" }));
  check("待确认期间登录不受影响",
    pendingLogin.ok === true && Boolean(pendingLogin.sessionToken)
    && pendingLogin.needsTwoFactor === false);
  const badConfirm = await action("confirmTwoFactorSetup",
    { ...A, code: wrongCode(secretA) });
  check("确认错码不生效", badConfirm.status >= 400
    && dataOf(await action("getSettings", A)).settings.twoFactorEnabled === false);
  const confirm = dataOf(await action("confirmTwoFactorSetup",
    { ...A, code: codeAt(secretA) }));
  check("确认开启回 8 个恢复码",
    confirm.ok === true && confirm.twoFactorEnabled === true
    && confirm.recoveryCodes?.length === 8
    && new Set(confirm.recoveryCodes).size === 8
    && confirm.recoveryCodes.every((c) => /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(c)),
    JSON.stringify(confirm).slice(0, 200));
  const recoveryA = confirm.recoveryCodes;
  const kicked = dataOf(await action("getSession",
    { sessionToken: pendingLogin.sessionToken }));
  check("开启后其他设备会话失效、本会话保留",
    !kicked.user
    && Boolean(dataOf(await action("getSession", A)).user));
  const setA1 = dataOf(await action("getSettings", A)).settings;
  const setB1 = dataOf(await action("getSettings", B)).settings;
  const setAdmin1 = dataOf(await action("getSettings", S)).settings;
  check("状态按账号隔离（甲开、乙与管理员关）",
    setA1.twoFactorEnabled === true && setA1.twoFactorRecoveryRemaining === 8
    && setB1.twoFactorEnabled === false && setAdmin1.twoFactorEnabled === false);
  const members = dataOf(await action("listAccounts", S)).items ?? [];
  check("成员列表徽标口径（甲开乙关）",
    members.find((m) => m.username === "a438@example.com")?.twoFactorEnabled === true
    && members.find((m) => m.username === "b438@example.com")?.twoFactorEnabled === false);
  const again = await action("beginTwoFactorSetup",
    { ...A, currentPassword: "AgentPass438!" });
  check("已开启不能重复绑定", again.status >= 400);

  // 落库形态：密钥密文、恢复码哈希
  const db = new Database(join(work, "data", "juzhong.db"), { readonly: true });
  const rowA = db.query(
    "SELECT id, totp_secret, totp_enabled_at FROM accounts WHERE username = ?")
    .get("a438@example.com");
  check("验证器密钥加密落库不含明文",
    rowA.totp_secret.startsWith("enc:v1:") && !rowA.totp_secret.includes(secretA)
    && rowA.totp_enabled_at > 0);
  const recRows = db.query(
    "SELECT code_hash, used_at FROM account_recovery_codes WHERE account_id = ?")
    .all(rowA.id);
  check("恢复码只存哈希",
    recRows.length === 8
    && recRows.every((r) => /^[0-9a-f]{64}$/.test(r.code_hash)
      && !recoveryA.some((c) => r.code_hash.includes(c.replace(/-/g, "")))));

  // 二步登录：第一步只回挑战、错码可重试、防重放
  const step1 = dataOf(await action("login",
    { account: "a438@example.com", password: "AgentPass438!" }));
  check("开启后密码登录只回二步挑战不发会话",
    step1.ok === false && step1.needsTwoFactor === true
    && Boolean(step1.twoFactorChallenge) && !step1.sessionToken && !step1.user);
  const wrongTry = dataOf(await action("verifyTwoFactorLogin",
    { challengeToken: step1.twoFactorChallenge, code: wrongCode(secretA) }));
  check("二步错码可重试",
    wrongTry.ok === false && wrongTry.needsTwoFactor === true
    && wrongTry.twoFactorChallenge === step1.twoFactorChallenge);
  const replayTry = dataOf(await action("verifyTwoFactorLogin",
    { challengeToken: step1.twoFactorChallenge, code: codeAt(secretA) }));
  check("确认时用过的验证码重放被拒并明示",
    replayTry.ok === false && replayTry.message.includes("已使用过"),
    JSON.stringify(replayTry));
  const nextCode = codeAt(secretA, 1);
  const step2 = dataOf(await action("verifyTwoFactorLogin",
    { challengeToken: step1.twoFactorChallenge, code: nextCode }));
  check("二步输对发会话",
    step2.ok === true && Boolean(step2.sessionToken)
    && step2.user?.username === "a438@example.com"
    && step2.user?.twoFactorEnabled === true, JSON.stringify(step2).slice(0, 200));
  const challengeReuse = dataOf(await action("verifyTwoFactorLogin",
    { challengeToken: step1.twoFactorChallenge, code: nextCode }));
  check("挑战用过即作废", challengeReuse.ok === false && !challengeReuse.sessionToken);

  // 恢复码登录：一次性、剩余数递减
  const recLogin1 = dataOf(await action("login",
    { account: "a438@example.com", password: "AgentPass438!" }));
  const recOk = dataOf(await action("verifyTwoFactorLogin",
    { challengeToken: recLogin1.twoFactorChallenge, code: recoveryA[0].toLowerCase() }));
  check("恢复码可登录（大小写不敏感）",
    recOk.ok === true && Boolean(recOk.sessionToken));
  const recLogin2 = dataOf(await action("login",
    { account: "a438@example.com", password: "AgentPass438!" }));
  const recReuse = dataOf(await action("verifyTwoFactorLogin",
    { challengeToken: recLogin2.twoFactorChallenge, code: recoveryA[0] }));
  check("恢复码只能用一次",
    recReuse.ok === false && recReuse.needsTwoFactor === true);
  check("恢复码剩余 7",
    dataOf(await action("getSettings", A)).settings.twoFactorRecoveryRemaining === 7);

  // 恢复码重生：旧码作废、新码可用
  const regen = dataOf(await action("regenerateTwoFactorRecoveryCodes",
    { ...A, currentPassword: "AgentPass438!", code: recoveryA[1] }));
  check("恢复码整批重生",
    regen.ok === true && regen.recoveryCodes?.length === 8
    && !regen.recoveryCodes.includes(recoveryA[2]));
  const oldRecLogin = dataOf(await action("login",
    { account: "a438@example.com", password: "AgentPass438!" }));
  const oldRec = dataOf(await action("verifyTwoFactorLogin",
    { challengeToken: oldRecLogin.twoFactorChallenge, code: recoveryA[2] }));
  check("重生后旧恢复码作废", oldRec.ok === false);
  const newRec = dataOf(await action("verifyTwoFactorLogin",
    { challengeToken: oldRecLogin.twoFactorChallenge, code: regen.recoveryCodes[0] }));
  check("新恢复码可用", newRec.ok === true && Boolean(newRec.sessionToken));

  // 关闭：须密码+码，关后直登
  const offNoCode = await action("setTwoFactorEnabled",
    { ...A, enabled: false, currentPassword: "AgentPass438!", code: "" });
  check("关闭缺验证码被拒", offNoCode.status >= 400);
  const offBadPw = await action("setTwoFactorEnabled",
    { ...A, enabled: false, currentPassword: "WrongPass438!", code: regen.recoveryCodes[1] });
  check("关闭错密码被拒", offBadPw.status >= 400);
  const off = dataOf(await action("setTwoFactorEnabled",
    { ...A, enabled: false, currentPassword: "AgentPass438!", code: regen.recoveryCodes[1] }));
  check("密码+恢复码关闭成功",
    off.ok === true && off.twoFactorEnabled === false);
  const directAgain = dataOf(await action("login",
    { account: "a438@example.com", password: "AgentPass438!" }));
  check("关闭后密码直登、恢复码清零",
    directAgain.ok === true && directAgain.needsTwoFactor === false
    && dataOf(await action("getSettings", A)).settings.twoFactorRecoveryRemaining === 0);

  // 重新开启后管理员重置：权限边界
  const begin2 = dataOf(await action("beginTwoFactorSetup",
    { ...A, currentPassword: "AgentPass438!" }));
  await action("confirmTwoFactorSetup", { ...A, code: codeAt(begin2.secret) });
  const idA = members.find((m) => m.username === "a438@example.com").id;
  const agentReset = await action("resetAccountTwoFactor", { ...B, id: idA });
  check("普通客服不能重置他人双重认证", agentReset.status >= 400);
  const adminSelf = dataOf(await action("listAccounts", S)).items
    .find((m) => m.username === "admin");
  const selfReset = await action("resetAccountTwoFactor", { ...S, id: adminSelf.id });
  check("管理员不能自助重置自己", selfReset.status >= 400);
  const adminReset = dataOf(await action("resetAccountTwoFactor", { ...S, id: idA }));
  check("管理员重置成功", adminReset.ok === true);
  check("重置后甲会话失效、密码直登",
    !dataOf(await action("getSession", A)).user
    && dataOf(await action("login",
      { account: "a438@example.com", password: "AgentPass438!" })).ok === true);

  // 乙开启后二步爆破：5 次挑战作废+账号锁定，管理员重置解锁
  const beginB = dataOf(await action("beginTwoFactorSetup",
    { ...B, currentPassword: "AgentPass438!" }));
  await action("confirmTwoFactorSetup", { ...B, code: codeAt(beginB.secret) });
  const brute1 = dataOf(await action("login",
    { account: "b438@example.com", password: "AgentPass438!" }));
  let lastTry = null;
  for (let i = 0; i < 5; i++) {
    lastTry = dataOf(await action("verifyTwoFactorLogin",
      { challengeToken: brute1.twoFactorChallenge, code: wrongCode(beginB.secret) }));
  }
  check("二步输错 5 次挑战作废",
    lastTry.ok === false && lastTry.needsTwoFactor === false
    && !lastTry.twoFactorChallenge, JSON.stringify(lastTry));
  const afterDead = dataOf(await action("verifyTwoFactorLogin",
    { challengeToken: brute1.twoFactorChallenge, code: codeAt(beginB.secret, 1) }));
  check("作废挑战输对也不放行", afterDead.ok === false && !afterDead.sessionToken);
  const lockedLogin = dataOf(await action("login",
    { account: "b438@example.com", password: "AgentPass438!" }));
  check("二步输错计入账号锁定",
    lockedLogin.ok === false && lockedLogin.message.includes("锁定"),
    JSON.stringify(lockedLogin));
  const idB = members.find((m) => m.username === "b438@example.com").id;
  await action("resetAccountTwoFactor", { ...S, id: idB });
  const unlocked = dataOf(await action("login",
    { account: "b438@example.com", password: "AgentPass438!" }));
  check("管理员重置清锁定可直登", unlocked.ok === true && Boolean(unlocked.sessionToken));

  // 待确认过期
  const tokB2 = unlocked.sessionToken;
  const beginB2 = dataOf(await action("beginTwoFactorSetup",
    { sessionToken: tokB2, currentPassword: "AgentPass438!" }));
  const dbw = new Database(join(work, "data", "juzhong.db"));
  dbw.query("UPDATE accounts SET totp_pending_expires_at = ? WHERE username = ?")
    .run(Date.now() - 1000, "b438@example.com");
  dbw.close();
  const expiredConfirm = await action("confirmTwoFactorSetup",
    { sessionToken: tokB2, code: codeAt(beginB2.secret) });
  check("待确认过期确认被拒", expiredConfirm.status >= 400
    && JSON.stringify(expiredConfirm.body).includes("过期"));

  // 访客隔离与伪造挑战
  const visitor = dataOf(await action("visitorStart", { visitorName: "访客438" }));
  const sent = await action("visitorSend", { conversationId: visitor.id,
    visitorToken: visitor.visitorToken, body: "双重认证不影响访客438" });
  check("访客链路不受影响", sent.status === 200, JSON.stringify(sent.body).slice(0, 160));
  const bogus = dataOf(await action("verifyTwoFactorLogin",
    { challengeToken: "bogus-challenge-438", code: "123456" }));
  check("伪造挑战泛化拒绝", bogus.ok === false && !bogus.sessionToken);

  // 审计：有记录、无密钥与恢复码
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "双重认证", outcome: "all" }));
  const auditText = JSON.stringify(audit);
  check("双重认证操作进审计且不记密钥恢复码",
    (audit.items?.length ?? 0) >= 5
    && auditText.includes("开启双重认证")
    && auditText.includes("重置成员双重认证")
    && !auditText.includes(secretA)
    && !auditText.includes(recoveryA[3])
    && !auditText.includes(beginB.secret),
    auditText.slice(0, 300));

  // 移除成员连带清理恢复码/挑战
  await action("createAccount", { ...S, account: "c438@example.com",
    name: "客服丙438", role: "agent", password: "AgentInit438!" });
  const tokC = await loginAs("c438@example.com", "AgentInit438!", "AgentPass438!");
  const beginC = dataOf(await action("beginTwoFactorSetup",
    { sessionToken: tokC, currentPassword: "AgentPass438!" }));
  await action("confirmTwoFactorSetup",
    { sessionToken: tokC, code: codeAt(beginC.secret) });
  const idC = dataOf(await action("listAccounts", S)).items
    .find((m) => m.username === "c438@example.com").id;
  await action("login", { account: "c438@example.com", password: "AgentPass438!" });
  await action("deleteAccount", { ...S, id: idC });
  const orphan = db.query(
    `SELECT (SELECT COUNT(*) FROM account_recovery_codes WHERE account_id = ?) AS rec,
            (SELECT COUNT(*) FROM two_factor_challenges WHERE account_id = ?) AS chal`)
    .get(idC, idC);
  check("移除成员连带删恢复码与挑战", orphan.rec === 0 && orphan.chal === 0,
    JSON.stringify(orphan));
  db.close();
} finally {
  if (proc) proc.kill("SIGTERM");
}
console.log(`\nv438: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
