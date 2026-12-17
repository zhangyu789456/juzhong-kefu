#!/usr/bin/env bun
/** v2.5.1 中危安全清仓回归（M1-1：权限收紧/AI配额/图片鉴权/密钥加密/专业版拦截）。
    临时目录起服务；含旧明文密钥迁移与试用到期（标准版）拦截验证。 */
import { mkdtempSync, rmSync, readFileSync, statSync, existsSync } from "node:fs";
import { tmpdir } from "node:os"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const check = (n, c, x = "") => { c ? (passed++, console.log(`  ✓ ${n}`)) : (failed++, console.log(`  ✗ ${n} ${x}`)); };

// 静态：专业版补齐点与加密/签名实现存在（标准版动态验证在下方试用到期阶段）
const actions = readFileSync(join(ROOT, "server/src/actions.ts"), "utf8");
for (const [name, feat] of [["moveTriggerRule", "triggers"], ["clearTriggerLogs", "triggers"],
  ["sampleConversation", "aiQa"], ["confirmAfterSaleVoucher", "funds"],
  ["exportLedgerCsv", "funds"], ["getLiveKitToken", "calls"], ["getVisitorHistory", "visitorMonitor"]]) {
  const at = actions.indexOf(`${name}: defineAction`);
  check(`${name} 有 requirePro(${feat})`, at >= 0 && actions.slice(at, at + 1600).includes(`requirePro(ctx, "${feat}")`));
}
const secretCore = readFileSync(join(ROOT, "server/src/secret-core.ts"), "utf8");
check("密钥 AES-256-GCM", secretCore.includes("aes-256-gcm"));
check("图片 HMAC 签名校验", secretCore.includes("verifyBlobSignature") && secretCore.includes("timingSafeEqual"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v242-"));
const port = 35400 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
let proc = null;
function startServer(extraEnv = {}) {
  const env = { ...process.env, INITIAL_ADMIN_PASSWORD: "admin123456", HEALTH_DETAIL_TOKEN: "test-health-token", PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir };
  for (const k of Object.keys(env)) if (k.startsWith("LLM_")) delete env[k];
  proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")],
    { cwd: ROOT, env: { ...env, ...extraEnv }, stdout: "pipe", stderr: "pipe" });
  for (const s of [proc.stdout, proc.stderr]) void (async () => {
    const r = s.getReader(); for (;;) { const { done } = await r.read(); if (done) break; }
  })();
}
async function stopServer() {
  if (!proc) return;
  proc.kill("SIGTERM");
  await Promise.race([proc.exited, Bun.sleep(5000)]);
  try { proc.kill("SIGKILL"); } catch {}
  proc = null;
}
async function waitHealth() {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } }); if (r.ok) return await r.json(); } catch {}
    await Bun.sleep(200);
  }
  return null;
}
async function action(name, args = {}) {
  const r = await fetch(`${base}/actions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const errOf = (r) => r.status !== 200 || Boolean(r.body.error);
function readDb() {
  const db = new Database(join(dataDir, "juzhong.db"), { readonly: true });
  const row = db.query("SELECT data, pay_api_key FROM settings WHERE id=1").get();
  db.close(); return row;
}

try {
  startServer();
  const health = await waitHealth();
  check("health 当前版本", health?.version === CUR, JSON.stringify(health?.version));
  check("health ai 配额字段", health?.ai?.dailyLimit === 5000 && health?.ai?.usedToday === 0, JSON.stringify(health?.ai));

  const login = await action("login", { account: "admin", password: "admin123456" });
  const admin = login.body.data?.sessionToken || "";
  check("管理员登录", Boolean(admin));
  await action("changeAccountPassword", { sessionToken: admin, currentPassword: "admin123456", newPassword: "TestPass123!", confirmPassword: "TestPass123!" });

  // 密钥加密落库（支付 + 设置 JSON）
  await action("savePayConfig", { sessionToken: admin, provider: "alipay", merchantId: "test-app-id-1234", apiKey: "PAY-SECRET-MARKER" });
  const gs = await action("getSettings", { sessionToken: admin });
  const settings = gs.body.data.settings;
  settings.wechatAppSecret = "WECHAT-SECRET-MARKER";
  settings.httpTools = [{ id: "t1", name: "工具", description: "", url: "https://example.com/x", method: "GET", authType: "bearer", authValue: "TOOL-SECRET-MARKER", hasAuth: false, params: [], enabled: false }];
  const save = await action("saveSettings", { sessionToken: admin, settings });
  check("saveSettings 成功", !errOf(save), JSON.stringify(save.body).slice(0, 200));
  const row1 = readDb();
  check("支付密钥密文落库", String(row1.pay_api_key).startsWith("enc:v1:") && !String(row1.pay_api_key).includes("PAY-SECRET-MARKER"));
  check("设置密钥密文落库", row1.data.includes("enc:v1:") && !row1.data.includes("WECHAT-SECRET-MARKER") && !row1.data.includes("TOOL-SECRET-MARKER"));
  const gs2 = await action("getSettings", { sessionToken: admin });
  check("密钥不回读只给标记", gs2.body.data.settings.wechatAppSecret === "" && gs2.body.data.settings.hasWechatSecret === true
    && gs2.body.data.settings.httpTools[0].authValue === "" && gs2.body.data.settings.httpTools[0].hasAuth === true);
  check("主密钥文件 0600", existsSync(join(dataDir, ".master-key")) && (statSync(join(dataDir, ".master-key")).mode & 0o777) === 0o600);

  // 图片签名 URL
  const start = await action("visitorStart", { visitorName: "访客甲" });
  const convId = start.body.data.id, vtok = start.body.data.visitorToken;
  const img = await action("sendImageMessage", { visitorToken: vtok, conversationId: convId, senderRole: "visitor", dataBase64: PNG_1PX, mimeType: "image/png" });
  const signed = img.body.data?.imageUrl || "";
  check("发图返回签名 URL", signed.includes("/blobs/") && signed.includes("sig=") && signed.includes("exp="), signed);
  check("签名 URL 可看图", (await fetch(base + signed)).status === 200);
  const unsigned = signed.split("?")[0];
  check("无签名直链 404", (await fetch(base + unsigned)).status === 404);
  check("篡改签名 404", (await fetch(base + signed.replace(/sig=[^&]+/, "sig=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"))).status === 404);
  check("篡改过期时间 404", (await fetch(base + signed.replace(/exp=\d+/, "exp=9999999999"))).status === 404);
  const conv = await action("getConversation", { id: convId, visitorToken: vtok });
  const msgImg = (conv.body.data.messages || []).find((m) => m.kind === "image")?.imageUrl || "";
  check("历史消息读时重签可看", msgImg.includes("sig=") && (await fetch(base + msgImg)).status === 200, msgImg);
  // 头像签名
  await action("setAvatar", { sessionToken: admin, name: "管理员", dataBase64: PNG_1PX, mimeType: "image/png" });
  const gs3 = await action("getSettings", { sessionToken: admin });
  const avatarUrl = gs3.body.data.settings.avatarUrls["管理员"] || "";
  check("头像签名 URL 可看、无签名 404", avatarUrl.includes("sig=")
    && (await fetch(base + avatarUrl)).status === 200
    && (await fetch(base + avatarUrl.split("?")[0])).status === 404, avatarUrl);

  // 普通客服权限边界
  await action("createAccount", { sessionToken: admin, account: "agent1@example.com", name: "客服甲", role: "agent", password: "AgentPass123" });
  const alogin = await action("login", { account: "agent1@example.com", password: "AgentPass123" });
  const agent = alogin.body.data?.sessionToken || "";
  await action("changeAccountPassword", { sessionToken: agent, currentPassword: "AgentPass123", newPassword: "AgentPass456!", confirmPassword: "AgentPass456!" });
  check("普通客服改他人头像被拒", errOf(await action("setAvatar", { sessionToken: agent, name: "管理员", dataBase64: PNG_1PX, mimeType: "image/png" })));
  check("普通客服改自己头像可", !errOf(await action("setAvatar", { sessionToken: agent, name: "客服甲", dataBase64: PNG_1PX, mimeType: "image/png" })));
  check("普通客服看黑名单被拒", errOf(await action("listBlocklist", { sessionToken: agent })));
  check("普通客服检查更新被拒", errOf(await action("checkUpdate", { sessionToken: agent })));
  const payAgent = await action("getPayConfig", { sessionToken: agent });
  check("普通客服不见商户号", payAgent.body.data?.merchantIdMasked === "" && payAgent.body.data?.hasApiKey === true, JSON.stringify(payAgent.body.data));
  // 管理员接待后，普通客服不能拉黑该会话访客
  await action("agentSend", { sessionToken: admin, conversationId: convId, body: "您好，我来处理" });
  check("普通客服拉黑他人接待会话被拒", errOf(await action("blockVisitor", { sessionToken: agent, conversationId: convId, reason: "x", days: 7 })));

  // 旧明文迁移：停服后把密钥改回明文，重启读取应自动加密且功能不变
  await stopServer();
  {
    const db = new Database(join(dataDir, "juzhong.db"));
    const row = db.query("SELECT data FROM settings WHERE id=1").get();
    const data = JSON.parse(row.data);
    data.wechatAppSecret = "LEGACY-PLAIN-MARKER";
    db.query("UPDATE settings SET data=?, pay_api_key=? WHERE id=1")
      .run(JSON.stringify(data), "LEGACY-PAY-MARKER");
    db.close();
  }
  startServer();
  await waitHealth();
  const login2 = await action("login", { account: "admin", password: "TestPass123!" });
  const admin2 = login2.body.data?.sessionToken || "";
  const gs4 = await action("getSettings", { sessionToken: admin2 });
  check("旧明文密钥仍可用（has 标记）", gs4.body.data.settings.hasWechatSecret === true);
  const pay2 = await action("getPayConfig", { sessionToken: admin2 });
  check("旧明文支付密钥仍可用", pay2.body.data?.hasApiKey === true && pay2.body.data?.configured === true);
  const row2 = readDb();
  check("旧明文已自动迁移为密文", !row2.data.includes("LEGACY-PLAIN-MARKER")
    && String(row2.pay_api_key).startsWith("enc:v1:") && !String(row2.pay_api_key).includes("LEGACY-PAY-MARKER"));

  // 标准版（试用到期）专业版拦截补齐
  await stopServer();
  {
    const db = new Database(join(dataDir, "juzhong.db"));
    const row = db.query("SELECT data FROM settings WHERE id=1").get();
    const data = JSON.parse(row.data);
    data.trialStartedAt = new Date(Date.now() - 30 * 86400000).toISOString();
    db.query("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify(data));
    db.close();
  }
  // AI 配额：mock 大模型 + 每日上限 2
  let llmHits = 0;
  const mock = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch() {
    llmHits++;
    return Response.json({ choices: [{ message: { content: JSON.stringify({ text: "润色后文本" }) } }] });
  } });
  const llmEnv = {
    LLM_BASE_URL: `http://127.0.0.1:${mock.port}/v1`, LLM_API_KEY: "test-key",
    LLM_MODEL: "mock", LLM_DAILY_LIMIT: "2",
  };
  startServer(llmEnv);
  const health2 = await waitHealth();
  check("标准版 health 正常", health2?.version === CUR);
  const login3 = await action("login", { account: "admin", password: "TestPass123!" });
  const admin3 = login3.body.data?.sessionToken || "";
  for (const [name, args] of [
    ["moveTriggerRule", { id: 1, direction: "up" }],
    ["clearTriggerLogs", {}],
    ["sampleConversation", { conversationId: convId }],
    ["confirmAfterSaleVoucher", { afterSaleId: 1, voucherNo: "V1" }],
    ["exportLedgerCsv", {}],
    ["getLiveKitToken", { sessionId: 1 }],
    ["getVisitorHistory", { visitorId: "whoever" }],
  ]) {
    const r = await action(name, { sessionToken: admin3, ...args });
    check(`标准版 ${name} 被专业版拦截`, errOf(r) && String(r.body.error || "").includes("专业版"), JSON.stringify(r.body).slice(0, 160));
  }
  const p1 = await action("polishReply", { sessionToken: admin3, text: "你好" });
  const p2 = await action("polishReply", { sessionToken: admin3, text: "你好" });
  const p3 = await action("polishReply", { sessionToken: admin3, text: "你好" });
  check("AI 配额内正常调用", p1.body.data?.polished === true && p2.body.data?.polished === true);
  check("AI 超每日配额降级不调用", p3.body.data?.polished === false && llmHits === 2, `hits=${llmHits}`);
  const health3 = await (await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } })).json();
  check("health ai 用量=2/2", health3.ai.usedToday === 2 && health3.ai.dailyLimit === 2, JSON.stringify(health3.ai));
  // 重启不清零
  await stopServer(); startServer(llmEnv); await waitHealth();
  const login4 = await action("login", { account: "admin", password: "TestPass123!" });
  const p4 = await action("polishReply", { sessionToken: login4.body.data?.sessionToken || "", text: "你好" });
  check("AI 配额重启不清零", p4.body.data?.polished === false && llmHits === 2, `hits=${llmHits}`);
  mock.stop(true);
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`v2.5.1 security: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
