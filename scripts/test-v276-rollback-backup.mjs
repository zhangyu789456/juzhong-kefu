#!/usr/bin/env bun
/** v2.7.6 回归：备份完整性校验/恢复演练接口（管理员鉴权、清单哈希、
    篡改检出、演练目录清理、health 记录）+ 在线更新回滚含数据库
    （假更新服务签发坏新版（当前版 patch+1，动态推导）改库后健康检查失败，假 PM2 配合
    看护停服恢复：程序/migrations/数据库全部回到更新前，失败版库
    另存保留）。临时目录起服务，不碰生产数据。 */
import {
  mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync,
  readdirSync, mkdirSync, cpSync, chmodSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { Database } from "bun:sqlite";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
/* 动态版本号：当前版读 package.json，坏新版 = patch+1，
   发新版时本测试不用再改硬编码版本/快照路径 */
const VERSION = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
const NEXT_VERSION = VERSION.replace(/\.(\d+)$/, (_, n) => `.${Number(n) + 1}`);
const MIGRATION_COUNT = readdirSync(join(ROOT, "migrations"))
  .filter((f) => f.endsWith(".sql")).length;
let passed = 0, failed = 0;
const check = (n, c, x = "") => { c ? (passed++, console.log(`  ✓ ${n}`)) : (failed++, console.log(`  ✗ ${n} ${x}`)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitHealth(base, version, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2000) });
      if (r.ok) {
        const h = await r.json();
        if (!version || h.version === version) return h;
      }
    } catch {}
    await sleep(300);
  }
  return null;
}
function makeAction(base) {
  return async (name, args = {}) => {
    const r = await fetch(`${base}/actions`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: name, args }),
    });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
}
async function adminLogin(action) {
  const login = await action("login", { account: "admin", password: "InitialPass123!" });
  const t0 = login.body.data?.sessionToken || "";
  await action("changeAccountPassword", {
    sessionToken: t0, currentPassword: "InitialPass123!",
    newPassword: "TestPass123!", confirmPassword: "TestPass123!",
  });
  const relogin = await action("login", { account: "admin", password: "TestPass123!" });
  return relogin.body.data?.sessionToken || "";
}

