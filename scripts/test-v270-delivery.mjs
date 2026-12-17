#!/usr/bin/env bun
/** v2.7.0 交付演练：全新安装 → 默认密码强制修改拦截 → 访客咨询/
    客服回复/建工单 → 管理员手动备份+清单哈希校验 → 换目录恢复
    （数据库+blobs+主密钥）→ 新密码登录与数据完整。
    临时目录起服务，不碰生产数据。交付客户前跑一遍验包。 */
import {
  mkdtempSync, rmSync, readFileSync, existsSync, readdirSync,
  mkdirSync, copyFileSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { Database } from "bun:sqlite";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const check = (n, c, x = "") => { c ? (passed++, console.log(`  ✓ ${n}`)) : (failed++, console.log(`  ✗ ${n} ${x}`)); };

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v270-a-"));
const restoreDir = mkdtempSync(join(tmpdir(), "juzhong-v270-b-"));
const port = 36600 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
let proc = null;
function startServer(dir) {
  proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
    cwd: ROOT,
    env: { ...process.env, INITIAL_ADMIN_PASSWORD: "admin123456", HEALTH_DETAIL_TOKEN: "test-health-token", PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dir },
    stdout: "pipe", stderr: "pipe",
  });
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
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const errOf = (r) => r.status !== 200 || Boolean(r.body.error);
const sha256 = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");

