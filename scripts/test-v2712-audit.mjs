/* v2.7.12 后端审计回归：
   SSE 票据绑定身份（强制改密会话不能换票、单身份未用票上限、登出后
   票据失效）、已关闭会话旁路（暂停/取消暂停/只改指派/active+指派/
   重发失败消息/建转账均不复活，显式改回等待中仍可重开）、幂等键按
   发送方隔离、被拉黑访客不能发图、访客工单上限与孤儿工单拒绝、
   getVisitorToken 防枚举同文案、会话列表筛选先于窗口截断、暂停
   回流不被未到期会话占满扫描窗口、个人话术/客户时间线窗口。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, extra); }
};

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v2712-"));
const port = 24000 + Math.floor(Math.random() * 2000);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: {
      ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!", SSE_ENABLED: "true",
      BACKUP_ENABLED: "false",
    },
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
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) return await r.json();
    } catch { /* 未就绪 */ }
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
const mintTicket = (token) => fetch(`${base}/events/ticket`, {
  method: "POST", headers: { "x-session-token": token },
});

try {
  startServer();
  const health = await waitHealth();
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  check("health 版本与 package.json 一致", health?.version === pkg.version,
    JSON.stringify(health));

  const login = await action("login", { account: "admin", password: "TestPass123!" });
  const t0 = login.body.data?.sessionToken;
  check("初始管理员登录（待强制改密）", Boolean(t0));

  /* ---- 强制改密会话不能换 SSE 票 / 不能以客服身份发图 ---- */
  const mustChangeTicket = await mintTicket(t0);
  check("强制改密会话换 SSE 票被拒 401", mustChangeTicket.status === 401,
    `status=${mustChangeTicket.status}`);
  await mustChangeTicket.text().catch(() => "");
  const vs0 = await action("visitorStart", { visitorName: "改密访客" });
  const imgMustChange = await action("sendImageMessage", {
    sessionToken: t0, conversationId: vs0.body.data?.id, sticker: "hello",
  });
  check("强制改密会话不带 senderRole 发图被拒（不绕过改密拦截）",
    Boolean(errOf(imgMustChange)), JSON.stringify(imgMustChange.body).slice(0, 200));

  await action("changeAccountPassword", {
    sessionToken: t0, currentPassword: "TestPass123!", newPassword: "TestPass456!",
    confirmPassword: "TestPass456!",
  });
  const login2 = await action("login", { account: "admin", password: "TestPass456!" });
  let admin = login2.body.data?.sessionToken;
  const adminName = login2.body.data?.user?.agentName || "";
  check("管理员改密后登录", Boolean(admin && adminName),
    JSON.stringify(login2.body.data?.user).slice(0, 200));

  /* ---- SSE 单身份未用票上限 + 登出后票失效 ---- */
  const mintStatuses = [];
  let firstTicket = "";
  for (let i = 0; i < 12; i++) {
    const r = await mintTicket(admin);
    mintStatuses.push(r.status);
    const b = await r.json().catch(() => ({}));
    if (i === 0) firstTicket = b.ticket || "";
  }
  check("单身份连续换票触发上限（不再能填满全局 2000 票池）",
    mintStatuses.some((s) => s === 429 || s === 503),
    mintStatuses.join(","));
  await action("logout", { sessionToken: admin });
  const afterLogout = await fetch(
    `${base}/events?ticket=${encodeURIComponent(firstTicket)}`);
  check("登出后此前换的 SSE 票失效 401", afterLogout.status === 401,
    `status=${afterLogout.status}`);
  await afterLogout.body?.cancel().catch(() => {});
  const login3 = await action("login", { account: "admin", password: "TestPass456!" });
  admin = login3.body.data?.sessionToken;
  check("重新登录", Boolean(admin));

  /* ---- 已关闭会话旁路 ---- */
  const vs = await action("visitorStart", { visitorName: "关闭旁路访客" });
  const convId = vs.body.data?.id;
  const visitorToken = vs.body.data?.visitorToken;
  await action("visitorSend", { conversationId: convId, visitorToken, body: "你好" });
  const failedSend = await action("agentSend", {
    sessionToken: admin, conversationId: convId, body: "这条会失败",
    simulateFailure: "blocked",
  });
  check("关闭前客服回复（模拟失败落库）", failedSend.body.data?.ok === true,
    JSON.stringify(failedSend.body).slice(0, 200));
  let detail = await action("getConversation", { sessionToken: admin, id: convId });
  const failedMsg = (detail.body.data?.messages ?? [])
    .find((m) => m.body === "这条会失败");
  const assignee = detail.body.data?.conversation?.assignee || adminName;
  await action("updateConversation", { sessionToken: admin, id: convId, status: "closed" });

  const retryClosed = await action("retryMessage", {
    sessionToken: admin, messageId: failedMsg?.id,
  });
  check("已关闭会话重发失败消息被拒", errOf(retryClosed).includes("已结束"),
    JSON.stringify(retryClosed.body).slice(0, 200));
  const snoozeClosed = await action("updateConversation", {
    sessionToken: admin, id: convId,
    snoozeUntil: new Date(Date.now() + 3600000).toISOString(),
  });
  check("已关闭会话暂停（snoozeUntil）被拒不复活",
    errOf(snoozeClosed).includes("已结束"),
    JSON.stringify(snoozeClosed.body).slice(0, 200));
  const unsnoozeClosed = await action("updateConversation", {
    sessionToken: admin, id: convId, snoozeUntil: null,
  });
  check("已关闭会话取消暂停被拒不复活",
    errOf(unsnoozeClosed).includes("已结束"),
    JSON.stringify(unsnoozeClosed.body).slice(0, 200));
  const settingsRes = await action("getSettings", { sessionToken: admin });
  const otherAgent = (settingsRes.body.data?.agents ?? [])
    .map((a) => a.name).find((n) => n && n !== assignee) || "其他客服";
  const assignClosed = await action("updateConversation", {
    sessionToken: admin, id: convId, assignee: otherAgent,
  });
  check("已关闭会话只改指派被拒", errOf(assignClosed).includes("已结束"),
    JSON.stringify(assignClosed.body).slice(0, 200));
  const snoozedStatusClosed = await action("updateConversation", {
    sessionToken: admin, id: convId, status: "snoozed",
  });
  check("已关闭会话 status=snoozed 被拒（暂停不是重开）",
    errOf(snoozedStatusClosed).includes("已结束"),
    JSON.stringify(snoozedStatusClosed.body).slice(0, 200));
  const transferClosed = await action("createChatTransfer", {
    sessionToken: admin, conversationId: convId, kind: "transfer",
    amount: 1, senderRole: "agent",
  });
  check("已关闭会话建转账被拒（先于支付未配置报错）",
    errOf(transferClosed).includes("已结束"),
    JSON.stringify(transferClosed.body).slice(0, 200));
  detail = await action("getConversation", { sessionToken: admin, id: convId });
  check("上述旁路拒绝后会话仍为已关闭",
    detail.body.data?.conversation?.status === "closed",
    JSON.stringify(detail.body.data?.conversation?.status));
  const reopen = await action("updateConversation", {
    sessionToken: admin, id: convId, status: "waiting",
  });
  detail = await action("getConversation", { sessionToken: admin, id: convId });
  check("显式改回等待中仍可重新开启",
    !errOf(reopen) && detail.body.data?.conversation?.status === "waiting",
    JSON.stringify([reopen.body, detail.body.data?.conversation?.status]).slice(0, 200));

  /* ---- 幂等键按发送方隔离 ---- */
  const vs2 = await action("visitorStart", { visitorName: "幂等访客" });
  const conv2 = vs2.body.data?.id;
  const vt2 = vs2.body.data?.visitorToken;
  await action("visitorSend", {
    conversationId: conv2, visitorToken: vt2, body: "访客同键消息",
    clientMessageId: "shared-key-1",
  });
  const agentSameKey = await action("agentSend", {
    sessionToken: admin, conversationId: conv2, body: "客服同键消息",
    clientMessageId: "shared-key-1",
  });
  detail = await action("getConversation", { sessionToken: admin, id: conv2 });
  const bodies = (detail.body.data?.messages ?? []).map((m) => m.body);
  check("访客与客服同 clientMessageId 互不吞消息",
    agentSameKey.body.data?.ok === true
    && bodies.includes("访客同键消息") && bodies.includes("客服同键消息"),
    JSON.stringify(bodies).slice(0, 300));
  const agentRetry = await action("agentSend", {
    sessionToken: admin, conversationId: conv2, body: "客服同键消息",
    clientMessageId: "shared-key-1",
  });
  detail = await action("getConversation", { sessionToken: admin, id: conv2 });
  check("同发送方同键重试仍幂等只落一条",
    agentRetry.body.data?.ok === true
    && (detail.body.data?.messages ?? [])
      .filter((m) => m.body === "客服同键消息").length === 1);

  /* ---- 被拉黑访客不能发图 ---- */
  const vs3 = await action("visitorStart", { visitorName: "拉黑访客甲" });
  const conv3 = vs3.body.data?.id;
  const vt3 = vs3.body.data?.visitorToken;
  await action("visitorSend", { conversationId: conv3, visitorToken: vt3, body: "骚扰" });
  await action("blockVisitor", { sessionToken: admin, conversationId: conv3, days: 1 });
  const blockedImg = await action("sendImageMessage", {
    conversationId: conv3, visitorToken: vt3, senderRole: "visitor", sticker: "hello",
  });
  check("被拉黑访客发图/表情被拒", Boolean(errOf(blockedImg)),
    JSON.stringify(blockedImg.body).slice(0, 200));

  /* ---- 访客工单上限 + 孤儿工单 ---- */
  const vs4 = await action("visitorStart", { visitorName: "工单访客" });
  const conv4 = vs4.body.data?.id;
  const vt4 = vs4.body.data?.visitorToken;
  let ticketOk = 0;
  let lastTicketErr = "";
  for (let i = 0; i < 6; i++) {
    const r = await action("saveTicket", {
      visitorToken: vt4, conversationId: conv4,
      title: `留言工单${i}`, description: "请处理",
    });
    if (r.body.data?.id) ticketOk++;
    else lastTicketErr = errOf(r);
  }
  check("同一会话访客未关闭工单有上限（第 6 张被拒）",
    ticketOk === 5 && Boolean(lastTicketErr),
    `ok=${ticketOk} err=${lastTicketErr}`);
  const orphan = await action("saveTicket", {
    sessionToken: admin, title: "孤儿工单", conversationId: 999999,
  });
  check("客服给不存在的会话建工单被拒",
    errOf(orphan).includes("对话不存在"),
    JSON.stringify(orphan.body).slice(0, 200));

  /* ---- getVisitorToken 防枚举 ---- */
  const noConv = await action("getVisitorToken", {
    conversationId: 999999, visitorToken: "whatever",
  });
  const wrongToken = await action("getVisitorToken", {
    conversationId: conv4, visitorToken: "whatever",
  });
  check("getVisitorToken 不存在会话与令牌无效同文案同状态",
    noConv.status === 401 && wrongToken.status === 401
    && errOf(noConv) === errOf(wrongToken) && Boolean(errOf(noConv)),
    JSON.stringify([noConv.status, errOf(noConv), wrongToken.status, errOf(wrongToken)]));

  /* ---- 窗口类：列表筛选 / 暂停回流 / 话术 / 时间线 ---- */
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const insConv = db.prepare(
    `INSERT INTO conversations (visitor_name, contact, status, tags, snoozed_until,
       created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  // 等待中目标会话（较旧、带标签），再刷 210 条更新的已关闭会话占满旧窗口
  const target = insConv.run("窗口等待访客", "window-contact", "waiting",
    "窗口标签", null, now - 100000, now - 100000);
  const targetId = Number(target.lastInsertRowid);
  db.transaction(() => {
    for (let i = 0; i < 210; i++) {
      insConv.run(`刷屏关闭${i}`, "", "closed", "", null, now + i, now + i);
    }
    // 501 条未到期暂停 + 1 条已到期暂停（排在扫描窗口之外）
    for (let i = 0; i < 501; i++) {
      insConv.run(`未到期暂停${i}`, "", "snoozed", "", now + 3600000, now, now);
    }
  })();
  const expiredSnooze = insConv.run("已到期暂停", "", "snoozed", "",
    now - 60000, now, now);
  const expiredSnoozeId = Number(expiredSnooze.lastInsertRowid);
  // 个人话术（较旧）+ 301 条更新的团队话术
  const insPhrase = db.prepare(
    "INSERT INTO phrases (title, body, category, scope, owner, created_at) VALUES (?, ?, '通用', ?, ?, 1)");
  insPhrase.run("我的个人话术窗口", "个人话术正文", "personal", adminName);
  db.transaction(() => {
    for (let i = 0; i < 301; i++) insPhrase.run(`团队话术${i}`, "正文", "team", "");
  })();
  db.close();

  const waitingList = await action("listConversations", {
    sessionToken: admin, bucket: "waiting",
  });
  check("210 条更新的已关闭会话后等待中目标仍在等待列表",
    (waitingList.body.data?.conversations ?? []).some((c) => c.id === targetId),
    `count=${waitingList.body.data?.conversations?.length}`);
  const tagList = await action("listConversations", {
    sessionToken: admin, bucket: "all", tag: "窗口标签",
  });
  check("按标签筛选不被窗口截断",
    (tagList.body.data?.conversations ?? []).some((c) => c.id === targetId),
    `count=${tagList.body.data?.conversations?.length}`);

  // 懒扫描节流 3 秒：等过节流窗再触发回流
  await new Promise((r) => setTimeout(r, 3300));
  await action("listConversations", { sessionToken: admin, bucket: "all" });
  const db2 = new Database(join(dataDir, "juzhong.db"), { readonly: true });
  const snoozeRow = db2.query("SELECT status FROM conversations WHERE id = ?")
    .get(expiredSnoozeId);
  db2.close();
  check("501 条未到期暂停后已到期暂停仍被回流等待中",
    snoozeRow?.status === "waiting", JSON.stringify(snoozeRow));

  const phrases = await action("listPhrases", { sessionToken: admin });
  check("301 条团队话术后个人话术仍可见",
    (phrases.body.data?.items ?? []).some((p) => p.title === "我的个人话术窗口"),
    `count=${phrases.body.data?.items?.length}`);

  const timeline = await action("getCustomerTimeline", {
    sessionToken: admin, customerKey: "window-contact",
  });
  check("客户时间线按标识定向查询不被窗口截断",
    (timeline.body.data?.events ?? [])
      .some((e) => e.conversationId === targetId),
    JSON.stringify(timeline.body.data?.events).slice(0, 200));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.7.12 审计回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
