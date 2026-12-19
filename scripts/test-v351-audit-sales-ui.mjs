/* v3.5.1 审计/UI/售卖回归：转账/红包入口状态机同口径
   （此前资金入口是状态机漏网：AI 中发送不转人工不计未读、
   非工作时间不转工单、暂停不唤醒、拉黑换入口建待付款、
   非接待中收款人挂保留接待人卡死领取；客服发送/领取绕
   接待校验且会话无归属、公共记录可被抢领）。
   登录页未动；微信/QQ/在线支付未配置不变（临时库配假渠道
   只为走到建记录，不调渠道、不伪造到账）。用 bun 运行。 */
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
check("版本 3.5.1 多处一致", CUR === "3.5.1"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.5<em>.1</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.5.1）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("转账同口径接线", actSrc.includes("访客发转账/红包与文本/发图同口径")
  && actSrc.includes("客服领取接待绕过/抢领")
  && appSrc.includes("发送即接入该会话")
  && appSrc.includes("payDisabled"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v351-"));
const port = 35100 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      // 回归在 1 分钟内集中建多个访客会话，放宽临时库限流（生产默认不变）
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000" },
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
  const transfersOf = async (id) =>
    dataOf(await action("listChatTransfers", { ...S, conversationId: id })).items ?? [];
  const patchSettings = async (fn) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    fn(settings);
    return action("saveSettings", { ...S, settings });
  };
  const dbExec = (sql, ...params) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    db.query(sql).run(...params);
    db.close();
  };
  let refSeq = 0;
  const confirmOf = async (transferId) => action("confirmChatTransferCollection",
    { ...S, transferId, collectionRef: `ref-351-${++refSeq}` });

  /* 未配置支付：访客发送直接报错，不建记录、不改会话状态 */
  const vs0 = dataOf(await action("visitorStart", { visitorName: "访客351未配置" }));
  const before0 = await convOf(vs0.id);
  const noPay = await action("createChatTransfer", {
    conversationId: vs0.id, visitorToken: vs0.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 10,
    clientRequestId: "pay-351-nopay" });
  const after0 = await convOf(vs0.id);
  check("未配置支付发送报错且不建记录不改状态",
    errOf(noPay).includes("未配置支付渠道")
    && (await transfersOf(vs0.id)).length === 0
    && after0.status === before0.status && after0.unread === before0.unread,
    JSON.stringify([noPay.body, after0.status, after0.unread]));

  const pay = await action("savePayConfig", { ...S, provider: "alipay",
    merchantId: "test-app-351", apiKey: "test-key-351" });
  check("临时库支付配置保存（仅测试状态机路径）",
    dataOf(pay).configured === true, errOf(pay));
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "我"
      ? { ...a, capacity: 20 }
      : a.name === "小王" ? { ...a, capacity: 1, presence: "online", online: true } : a);
  });
  const mkWang = await action("createAccount", { ...S,
    account: "xiaowang351@example.com", name: "小王",
    role: "agent", password: "InitPass456!" });
  check("建小王账号", dataOf(mkWang).ok === true, errOf(mkWang));
  const wang = await loginAs("xiaowang351@example.com", "InitPass456!");
  check("小王登录", Boolean(wang));
  const W = { sessionToken: wang };
  /* 小王接待容量占满（1/1） */
  const vsFill = dataOf(await action("visitorStart", { visitorName: "访客351占容量" }));
  await action("updateConversation",
    { ...S, id: vsFill.id, status: "active", assignee: "小王" });

  /* AI 接待中访客发转账：转人工等待+交接+未读，收款人进公共队列 */
  const vs1 = dataOf(await action("visitorStart", { visitorName: "访客351AI转账" }));
  check("新会话 AI 接待中", (await convOf(vs1.id)).status === "bot");
  const tx1Args = { conversationId: vs1.id, visitorToken: vs1.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 66.6,
    message: "补差价", clientRequestId: "pay-351-ai" };
  const tx1 = dataOf(await action("createChatTransfer", tx1Args)).transfer;
  const d1 = await detailOf(vs1.id);
  check("AI 中发转账转人工等待并落交接计未读收款人公共队列",
    tx1?.status === "awaiting_payment" && tx1.receiverName === "客服"
    && tx1.amountCents === 6660
    && d1.conversation?.status === "waiting"
    && d1.conversation.handoffReason.includes("转账")
    && d1.conversation.unread >= 1
    && d1.messages.some((m) => m.sender === "system" && m.body.includes("已转人工")),
    JSON.stringify([tx1, d1.conversation?.status,
      d1.conversation?.handoffReason, d1.conversation?.unread]));
  const unread1 = d1.conversation.unread;
  const tx1Retry = dataOf(await action("createChatTransfer", tx1Args)).transfer;
  check("同键重试回原笔不重复计未读",
    tx1Retry?.id === tx1.id
    && (await transfersOf(vs1.id)).length === 1
    && (await convOf(vs1.id)).unread === unread1,
    JSON.stringify(tx1Retry));

  /* 领取接待校验：容量已满被拒且转账/会话不变，管理员领取即接入 */
  await confirmOf(tx1.id);
  const claimWang = await action("claimChatTransfer",
    { ...W, transferId: tx1.id, claimerRole: "agent" });
  check("接待已满客服领取被拒且转账会话不变",
    errOf(claimWang).includes("接待已满")
    && (await transfersOf(vs1.id))[0]?.status === "pending"
    && (await convOf(vs1.id)).status === "waiting",
    JSON.stringify(claimWang.body));
  const claim1 = dataOf(await action("claimChatTransfer",
    { ...S, transferId: tx1.id, claimerRole: "agent" })).transfer;
  const c1 = await convOf(vs1.id);
  check("管理员领取等待转账接入会话并归属领取者",
    claim1?.status === "claimed"
    && c1.status === "active" && c1.assignee === "我" && c1.unread === 0,
    JSON.stringify([claim1, c1.status, c1.assignee]));

  /* 客服发送接待校验：容量已满不建记录，管理员发送即接入 */
  const vs2 = dataOf(await action("visitorStart", { visitorName: "访客351客服发" }));
  await action("updateConversation", { ...S, id: vs2.id, status: "waiting" });
  const dialWang = await action("createChatTransfer", { ...W,
    conversationId: vs2.id, senderRole: "agent", kind: "redpacket",
    amount: 8.88, clientRequestId: "pay-351-wang-send" });
  check("接待已满客服发红包被拒不建记录不改状态",
    errOf(dialWang).includes("接待已满")
    && (await transfersOf(vs2.id)).length === 0
    && (await convOf(vs2.id)).status === "waiting",
    JSON.stringify(dialWang.body));
  const badAmount = await action("createChatTransfer", { ...S,
    conversationId: vs2.id, senderRole: "agent", kind: "transfer",
    amount: 0.001, clientRequestId: "pay-351-bad-amount" });
  check("金额不合法发送被拒不建记录不接入会话",
    Boolean(errOf(badAmount))
    && (await transfersOf(vs2.id)).length === 0
    && (await convOf(vs2.id)).status === "waiting",
    JSON.stringify(badAmount.body));
  const tx2 = dataOf(await action("createChatTransfer", { ...S,
    conversationId: vs2.id, senderRole: "agent", kind: "redpacket",
    amount: 8.88, clientRequestId: "pay-351-admin-send" })).transfer;
  const c2 = await convOf(vs2.id);
  check("客服发红包即接入归属发送者",
    tx2?.status === "awaiting_payment"
    && c2.status === "active" && c2.assignee === "我" && c2.unread === 0,
    JSON.stringify([tx2, c2.status, c2.assignee]));
  await confirmOf(tx2.id);
  const claimVisitor = dataOf(await action("claimChatTransfer", {
    transferId: tx2.id, visitorToken: vs2.visitorToken,
    claimerRole: "visitor" })).transfer;
  const c2b = await convOf(vs2.id);
  check("访客领取客服红包计未读保持接待中",
    claimVisitor?.status === "claimed"
    && c2b.status === "active" && c2b.unread === 1,
    JSON.stringify([claimVisitor, c2b.status, c2b.unread]));

  /* 暂停中保留接待人：访客发送唤醒回等待，收款人不挂原接待人 */
  const vs3 = dataOf(await action("visitorStart", { visitorName: "访客351暂停转账" }));
  dbExec("UPDATE conversations SET status='snoozed', assignee='小王', snoozed_until=? WHERE id=?",
    Date.now() + 3600000, vs3.id);
  const tx3 = dataOf(await action("createChatTransfer", {
    conversationId: vs3.id, visitorToken: vs3.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 20,
    clientRequestId: "pay-351-snoozed" })).transfer;
  const c3 = await convOf(vs3.id);
  check("暂停中发转账唤醒回等待计未读收款人公共队列",
    tx3?.receiverName === "客服"
    && c3.status === "waiting" && c3.unread >= 1,
    JSON.stringify([tx3, c3.status, c3.unread]));
  await confirmOf(tx3.id);
  const claim3 = dataOf(await action("claimChatTransfer",
    { ...S, transferId: tx3.id, claimerRole: "agent" })).transfer;
  check("非保留接待人可领取公共队列转账并接入",
    claim3?.status === "claimed"
    && (await convOf(vs3.id)).assignee === "我",
    JSON.stringify(claim3));

  /* 公共记录抢领：他人接待中普通客服拒绝，管理员介入保持原接待人 */
  const vs4 = dataOf(await action("visitorStart", { visitorName: "访客351抢领" }));
  await action("updateConversation", { ...S, id: vs4.id, status: "waiting" });
  const tx4 = dataOf(await action("createChatTransfer", {
    conversationId: vs4.id, visitorToken: vs4.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 15,
    clientRequestId: "pay-351-grab" })).transfer;
  await confirmOf(tx4.id);
  await action("updateConversation",
    { ...S, id: vs4.id, status: "active", assignee: "我" });
  const grabWang = await action("claimChatTransfer",
    { ...W, transferId: tx4.id, claimerRole: "agent" });
  check("他人接待中普通客服不能抢领公共转账",
    errOf(grabWang).includes("已被 我 接入")
    && (await transfersOf(vs4.id))[0]?.status === "pending",
    JSON.stringify(grabWang.body));
  const claim4 = dataOf(await action("claimChatTransfer",
    { ...S, transferId: tx4.id, claimerRole: "agent" })).transfer;
  check("接待人本人领取保持归属",
    claim4?.status === "claimed"
    && (await convOf(vs4.id)).assignee === "我",
    JSON.stringify(claim4));

  /* 被拉黑访客不能换转账入口骚扰 */
  const vs5 = dataOf(await action("visitorStart", { visitorName: "访客351拉黑" }));
  await action("blockVisitor", { ...S, conversationId: vs5.id, reason: "测试351" });
  const tx5 = await action("createChatTransfer", {
    conversationId: vs5.id, visitorToken: vs5.visitorToken,
    senderRole: "visitor", kind: "redpacket", amount: 1,
    clientRequestId: "pay-351-blocked" });
  check("被拉黑访客发红包被拒不建记录",
    Boolean(errOf(tx5)) && (await transfersOf(vs5.id)).length === 0,
    JSON.stringify(tx5.body));

  /* 已结束存量待领取：可领取结案，不复活会话 */
  const vs6 = dataOf(await action("visitorStart", { visitorName: "访客351关闭领取" }));
  await action("updateConversation", { ...S, id: vs6.id, status: "waiting" });
  const tx6 = dataOf(await action("createChatTransfer", {
    conversationId: vs6.id, visitorToken: vs6.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 30,
    clientRequestId: "pay-351-closed-claim" })).transfer;
  await confirmOf(tx6.id);
  await action("updateConversation", { ...S, id: vs6.id, status: "closed" });
  const claim6 = dataOf(await action("claimChatTransfer",
    { ...S, transferId: tx6.id, claimerRole: "agent" })).transfer;
  check("已结束会话存量待领取可领取且不复活",
    claim6?.status === "claimed"
    && (await convOf(vs6.id)).status === "closed",
    JSON.stringify(claim6));

  /* 访客领取时会话已暂停：唤醒回等待计未读 */
  const vs7 = dataOf(await action("visitorStart", { visitorName: "访客351领取唤醒" }));
  await action("updateConversation", { ...S, id: vs7.id, status: "waiting" });
  const tx7 = dataOf(await action("createChatTransfer", { ...S,
    conversationId: vs7.id, senderRole: "agent", kind: "transfer",
    amount: 12, clientRequestId: "pay-351-visitor-claim-wake" })).transfer;
  await confirmOf(tx7.id);
  dbExec("UPDATE conversations SET status='snoozed', assignee='我', unread=0, snoozed_until=? WHERE id=?",
    Date.now() + 3600000, vs7.id);
  const claim7 = dataOf(await action("claimChatTransfer", {
    transferId: tx7.id, visitorToken: vs7.visitorToken,
    claimerRole: "visitor" })).transfer;
  const c7 = await convOf(vs7.id);
  check("访客领取暂停中转账唤醒回等待计未读",
    claim7?.status === "claimed"
    && c7.status === "waiting" && c7.unread >= 1,
    JSON.stringify([claim7, c7.status, c7.unread]));

  /* 非工作时间：无人接待转工单（记录照常建成），接待中豁免 */
  const todayUtc = new Date().getUTCDay();
  const saveWh = await patchSettings((s) => {
    s.workHours = { ...s.workHours, enabled: true, timezone: "UTC",
      days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday, enabled: weekday !== todayUtc,
        start: "00:00", end: "23:59" })) };
  });
  check("设非工作时间", !errOf(saveWh), errOf(saveWh));
  const vs8 = dataOf(await action("visitorStart", { visitorName: "访客351夜间转账" }));
  const tx8Args = { conversationId: vs8.id, visitorToken: vs8.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 45,
    clientRequestId: "pay-351-offhours" };
  const tx8 = dataOf(await action("createChatTransfer", tx8Args)).transfer;
  const tk8 = await ticketsOf(vs8.id);
  const d8 = await detailOf(vs8.id);
  check("非工作时间发转账转工单并明示工单号记录建成",
    tx8?.status === "awaiting_payment" && tx8.receiverName === "客服"
    && tk8.length === 1 && tk8[0].source === "off_hours"
    && tk8[0].description.includes("转账")
    && tk8[0].description.includes(`记录 #${tx8.id}`)
    && d8.conversation?.status === "waiting" && d8.conversation.unread >= 1
    && d8.messages.some((m) => m.sender === "system"
      && m.body.includes(`工单 #${tk8[0].id}`)),
    JSON.stringify([tx8, tk8, d8.conversation?.status]));
  const unread8 = d8.conversation.unread;
  const tx8RetryRes = await action("createChatTransfer", tx8Args);
  const tx8Retry = dataOf(tx8RetryRes).transfer;
  check("非工作时间同键重试不重复建工单计未读",
    tx8Retry?.id === tx8.id
    && (await ticketsOf(vs8.id)).length === 1
    && (await convOf(vs8.id)).unread === unread8,
    JSON.stringify([tx8RetryRes.body, tx8Retry]));
  const tx2bRes = await action("createChatTransfer", {
    conversationId: vs2.id, visitorToken: vs2.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 9,
    clientRequestId: "pay-351-offhours-active" });
  const tx2b = dataOf(tx2bRes).transfer;
  check("接待中非工作时间发转账豁免不转工单收款人接待人",
    tx2b?.status === "awaiting_payment" && tx2b.receiverName === "我"
    && (await ticketsOf(vs2.id)).length === 0
    && (await convOf(vs2.id)).status === "active",
    JSON.stringify([tx2bRes.body, tx2b]));
  await patchSettings((s) => {
    s.workHours = { ...s.workHours, enabled: false };
  });
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.5.1 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
