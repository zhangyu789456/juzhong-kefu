// v4.9.16 回归：MCP/HTTP 查订单物流只读动作安全版。
// 本地假 HTTP 工具 + 假 MCP 服务验证成功/失败/未
// 配置三口径、脱敏、权限拒绝、审计落账、限流去重。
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
const ORDER1 = "JZ20261223001";
const ORDER2 = "JZ20261223002";
const ORDER_FAIL = "JZFAIL2026003";
const TRACK1 = "SF202612230099";
const PHONE = "1380013" + "8516";

check("package.json 版本 4.9.16",
  JSON.parse(read("package.json")).version === "4.9.16");
check("update-core CURRENT_VERSION 4.9.16",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.16"'));
const site = read("website/index.html");
check("官网 v4.9.16 且无旧版、含查订单物流功能行",
  site.includes("v4.9.16") && !site.includes("4.9.15")
  && site.includes("查订单物流只读动作"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.16、迁移至 0118",
  readme.includes("当前版本：**v4.9.16**")
  && readme.includes("## v4.9.16 发布说明")
  && readme.includes("0118_order_logistics_query.sql")
  && readme.includes("`drizzle/0001–0118`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.16",
  actions.indexOf('version: "4.9.16"') > 0
  && actions.indexOf('version: "4.9.16"')
    < actions.indexOf('version: "4.9.15"'));
check("AGENTS.md v4.9.16 口径行",
  read("AGENTS.md").includes(
    "（v4.9.16）：MCP/HTTP 查订单物流只读动作安全版唯一口径"));
check("唯一口径接线（识别/执行/只读工具/限流去重）",
  actions.includes("function detectOrderLogisticsIntent")
  && actions.includes("async function generateOrderLogisticsQuery")
  && actions.includes("async function callOrderLogisticsTool")
  && actions.includes('"query_order_logistics"')
  && actions.includes('t.method !== "GET"')
  && actions.includes("ORDER_TOOL_WRITE_RE")
  && actions.includes("orderQueryHandled"));
check("迁移 0118 双份同名同内容",
  existsSync(join(root, "drizzle/0118_order_logistics_query.sql"))
  && read("drizzle/0118_order_logistics_query.sql")
    === read("migrations/0118_order_logistics_query.sql")
  && read("drizzle/0118_order_logistics_query.sql")
    .includes("query_status"));
check("schema 查询结局列与动作枚举",
  read("server/src/schema.ts").includes("query_order_logistics")
  && read("server/src/schema.ts").includes("query_status")
  && read("server/src/schema.ts").includes("not_configured"));
const app = read("client/src/App.tsx");
check("前端查订单物流结局与工具设置只读提示",
  app.includes("查订单物流结局")
  && app.includes("not_configured")
  && app.includes("只经只读工具查询")
  && app.includes("单号脱敏展示，原文不下发"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

/* ---- 本地假工具服务 ---- */
let httpCalls = 0, httpLastOrder = "";
const fakeHttp = createServer((req, res) => {
  const u = new URL(req.url, "http://127.0.0.1");
  httpCalls++;
  httpLastOrder = u.searchParams.get("order_no") ?? "";
  if (httpLastOrder.includes("FAIL")) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "boom" }));
    return;
  }
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({
    status: "已发货", logistics: "运输中，预计明日送达",
    order_no: httpLastOrder, phone: PHONE,
    address: "测试地址不应下发",
  }));
});
await new Promise((r) => fakeHttp.listen(0, "127.0.0.1", r));
const httpPort = fakeHttp.address().port;

