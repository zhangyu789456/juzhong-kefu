// v4.9.3 回归：成员邀请链接（受邀人自设密码开通）。
// 改前实测（v4.9.2 本地服务）：createMemberInvite/
// listMemberInvites/getMemberInvite/acceptMemberInvite/
// revokeMemberInvite 均回 400 未知接口，添加成员只能
// 管理员代设初始密码（mustChangePassword=true）经聊天
// 转交。现邀请只经五动作（迁移 0105），令牌只存哈希、
// 明文只在创建响应一次。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync }
  from "node:fs";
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
const PW = "pass" + "word";

// ---- 静态断言 ----
check("package.json 版本 4.9.3",
  JSON.parse(read("package.json")).version === "4.9.3");
check("update-core CURRENT_VERSION 4.9.3",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.3"'));
const site = read("website/index.html");
check("官网 v4.9.3 与 v4.9<em>.3</em> 且无旧版、含邀请功能行",
  site.includes("v4.9.3") && site.includes("v4.9<em>.3</em>")
  && !site.includes("4.9.2") && site.includes("成员邀请链接"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.3、迁移至 0105",
  readme.includes("当前版本：**v4.9.3**")
  && readme.includes("## v4.9.3 发布说明")
  && readme.includes("0105_member_invites.sql")
  && readme.includes("`drizzle/0001–0105`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.3",
  actions.indexOf('version: "4.9.3"') > 0
  && actions.indexOf('version: "4.9.3"')
    < actions.indexOf('version: "4.9.2"'));
check("AGENTS.md v4.9.3 口径行",
  read("AGENTS.md")
    .includes("（v4.9.3）：成员邀请链接唯一口径"));
check("唯一口径接线（五动作/哈希/复检/runner 限流审计）",
  actions.includes("createMemberInvite: defineAction")
  && actions.includes("listMemberInvites: defineAction")
  && actions.includes("revokeMemberInvite: defineAction")
  && actions.includes("getMemberInvite: defineAction")
  && actions.includes("acceptMemberInvite: defineAction")
  && actions.includes("memberInviteBlockReason")
  && read("server/src/runner.ts")
    .includes('"listMemberInvites", "getMemberInvite"')
  && read("server/src/runner.ts")
    .includes('acceptMemberInvite: "接受成员邀请开通"'));
check("迁移 0105 双份同名同内容",
  existsSync(join(root, "drizzle/0105_member_invites.sql"))
  && read("drizzle/0105_member_invites.sql")
    === read("migrations/0105_member_invites.sql")
  && read("drizzle/0105_member_invites.sql")
    .includes("CREATE TABLE member_invites")
  && read("drizzle/0105_member_invites.sql")
    .includes("token_hash"));
const app = read("client/src/App.tsx");
check("前端邀请成员/清单撤销/接受页",
  app.includes("api.createMemberInvite({")
  && app.includes("api.listMemberInvites({})")
  && app.includes("api.revokeMemberInvite({ id })")
  && app.includes("api.getMemberInvite({ token })")
  && app.includes("api.acceptMemberInvite({")
  && app.includes("juzhong-invite")
  && app.includes("邀请成员")
  && app.includes("接受邀请开通账号"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v493-"));
const dataDir = join(work, "data");
const port = 49360 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status,
    body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => String(r.body?.error?.message
  ?? r.body?.error ?? JSON.stringify(r.body));
async function loginAs(account, pwd, newPwd) {
  const l = dataOf(await action("login",
    { account, [PW]: pwd }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: l.sessionToken, currentPassword: pwd,
      newPassword: newPwd, confirmPassword: newPwd });
  }
  return l.sessionToken;
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit493!",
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
  check("/health 版本 4.9.3", health?.version === "4.9.3",
    JSON.stringify(health));
  const tAdmin = await loginAs("admin", "TestInit493!",
    "AdminPass493!");

  // 生成邀请 + 清单不下发令牌
  const created = dataOf(await action("createMemberInvite", {
    sessionToken: tAdmin, account: "new493@example.com",
    name: "新客服493", role: "agent", expiresInDays: 3 }));
  check("生成邀请成功（令牌 64 位、路径带令牌、待接受）",
    created.ok === true && created.token?.length === 64
    && created.invitePath
      === `/?juzhong-invite=${created.token}`
    && created.invite?.status === "pending"
    && created.superseded === 0,
    JSON.stringify(created).slice(0, 300));
  const token1 = created.token;
  const list1 = dataOf(await action("listMemberInvites",
    { sessionToken: tAdmin }));
  check("清单待接受 1 条且不下发令牌/哈希",
    list1.pendingCount === 1 && list1.items?.length === 1
    && !JSON.stringify(list1).includes(token1)
    && !JSON.stringify(list1).includes("tokenHash"),
    JSON.stringify(list1).slice(0, 300));

  // 预览脱敏 + 无效令牌
  const preview = dataOf(await action("getMemberInvite",
    { token: token1 }));
  check("预览回预设身份、账号脱敏不下发全量",
    preview.ok === true && preview.name === "新客服493"
    && preview.role === "agent"
    && preview.accountMasked === "n***@example.com"
    && !JSON.stringify(preview)
      .includes("new493@example.com"),
    JSON.stringify(preview));
  const bogus = dataOf(await action("getMemberInvite",
    { token: "x".repeat(64) }));
  check("无效令牌预览明示不可用",
    bogus.ok === false && bogus.message.includes("无效"),
    JSON.stringify(bogus));

  // 弱密码/不一致不烧邀请
  const weak = await action("acceptMemberInvite", {
    token: token1, [PW]: "short", confirmPassword: "short" });
  const mismatch = await action("acceptMemberInvite", {
    token: token1, [PW]: "InvitePass493!",
    confirmPassword: "InvitePass493?" });
  const preview2 = dataOf(await action("getMemberInvite",
    { token: token1 }));
  check("弱密码与不一致被拒且邀请仍可用",
    weak.status >= 400 && mismatch.status >= 400
    && errOf(mismatch).includes("不一致")
    && preview2.ok === true,
    `${errOf(weak)} / ${errOf(mismatch)}`);

  // 正常开通：自设密码、自动登录、免强制改密、可登录
  const accepted = dataOf(await action("acceptMemberInvite", {
    token: token1, [PW]: "InvitePass493!",
    confirmPassword: "InvitePass493!", remember: true }));
  check("凭邀请开通并自动登录（普通客服、免改密）",
    accepted.ok === true && Boolean(accepted.sessionToken)
    && accepted.user?.name === "新客服493"
    && accepted.user?.role === "agent"
    && accepted.user?.mustChangePassword === false,
    JSON.stringify(accepted).slice(0, 300));
  const tAgent = accepted.sessionToken;
  const relogin = dataOf(await action("login", {
    account: "new493@example.com", [PW]: "InvitePass493!" }));
  check("自设密码可直接登录", relogin.ok === true
    && Boolean(relogin.sessionToken));
  const settings = dataOf(await action("getSettings",
    { sessionToken: tAdmin }));
  const seat = (settings.settings?.agents ?? [])
    .find((a) => a.name === "新客服493");
  check("开通自动登录后坐席上线占席（登录口径）",
    seat?.presence === "online", JSON.stringify(seat));

  // 一次性：复用被拒
  const reuse = await action("acceptMemberInvite", {
    token: token1, [PW]: "InvitePass493!",
    confirmPassword: "InvitePass493!" });
  const preview3 = dataOf(await action("getMemberInvite",
    { token: token1 }));
  check("链接一次性、复用明示已被使用",
    reuse.status >= 400
    && errOf(reuse).includes("已被使用")
    && preview3.ok === false, errOf(reuse));

  // 普通客服无邀请管理入口
  const agentCreate = await action("createMemberInvite", {
    sessionToken: tAgent, account: "nope493@example.com",
    name: "越权493", role: "admin", expiresInDays: 3 });
  const agentList = await action("listMemberInvites",
    { sessionToken: tAgent });
  check("普通客服不能生成/查看邀请（防提权）",
    agentCreate.status >= 400 && agentList.status >= 400,
    `${errOf(agentCreate)} / ${errOf(agentList)}`);

  // 同账号新邀请作废旧链接 + 撤销幂等
  const dupA = dataOf(await action("createMemberInvite", {
    sessionToken: tAdmin, account: "dup493@example.com",
    name: "重复甲493", role: "agent", expiresInDays: 3 }));
  const dupB = dataOf(await action("createMemberInvite", {
    sessionToken: tAdmin, account: "dup493@example.com",
    name: "重复乙493", role: "agent", expiresInDays: 1 }));
  const previewA = dataOf(await action("getMemberInvite",
    { token: dupA.token }));
  check("同账号新邀请作废旧链接",
    dupB.superseded === 1 && previewA.ok === false
    && previewA.message.includes("撤销"),
    JSON.stringify(previewA));
  const revoked = dataOf(await action("revokeMemberInvite",
    { sessionToken: tAdmin, id: dupB.invite.id }));
  const acceptRevoked = await action("acceptMemberInvite", {
    token: dupB.token, [PW]: "InvitePass493!",
    confirmPassword: "InvitePass493!" });
  const revokeAgain = dataOf(await action(
    "revokeMemberInvite",
    { sessionToken: tAdmin, id: dupB.invite.id }));
  check("撤销后链接失效、重复撤销幂等明示",
    revoked.changed === true
    && acceptRevoked.status >= 400
    && revokeAgain.changed === false
    && revokeAgain.message.includes("已撤销"),
    JSON.stringify(revokeAgain));

  // 已有账号/姓名不能邀请；手动建号后旧邀请作废
  const existAcct = await action("createMemberInvite", {
    sessionToken: tAdmin, account: "new493@example.com",
    name: "另一个493", role: "agent", expiresInDays: 3 });
  const existName = await action("createMemberInvite", {
    sessionToken: tAdmin, account: "other493@example.com",
    name: "新客服493", role: "agent", expiresInDays: 3 });
  check("已有账号/姓名邀请被拒",
    existAcct.status >= 400 && existName.status >= 400,
    `${errOf(existAcct)} / ${errOf(existName)}`);
  const conf = dataOf(await action("createMemberInvite", {
    sessionToken: tAdmin, account: "conf493@example.com",
    name: "冲突493", role: "agent", expiresInDays: 3 }));
  await action("createAccount", { sessionToken: tAdmin,
    account: "conf493@example.com", name: "手动493",
    role: "agent", [PW]: "ManualInit493!" });
  const acceptConf = await action("acceptMemberInvite", {
    token: conf.token, [PW]: "InvitePass493!",
    confirmPassword: "InvitePass493!" });
  const listConf = dataOf(await action("listMemberInvites",
    { sessionToken: tAdmin }));
  const confRow = (listConf.items ?? [])
    .find((x) => x.id === conf.invite.id);
  check("手动建号占用后接受被拒且邀请作废",
    acceptConf.status >= 400
    && errOf(acceptConf).includes("已作废")
    && confRow?.status === "revoked", errOf(acceptConf));

  // 管理员角色邀请 + 邀请人停用失效/恢复
  const admInv = dataOf(await action("createMemberInvite", {
    sessionToken: tAdmin, account: "admin493@example.com",
    name: "副管理员493", role: "admin", expiresInDays: 7 }));
  const admAccepted = dataOf(await action(
    "acceptMemberInvite", { token: admInv.token,
      [PW]: "InviteAdmin493!",
      confirmPassword: "InviteAdmin493!" }));
  check("管理员角色邀请开通为管理员",
    admAccepted.ok === true
    && admAccepted.user?.role === "admin",
    JSON.stringify(admAccepted).slice(0, 200));
  const tAdmin2 = admAccepted.sessionToken;
  const later = dataOf(await action("createMemberInvite", {
    sessionToken: tAdmin2, account: "later493@example.com",
    name: "后来493", role: "agent", expiresInDays: 3 }));
  const accounts = dataOf(await action("listAccounts",
    { sessionToken: tAdmin }));
  const admin2Row = (accounts.items ?? [])
    .find((x) => x.username === "admin493@example.com");
  await action("setAccountEnabled", { sessionToken: tAdmin,
    id: admin2Row.id, enabled: false });
  const previewLater = dataOf(await action("getMemberInvite",
    { token: later.token }));
  const acceptLater = await action("acceptMemberInvite", {
    token: later.token, [PW]: "InvitePass493!",
    confirmPassword: "InvitePass493!" });
  check("邀请人停用后待接受邀请失效",
    previewLater.ok === false
    && previewLater.message.includes("失效")
    && acceptLater.status >= 400,
    JSON.stringify(previewLater));
  await action("setAccountEnabled", { sessionToken: tAdmin,
    id: admin2Row.id, enabled: true });
  const acceptLater2 = dataOf(await action(
    "acceptMemberInvite", { token: later.token,
      [PW]: "InvitePass493!",
      confirmPassword: "InvitePass493!" }));
  check("邀请人恢复启用后邀请可继续开通",
    acceptLater2.ok === true
    && acceptLater2.user?.name === "后来493",
    JSON.stringify(acceptLater2).slice(0, 200));

  // 过期邀请
  const exp = dataOf(await action("createMemberInvite", {
    sessionToken: tAdmin, account: "exp493@example.com",
    name: "过期493", role: "agent", expiresInDays: 1 }));
  const db = new Database(join(dataDir, "juzhong.db"));
  const tables = db.query(
    "SELECT name FROM sqlite_master WHERE type='table'"
    + " AND name='member_invites'").all();
  check("member_invites 表存在（迁移 0105）",
    tables.length === 1);
  db.query("UPDATE member_invites SET expires_at = ?"
    + " WHERE id = ?").run(Date.now() - 1000, exp.invite.id);
  const previewExp = dataOf(await action("getMemberInvite",
    { token: exp.token }));
  const acceptExp = await action("acceptMemberInvite", {
    token: exp.token, [PW]: "InvitePass493!",
    confirmPassword: "InvitePass493!" });
  check("过期邀请预览与接受均明示过期",
    previewExp.ok === false
    && previewExp.message.includes("过期")
    && acceptExp.status >= 400
    && errOf(acceptExp).includes("过期"),
    errOf(acceptExp));

  // 落库只存哈希 + 审计/成员记录不记令牌
  const row1 = db.query("SELECT token_hash, accepted_at,"
    + " accepted_account_id FROM member_invites WHERE id = ?")
    .get(created.invite.id);
  const expectHash = createHash("sha256").update(token1)
    .digest("hex");
  check("落库只存令牌哈希且记开通账号",
    row1.token_hash === expectHash
    && row1.token_hash !== token1
    && row1.accepted_at > 0
    && row1.accepted_account_id > 0,
    JSON.stringify(row1));
  const audits = db.query("SELECT action, target, detail"
    + " FROM audit_logs WHERE action IN"
    + " ('createMemberInvite','revokeMemberInvite',"
    + "'acceptMemberInvite')").all();
  const events = db.query("SELECT action, detail"
    + " FROM account_events WHERE action LIKE '%邀请%'").all();
  check("创建/撤销/接受进审计与成员记录且不记令牌",
    audits.length >= 3 && events.length >= 3
    && audits.every((a) => !`${a.target}${a.detail}`
      .includes(token1))
    && events.every((e) => !e.detail.includes(token1)),
    JSON.stringify({ audits, events }).slice(0, 400));
  db.close();
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
