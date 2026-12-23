// v4.9.15 回归：AI 决策链时间线与动作卡超时回收。
// 改前：判定/动作卡/流程/自学候选各查各的；动作卡
// executing 卡死永久不能再确认/拒绝。现时间线合并
// 升序展示，executing 超 10 分钟懒回收 pending 并
// 落审计，可重新确认。运行前先 build。
// 测试输出不打印敏感原文。
import { spawn } from "node:child_process";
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
const PHONE = "1380013" + "8515";

check("package.json 版本 4.9.15",
  JSON.parse(read("package.json")).version === "4.9.15");
check("update-core CURRENT_VERSION 4.9.15",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.15"'));
const site = read("website/index.html");
check("官网 v4.9.15 且无旧版、含决策链功能行",
  site.includes("v4.9.15") && !site.includes("4.9.14")
  && site.includes("AI 决策链时间线与动作卡超时回收"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.15、迁移至 0117",
  readme.includes("当前版本：**v4.9.15**")
  && readme.includes("## v4.9.15 发布说明")
  && readme.includes("0117_action_card_recovery.sql")
  && readme.includes("`drizzle/0001–0117`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.15",
  actions.indexOf('version: "4.9.15"') > 0
  && actions.indexOf('version: "4.9.15"')
    < actions.indexOf('version: "4.9.14"'));
check("AGENTS.md v4.9.15 口径行",
  read("AGENTS.md")
    .includes("（v4.9.15）：AI 决策链时间线与动作卡超时回收唯一口径"));
check("唯一口径接线（时间线/回收/审计 outcome）",
  actions.includes("getAiDecisionChain: defineAction")
  && actions.includes("async function buildAiDecisionChain")
  && actions.includes("async function recoverStaleActionCards")
  && actions.includes('"action_recovered"')
  && actions.includes("ACTION_CARD_EXECUTING_TIMEOUT_MS = 10 * 60 * 1000")
  && actions.includes("source_conversation_ids")
  && actions.includes("ai_learning_runs 无会话"));
check("两懒扫描触发点（清单+时间线）",
  (actions.match(/await recoverStaleActionCards\(ctx, args\.conversationId\)/g)
    ?? []).length === 2);
check("迁移 0117 双份同名同内容",
  existsSync(join(root,
    "drizzle/0117_action_card_recovery.sql"))
  && read("drizzle/0117_action_card_recovery.sql")
    === read("migrations/0117_action_card_recovery.sql")
  && read("drizzle/0117_action_card_recovery.sql")
    .includes("recovered_count"));
check("schema 回收列与 outcome 枚举",
  read("server/src/schema.ts").includes("recovered_count")
  && read("server/src/schema.ts").includes("last_recovered_at")
  && read("server/src/schema.ts").includes("action_recovered"));
check("runner READ_ONLY 登记决策链",
  read("server/src/runner.ts").includes('"getAiDecisionChain"'));
const app = read("client/src/App.tsx");
check("前端决策链时间线与回收提示",
  app.includes("AI 判定依据 · 决策链时间线")
  && app.includes("api.getAiDecisionChain")
  && app.includes("learning_candidate")
  && app.includes("action_recovered")
  && app.includes("已自动回收")
  && app.includes("recoveredCount"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v4915-"));
const dataDir = join(work, "data");
const port = 49150 + Math.floor(Math.random() * 200);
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
function dbExec(sql, params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.query(sql).run(...params);
  } finally { db.close(); }
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit4915!",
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
  check("/health 版本 4.9.15", health?.version === "4.9.15",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin",
    "TestInit4915!", "AdminPass4915!") };
  await action("createAccount", { ...S,
    account: "a4915agent@example.com", name: "客服甲4915",
    role: "agent", [PW]: "AgentInit4915!" });
  const A = { sessionToken: await loginAs(
    "a4915agent@example.com", "AgentInit4915!",
    "AgentPass4915!") };

  // 引导流程 + 知识
  const flow = dataOf(await action("saveAiFlow", { ...S,
    name: "退货引导4915", triggerKeywords: ["怎么退货4915"],
    steps: [
      { title: "打开订单", body: "在我的订单找到要退的订单" },
      { title: "申请退货", body: "点申请退货选原因" },
    ], enabled: true, sortOrder: 0 }));
  check("建引导流程", flow.id > 0);

  // 访客甲：流程命中 + 建工单卡 + 记客户信息卡
  const v1 = dataOf(await action("visitorStart", {
    visitorName: "访客4915甲", channel: "网站",
    locale: "zh-CN" }));
  const send1 = (body) => action("visitorSend", {
    conversationId: v1.id, visitorToken: v1.visitorToken,
    body });
  await send1("请问怎么退货4915");
  await send1("帮我建工单：商品破损4915需要处理");
  await send1(`我的手机号是${PHONE}`);
  const cards = dataOf(await action("listAiActionCards",
    { ...S, conversationId: v1.id, status: "all" })).items ?? [];
  const ticketCard = cards.find(
    (c) => c.actionType === "create_ticket");
  const infoCard = cards.find(
    (c) => c.actionType === "record_customer_info");
  check("建工单卡与记客户信息卡已生成待确认",
    ticketCard?.status === "pending"
    && infoCard?.status === "pending"
    && ticketCard?.recoveredCount === 0
    && ticketCard?.lastRecoveredAt === null,
    JSON.stringify(cards.map((c) => c.actionType)));

  // 决策链：含判定/动作卡/流程，升序，字段齐全，脱敏
  const chain1 = dataOf(await action("getAiDecisionChain",
    { ...S, conversationId: v1.id }));
  const kinds1 = (chain1.items ?? []).map((x) => x.kind);
  check("时间线含判定/动作卡/引导流程",
    kinds1.includes("decision")
    && kinds1.includes("action_card")
    && kinds1.includes("flow_run"),
    JSON.stringify(kinds1));
  const ats = (chain1.items ?? []).map((x) => x.at);
  check("时间线按时间升序",
    ats.every((at, i) => i === 0 || ats[i - 1] <= at));
  check("时间线条目字段齐全",
    (chain1.items ?? []).every((x) => x.key && x.kind && x.at
      && x.title && typeof x.detail === "string"
      && x.sourceLabel && typeof x.confidence === "string"
      && typeof x.reason === "string" && x.status
      && typeof x.refId === "number"));
  check("total/truncated/limit 明示",
    chain1.total >= chain1.items.length
    && chain1.truncated === (chain1.total > chain1.limit)
    && chain1.limit === 100);
  check("note 明示自学运行无会话关联与本地规则",
    String(chain1.note).includes("自学运行记录无会话关联")
    && String(chain1.note).includes("本地规则"));
  check("时间线不含手机号原文",
    !JSON.stringify(chain1).includes(PHONE));
  check("普通客服登录可见时间线",
    (await action("getAiDecisionChain",
      { ...A, conversationId: v1.id })).status === 200);

  // 权限拒绝
  check("未登录查时间线拒绝",
    (await action("getAiDecisionChain",
      { conversationId: v1.id })).status !== 200);
  check("访客令牌查时间线拒绝",
    (await action("getAiDecisionChain",
      { sessionToken: v1.visitorToken,
        conversationId: v1.id })).status !== 200);
  check("会话不存在拒绝",
    (await action("getAiDecisionChain",
      { ...S, conversationId: 999999 })).status !== 200);

  // 自学/FAQ 候选关联本会话
  const v2 = dataOf(await action("visitorStart", {
    visitorName: "访客4915乙", channel: "网站",
    locale: "zh-CN" }));
  await action("visitorSend", { conversationId: v2.id,
    visitorToken: v2.visitorToken,
    body: "4915测试退货运费由谁承担呢" });
  await action("agentSend", { ...S, conversationId: v2.id,
    body: "4915测试答复：质量问题退货运费由我们承担，非质量问题由买家承担。" });
  const extracted = dataOf(await action("extractFaqCandidates",
    { ...S, days: 7 }));
  check("手动提炼生成候选（本地规则）",
    extracted.sourceType === "local_rule"
    && extracted.created >= 1,
    JSON.stringify(extracted));
  const chain2 = dataOf(await action("getAiDecisionChain",
    { ...S, conversationId: v2.id }));
  const learning = (chain2.items ?? []).find(
    (x) => x.kind === "learning_candidate");
  check("时间线含关联本会话的自学候选",
    Boolean(learning)
    && learning.sourceLabel.includes("本地规则")
    && learning.reason.includes("source_conversation_ids"),
    JSON.stringify((chain2.items ?? []).map((x) => x.kind)));

  // 超时回收：建工单卡 executing 11 分钟前，记信息卡
  // executing 1 分钟前（未超时不回收）
  const now = Date.now();
  dbExec("UPDATE ai_action_cards SET status='executing',"
    + " updated_at=? WHERE id=?",
    [now - 11 * 60 * 1000, ticketCard.id]);
  dbExec("UPDATE ai_action_cards SET status='executing',"
    + " updated_at=? WHERE id=?",
    [now - 60 * 1000, infoCard.id]);
  const afterList = dataOf(await action("listAiActionCards",
    { ...S, conversationId: v1.id, status: "all" })).items ?? [];
  const ticketAfter = afterList.find((c) => c.id === ticketCard.id);
  const infoAfter = afterList.find((c) => c.id === infoCard.id);
  check("超时卡打开清单自动回收 pending 并明示原因次数",
    ticketAfter?.status === "pending"
    && ticketAfter?.recoveredCount === 1
    && Boolean(ticketAfter?.lastRecoveredAt)
    && String(ticketAfter?.failureReason).includes("回收")
    && String(ticketAfter?.failureReason).includes("重新确认"),
    JSON.stringify(ticketAfter));
  check("未超时 executing 卡不回收",
    infoAfter?.status === "executing"
    && infoAfter?.recoveredCount === 0);
  const logs = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v1.id }));
  check("回收落审计链 action_recovered",
    (logs.items ?? []).some(
      (x) => x.outcome === "action_recovered"));
  const chain3 = dataOf(await action("getAiDecisionChain",
    { ...S, conversationId: v1.id }));
  check("时间线含超时回收条目",
    (chain3.items ?? []).some((x) => x.kind === "recovery"
      && x.status === "action_recovered"));
  check("重复打开不重复回收",
    (dataOf(await action("listAiActionCards",
      { ...S, conversationId: v1.id, status: "all" })).items ?? [])
      .find((c) => c.id === ticketCard.id)?.recoveredCount === 1);

  // 回收后可再确认执行
  const reconfirmed = dataOf(await action("confirmAiActionCard",
    { ...S, id: ticketCard.id }));
  check("回收后重新确认执行建工单",
    reconfirmed.ok === true
    && reconfirmed.card?.status === "executed"
    && reconfirmed.card?.recoveredCount === 1,
    JSON.stringify(reconfirmed));

  // 记信息卡超时后经时间线入口回收，受控真实值保留可重试
  dbExec("UPDATE ai_action_cards SET updated_at=? WHERE id=?",
    [Date.now() - 11 * 60 * 1000, infoCard.id]);
  await action("getAiDecisionChain",
    { ...S, conversationId: v1.id });
  const infoRecovered = (dataOf(await action("listAiActionCards",
    { ...S, conversationId: v1.id, status: "all" })).items ?? [])
    .find((c) => c.id === infoCard.id);
  check("时间线入口同样回收超时卡",
    infoRecovered?.status === "pending"
    && infoRecovered?.recoveredCount === 1
    && !JSON.stringify(infoRecovered).includes(PHONE));
  const infoConfirmed = dataOf(await action("confirmAiActionCard",
    { ...S, id: infoCard.id }));
  const convAfter = dataOf(await action("getConversation",
    { ...S, id: v1.id }));
  const convRow = convAfter.conversation ?? convAfter;
  check("回收后确认记入资料（受控真实值保留供重试）",
    infoConfirmed.ok === true
    && convRow.contact === PHONE);
} catch (e) {
  failed++;
  console.log("FAIL - 异常", e?.stack ?? e);
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
