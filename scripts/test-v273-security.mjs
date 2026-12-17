#!/usr/bin/env bun
/** v2.7.3 审计修复回归：随机初始管理员、health 脱敏、普通客服设置脱敏、
    嵌入白名单 frame-ancestors、登录/验证码防枚举。临时目录起服务。 */
import { mkdtempSync, rmSync, readFileSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const check = (n, c, x = "") => { c ? (passed++, console.log(`  ✓ ${n}`)) : (failed++, console.log(`  ✗ ${n} ${x}`)); };
const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v273-"));
const port = 37400 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir, HEALTH_DETAIL_TOKEN: "test-health-token" };
delete env.INITIAL_ADMIN_PASSWORD;
const proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")],
  { cwd: ROOT, env, stdout: "pipe", stderr: "pipe" });
for (const s of [proc.stdout, proc.stderr]) void (async () => {
  const r = s.getReader(); for (;;) { const { done } = await r.read(); if (done) break; }
})();
async function action(name, args = {}) {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
try {
  let health = null;
  for (let i = 0; i < 100 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch {}
    if (!health) await Bun.sleep(200);
  }
  check("health 当前版本", health?.version === CUR, JSON.stringify(health));
  check("公开 health 无运维细项", health && !("db" in health) && !("backup" in health) && !("ai" in health));
  const detail = await (await fetch(`${base}/health`,
    { headers: { "x-health-token": "test-health-token" } })).json();
  check("运维令牌可看 health 细项", Boolean(detail.db && detail.backup));

  // 触发初始管理员创建（authStatus 会 ensure）
  await action("authStatus", {});
  const pwFile = join(dataDir, "initial-admin-password.txt");
  check("随机初始密码落盘", existsSync(pwFile));
  check("初始密码文件 0600", existsSync(pwFile) && (statSync(pwFile).mode & 0o777) === 0o600);
  const initialPw = existsSync(pwFile)
    ? readFileSync(pwFile, "utf8").trim().split("\n")[1] : "";
  check("随机初始密码 20 位且非公开默认值",
    initialPw.length === 20 && initialPw !== "admin123456", initialPw.length);
  const oldLogin = await action("login", { account: "admin", password: "admin123456" });
  check("旧公开默认口令登不进", !oldLogin.body.data?.sessionToken);
  const noUser = await action("login", { account: "no-such-user", password: "whatever123" });
  check("登录防枚举同文案",
    oldLogin.body.data?.message === noUser.body.data?.message
    && /账号或密码不正确/.test(noUser.body.data?.message || ""),
    JSON.stringify([oldLogin.body.data?.message, noUser.body.data?.message]));

  const login = await action("login", { account: "admin", password: initialPw });
  const admin0 = login.body.data?.sessionToken || "";
  check("随机初始密码可登录且须改密",
    Boolean(admin0) && login.body.data?.user?.mustChangePassword === true);
  await action("changeAccountPassword", {
    sessionToken: admin0, currentPassword: initialPw,
    newPassword: "TestPass123!", confirmPassword: "TestPass123!",
  });
  const relogin = await action("login", { account: "admin", password: "TestPass123!" });
  const admin = relogin.body.data?.sessionToken || "";
  check("改密后可登录", Boolean(admin));

  // 建普通客服并验 getSettings 脱敏：先给设置塞敏感展示字段
  const gs = await action("getSettings", { sessionToken: admin });
  const settings = gs.body.data.settings;
  settings.httpTools = [{
    id: "t1", name: "查订单", description: "", url: "https://api.example.com/order",
    method: "GET", authType: "bearer", authValue: "secret-token", hasAuth: false,
    params: [], enabled: true,
  }];
  settings.verifySmsUrl = "https://sms.example.com/send";
  settings.updateServerUrl = "https://update.example.com";
  settings.embed.allowedOrigins = ["https://www.example.com"];
  const save = await action("saveSettings", { sessionToken: admin, settings });
  check("保存白名单等设置", save.body.data?.ok === true, JSON.stringify(save.body).slice(0, 200));

  const embedRes = await fetch(`${base}/?juzhong-embed=1`);
  const csp = embedRes.headers.get("content-security-policy") || "";
  check("嵌入窗 frame-ancestors 只放行白名单",
    csp.includes("https://www.example.com") && !csp.includes("*"), csp);

  const add = await action("createAccount", {
    sessionToken: admin, account: "agent1@example.com", name: "客服一",
    role: "agent", password: "AgentPass123!",
  });
  check("添加普通客服", !add.body.error, JSON.stringify(add.body).slice(0, 200));
  const agentLogin = await action("login", { account: "agent1@example.com", password: "AgentPass123!" });
  const agent0 = agentLogin.body.data?.sessionToken || "";
  if (agentLogin.body.data?.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: agent0, currentPassword: "AgentPass123!",
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
  }
  const agentRelogin = await action("login", {
    account: "agent1@example.com",
    password: agentLogin.body.data?.user?.mustChangePassword ? "AgentPass456!" : "AgentPass123!",
  });
  const agent = agentRelogin.body.data?.sessionToken || "";
  check("普通客服可登录", Boolean(agent), JSON.stringify(agentRelogin.body).slice(0, 200));
  const agentSettings = (await action("getSettings", { sessionToken: agent })).body.data?.settings;
  check("普通客服看不到 AI 工具/验证码/更新地址",
    agentSettings && agentSettings.httpTools.length === 0
    && agentSettings.verifySmsUrl === "" && agentSettings.updateServerUrl === "",
    JSON.stringify(agentSettings && {
      tools: agentSettings.httpTools.length,
      sms: agentSettings.verifySmsUrl, upd: agentSettings.updateServerUrl,
    }));
  const adminSettings = (await action("getSettings", { sessionToken: admin })).body.data?.settings;
  check("管理员仍可见工具地址（凭证清空）",
    adminSettings?.httpTools[0]?.url === "https://api.example.com/order"
    && adminSettings.httpTools[0].authValue === "");

  // 验证码防枚举：未配置发送服务时先配假服务地址再测存在/不存在同文案
  const s2 = adminSettings;
  s2.verifyEmailUrl = "https://mail.example.com/send";
  await action("saveSettings", { sessionToken: admin, settings: s2 });
  const codeNoUser = await action("sendVerificationCode",
    { target: "nobody@example.com", purpose: "login" });
  check("验证码无账号也回已发送（防枚举）",
    codeNoUser.body.data?.ok === true
    && /验证码已发送/.test(codeNoUser.body.data?.message || ""),
    JSON.stringify(codeNoUser.body).slice(0, 200));
} finally {
  proc.kill("SIGTERM");
  await Promise.race([proc.exited, Bun.sleep(5000)]);
  try { proc.kill("SIGKILL"); } catch {}
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\ntest-v273-security: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