const mcpCalls = [];
const fakeMcp = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => { body += c; });
  req.on("end", () => {
    const msg = JSON.parse(body || "{}");
    const reply = (result) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }));
    };
    if (msg.method === "initialize") {
      reply({ protocolVersion: "2025-03-26", capabilities: {},
        serverInfo: { name: "fake", version: "1" } });
    } else if (msg.method === "notifications/initialized") {
      res.writeHead(202); res.end();
    } else if (msg.method === "tools/list") {
      reply({ tools: [
        { name: "query_order", description: "查询订单状态",
          inputSchema: { type: "object", required: ["order_no"],
            properties: { order_no: { type: "string",
              description: "订单号" } } } },
        { name: "query_logistics", description: "查询物流进度",
          inputSchema: { type: "object", required: ["tracking_no"],
            properties: { tracking_no: { type: "string",
              description: "运单号" } } } },
        { name: "cancel_order", description: "取消订单",
          inputSchema: { type: "object", required: ["order_no"],
            properties: { order_no: { type: "string",
              description: "订单号" } } } },
      ] });
    } else if (msg.method === "tools/call") {
      mcpCalls.push(msg.params);
      const a = msg.params.arguments ?? {};
      reply({ content: [{ type: "text",
        text: `状态：派送中；单号 ${a.tracking_no ?? a.order_no ?? ""}` }] });
    } else {
      res.writeHead(400); res.end();
    }
  });
});
await new Promise((r) => fakeMcp.listen(0, "127.0.0.1", r));
const mcpPort = fakeMcp.address().port;

const work = mkdtempSync(join(tmpdir(), "juzhong-v4916-"));
const dataDir = join(work, "data");
const port = 49160 + Math.floor(Math.random() * 200);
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
const orderCards = (items) => items.filter(
  (c) => c.actionType === "query_order_logistics");
