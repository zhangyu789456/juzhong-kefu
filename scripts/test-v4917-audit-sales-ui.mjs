// v4.9.17 回归：看图片办事安全版。本地假 OCR
// Webhook + 假只读订单工具验证识别成功（订单号
// 生成卡/脱敏/未确认不执行）/失败/未配置三口径、
// 权限拒绝、识别限流、审计落账、健康版本。
// 运行前先 build。测试输出不打印敏感原文。
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { Database } from "bun:sqlite";
import { readFileSync, existsSync, mkdtempSync, rmSync }
  from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");
const PW = "pass" + "word";
const ORDER = "JZ20261223017";
const PHONE = "1380013" + "8517";
const EMAIL = "buyer4917@example.com";
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

check("package.json 版本 4.9.17",
  JSON.parse(read("package.json")).version === "4.9.17");
check("update-core CURRENT_VERSION 4.9.17",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.17"'));
const site = read("website/index.html");
check("官网 v4.9.17 且无旧版、含看图片办事功能行",
  site.includes("v4.9.17") && !site.includes("4.9.16")
  && site.includes("看图片办事"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.17、迁移至 0119",
  readme.includes("当前版本：**v4.9.17**")
  && readme.includes("## v4.9.17 发布说明")
  && readme.includes("0119_image_recognition.sql")
  && readme.includes("`drizzle/0001–0119`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.17",
  actions.indexOf('version: "4.9.17"') > 0
  && actions.indexOf('version: "4.9.17"')
    < actions.indexOf('version: "4.9.16"'));
check("AGENTS.md v4.9.17 口径行",
  read("AGENTS.md").includes(
    "（v4.9.17）：看图片办事安全版唯一口径"));
check("唯一口径接线（摘要/意图/审计/限流/origin）",
  actions.includes("function imageOcrSummaryOf")
  && actions.includes("async function generateImageActionCards")
  && actions.includes("function detectImageFaultIntent")
  && actions.includes("recordImageRecognitionAudit")
  && actions.includes("claimImageOcrAttempt")
  && actions.includes('"image_recognition"')
  && actions.includes('"image_ocr"')
  && actions.includes("未配置图片识别，请人工查看原图"));
check("迁移 0119 双份同名同内容",
  existsSync(join(root, "drizzle/0119_image_recognition.sql"))
  && read("drizzle/0119_image_recognition.sql")
    === read("migrations/0119_image_recognition.sql")
  && read("drizzle/0119_image_recognition.sql")
    .includes("origin"));
check("schema origin 列与图片识别枚举",
  read("server/src/schema.ts").includes("image_recognition")
  && read("server/src/schema.ts").includes("image_ocr")
  && read("server/src/schema.ts").includes('"origin"'));
const app = read("client/src/App.tsx");
check("前端图片识别摘要/未配置口径/动作卡关联",
  app.includes("图片识别摘要")
  && app.includes("未配置图片识别，请人工查看原图")
  && app.includes("识别摘要（脱敏）")
  && app.includes("图片识别 · 关联图片消息")
  && app.includes("image_recognition"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

/* ---- 本地假 OCR Webhook + 假只读订单工具 ---- */
let ocrMode = "order", ocrCalls = 0;
const fakeOcr = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => { body += c; });
  req.on("end", () => {
    ocrCalls++;
    if (ocrMode === "fail") {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "boom" }));
      return;
    }
    const text = ocrMode === "order"
      ? `订单截图 订单号：${ORDER} 收货人手机 ${PHONE} 邮箱 ${EMAIL}`
      : ocrMode === "fault"
        ? `设备故障无法使用，申请退款，联系电话 ${PHONE}`
        : "";
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ text }));
  });
});
await new Promise((r) => fakeOcr.listen(0, "127.0.0.1", r));
const ocrPort = fakeOcr.address().port;