/* ---------- 第一部分：备份校验 / 恢复演练 ---------- */
const dataDirA = mkdtempSync(join(tmpdir(), "juzhong-v276-a-"));
const portA = 38600 + Math.floor(Math.random() * 300);
const baseA = `http://127.0.0.1:${portA}`;
const procA = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(portA), HOST: "127.0.0.1", DATA_DIR: dataDirA,
    INITIAL_ADMIN_PASSWORD: "InitialPass123!", HEALTH_DETAIL_TOKEN: "test-health-token" },
  stdout: "pipe", stderr: "pipe",
});
for (const s of [procA.stdout, procA.stderr]) void (async () => {
  const r = s.getReader(); for (;;) { const { done } = await r.read(); if (done) break; }
})();
try {
  const health = await waitHealth(baseA, VERSION);
  check(`health version ${VERSION}`, health?.version === VERSION, JSON.stringify(health));
  const action = makeAction(baseA);
  const admin = await adminLogin(action);
  check("管理员登录", Boolean(admin));
  const ver = await action("getVersionInfo", { sessionToken: admin });
  check(`版本历史首条 ${VERSION}`,
    ver.body.data?.currentVersion === VERSION && ver.body.data?.history?.[0]?.version === VERSION,
    JSON.stringify(ver.body).slice(0, 200));

  /* 手动备份可能撞启动自动备份：v2.7.12 起服务端排队等待，
     测试侧仍带重试兜底（旧版 409 时等自动备份完成再备） */
  let bk = null, bkBody = {};
  for (let i = 0; i < 20; i++) {
    bk = await fetch(`${baseA}/admin/backup`, {
      method: "POST", headers: { "x-session-token": admin },
    });
    bkBody = await bk.json().catch(() => ({}));
    if (bk.status === 200) break;
    await sleep(1500);
  }
  check("手动备份成功", bk.status === 200 && bkBody.ok === true, JSON.stringify(bkBody).slice(0, 200));

  const verify = async (headers, body) => {
    const r = await fetch(`${baseA}/admin/backup/verify`, {
      method: "POST", headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  const noTok = await verify({});
  check("无令牌校验被拒绝", noTok.status === 401, String(noTok.status));
  const badStamp = await verify({ "x-session-token": admin }, { stamp: "../etc" });
  check("非法 stamp 被拒绝", badStamp.status === 400, String(badStamp.status));
  const missing = await verify({ "x-session-token": admin }, { stamp: "20200101-000000" });
  check("不存在的备份 404", missing.status === 404, String(missing.status));

  const v1 = await verify({ "x-session-token": admin }, { stamp: bkBody.stamp });
  check("备份校验全部通过", v1.status === 200 && v1.body.ok === true
    && v1.body.checks?.every((c) => c.ok),
    JSON.stringify(v1.body).slice(0, 500));
  check("校验含恢复演练项",
    (v1.body.checks ?? []).some((c) => c.name.includes("恢复演练") && c.ok));
  check("校验含 blobs 包项",
    (v1.body.checks ?? []).some((c) => c.name.includes("blobs") && c.ok));
  check("校验计数含账号/迁移", (v1.body.counts?.accounts ?? 0) >= 1
    && (v1.body.counts?.migrations ?? 0) >= MIGRATION_COUNT, JSON.stringify(v1.body.counts));
  check("演练目录已清理",
    !readdirSync(join(dataDirA, "backups")).some((f) => f.startsWith(".drill-")));
  const healthDetail = await (await fetch(`${baseA}/health`,
    { headers: { "x-health-token": "test-health-token" } })).json();
  check("health 记录最近校验结果",
    healthDetail?.backup?.verify?.ok === true
    && healthDetail?.backup?.verify?.stamp === bkBody.stamp,
    JSON.stringify(healthDetail?.backup?.verify));

  // 篡改备份库一个字节：哈希必须检出，恢复原字节后重新通过
  const dbBackup = join(dataDirA, "backups", `juzhong-${bkBody.stamp}.db`);
  const original = readFileSync(dbBackup);
  const tampered = Buffer.from(original);
  tampered[200] ^= 0xff;
  writeFileSync(dbBackup, tampered);
  const v2 = await verify({ "x-session-token": admin }, { stamp: bkBody.stamp });
  check("篡改备份被检出 ok=false", v2.body.ok === false
    && (v2.body.checks ?? []).some((c) => !c.ok && c.detail.includes("SHA-256")),
    JSON.stringify(v2.body.checks).slice(0, 400));
  writeFileSync(dbBackup, original);
  const v3 = await verify({ "x-session-token": admin });
  check("恢复原文件后缺省验最新一份通过", v3.body.ok === true && v3.body.stamp === bkBody.stamp);
} finally {
  procA.kill("SIGTERM");
  await Promise.race([procA.exited, sleep(5000)]);
  try { procA.kill("SIGKILL"); } catch {}
  rmSync(dataDirA, { recursive: true, force: true });
}

/* ---------- 第二部分：在线更新回滚含数据库 ---------- */
// 最小 ZIP（stored）写入器，造签名更新包用
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function makeZip(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    chunks.push(local, nameBuf, data);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6);
    cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24); cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cdSize = central.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdSize, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, ...central, eocd]);
}

const deployRoot = mkdtempSync(join(tmpdir(), "juzhong-v276-deploy-"));
const binDir = join(deployRoot, "fake-bin");
mkdirSync(binDir, { recursive: true });
cpSync(join(ROOT, "server.bundle.mjs"), join(deployRoot, "server.bundle.mjs"));
cpSync(join(ROOT, "public"), join(deployRoot, "public"), { recursive: true });
cpSync(join(ROOT, "migrations"), join(deployRoot, "migrations"), { recursive: true });
const dataDirB = join(deployRoot, "data");
const portB = 39000 + Math.floor(Math.random() * 300);
const updPort = 39400 + Math.floor(Math.random() * 300);
const baseB = `http://127.0.0.1:${portB}`;

// 坏新版：改库（建表+记新迁移）后健康检查恒失败
let brokenBundle = `
import { Database } from "bun:sqlite";
import { join } from "node:path";
const db = new Database(join(process.env.DATA_DIR, "juzhong.db"));
db.exec("CREATE TABLE IF NOT EXISTS bad_marker_v277 (x TEXT)");
db.exec("INSERT INTO bad_marker_v277 VALUES ('bad')");
db.query("INSERT INTO __migrations (name, applied_at) VALUES ('__FAKE_MIGRATION__', ?) ON CONFLICT(name) DO NOTHING").run(Date.now());
db.close();
Bun.serve({ port: Number(process.env.PORT), hostname: "127.0.0.1",
  fetch: () => Response.json({ ok: false, version: "__NEXT__" }, { status: 500 }) });
`;
const migrationNames = readdirSync(join(deployRoot, "migrations"))
  .filter((f) => f.endsWith(".sql")).sort();
