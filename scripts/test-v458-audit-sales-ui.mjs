// v4.5.8 回归：团队事件通知（新访客/新工单/预约回访/
// 低分评价推送到钉钉/企业微信/飞书群机器人）。改前实测
// （v4.5.7 本地服务）：管理员调 listEventWebhooks/
// saveEventWebhook/deleteEventWebhook/testEventWebhook
// 均回 400 未知接口、设置页无群机器人入口，事件只有
// 站内通知。现通道只经 saveEventWebhook 维护、投递只
// 经 deliverEventWebhook（迁移 0072）。投递目标用
// example.invalid（DNS 不存在）验证失败如实记录，
// SSRF 口径不允许用本地接收端冒充公网机器人。
// 运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.5.8",
  JSON.parse(read("package.json")).version === "4.5.8");
check("update-core CURRENT_VERSION 4.5.8",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.5.8"'));
const site = read("website/index.html");
check("官网 v4.5.8 与 v4.5<em>.8</em> 且无旧版、含事件通知说明",
  site.includes("v4.5.8") && site.includes("v4.5<em>.8</em>")
  && !site.includes("v4.5.7") && site.includes("团队事件通知（群机器人）"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.5.8、迁移至 0072",
  readme.includes("当前版本：**v4.5.8**")
  && readme.includes("## v4.5.8 发布说明")
  && readme.includes("0072_event_webhooks.sql")
  && readme.includes("drizzle/0001–0072"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.5.8",
  actions.indexOf('version: "4.5.8"') > 0
  && actions.indexOf('version: "4.5.8"')
    < actions.indexOf('version: "4.5.7"'));
check("AGENTS.md v4.5.8 口径行",
  read("AGENTS.md").includes("（v4.5.8）：团队事件通知唯一口径"));
check("唯一口径接线（四动作+投递一处+四事件入口）",
  actions.includes("listEventWebhooks: defineAction")
  && actions.includes("saveEventWebhook: defineAction")
  && actions.includes("deleteEventWebhook: defineAction")
  && actions.includes("testEventWebhook: defineAction")
  && actions.includes("async function deliverEventWebhook")
  && (actions.match(/emitEventWebhooks\(ctx,/g) ?? []).length >= 7);
check("迁移 0072 双份一致",
  read("drizzle/0072_event_webhooks.sql")
    === read("migrations/0072_event_webhooks.sql")
  && read("drizzle/0072_event_webhooks.sql")
    .includes("CREATE TABLE IF NOT EXISTS event_webhooks")
  && read("drizzle/0072_event_webhooks.sql")
    .includes("event_webhook_deliveries"));
const app = read("client/src/App.tsx");
check("前端事件通知面板+设置分组",
  app.includes("EventWebhooksPanel")
  && app.includes("事件通知")
  && app.includes("api.saveEventWebhook")
  && app.includes("api.testEventWebhook"));
const runner = read("server/src/runner.ts");
check("审计/只读登记事件通知四动作",
  runner.includes('saveEventWebhook: "保存事件通知通道"')
  && runner.includes('testEventWebhook: "测试事件通知"')
  && runner.includes('"listEventWebhooks", // v4.5.8'));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v458-"));
const port = 45800 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 240);
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword,
      confirmPassword: newPassword });
  }
  return l.sessionToken;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass458!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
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
  check("/health 版本 4.5.8", health?.version === "4.5.8",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs(
    "admin", "TestPass458!", "NewPass458!") };
  await action("createAccount", { ...S, account: "a458@example.com",
    name: "客服甲458", role: "agent", password: "AgentInit458!" });
  const A = { sessionToken: await loginAs(
    "a458@example.com", "AgentInit458!", "AgentPass458!") };

  const deliveriesOf = async () =>
    dataOf(await action("listEventWebhooks", S)).deliveries ?? [];
  const waitDelivery = async (event, count = 1) => {
    for (let i = 0; i < 40; i++) {
      const ds = await deliveriesOf();
      if (ds.filter((d) => d.event === event).length >= count) return ds;
      await sleep(250);
    }
    return deliveriesOf();
  };

  // 权限：普通客服与未登录一律拒绝
  const agentOps = [
    await action("listEventWebhooks", A),
    await action("saveEventWebhook", { ...A, name: "越权群458",
      platform: "dingtalk", url: "https://example.invalid/hook",
      events: ["new_conversation"] }),
    await action("deleteEventWebhook", { ...A, id: 1 }),
    await action("testEventWebhook", { ...A, id: 1 }),
    await action("listEventWebhooks", { sessionToken: "" }),
  ];
  check("普通客服/未登录维护测试删除一律拒绝",
    agentOps.every((r) => r.status >= 400),
    agentOps.map(errOf).join(" | "));

  // 地址与参数校验：http/内网/缺地址/空事件拒绝
  const badSaves = [
    await action("saveEventWebhook", { ...S, name: "坏地址458a",
      platform: "dingtalk", url: "http://example.com/hook",
      events: ["new_conversation"] }),
    await action("saveEventWebhook", { ...S, name: "坏地址458b",
      platform: "dingtalk", url: "https://127.0.0.1:9/hook",
      events: ["new_conversation"] }),
    await action("saveEventWebhook", { ...S, name: "坏地址458c",
      platform: "wecom", url: "https://localhost/hook",
      events: ["new_conversation"] }),
    await action("saveEventWebhook", { ...S, name: "坏地址458d",
      platform: "feishu", url: "", events: ["new_conversation"] }),
    await action("saveEventWebhook", { ...S, name: "坏地址458e",
      platform: "generic", url: "https://example.invalid/hook",
      events: [] }),
  ];
  check("http/内网/缺地址/空订阅保存一律拒绝",
    badSaves.every((r) => r.status >= 400),
    badSaves.map(errOf).join(" | "));

  // 建通道：脱敏下发、密钥不回读、同名异写法拒绝
  const hookUrl = "https://example.invalid/robot/send?access_token=TOKEN458SECRET";
  const created = dataOf(await action("saveEventWebhook", { ...S,
    name: "客服值班群458", platform: "dingtalk", url: hookUrl,
    secret: "SIGN458SECRET",
    events: ["new_conversation", "ticket_created",
      "callback_requested", "low_rating"], enabled: true }));
  const hookId = created.item?.id;
  const dup = await action("saveEventWebhook", { ...S,
    name: "客服值班群４５８", platform: "wecom",
    url: "https://example.invalid/hook2", events: ["ticket_created"] });
  const list1 = dataOf(await action("listEventWebhooks", S));
  const listText = JSON.stringify(list1);
  check("建通道成功、清单脱敏且不含地址凭据与密钥、全角同名拒绝",
    hookId > 0 && dup.status >= 400
    && list1.total === 1 && list1.limit === 20
    && list1.items[0].urlMasked === "https://example.invalid/…"
    && list1.items[0].hasSecret === true
    && !listText.includes("TOKEN458SECRET")
    && !listText.includes("SIGN458SECRET")
    && !listText.includes("access_token"),
    listText.slice(0, 300) + errOf(dup));

  // 测试发送：目标不可达如实回失败并记投递记录
  const test1 = dataOf(await action("testEventWebhook",
    { ...S, id: hookId }));
  const afterTest = dataOf(await action("listEventWebhooks", S));
  check("测试发送失败如实回 ok=false 并记投递记录/最近结果",
    test1.ok === false && Boolean(test1.message)
    && afterTest.deliveries.some((d) => d.event === "test" && !d.ok)
    && afterTest.items[0].lastOk === false
    && Boolean(afterTest.items[0].lastSentAt),
    JSON.stringify(test1).slice(0, 300));

  // 四事件真实触发 → 投递记录各一条（失败也记，不假装）
  const v1 = dataOf(await action("visitorStart",
    { visitorName: "访客458", contact: "visitor458@example.com" }));
  check("访客建会话成功", v1.id > 0 && Boolean(v1.visitorToken),
    JSON.stringify(v1).slice(0, 200));
  let ds = await waitDelivery("new_conversation");
  check("新访客事件已投递并记录",
    ds.filter((d) => d.event === "new_conversation").length === 1,
    JSON.stringify(ds.map((d) => d.event)));

  const ticket = dataOf(await action("saveTicket", { ...S,
    title: "手工单458", description: "回归建单", priority: "高" }));
  ds = await waitDelivery("ticket_created");
  check("人工建单事件已投递并记录",
    ticket.id > 0
    && ds.filter((d) => d.event === "ticket_created").length === 1,
    JSON.stringify(ds.map((d) => d.event)));

  const cb = dataOf(await action("requestCallback", {
    conversationId: v1.id, visitorToken: v1.visitorToken,
    contact: "13800000458",
    preferredAt: new Date(Date.now() + 3600000).toISOString(),
    topic: "回访主题458" }));
  ds = await waitDelivery("callback_requested");
  check("预约回访事件已投递并记录",
    cb.ok === true
    && ds.filter((d) => d.event === "callback_requested").length === 1,
    JSON.stringify(cb).slice(0, 200));

  const rated = await action("updateConversation", {
    id: v1.id, visitorToken: v1.visitorToken, status: "closed",
    satisfaction: 1, satisfactionComment: "没解决458" });
  ds = await waitDelivery("low_rating");
  await sleep(600);
  ds = await deliveriesOf();
  check("低分事件已投递且跟进单不重复发新工单事件",
    rated.status === 200
    && ds.filter((d) => d.event === "low_rating").length === 1
    && ds.filter((d) => d.event === "ticket_created").length === 1,
    JSON.stringify(ds.map((d) => d.event)) + errOf(rated));

  // 停用后不推、停用仍可测试；编辑留空保留地址、清密钥
  const disabled = dataOf(await action("saveEventWebhook", { ...S,
    id: hookId, name: "客服值班群458", platform: "dingtalk",
    url: "", secret: "", clearSecret: false,
    events: ["new_conversation", "ticket_created",
      "callback_requested", "low_rating"], enabled: false }));
  const convBefore = (await deliveriesOf())
    .filter((d) => d.event === "new_conversation").length;
  await action("visitorStart", { visitorName: "访客458乙" });
  await sleep(1000);
  const convAfter = (await deliveriesOf())
    .filter((d) => d.event === "new_conversation").length;
  const testDisabled = dataOf(await action("testEventWebhook",
    { ...S, id: hookId }));
  check("停用后新访客不推送、停用通道仍可测试发送",
    disabled.item?.enabled === false
    && disabled.item?.urlMasked === "https://example.invalid/…"
    && convAfter === convBefore && testDisabled.ok === false,
    JSON.stringify([convBefore, convAfter, testDisabled]).slice(0, 240));

  const cleared = dataOf(await action("saveEventWebhook", { ...S,
    id: hookId, name: "客服值班群458改名", platform: "dingtalk",
    url: "", secret: "", clearSecret: true,
    events: ["new_conversation"], enabled: true }));
  check("编辑改名/缩订阅/清签名密钥生效",
    cleared.item?.name === "客服值班群458改名"
    && cleared.item?.hasSecret === false
    && cleared.item?.events.length === 1,
    JSON.stringify(cleared.item));

  // 删除连带投递记录、重复删除拒绝、编辑不存在拒绝
  const del = dataOf(await action("deleteEventWebhook",
    { ...S, id: hookId }));
  const listAfterDel = dataOf(await action("listEventWebhooks", S));
  const delAgain = await action("deleteEventWebhook", { ...S, id: hookId });
  const editGhost = await action("saveEventWebhook", { ...S,
    id: 999999, name: "幽灵群458", platform: "generic",
    url: "https://example.invalid/hook", events: ["new_conversation"] });
  check("删除连带投递记录、重复删除/编辑不存在拒绝",
    del.ok === true && del.deletedDeliveries >= 5
    && listAfterDel.total === 0 && listAfterDel.deliveries.length === 0
    && delAgain.status >= 400 && editGhost.status >= 400,
    JSON.stringify([del, listAfterDel.total])
    + errOf(delAgain) + errOf(editGhost));

  // 通道上限 20
  let createdCount = 0;
  for (let i = 1; i <= 20; i++) {
    const r = dataOf(await action("saveEventWebhook", { ...S,
      name: `上限群458-${i}`, platform: "generic",
      url: "https://example.invalid/hook", events: ["ticket_created"] }));
    if (r.item?.id) createdCount++;
  }
  const overLimit = await action("saveEventWebhook", { ...S,
    name: "上限群458-21", platform: "generic",
    url: "https://example.invalid/hook", events: ["ticket_created"] });
  check("通道上限 20 个、第 21 个拒绝",
    createdCount === 20 && overLimit.status >= 400,
    `${createdCount} ` + errOf(overLimit));

  // 审计：只记编号，不记地址凭据/密钥/通道名
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "事件通知", limit: 200 }));
  const auditText = JSON.stringify(audit.items ?? []);
  check("保存/删除/测试进审计且不含地址凭据与密钥",
    (audit.items ?? []).length >= 3
    && auditText.includes("保存事件通知通道")
    && auditText.includes("删除事件通知通道")
    && auditText.includes("测试事件通知")
    && !auditText.includes("TOKEN458SECRET")
    && !auditText.includes("SIGN458SECRET"),
    auditText.slice(0, 400));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
