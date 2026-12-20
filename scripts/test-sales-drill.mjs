#!/usr/bin/env bun
/** 聚众客服售卖闭环演练（本地模拟，无真实客户、无真实付款）：
 * 发码（真跑 scripts/issue-licence.mjs）→ 激活 → 坐席/档位/域名校验
 * → 坐席满员拦截 → 升级加购 → 通配域名 → 企业版不限 → 维护到期降级
 * （停更新不停系统）→ 续费顺延重签 → 试用到期降级 → 篡改拒绝，
 * 并覆盖发码工具防误发校验（少席/不限误发/域名格式/企业版坐席）。
 * 用法：先 bun run build，再 bun scripts/test-sales-drill.mjs
 * 需要销售方私钥（同 issue-licence.mjs 的查找口径）；无私钥时明确跳过。
 * 演练客户名/域名均为模拟值，授权码不打印。临时目录运行、用完删除。
 * 域名校验按请求 Host 头（runner 不信任 x-forwarded-host，防伪造绕过绑定）；
 * 客户反代必须透传 Host（仓库 nginx.conf 已配 proxy_set_header Host $host），
 * 演练用 host 头模拟客户域名访问。 */
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0, skipped = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
};
const keyPath = process.env.LICENCE_PRIVATE_KEY_FILE
  || join(homedir(), "workspace/juzhong-team/licence-keys/licence-private.pem");
if (!existsSync(keyPath)) {
  console.log("售卖闭环演练: 无授权私钥，跳过全部发码用例（销售方本机才有私钥）");
  process.exit(0);
}

/** 真跑发码 CLI；成功返回 {code, meta}，失败返回 {error}。不打印授权码。 */
async function issueCli(cliArgs) {
  const proc = Bun.spawn(["bun", join(ROOT, "scripts/issue-licence.mjs"), ...cliArgs], {
    cwd: ROOT, stdout: "pipe", stderr: "pipe",
  });
  const [out, err, exitCode] = await Promise.all([
    new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited,
  ]);
  if (exitCode !== 0) return { error: err.trim() };
  const code = out.trim();
  const payload = JSON.parse(Buffer.from(code.split(".")[1], "base64url").toString("utf8"));
  return { code, meta: err.trim(), payload };
}
const CUSTOMER = "演练客户（模拟）";
const issue = (extra) => issueCli(["--customer", CUSTOMER, ...extra]);