try {
  startServer(dataDir);
  const health = await waitHealth();
  check("全新安装 health version=当前版本", health?.version === CUR, JSON.stringify(health?.version));
  check("health 明示主密钥不在备份内",
    health?.backup?.masterKey?.includedInBackup === false
    && health?.backup?.masterKey?.present === true, JSON.stringify(health?.backup?.masterKey));

  // 默认管理员登录 + 强制改密拦截
  const login = await action("login", { account: "admin", password: "admin123456" });
  const admin0 = login.body.data?.sessionToken || "";
  check("默认管理员可登录", Boolean(admin0), JSON.stringify(login.body).slice(0, 200));
  check("默认账号标记须改密码", login.body.data?.user?.mustChangePassword === true
    || login.body.data?.mustChangePassword === true, JSON.stringify(login.body.data).slice(0, 300));
  const blocked = await action("listConversations", { sessionToken: admin0, bucket: "all" });
  check("未改默认密码时工作台动作被拦截", errOf(blocked), JSON.stringify(blocked.body).slice(0, 200));
  const backupBlocked = await fetch(`${base}/admin/backup`, {
    method: "POST", headers: { "x-session-token": admin0 },
  });
  check("未改默认密码时手动备份被拒绝", backupBlocked.status === 401, String(backupBlocked.status));
  const noToken = await fetch(`${base}/admin/backup`, { method: "POST" });
  check("无令牌手动备份被拒绝", noToken.status === 401, String(noToken.status));

  const changed = await action("changeAccountPassword", {
    sessionToken: admin0, currentPassword: "admin123456",
    newPassword: "DeliveryPass123!", confirmPassword: "DeliveryPass123!",
  });
  check("强制改密码成功", !errOf(changed), JSON.stringify(changed.body).slice(0, 200));
  const relogin = await action("login", { account: "admin", password: "DeliveryPass123!" });
  const admin = relogin.body.data?.sessionToken || admin0;
  check("新密码可登录", Boolean(relogin.body.data?.sessionToken));
  const oldPw = await action("login", { account: "admin", password: "admin123456" });
  check("默认密码改后失效", errOf(oldPw) || !oldPw.body.data?.sessionToken);

  // 访客咨询 → 客服回复 → 建工单
  const start = await action("visitorStart", { visitorName: "交付演练访客" });
  const convId = start.body.data?.id, vtok = start.body.data?.visitorToken;
  check("访客开始对话", Boolean(convId && vtok), JSON.stringify(start.body).slice(0, 200));
  const vsend = await action("visitorSend", {
    conversationId: convId, body: "演练问题：怎么退款", visitorToken: vtok,
  });
  check("访客发消息", !errOf(vsend), JSON.stringify(vsend.body).slice(0, 200));
  const asend = await action("agentSend", {
    sessionToken: admin, conversationId: convId, body: "演练回复：已为您登记退款",
  });
  check("客服回复", !errOf(asend) && asend.body.data?.delivered !== false,
    JSON.stringify(asend.body).slice(0, 200));
  const ticket = await action("saveTicket", {
    sessionToken: admin, title: "交付演练工单", description: "恢复后应仍存在",
    conversationId: convId,
  });
  check("建工单", !errOf(ticket), JSON.stringify(ticket.body).slice(0, 200));

  // 管理员手动备份 + 清单校验
  const bk = await fetch(`${base}/admin/backup`, {
    method: "POST", headers: { "x-session-token": admin },
  });
  const bkBody = await bk.json().catch(() => ({}));
  check("管理员手动备份成功", bk.status === 200 && bkBody.ok === true,
    `${bk.status} ${JSON.stringify(bkBody).slice(0, 200)}`);
  check("手动备份明示主密钥不在内", bkBody.masterKeyIncluded === false);
  const backupDir = join(dataDir, "backups");
  const manifestPath = join(backupDir, bkBody.manifest || "");
  check("清单文件存在", Boolean(bkBody.manifest) && existsSync(manifestPath));
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  check("清单版本/主密钥标记", manifest.version === CUR && manifest.masterKeyIncluded === false);
  check("清单含数据库与 blobs 包", manifest.files?.length === 2
    && manifest.files.some((f) => f.name.endsWith(".db"))
    && manifest.files.some((f) => f.name.endsWith(".tar.gz")),
    JSON.stringify(manifest.files));
  for (const f of manifest.files) {
    const p = join(backupDir, f.name);
    check(`清单哈希一致 ${f.name}`, existsSync(p) && sha256(p) === f.sha256
      && readFileSync(p).length === f.sizeBytes);
  }
  const dbFile = manifest.files.find((f) => f.name.endsWith(".db")).name;
  {
    const db = new Database(join(backupDir, dbFile), { readonly: true });
    const integrity = db.query("PRAGMA integrity_check").get();
    check("备份数据库 integrity_check=ok", Object.values(integrity)[0] === "ok",
      JSON.stringify(integrity));
    db.close();
  }
  check("主密钥文件存在于 data/.master-key", existsSync(join(dataDir, ".master-key")));
  check("备份目录不含主密钥",
    !readdirSync(backupDir).some((f) => f.includes("master-key")));

  // 换目录恢复：数据库 + blobs 包 + 主密钥（按 README 换机步骤）
  await stopServer();
  copyFileSync(join(backupDir, dbFile), join(restoreDir, "juzhong.db"));
  copyFileSync(join(dataDir, ".master-key"), join(restoreDir, ".master-key"));
  const blobsFile = manifest.files.find((f) => f.name.endsWith(".tar.gz")).name;
  const untar = Bun.spawnSync(["tar", "-xzf", join(backupDir, blobsFile), "-C", restoreDir]);
  check("blobs 包可解开恢复", untar.exitCode === 0, String(untar.exitCode));

  startServer(restoreDir);
  const health2 = await waitHealth();
  check("恢复后 health 当前版本", health2?.version === CUR);
  const login2 = await action("login", { account: "admin", password: "DeliveryPass123!" });
  const admin2 = login2.body.data?.sessionToken || "";
  check("恢复后新密码登录", Boolean(admin2), JSON.stringify(login2.body).slice(0, 200));
  const list = await action("listConversations", { sessionToken: admin2, bucket: "all" });
  const row = (list.body.data?.conversations ?? []).find((c) => c.id === convId);
  check("恢复后演练会话存在", Boolean(row), JSON.stringify(list.body).slice(0, 200));
  const detail = await action("getConversation", { sessionToken: admin2, id: convId });
  const bodies = JSON.stringify(detail.body);
  check("恢复后访客与客服消息完整",
    bodies.includes("演练问题") && bodies.includes("演练回复"), bodies.slice(0, 300));
  const tickets = await action("listTickets", { sessionToken: admin2 });
  check("恢复后演练工单存在",
    (tickets.body.data?.items ?? []).some((t) => t.title === "交付演练工单"),
    JSON.stringify(tickets.body).slice(0, 200));
  const health3 = await waitHealth();
  check("恢复后 health 清单字段在位",
    typeof health3?.backup?.manifest?.retained === "number"
    && health3?.backup?.masterKey?.present === true, JSON.stringify(health3?.backup));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(restoreDir, { recursive: true, force: true });
}
console.log(`\nv2.7.0 交付演练: ${passed} 通过, ${failed} 失败`);
process.exit(failed ? 1 : 0);
