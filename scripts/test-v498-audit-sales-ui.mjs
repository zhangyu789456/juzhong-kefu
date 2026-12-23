// v4.9.8 回归：事件通知投递失败重试。
// 改前实测（v4.9.7 本地服务）：通道指向不可达
// 地址时新访客事件投递失败只落事件+失败原因，
// 无尝试次数/下次重试，retryEventWebhookDelivery
// 回 400 未知接口，标题正文未存无从重发。现失败
// 保留正文退避自动重试+手动重试/放弃（迁移
// 0110）。退避基数经 EVENT_WEBHOOK_RETRY_BASE_MS
// 缩到 1 秒验证自动扫描。运行前先 build。
import { spawn } from "node:child_process";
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

// ---- 静态断言 ----
check("package.json 版本 4.9.8",
  JSON.parse(read("package.json")).version === "4.9.8");
check("update-core CURRENT_VERSION 4.9.8",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.8"'));
const site = read("website/index.html");
check("官网 v4.9.8 与 v4.9<em>.8</em> 且无旧版、含失败重试功能行",
  site.includes("v4.9.8") && site.includes("v4.9<em>.8</em>")
  && !site.includes("4.9.7")
  && site.includes("事件通知投递失败重试"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.8、迁移至 0110",
  readme.includes("当前版本：**v4.9.8**")
  && readme.includes("## v4.9.8 发布说明")
  && readme.includes("0110_event_webhook_retry.sql")
  && readme.includes("`drizzle/0001–0110`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.8",
  actions.indexOf('version: "4.9.8"') > 0
  && actions.indexOf('version: "4.9.8"')
    < actions.indexOf('version: "4.9.7"'));
check("AGENTS.md v4.9.8 口径行",
  read("AGENTS.md")
    .includes("（v4.9.8）：事件通知投递失败重试唯一口径"));
check("唯一口径接线（重发/扫描/认领/审计标签）",
  actions.includes("retryEventWebhookDelivery: defineAction")
  && actions.includes("discardEventWebhookRetry: defineAction")
  && actions.includes("async function retryEventWebhookDeliveryRow")
  && actions.includes("async function scanEventWebhookRetries")
  && actions.includes("async function claimEventWebhookRetry")
  && read("server/src/runner.ts")
    .includes('retryEventWebhookDelivery: "重试事件通知投递"')
  && read("server/src/runner.ts")
    .includes('discardEventWebhookRetry: "放弃事件通知重试"'));
check("迁移 0110 双份同名同内容",
  existsSync(join(root, "drizzle/0110_event_webhook_retry.sql"))
  && read("drizzle/0110_event_webhook_retry.sql")
    === read("migrations/0110_event_webhook_retry.sql")
  && read("drizzle/0110_event_webhook_retry.sql")
    .includes("ADD COLUMN next_retry_at"));
const app = read("client/src/App.tsx");
check("前端投递重试入口（立即重试/放弃/下次重试）",
  app.includes("api.retryEventWebhookDelivery")
  && app.includes("api.discardEventWebhookRetry")
  && app.includes("立即重试") && app.includes("放弃重试")
  && app.includes("下次自动重试"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v498-"));
const dataDir = join(work, "data");
const port = 49860 + Math.floor(Math.random() * 200);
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
const errOf = (r) => String(r.body?.error?.message
  ?? r.body?.error ?? JSON.stringify(r.body));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function loginAs(account, pwd, newPwd) {
  const l = dataOf(await action("login",
    { account, [PW]: pwd }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: l.sessionToken, currentPassword: pwd,
      newPassword: newPwd, confirmPassword: newPwd });
  }
  return l.sessionToken;
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit498!",
      EVENT_WEBHOOK_RETRY_BASE_MS: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_PER_MIN: "10000",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "10000",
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
  check("/health 版本 4.9.8", health?.version === "4.9.8",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin",
    "TestInit498!", "AdminPass498!") };
  await action("createAccount", { ...S,
    account: "a498@example.com", name: "客服甲498",
    role: "agent", [PW]: "AgentInit498!" });
  const A = { sessionToken: await loginAs("a498@example.com",
    "AgentInit498!", "AgentPass498!") };

  const saved = dataOf(await action("saveEventWebhook", {
    ...S, name: "值班群498", platform: "generic",
    url: "https://example.invalid/hook498", secret: "",
    clearSecret: false,
    events: ["new_conversation", "ticket_created"],
    enabled: true }));
  const hookId = saved.item?.id;
  check("保存事件通知通道", hookId > 0, JSON.stringify(saved));
  const list = async () =>
    dataOf(await action("listEventWebhooks", S));
  const deliveryOf = async (pred) =>
    (await list()).deliveries?.find(pred);

  // 1) 测试消息失败不存正文、不自动重试、不可手动重试
  const test = dataOf(await action("testEventWebhook",
    { ...S, id: hookId }));
  check("测试投递失败如实回失败", test.ok === false,
    JSON.stringify(test));
  const testDelivery = await deliveryOf((d) => d.event === "test");
  check("测试失败条状态 failed、无下次重试",
    testDelivery?.status === "failed"
    && testDelivery?.attempts === 1
    && testDelivery?.nextRetryAt === null,
    JSON.stringify(testDelivery));
  const retryTest = await action("retryEventWebhookDelivery",
    { ...S, id: testDelivery.id });
  check("测试失败条手动重试明确拒绝",
    retryTest.status !== 200
    && errOf(retryTest).includes("重新发送测试"),
    errOf(retryTest));

  // 2) 真实事件失败保留待重试，自动退避重试发生
  const v1 = dataOf(await action("visitorStart", {
    visitorName: "访客498甲", contact: "v498a@example.com",
    channel: "网站" }));
  check("访客建会话", v1.id > 0, JSON.stringify(v1).slice(0, 200));
  let d1 = null;
  for (let i = 0; i < 40 && !d1; i++) {
    d1 = await deliveryOf((d) =>
      d.event === "new_conversation" && d.refId === v1.id);
    if (!d1) await sleep(150);
  }
  check("真实事件失败条待重试（状态/关联/下次重试/汇总）",
    d1?.status === "pending_retry" && d1?.refType === "conversation"
    && Boolean(d1?.nextRetryAt),
    JSON.stringify(d1));
  // 等自动重试（基数 1 秒，通知轮询/清单读取触发扫描）
  let auto = null;
  for (let i = 0; i < 60; i++) {
    await action("listNotifications", S);
    const cur = await deliveryOf((d) => d.id === d1.id);
    if (cur?.attempts >= 2) { auto = cur; break; }
    await sleep(250);
  }
  check("到期自动重试发生（attempts>=2 仍待重试）",
    auto?.attempts >= 2 && auto?.status === "pending_retry",
    JSON.stringify(auto));
  const summary1 = await list();
  check("清单汇总待重试条数",
    summary1.retryPending >= 1,
    JSON.stringify({ p: summary1.retryPending,
      e: summary1.retryExhausted }));

  // 3) 手动立即重试逐次计数至用尽，再手动开启新一轮
  let last = null;
  for (let i = 0; i < 5; i++) {
    const cur = await deliveryOf((d) => d.id === d1.id);
    if (cur?.status === "exhausted") break;
    last = dataOf(await action("retryEventWebhookDelivery",
      { ...S, id: d1.id }));
  }
  const exhausted = await deliveryOf((d) => d.id === d1.id);
  check("手动重试至 5 次用尽（exhausted/无下次重试/汇总）",
    exhausted?.status === "exhausted"
    && exhausted?.attempts === 5
    && exhausted?.nextRetryAt === null
    && last?.exhausted === true
    && (await list()).retryExhausted >= 1,
    JSON.stringify({ exhausted, last }));
  const newCycle = dataOf(await action(
    "retryEventWebhookDelivery", { ...S, id: d1.id }));
  check("次数用尽后手动重试开启新一轮（attempts=1 待重试）",
    newCycle.attempts === 1 && newCycle.exhausted === false
    && Boolean(newCycle.nextRetryAt),
    JSON.stringify(newCycle));

  // 4) 放弃重试清正文，之后重试/再放弃均拒绝
  const discard = dataOf(await action(
    "discardEventWebhookRetry", { ...S, id: d1.id }));
  const discarded = await deliveryOf((d) => d.id === d1.id);
  check("放弃重试后状态 failed、无下次重试",
    discard.ok === true && discarded?.status === "failed"
    && discarded?.nextRetryAt === null,
    JSON.stringify(discarded));
  const retryDiscarded = await action(
    "retryEventWebhookDelivery", { ...S, id: d1.id });
  check("已放弃条手动重试拒绝",
    retryDiscarded.status !== 200
    && errOf(retryDiscarded).includes("没有可重发"),
    errOf(retryDiscarded));
  const discardAgain = await action(
    "discardEventWebhookRetry", { ...S, id: d1.id });
  check("重复放弃拒绝", discardAgain.status !== 200,
    errOf(discardAgain));
  const retryMissing = await action(
    "retryEventWebhookDelivery", { ...S, id: 999999 });
  check("不存在的投递重试拒绝", retryMissing.status !== 200,
    errOf(retryMissing));

  // 5) 权限：普通客服与访客无入口
  const agentRetry = await action("retryEventWebhookDelivery",
    { ...A, id: d1.id });
  const agentList = await action("listEventWebhooks", A);
  const anonRetry = await action("retryEventWebhookDelivery",
    { sessionToken: "", id: d1.id });
  check("普通客服/未登录重试与清单均拒绝",
    agentRetry.status !== 200 && agentList.status !== 200
    && anonRetry.status !== 200,
    JSON.stringify([agentRetry.status, agentList.status,
      anonRetry.status]));

  // 6) 通道停用期间不自动重试，启用后补发
  const v2 = dataOf(await action("visitorStart", {
    visitorName: "访客498乙", contact: "v498b@example.com",
    channel: "网站" }));
  let d2 = null;
  for (let i = 0; i < 40 && !d2; i++) {
    d2 = await deliveryOf((d) =>
      d.event === "new_conversation" && d.refId === v2.id);
    if (!d2) await sleep(100);
  }
  await action("saveEventWebhook", { ...S, id: hookId,
    name: "值班群498", platform: "generic", url: "",
    secret: "", clearSecret: false,
    events: ["new_conversation", "ticket_created"],
    enabled: false });
  await sleep(2600);
  await action("listNotifications", S);
  await sleep(600);
  const d2Disabled = await deliveryOf((d) => d.id === d2.id);
  check("通道停用期间到期不自动重试（attempts 不变）",
    d2Disabled?.attempts === d2.attempts
    && d2Disabled?.status === "pending_retry",
    JSON.stringify({ before: d2.attempts, d2Disabled }));
  await action("saveEventWebhook", { ...S, id: hookId,
    name: "值班群498", platform: "generic", url: "",
    secret: "", clearSecret: false,
    events: ["new_conversation", "ticket_created"],
    enabled: true });
  let d2After = null;
  for (let i = 0; i < 60; i++) {
    await action("listNotifications", S);
    const cur = await deliveryOf((d) => d.id === d2.id);
    if (cur?.attempts > d2.attempts) { d2After = cur; break; }
    await sleep(250);
  }
  check("通道重新启用后补发重试",
    d2After?.attempts > d2.attempts, JSON.stringify(d2After));

  // 7) 客户擦除连带删投递行（预览计数）
  const preview = dataOf(await action("previewCustomerErasure",
    { ...S, customerKey: "contact:v498b@example.com" }));
  check("擦除预览含事件通知投递计数",
    preview.eventWebhookDeliveries >= 1,
    JSON.stringify(preview).slice(0, 300));
  const erased = dataOf(await action("eraseCustomerData",
    { ...S, customerKey: "contact:v498b@example.com",
      confirmName: "访客498乙" }));
  const d2Gone = await deliveryOf((d) => d.id === d2.id);
  check("擦除连带删投递行、不再待重试推送已删客户",
    erased.eventWebhookDeliveries >= 1 && !d2Gone,
    JSON.stringify({ erased: erased.eventWebhookDeliveries,
      d2Gone }));

  // 8) 审计只记投递编号不记正文/访客名
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "重试事件通知" }));
  const auditText = JSON.stringify(audit.items ?? audit);
  check("手动重试进操作审计且不带访客名正文",
    auditText.includes("重试事件通知投递")
    && !auditText.includes("访客498甲"),
    auditText.slice(0, 400));
} catch (e) {
  failed++;
  console.log("FAIL - 异常", e?.stack ?? e);
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