const dir = mkdtempSync(join(tmpdir(), "juzhong-sales-drill-"));
const port = 33900 + Math.floor(Math.random() * 400);
const proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
  cwd: ROOT,
  env: { ...process.env, INITIAL_ADMIN_PASSWORD: "admin123456", HEALTH_DETAIL_TOKEN: "test-health-token", PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dir, BACKUP_ENABLED: "false" },
  stdout: "pipe", stderr: "pipe",
});
const base = `http://127.0.0.1:${port}`;
async function action(name, args = {}, headers = {}) {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ action: name, args }),
  });
  const body = await r.json().catch(() => ({}));
  return { ok: r.ok, data: body.data, error: body.error ?? "" };
}
try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${base}/health`)).ok) break; } catch { /* 等启动 */ }
    if (i > 100) throw new Error("服务启动超时");
    await Bun.sleep(200);
  }
  const login = await action("login", { account: "admin", password: "admin123456" });
  const admin = login.data.sessionToken;
  await action("changeAccountPassword", {
    sessionToken: admin, currentPassword: "admin123456",
    newPassword: "admin-pass-drill", confirmPassword: "admin-pass-drill",
  });

  console.log("== 试用 → 标准版发码激活 ==");
  let lic = (await action("getLicence", { sessionToken: admin })).data.licence;
  check("无授权=7天试用全功能5坐席", lic.status === "trial" && lic.proFeatures && lic.seatLimit === 5, JSON.stringify(lic));

  const std = await issue(["--tier", "standard", "--domain", "kefu.example.com", "--months", "12"]);
  check("发码CLI签发标准版（模拟客户）", Boolean(std.code) && std.payload.tier === "standard" && std.payload.seats === 5, std.error ?? "");
  let r = await action("activateLicence", { sessionToken: admin, code: std.code },
    { "host": "other.example.com" });
  check("域名不符激活被拒且说明绑定域名", !r.ok && /域名/.test(r.error), r.error);
  r = await action("activateLicence", { sessionToken: admin, code: std.code },
    { "host": "kefu.example.com" });
  check("标准版在绑定域名激活生效", r.ok && r.data.licence.tier === "standard"
    && r.data.licence.seatLimit === 5 && r.data.licence.customer === CUSTOMER, JSON.stringify(r.data?.licence));
  r = await action("createSkillGroup", { sessionToken: admin, name: "演练标准组" },
    { "host": "kefu.example.com" });
  check("标准版专业功能被服务端拦截并提示升级", !r.ok && /专业版/.test(r.error), r.error);

  console.log("== 坐席满员拦截（标准版5席） ==");
  // 默认坐席「我」「小王」在线占2席；再建4名客服，登录满5席后第4名应被拦
  const agents = [];
  for (let i = 1; i <= 4; i++) {
    const email = `drill-agent${i}@example.com`;
    r = await action("createAccount", {
      sessionToken: admin, account: email, name: `演练客服${i}`,
      role: "agent", password: "drill-pass-123",
    }, { "host": "kefu.example.com" });
    check(`建客服账号${i}`, r.ok, r.error);
    agents.push(email);
  }
  const tokens = [];
  for (let i = 0; i < 3; i++) {
    const lr = await action("login", { account: agents[i], password: "drill-pass-123" },
      { "host": "kefu.example.com" });
    tokens.push(lr.data?.sessionToken);
    check(`客服${i + 1}登录上线`, lr.ok && lr.data.ok && Boolean(lr.data.sessionToken), JSON.stringify(lr.data));
  }
  let lr = await action("login", { account: agents[3], password: "drill-pass-123" },
    { "host": "kefu.example.com" });
  check("坐席满员第6人登录被拦并明示5席", lr.data?.ok === false && lr.data?.seatFull === true
    && /坐席已满/.test(lr.data?.message ?? ""), JSON.stringify(lr.data));
  await action("logout", { sessionToken: tokens[2] }, { "host": "kefu.example.com" });
  lr = await action("login", { account: agents[3], password: "drill-pass-123" },
    { "host": "kefu.example.com" });
  check("有人下线腾位后可登录", lr.data?.ok === true && Boolean(lr.data?.sessionToken), JSON.stringify(lr.data));

  console.log("== 升级专业版+超席加购 / 通配域名 / 企业版 ==");
  const pro = await issue(["--tier", "professional", "--seats", "23", "--domain", "kefu.example.com"]);
  r = await action("activateLicence", { sessionToken: admin, code: pro.code },
    { "host": "kefu.example.com" });
  check("专业版23席（20+加购3）激活生效", r.ok && r.data.licence.seatLimit === 23 && r.data.licence.proFeatures, JSON.stringify(r.data?.licence));
  r = await action("createSkillGroup", { sessionToken: admin, name: "演练专业组" },
    { "host": "kefu.example.com" });
  check("专业版技能组可用", r.ok, r.error);

  const wild = await issue(["--tier", "professional", "--domain", "*.example.com"]);
  r = await action("activateLicence", { sessionToken: admin, code: wild.code },
    { "host": "example.com" });
  check("通配码在裸域激活被拒", !r.ok && /域名/.test(r.error), r.error);
  r = await action("activateLicence", { sessionToken: admin, code: wild.code },
    { "host": "kefu.example.com" });
  check("通配码在子域名激活生效", r.ok && r.data.licence.tier === "professional", JSON.stringify(r.data?.licence));

  const ent = await issue(["--tier", "enterprise", "--domain", "kefu.example.com"]);
  r = await action("activateLicence", { sessionToken: admin, code: ent.code },
    { "host": "kefu.example.com" });
  check("企业版不限坐席激活生效", r.ok && r.data.licence.seatsUnlimited === true && r.data.licence.proFeatures, JSON.stringify(r.data?.licence));

  console.log("== 维护到期降级 → 续费顺延重签 ==");
  const expired = await issue(["--tier", "professional", "--domain", "kefu.example.com",
    "--from", "2024-01-01", "--months", "12"]);
  check("发码CLI可签维护已到期码且给出警告", Boolean(expired.code) && /维护期已过期/.test(expired.meta), expired.meta ?? expired.error);
  r = await action("activateLicence", { sessionToken: admin, code: expired.code },
    { "host": "kefu.example.com" });
  check("维护到期状态明示", r.ok && r.data.licence.status === "maintenance_expired"
    && r.data.licence.proFeatures && /维护期已于/.test(r.data.licence.message), JSON.stringify(r.data?.licence));
  r = await action("checkUpdate", { sessionToken: admin }, { "host": "kefu.example.com" });
  check("维护到期停在线更新", r.ok && /维护期已到期/.test(r.data.message), JSON.stringify(r.data));
  r = await action("listConversations", { sessionToken: admin }, { "host": "kefu.example.com" });
  check("维护到期系统核心功能继续可用（不停系统）", r.ok, r.error);
  // 续费：旧到期日 2025-01-01 起算顺延12个月 → 2026-01-01，不从付款日重算
  const renewed = await issue(["--tier", "professional", "--domain", "kefu.example.com",
    "--from", "2025-01-01", "--months", "12"]);
  check("续费重签维护期从旧到期日顺延", renewed.payload?.maintenanceUntil?.startsWith("2026-01-01"),
    renewed.payload?.maintenanceUntil ?? renewed.error);
  r = await action("activateLicence", { sessionToken: admin, code: renewed.code },
    { "host": "kefu.example.com" });
  check("续费新码粘贴即生效", r.ok && r.data.licence.maintenanceUntil.startsWith("2026-01-01"), JSON.stringify(r.data?.licence));

  console.log("== 篡改拒绝 / 发码防误发 ==");
  const [p, payloadB64, sig] = std.code.split(".");
  const tamperedPayload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  tamperedPayload.seats = 50; tamperedPayload.tier = "enterprise";
  const tampered = `${p}.${Buffer.from(JSON.stringify(tamperedPayload)).toString("base64url")}.${sig}`;
  r = await action("activateLicence", { sessionToken: admin, code: tampered },
    { "host": "kefu.example.com" });
  check("篡改档位/坐席授权码被拒（签名）", !r.ok && /签名/.test(r.error), r.error);
  for (const [name, cliArgs, pattern] of [
    ["标准版少于5席误发被拦", ["--tier", "standard", "--seats", "3"], /只能加购/],
    ["标准版填0席变不限误发被拦", ["--tier", "standard", "--seats", "0"], /只能加购/],
    ["专业版超500席误发被拦", ["--tier", "professional", "--seats", "501"], /0-500/],
    ["企业版填具体坐席被拦", ["--tier", "enterprise", "--seats", "10"], /不限坐席/],
    ["域名带https://被拦", ["--tier", "standard", "--domain", "https://kefu.example.com"], /格式不正确/],
    ["域名带端口被拦", ["--tier", "standard", "--domain", "kefu.example.com:8443"], /格式不正确/],
    ["未知参数被拦", ["--tier", "standard", "--seat", "8"], /未知参数/],
  ]) {
    const bad = await issue(cliArgs);
    check(name, Boolean(bad.error) && pattern.test(bad.error), bad.error ?? "误发成功");
  }

  console.log("== 试用到期降级 ==");
  await action("removeLicence", { sessionToken: admin }, { "host": "kefu.example.com" });
  const db = new Database(join(dir, "juzhong.db"));
  const row = db.query("SELECT data FROM settings WHERE id=1").get();
  const data = JSON.parse(row.data);
  data.trialStartedAt = new Date(Date.now() - 8 * 86400000).toISOString();
  db.query("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify(data));
  db.close();
  lic = (await action("getLicence", { sessionToken: admin })).data.licence;
  check("试用到期按标准版范围降级（5席、无专业功能）",
    lic.status === "trial_expired" && !lic.proFeatures && lic.seatLimit === 5, JSON.stringify(lic));
  r = await action("createSkillGroup", { sessionToken: admin, name: "演练过期组" });
  check("试用到期专业功能拦截", !r.ok && /专业版/.test(r.error), r.error);
  r = await action("listConversations", { sessionToken: admin });
  check("试用到期核心功能可用（不锁系统）", r.ok, r.error);
} finally {
  proc.kill("SIGTERM");
  await Promise.race([proc.exited, Bun.sleep(5000)]);
  try { proc.kill("SIGKILL"); } catch { /* 已退出 */ }
  rmSync(dir, { recursive: true, force: true });
}
console.log(`\n售卖闭环演练: ${passed} 通过, ${failed} 失败, ${skipped} 跳过`);
process.exit(failed ? 1 : 0);
