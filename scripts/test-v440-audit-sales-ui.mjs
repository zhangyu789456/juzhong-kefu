// v4.4.0 回归：访客会员身份签名验证（防冒充 VIP）。
// 改前实测（v4.3.9 本地服务）：真实客户授钻石卡后，陌生
// 访客同名同会员标识同联系方式无凭证 visitorStart 成功，
// 列表两条会话同挂 memberLevel=3，getVisitorConfig/设置
// 无身份验证字段。现管理员开启验证后带会员标识建会话须
// 商家服务端 HMAC 签名，未验证不继承等级。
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
check("package.json 版本 4.4.0", JSON.parse(read("package.json")).version === "4.4.0");
check("update-core CURRENT_VERSION 4.4.0",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.4.0"'));
const site = read("website/index.html");
check("官网 v4.4.0 与 v4.4<em>.0</em> 且无旧版、含身份签名说明",
  site.includes("v4.4.0") && site.includes("v4.4<em>.0</em>")
  && !site.includes("v4.3.9") && site.includes("访客会员身份签名验证"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.4.0、迁移至 0057",
  readme.includes("当前版本：**v4.4.0**")
  && readme.includes("## v4.4.0 发布说明")
  && readme.includes("drizzle/0001–0057"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.4.0",
  actions.indexOf('version: "4.4.0"') > 0
  && actions.indexOf('version: "4.4.0"') < actions.indexOf('version: "4.3.9"'));
check("AGENTS.md v4.4.0 口径行",
  read("AGENTS.md").includes("（v4.4.0）：访客会员身份签名验证唯一口径"));
check("迁移 0057 双份同步",
  existsSync(join(root, "drizzle/0057_visitor_identity_verified.sql"))
  && existsSync(join(root, "migrations/0057_visitor_identity_verified.sql"))
  && read("drizzle/0057_visitor_identity_verified.sql")
    === read("migrations/0057_visitor_identity_verified.sql"));
check("服务端签名校验与等级门控接线",
  actions.includes("function verifyVisitorIdentity")
  && actions.includes("juzhong-identity-v1")
  && actions.includes("function effectiveMemberLevel")
  && actions.includes("identityVerificationEnabled: z.boolean().default(false)"));
const app = read("client/src/App.tsx");
check("前端设置开关+访客窗隐藏手填+徽标已验证",
  app.includes("访客会员身份签名验证（默认关闭）")
  && app.includes("!cfg.identityVerificationEnabled")
  && app.includes("✓已验证")
  && app.includes("身份未验证"));
check("embed SDK 身份签名参数",
  read("server/src/embed.ts").includes("data-identity-signature")
  && read("server/src/embed.ts").includes("identitySignature"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v440-"));
const port = 44440 + Math.floor(Math.random() * 400);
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
const SECRET = "test-identity-secret-440-abcdef";
const sign = (memberId, visitorName, contact, ts, secret = SECRET) =>
  createHmac("sha256", secret)
    .update(["juzhong-identity-v1", memberId, visitorName, contact, String(ts)].join("\n"))
    .digest("hex");
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass440!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.4.0", health?.version === "4.4.0", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass440!", "NewPass440!");
  const S = { sessionToken: admin };
  const getSettings = async (tok = S) =>
    dataOf(await action("getSettings", tok)).settings;
  const savePatch = async (patch, tok = S) => {
    const cur = await getSettings(tok);
    return action("saveSettings", { ...tok, settings: { ...cur, ...patch } });
  };
  const listConvs = async () =>
    dataOf(await action("listConversations", S)).conversations ?? [];

  // 默认关闭：自报身份行为不变（存量接入不被打断）
  check("默认关闭（设置与访客配置均为 false、无密钥）",
    (await getSettings()).identityVerificationEnabled === false
    && (await getSettings()).hasIdentitySecret === false
    && dataOf(await action("getVisitorConfig", {})).identityVerificationEnabled === false);
  const real = dataOf(await action("visitorStart", {
    visitorName: "王大客户440", contact: "13800004400",
    memberId: "VIP-440-REAL", channel: "网站" }));
  check("未开启时自报会员建会话成功且未验证标记",
    real.id > 0 && real.identityVerified === false, JSON.stringify(real));
  await action("setMemberLevel", { ...S, name: "王大客户440", level: 3 });

  // 开启校验：无密钥/弱密钥拒绝
  const noSecret = await savePatch({ identityVerificationEnabled: true });
  check("开启但无密钥拒绝保存",
    noSecret.status >= 400
    && (await getSettings()).identityVerificationEnabled === false,
    JSON.stringify(noSecret.body).slice(0, 200));
  const weak = await savePatch({ identityVerificationEnabled: true, identitySecret: "short440" });
  check("弱密钥（<16 位）拒绝保存",
    weak.status >= 400
    && (await getSettings()).identityVerificationEnabled === false,
    JSON.stringify(weak.body).slice(0, 200));

  // 权限：普通客服不能开启/设密钥
  await action("createAccount", { ...S, account: "a440@example.com",
    name: "客服甲440", role: "agent", password: "AgentInit440!" });
  const tokA = await loginAs("a440@example.com", "AgentInit440!", "AgentPass440!");
  const A = { sessionToken: tokA };
  const agentSave = await savePatch(
    { identityVerificationEnabled: true, identitySecret: SECRET }, A);
  check("普通客服不能开启身份验证",
    agentSave.status >= 400
    && (await getSettings()).identityVerificationEnabled === false,
    JSON.stringify(agentSave.body).slice(0, 200));

  // 管理员开启
  check("管理员填密钥开启成功、回读不下发密钥",
    (await savePatch({ identityVerificationEnabled: true, identitySecret: SECRET })).status === 200
    && (await getSettings()).identityVerificationEnabled === true
    && (await getSettings()).hasIdentitySecret === true
    && (await getSettings()).identitySecret === ""
    && dataOf(await action("getVisitorConfig", {})).identityVerificationEnabled === true);
  check("普通客服不见密钥是否已配置",
    (await getSettings(A)).identitySecret === ""
    && (await getSettings(A)).hasIdentitySecret === false);
  const db = new Database(join(work, "data", "juzhong.db"));
  const rawSettings = db.query("SELECT data FROM settings WHERE id=1").get()?.data ?? "";
  check("密钥加密落库（设置 JSON 无明文）",
    rawSettings !== "" && !rawSettings.includes(SECRET)
    && rawSettings.includes("enc:v1:"));
  db.close();

  // 冒充：同名同会员同联系方式无签名 -> 拒绝且不落会话
  const before = (await listConvs()).length;
  const fake = await action("visitorStart", {
    visitorName: "王大客户440", contact: "13800004400",
    memberId: "VIP-440-REAL", channel: "网站" });
  check("冒充者无签名建会话被拒绝且不落数据",
    fake.status >= 400 && (await listConvs()).length === before,
    JSON.stringify(fake.body).slice(0, 200));

  // 篡改/过期/错密钥签名拒绝
  const nowSec = Math.floor(Date.now() / 1000);
  const tampered = await action("visitorStart", {
    visitorName: "王大客户440", contact: "13800004400",
    memberId: "VIP-440-REAL", channel: "网站",
    identityTimestamp: nowSec,
    identitySignature: sign("VIP-440-REAL", "王大客户440", "13999994400", nowSec) });
  check("签名绑定联系方式（换联系方式篡改拒绝）", tampered.status >= 400);
  const expired = await action("visitorStart", {
    visitorName: "王大客户440", contact: "13800004400",
    memberId: "VIP-440-REAL", channel: "网站",
    identityTimestamp: nowSec - 3600,
    identitySignature: sign("VIP-440-REAL", "王大客户440", "13800004400", nowSec - 3600) });
  check("过期签名（>5 分钟）拒绝", expired.status >= 400);
  const wrongKey = await action("visitorStart", {
    visitorName: "王大客户440", contact: "13800004400",
    memberId: "VIP-440-REAL", channel: "网站",
    identityTimestamp: nowSec,
    identitySignature: sign("VIP-440-REAL", "王大客户440", "13800004400", nowSec,
      "wrong-secret-440-0123456789") });
  check("错密钥签名拒绝", wrongKey.status >= 400);

  // 真签名通过：已验证 + 继承钻石卡
  const okStart = await action("visitorStart", {
    visitorName: "王大客户440", contact: "13800004400",
    memberId: "VIP-440-REAL", channel: "网站",
    identityTimestamp: nowSec,
    identitySignature: sign("VIP-440-REAL", "王大客户440", "13800004400", nowSec) });
  const okData = dataOf(okStart);
  check("真签名建会话成功且 identityVerified=true",
    okStart.status === 200 && okData.identityVerified === true,
    JSON.stringify(okStart.body).slice(0, 200));
  const convs = await listConvs();
  const verifiedRow = convs.find((c) => c.id === okData.id);
  const oldRow = convs.find((c) => c.id === real.id);
  check("已验证会话继承钻石卡、存量未验证会话不继承",
    verifiedRow?.identityVerified === true && verifiedRow?.memberLevel === 3
    && oldRow?.identityVerified === false && oldRow?.memberLevel === 0,
    JSON.stringify({ v: verifiedRow?.memberLevel, o: oldRow?.memberLevel }));

  // 匿名咨询不受影响；同名匿名不继承等级
  const anon = await action("visitorStart", {
    visitorName: "王大客户440", contact: "", memberId: "", channel: "网站" });
  const anonRow = (await listConvs()).find((c) => c.id === dataOf(anon).id);
  check("匿名咨询照常建会话且同名不继承等级",
    anon.status === 200 && dataOf(anon).identityVerified === false
    && anonRow?.memberLevel === 0,
    JSON.stringify(anon.body).slice(0, 200));

  // 访客模式不下发信任标记/等级
  const detail = dataOf(await action("getConversation", {
    id: okData.id, visitorToken: okData.visitorToken }));
  check("访客模式详情不下发 identityVerified 与等级",
    detail.conversation?.identityVerified === false
    && detail.conversation?.memberLevel === 0
    && detail.conversation?.memberId === "",
    JSON.stringify(detail.conversation).slice(0, 300));

  // 客户聚合：该客户有已验证会话 -> 认等级
  const customers = dataOf(await action("listCustomers", S));
  const custRows = customers.customers ?? customers.items ?? [];
  const vipCust = custRows.find((c) => c.memberId === "VIP-440-REAL");
  check("客户聚合任一会话已验证才认等级（钻石卡）",
    vipCust?.memberLevel === 3, JSON.stringify(vipCust).slice(0, 200));

  // 旧客户端保存不带字段保留原值
  const cur = await getSettings();
  delete cur.identityVerificationEnabled;
  delete cur.identitySecret;
  delete cur.hasIdentitySecret;
  const oldSave = await action("saveSettings", { ...S, settings: cur });
  check("旧客户端不带身份验证字段保存保留开启与密钥",
    oldSave.status === 200
    && (await getSettings()).identityVerificationEnabled === true
    && (await getSettings()).hasIdentitySecret === true,
    JSON.stringify(oldSave.body).slice(0, 200));

  // 迁移包：55 项含开关不含密钥，导入开启带警告
  const exp = dataOf(await action("exportSettingsBundle", S));
  const bundle = JSON.parse(exp.content ?? "{}");
  check("迁移包 55 项含开关、不含密钥、secretHints 点名",
    exp.fieldCount === 55
    && bundle.settings?.identityVerificationEnabled === true
    && !("identitySecret" in (bundle.settings ?? {}))
    && !(exp.content ?? "").includes(SECRET)
    && (exp.secretHints ?? []).some((h) => h.includes("身份签名")),
    JSON.stringify({ f: exp.fieldCount, h: exp.secretHints }));
  const imp = dataOf(await action("importSettingsBundle",
    { ...S, content: exp.content }));
  check("导入开启身份验证带警告且保留本机密钥",
    imp.warnings?.some((w) => w.includes("身份签名验证"))
    && (await getSettings()).identityVerificationEnabled === true
    && (await getSettings()).hasIdentitySecret === true,
    JSON.stringify(imp.warnings));

  // 关闭后恢复自报行为
  await savePatch({ identityVerificationEnabled: false });
  const afterOff = await action("visitorStart", {
    visitorName: "王大客户440", contact: "13800004400",
    memberId: "VIP-440-REAL", channel: "网站" });
  check("关闭后自报会员建会话恢复旧行为",
    afterOff.status === 200 && dataOf(afterOff).identityVerified === false);
} finally {
  proc?.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
