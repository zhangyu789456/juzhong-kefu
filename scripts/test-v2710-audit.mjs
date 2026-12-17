/* v2.7.12 全面审计修复回归：
   验证码防枚举频控、改密类动作 auth 限流、指派/宏坐席校验与
   敏感词/暂停口径、已关闭会话拒绝转接不复活、消息重发权限、
   工单时间线/通话信令大表截断、已结束通话令牌、更新重定向
   逐跳校验、180 天过期数据清理、官网/README 版本与文案。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败

const root = new URL("..", import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, extra); }
};

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v2710-"));
const port = 21000 + Math.floor(Math.random() * 2000);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: {
      ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!", RATE_LIMIT_AUTH_PER_MIN: "20",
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

/* 假邮件 webhook + 假更新服务（302 跳内网） */
let mailHits = 0;
const fake = Bun.serve({
  port: 0,
  fetch(req) {
    const u = new URL(req.url);
    if (u.pathname === "/mail") { mailHits++; return Response.json({ ok: true }); }
    if (u.pathname === "/api/updates/check") {
      return new Response(null, {
        status: 302, headers: { Location: "http://169.254.169.254/latest/meta-data/" },
      });
    }
    return new Response("no", { status: 404 });
  },
});

try {
  startServer();
  const health = await waitHealth();
  check("health version（当前版本）", health?.version === CUR, JSON.stringify(health));

  const login = await action("login", { account: "admin", password: "TestPass123!" });
  const t0 = login.body.data?.sessionToken;
  await action("changeAccountPassword", {
    sessionToken: t0, currentPassword: "TestPass123!", newPassword: "TestPass456!",
    confirmPassword: "TestPass456!",
  });
  const login2 = await action("login", { account: "admin", password: "TestPass456!" });
  const admin = login2.body.data?.sessionToken;
  check("管理员登录", Boolean(admin));

  const ver = await action("getVersionInfo", { sessionToken: admin });
  check("版本历史首条（当前版本）",
    ver.body.data?.currentVersion === CUR
    && ver.body.data?.history?.[0]?.version === CUR,
    JSON.stringify(ver.body).slice(0, 200));

  const site = readFileSync(join(root, "website/index.html"), "utf8");
  check("官网版本（当前版本） 且无旧版",
    site.includes(`v${CUR}`) && !site.includes("v2.7.9"));
  check("官网价格对比无重复行",
    (site.match(/\['转账红包与交易资金',0,1,1\]/g) ?? []).length === 1);
  check("官网帮助为初始密码口径",
    site.includes("initial-admin-password.txt") && !site.includes("默认管理员账号"));
  const readme = readFileSync(join(root, "README.md"), "utf8");
  check("README 当前版本（当前版本） 且含发布说明",
    readme.includes(`当前版本：**v${CUR}**`) && readme.includes(`## v${CUR} 发布说明`));
  const sdkClient = readFileSync(join(root, "client/src/sdk-client.ts"), "utf8");
  check("前端长动作超时 65 秒", sdkClient.includes("65000") && sdkClient.includes("LONG_ACTIONS"));

  /* 验证码防枚举：存在/不存在邮箱连发两次节奏一致 */
  const gs = await action("getSettings", { sessionToken: admin });
  const settings = gs.body.data.settings;
  settings.verifyEmailUrl = `http://127.0.0.1:${fake.port}/mail`;
  settings.updateServerUrl = `http://127.0.0.1:${fake.port}`;
  await action("saveSettings", { sessionToken: admin, settings });
  await action("createAccount", {
    sessionToken: admin, account: "exist@example.com", name: "邮箱成员",
    password: "MemberPass123!", role: "agent",
  });
  const c1 = await action("sendVerificationCode", { target: "exist@example.com", purpose: "login" });
  const c2 = await action("sendVerificationCode", { target: "exist@example.com", purpose: "login" });
  const n1 = await action("sendVerificationCode", { target: "nobody@example.com", purpose: "login" });
  const n2 = await action("sendVerificationCode", { target: "nobody@example.com", purpose: "login" });
  check("验证码首次对存在/不存在均回已发送",
    c1.body.data?.ok === true && n1.body.data?.ok === true,
    JSON.stringify([c1.body, n1.body]).slice(0, 200));
  check("验证码 60 秒内第二次对存在/不存在同为频控（防枚举）",
    errOf(c2).includes("太频繁") && errOf(n2).includes("太频繁"),
    JSON.stringify([c2.body, n2.body]).slice(0, 300));
  check("假邮件 webhook 只收到真实账号一封", mailHits === 1, `hits=${mailHits}`);

  /* 更新重定向跳内网被拒 */
  const chk = await action("checkUpdate", { sessionToken: admin });
  check("更新检查 302 跳内网被逐跳校验拒绝",
    chk.body.data?.status === "error", JSON.stringify(chk.body).slice(0, 200));

  /* 访客会话：指派校验 + 暂停时间校验 */
  const vs = await action("visitorStart", { visitorName: "审计访客" });
  const convId = vs.body.data?.id;
  const visitorToken = vs.body.data?.visitorToken;
  await action("visitorSend", { conversationId: convId, visitorToken, body: "你好，需要帮助" });
  check("访客建会话", Boolean(convId && visitorToken), JSON.stringify(vs.body).slice(0, 200));
  const badAssign = await action("updateConversation", {
    sessionToken: admin, id: convId, assignee: "不存在的人",
  });
  check("指派不存在客服被拒", errOf(badAssign).includes("不存在"),
    JSON.stringify(badAssign.body).slice(0, 200));
  const offAssign = await action("updateConversation", {
    sessionToken: admin, id: convId, assignee: "小李",
  });
  check("指派离线客服被拒", errOf(offAssign).includes("离线"),
    JSON.stringify(offAssign.body).slice(0, 200));
  const okAssign = await action("updateConversation", {
    sessionToken: admin, id: convId, assignee: "小王",
  });
  check("指派在线坐席成功", okAssign.body.data?.ok === true,
    JSON.stringify(okAssign.body).slice(0, 200));
  const badSnooze = await action("updateConversation", {
    sessionToken: admin, id: convId, status: "snoozed",
    snoozeUntil: new Date(Date.now() - 60000).toISOString(),
  });
  check("暂停到过去时间被拒", errOf(badSnooze).includes("未来"),
    JSON.stringify(badSnooze.body).slice(0, 200));

  /* 宏：坏指派/敏感词整宏阻止且不发回复；暂停写到期 */
  const msgsBefore = (await action("getConversation", { sessionToken: admin, id: convId }))
    .body.data?.messages?.length ?? 0;
  const m1 = await action("createMacro", {
    sessionToken: admin, name: "坏指派宏", replyBody: "宏回复甲", assignee: "不存在的人",
  });
  const ex1 = await action("executeMacro", {
    sessionToken: admin, macroId: m1.body.data?.id, conversationId: convId,
  });
  check("宏指派不存在客服整宏失败", errOf(ex1).includes("不存在"),
    JSON.stringify(ex1.body).slice(0, 200));
  await action("saveSensitiveWord", { sessionToken: admin, word: "禁词测试", category: "违规" });
  const m2 = await action("createMacro", {
    sessionToken: admin, name: "敏感宏", replyBody: "这里有禁词测试内容",
  });
  const ex2 = await action("executeMacro", {
    sessionToken: admin, macroId: m2.body.data?.id, conversationId: convId,
  });
  check("宏回复含敏感词被阻止", errOf(ex2).includes("敏感词"),
    JSON.stringify(ex2.body).slice(0, 200));
  const msgsAfter = (await action("getConversation", { sessionToken: admin, id: convId }))
    .body.data?.messages ?? [];
  check("宏校验失败不半执行（无回复落库）",
    msgsAfter.length === msgsBefore
    && !msgsAfter.some((m) => m.body.includes("宏回复甲") || m.body.includes("禁词测试")),
    `before=${msgsBefore} after=${msgsAfter.length}`);
  const m3 = await action("createMacro", {
    sessionToken: admin, name: "暂停宏", setStatus: "snoozed",
  });
  const ex3 = await action("executeMacro", {
    sessionToken: admin, macroId: m3.body.data?.id, conversationId: convId,
  });
  const conv3 = await action("getConversation", { sessionToken: admin, id: convId });
  const snoozeMs = Date.parse(conv3.body.data?.conversation?.snoozedUntil ?? "");
  check("宏改暂停写约 1 小时到期不再立即弹回",
    ex3.body.data?.ok === true
    && conv3.body.data?.conversation?.status === "snoozed"
    && snoozeMs > Date.now() + 50 * 60000 && snoozeMs < Date.now() + 70 * 60000,
    JSON.stringify(conv3.body.data?.conversation).slice(0, 300));

  /* 已关闭会话拒绝转接不复活 */
  const vs2 = await action("visitorStart", { visitorName: "转接访客" });
  const conv2 = vs2.body.data?.id;
  await action("visitorSend", {
    conversationId: conv2, visitorToken: vs2.body.data?.visitorToken, body: "转接测试",
  });
  await action("agentSend", { sessionToken: admin, conversationId: conv2, body: "我来处理" });
  const transfer = await action("transferConversation", {
    sessionToken: admin, conversationId: conv2, toAgent: "小王",
    reason: "审计", summary: "转接后关闭",
  });
  const recordId = transfer.body.data?.record?.id;
  await action("updateConversation", { sessionToken: admin, id: conv2, status: "closed" });
  const rej = await action("rejectTransfer", {
    sessionToken: admin, recordId, reason: "审计拒绝",
  });
  const conv2After = await action("getConversation", { sessionToken: admin, id: conv2 });
  check("已结束会话拒绝转接被拒且不复活",
    errOf(rej).includes("已结束")
    && conv2After.body.data?.conversation?.status === "closed",
    JSON.stringify([rej.body, conv2After.body.data?.conversation?.status]).slice(0, 300));

  /* 消息重发权限：他人不能重发，接待人可以 */
  const vs3 = await action("visitorStart", { visitorName: "重发访客" });
  const conv4 = vs3.body.data?.id;
  await action("visitorSend", {
    conversationId: conv4, visitorToken: vs3.body.data?.visitorToken, body: "重发测试",
  });
  await action("agentSend", {
    sessionToken: admin, conversationId: conv4, body: "会失败的一条", simulateFailure: "blocked",
  });
  const conv4Detail = await action("getConversation", { sessionToken: admin, id: conv4 });
  const failedMsg = (conv4Detail.body.data?.messages ?? [])
    .find((m) => m.body === "会失败的一条");
  check("构造失败消息", failedMsg?.deliveryStatus === "failed",
    JSON.stringify(failedMsg).slice(0, 200));
  await action("createAccount", {
    sessionToken: admin, account: "13900000002", name: "旁观客服",
    password: "MemberPass123!", role: "agent",
  });
  const otherLogin = await action("login", { account: "13900000002", password: "MemberPass123!" });
  const otherT0 = otherLogin.body.data?.sessionToken;
  await action("changeAccountPassword", {
    sessionToken: otherT0, currentPassword: "MemberPass123!", newPassword: "MemberPass456!",
    confirmPassword: "MemberPass456!",
  });
  const otherLogin2 = await action("login", { account: "13900000002", password: "MemberPass456!" });
  const other = otherLogin2.body.data?.sessionToken;
  const retryOther = await action("retryMessage", {
    sessionToken: other, messageId: failedMsg.id,
  });
  check("非接待人重发他人消息被拒", errOf(retryOther).includes("当前接待"),
    JSON.stringify(retryOther.body).slice(0, 200));
  const retryOwner = await action("retryMessage", {
    sessionToken: admin, messageId: failedMsg.id,
  });
  check("接待人重发成功", retryOwner.body.data?.ok === true,
    JSON.stringify(retryOwner.body).slice(0, 200));

  /* 工单时间线大表截断 */
  const db = new Database(join(dataDir, "juzhong.db"));
  const insertEvent = db.prepare(
    "INSERT INTO ticket_events (ticket_id, type, detail, operator, created_at) VALUES (999999, 'note', '旧事件', '系统', ?)");
  db.transaction(() => {
    for (let i = 0; i < 3001; i++) insertEvent.run(Date.now() - 86400000);
  })();
  const tk = await action("saveTicket", {
    sessionToken: admin, title: "v2710 新工单", priority: "普通",
  });
  const tickets = await action("listTickets", { sessionToken: admin });
  const mine = (tickets.body.data?.items ?? []).find((t) => t.id === tk.body.data?.id);
  check("旧事件超 3000 条后新工单时间线不空白",
    Boolean(mine) && (mine.events?.length ?? 0) > 0,
    JSON.stringify(mine).slice(0, 300));

  /* 通话信令大表截断 + 已结束通话令牌 */
  const call = await action("startCall", {
    visitorToken, conversationId: convId, type: "voice", callerRole: "visitor",
  });
  const callId = call.body.data?.call?.id;
  check("访客发起通话（试用期专业功能）", Boolean(callId),
    JSON.stringify(call.body).slice(0, 200));
  if (callId) {
    const insertSignal = db.prepare(
      "INSERT INTO call_signals (session_id, sender, kind, payload, created_at) VALUES (?, 'agent', 'ice-candidate', '{}', ?)");
    db.transaction(() => {
      for (let i = 0; i < 501; i++) insertSignal.run(callId, Date.now());
    })();
    const maxId = db.query("SELECT MAX(id) AS m FROM call_signals WHERE session_id = ?")
      .get(callId).m;
    const signals = await action("getCallSignals", {
      visitorToken, sessionId: callId, afterId: maxId - 1,
    });
    check("信令超 500 条后增量仍能拉到新信令",
      (signals.body.data?.signals ?? []).some((s) => s.id === maxId),
      JSON.stringify(signals.body).slice(0, 300));
    await action("endCall", { visitorToken, sessionId: callId });
    const token = await action("getLiveKitToken", { visitorToken, sessionId: callId });
    check("已结束通话不再签发 LiveKit 令牌", errOf(token).includes("已结束"),
      JSON.stringify(token.body).slice(0, 200));
  }

  /* 改密类动作 auth 限流：连发错当前密码最终 429 */
  let firstWrong = null, got429 = false;
  for (let i = 0; i < 30 && !got429; i++) {
    const r = await action("changeAccountPassword", {
      sessionToken: admin, currentPassword: "WrongPass999!", newPassword: "Whatever123!",
      confirmPassword: "Whatever123!",
    });
    if (!firstWrong) firstWrong = r;
    if (r.status === 429) got429 = true;
  }
  check("改密错当前密码先报密码错、连发后触发 auth 限流 429",
    firstWrong.status !== 429 && got429,
    `first=${firstWrong.status} got429=${got429}`);

  /* 180 天过期数据清理：停服插旧行，重启后首次清理删掉、近期行保留 */
  const old = Date.now() - 200 * 86400000;
  db.exec(`INSERT INTO visitor_events (visitor_id, type, detail, created_at)
    VALUES ('old-visitor', 'page_view', '', ${old})`);
  db.exec(`INSERT INTO visitor_events (visitor_id, type, detail, created_at)
    VALUES ('new-visitor', 'page_view', '', ${Date.now()})`);
  db.exec(`INSERT INTO visitor_invites (visitor_id, status, created_at, responded_at)
    VALUES ('old-visitor', 'accepted', ${old}, ${old})`);
  db.exec(`INSERT INTO agent_notifications (agent_name, type, title, body, is_read, created_at)
    VALUES ('我', 'mention', '旧通知', '', 1, ${old})`);
  db.close();
  await stopServer();
  startServer();
  const health2 = await waitHealth();
  check("重启后 health 仍为（当前版本）（迁移幂等）", health2?.version === CUR,
    JSON.stringify(health2));
  await new Promise((r) => setTimeout(r, 2000));
  const db2 = new Database(join(dataDir, "juzhong.db"), { readonly: true });
  const cnt = (sql) => db2.query(sql).get().c;
  check("180 天前访客事件/邀请/已读通知被清理、近期事件保留",
    cnt("SELECT COUNT(*) AS c FROM visitor_events WHERE visitor_id='old-visitor'") === 0
    && cnt("SELECT COUNT(*) AS c FROM visitor_events WHERE visitor_id='new-visitor'") === 1
    && cnt("SELECT COUNT(*) AS c FROM visitor_invites WHERE visitor_id='old-visitor'") === 0
    && cnt("SELECT COUNT(*) AS c FROM agent_notifications WHERE title='旧通知'") === 0);
  db2.close();
} finally {
  await stopServer();
  fake.stop(true);
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.7.12 审计回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
