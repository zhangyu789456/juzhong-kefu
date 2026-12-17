/* 2026-12-17 审计修复回归（基于 v2.7.11，未发布增量）：
   客服不能伪造满意度评分、访客评分须会话已结束且只能评一次、
   会话列表 bucket/tag/starred 筛选下推 SQL 不被最新 200 条占满、
   已关闭会话不能发转账/红包、不能静默改派/暂停、不存在会话不报假成功。 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, extra); }
};
const dataDir = mkdtempSync(join(tmpdir(), "juzhong-audit1217-"));
const port = 24000 + Math.floor(Math.random() * 2000);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!" },
    stdio: ["ignore", "pipe", "pipe"],
  });
};
const stopServer = async () => {
  if (!proc) return;
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  proc = null;
};
const waitHealth = async () => {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return await r.json(); }
    catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
};
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const errOf = (res) => String(res.body?.error?.message ?? res.body?.error ?? "");

try {
  startServer();
  const health = await waitHealth();
  check("服务启动", Boolean(health?.ok), JSON.stringify(health));
  const login = await action("login", { account: "admin", password: "TestPass123!" });
  const t0 = login.body.data?.sessionToken;
  await action("changeAccountPassword", {
    sessionToken: t0, currentPassword: "TestPass123!", newPassword: "TestPass456!",
    confirmPassword: "TestPass456!",
  });
  const login2 = await action("login", { account: "admin", password: "TestPass456!" });
  const admin = login2.body.data?.sessionToken;
  check("管理员登录", Boolean(admin));

  const vs = await action("visitorStart", { visitorName: "评分访客" });
  const convId = vs.body.data?.id;
  const visitorToken = vs.body.data?.visitorToken;
  await action("visitorSend", { conversationId: convId, visitorToken, body: "你好" });

  /* ---- 满意度：客服伪造 / 访客未结束评分 / 重复改分 ---- */
  const agentRate = await action("updateConversation", {
    sessionToken: admin, id: convId, satisfaction: 5, satisfactionComment: "自夸",
  });
  check("客服不能伪造满意度评分", errOf(agentRate).includes("访客"),
    JSON.stringify(agentRate.body).slice(0, 200));
  const earlyRate = await action("updateConversation", {
    id: convId, visitorToken, satisfaction: 1,
  });
  check("会话未结束访客不能评分", errOf(earlyRate).includes("结束"),
    JSON.stringify(earlyRate.body).slice(0, 200));
  await action("updateConversation", { sessionToken: admin, id: convId, status: "closed" });
  const rate = await action("updateConversation", {
    id: convId, visitorToken, satisfaction: 4, satisfactionComment: "还不错",
  });
  check("已结束会话访客评分成功", rate.body.data?.ok === true,
    JSON.stringify(rate.body).slice(0, 200));
  const rerate = await action("updateConversation", {
    id: convId, visitorToken, satisfaction: 5, satisfactionComment: "改成满分",
  });
  check("访客不能重复改分", errOf(rerate).includes("已评价"),
    JSON.stringify(rerate.body).slice(0, 200));
  let detail = await action("getConversation", { sessionToken: admin, id: convId });
  check("评分落库为首次 4 分未被篡改",
    detail.body.data?.conversation?.satisfaction === 4
    && detail.body.data?.conversation?.satisfactionComment === "还不错",
    JSON.stringify(detail.body.data?.conversation?.satisfaction));

  /* ---- 已关闭会话：转账 / 静默改派 / 暂停 / 不存在会话 ---- */
  const transferClosed = await action("createChatTransfer", {
    sessionToken: admin, conversationId: convId, kind: "redpacket",
    amount: 10, senderRole: "agent",
  });
  check("已关闭会话发红包被拒（先于支付未配置报错）",
    errOf(transferClosed).includes("已结束"),
    JSON.stringify(transferClosed.body).slice(0, 200));
  const settings = await action("getSettings", { sessionToken: admin });
  const someAgent = settings.body.data?.agents?.[0]?.name ?? "";
  const reassignClosed = await action("updateConversation", {
    sessionToken: admin, id: convId, assignee: "另一位客服",
  });
  check("已关闭会话不能静默改派接待人", errOf(reassignClosed).includes("已结束"),
    JSON.stringify(reassignClosed.body).slice(0, 200));
  const snoozeClosed = await action("updateConversation", {
    sessionToken: admin, id: convId,
    snoozeUntil: new Date(Date.now() + 3600000).toISOString(),
  });
  check("已关闭会话不能直接暂停复活", errOf(snoozeClosed).includes("已结束"),
    JSON.stringify(snoozeClosed.body).slice(0, 200));
  detail = await action("getConversation", { sessionToken: admin, id: convId });
  check("上述拒绝后会话仍已关闭",
    detail.body.data?.conversation?.status === "closed",
    JSON.stringify(detail.body.data?.conversation?.status));
  const ghost = await action("updateConversation", {
    sessionToken: admin, id: 999999, tags: "x",
  });
  check("更新不存在会话不报假成功", errOf(ghost).includes("不存在"),
    JSON.stringify(ghost.body).slice(0, 200));
  // 显式改状态重开 + 指派仍可用（口径不回退）
  const reopenAssign = await action("updateConversation", {
    sessionToken: admin, id: convId, status: "waiting", assignee: someAgent,
  });
  check("显式重开并指派仍成功", reopenAssign.body.data?.ok === true,
    JSON.stringify(reopenAssign.body).slice(0, 200));

  /* ---- 列表筛选下推：205 条新 active 占满时旧 closed/tag/starred 仍可见 ---- */
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const ins = db.prepare(
    `INSERT INTO conversations (visitor_name, status, assignee, tags, starred, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`);
  let oldClosedId = 0;
  db.transaction(() => {
    const r = ins.run("旧关闭访客", "closed", "", "审计标签,重点", 1, now - 10000000, now - 10000000);
    oldClosedId = Number(r.lastInsertRowid);
    for (let i = 0; i < 205; i++) {
      ins.run(`新访客${i}`, "active", "别人", "", 0, now - i * 1000, now - i * 1000);
    }
  })();
  db.close();
  const closedList = await action("listConversations", { sessionToken: admin, bucket: "closed" });
  check("bucket=closed 不被最新 205 条 active 占满",
    (closedList.body.data?.conversations ?? []).some((c) => c.id === oldClosedId),
    `count=${closedList.body.data?.conversations?.length}`);
  const tagList = await action("listConversations", {
    sessionToken: admin, bucket: "all", tag: "审计标签",
  });
  check("tag 筛选不被最新 205 条占满",
    (tagList.body.data?.conversations ?? []).some((c) => c.id === oldClosedId),
    `count=${tagList.body.data?.conversations?.length}`);
  const starList = await action("listConversations", {
    sessionToken: admin, bucket: "all", starredOnly: true,
  });
  check("starredOnly 筛选不被最新 205 条占满",
    (starList.body.data?.conversations ?? []).some((c) => c.id === oldClosedId),
    `count=${starList.body.data?.conversations?.length}`);
  const allList = await action("listConversations", { sessionToken: admin, bucket: "all" });
  check("全量超 200 条时 sync.truncated 明示",
    allList.body.data?.sync?.truncated === true
    && (allList.body.data?.conversations?.length ?? 0) === 200,
    JSON.stringify(allList.body.data?.sync));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\n2026-12-17 审计回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
