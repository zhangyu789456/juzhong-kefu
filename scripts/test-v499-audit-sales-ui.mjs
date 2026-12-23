// v4.9.9 回归：AI 知识自学每日自动提炼。
// 改前实测（v4.9.8 本地服务）：提炼靠手动点、
// getAiLearningStatus/saveAiLearningConfig 回
// 400 未知接口、无运行记录，含手机号/邮箱的
// 问答对也进候选。现默认关闭、管理员开启后
// 每日到点通知轮询懒扫描自动提炼待审核候选
// （迁移 0111），敏感问答对跳过计数，候选仍
// 须人工审核才入知识库。未配置大模型（本地
// 规则提炼如实标注）。运行前先 build。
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
check("package.json 版本 4.9.9",
  JSON.parse(read("package.json")).version === "4.9.9");
check("update-core CURRENT_VERSION 4.9.9",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.9"'));
const site = read("website/index.html");
check("官网 v4.9.9 与 v4.9<em>.9</em> 且无旧版、含自学功能行",
  site.includes("v4.9.9") && site.includes("v4.9<em>.9</em>")
  && !site.includes("4.9.8")
  && site.includes("AI 知识自学每日自动提炼"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.9、迁移至 0111",
  readme.includes("当前版本：**v4.9.9**")
  && readme.includes("## v4.9.9 发布说明")
  && readme.includes("0111_ai_learning.sql")
  && readme.includes("`drizzle/0001–0111`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.9",
  actions.indexOf('version: "4.9.9"') > 0
  && actions.indexOf('version: "4.9.9"')
    < actions.indexOf('version: "4.9.8"'));
check("AGENTS.md v4.9.9 口径行",
  read("AGENTS.md")
    .includes("（v4.9.9）：AI 知识自学每日自动提炼唯一口径"));
check("唯一口径接线（共用核心/敏感闸门/懒扫描/审计标签/只读）",
  actions.includes("async function extractFaqCandidatesCore")
  && actions.includes("function faqPairSensitive")
  && actions.includes("async function scanAiLearning")
  && actions.includes("getAiLearningStatus: defineAction")
  && actions.includes("saveAiLearningConfig: defineAction")
  && actions.includes("await scanAiLearning(ctx)")
  && read("server/src/runner.ts")
    .includes('saveAiLearningConfig: "保存 AI 知识自学配置"')
  && read("server/src/runner.ts")
    .includes('"getAiLearningStatus"'));
check("迁移 0111 双份同名同内容",
  existsSync(join(root, "drizzle/0111_ai_learning.sql"))
  && read("drizzle/0111_ai_learning.sql")
    === read("migrations/0111_ai_learning.sql")
  && read("drizzle/0111_ai_learning.sql")
    .includes("ai_learning_runs"));
const app = read("client/src/App.tsx");
check("前端 AI 知识自学卡片（开关/时刻/天数/保存/运行记录）",
  app.includes("AI 知识自学")
  && app.includes("api.getAiLearningStatus")
  && app.includes("api.saveAiLearningConfig")
  && app.includes("开启每日自动提炼")
  && app.includes("保存自学配置"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v499-"));
const dataDir = join(work, "data");
const port = 49960 + Math.floor(Math.random() * 200);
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
      INITIAL_ADMIN_PASSWORD: "TestInit499!",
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
  check("/health 版本 4.9.9", health?.version === "4.9.9",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin",
    "TestInit499!", "AdminPass499!") };
  await action("createAccount", { ...S,
    account: "a499@example.com", name: "客服甲499",
    role: "agent", [PW]: "AgentInit499!" });
  const A = { sessionToken: await loginAs("a499@example.com",
    "AgentInit499!", "AgentPass499!") };

  // 1) 默认关闭 + 未配置大模型如实标注；普通客服被拒
  const status0 = dataOf(await action("getAiLearningStatus", S));
  check("默认关闭（02:00/7 天/无运行记录/本地规则标注）",
    status0.config?.enabled === false
    && status0.config?.runTime === "02:00"
    && status0.config?.days === 7
    && Array.isArray(status0.runs) && status0.runs.length === 0
    && status0.modelConfigured === false
    && String(status0.sourceNote).includes("本地规则")
    && String(status0.sourceNote).includes("非 AI 生成"),
    JSON.stringify(status0));
  const agentStatus = await action("getAiLearningStatus", A);
  const agentSave = await action("saveAiLearningConfig",
    { ...A, enabled: true, runTime: "02:00", days: 7 });
  check("普通客服查状态/保存配置均拒绝",
    agentStatus.status !== 200 && agentSave.status !== 200,
    JSON.stringify([agentStatus.status, agentSave.status]));

  // 造真实问答对：正常 1 组 + 敏感 2 组（手机号/邮箱）
  async function makePair(name, question, answer) {
    const v = dataOf(await action("visitorStart", {
      visitorName: name, channel: "网站" }));
    await action("visitorSend", {
      conversationId: v.id, visitorToken: v.visitorToken,
      body: question });
    const sent = dataOf(await action("agentSend", {
      ...S, conversationId: v.id, body: answer }));
    return { id: v.id, sent };
  }
  await makePair("访客499甲", "499测试退货运费由谁承担呢",
    "499测试答复：质量问题退货运费由我们承担，非质量问题由买家承担。");
  await makePair("访客499乙", "我的手机号是13800138000能查订单吗",
    "可以的，已经帮您查到订单正在派送中，请留意收货。");
  await makePair("访客499丙", "发票能发到我的邮箱吗",
    "可以，电子发票会发送到您预留的邮箱 buyer499@example.com 请查收。");

  // 2) 手动提炼：敏感组跳过计数、正常组生成候选、落运行记录
  const manual = dataOf(await action("extractFaqCandidates",
    { ...S, days: 7 }));
  check("手动提炼敏感跳过>=2、正常候选新建>=1、本地规则标注",
    manual.sourceType === "local_rule"
    && manual.skippedSensitive >= 2
    && manual.created >= 1
    && String(manual.notice).includes("敏感"),
    JSON.stringify(manual));
  const cands = dataOf(await action("listFaqCandidates",
    { ...S, status: "pending", search: "" }));
  const candText = JSON.stringify(cands.items ?? []);
  check("候选含正常问题、不含手机号/邮箱敏感内容",
    candText.includes("499测试退货运费")
    && !candText.includes("13800138000")
    && !candText.includes("buyer499@example.com"),
    candText.slice(0, 400));
  const status1 = dataOf(await action("getAiLearningStatus", S));
  check("手动运行落记录（trigger=manual/敏感计数/待审核数）",
    status1.runs?.some((r) => r.trigger === "manual"
      && r.skippedSensitive >= 2)
    && status1.pendingCandidates >= 1,
    JSON.stringify(status1.runs));

  // 3) 配置校验：非法时刻/天数拒绝
  const badTime = await action("saveAiLearningConfig",
    { ...S, enabled: true, runTime: "25:00", days: 7 });
  const badDays = await action("saveAiLearningConfig",
    { ...S, enabled: true, runTime: "02:00", days: 31 });
  check("非法时刻/天数保存拒绝",
    badTime.status !== 200 && badDays.status !== 200,
    JSON.stringify([errOf(badTime), errOf(badDays)]));

  // 4) 新增正常问答对后开启（00:00 已过时刻），
  //    保存本身不跑，通知轮询触发自动提炼
  await makePair("访客499丁", "499测试保修期是多久呢",
    "499测试答复：整机保修一年，主要部件保修三年。");
  const saved = dataOf(await action("saveAiLearningConfig",
    { ...S, enabled: true, runTime: "00:00", days: 7 }));
  check("开启每日自动提炼保存成功",
    saved.ok === true && saved.enabled === true,
    JSON.stringify(saved));
  const statusBefore = dataOf(await action("getAiLearningStatus", S));
  check("保存配置本身不触发自动运行",
    !statusBefore.runs?.some((r) => r.trigger === "auto"),
    JSON.stringify(statusBefore.runs));
  const notices = dataOf(await action("listNotifications", S));
  const status2 = dataOf(await action("getAiLearningStatus", S));
  const autoRuns = (status2.runs ?? [])
    .filter((r) => r.trigger === "auto");
  check("通知轮询到点触发自动提炼（新建>=1/敏感跳过/本地规则）",
    autoRuns.length === 1
    && autoRuns[0].created >= 1
    && autoRuns[0].skippedSensitive >= 2
    && autoRuns[0].sourceType === "local_rule",
    JSON.stringify(status2.runs));
  const noticeText = JSON.stringify(notices.items ?? []);
  check("管理员收到自动提炼通知（新建/待审核/来源标注）",
    noticeText.includes("AI 知识自学每日提炼完成")
    && noticeText.includes("待审核候选")
    && noticeText.includes("本地规则提炼"),
    noticeText.slice(0, 400));

  // 5) 同日不重复运行
  await action("listNotifications", S);
  await action("listNotifications", A);
  const status3 = dataOf(await action("getAiLearningStatus", S));
  check("同日再次轮询不重复自动运行",
    (status3.runs ?? []).filter((r) => r.trigger === "auto")
      .length === 1,
    JSON.stringify(status3.runs));

  // 6) 候选审核通过入知识库（绝不自动发布的前提下人工审核）
  const pending = dataOf(await action("listFaqCandidates",
    { ...S, status: "pending", search: "499测试保修期" }));
  const target = (pending.items ?? [])[0];
  check("自动提炼候选在待审核清单", Boolean(target?.id),
    JSON.stringify(pending).slice(0, 300));
  const reviewed = dataOf(await action("reviewFaqCandidate",
    { ...S, id: target.id, decision: "approve" }));
  const kb = dataOf(await action("listKnowledge", S));
  check("审核通过入知识库",
    reviewed.status === "approved" && reviewed.knowledgeId > 0
    && JSON.stringify(kb.items ?? kb).includes("499测试保修期"),
    JSON.stringify(reviewed));

  // 7) 关闭配置恢复存量行为；保存进审计
  const closed = dataOf(await action("saveAiLearningConfig",
    { ...S, enabled: false, runTime: "02:00", days: 7 }));
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "AI 知识自学" }));
  check("关闭配置成功且保存进操作审计",
    closed.ok === true && closed.enabled === false
    && JSON.stringify(audit.items ?? audit)
      .includes("保存 AI 知识自学配置"),
    JSON.stringify({ closed,
      audit: (audit.items ?? []).length }));
} catch (e) {
  failed++;
  console.log("FAIL - 异常", e?.stack ?? e);
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
