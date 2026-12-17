#!/usr/bin/env bun
/** v2.7.8 审计回归：并发首访不双建管理员（初始密码文件与库一致）、
    跨会话并行首次操作不撞活跃记录主键、存量畸形图片路径不砖化
    对话、7 天前通话信令清理；懒扫描条件更新/HTML 实体安全码点/
    更新包解压上限/验证码不跟随重定向以源码守卫防回退（竞态与
    公网抓取无法在本地确定性复现）。临时目录起服务，不碰生产。 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const check = (n, c, x = "") => { c ? (passed++, console.log(`  ✓ ${n}`)) : (failed++, console.log(`  ✗ ${n} ${x}`)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 源码守卫：竞态/抓取类修复防回退 */
const actionsSrc = readFileSync(join(ROOT, "server/src/actions.ts"), "utf8");
const privilegedSrc = readFileSync(join(ROOT, "server/src/privileged.ts"), "utf8");
check("HTML 实体非法码点走 safeCp",
  /function decodeHtmlEntities[\s\S]{0,600}safeCp\(parseInt/.test(actionsSrc));
check("更新包解压输出硬上限",
  privilegedSrc.includes("maxOutputLength: uncompressedSize"));
check("验证码发送不跟随重定向",
  actionsSrc.includes('redirect: "manual"'));
check("懒扫描条件更新（占用释放带原接待人）",
  actionsSrc.includes("eq(schema.conversations.assignee, conv.assignee)"));
check("初始管理员创建共享 in-flight",
  actionsSrc.includes("defaultAdminEnsuring"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v278-"));
const port = 39100 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir };
delete env.INITIAL_ADMIN_PASSWORD; // 走随机初始密码落盘路径
let proc = null;
const startServer = () => {
  proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
    cwd: ROOT, env, stdout: "pipe", stderr: "pipe",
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

  /* 并发首访：20 个 authStatus 同时进来，只建一个管理员且全成功 */
  const results = await Promise.all(
    Array.from({ length: 20 }, () => action("authStatus", {})));
  check("并发首访全部成功", results.every((r) => r.status === 200 && r.body.data),
    JSON.stringify(results.map((r) => r.status)));
  const db0 = new Database(join(dataDir, "juzhong.db"), { readonly: true });
  const admins = db0.query(
    "SELECT COUNT(*) AS c FROM accounts WHERE username = 'admin'").get();
  db0.close();
  check("只建一个管理员", admins.c === 1, String(admins.c));
  const pwLines = readFileSync(join(dataDir, "initial-admin-password.txt"), "utf8")
    .trim().split("\n");
  const initialPw = pwLines[1] || "";
  check("初始密码文件有密码", initialPw.length >= 10);
  const login = await action("login", { account: "admin", password: initialPw });
  const t0 = login.body.data?.sessionToken || "";
  check("密码文件密码可登录（与库一致）", Boolean(t0),
    JSON.stringify(login.body).slice(0, 200));
  await action("changeAccountPassword", { sessionToken: t0,
    currentPassword: initialPw, newPassword: "TestPass123!",
    confirmPassword: "TestPass123!" });
  const relogin = await action("login", { account: "admin", password: "TestPass123!" });
  const admin = relogin.body.data?.sessionToken || "";
  check("管理员改密后登录", Boolean(admin));
  const ver = await action("getVersionInfo", { sessionToken: admin });
  check("版本历史首条（当前版本）",
    ver.body.data?.currentVersion === CUR
    && ver.body.data?.history?.[0]?.version === CUR,
    JSON.stringify(ver.body).slice(0, 200));

  /* 通话信令清理样本埋下后重启：首轮清理在启动后 1 秒、之后
     每小时一轮，运行中插入会错过首轮（旧测试时序偶发失败），
     改为插入后重启并断言重启首轮清理（会话在库里、重启仍有效）。 */
  const now = Date.now();
  const db1 = new Database(join(dataDir, "juzhong.db"));
  db1.query("INSERT INTO call_signals (session_id, sender, kind, payload, created_at) VALUES (999001, 'visitor', 'ice-candidate', '{}', ?)")
    .run(now - 8 * 86400000);
  db1.query("INSERT INTO call_signals (session_id, sender, kind, payload, created_at) VALUES (999002, 'visitor', 'ice-candidate', '{}', ?)")
    .run(now);
  db1.close();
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
  check("插入信令样本后重启服务成功", Boolean(healthAfterRestart?.ok));

  /* 存量畸形图片路径：整段对话仍可读，该图按无图处理 */
  const vs = await action("visitorStart", { visitorName: "审计访客甲" });
  const convId = vs.body.data?.id;
  check("访客建会话", Boolean(convId), JSON.stringify(vs.body).slice(0, 200));
  const db2 = new Database(join(dataDir, "juzhong.db"));
  db2.query(`INSERT INTO messages (conversation_id, sender, body, kind, image_url, created_at)
    VALUES (?, 'visitor', '[图片]', 'image', '/blobs/%zz', ?)`)
    .run(convId, Date.now());
  db2.close();
  const detail = await action("getConversation", { sessionToken: admin, id: convId });
  const badImg = (detail.body.data?.messages ?? [])
    .find((m) => m.kind === "image");
  check("畸形图片路径不砖化对话", detail.status === 200 && badImg?.imageUrl === "",
    `${detail.status} ${JSON.stringify(detail.body).slice(0, 200)}`);

  /* 跨会话并行首次操作：清掉活跃记录后两会话同时 agentSend */
  const vs2 = await action("visitorStart", { visitorName: "审计访客乙" });
  const convId2 = vs2.body.data?.id;
  const db3 = new Database(join(dataDir, "juzhong.db"));
  db3.query("DELETE FROM agent_activity").run();
  db3.close();
  const sends = await Promise.all([
    action("agentSend", { sessionToken: admin, conversationId: convId,
      body: "您好，我来处理甲", clientMessageId: "v278-a" }),
    action("agentSend", { sessionToken: admin, conversationId: convId2,
      body: "您好，我来处理乙", clientMessageId: "v278-b" }),
  ]);
  check("跨会话并行发送都成功",
    sends.every((r) => r.status === 200 && r.body.data?.ok),
    JSON.stringify(sends.map((r) => [r.status, r.body.error || ""])));
  const db4 = new Database(join(dataDir, "juzhong.db"), { readonly: true });
  const act = db4.query("SELECT COUNT(*) AS c FROM agent_activity").get();
  db4.close();
  check("活跃记录只一行", act.c === 1, String(act.c));

  /* 通话信令清理：旧删新留 */
  let pruned = false;
  for (let i = 0; i < 50 && !pruned; i++) {
    await sleep(500);
    const d = new Database(join(dataDir, "juzhong.db"), { readonly: true });
    const oldRow = d.query(
      "SELECT COUNT(*) AS c FROM call_signals WHERE session_id = 999001").get();
    const newRow = d.query(
      "SELECT COUNT(*) AS c FROM call_signals WHERE session_id = 999002").get();
    d.close();
    pruned = oldRow.c === 0 && newRow.c === 1;
  }
  check("7 天前通话信令清理、新信令保留", pruned);
} finally {
  await stopServer();
  await sleep(300);
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.7.8 审计回归: ${passed} 通过, ${failed} 失败`);
process.exit(failed ? 1 : 0);
