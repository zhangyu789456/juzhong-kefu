/* v3.6.8 审计/UI/售卖回归：授权客户/域名/编号只给管理员
   （改前实测：用临时测试密钥对签发专业版授权后，普通客服
   直调 getLicence 读到授权客户「测试客户368有限公司」、
   绑定域名、授权编号全量——getSettings 明明剥了三字段，
   getLicence 却整包下发；域名不符时 message 内嵌绑定域名，
   getSettings 与账号总览剥字段也从文案漏出。现三条路径
   统一 licenceForRole）。
   测试密钥对只在内存生成、只替换临时目录 bundle 副本里的
   公钥，私钥不落盘、绝不写入仓库；仓库 bundle 公钥不变。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行
   （需先 bun run build 生成当前 server.bundle.mjs）。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
import { spawn } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
check("版本 3.6.8 多处一致", CUR === "3.6.8"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.6<em>.8</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.6.8）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("授权下发统一 licenceForRole 接线",
  actSrc.includes("function licenceForRole")
  && actSrc.includes("licence: licenceForRole(s.licence, false)")
  && actSrc.includes('licenceForRole(s.licence, authUser.role === "admin")')
  && actSrc.includes('licenceForRole(lic, authUser.role === "admin").message')
  && !actSrc.includes("return { licence: s.licence"));

/* ---- 临时副本：测试公钥替换只发生在临时目录 ---- */
const CUSTOMER = "测试客户368有限公司";
const DOMAIN = "kefu368.example.com";
const LIC_ID = "LIC-TEST-368";
const work = mkdtempSync(join(tmpdir(), "juzhong-v368-"));
const dataDir = join(work, "data");
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const testPubB64 = publicKey.export({ type: "spki", format: "der" })
  .toString("base64");
const coreSrc = read("server/src/licence-core.ts");
const origPubB64 = coreSrc.match(/"([A-Za-z0-9+/=]{40,})"/)?.[1] ?? "";
const repoBundle = read("server.bundle.mjs");
check("仓库 bundle 含内置公钥可定位", Boolean(origPubB64)
  && repoBundle.includes(origPubB64));
writeFileSync(join(work, "server.bundle.mjs"),
  repoBundle.replace(origPubB64, testPubB64));
symlinkSync(join(root, "migrations"), join(work, "migrations"));
symlinkSync(join(root, "public"), join(work, "public"));

const payload = {
  v: 1, licenceId: LIC_ID, customer: CUSTOMER, tier: "professional",
  seats: 20, domain: DOMAIN, issuedAt: "2026-12-01T00:00:00.000Z",
  maintenanceUntil: "2027-12-01T00:00:00.000Z",
};
const payloadBuf = Buffer.from(JSON.stringify(payload), "utf8");
const code = `JZKF1.${payloadBuf.toString("base64url")}.`
  + sign(null, payloadBuf, privateKey).toString("base64url");

const port = 36800 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: work,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_AUTH_PER_MIN: "1000" },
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
const action = async (name, args, headers = {}) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (res) => res.body.data ?? {};
const leaks = (obj) => {
  const text = JSON.stringify(obj ?? {});
  return text.includes(CUSTOMER) || text.includes(DOMAIN)
    || text.includes(LIC_ID);
};
const loginAs = async (account, password, newPassword) => {
  let r = dataOf(await action("login", { account, password }));
  if (r.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: r.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
    r = dataOf(await action("login", { account, password: newPassword }));
  }
  return r.sessionToken;
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!", "AgentPass456!");
  check("管理员登录", Boolean(admin));

  const act = dataOf(await action("activateLicence",
    { sessionToken: admin, code }));
  check("管理员录入测试授权生效且看全量",
    act.licence?.status === "active"
    && act.licence?.customer === CUSTOMER
    && act.licence?.domain === DOMAIN
    && act.licence?.licenceId === LIC_ID, JSON.stringify(act.licence));

  await action("createAccount", { sessionToken: admin,
    account: "agent368@example.com", name: "客服368",
    role: "agent", password: "AgentPass789!" });
  const agent = await loginAs("agent368@example.com",
    "AgentPass789!", "AgentPass000!");
  check("普通客服登录", Boolean(agent));

  /* ---- A 授权有效时：普通客服三路径不漏、接待字段保留 ---- */
  const gl = dataOf(await action("getLicence", { sessionToken: agent }));
  check("普通客服 getLicence 三字段清空（改前全量下发）",
    gl.licence?.customer === "" && gl.licence?.domain === ""
    && gl.licence?.licenceId === "" && !leaks(gl),
    JSON.stringify(gl.licence));
  check("普通客服 getLicence 档位/坐席/专业版保留",
    gl.licence?.status === "active" && gl.licence?.tier === "professional"
    && gl.licence?.seatLimit === 20 && gl.licence?.proFeatures === true
    && gl.hasLicenceCode === true, JSON.stringify(gl.licence));
  const gs = dataOf(await action("getSettings", { sessionToken: agent }));
  check("普通客服 getSettings 授权不漏",
    gs.settings?.licence?.customer === "" && !leaks(gs.settings?.licence),
    JSON.stringify(gs.settings?.licence));
  const ov = dataOf(await action("getAccountStatusOverview",
    { sessionToken: agent }));
  check("普通客服账号总览授权不漏", !leaks(ov.licence)
    && ov.licence?.tier === "professional", JSON.stringify(ov.licence));

  /* ---- B 域名不符时：message 不再内嵌绑定域名 ---- */
  const mismatch = { Host: "other368.example.org" };
  const gl2 = dataOf(await action("getLicence",
    { sessionToken: agent }, mismatch));
  check("域名不符普通客服 getLicence 不漏（改前 message 带域名）",
    gl2.licence?.status === "domain_mismatch" && !leaks(gl2)
    && gl2.licence?.message.includes("请管理员"),
    JSON.stringify(gl2.licence));
  const gs2 = dataOf(await action("getSettings",
    { sessionToken: agent }, mismatch));
  check("域名不符普通客服 getSettings 不漏（改前 message 带域名）",
    gs2.settings?.licence?.status === "domain_mismatch"
    && !leaks(gs2.settings?.licence),
    JSON.stringify(gs2.settings?.licence));
  const ov2 = dataOf(await action("getAccountStatusOverview",
    { sessionToken: agent }, mismatch));
  check("域名不符普通客服账号总览不漏（改前 message 带域名）",
    ov2.licence?.status === "domain_mismatch" && !leaks(ov2.licence),
    JSON.stringify(ov2.licence));

  /* ---- C 管理员照常全量，未登录拒绝 ---- */
  const glAdmin = dataOf(await action("getLicence",
    { sessionToken: admin }, mismatch));
  check("管理员域名不符仍看客户/域名/编号与原文",
    glAdmin.licence?.customer === CUSTOMER
    && glAdmin.licence?.domain === DOMAIN
    && glAdmin.licence?.licenceId === LIC_ID
    && glAdmin.licence?.message.includes(DOMAIN),
    JSON.stringify(glAdmin.licence));
  const anon = await action("getLicence", { sessionToken: "invalid" });
  check("未登录 getLicence 拒绝", anon.status !== 200
    || !dataOf(anon).licence, JSON.stringify(anon).slice(0, 300));
  check("仓库 bundle 公钥未被测试替换污染",
    read("server.bundle.mjs").includes(origPubB64)
    && !read("server.bundle.mjs").includes(testPubB64));
} finally {
  await stopServer();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\nv3.6.8: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
