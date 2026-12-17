#!/usr/bin/env bun
/** v2.7.7 审计回归：解压炸弹上限（docx/PDF inflate 流式截断）、
    非法 XML 实体不打 500、登录/验证码防枚举补齐（文案统一）、
    畸形百分号编码不抛异常、/admin/* 跨站拒绝、health 令牌校验、
    过期会话/旧验证码定时清理。临时目录起服务，不碰生产数据。 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import { Database } from "bun:sqlite";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const check = (n, c, x = "") => { c ? (passed++, console.log(`  ✓ ${n}`)) : (failed++, console.log(`  ✗ ${n} ${x}`)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 最小 ZIP 构造（单条目 deflate，CRC 填 0——服务端解析不验 CRC） */
function makeDocx(xml) {
  const name = Buffer.from("word/document.xml");
  const comp = deflateRawSync(Buffer.from(xml));
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8); local.writeUInt32LE(comp.length, 18);
  local.writeUInt32LE(Buffer.byteLength(xml), 22);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(comp.length, 20);
  central.writeUInt32LE(Buffer.byteLength(xml), 24);
  central.writeUInt16LE(name.length, 28);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length + name.length, 12);
  eocd.writeUInt32LE(local.length + name.length + comp.length, 16);
  return Buffer.concat([local, name, comp, central, name, eocd]);
}
const docxXml = (inner) => `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${inner}</w:body></w:document>`;
const para = (t, style = "") => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t>${t}</w:t></w:r></w:p>`;

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v277-"));
const port = 38900 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
const serverEnv = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir,
    INITIAL_ADMIN_PASSWORD: "InitialPass123!", HEALTH_DETAIL_TOKEN: "test-health-token" };
let proc = null;
const startServer = () => {
  proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
    cwd: ROOT, env: serverEnv, stdout: "pipe", stderr: "pipe",
  });
  for (const s of [proc.stdout, proc.stderr]) void (async () => {
    const r = s.getReader(); for (;;) { const { done } = await r.read(); if (done) break; }
  })();
};
const stopServer = async () => {
  if (!proc) return;
  proc.kill();
  await Promise.race([proc.exited, sleep(5000)]);
  proc = null;
};
startServer();
const action = async (name, args = {}) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
try {
  let health = null;
  for (let i = 0; i < 60 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch {}
    if (!health) await sleep(300);
  }
  check("health version（当前版本）", health?.version === CUR, JSON.stringify(health));
  check("health 公开无细项", health && !("db" in health) && !("backup" in health));
  const wrongTok = await (await fetch(`${base}/health`,
    { headers: { "x-health-token": "wrong-token" } })).json();
  check("health 错误令牌无细项", !("db" in wrongTok));
  const rightTok = await (await fetch(`${base}/health`,
    { headers: { "x-health-token": "test-health-token" } })).json();
  check("health 正确令牌有细项", Boolean(rightTok.db));

  /* 畸形百分号编码：不抛异常（旧版 decodeURIComponent 打成 500） */
  const badPath = await fetch(`${base}/%zz%zz`);
  check("畸形编码路径不 500", badPath.status === 200, String(badPath.status));
  const badBlob = await fetch(`${base}/blobs/%zz`);
  check("畸形编码 blob 404", badBlob.status === 404, String(badBlob.status));

  /* 防枚举：未知账号与密码错同文案 */
  const unknown = await action("login", { account: "no-such-user-xyz", password: "Whatever123!" });
  const wrongPw = await action("login", { account: "admin", password: "WrongPass123!" });
  check("登录未知/密码错同文案",
    unknown.body.data?.message === wrongPw.body.data?.message
    && unknown.body.data?.ok === false,
    `${unknown.body.data?.message} vs ${wrongPw.body.data?.message}`);
  const codeUnknown = await action("loginWithCode",
    { target: "13800009999", code: "123456" });
  check("验证码登录未知账号统一文案",
    codeUnknown.body.data?.message === "验证码不正确或已失效，请重新获取",
    JSON.stringify(codeUnknown.body).slice(0, 200));
  const resetUnknown = await action("resetPasswordWithCode",
    { target: "13800009999", code: "123456",
      newPassword: "NewPass123!", confirmPassword: "NewPass123!" });
  check("重置密码未知账号统一文案",
    String(resetUnknown.body.error || "").includes("验证码不正确或已失效"),
    JSON.stringify(resetUnknown.body).slice(0, 200));

  /* 管理员登录（改初始密码） */
  const login = await action("login", { account: "admin", password: "InitialPass123!" });
  const t0 = login.body.data?.sessionToken || "";
  await action("changeAccountPassword", { sessionToken: t0,
    currentPassword: "InitialPass123!", newPassword: "TestPass123!",
    confirmPassword: "TestPass123!" });
  const relogin = await action("login", { account: "admin", password: "TestPass123!" });
  const admin = relogin.body.data?.sessionToken || "";
  check("管理员登录", Boolean(admin));
  const ver = await action("getVersionInfo", { sessionToken: admin });
  check("版本历史首条（当前版本）",
    ver.body.data?.currentVersion === CUR
    && ver.body.data?.history?.[0]?.version === CUR,
    JSON.stringify(ver.body).slice(0, 200));

  /* /admin/backup 跨站 Origin 拒绝、同源放行到鉴权层 */
  const cross = await fetch(`${base}/admin/backup`, { method: "POST",
    headers: { "x-session-token": admin, origin: "https://evil.example.com" } });
  check("admin/backup 跨站 403", cross.status === 403, String(cross.status));
  const same = await fetch(`${base}/admin/backup`, { method: "POST",
    headers: { "x-session-token": admin, origin: base } });
  check("admin/backup 同源可执行", same.status === 200, String(same.status));

  /* 正常 docx 导入预览仍可用 */
  const goodDocx = makeDocx(docxXml(
    para("如何申请退款", "Heading1")
    + para("下单后七天内可在订单详情页申请退款，款项原路退回，一般一到三个工作日到账。")));
  const good = await action("previewKnowledgeFileImport", {
    sessionToken: admin, fileName: "kb.docx",
    dataBase64: goodDocx.toString("base64"), category: "售后" });
  check("正常 docx 预览可用", (good.body.data?.entries?.length ?? 0) >= 1,
    JSON.stringify(good.body).slice(0, 200));

  /* 非法 XML 实体码点：不打 500 */
  const entityDocx = makeDocx(docxXml(
    para("发票怎么开具", "Heading1")
    + para("订单完成后在订单详情页申请电子发票，抬头信息请填写准确 &#x110000; 无效字符不应让导入失败。")));
  const entity = await action("previewKnowledgeFileImport", {
    sessionToken: admin, fileName: "kb2.docx",
    dataBase64: entityDocx.toString("base64"), category: "发票" });
  check("非法实体 docx 不 500", entity.status === 200
    && (entity.body.data?.entries?.length ?? 0) >= 1,
    `${entity.status} ${JSON.stringify(entity.body).slice(0, 200)}`);

  /* 解压炸弹：document.xml 展开 24MB（压缩后极小）须被上限拒绝且服务存活 */
  const bombXml = docxXml(para("A".repeat(24 * 1024 * 1024)));
  const bomb = makeDocx(bombXml);
  check("炸弹样本压缩后很小", bomb.length < 200 * 1024, String(bomb.length));
  const bombRes = await action("previewKnowledgeFileImport", {
    sessionToken: admin, fileName: "bomb.docx",
    dataBase64: bomb.toString("base64"), category: "通用" });
  check("解压炸弹被拒绝（友好报错）",
    String(bombRes.body.error || "").includes("Word"),
    `${bombRes.status} ${JSON.stringify(bombRes.body).slice(0, 200)}`);
  const alive = await fetch(`${base}/health`);
  check("炸弹后服务存活", alive.ok && (await alive.json()).version === CUR);

  /* 过期会话/旧验证码清理：首轮在启动后 1 秒、之后每小时一轮。
     样本在服务运行中插入会错过首轮（旧测试靠等首轮时序、服务
     启动慢时偶发失败），改为插入后重启服务，断言重启首轮清理。 */
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  db.query("INSERT INTO sessions (id, account_id, expires_at, created_at, last_seen_at) VALUES (?, 1, ?, ?, ?)")
    .run("expired-session-test", now - 1000, now - 90000000, now - 90000000);
  db.query("INSERT INTO verification_codes (target, purpose, code_hash, expires_at, attempts, created_at) VALUES (?, 'login', 'x', ?, 0, ?)")
    .run("13800008888", now - 8 * 86400000, now - 8 * 86400000);
  db.close();
  await stopServer();
  startServer();
  let healthAfterRestart = null;
  for (let i = 0; i < 60 && !healthAfterRestart; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) healthAfterRestart = await r.json();
    } catch {}
    if (!healthAfterRestart) await sleep(300);
  }
  check("插入样本后重启服务成功", Boolean(healthAfterRestart?.ok));
  let pruned = false;
  for (let i = 0; i < 40 && !pruned; i++) {
    await sleep(500);
    const d2 = new Database(join(dataDir, "juzhong.db"), { readonly: true });
    const s = d2.query("SELECT COUNT(*) AS c FROM sessions WHERE id = 'expired-session-test'").get();
    const v = d2.query("SELECT COUNT(*) AS c FROM verification_codes WHERE target = '13800008888'").get();
    d2.close();
    pruned = s.c === 0 && v.c === 0;
  }
  check("过期会话/旧验证码被清理", pruned);
} finally {
  await stopServer();
  await sleep(300);
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.7.7 审计回归: ${passed} 通过, ${failed} 失败`);
process.exit(failed ? 1 : 0);
