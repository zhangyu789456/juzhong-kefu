#!/usr/bin/env bun
/** v2.7.4 可靠性回归：settings 修订号乐观并发、消息发送幂等、
    备份原子发布（临时文件清理+清单哈希+完整性）、前端分包体积。
    临时目录起服务，不碰生产数据。 */
import { mkdtempSync, rmSync, readFileSync, existsSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const check = (n, c, x = "") => { c ? (passed++, console.log(`  ✓ ${n}`)) : (failed++, console.log(`  ✗ ${n} ${x}`)); };
const sha256 = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");
const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v274-"));
const port = 37800 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir,
  INITIAL_ADMIN_PASSWORD: "InitialPass123!" };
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

  await action("authStatus", {});
  const login = await action("login", { account: "admin", password: "InitialPass123!" });
  const admin0 = login.body.data?.sessionToken || "";
  check("初始密码可登录", Boolean(admin0), JSON.stringify(login.body).slice(0, 200));
  await action("changeAccountPassword", {
    sessionToken: admin0, currentPassword: "InitialPass123!",
    newPassword: "TestPass123!", confirmPassword: "TestPass123!",
  });
  const relogin = await action("login", { account: "admin", password: "TestPass123!" });
  const admin = relogin.body.data?.sessionToken || "";
  check("改密后可登录", Boolean(admin));

  // ---- settings 修订号乐观并发 ----
  const gs1 = await action("getSettings", { sessionToken: admin });
  const s1 = gs1.body.data.settings;
  check("getSettings 带修订号", Number.isInteger(s1.settingsRevision), String(s1.settingsRevision));
  const r0 = s1.settingsRevision;
  s1.welcome = "v274 并发测试欢迎语 A";
  const save1 = await action("saveSettings", { sessionToken: admin, settings: s1 });
  check("带当前修订号保存成功且修订号+1",
    save1.body.data?.ok === true && save1.body.data?.settingsRevision === r0 + 1,
    JSON.stringify(save1.body).slice(0, 200));
  // 另一个管理员拿着旧修订号整包保存：必须被拒，不能覆盖 A 的修改
  const stale = { ...s1, welcome: "v274 过期覆盖 B", settingsRevision: r0 };
  const saveStale = await action("saveSettings", { sessionToken: admin, settings: stale });
  check("过期修订号保存被拒（409 语义）",
    saveStale.body.data?.ok !== true && /已被其他管理员修改/.test(saveStale.body.error || ""),
    JSON.stringify(saveStale.body).slice(0, 200));
  const gs2 = await action("getSettings", { sessionToken: admin });
  check("被拒后设置仍是 A 的版本",
    gs2.body.data.settings.welcome === "v274 并发测试欢迎语 A"
    && gs2.body.data.settings.settingsRevision === r0 + 1);
  // 旧客户端不带修订号：兼容放行
  const legacy = { ...gs2.body.data.settings };
  delete legacy.settingsRevision;
  legacy.welcome = "v274 旧客户端保存";
  const saveLegacy = await action("saveSettings", { sessionToken: admin, settings: legacy });
  check("旧客户端不带修订号兼容保存", saveLegacy.body.data?.ok === true,
    JSON.stringify(saveLegacy.body).slice(0, 200));

  // ---- 消息发送幂等 ----
  const start = await action("visitorStart", { visitorName: "幂等测试访客" });
  const convId = start.body.data?.id, vtok = start.body.data?.visitorToken;
  check("访客开始对话", Boolean(convId && vtok), JSON.stringify(start.body).slice(0, 200));
  const vArgs = { conversationId: convId, body: "幂等问题：只应出现一次", visitorToken: vtok, clientMessageId: "v274-visitor-1" };
  const v1 = await action("visitorSend", vArgs);
  const v2 = await action("visitorSend", vArgs); // 网络重试同 id
  check("访客同 id 重发两次都成功", !v1.body.error && !v2.body.error,
    JSON.stringify([v1.body, v2.body]).slice(0, 200));
  const v3 = await action("visitorSend", { ...vArgs, clientMessageId: "v274-visitor-2" });
  check("访客新 id 同文案正常发送", !v3.body.error);
  const aArgs = { sessionToken: admin, conversationId: convId, body: "幂等回复：只应出现一次", clientMessageId: "v274-agent-1" };
  const a1 = await action("agentSend", aArgs);
  const a2 = await action("agentSend", aArgs);
  check("客服同 id 重发两次都成功", a1.body.data?.ok === true && a2.body.data?.ok === true,
    JSON.stringify([a1.body, a2.body]).slice(0, 200));
  const detail = await action("getConversation", { sessionToken: admin, id: convId });
  const msgs = detail.body.data?.messages || [];
  check("访客幂等消息只落一条（新 id 第二条）",
    msgs.filter((m) => m.body === "幂等问题：只应出现一次").length === 2,
    JSON.stringify(msgs.map((m) => m.body)));
  check("客服幂等回复只落一条",
    msgs.filter((m) => m.body === "幂等回复：只应出现一次").length === 1);

  // ---- 备份原子发布 ----
  const backupDir = join(dataDir, "backups");
  mkdirSync(backupDir, { recursive: true });
  const staleTmp = join(backupDir, "juzhong-20000101-000000.db.tmp-99999");
  writeFileSync(staleTmp, "half-written");
  const bk = await fetch(`${base}/admin/backup`, {
    method: "POST", headers: { "x-session-token": admin },
  });
  const bkBody = await bk.json().catch(() => ({}));
  check("管理员手动备份成功", bk.status === 200 && bkBody.ok === true,
    `${bk.status} ${JSON.stringify(bkBody).slice(0, 200)}`);
  check("残留半成品临时文件被清理", !existsSync(staleTmp));
  check("备份目录无 .tmp-* 残留",
    readdirSync(backupDir).every((f) => !/\.tmp-\d+$/.test(f)),
    readdirSync(backupDir).join(","));
  const manifest = JSON.parse(readFileSync(join(backupDir, bkBody.manifest), "utf8"));
  check("清单当前版本", manifest.version === CUR);
  for (const f of manifest.files) {
    const p = join(backupDir, f.name);
    check(`清单哈希一致 ${f.name}`, existsSync(p) && sha256(p) === f.sha256);
  }
  const dbFile = manifest.files.find((f) => f.name.endsWith(".db"));
  const checkDb = new Database(join(backupDir, dbFile.name), { readonly: true });
  const integrity = checkDb.query("PRAGMA integrity_check").get();
  checkDb.close();
  check("备份库完整性校验 ok", integrity?.integrity_check === "ok", JSON.stringify(integrity));

  // ---- 前端分包 ----
  const assets = readdirSync(join(ROOT, "public", "assets")).filter((f) => f.endsWith(".js"));
  const main = assets.find((f) => f.startsWith("main-"));
  const chunks = assets.filter((f) => f.startsWith("chunk-"));
  check("前端已分包（存在 chunk）", chunks.length >= 1, assets.join(","));
  check("首屏主包 < 1MB", Boolean(main) && statSync(join(ROOT, "public", "assets", main)).size < 1024 * 1024,
    main ? String(statSync(join(ROOT, "public", "assets", main)).size) : "no main");
} finally {
  proc.kill();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.7.4 回归: ${passed} 通过, ${failed} 失败`);
process.exit(failed ? 1 : 0);
