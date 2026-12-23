// v4.9.10 回归：AI 判定依据审计链。
// 改前实测（v4.9.9）：AI 回复只有来源标注、
// 转人工分支不带来源，listAiDecisionLogs 回
// 400 未知接口，匹配强弱/工具成败/模型状态/
// 转人工原因无账可查。现每次 AI 判定落一行
// （迁移 0112），工作台按会话可查。未配置
// 大模型（本地降级如实标注）。运行前先 build。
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
check("package.json 版本 4.9.10",
  JSON.parse(read("package.json")).version === "4.9.10");
check("update-core CURRENT_VERSION 4.9.10",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.10"'));
const site = read("website/index.html");
check("官网 v4.9.10 且无旧版、含判定依据功能行",
  site.includes("v4.9.10") && !site.includes("4.9.9")
  && site.includes("AI 判定依据审计链"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.10、迁移至 0112",
  readme.includes("当前版本：**v4.9.10**")
  && readme.includes("## v4.9.10 发布说明")
  && readme.includes("0112_ai_decision_logs.sql")
  && readme.includes("`drizzle/0001–0112`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.10",
  actions.indexOf('version: "4.9.10"') > 0
  && actions.indexOf('version: "4.9.10"')
    < actions.indexOf('version: "4.9.9"'));
check("AGENTS.md v4.9.10 口径行",
  read("AGENTS.md")
    .includes("（v4.9.10）：AI 判定依据审计链唯一口径"));
check("唯一口径接线（落账/查询/只读/删除连带）",
  actions.includes("async function recordAiDecision")
  && actions.includes("listAiDecisionLogs: defineAction")
  && actions.includes("delete(schema.aiDecisionLogs)")
  && read("server/src/runner.ts")
    .includes('"listAiDecisionLogs"'));
check("迁移 0112 双份同名同内容",
  existsSync(join(root, "drizzle/0112_ai_decision_logs.sql"))
  && read("drizzle/0112_ai_decision_logs.sql")
    === read("migrations/0112_ai_decision_logs.sql")
  && read("drizzle/0112_ai_decision_logs.sql")
    .includes("ai_decision_logs"));
const app = read("client/src/App.tsx");
check("前端 AI 判定依据折叠区",
  app.includes("AI 判定依据")
  && app.includes("api.listAiDecisionLogs")
  && app.includes("依据强") && app.includes("转人工原因"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v4910-"));
const dataDir = join(work, "data");
const port = 49100 + Math.floor(Math.random() * 200);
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
      INITIAL_ADMIN_PASSWORD: "TestInit4910!",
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
  check("/health 版本 4.9.10", health?.version === "4.9.10",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin",
    "TestInit4910!", "AdminPass4910!") };
  await action("createAccount", { ...S,
    account: "a4910@example.com", name: "客服甲4910",
    role: "agent", [PW]: "AgentInit4910!" });
  const A = { sessionToken: await loginAs("a4910@example.com",
    "AgentInit4910!", "AgentPass4910!") };

  // 1) 建知识条目，访客命中提问（未配置大模型走本地匹配）
  const kb = dataOf(await action("saveKnowledge", { ...S,
    question: "4910测试退货运费由谁承担",
    answer: "4910测试答复：质量问题退货运费由我们承担。",
    category: "售后", enabled: true }));
  check("知识条目建好", Boolean(kb.id), JSON.stringify(kb));
  const v1 = dataOf(await action("visitorStart", {
    visitorName: "访客4910甲", channel: "网站" }));
  const sent1 = dataOf(await action("visitorSend", {
    conversationId: v1.id, visitorToken: v1.visitorToken,
    body: "4910测试退货运费由谁承担" }));
  check("访客命中问题 AI 已答（bot）",
    sent1.status === "bot", JSON.stringify(sent1));
  const logs1 = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v1.id }));
  const d1 = (logs1.items ?? [])[0];
  check("判定落账：已答/知识来源/条目编号/依据强/本地降级",
    logs1.total >= 1 && d1?.outcome === "answered"
    && d1?.sourceType === "knowledge"
    && d1?.knowledgeId === kb.id
    && String(d1?.sourceRef).includes("4910测试退货运费")
    && d1?.confidence === "strong"
    && d1?.modelStatus === "local_fallback"
    && d1?.matchScore > 0 && d1?.questionOverlap > 0,
    JSON.stringify(logs1).slice(0, 500));
  check("判定说明明示置信口径与本地降级不冒充",
    String(logs1.note).includes("不是模型自报百分比")
    && String(logs1.note).includes("不冒充 AI 生成"),
    String(logs1.note));

  // 2) 普通客服可查（工作台接待需要），未登录拒绝
  const agentLogs = await action("listAiDecisionLogs",
    { ...A, conversationId: v1.id });
  const anonLogs = await action("listAiDecisionLogs",
    { sessionToken: "", conversationId: v1.id });
  check("普通客服可查、未登录拒绝",
    agentLogs.status === 200 && anonLogs.status !== 200,
    JSON.stringify([agentLogs.status, anonLogs.status,
      errOf(anonLogs)]));

  // 3) 未命中问题转人工：判定记无依据+转人工原因
  const v2 = dataOf(await action("visitorStart", {
    visitorName: "访客4910乙", channel: "网站" }));
  const sent2 = dataOf(await action("visitorSend", {
    conversationId: v2.id, visitorToken: v2.visitorToken,
    body: "量子纠缠实验装置的校准周期是多久" }));
  const logs2 = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v2.id }));
  const d2 = (logs2.items ?? [])[0];
  check("未命中转人工判定：transferred/无来源/原因明示",
    sent2.status === "waiting"
    && d2?.outcome === "transferred"
    && d2?.sourceType === "none"
    && String(d2?.handoffReason).includes("AI 答不上来"),
    JSON.stringify({ sent2, d2 }).slice(0, 500));

  // 4) 访客要求转人工：判定记访客要求、未调用模型
  const v3 = dataOf(await action("visitorStart", {
    visitorName: "访客4910丙", channel: "网站" }));
  await action("visitorSend", {
    conversationId: v3.id, visitorToken: v3.visitorToken,
    body: "转人工客服" });
  const logs3 = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v3.id }));
  const d3 = (logs3.items ?? [])[0];
  check("要求转人工判定：原因访客要求/未调用大模型",
    d3?.outcome === "transferred"
    && String(d3?.handoffReason).includes("访客要求转人工")
    && d3?.modelStatus === "not_called",
    JSON.stringify(d3).slice(0, 400));

  // 5) 不存在的会话明确拒绝
  const missing = await action("listAiDecisionLogs",
    { ...S, conversationId: 999999 });
  check("不存在会话拒绝不假报空清单",
    missing.status !== 200
    && errOf(missing).includes("会话不存在"),
    errOf(missing));
} catch (e) {
  failed++;
  console.log("FAIL - 异常", e?.stack ?? e);
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
