#!/usr/bin/env bun
/** 聚众客服 v2.1.0 授权校验测试：试用/三档/篡改/伪造/域名/维护到期/坐席只读。
 * 用法：先 bun run build，再 bun scripts/test-v210-licence.mjs
 * 签发用例需要授权私钥（LICENCE_PRIVATE_KEY_FILE 或默认本机路径）；
 * 无私钥时只跑试用与伪造拒绝用例并明确跳过签发用例。临时目录运行。 */
import { Database } from "bun:sqlite";
import { createPrivateKey, randomUUID, sign } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
const hasKey = existsSync(keyPath);
function issue({ tier, seats, domain = "", maintenanceMonths = 12, customer = "测试客户" }) {
  const now = new Date();
  const until = new Date(now); until.setMonth(until.getMonth() + maintenanceMonths);
  const payload = {
    v: 1, licenceId: randomUUID(), customer, tier,
    seats: seats ?? { standard: 5, professional: 20, enterprise: 0 }[tier],
    domain, issuedAt: now.toISOString(), maintenanceUntil: until.toISOString(),
  };
  const buf = Buffer.from(JSON.stringify(payload), "utf8");
  const sig = sign(null, buf, createPrivateKey(readFileSync(keyPath, "utf8")));
  return `JZKF1.${buf.toString("base64url")}.${sig.toString("base64url")}`;
}

