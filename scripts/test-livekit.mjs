#!/usr/bin/env bun
/** LiveKit 接入回归：未配置回退标记、已配置签发房间令牌（JWT 验签/claims）、伪造访客令牌拒绝。 */
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const check = (n, c, x = "") => { c ? (passed++, console.log(`  ✓ ${n}`)) : (failed++, console.log(`  ✗ ${n} ${x}`)); };

async function runServer(extraEnv, fn) {
  const dataDir = mkdtempSync(join(tmpdir(), "juzhong-lk-"));
  const port = 34800 + Math.floor(Math.random() * 400);
  const base = `http://127.0.0.1:${port}`;
  const proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
    cwd: ROOT, env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir, BACKUP_ENABLED: "false", ...extraEnv },
    stdout: "pipe", stderr: "pipe",
  });
  for (const s of [proc.stdout, proc.stderr]) void (async () => { const r = s.getReader(); for (;;) { const { done } = await r.read(); if (done) break; } })();
  const action = async (name, args = {}) => {
    const r = await fetch(`${base}/actions`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: name, args }) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  try {
    for (let i = 0; i < 100; i++) { try { const r = await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } }); if (r.ok) break; } catch {} await Bun.sleep(200); }
    const start = await action("visitorStart", { visitorName: "通话测试访客" });
    const convId = start.body.data.id, vt = start.body.data.visitorToken;
    const call = await action("startCall", { conversationId: convId, type: "voice", callerRole: "visitor", visitorToken: vt });
    check("访客发起通话", call.status === 200 && !!call.body.data?.call?.id, JSON.stringify(call));
    await fn(action, call.body.data.call.id, vt);
  } finally {
    proc.kill("SIGTERM"); await Promise.race([proc.exited, Bun.sleep(5000)]); try { proc.kill("SIGKILL"); } catch {}
    rmSync(dataDir, { recursive: true, force: true });
  }
}

await runServer({}, async (action, callId, vt) => {
  const r = await action("getLiveKitToken", { sessionId: callId, visitorToken: vt });
  check("未配置返回 configured=false（前端回退 P2P）", r.body.data?.configured === false, JSON.stringify(r));
});

const SECRET = "test-secret-for-livekit-signing-only";
await runServer({ LIVEKIT_URL: "wss://example.livekit.cloud", LIVEKIT_API_KEY: "APItestkey", LIVEKIT_API_SECRET: SECRET }, async (action, callId, vt) => {
  const r = await action("getLiveKitToken", { sessionId: callId, visitorToken: vt });
  const d = r.body.data ?? {};
  check("已配置返回 url/room/token", d.configured === true && d.url.startsWith("wss://") && d.room === `juzhong-call-${callId}` && !!d.token, JSON.stringify({ ...d, token: d.token ? "<jwt>" : "" }));
  const [h, p, sig] = (d.token ?? "").split(".");
  const expect = createHmac("sha256", SECRET).update(`${h}.${p}`).digest("base64url");
  check("JWT HS256 验签通过", sig === expect);
  const claims = JSON.parse(Buffer.from(p ?? "", "base64url").toString());
  check("claims 限定房间/发布/订阅/有效期", claims.iss === "APItestkey" && claims.video?.room === d.room && claims.video?.roomJoin && claims.video?.canPublish && claims.video?.canSubscribe && claims.exp > Date.now() / 1000, JSON.stringify(claims.video));
  check("密钥不下发", !JSON.stringify(r.body).includes(SECRET));
  const forged = await action("getLiveKitToken", { sessionId: callId, visitorToken: "forged-token-123" });
  check("伪造访客令牌拒绝取令牌", forged.status === 401 || !!forged.body.error, `status=${forged.status}`);
});
console.log(`livekit: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
