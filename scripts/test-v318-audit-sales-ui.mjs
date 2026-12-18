/* v3.1.8 审计/UI/售卖回归：登录标识手机号写法统一（+86/0086/
   分隔符视为同一账号，邮箱大小写归一）。登录页未动；
   微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.1.8 多处一致", CUR === "3.1.8"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.1<em>.8</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("登录标识归一口径已改",
  actSrc.includes("function normalizePhoneTarget")
  && actSrc.includes("function normalizeAccountTarget")
  && actSrc.includes("function verificationTargetCond")
  && appSrc.includes("手机号，可带 +86"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v318-"));
const port = 31800 + Math.floor(Math.random() * 90);
const hookPort = port + 500;
const base = `http://127.0.0.1:${port}`;
const sent = [];
const hook = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => { body += c; });
  req.on("end", () => {
    try { sent.push(JSON.parse(body)); } catch { /* ignore */ }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end("{}");
  });
});
await new Promise((r) => hook.listen(hookPort, "127.0.0.1", r));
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
const errOf = (res) => String(res.body.error ?? "");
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
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  /* 管理员以 +86 分隔写法建号：归一存纯号码，任一写法可登录 */
  const created = dataOf(await action("createAccount", { ...S,
    account: "+86 138-0013-1800", name: "成员318", role: "agent",
    password: "MemberPass123!" }));
  check("建号 +86 写法归一存纯号码",
    created.user?.username === "13800131800"
    && created.user?.phone === "13800131800", JSON.stringify(created));
  const memberToken = await loginAs("0086 138 0013 1800", "MemberPass123!");
  check("0086 分隔写法密码登录同一账号", Boolean(memberToken));
  const dup = await action("createAccount", { ...S,
    account: "13800131800", name: "成员318乙", role: "agent",
    password: "MemberPass123!" });
  check("纯号码重复建号被拒", errOf(dup).includes("已存在"), errOf(dup));

  /* 邮箱建号归一小写，大写写法可登录、不可重复建 */
  const mailCreated = dataOf(await action("createAccount", { ...S,
    account: "Member318@Example.COM", name: "邮箱318", role: "agent",
    password: "MemberPass123!" }));
  check("邮箱建号归一小写",
    mailCreated.user?.username === "member318@example.com"
    && mailCreated.user?.email === "member318@example.com",
    JSON.stringify(mailCreated));
  const mailLogin = dataOf(await action("login",
    { account: "MEMBER318@EXAMPLE.COM", password: "MemberPass123!" }));
  check("邮箱大写写法密码登录", Boolean(mailLogin.sessionToken),
    JSON.stringify(mailLogin).slice(0, 200));

  /* 成员搜索任一写法命中 */
  for (const q of ["+86 138-0013-1800", "138-0013", "MEMBER318@EXAMPLE"]) {
    const list = dataOf(await action("listAccounts", { ...S, search: q }));
    check(`成员搜索「${q}」命中`, (list.items ?? []).length === 1,
      JSON.stringify(list.items?.map((i) => i.username)));
  }

  /* 编辑成员绑定手机号 +86 写法归一；撞他人号码异写法被拒 */
  const mailId = mailCreated.user.id;
  const bound = dataOf(await action("updateAccount", { ...S, id: mailId,
    name: "邮箱318", role: "agent", phone: "+86 137-0013-1800",
    email: "Member318@Example.com" }));
  const afterBind = dataOf(await action("listAccounts",
    { ...S, search: "13700131800" }));
  check("绑定手机号 +86 写法归一存纯号码", bound.ok === true
    && afterBind.items?.[0]?.phone === "13700131800",
    JSON.stringify(afterBind.items));
  const clash = await action("updateAccount", { ...S, id: mailId,
    name: "邮箱318", role: "agent", phone: "008613800131800",
    email: "member318@example.com" });
  check("绑定他人号码异写法被拒",
    errOf(clash).includes("已被其他账号使用"), errOf(clash));

  /* 本人修改手机号/邮箱接受异写法并归一 */
  const chPhone = dataOf(await action("changeAccountPhone", { ...S,
    currentPassword: "AgentPass456!", phone: "+86 136-0013-1800" }));
  const chMail = dataOf(await action("changeAccountEmail", { ...S,
    currentPassword: "AgentPass456!", email: "Admin318@Example.COM" }));
  const adminRow = dataOf(await action("listAccounts",
    { ...S, search: "admin318@example.com" }));
  check("修改手机号/邮箱异写法归一", chPhone.ok === true && chMail.ok === true
    && adminRow.items?.[0]?.phone === "13600131800"
    && adminRow.items?.[0]?.email === "admin318@example.com",
    JSON.stringify(adminRow.items));

  /* 验证码：配置本地捕获 webhook 后跨写法发码/验码/频控 */
  const settings = dataOf(await action("getSettings", S)).settings;
  settings.verifySmsUrl = `http://127.0.0.1:${hookPort}/sms`;
  settings.verifyEmailUrl = `http://127.0.0.1:${hookPort}/mail`;
  settings.allowOpenRegistration = true;
  const savedSettings = dataOf(await action("saveSettings",
    { ...S, settings }));
  check("保存验证码服务与开放注册", savedSettings.ok === true,
    JSON.stringify(savedSettings));

  const sendReg = dataOf(await action("sendVerificationCode",
    { target: "+86 135-0013-1800", purpose: "register" }));
  const sms = sent.find((m) => m.purpose === "register");
  check("注册发码 +86 写法受理且收件号码归一",
    sendReg.ok === true && sms?.phone === "13500131800" && Boolean(sms?.code),
    JSON.stringify({ sendReg, sms }));
  const registered = dataOf(await action("register", {
    account: "008613500131800", name: "注册318",
    password: "RegisterPass123!", confirmPassword: "RegisterPass123!",
    code: sms?.code ?? "",
  }));
  check("跨写法验证码注册成功且存纯号码",
    Boolean(registered.sessionToken)
    && registered.user?.username === "13500131800",
    JSON.stringify(registered).slice(0, 300));

  /* 邮箱大小写不能绕过发码频控；跨大小写验码登录 */
  const sendMail = dataOf(await action("sendVerificationCode",
    { target: "MEMBER318@EXAMPLE.COM", purpose: "login" }));
  const mail = sent.filter((m) => m.purpose === "login").at(-1);
  check("邮箱大写发码受理且收件归一小写",
    sendMail.ok === true && mail?.email === "member318@example.com"
    && Boolean(mail?.code), JSON.stringify({ sendMail, mail }));
  const bypass = await action("sendVerificationCode",
    { target: "member318@example.com", purpose: "login" });
  check("邮箱换大小写不能绕过发码频控",
    errOf(bypass).includes("太频繁"), errOf(bypass));
  const codeLogin = dataOf(await action("loginWithCode",
    { target: "Member318@Example.com", code: mail?.code ?? "" }));
  check("跨大小写验证码登录", Boolean(codeLogin.sessionToken),
    JSON.stringify(codeLogin).slice(0, 200));

  /* 存量异写法账号行：phone 存 +86 写法，纯号码仍可登录 */
  const db = new Database(join(dataDir, "juzhong.db"));
  db.query(`UPDATE accounts SET username = 'legacy318',
    phone = '+86 134-0013-1800' WHERE username = '13800131800'`).run();
  const legacyLogin = dataOf(await action("login",
    { account: "13400131800", password: "AgentPass456!" }));
  check("存量 +86 写法手机号纯号码登录",
    Boolean(legacyLogin.sessionToken)
    && legacyLogin.user?.username === "legacy318",
    JSON.stringify(legacyLogin).slice(0, 200));

  /* 存量异写法验证码行占频控窗口：纯号码发码被频控拦 */
  db.query(`INSERT INTO verification_codes
    (target, purpose, code_hash, expires_at, attempts, created_at)
    VALUES ('+86 133-0013-1800', 'login', 'x', ?, 0, ?)`)
    .run(Date.now() + 600000, Date.now());
  db.close();
  const legacyRate = await action("sendVerificationCode",
    { target: "13300131800", purpose: "login" });
  check("存量异写法验证码行计入频控",
    errOf(legacyRate).includes("太频繁"), errOf(legacyRate));

  /* 非手机号标识不误合并：座机写法仍报格式错 */
  const landline = await action("createAccount", { ...S,
    account: "010-12343180", name: "座机318", role: "agent",
    password: "MemberPass123!" });
  check("座机不误当手机号建号",
    errOf(landline).includes("手机号或邮箱"), errOf(landline));
} finally {
  await stopServer();
  hook.close();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.1.8 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