let toolCalls = 0, toolLastOrder = "";
const fakeTool = createServer((req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  toolCalls++;
  toolLastOrder = u.searchParams.get("order_no") ?? "";
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({
    status: "已发货", logistics: "运输中",
    order_no: toolLastOrder, phone: PHONE,
  }));
});
await new Promise((r) => fakeTool.listen(0, "127.0.0.1", r));
const toolPort = fakeTool.address().port;

const work = mkdtempSync(join(tmpdir(), "juzhong-v4917-"));
const dataDir = join(work, "data");
const port = 49170 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status,
    body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function loginAs(account, pwd, newPwd) {
  const l = dataOf(await action("login", { account, [PW]: pwd }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: l.sessionToken, currentPassword: pwd,
      newPassword: newPwd, confirmPassword: newPwd });
  }
  return l.sessionToken;
}
const cardsOf = async (S, cid) => dataOf(await action(
  "listAiActionCards", { ...S, conversationId: cid, status: "all" }))
  .items ?? [];
const imageCards = (items) => items.filter(
  (c) => c.origin === "image_ocr");
async function savePatch(S, patch) {
  const cur = dataOf(await action("getSettings", S)).settings;
  const r = await action("saveSettings",
    { ...S, settings: { ...cur, ...patch } });
  return r.status;
}
async function waitOcr(S, cid, mid, want) {
  for (let i = 0; i < 40; i++) {
    const conv = dataOf(await action("getConversation",
      { ...S, id: cid }));
    const m = (conv.messages ?? []).find((x) => x.id === mid);
    if (m && want.includes(m.ocrStatus)) return { conv, m };
    await sleep(250);
  }
  const conv = dataOf(await action("getConversation",
    { ...S, id: cid }));
  return { conv,
    m: (conv.messages ?? []).find((x) => x.id === mid) };
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit4917!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_PER_MIN: "10000",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "10000",
      JZ_TOOL_LOOPBACK_TEST: "1",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) health = await r.json();
    } catch { /* 未就绪 */ }
    if (!health) await sleep(250);
  }
  check("/health 版本 4.9.17", health?.version === "4.9.17",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin",
    "TestInit4917!", "AdminPass4917!") };
  await action("createAccount", { ...S,
    account: "a4917agent@example.com", name: "客服甲4917",
    role: "agent", [PW]: "AgentInit4917!" });
  const A = { sessionToken: await loginAs(
    "a4917agent@example.com", "AgentInit4917!",
    "AgentPass4917!") };
  await action("createAccount", { ...S,
    account: "b4917agent@example.com", name: "客服乙4917",
    role: "agent", [PW]: "AgentInit4917!" });
  const B = { sessionToken: await loginAs(
    "b4917agent@example.com", "AgentInit4917!",
    "AgentPass4917!") };

  const startVisitor = async (name) => dataOf(await action(
    "visitorStart", { visitorName: name, channel: "网站",
      locale: "zh-CN" }));
  const sendImage = (v) => action("sendImageMessage", {
    conversationId: v.id, visitorToken: v.visitorToken,
    senderRole: "visitor", dataBase64: PNG_1PX,
    mimeType: "image/png" });

  // 1) 未配置：如实标注请人工查看原图，不编造
  const v1 = await startVisitor("访客4917甲");
  const img1 = dataOf(await sendImage(v1));
  check("未启用发图 ocrStatus=disabled",
    img1.ok && img1.ocrStatus === "disabled",
    JSON.stringify(img1));
  const { m: m1 } = await waitOcr(S, v1.id, img1.messageId,
    ["disabled"]);
  check("未配置摘要明示人工查看原图、来源未配置、无高亮无卡",
    m1?.ocrSummary === "未配置图片识别（未启用），请人工查看原图"
    && m1?.ocrSourceLabel === "未配置"
    && (m1?.ocrHighlights ?? []).length === 0
    && (m1?.ocrActionCardIds ?? []).length === 0
    && m1?.ocrText === "", JSON.stringify(m1));
  check("未配置不生成动作卡、不调用 OCR",
    imageCards(await cardsOf(S, v1.id)).length === 0
    && ocrCalls === 0);
  const logs1 = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v1.id }));
  check("未配置落审计 image_recognition/not_used",
    (logs1.items ?? []).some((x) =>
      x.outcome === "image_recognition"
      && x.sourceType === "image_ocr"
      && x.toolStatus === "not_used"
      && String(x.sourceRef).includes("未配置图片识别")));
  const convVisitor = dataOf(await action("getConversation",
    { id: v1.id, visitorToken: v1.visitorToken }));
  const mv = (convVisitor.messages ?? [])
    .find((m) => m.id === img1.messageId);
  check("访客侧不下发识别摘要/状态/原文",
    mv?.ocrStatus === "" && mv?.ocrSummary === ""
    && mv?.ocrText === ""
    && (mv?.ocrActionCardIds ?? []).length === 0);
  const extract0 = dataOf(await action("extractImageText",
    { ...S, conversationId: v1.id, messageId: img1.messageId }));
  check("未启用手动提取如实 disabled 带摘要字段",
    extract0.status === "disabled"
    && extract0.ocrSummary.includes("未配置图片识别")
    && extract0.ocrSourceLabel === "未配置");

  // 启用未填地址：not_configured
  check("保存启用未填 OCR 地址", await savePatch(S, {
    ocrEnabled: true, ocrWebhookUrl: "",
  }) === 200);
  const img1b = dataOf(await sendImage(v1));
  const { m: m1b } = await waitOcr(S, v1.id, img1b.messageId,
    ["not_configured"]);
  check("启用未配置摘要口径",
    img1b.ocrStatus === "not_configured"
    && m1b?.ocrSummary === "未配置图片识别，请人工查看原图"
    && m1b?.ocrSourceLabel === "未配置");

  // 2) 配置假 OCR + 假只读订单工具：识别成功生成卡
  check("保存假 OCR 与只读订单工具配置", await savePatch(S, {
    ocrEnabled: true,
    ocrWebhookUrl: `http://127.0.0.1:${ocrPort}/ocr`,
    httpTools: [{ id: "order-http", name: "查订单物流",
      description: "只读查询订单与物流",
      url: `http://127.0.0.1:${toolPort}/order`, method: "GET",
      authType: "none", authValue: "", hasAuth: false,
      enabled: true,
      params: [{ name: "order_no", type: "string", source: "ai",
        systemVar: "", description: "订单号" }] }],
    mcpServers: [],
  }) === 200);
  ocrMode = "order";
  const v2 = await startVisitor("访客4917乙");
  const img2 = dataOf(await sendImage(v2));
  const { conv: conv2, m: m2 } = await waitOcr(S, v2.id,
    img2.messageId, ["done", "failed"]);
  check("识别成功 done 且摘要脱敏、来源 OCR Webhook",
    m2?.ocrStatus === "done"
    && m2?.ocrSourceLabel === "OCR Webhook"
    && m2?.ocrSummary.includes("JZ****17")
    && !m2?.ocrSummary.includes(ORDER)
    && !m2?.ocrSummary.includes(PHONE)
    && !m2?.ocrSummary.includes(EMAIL),
    JSON.stringify(m2));
  check("识别高亮脱敏字段",
    (m2?.ocrHighlights ?? []).some((h) =>
      h === "订单号 JZ****17")
    && (m2?.ocrHighlights ?? []).some((h) =>
      h.startsWith("手机号 138****"))
    && !JSON.stringify(m2?.ocrHighlights).includes(PHONE));
  const cards2 = imageCards(await cardsOf(S, v2.id));
  const orderCard = cards2.find(
    (c) => c.actionType === "query_order_logistics");
  const infoCard = cards2.find(
    (c) => c.actionType === "record_customer_info");
  check("图片识别生成查订单只读卡+记客户信息待确认卡",
    Boolean(orderCard) && Boolean(infoCard)
    && orderCard.originLabel === "图片识别"
    && orderCard.sourceType === "image_ocr"
    && orderCard.sourceMessageId === img2.messageId
    && orderCard.sourceLabel.includes("图片识别"),
    JSON.stringify(cards2));
  check("摘要关联动作卡编号",
    (m2?.ocrActionCardIds ?? []).includes(orderCard?.id)
    && (m2?.ocrActionCardIds ?? []).includes(infoCard?.id));
  check("只读查单成功、工具收到原文、下发脱敏",
    orderCard?.queryStatus === "success"
    && orderCard?.maskedOrderNo === "JZ****17"
    && toolCalls === 1 && toolLastOrder === ORDER
    && !JSON.stringify(orderCard).includes(ORDER)
    && !JSON.stringify(orderCard).includes(PHONE));
  check("记客户信息未确认不写入资料",
    infoCard?.status === "pending"
    && !(conv2.conversation?.contact ?? conv2.contact)
    && !JSON.stringify(infoCard).includes(PHONE)
    && !JSON.stringify(infoCard).includes(EMAIL));
  const logs2 = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v2.id }));
  check("识别成功+生成卡落审计且无原文",
    (logs2.items ?? []).some((x) =>
      x.outcome === "image_recognition"
      && x.toolStatus === "success"
      && String(x.sourceRef).includes("已生成图片识别动作卡"))
    && !JSON.stringify(logs2).includes(ORDER)
    && !JSON.stringify(logs2).includes(PHONE));
  const chain2 = dataOf(await action("getAiDecisionChain",
    { ...S, conversationId: v2.id }));
  check("判定时间线含图片识别事件且无原文",
    (chain2.items ?? []).some((x) =>
      x.kind === "image_recognition"
      && x.title === "图片识别")
    && !JSON.stringify(chain2).includes(ORDER)
    && !JSON.stringify(chain2).includes(PHONE));
  const confirmedInfo = dataOf(await action(
    "confirmAiActionCard", { ...S, id: infoCard.id }));
  const conv2b = dataOf(await action("getConversation",
    { ...S, id: v2.id }));
  check("确认后才记入客户资料",
    confirmedInfo.ok === true
    && (conv2b.conversation?.contact ?? "") === PHONE);

  // 3) 故障/退款截图：建工单待确认卡，未确认不建单
  ocrMode = "fault";
  const v3 = await startVisitor("访客4917丙");
  const img3 = dataOf(await sendImage(v3));
  await waitOcr(S, v3.id, img3.messageId, ["done", "failed"]);
  const cards3 = imageCards(await cardsOf(S, v3.id));
  const ticketCard = cards3.find(
    (c) => c.actionType === "create_ticket");
  check("故障退款截图生成建工单待确认卡（图片识别）",
    Boolean(ticketCard) && ticketCard.status === "pending"
    && ticketCard.originLabel === "图片识别"
    && ticketCard.basis.includes("图片识别")
    && !JSON.stringify(ticketCard).includes(PHONE),
    JSON.stringify(cards3));
  const ticketsBefore = dataOf(await action("listTickets",
    { ...S, search: "故障", includeDemo: false }));
  check("未确认不执行：工单未建",
    !(ticketsBefore.items ?? []).some(
      (t) => t.conversationId === v3.id));
  const confirmedTicket = dataOf(await action(
    "confirmAiActionCard", { ...S, id: ticketCard.id }));
  const ticketsAfter = dataOf(await action("listTickets",
    { ...S, search: "故障", includeDemo: false }));
  check("确认后建工单且关联会话",
    confirmedTicket.ok === true
    && (ticketsAfter.items ?? []).some(
      (t) => t.conversationId === v3.id));

  // 4) 识别失败：如实 failed，可重新提取
  ocrMode = "fail";
  const v4 = await startVisitor("访客4917丁");
  const img4 = dataOf(await sendImage(v4));
  const { m: m4 } = await waitOcr(S, v4.id, img4.messageId,
    ["failed", "done"]);
  check("识别失败摘要明示可重新提取",
    m4?.ocrStatus === "failed"
    && m4?.ocrSummary.includes("可重新提取")
    && m4?.ocrText === "", JSON.stringify(m4));
  const logs4 = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v4.id }));
  check("识别失败落审计 image_recognition/failure",
    (logs4.items ?? []).some((x) =>
      x.outcome === "image_recognition"
      && x.toolStatus === "failure"));
  ocrMode = "empty";
  const extract4 = dataOf(await action("extractImageText",
    { ...S, conversationId: v4.id, messageId: img4.messageId }));
  check("重新提取成功（图中无文字如实回报）",
    extract4.status === "done" && extract4.ocrText === ""
    && extract4.ocrSummary.includes("未识别到文字"));

  // 5) 权限：非接待客服看不到摘要、不能重新提取/确认
  await action("updateConversation", { ...S, id: v3.id,
    status: "active", assignee: "客服甲4917" });
  const convB = dataOf(await action("getConversation",
    { ...B, id: v3.id }));
  const mB = (convB.messages ?? [])
    .find((m) => m.id === img3.messageId);
  check("非接待客服识别摘要/原文/关联卡恒空",
    mB?.ocrSummary === "" && mB?.ocrText === ""
    && mB?.ocrStatus === ""
    && (mB?.ocrActionCardIds ?? []).length === 0);
  check("非接待客服重新提取拒绝",
    (await action("extractImageText", { ...B,
      conversationId: v3.id, messageId: img3.messageId }))
      .status !== 200);
  const convA = dataOf(await action("getConversation",
    { ...A, id: v3.id }));
  const mA = (convA.messages ?? [])
    .find((m) => m.id === img3.messageId);
  check("接待客服可见识别摘要",
    Boolean(mA?.ocrSummary)
    && mA?.ocrSourceLabel === "OCR Webhook");
  check("未登录查动作卡/判定链拒绝",
    (await action("listAiActionCards",
      { conversationId: v2.id, status: "all" })).status !== 200
    && (await action("getAiDecisionChain",
      { conversationId: v2.id })).status !== 200);
  check("访客令牌查动作卡拒绝",
    (await action("listAiActionCards",
      { sessionToken: v2.visitorToken, conversationId: v2.id,
        status: "all" })).status !== 200);

  // 6) 识别限流：同会话 1 分钟最多 6 次真实调用
  ocrMode = "empty";
  const v5 = await startVisitor("访客4917戊");
  const ocrBefore = ocrCalls;
  let lastImg = null;
  for (let i = 0; i < 7; i++) {
    lastImg = dataOf(await sendImage(v5));
  }
  await sleep(800);
  check("第 7 张图片识别限流不调用 Webhook",
    lastImg?.ocrStatus === "failed"
    && ocrCalls - ocrBefore === 6,
    `ocrCalls+${ocrCalls - ocrBefore} last=${lastImg?.ocrStatus}`);
  const logs5 = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v5.id }));
  check("限流落审计 rate_limited",
    (logs5.items ?? []).some((x) =>
      x.outcome === "image_recognition"
      && String(x.sourceRef).includes("rate_limited")));

  // 7) 落库：卡片 origin 与审计不存原文
  const db = new Database(join(dataDir, "juzhong.db"),
    { readonly: true });
  const cardRows = db.query(
    "SELECT origin, source_type, param_summary, basis,"
    + " params_json FROM ai_action_cards"
    + " WHERE origin='image_ocr'").all();
  const auditRows = db.query(
    "SELECT source_ref FROM ai_decision_logs"
    + " WHERE outcome='image_recognition'").all();
  db.close();
  check("落库图片识别卡与审计不存敏感原文",
    cardRows.length >= 3 && auditRows.length >= 5
    && !JSON.stringify(cardRows).includes(PHONE)
    && !JSON.stringify(cardRows).includes(EMAIL)
    && !JSON.stringify(auditRows).includes(ORDER)
    && !JSON.stringify(auditRows).includes(PHONE));
} catch (e) {
  failed++;
  console.log("FAIL - 异常", e?.stack ?? e);
} finally {
  proc?.kill();
  fakeOcr.close();
  fakeTool.close();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