const fakeMigration = `${String(
  Math.max(...migrationNames.map((n) => parseInt(n, 10) || 0)) + 1,
).padStart(4, "0")}_fake.sql`;
brokenBundle = brokenBundle.replace("__FAKE_MIGRATION__", fakeMigration)
  .replace("__NEXT__", NEXT_VERSION);
const zip = makeZip([
  { name: "server.bundle.mjs", data: Buffer.from(brokenBundle) },
  { name: "public/index.html", data: Buffer.from(`<html>bad ${NEXT_VERSION}</html>`) },
  ...migrationNames.map((n) => ({
    name: `migrations/${n}`, data: Buffer.from("-- fake migration\n"),
  })),
  { name: `migrations/${fakeMigration}`, data: Buffer.from("CREATE TABLE bad_marker_v277 (x TEXT);\n") },
]);
const zipSha = createHash("sha256").update(zip).digest("hex");
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();
const payload = ["juzhong-update-v1", "server", NEXT_VERSION, "stable", "all",
  zipSha, String(zip.length)].join("\n");
const signature = sign(null, Buffer.from(payload, "utf8"), privateKey).toString("base64");
const updateServer = Bun.serve({
  port: updPort, hostname: "127.0.0.1",
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/api/updates/check") {
      return Response.json({
        ok: true, updateAvailable: true, latestVersion: NEXT_VERSION, changelog: ["坏版演练"],
        forced: false, downloadUrl: "/pkg.zip", sha256: zipSha, size: zip.length,
        signature, keyId: "ed25519-1", channel: "stable",
      });
    }
    if (url.pathname === "/pkg.zip") return new Response(zip);
    return new Response("not found", { status: 404 });
  },
});

// 假 PM2：stop/restart/start 管理 pid 文件里的服务进程
const pm2ConfigPath = join(deployRoot, "fake-pm2.json");
const serverEnv = {
  ...process.env, PORT: String(portB), HOST: "127.0.0.1", DATA_DIR: dataDirB,
  INITIAL_ADMIN_PASSWORD: "InitialPass123!", HEALTH_DETAIL_TOKEN: "test-health-token",
  UPDATE_SERVER_URL: `http://127.0.0.1:${updPort}`, UPDATE_PUBLIC_KEY: publicPem,
  PM2_APP_NAME: "juzhong-test", PATH: `${binDir}:${process.env.PATH}`,
  FAKE_PM2_CONFIG: pm2ConfigPath,
};
writeFileSync(pm2ConfigPath, JSON.stringify({
  pidFile: join(deployRoot, "server.pid"), cwd: deployRoot, env: serverEnv,
  logFile: join(deployRoot, "server.log"),
}));
writeFileSync(join(binDir, "pm2"), `#!/usr/bin/env bun
import { readFileSync, writeFileSync, rmSync, openSync } from "node:fs";
import { spawn } from "node:child_process";
const cfg = JSON.parse(readFileSync(process.env.FAKE_PM2_CONFIG, "utf8"));
const cmd = process.argv[2];
function readPid() { try { return Number(readFileSync(cfg.pidFile, "utf8")) || 0; } catch { return 0; } }
function alive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }
async function stop() {
  const pid = readPid();
  if (pid && alive(pid)) {
    try { process.kill(pid, "SIGTERM"); } catch {}
    for (let i = 0; i < 100 && alive(pid); i++) await new Promise((r) => setTimeout(r, 100));
    if (alive(pid)) { try { process.kill(pid, "SIGKILL"); } catch {} }
  }
  rmSync(cfg.pidFile, { force: true });
}
if (cmd === "stop") { await stop(); process.exit(0); }
if (cmd === "restart" || cmd === "start") {
  await stop();
  const logFd = openSync(cfg.logFile, "a");
  const child = spawn("bun", ["server.bundle.mjs"],
    { cwd: cfg.cwd, env: cfg.env, detached: true, stdio: ["ignore", logFd, logFd] });
  writeFileSync(cfg.pidFile, String(child.pid));
  child.unref();
  process.exit(0);
}
process.exit(0);
`);
chmodSync(join(binDir, "pm2"), 0o755);
const pm2 = (cmd) => Bun.spawnSync([join(binDir, "pm2"), cmd, "juzhong-test"],
  { env: serverEnv, stdout: "pipe", stderr: "pipe" });

