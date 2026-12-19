/* v3.5.0 审计/UI/售卖回归：通话入口状态机同口径
   （此前通话是状态机漏网：AI 中发起不转人工、非工作时间
   建响铃无工单、暂停无人响铃接不了、拉黑换入口骚扰；客服
   拨打/接听绕接待校验且会话无归属；关闭不结束通话）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const CUR = JSON.parse(read("package.json")).version;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 900)); }
};
const appSrc = read("client/src/App.tsx");
const actSrc = read("server/src/actions.ts");
check("版本 3.5.0 多处一致", CUR === "3.5.0"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.5<em>.0</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.5.0）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("通话同口径接线", actSrc.includes("访客发起通话与文本/发图同口径")
  && actSrc.includes("endOpenCallsOnClose")
  && actSrc.includes("客服接听接待绕过")
  && appSrc.includes("发起即接入该会话"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v350-"));
const port = 35000 + Math.floor(Math.random() * 80);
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
const dataOf = (res) => res.body.data ?? {};
const errOf = (res) => String(res.body.error ?? "");
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return "";
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    const again = dataOf(await action("login",
      { account, password: "AgentPass456!" }));
    return again.sessionToken ?? "";
  }
  return first.sessionToken;
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const detailOf = async (id) => dataOf(await action("getConversation", { ...S, id }));
  const convOf = async (id) => (await detailOf(id)).conversation ?? {};
  const ticketsOf = async (id) =>
    (dataOf(await action("listTickets", S)).items ?? [])
      .filter((t) => t.conversationId === id);
  const callsOf = async (id) =>
    dataOf(await action("listCallHistory", { ...S, conversationId: id })).items ?? [];
  const patchSettings = async (fn) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    fn(settings);
    return action("saveSettings", { ...S, settings });
  };
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "我"
      ? { ...a, capacity: 20 }
      : a.name === "小王" ? { ...a, capacity: 1, presence: "online", online: true } : a);
  });
  const mkWang = await action("createAccount", { ...S,
    account: "xiaowang350@example.com", name: "小王",
    role: "agent", password: "InitPass456!" });
  check("建小王账号", dataOf(mkWang).ok === true, errOf(mkWang));
  const wang = await loginAs("xiaowang350@example.com", "InitPass456!");
  check("小王登录", Boolean(wang));
  const W = { sessionToken: wang };
  const dbExec = (sql, ...params) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    db.query(sql).run(...params);
    db.close();
  };

  /* AI 接待中访客发起通话：转人工等待+交接+未读，接听归属接听者 */
  const vs1 = dataOf(await action("visitorStart", { visitorName: "访客350AI通话" }));
  check("新会话 AI 接待中", (await convOf(vs1.id)).status === "bot");
  const call1 = dataOf(await action("startCall", {
    conversationId: vs1.id, visitorToken: vs1.visitorToken,
    callerRole: "visitor", type: "voice" })).call;
  const d1 = await detailOf(vs1.id);
  check("AI 中发起通话转人工等待并落交接计未读",
    call1?.status === "ringing"
    && d1.conversation?.status === "waiting"
    && d1.conversation.handoffReason.includes("通话")
    && d1.conversation.unread >= 1
    && d1.messages.some((m) => m.sender === "system" && m.body.includes("已转人工")),
    JSON.stringify([call1, d1.conversation?.status,
      d1.conversation?.handoffReason, d1.conversation?.unread]));
  const acc1 = dataOf(await action("acceptCall", { ...S, sessionId: call1.id })).call;
  const c1 = await convOf(vs1.id);
  check("客服接听来电接入会话并归属接听者",
    acc1?.status === "accepted" && acc1.calleeName === "我"
    && c1.status === "active" && c1.assignee === "我" && c1.unread === 0,
    JSON.stringify([acc1, c1.status, c1.assignee]));
  await action("endCall", { ...S, sessionId: call1.id });

  /* 接待容量已满：接听/拨打等待会话都被拒，不绕接待校验 */
  const vsFill = dataOf(await action("visitorStart", { visitorName: "访客350占容量" }));
  await action("updateConversation",
    { ...S, id: vsFill.id, status: "active", assignee: "小王" });
  const vs2 = dataOf(await action("visitorStart", { visitorName: "访客350等待通话" }));
  await action("updateConversation", { ...S, id: vs2.id, status: "waiting" });
  const call2 = dataOf(await action("startCall", {
    conversationId: vs2.id, visitorToken: vs2.visitorToken,
    callerRole: "visitor", type: "video" })).call;
  const accWang = await action("acceptCall", { ...W, sessionId: call2.id });
  check("接待已满客服接听被拒且通话会话不变",
    errOf(accWang).includes("接待已满")
    && (await callsOf(vs2.id))[0]?.status === "ringing"
    && (await convOf(vs2.id)).status === "waiting",
    JSON.stringify([accWang.body, await convOf(vs2.id)]));
  const acc2 = dataOf(await action("acceptCall", { ...S, sessionId: call2.id })).call;
  check("管理员接听等待来电接入归属本人",
    acc2?.status === "accepted"
    && (await convOf(vs2.id)).assignee === "我",
    JSON.stringify(acc2));
  await action("endCall", { ...S, sessionId: call2.id });

  const vs3 = dataOf(await action("visitorStart", { visitorName: "访客350拨打" }));
  await action("updateConversation", { ...S, id: vs3.id, status: "waiting" });
  const dialWang = await action("startCall", { ...W,
    conversationId: vs3.id, callerRole: "agent", type: "voice" });
  check("接待已满客服拨打等待会话被拒不建通话",
    errOf(dialWang).includes("接待已满")
    && (await callsOf(vs3.id)).length === 0
    && (await convOf(vs3.id)).status === "waiting",
    JSON.stringify(dialWang.body));
  const dial3 = dataOf(await action("startCall", { ...S,
    conversationId: vs3.id, callerRole: "agent", type: "voice" })).call;
  const c3 = await convOf(vs3.id);
  check("客服拨打等待会话即接入归属拨打者",
    dial3?.status === "ringing" && c3.status === "active" && c3.assignee === "我",
    JSON.stringify([dial3, c3.status, c3.assignee]));
  const acc3 = dataOf(await action("acceptCall", {
    sessionId: dial3.id, visitorToken: vs3.visitorToken })).call;
  check("访客接听客服来电", acc3?.status === "accepted", JSON.stringify(acc3));
  /* 关闭连带：进行中通话随关闭结束 */
  await action("updateConversation", { ...S, id: vs3.id, status: "closed" });
  const calls3 = await callsOf(vs3.id);
  const d3 = await detailOf(vs3.id);
  check("关闭会话同步结束进行中通话并留系统消息",
    calls3[0]?.status === "ended" && calls3[0].durationSeconds >= 0
    && d3.messages.some((m) => m.body.includes("通话已随对话结束")),
    JSON.stringify([calls3, d3.messages.map((m) => m.body)]));

  /* 暂停中无人接待：访客发起唤醒回等待，普通客服可接听 */
  const vs4 = dataOf(await action("visitorStart", { visitorName: "访客350暂停通话" }));
  dbExec("UPDATE conversations SET status='snoozed', assignee='', snoozed_until=? WHERE id=?",
    Date.now() + 3600000, vs4.id);
  const call4 = dataOf(await action("startCall", {
    conversationId: vs4.id, visitorToken: vs4.visitorToken,
    callerRole: "visitor", type: "voice" })).call;
  const c4 = await convOf(vs4.id);
  check("暂停中发起通话唤醒回等待队列计未读",
    call4?.status === "ringing" && c4.status === "waiting" && c4.unread >= 1,
    JSON.stringify([call4, c4.status, c4.unread]));
  /* 访客结束对话：响铃通话同步取消 */
  await action("updateConversation", {
    id: vs4.id, visitorToken: vs4.visitorToken, status: "closed" });
  check("访客结束对话同步取消响铃通话",
    (await callsOf(vs4.id))[0]?.status === "missed",
    JSON.stringify(await callsOf(vs4.id)));

  /* 存量已结束+响铃：接听自愈取消 */
  const vs5 = dataOf(await action("visitorStart", { visitorName: "访客350存量响铃" }));
  await action("updateConversation", { ...S, id: vs5.id, status: "waiting" });
  const call5 = dataOf(await action("startCall", {
    conversationId: vs5.id, visitorToken: vs5.visitorToken,
    callerRole: "visitor", type: "voice" })).call;
  dbExec("UPDATE conversations SET status='closed' WHERE id=?", vs5.id);
  const acc5 = await action("acceptCall", { ...S, sessionId: call5.id });
  check("存量已结束会话响铃接听自愈取消",
    errOf(acc5).includes("对话已结束")
    && (await callsOf(vs5.id))[0]?.status === "missed",
    JSON.stringify([acc5.body, await callsOf(vs5.id)]));

  /* 被拉黑访客不能换通话入口骚扰 */
  const vs6 = dataOf(await action("visitorStart", { visitorName: "访客350拉黑" }));
  await action("blockVisitor", { ...S, conversationId: vs6.id, reason: "测试350" });
  const call6 = await action("startCall", {
    conversationId: vs6.id, visitorToken: vs6.visitorToken,
    callerRole: "visitor", type: "voice" });
  check("被拉黑访客发起通话被拒不建响铃",
    Boolean(errOf(call6)) && (await callsOf(vs6.id)).length === 0,
    JSON.stringify(call6.body));

  /* 接待中访客发起：不转队列、不计未读，被叫为接待人 */
  const vs7 = dataOf(await action("visitorStart", { visitorName: "访客350接待中" }));
  await action("updateConversation",
    { ...S, id: vs7.id, status: "active", assignee: "我" });
  const before7 = await convOf(vs7.id);
  const call7 = dataOf(await action("startCall", {
    conversationId: vs7.id, visitorToken: vs7.visitorToken,
    callerRole: "visitor", type: "voice" })).call;
  const c7 = await convOf(vs7.id);
  check("接待中发起通话保持接待不计未读",
    call7?.status === "ringing" && call7.calleeName === "我"
    && c7.status === "active" && c7.unread === before7.unread,
    JSON.stringify([call7, c7.status, c7.unread, before7.unread]));
  await action("endCall", { ...S, sessionId: call7.id });

  /* 非工作时间：无人接待转工单不建响铃，接待中豁免 */
  const todayUtc = new Date().getUTCDay();
  const saveWh = await patchSettings((s) => {
    s.workHours = { ...s.workHours, enabled: true, timezone: "UTC",
      days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday, enabled: weekday !== todayUtc,
        start: "00:00", end: "23:59" })) };
  });
  check("设非工作时间", !errOf(saveWh), errOf(saveWh));
  const vs8 = dataOf(await action("visitorStart", { visitorName: "访客350夜间通话" }));
  const call8 = await action("startCall", {
    conversationId: vs8.id, visitorToken: vs8.visitorToken,
    callerRole: "visitor", type: "voice" });
  const tk8 = await ticketsOf(vs8.id);
  const d8 = await detailOf(vs8.id);
  check("非工作时间发起通话转工单不建响铃并明示工单号",
    errOf(call8).includes("工单 #")
    && (await callsOf(vs8.id)).length === 0
    && tk8.length === 1 && tk8[0].source === "off_hours"
    && tk8[0].description.includes("语音通话")
    && d8.conversation?.status === "waiting"
    && d8.messages.some((m) => m.sender === "system"
      && m.body.includes(`工单 #${tk8[0].id}`)),
    JSON.stringify([call8.body, tk8, d8.conversation?.status]));
  const call8b = await action("startCall", {
    conversationId: vs8.id, visitorToken: vs8.visitorToken,
    callerRole: "visitor", type: "video" });
  check("非工作时间再次发起追加同一工单",
    errOf(call8b).includes(`工单 #${tk8[0].id}`)
    && (await ticketsOf(vs8.id)).length === 1,
    JSON.stringify(call8b.body));
  const call7b = dataOf(await action("startCall", {
    conversationId: vs7.id, visitorToken: vs7.visitorToken,
    callerRole: "visitor", type: "voice" })).call;
  check("接待中非工作时间发起通话豁免照常响铃",
    call7b?.status === "ringing"
    && (await ticketsOf(vs7.id)).length === 0,
    JSON.stringify(call7b));
  await action("endCall", { ...S, sessionId: call7b.id });
  await patchSettings((s) => {
    s.workHours = { ...s.workHours, enabled: false };
  });
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.5.0 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