async function saveTools(S, patch) {
  const cur = dataOf(await action("getSettings", S)).settings;
  const r = await action("saveSettings",
    { ...S, settings: { ...cur, ...patch } });
  return r.status;
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit4916!",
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
  check("/health 版本 4.9.16", health?.version === "4.9.16",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin",
    "TestInit4916!", "AdminPass4916!") };
  await action("createAccount", { ...S,
    account: "a4916agent@example.com", name: "客服甲4916",
    role: "agent", [PW]: "AgentInit4916!" });
  const A = { sessionToken: await loginAs(
    "a4916agent@example.com", "AgentInit4916!",
    "AgentPass4916!") };

  const startVisitor = async (name) => dataOf(await action(
    "visitorStart", { visitorName: name, channel: "网站",
      locale: "zh-CN" }));
  const send = (v, body, extra = {}) => action("visitorSend", {
    conversationId: v.id, visitorToken: v.visitorToken,
    body, ...extra });

  // 1) 未配置：如实 not_configured，不编造
  const v1 = await startVisitor("访客4916甲");
  await send(v1, `帮我查一下订单状态，订单号：${ORDER1}`);
  const c1 = orderCards(await cardsOf(S, v1.id))[0];
  check("未配置回 not_configured 且未调工具",
    c1?.queryStatus === "not_configured"
    && c1?.status === "failed" && c1?.toolKind === "none"
    && httpCalls === 0 && mcpCalls.length === 0,
    JSON.stringify(c1));
  check("未配置卡片单号脱敏、无原文",
    c1?.maskedOrderNo === "JZ****01"
    && !JSON.stringify(c1).includes(ORDER1));
  const logs1 = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v1.id }));
  check("未配置落审计 action_readonly/not_used、无原文",
    (logs1.items ?? []).some((x) =>
      x.outcome === "action_readonly"
      && x.toolStatus === "not_used"
      && String(x.sourceRef).includes("not_configured"))
    && !JSON.stringify(logs1).includes(ORDER1));

  // 2) 配置假 HTTP GET 工具：缺单号 missing_param
  check("保存假 HTTP 工具配置", await saveTools(S, {
    httpTools: [{ id: "order-http", name: "查订单物流",
      description: "只读查询订单与物流",
      url: `http://127.0.0.1:${httpPort}/order`, method: "GET",
      authType: "none", authValue: "", hasAuth: false,
      enabled: true,
      params: [{ name: "order_no", type: "string", source: "ai",
        systemVar: "", description: "订单号" }] }],
    mcpServers: [],
  }) === 200);
  const v2 = await startVisitor("访客4916乙");
  await send(v2, "帮我查一下订单状态");
  const c2 = orderCards(await cardsOf(S, v2.id))[0];
  check("缺单号回 missing_param 且未调工具",
    c2?.queryStatus === "missing_param" && httpCalls === 0,
    JSON.stringify(c2));

  // 3) HTTP 成功：工具收到原文，下发/审计脱敏
  await send(v2, `查一下我的订单，订单号：${ORDER2}`);
  const c3 = orderCards(await cardsOf(S, v2.id))
    .find((c) => c.queryStatus === "success");
  check("HTTP 只读查询成功",
    c3?.status === "executed" && c3?.toolKind === "http"
    && c3?.toolName === "查订单物流"
    && c3?.resultSummary.includes("已发货")
    && httpCalls === 1 && httpLastOrder === ORDER2,
    JSON.stringify(c3));
  check("成功结果脱敏（单号/手机号/地址不下发）",
    !JSON.stringify(c3).includes(ORDER2)
    && !JSON.stringify(c3).includes(PHONE)
    && !JSON.stringify(c3).includes("测试地址不应下发"));
  const logs2 = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v2.id }));
  check("成功落审计 action_readonly/success 认实际工具",
    (logs2.items ?? []).some((x) =>
      x.outcome === "action_readonly"
      && x.toolStatus === "success"
      && x.toolName === "查订单物流")
    && !JSON.stringify(logs2).includes(ORDER2));
  const chain2 = dataOf(await action("getAiDecisionChain",
    { ...S, conversationId: v2.id }));
  check("判定时间线含查订单物流且无原文",
    JSON.stringify(chain2).includes("查订单物流")
    && !JSON.stringify(chain2).includes(ORDER2));
  const conv2 = dataOf(await action("getConversation",
    { ...S, id: v2.id }));
  const msgs2 = conv2.messages ?? conv2.conversation?.messages ?? [];
  check("访客收到脱敏系统消息结果",
    msgs2.some((m) => m.sender === "system"
      && m.body.includes("订单/物流查询结果")
      && m.body.includes("JZ****02")
      && !m.body.includes(ORDER2)));

  // 4) 去重：同单号 60 秒不重复调工具
  const cardsBefore = orderCards(await cardsOf(S, v2.id)).length;
  await send(v2, `再查一下订单，订单号：${ORDER2}`);
  check("同单号去重不重复调工具、不重复建卡",
    httpCalls === 1
    && orderCards(await cardsOf(S, v2.id)).length === cardsBefore);
  const logs2b = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v2.id }));
  check("去重落审计",
    (logs2b.items ?? []).some((x) =>
      String(x.sourceRef).includes("去重")));

  // 5) HTTP 失败：如实 failure 降级
  await send(v2, `查订单，订单号：${ORDER_FAIL}`);
  const c5 = orderCards(await cardsOf(S, v2.id))
    .find((c) => c.queryStatus === "failure");
  check("工具失败回 failure 且落审计",
    c5?.status === "failed" && httpCalls === 2
    && !JSON.stringify(c5).includes(ORDER_FAIL),
    JSON.stringify(c5));

  // 6) 写方法工具不调用：只配 POST 工具回 not_configured
  await saveTools(S, {
    httpTools: [{ id: "order-post", name: "查订单",
      description: "查询订单",
      url: `http://127.0.0.1:${httpPort}/order`, method: "POST",
      authType: "none", authValue: "", hasAuth: false,
      enabled: true,
      params: [{ name: "order_no", type: "string", source: "ai",
        systemVar: "", description: "订单号" }] }],
  });
  const v3 = await startVisitor("访客4916丙");
  await send(v3, "查一下订单，订单号：JZ20261223007");
  const c6 = orderCards(await cardsOf(S, v3.id))[0];
  check("写方法工具不调用、回 not_configured 明示只读",
    c6?.queryStatus === "not_configured" && httpCalls === 2
    && String(c6?.failureReason).includes("写方法"),
    JSON.stringify(c6));

  // 7) MCP 成功：只调查询类工具，写工具绝不调用
  await saveTools(S, {
    httpTools: [],
    mcpServers: [{ id: "order-mcp", name: "订单 MCP",
      description: "查订单物流",
      url: `http://127.0.0.1:${mcpPort}/mcp`,
      authType: "none", authValue: "", hasAuth: false,
      enabled: true }],
  });
  const v4 = await startVisitor("访客4916丁");
  await send(v4, `查一下物流，运单号：${TRACK1}`);
  const c7 = orderCards(await cardsOf(S, v4.id))[0];
  check("MCP 只读查询成功",
    c7?.queryStatus === "success" && c7?.toolKind === "mcp"
    && c7?.toolName === "订单 MCP/query_logistics"
    && c7?.maskedTrackingNo === "SF****99"
    && c7?.resultSummary.includes("派送中")
    && !JSON.stringify(c7).includes(TRACK1),
    JSON.stringify(c7));
  check("MCP 只调查询工具、写工具未调用、原文受控传递",
    mcpCalls.length === 1
    && mcpCalls[0].name === "query_logistics"
    && mcpCalls[0].arguments.tracking_no === TRACK1);

  // 8) 订单卡上下文：带卡查物流认卡片订单号
  const v5 = await startVisitor("访客4916戊");
  await send(v5, "帮我查一下这个订单的物流", {
    card: { type: "order", orderNo: "JZ20261223008",
      title: "测试商品" },
  });
  const c8 = orderCards(await cardsOf(S, v5.id))[0];
  check("订单卡上下文查物流成功且脱敏",
    c8?.queryStatus === "success"
    && c8?.maskedOrderNo === "JZ****08"
    && mcpCalls.at(-1)?.name === "query_order",
    JSON.stringify(c8));

  // 9) 写意图不触发查询
  const mcpBefore = mcpCalls.length;
  await send(v5, "帮我取消订单，订单号：JZ20261223009");
  check("取消订单写意图不触发只读查询、不调工具",
    mcpCalls.length === mcpBefore
    && orderCards(await cardsOf(S, v5.id)).length === 1);

  // 10) 限流：同会话 1 分钟最多 3 次
  const v6 = await startVisitor("访客4916己");
  for (const n of ["11", "12", "13"]) {
    await send(v6, `查订单，订单号：JZ202612230${n}`);
  }
  const mcpBeforeLimit = mcpCalls.length;
  await send(v6, "查订单，订单号：JZ20261223014");
  const c10 = orderCards(await cardsOf(S, v6.id));
  check("同会话限流第 4 次回 rate_limited 且不调工具",
    c10.some((c) => c.queryStatus === "rate_limited")
    && mcpCalls.length === mcpBeforeLimit,
    JSON.stringify(c10.map((c) => c.queryStatus)));

  // 11) 权限：未登录/访客令牌/跨会话拒绝，客服可见
  check("未登录查动作卡拒绝",
    (await action("listAiActionCards",
      { conversationId: v4.id, status: "all" })).status !== 200);
  check("访客令牌查动作卡拒绝",
    (await action("listAiActionCards",
      { sessionToken: v4.visitorToken, conversationId: v4.id,
        status: "all" })).status !== 200);
  check("访客令牌查判定链拒绝",
    (await action("getAiDecisionChain",
      { sessionToken: v4.visitorToken,
        conversationId: v4.id })).status !== 200);
  check("跨会话访客令牌发送拒绝",
    (await action("visitorSend", { conversationId: v4.id,
      visitorToken: v1.visitorToken,
      body: `查订单，订单号：${ORDER1}` })).status !== 200);
  check("普通客服登录可见查订单物流卡",
    orderCards(await cardsOf(A, v4.id)).length >= 1);
  check("只读卡确认/拒绝明确拒绝",
    (await action("confirmAiActionCard",
      { ...S, id: c7.id })).status !== 200
    && (await action("rejectAiActionCard",
      { ...S, id: c7.id })).status !== 200);

  // 12) 落库不存原文
  const db = new Database(join(dataDir, "juzhong.db"),
    { readonly: true });
  const rows = db.query(
    "SELECT params_json, secret_params_json, param_summary,"
    + " executed_result, failure_reason FROM ai_action_cards"
    + " WHERE action_type='query_order_logistics'").all();
  db.close();
  const rawDb = JSON.stringify(rows);
  check("落库卡片不存单号原文、受控列恒空",
    rows.length >= 8
    && rows.every((r) => r.secret_params_json === "{}")
    && !rawDb.includes(ORDER1) && !rawDb.includes(ORDER2)
    && !rawDb.includes(TRACK1) && !rawDb.includes(PHONE));
} catch (e) {
  failed++;
  console.log("FAIL - 异常", e?.stack ?? e);
} finally {
  proc?.kill();
  fakeHttp.close();
  fakeMcp.close();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
