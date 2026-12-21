// v4.3.0 回归：触发器试运行（保存前预览，零副作用）。
// 改前实测（v4.2.9 本地服务）：建退款会话后调
// previewTriggerRule 直接 400 未知接口——规则只能保存
// 启用后拿真实访客验证，条件与事件错配静默永不命中。
// 现未保存草稿可试运行：同判定口径模拟最近 100 个
// 真实会话，零副作用，误配/保存会被拒明示警告。
// 运行前先 build。
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
check("package.json 版本 4.3.0", JSON.parse(read("package.json")).version === "4.3.0");
check("update-core CURRENT_VERSION 4.3.0",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.3.0"'));
const site = read("website/index.html");
check("官网 v4.3.0 与 v4.3<em>.0</em> 且无旧版",
  site.includes("v4.3.0") && site.includes("v4.3<em>.0</em>") && !site.includes("4.2.9"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.3.0、无迁移口径",
  readme.includes("当前版本：**v4.3.0**") && readme.includes("## v4.3.0 发布说明")
  && readme.includes("无迁移（drizzle/0001–0052 不变）"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.3.0",
  actions.indexOf('version: "4.3.0"') > 0
  && actions.indexOf('version: "4.3.0"') < actions.indexOf('version: "4.2.9"'));
check("AGENTS.md v4.3.0 口径行",
  read("AGENTS.md").includes("（v4.3.0）：触发器试运行唯一口径"));
check("服务端 previewTriggerRule 复用 evalTriggerCondition",
  actions.includes("previewTriggerRule: defineAction")
  && actions.includes("evalTriggerCondition(ctx, conv,"));
check("runner 只读登记试运行",
  read("server/src/runner.ts").includes('"previewTriggerRule"'));
check("无 0053 迁移（双份均无）",
  !existsSync(join(root, "drizzle/0053_conversation_reminders.sql"))
  && !existsSync(join(root, "migrations/0053_conversation_reminders.sql")));
const app = read("client/src/App.tsx");
check("前端试运行入口与结果面板",
  app.includes("试运行（不保存）") && app.includes("previewTriggerRule")
  && app.includes("试运行结果") && app.includes("表单已修改"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v430-"));
const port = 43070 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => r.body.error ?? "";
async function loginAs(account, password) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword: "NewPass430!",
      confirmPassword: "NewPass430!" });
  }
  return l.sessionToken;
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass430!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.3.0", health?.version === "4.3.0", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass430!");
  const S = { sessionToken: admin };

  const a = dataOf(await action("visitorStart", { visitorName: "退款客户430" }));
  await action("visitorSend", { conversationId: a.id, visitorToken: a.visitorToken,
    body: "我想退款430，请问怎么操作" });
  const b = dataOf(await action("visitorStart", { visitorName: "物流客户430" }));
  await action("visitorSend", { conversationId: b.id, visitorToken: b.visitorToken,
    body: "物流430到哪了" });

  const draft = (over = {}) => ({ ...S, name: "退款试运行430", enabled: true,
    matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["退款430"] }],
    actions: [
      { type: "auto_reply", body: "退款申请已收到430" },
      { type: "add_tags", tags: ["退款跟进430"] },
      { type: "create_ticket", title: "退款跟进430", priority: "普通", description: "" },
    ], ...over });

  const notifBefore = (dataOf(await action("listNotifications", S)).items ?? []).length;
  const detailBefore = dataOf(await action("getConversation", { ...S, id: a.id }));
  const msgCountBefore = (detailBefore.messages ?? []).length;

  // A：试运行命中口径（改前 400）
  const prev = await action("previewTriggerRule", draft());
  const pd = dataOf(prev);
  check("试运行命中 1/2、样本为退款会话、无警告",
    prev.status === 200 && pd.scanned === 2 && pd.totalConversations === 2
    && pd.matched === 1 && pd.samples?.[0]?.conversationId === a.id
    && pd.samples?.[0]?.lastVisitorMessage?.includes("退款430")
    && pd.conditionStats?.[0]?.hit === 1
    && (pd.warnings ?? []).length === 0
    && pd.actionSummaries?.length === 3,
    JSON.stringify(prev.body).slice(0, 400));

  // B：零副作用——消息/标签/工单/日志/规则/通知全不变
  const detailAfter = dataOf(await action("getConversation", { ...S, id: a.id }));
  check("试运行不发消息不打标签",
    msgCountBefore > 0
    && (detailAfter.messages ?? []).length === msgCountBefore
    && !(detailAfter.messages ?? []).some((m) => (m.body ?? "").includes("退款申请已收到430"))
    && !(detailAfter.conversation?.tags ?? "").includes("退款跟进430"),
    JSON.stringify({ tags: detailAfter.conversation?.tags, msgCountBefore }));
  check("试运行不建工单不写日志不保存规则不发通知",
    (dataOf(await action("listTickets", S)).items ?? []).length === 0
    && dataOf(await action("listTriggerLogs", S)).total === 0
    && (dataOf(await action("listTriggerRules", S)).items ?? []).length === 0
    && (dataOf(await action("listNotifications", S)).items ?? []).length === notifBefore);

  // C：全部/任一组合与每条件命中数
  const allMiss = dataOf(await action("previewTriggerRule", draft({
    conditions: [{ type: "keyword", keywords: ["退款430"] },
      { type: "tag", tags: ["不存在标签430"] }],
  })));
  check("满足全部：一条件不中则命中 0、每条件命中数如实",
    allMiss.matched === 0 && allMiss.conditionStats?.[0]?.hit === 1
    && allMiss.conditionStats?.[1]?.hit === 0, JSON.stringify(allMiss));
  const anyHit = dataOf(await action("previewTriggerRule", draft({
    matchMode: "any",
    conditions: [{ type: "keyword", keywords: ["退款430"] },
      { type: "tag", tags: ["不存在标签430"] }],
  })));
  check("满足任一：任一条件中即命中 1", anyHit.matched === 1, JSON.stringify(anyHit));
  const firstHit = dataOf(await action("previewTriggerRule", draft({
    conditions: [{ type: "customer_type", value: "first" }],
  })));
  check("首次会话条件同强标识口径命中 2", firstHit.matched === 2, JSON.stringify(firstHit));

  // D：误配与保存会被拒警告（不假报、不整单拒绝预览）
  const misKeyword = dataOf(await action("previewTriggerRule", draft({
    events: ["conversation_created"],
  })));
  check("关键词配新会话事件警告永不命中",
    (misKeyword.warnings ?? []).some((w) => w.includes("永不命中")),
    JSON.stringify(misKeyword.warnings));
  const misWait = dataOf(await action("previewTriggerRule", draft({
    conditions: [{ type: "wait_minutes", minutes: 5 }],
  })));
  check("等待时长配消息事件警告永不命中且命中 0",
    (misWait.warnings ?? []).some((w) => w.includes("永不命中")) && misWait.matched === 0,
    JSON.stringify(misWait.warnings));
  const badTarget = dataOf(await action("previewTriggerRule", draft({
    actions: [{ type: "assign_agent", agent: "不存在客服430" }],
  })));
  check("指派目标不存在警告保存会被拒、仍给命中预览",
    (badTarget.warnings ?? []).some((w) => w.includes("保存时会被拒绝"))
    && badTarget.matched === 1, JSON.stringify(badTarget.warnings));
  const badVar = dataOf(await action("previewTriggerRule", draft({
    actions: [{ type: "auto_reply", body: "订单{订单号}已处理" }],
  })));
  check("自动回复未知占位警告不发送",
    (badVar.warnings ?? []).some((w) => w.includes("未解析占位")),
    JSON.stringify(badVar.warnings));
  const disabled = dataOf(await action("previewTriggerRule", draft({ enabled: false })));
  check("未启用规则试运行明示保存启用后才执行",
    (disabled.warnings ?? []).some((w) => w.includes("未启用"))
    && disabled.matched === 1, JSON.stringify(disabled.warnings));

  // E：重名警告与编辑排除自身
  const created = await action("createTriggerRule", draft({ enabled: false }));
  const ruleId = dataOf(created).id;
  check("建停用规则成功（供重名校验）", created.status === 200 && ruleId > 0,
    JSON.stringify(created.body));
  const dupPrev = dataOf(await action("previewTriggerRule", draft()));
  check("与已有规则重名警告保存会被拒绝",
    (dupPrev.warnings ?? []).some((w) => w.includes("保存时会被拒绝")),
    JSON.stringify(dupPrev.warnings));
  const selfPrev = dataOf(await action("previewTriggerRule",
    draft({ excludeId: ruleId })));
  check("编辑自身 excludeId 不误报重名",
    !(selfPrev.warnings ?? []).some((w) => w.includes("保存时会被拒绝")),
    JSON.stringify(selfPrev.warnings));

  // F：权限——普通客服与未登录拒绝
  await action("createAccount", { ...S, account: "agent430@example.com",
    name: "客服430", role: "agent", password: "InitPass430!" });
  const agentTok = await loginAs("agent430@example.com", "InitPass430!");
  const agentPrev = await action("previewTriggerRule",
    draft({ sessionToken: agentTok, name: "普通客服试运行430" }));
  check("普通客服试运行被拒绝", agentPrev.status !== 200,
    JSON.stringify(agentPrev.body).slice(0, 200));
  const anonPrev = await action("previewTriggerRule",
    draft({ sessionToken: "", name: "未登录试运行430" }));
  check("未登录试运行被拒绝", anonPrev.status !== 200,
    JSON.stringify(anonPrev.body).slice(0, 200));

  // G：演示隔离——演示会话不计入扫描与样本
  await action("loadDemo", S);
  const demoIds = new Set((dataOf(await action("listConversations",
    { ...S, bucket: "all", includeDemo: true })).conversations ?? [])
    .filter((c) => c.isDemo).map((c) => c.id));
  const demoPrev = dataOf(await action("previewTriggerRule",
    draft({ name: "演示隔离试运行430" })));
  check("演示会话不计入试运行扫描与样本",
    demoIds.size > 0 && demoPrev.scanned === 2 && demoPrev.matched === 1
    && !(demoPrev.samples ?? []).some((sm) => demoIds.has(sm.conversationId)),
    JSON.stringify({ scanned: demoPrev.scanned, matched: demoPrev.matched }));

  // H：试运行不消费真实触发——启用真规则后访客消息照常触发
  const live = await action("createTriggerRule", { ...S, name: "真实触发430",
    enabled: true, matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["触发430"] }],
    actions: [{ type: "auto_reply", body: "已收到触发430" }] });
  check("建启用规则成功", live.status === 200, JSON.stringify(live.body));
  await action("previewTriggerRule", { ...S, name: "真实触发430预览",
    enabled: true, matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["触发430"] }],
    actions: [{ type: "auto_reply", body: "已收到触发430" }] });
  await action("visitorSend", { conversationId: b.id, visitorToken: b.visitorToken,
    body: "触发430一下" });
  const bDetail = dataOf(await action("getConversation", { ...S, id: b.id }));
  check("试运行后真实规则照常触发自动回复并写日志",
    (bDetail.messages ?? []).some((m) => (m.body ?? "").includes("已收到触发430"))
    && dataOf(await action("listTriggerLogs", S)).total >= 1,
    JSON.stringify((bDetail.messages ?? []).map((m) => m.body)).slice(0, 300));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
