/* v2.8.1 回归：AI 引导流程（名称/触发/编号步骤）+ FAQ 图片附件
   主动发送 + MCP 远程接入（配置诚实标注、凭据不回读、SSRF 拒绝）
   + 交接摘要（AI 转人工/坐席转接自动生成五字段、无模型本地规则
   标注、接手可编辑确认、访客不下发）。
   真实 MCP 服务器成功路径需公网 https MCP 服务，本地无法验证
   （与 AI HTTP 工具同口径，不为测试放宽 SSRF）；模型生成摘要同理，
   本地验证 local_rule 降级口径。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败

const root = new URL("..", import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, extra); }
};
const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v281-"));
const port = 28100 + Math.floor(Math.random() * 2000);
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
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

try {
  startServer();
  const health = await waitHealth();
  check("服务启动且版本（当前版本）", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const t0 = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" })).sessionToken;
  await action("changeAccountPassword", {
    sessionToken: t0, currentPassword: "TestPass123!",
    newPassword: "TestPass456!", confirmPassword: "TestPass456!",
  });
  const admin = dataOf(await action("login",
    { account: "admin", password: "TestPass456!" })).sessionToken;
  check("管理员登录", Boolean(admin));

  /* ---- AI 引导流程 ---- */
  const flowSave = await action("saveAiFlow", {
    sessionToken: admin, name: "退货引导",
    triggerKeywords: ["怎么退货", "退货流程"],
    steps: [
      { title: "打开订单详情", body: "在「我的订单」找到要退的订单" },
      { title: "申请退货", body: "点「申请退货」选择原因" },
      { title: "寄回商品", body: "按页面地址寄回并填写运单号" },
    ],
    enabled: true, sortOrder: 0,
  });
  check("保存引导流程", flowSave.status === 200 && dataOf(flowSave).id > 0,
    JSON.stringify(flowSave.body));
  const flows = dataOf(await action("listAiFlows", { sessionToken: admin })).items ?? [];
  check("流程列表含名称/触发/步骤",
    flows.length === 1 && flows[0].name === "退货引导"
    && flows[0].triggerKeywords.includes("退货流程") && flows[0].steps.length === 3,
    JSON.stringify(flows));
  const vs1 = dataOf(await action("visitorStart", { visitorName: "流程访客" }));
  await action("visitorSend", { conversationId: vs1.id,
    visitorToken: vs1.visitorToken, body: "请问退货流程是怎样的？" });
  const detail1 = dataOf(await action("getConversation",
    { sessionToken: admin, id: vs1.id }));
  const flowMsg = detail1.messages?.find((m) => m.sender === "ai"
    && m.body.includes("1. 打开订单详情"));
  check("访客命中触发词收到编号步骤",
    Boolean(flowMsg) && flowMsg.body.includes("2. 申请退货")
    && flowMsg.body.includes("3. 寄回商品")
    && flowMsg.sourceRef === "引导流程：退货引导",
    JSON.stringify(detail1.messages?.map((m) => m.body)));
  const flows2 = dataOf(await action("listAiFlows", { sessionToken: admin })).items ?? [];
  check("流程命中计数 +1", flows2[0]?.hits === 1, JSON.stringify(flows2));

  /* ---- FAQ 图片附件主动发送 ---- */
  const upload = await action("uploadKnowledgeImage", {
    sessionToken: admin, dataBase64: PNG_1PX, mimeType: "image/png" });
  const imageUrl = dataOf(upload).imageUrl ?? "";
  check("上传 FAQ 图片附件返回存储路径",
    upload.status === 200 && imageUrl.startsWith("/blobs/knowledge-images/"),
    JSON.stringify(upload.body));
  const kbSave = await action("saveKnowledge", {
    sessionToken: admin, question: "发票抬头怎么填？",
    answer: "在开票页面填写公司全称与税号即可，示意图如下。",
    category: "支付", enabled: true, aliases: [], imageUrl,
  });
  const kbId = dataOf(kbSave).id;
  check("知识条目挂图片附件", kbSave.status === 200 && kbId > 0,
    JSON.stringify(kbSave.body));
  const kbList = dataOf(await action("listKnowledge", { sessionToken: admin })).items ?? [];
  const kbItem = kbList.find((k) => k.id === kbId);
  check("知识列表回附件路径与预览",
    kbItem?.imageUrl === imageUrl && Boolean(kbItem?.imagePreviewUrl),
    JSON.stringify(kbItem));
  const vs2 = dataOf(await action("visitorStart", { visitorName: "发票访客" }));
  await action("visitorSend", { conversationId: vs2.id,
    visitorToken: vs2.visitorToken, body: "发票抬头怎么填？" });
  const detail2 = dataOf(await action("getConversation",
    { sessionToken: admin, id: vs2.id }));
  const imgMsg = detail2.messages?.find((m) => m.sender === "ai" && m.kind === "image");
  check("AI 命中 FAQ 后主动发图片附件",
    Boolean(imgMsg) && imgMsg.imageUrl.includes("/blobs/"),
    JSON.stringify(detail2.messages?.map((m) => [m.sender, m.kind, m.body])));
  // 旧客户端保存不带 imageUrl 保留附件；外链附件拒绝
  await action("saveKnowledge", {
    sessionToken: admin, id: kbId, question: "发票抬头怎么填？",
    answer: "在开票页面填写公司全称与税号即可，示意图如下。",
    category: "支付", enabled: true,
  });
  const kbList2 = dataOf(await action("listKnowledge", { sessionToken: admin })).items ?? [];
  check("旧客户端保存保留图片附件",
    kbList2.find((k) => k.id === kbId)?.imageUrl === imageUrl);
  const badImg = await action("saveKnowledge", {
    sessionToken: admin, question: "外链图测试", answer: "x",
    category: "通用", enabled: true, imageUrl: "https://example.com/a.png",
  });
  check("外链图片附件被拒绝", badImg.status !== 200, JSON.stringify(badImg.body));

  /* ---- MCP 配置诚实标注 ---- */
  const settings0 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("默认 MCP 未配置（空列表）",
    Array.isArray(settings0.mcpServers) && settings0.mcpServers.length === 0,
    JSON.stringify(settings0.mcpServers));
  const unconfigured = dataOf(await action("testMcpServer", {
    sessionToken: admin,
    server: { id: "mcp-new", name: "未配", description: "", url: "https://",
      authType: "none", authValue: "", hasAuth: false, enabled: true },
  }));
  check("MCP 未配置如实返回 configured=false",
    unconfigured.ok === false && unconfigured.configured === false
    && unconfigured.error.includes("未配置"),
    JSON.stringify(unconfigured));
  const privateMcp = dataOf(await action("testMcpServer", {
    sessionToken: admin,
    server: { id: "mcp-priv", name: "内网", description: "",
      url: "https://127.0.0.1/mcp", authType: "none", authValue: "",
      hasAuth: false, enabled: true },
  }));
  check("MCP 内网地址 SSRF 拒绝",
    privateMcp.ok === false && privateMcp.error.includes("公网 https"),
    JSON.stringify(privateMcp));
  const saveMcp = await action("saveSettings", { sessionToken: admin, settings: {
    ...settings0,
    mcpServers: [{ id: "mcp-1", name: "订单 MCP", description: "查订单",
      url: "https://mcp.example.com/mcp", authType: "bearer",
      authValue: "secret-token-281", hasAuth: false, enabled: true }],
  } });
  check("保存 MCP 配置", saveMcp.status === 200, JSON.stringify(saveMcp.body));
  const settings1 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("MCP 凭据不回读只给 hasAuth",
    settings1.mcpServers[0]?.authValue === ""
    && settings1.mcpServers[0]?.hasAuth === true
    && !JSON.stringify(settings1).includes("secret-token-281"),
    JSON.stringify(settings1.mcpServers));
  const legacy = { ...settings1 };
  delete legacy.mcpServers;
  const saveLegacy = await action("saveSettings",
    { sessionToken: admin, settings: legacy });
  const settings2 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("旧客户端保存保留 MCP 配置",
    saveLegacy.status === 200 && settings2.mcpServers.length === 1
    && settings2.mcpServers[0].hasAuth === true,
    JSON.stringify({ st: saveLegacy.status, m: settings2.mcpServers }));
  const badSave = await action("saveSettings", { sessionToken: admin, settings: {
    ...settings2,
    mcpServers: [{ id: "mcp-2", name: "本地", description: "",
      url: "http://localhost:3000/mcp", authType: "none", authValue: "",
      hasAuth: false, enabled: true }],
  } });
  check("启用 MCP 非 https 保存被拒绝并说明不支持 stdio",
    badSave.status !== 200
    && JSON.stringify(badSave.body).includes("stdio"),
    JSON.stringify(badSave.body));

  /* ---- 交接摘要：AI 转人工 ---- */
  const vs3 = dataOf(await action("visitorStart",
    { visitorName: "交接访客", contact: "13800001111" }));
  await action("visitorSend", { conversationId: vs3.id,
    visitorToken: vs3.visitorToken,
    body: "我的订单 ORD-20261217-88 一直没发货，很着急，退款怎么处理？" });
  await action("visitorSend", { conversationId: vs3.id,
    visitorToken: vs3.visitorToken, body: "转人工客服" });
  const detail3 = dataOf(await action("getConversation",
    { sessionToken: admin, id: vs3.id }));
  const hs = detail3.conversation?.handoffSummary;
  check("AI 转人工自动生成交接摘要五字段",
    detail3.conversation?.status === "waiting" && Boolean(hs)
    && hs.demand.includes("ORD-20261217-88")
    && typeof hs.attempted === "string" && hs.attempted.length > 0
    && hs.emotionIntent.includes("退款")
    && hs.keyInfo.includes("13800001111")
    && hs.todo.length > 0,
    JSON.stringify(detail3.conversation?.handoffSummary));
  check("无模型时来源诚实标注 local_rule",
    detail3.conversation?.handoffSummarySource === "local_rule",
    detail3.conversation?.handoffSummarySource);
  const visitorView = dataOf(await action("getConversation",
    { id: vs3.id, visitorToken: vs3.visitorToken }));
  check("访客模式不下发交接摘要",
    visitorView.conversation?.handoffSummary === null
    && visitorView.conversation?.handoffSummarySource === "",
    JSON.stringify(visitorView.conversation?.handoffSummary));
  const confirm = await action("updateHandoffSummary", {
    sessionToken: admin, conversationId: vs3.id, confirm: true,
    summary: { ...hs, todo: "接手后先查 ORD-20261217-88 发货状态再回复客户" },
  });
  check("接手客服编辑并确认交接摘要",
    confirm.status === 200 && dataOf(confirm).handoffSummarySource === "manual"
    && Boolean(dataOf(confirm).confirmedBy) && Boolean(dataOf(confirm).confirmedAt),
    JSON.stringify(confirm.body));

  /* ---- 交接摘要：坐席转接（摘要留空自动生成） ---- */
  const transfer = await action("transferConversation", {
    sessionToken: admin, conversationId: vs3.id,
    toGroup: "", toAgent: "小王", reason: "需专家处理", summary: "", todo: "",
  });
  const record = dataOf(transfer).record;
  check("转接留空摘要自动生成交接摘要",
    transfer.status === 200 && Boolean(record?.handoffSummary)
    && record.handoffSummary.demand.includes("ORD-20261217-88")
    && record.summary.length > 0 && record.todo.length > 0
    && ["model", "local_rule"].includes(record.handoffSummarySource),
    JSON.stringify(transfer.body).slice(0, 400));
  const detail4 = dataOf(await action("getConversation",
    { sessionToken: admin, id: vs3.id }));
  check("待接手交接卡片含结构化摘要",
    Boolean(detail4.latestTransfer?.handoffSummary)
    && detail4.conversation?.handoffSummary?.demand.includes("ORD-20261217-88"),
    JSON.stringify(detail4.latestTransfer).slice(0, 300));

  /* ---- 静态：迁移与登录页未动 ---- */
  const migration = readFileSync(
    join(root, "drizzle/0033_ai_flows_faq_image.sql"), "utf8");
  check("迁移 0033 含流程表/FAQ 图片/交接摘要列",
    migration.includes("CREATE TABLE IF NOT EXISTS ai_flows")
    && migration.includes("knowledge ADD COLUMN image_url")
    && migration.includes("handoff_summary"));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.8.1 AI流程/FAQ附件/MCP/交接摘要回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
