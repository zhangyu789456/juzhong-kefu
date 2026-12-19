/* v2.8.5 回归：商品/订单卡片与带上下文咨询（visitorStart/
   visitorSend/agentSend card、非法链接拒绝、卡片落库与摘要）+
   系统通知（管理员发布/范围/已读/状态派生）+ 账号状态总览 +
   AI 额度（99/299/699 口径、发放防重、本地假模型真实扣减、
   耗尽降级、模型失败退回、自备模型不扣）。登录页未动。 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 400)); }
};

/* 本地假大模型：OpenAI 兼容 chat/completions，按提示词回结构化 JSON */
let llmCalls = 0;
let llmFail = false;
const llm = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    llmCalls++;
    if (llmFail) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "fake llm down" }));
      return;
    }
    let prompt = "";
    try { prompt = JSON.parse(raw)?.messages?.[0]?.content ?? ""; } catch { /* 忽略 */ }
    const reply = prompt.includes("候选回复")
      ? { suggestions: [{ text: "您好，已为您核实处理。", sourceRef: "" }] }
      : { reply: "已收到您的咨询，正在为您核实处理。", transfer: false };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      choices: [{ message: { content: JSON.stringify(reply) } }],
    }));
  });
});
await new Promise((r) => llm.listen(0, "127.0.0.1", r));
const llmPort = llm.address().port;

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v285-"));
const port = 28500 + Math.floor(Math.random() * 2000);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: {
      ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      LLM_BASE_URL: `http://127.0.0.1:${llmPort}/v1`,
      LLM_API_KEY: "fake-key", LLM_MODEL: "fake-model",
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
const errOf = (res) => (typeof res.body.error === "string" ? res.body.error : res.body.error?.message) ?? "";
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return "";
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    return dataOf(await action("login",
      { account, password: "AgentPass456!" })).sessionToken ?? "";
  }
  return first.sessionToken;
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动且版本与 package.json 一致", health?.ok && health?.version === JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  await action("createAccount", {
    sessionToken: admin, account: "agent285@example.com", name: "客服丁",
    role: "agent", password: "InitPass789!",
  });
  const agent = await loginAs("agent285@example.com", "InitPass789!");
  check("普通客服登录", Boolean(agent));

  await action("saveKnowledge", {
    sessionToken: admin, question: "退款多久到账",
    answer: "退款审核通过后 3 个工作日内原路到账。", category: "售后",
  });

  /* ---- AI 额度口径与发放 ---- */
  const q0 = dataOf(await action("getAiQuota", { sessionToken: admin })).quota ?? {};
  check("默认自备模型不扣费", q0.mode === "own_model" && q0.balance === 0,
    JSON.stringify(q0));
  check("额度包口径 99/1万 299/3.5万 699/9万",
    JSON.stringify(q0.packs?.map((x) => [x.priceCents, x.credits]))
      === JSON.stringify([[9900, 10000], [29900, 35000], [69900, 90000]]),
    JSON.stringify(q0.packs));
  const agentGrant = await action("grantAiQuotaPack",
    { sessionToken: agent, packCode: "pack99" });
  check("普通客服不能发放额度", Boolean(errOf(agentGrant)), JSON.stringify(agentGrant.body));
  const granted = dataOf(await action("grantAiQuotaPack", {
    sessionToken: admin, packCode: "pack99", paymentRef: "PAY-285-001",
  })).quota ?? {};
  check("发放 99 元包入账 1 万条并切扣减模式",
    granted.mode === "pack" && granted.balance === 10000
      && granted.totalGranted === 10000, JSON.stringify(granted));
  const dupGrant = await action("grantAiQuotaPack", {
    sessionToken: admin, packCode: "pack99", paymentRef: "PAY-285-001",
  });
  check("同一付款凭证不能重复入账", errOf(dupGrant).includes("重复"),
    JSON.stringify(dupGrant.body));

  /* ---- 商品卡带上下文建会话 ---- */
  const conv1 = dataOf(await action("visitorStart", {
    visitorName: "卡片访客", channel: "网站",
    card: {
      type: "product", productId: "P100", title: "云朵抱枕",
      priceCents: 9900, originalPriceCents: 12900, sku: "SKU-P100",
      stockLabel: "现货", url: "https://example.com/p/100",
      attributes: [{ label: "颜色", value: "奶白" }],
    },
    contextNote: "这款抱枕能机洗吗？",
  }));
  check("带商品卡建会话", Boolean(conv1.id && conv1.visitorToken),
    JSON.stringify(conv1));
  const detail1 = dataOf(await action("getConversation",
    { id: conv1.id, visitorToken: conv1.visitorToken }));
  const cardMsg = (detail1.messages ?? []).find((m) => m.kind === "product_card");
  check("商品卡落库结构化快照", cardMsg?.card?.title === "云朵抱枕"
    && cardMsg?.card?.priceCents === 9900
    && cardMsg?.card?.attributes?.[0]?.value === "奶白",
    JSON.stringify(cardMsg));
  check("商品卡正文保留访客原话", cardMsg?.body === "这款抱枕能机洗吗？",
    cardMsg?.body);

  /* ---- 订单卡发送 + AI 真实扣减 ---- */
  const callsBefore = llmCalls;
  const sendOrder = await action("visitorSend", {
    conversationId: conv1.id, visitorToken: conv1.visitorToken, body: "",
    card: {
      type: "order", orderNo: "JZ285ORDER01", title: "云朵抱枕",
      amountCents: 9900, status: "shipped", logisticsLabel: "顺丰已揽收",
      items: [{ name: "云朵抱枕", qty: 1, priceCents: 9900 }],
    },
  });
  check("订单卡可空正文发送", !errOf(sendOrder), JSON.stringify(sendOrder.body));
  const detail2 = dataOf(await action("getConversation",
    { sessionToken: admin, id: conv1.id }));
  const orderMsg = (detail2.messages ?? []).find((m) => m.kind === "order_card");
  check("订单卡落库+状态文案归一+摘要兜底",
    orderMsg?.card?.orderNo === "JZ285ORDER01"
      && orderMsg?.card?.statusLabel === "已发货"
      && orderMsg.body.includes("[订单咨询]")
      && orderMsg.body.includes("JZ285ORDER01"),
    JSON.stringify(orderMsg));
  check("AI 回复真实调用假模型", llmCalls > callsBefore, `calls=${llmCalls}`);
  const q1 = dataOf(await action("getAiQuota", { sessionToken: admin }));
  /* v3.5.2：开场卡片 contextNote 是真实问题，现与已有会话
     发卡同口径 AI 作答扣 1 条，订单卡再扣 1 条共 2 条。 */
  check("AI 回复扣额度（开场问题+订单卡各1条）", q1.quota?.balance === 9998
    && q1.quota?.totalUsed === 2, JSON.stringify(q1.quota));
  check("扣减流水记 feature", (q1.ledger ?? []).some(
    (r) => r.kind === "consume" && r.feature === "ai_reply" && r.delta === -1),
    JSON.stringify(q1.ledger?.slice(0, 3)));

  /* ---- 非法卡片拒绝 ---- */
  const badCard = await action("visitorSend", {
    conversationId: conv1.id, visitorToken: conv1.visitorToken, body: "",
    card: { type: "product", title: "坏卡", url: "javascript:alert(1)" },
  });
  check("javascript: 卡片链接拒绝", Boolean(errOf(badCard)),
    JSON.stringify(badCard.body));
  const emptySend = await action("visitorSend", {
    conversationId: conv1.id, visitorToken: conv1.visitorToken, body: "",
  });
  check("空正文无卡片拒绝", Boolean(errOf(emptySend)),
    JSON.stringify(emptySend.body));

  /* ---- 客服发卡 ---- */
  const agentCard = await action("agentSend", {
    sessionToken: admin, conversationId: conv1.id, body: "推荐这款",
    card: { type: "product", title: "云朵抱枕大号", priceCents: 13900 },
  });
  check("客服可发商品卡", !errOf(agentCard), JSON.stringify(agentCard.body));

  /* ---- 系统通知 ---- */
  const pubAll = dataOf(await action("publishSystemNotice", {
    sessionToken: admin, title: "今晚短时维护", body: "23:00-23:30 维护",
    severity: "warn", audience: "all",
  }));
  const pubAdmin = dataOf(await action("publishSystemNotice", {
    sessionToken: admin, title: "仅管理员通知", severity: "info",
    audience: "admin",
  }));
  check("管理员发布系统通知", Boolean(pubAll.id && pubAdmin.id),
    JSON.stringify({ pubAll, pubAdmin }));
  const agentPub = await action("publishSystemNotice",
    { sessionToken: agent, title: "越权发布" });
  check("普通客服不能发布通知", Boolean(errOf(agentPub)),
    JSON.stringify(agentPub.body));
  const agentNotices = dataOf(await action("listSystemNotices",
    { sessionToken: agent }));
  check("普通客服只见全体通知不见管理员通知",
    (agentNotices.items ?? []).some((n) => n.id === pubAll.id)
      && !(agentNotices.items ?? []).some((n) => n.id === pubAdmin.id),
    JSON.stringify(agentNotices.items?.map((n) => n.title)));
  const readRes = dataOf(await action("markSystemNoticesRead",
    { sessionToken: agent, ids: [pubAll.id] }));
  const agentNotices2 = dataOf(await action("listSystemNotices",
    { sessionToken: agent }));
  check("系统通知已读记服务端", readRes.readCount === 1
    && (agentNotices2.items ?? []).find((n) => n.id === pubAll.id)?.isRead === true,
    JSON.stringify({ readRes, items: agentNotices2.items }));

  /* ---- 账号状态总览 + 状态派生通知 ---- */
  const overview = dataOf(await action("getAccountStatusOverview",
    { sessionToken: admin }));
  check("账号总览含额度与坐席", overview.headline?.includes("AI 额度 9998 条")
    && overview.aiQuota?.balance === 9998
    && typeof overview.seats?.online === "number",
    JSON.stringify(overview).slice(0, 400));
  const settings = dataOf(await action("getSettings",
    { sessionToken: admin })).settings;
  settings.accountStatus = "expiring";
  await action("saveSettings", { sessionToken: admin, settings });
  const overview2 = dataOf(await action("getAccountStatusOverview",
    { sessionToken: admin }));
  const adminNotices = dataOf(await action("listSystemNotices",
    { sessionToken: admin }));
  check("账号即将到期进总览提示", overview2.severity === "warn"
    && (overview2.hints ?? []).some((h) => h.text.includes("即将到期")),
    JSON.stringify(overview2.hints));
  check("账号状态自动派生系统通知",
    (adminNotices.items ?? []).some((n) => n.title === "账号即将到期"
      && n.kind === "derived"),
    JSON.stringify(adminNotices.items?.map((n) => n.title)));
  settings.accountStatus = "trial";
  const settings2 = dataOf(await action("getSettings",
    { sessionToken: admin })).settings;
  settings2.accountStatus = "trial";
  await action("saveSettings", { sessionToken: admin, settings: settings2 });

  /* ---- 额度耗尽降级 ---- */
  /* conv1 已被客服接入（active），访客消息不再跑 AI；
     耗尽/退回/自备计量用新会话验 AI 路径。 */
  const conv2 = dataOf(await action("visitorStart",
    { visitorName: "额度访客", channel: "网站" }));
  const qNow = dataOf(await action("getAiQuota", { sessionToken: admin })).quota;
  await action("adjustAiQuota", {
    sessionToken: admin, delta: -(qNow.balance - 1), note: "测试调至 1 条",
  });
  await action("visitorSend", {
    conversationId: conv2.id, visitorToken: conv2.visitorToken,
    body: "退款多久到账？",
  });
  const qEmpty = dataOf(await action("getAiQuota", { sessionToken: admin })).quota;
  check("额度扣至 0", qEmpty.balance === 0 && qEmpty.exhausted === true,
    JSON.stringify(qEmpty));
  const callsAtEmpty = llmCalls;
  const sendExhausted = await action("visitorSend", {
    conversationId: conv2.id, visitorToken: conv2.visitorToken,
    body: "退款多久到账？",
  });
  check("额度耗尽不再调用模型", llmCalls === callsAtEmpty,
    `calls ${callsAtEmpty} -> ${llmCalls}`);
  check("额度耗尽走降级不报错", !errOf(sendExhausted),
    JSON.stringify(sendExhausted.body));
  const detail3 = dataOf(await action("getConversation",
    { sessionToken: admin, id: conv2.id }));
  check("耗尽降级给知识库答案或转人工",
    (detail3.messages ?? []).some((m) => m.body.includes("3 个工作日"))
      || detail3.conversation?.status === "waiting",
    JSON.stringify(detail3.conversation?.status));
  const noticesAfterEmpty = dataOf(await action("listSystemNotices",
    { sessionToken: admin }));
  check("额度耗尽派生管理员通知",
    (noticesAfterEmpty.items ?? []).some((n) => n.title === "AI 额度已用完"),
    JSON.stringify(noticesAfterEmpty.items?.map((n) => n.title)));

  /* ---- 模型失败退回 ---- */
  await action("adjustAiQuota",
    { sessionToken: admin, delta: 5, note: "测试补 5 条" });
  llmFail = true;
  await action("visitorSend", {
    conversationId: conv2.id, visitorToken: conv2.visitorToken,
    body: "退款多久到账？",
  });
  llmFail = false;
  const qRefund = dataOf(await action("getAiQuota", { sessionToken: admin }));
  check("模型失败退回额度净扣 0", qRefund.quota?.balance === 5,
    JSON.stringify(qRefund.quota));
  check("退回流水留痕", (qRefund.ledger ?? []).some(
    (r) => r.kind === "refund" && r.delta === 1),
    JSON.stringify(qRefund.ledger?.slice(0, 4)));

  /* ---- 自备模型不扣 ---- */
  await action("setAiQuotaMode", { sessionToken: admin, mode: "own_model" });
  const usedBefore = dataOf(await action("getAiQuota",
    { sessionToken: admin })).quota.totalUsed;
  await action("visitorSend", {
    conversationId: conv2.id, visitorToken: conv2.visitorToken,
    body: "退款多久到账？",
  });
  const qOwn = dataOf(await action("getAiQuota", { sessionToken: admin })).quota;
  check("自备模型只计量不扣余额", qOwn.balance === 5
    && qOwn.totalUsed === usedBefore + 1, JSON.stringify(qOwn));

  /* ---- embed SDK 卡片命令 ---- */
  const embedJs = await (await fetch(`${base}/embed.js`)).text();
  check("embed.js 含 setContext/sendCard/data-context-card",
    embedJs.includes("setContext") && embedJs.includes("sendCard")
      && embedJs.includes("contextCard"), embedJs.slice(0, 200));
} finally {
  await stopServer();
  llm.close();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.8.5 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