try {
  pm2("restart");
  const health = await waitHealth(baseB, VERSION);
  check(`部署布局服务启动 ${VERSION}`, health?.version === VERSION, JSON.stringify(health));
  const action = makeAction(baseB);
  const admin = await adminLogin(action);
  check("部署布局管理员登录", Boolean(admin));
  const tx = await action("createTransaction", {
    sessionToken: admin, orderNo: "V276-ORDER-1", sellerName: "卖家甲",
    buyerName: "买家乙", productName: "回滚演练商品", amountCents: 10000,
  });
  check("更新前建订单标记", Boolean(tx.body.data?.transaction?.id),
    JSON.stringify(tx.body).slice(0, 200));

  const chk = await action("checkUpdate", { sessionToken: admin });
  check(`检查到坏新版 ${NEXT_VERSION}`, chk.body.data?.status === "update_available"
    && chk.body.data?.latestVersion === NEXT_VERSION, JSON.stringify(chk.body).slice(0, 300));
  const applied = await action("applyUpdate", { sessionToken: admin, version: NEXT_VERSION });
  check("安装坏新版被接受（将触发看护回滚）", applied.body.data?.ok === true,
    JSON.stringify(applied.body).slice(0, 300));

  // 等看护：3 次健康失败 -> 停服 -> 恢复程序/migrations/数据库 -> 重启旧版
  const updatesDir = join(dataDirB, "updates");
  const failedRecord = join(updatesDir, `update-failed-${NEXT_VERSION}.json`);
  let rolled = null;
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    if (existsSync(failedRecord)) {
      const h = await waitHealth(baseB, VERSION, 15000);
      if (h) { rolled = h; break; }
    }
    await sleep(1000);
  }
  check(`回滚后健康检查回到 ${VERSION}`, rolled?.version === VERSION);
  const failedJson = existsSync(failedRecord)
    ? JSON.parse(readFileSync(failedRecord, "utf8")) : {};
  check("失败记录明示数据库已恢复", failedJson.dbRestored === true,
    JSON.stringify(failedJson));
  check("失败版数据库另存保留", Boolean(failedJson.failedDbPreserved)
    && existsSync(join(updatesDir, failedJson.failedDbPreserved || "")),
    JSON.stringify(failedJson));
  if (failedJson.failedDbPreserved) {
    const fdb = new Database(join(updatesDir, failedJson.failedDbPreserved),
      { readonly: true });
    const bad = fdb.query(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='bad_marker_v277'").get();
    fdb.close();
    check("另存的失败版库含坏版改动", Boolean(bad));
  }
  check("pending 标记已清理", !existsSync(join(updatesDir, `pending-${NEXT_VERSION}.json`)));
  check("新版迁移文件已删除", !existsSync(join(deployRoot, "migrations", fakeMigration)));
  const snapshotPath = join(updatesDir, `backup-${VERSION}`, "juzhong.db");
  check("更新前数据库快照保留", existsSync(snapshotPath));
  if (existsSync(snapshotPath)) {
    const sdb = new Database(snapshotPath, { readonly: true });
    const integrity = sdb.query("PRAGMA integrity_check").get();
    const bad = sdb.query(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='bad_marker_v277'").get();
    sdb.close();
    check("快照完整且无坏版改动",
      Object.values(integrity)[0] === "ok" && !bad);
  }
  // 线上库：坏表不存在、更新前订单在、更新前会话仍有效
  const live = new Database(join(dataDirB, "juzhong.db"), { readonly: true });
  const liveBad = live.query(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='bad_marker_v277'").get();
  const liveMig = live.query(
    "SELECT name FROM __migrations WHERE name = ?").get(fakeMigration);
  live.close();
  check("线上库无坏表/无坏迁移记录", !liveBad && !liveMig);
  const txs = await action("listTransactions", { sessionToken: admin });
  check("更新前会话与订单在回滚后仍在",
    (txs.body.data?.items ?? []).some((t) => t.orderNo === "V276-ORDER-1"),
    JSON.stringify(txs.body).slice(0, 300));
} finally {
  pm2("stop");
  updateServer.stop(true);
  await sleep(500);
  rmSync(deployRoot, { recursive: true, force: true });
}
console.log(`\nv2.7.6 回归: ${passed} 通过, ${failed} 失败`);
process.exit(failed ? 1 : 0);