const dir = mkdtempSync(join(tmpdir(), "juzhong-licence-test-"));
const port = 33500 + Math.floor(Math.random() * 400);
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
    try { if ((await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } })).ok) break; } catch { /* 等启动 */ }
    if (i > 100) throw new Error("服务启动超时");
    await Bun.sleep(200);
  }
  const health = await (await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } })).json();
  check("health 版本与 package.json 一致", health.version === JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version, JSON.stringify(health));
  const login = await action("login", { account: "admin", password: "admin123456" });
  const admin = login.data.sessionToken;
  await action("changeAccountPassword", {
    sessionToken: admin, currentPassword: "admin123456",
    newPassword: "admin-pass-210", confirmPassword: "admin-pass-210",
  });

  // 试用模式
  let lic = (await action("getLicence", { sessionToken: admin })).data.licence;
  check("无授权=试用全功能5坐席", lic.status === "trial" && lic.proFeatures && lic.seatLimit === 5, JSON.stringify(lic));
  check("试用剩余天数合理", lic.trialDaysLeft >= 6 && lic.trialDaysLeft <= 7);
  let r = await action("createSkillGroup", { sessionToken: admin, name: "试用组" });
  check("试用期专业功能可用", r.ok, r.error);

  // 坐席篡改：saveSettings 传 seatLimit=50 不生效
  const settings = (await action("getSettings", { sessionToken: admin })).data.settings;
  check("getSettings 不下发授权码", settings.licenceCode === "");
  await action("saveSettings", { sessionToken: admin, settings: { ...settings, seatLimit: 50 } });
  lic = (await action("getLicence", { sessionToken: admin })).data.licence;
  check("改坐席数字不生效（仍5）", lic.seatLimit === 5, `seatLimit=${lic.seatLimit}`);

  // 伪造授权码
  r = await action("activateLicence", { sessionToken: admin, code: "JZKF1.eyJ2IjoxfQ.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" });
  check("伪造授权码被拒", !r.ok, JSON.stringify(r));
  r = await action("activateLicence", { sessionToken: admin, code: "hello" });
  check("格式错误被拒", !r.ok);

  if (!hasKey) {
    skipped += 8;
    console.log("  - 无授权私钥，跳过签发类用例（标准/专业/企业/域名/维护到期）");
  } else {
    // 标准版：5坐席、专业功能拦截
    const std = issue({ tier: "standard", domain: "kefu.example.com" });
    r = await action("activateLicence", { sessionToken: admin, code: std },
      { "x-forwarded-host": "other.example.com" });
    check("换域名录入被拒", !r.ok && /域名/.test(r.error), r.error);
    r = await action("activateLicence", { sessionToken: admin, code: std },
      { "x-forwarded-host": "kefu.example.com" });
    check("标准版录入生效", r.ok && r.data.licence.tier === "standard" && r.data.licence.seatLimit === 5, JSON.stringify(r));
    r = await action("createSkillGroup", { sessionToken: admin, name: "标准组" },
      { "x-forwarded-host": "kefu.example.com" });
    check("标准版技能组被服务端拦截", !r.ok && /专业版/.test(r.error), r.error);
    r = await action("listVisitors", { sessionToken: admin },
      { "x-forwarded-host": "kefu.example.com" });
    check("标准版实时访客被拦截", !r.ok && /专业版/.test(r.error), r.error);
    // 篡改 payload 坐席（签名失效）
    const [p, payloadB64, sig] = std.split(".");
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString());
    payload.seats = 50;
    const tampered = `${p}.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.${sig}`;
    r = await action("activateLicence", { sessionToken: admin, code: tampered },
      { "x-forwarded-host": "kefu.example.com" });
    check("篡改坐席授权码被拒", !r.ok && /签名/.test(r.error), r.error);

    // 专业版 20 坐席 + 超席加购
    r = await action("activateLicence",
      { sessionToken: admin, code: issue({ tier: "professional", seats: 23 }) });
    check("专业版23坐席（加购）生效", r.ok && r.data.licence.seatLimit === 23 && r.data.licence.proFeatures, JSON.stringify(r.data?.licence));
    r = await action("createSkillGroup", { sessionToken: admin, name: "专业组" });
    check("专业版技能组可用", r.ok, r.error);

    // 企业版不限
    r = await action("activateLicence",
      { sessionToken: admin, code: issue({ tier: "enterprise" }) });
    check("企业版不限坐席", r.ok && r.data.licence.seatsUnlimited === true, JSON.stringify(r.data?.licence));

    // 维护到期：停更新不停系统
    r = await action("activateLicence", {
      sessionToken: admin,
      code: issue({ tier: "professional", maintenanceMonths: -1 }),
    });
    check("维护到期状态", r.ok && r.data.licence.status === "maintenance_expired" && r.data.licence.proFeatures, JSON.stringify(r.data?.licence));
    r = await action("checkUpdate", { sessionToken: admin });
    check("维护到期停在线更新", r.ok && /维护期已到期/.test(r.data.message), JSON.stringify(r.data));
    r = await action("createSkillGroup", { sessionToken: admin, name: "到期组" });
    check("维护到期系统继续可用", r.ok, r.error);
  }

  // 试用到期：改 trialStartedAt 为 8 天前并移除授权
  await action("removeLicence", { sessionToken: admin });
  const db = new Database(join(dir, "juzhong.db"));
  const row = db.query("SELECT data FROM settings WHERE id=1").get();
  const data = JSON.parse(row.data);
  data.trialStartedAt = new Date(Date.now() - 8 * 86400000).toISOString();
  data.seatLimit = 50; // 顺带验证改库里坐席也不生效
  db.query("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify(data));
  db.close();
  lic = (await action("getLicence", { sessionToken: admin })).data.licence;
  check("试用到期按标准版范围", lic.status === "trial_expired" && !lic.proFeatures && lic.seatLimit === 5, JSON.stringify(lic));
  r = await action("createSkillGroup", { sessionToken: admin, name: "过期组" });
  check("试用到期专业功能拦截", !r.ok && /专业版/.test(r.error), r.error);
  r = await action("listConversations", { sessionToken: admin });
  check("试用到期核心功能可用", r.ok, r.error);
} finally {
  proc.kill("SIGTERM");
  await Promise.race([proc.exited, Bun.sleep(5000)]);
  try { proc.kill("SIGKILL"); } catch { /* 已退出 */ }
  rmSync(dir, { recursive: true, force: true });
}
console.log(`\n授权测试: ${passed} 通过, ${failed} 失败, ${skipped} 跳过`);
process.exit(failed ? 1 : 0);
