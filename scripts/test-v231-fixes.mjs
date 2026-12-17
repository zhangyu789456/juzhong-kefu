#!/usr/bin/env bun
/** v2.3.1 回归：伪造/缺失 visitorToken 返回 401（非 500）、首份备份启动后尽快生成、package-lock.json 已 gitignore。临时目录跑，不碰真实 data/。 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const check = (n, c, x = "") => { c ? (passed++, console.log(`  ✓ ${n}`)) : (failed++, console.log(`  ✗ ${n} ${x}`)); };
check(".gitignore 含 package-lock.json", readFileSync(join(ROOT, ".gitignore"), "utf8").split("\n").includes("package-lock.json"));
const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v231-"));
const port = 34600 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
const t0 = Date.now();
const proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], { cwd: ROOT, env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir }, stdout: "pipe", stderr: "pipe" });
for (const s of [proc.stdout, proc.stderr]) void (async () => { const r = s.getReader(); for (;;) { const { done } = await r.read(); if (done) break; } })();
async function action(name, args = {}) {
  const r = await fetch(`${base}/actions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
try {
  let health = null;
  for (let i = 0; i < 100 && !health; i++) { try { const r = await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } }); if (r.ok) health = await r.json(); } catch {} if (!health) await Bun.sleep(200); }
  check("health 版本（当前版本）", health?.version === CUR, JSON.stringify(health));
  const start = await action("visitorStart", { visitorName: "测试访客" });
  check("visitorStart 成功签发令牌", start.status === 200 && !!start.body.data?.visitorToken, JSON.stringify(start));
  const id = start.body.data.id;
  const forged = await action("visitorSend", { conversationId: id, body: "hi", visitorToken: "forged-token-123" });
  check("伪造 visitorToken 返回 401", forged.status === 401, `status=${forged.status} ${JSON.stringify(forged.body)}`);
  const missing = await action("visitorSend", { conversationId: id, body: "hi", visitorToken: "" });
  check("缺失 visitorToken 返回 401", missing.status === 401, `status=${missing.status}`);
  const ok = await action("visitorSend", { conversationId: id, body: "你好", visitorToken: start.body.data.visitorToken });
  check("真令牌仍可发消息", ok.status === 200, `status=${ok.status} ${JSON.stringify(ok.body)}`);
  let backupAt = 0;
  for (let i = 0; i < 50; i++) {
    const dir = join(dataDir, "backups");
    if (existsSync(dir) && readdirSync(dir).some((f) => /^juzhong-\d{8}-\d{6}\.db$/.test(f))) { backupAt = Date.now() - t0; break; }
    await Bun.sleep(200);
  }
  check("首份备份启动后 10 秒内生成", backupAt > 0 && backupAt < 10000, `backupAt=${backupAt}ms`);
  console.log(`  首份备份耗时 ${backupAt}ms`);
} finally {
  proc.kill("SIGTERM"); await Promise.race([proc.exited, Bun.sleep(5000)]); try { proc.kill("SIGKILL"); } catch {}
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`v2.3.1: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
