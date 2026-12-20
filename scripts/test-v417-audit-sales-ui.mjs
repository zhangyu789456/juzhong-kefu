// v4.1.7 回归：AI 回答反馈闭环。
// 改前实测（v4.1.6 本地服务）：访客问「退款多久到账417」AI 按
// 知识库答完会话停在 bot、消息无反馈字段、submitAiFeedback
// 400 未知接口、AI 洞察无反馈口径、未匹配问题 0 条——答案不对
// 只能自己打字转人工或关单打低分，直接离开 AI 独立解决率照样
// 计解决。现知识库/引导流程 AI 回答可点有帮助/没解决，没解决
// 在 AI 接待中转人工并把原问题记入未匹配问题（ai_unhelpful）。
// 运行前先 build。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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
check("package.json 版本 4.1.7", JSON.parse(read("package.json")).version === "4.1.7");
check("update-core CURRENT_VERSION 4.1.7",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.1.7"'));
const site = read("website/index.html");
check("官网 v4.1.7 与 v4.1<em>.7</em> 且无旧版",
  site.includes("v4.1.7") && site.includes("v4.1<em>.7</em>") && !site.includes("4.1.6"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.1.7、迁移 0046",
  readme.includes("当前版本：**v4.1.7**") && readme.includes("## v4.1.7 发布说明")
  && readme.includes("drizzle/0001–0046"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.1.7",
  actions.indexOf('version: "4.1.7"') > 0
  && actions.indexOf('version: "4.1.7"') < actions.indexOf('version: "4.1.6"'));
check("AGENTS.md v4.1.7 口径行",
  read("AGENTS.md").includes("（v4.1.7）：AI 回答反馈唯一口径"));
check("服务端反馈资格唯一口径（知识库/引导流程、演示拒绝、没解决转人工）",
  actions.includes("function aiFeedbackEligibleOf(")
  && actions.includes('m.sourceRef.startsWith("知识库：")')
  && actions.includes('m.sourceRef.startsWith("引导流程：")')
  && actions.includes("submitAiFeedback: defineAction({")
  && actions.includes('"ai_unhelpful"')
  && actions.includes("演示会话不能提交 AI 回答反馈"));
check("迁移 0046 drizzle/ 与 migrations/ 同步",
  read("drizzle/0046_ai_answer_feedback.sql")
    === read("migrations/0046_ai_answer_feedback.sql")
  && read("drizzle/0046_ai_answer_feedback.sql").includes("ai_feedback"));
check("runner 反馈动作进 visitor-sensitive 限流",
  read("server/src/runner.ts").includes('"submitAiFeedback",'));
const app = read("client/src/App.tsx");
check("访客窗两处接线 AI 回答反馈、客服侧标反馈结果、洞察有帮助率卡",
  (app.match(/onAiFeedback=\{async/g) ?? []).length === 2
  && app.includes("访客反馈：有帮助") && app.includes("访客反馈：没解决")
  && app.includes("AI 回答有帮助率") && app.includes("ai_unhelpful: \"AI 没解决\""));
check("访客窗 8 种语言反馈文案（类型+8 语言包）",
  (read("client/src/i18n.tsx").match(/aiHelpful/g) ?? []).length === 9);
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v417-"));
const port = 41780 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass417!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.1.7", health?.version === "4.1.7", JSON.stringify(health));
  const login = dataOf(await action("login", { account: "admin", password: "TestPass417!" }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass417!", newPassword: "NewPass417!",
      confirmPassword: "NewPass417!" });
  }
  const S = { sessionToken: login.sessionToken };
  await action("saveKnowledge", { ...S, question: "退款多久到账417",
    answer: "退款一般 3 个工作日到账417", category: "售后", enabled: true });
  await action("saveKnowledge", { ...S, question: "物流多久送达417",
    answer: "物流一般 2 天送达417", category: "物流", enabled: true });
  const detailOf = async (v) =>
    dataOf(await action("getConversation", { id: v.id, visitorToken: v.visitorToken }));
  const agentDetailOf = async (id) =>
    dataOf(await action("getConversation", { ...S, id }));
  const aiAnswerOf = (d) => (d.messages ?? [])
    .filter((m) => m.sender === "ai" && m.aiFeedbackEligible).pop();
  const insightsOf = async () =>
    dataOf(await action("getAiInsights", S)).aiFeedback ?? {};
  const unmatchedOf = async () =>
    dataOf(await action("listUnmatchedQuestions", { ...S, status: "pending" })).items ?? [];
  const ask = async (name, question) => {
    const v = dataOf(await action("visitorStart", { visitorName: name, channel: "网站" }));
    await action("visitorSend", { conversationId: v.id, visitorToken: v.visitorToken, body: question });
    return v;
  };

  // A：有帮助——只记录、不转人工、不记未匹配，洞察有帮助率 100%
  const v1 = await ask("有帮助访客417", "退款多久到账417");
  const d1 = await detailOf(v1);
  const welcome = (d1.messages ?? []).find((m) => m.sender === "ai");
  const a1 = aiAnswerOf(d1);
  check("欢迎语不可反馈、知识库 AI 回答可反馈且未反馈",
    welcome?.aiFeedbackEligible === false && Boolean(a1)
    && a1.aiFeedback === "" && d1.conversation?.status === "bot",
    JSON.stringify(d1.messages?.map((m) => [m.sender, m.aiFeedbackEligible])));
  const fb1 = dataOf(await action("submitAiFeedback", { conversationId: v1.id,
    messageId: a1.id, visitorToken: v1.visitorToken, feedback: "helpful" }));
  check("点有帮助只记录不转人工",
    fb1.ok === true && fb1.status === "bot" && fb1.transferred === false,
    JSON.stringify(fb1));
  const d1b = await detailOf(v1);
  check("反馈结果下发访客与客服两侧",
    aiAnswerOf(d1b)?.aiFeedback === "helpful"
    && aiAnswerOf(await agentDetailOf(v1.id))?.aiFeedback === "helpful");
  check("有帮助不记未匹配、洞察 1/0 有帮助率 100%",
    (await unmatchedOf()).length === 0
    && JSON.stringify(await insightsOf())
      === JSON.stringify({ helpful: 1, unhelpful: 0, total: 1, helpfulRate: 100 }),
    JSON.stringify(await insightsOf()));
  const fb1again = dataOf(await action("submitAiFeedback", { conversationId: v1.id,
    messageId: a1.id, visitorToken: v1.visitorToken, feedback: "helpful" }));
  check("同结果重复提交幂等不重复计数",
    fb1again.transferred === false && (await insightsOf()).total === 1);

  // B：没解决（AI 接待中）——转人工+交接原因+未读+未匹配 ai_unhelpful
  const v2 = await ask("没解决访客417", "物流多久送达417");
  const a2 = aiAnswerOf(await detailOf(v2));
  const fb2 = dataOf(await action("submitAiFeedback", { conversationId: v2.id,
    messageId: a2.id, visitorToken: v2.visitorToken, feedback: "unhelpful" }));
  check("AI 接待中点没解决转人工等待",
    fb2.status === "waiting" && fb2.transferred === true, JSON.stringify(fb2));
  const d2 = await agentDetailOf(v2.id);
  check("转人工带交接原因与未读、客服侧见没解决反馈",
    d2.conversation?.status === "waiting" && d2.conversation?.unread >= 1
    && String(d2.conversation?.handoffReason).includes("没解决")
    && aiAnswerOf(d2)?.aiFeedback === "unhelpful",
    JSON.stringify(d2.conversation).slice(0, 300));
  const um1 = await unmatchedOf();
  check("原问题进未匹配待处理且原因 AI 没解决",
    um1.length === 1 && um1[0].question === "物流多久送达417"
    && um1[0].reason === "ai_unhelpful" && um1[0].count === 1,
    JSON.stringify(um1).slice(0, 300));
  const unreadBefore = d2.conversation.unread;
  const fb2again = dataOf(await action("submitAiFeedback", { conversationId: v2.id,
    messageId: a2.id, visitorToken: v2.visitorToken, feedback: "unhelpful" }));
  check("重复没解决幂等不重复转人工/计未读/记未匹配",
    fb2again.transferred === false
    && (await agentDetailOf(v2.id)).conversation?.unread === unreadBefore
    && (await unmatchedOf())[0]?.count === 1);
  // 改选有帮助不撤销已发生的转人工；再改回没解决已在等待不重复转
  const fb2flip = dataOf(await action("submitAiFeedback", { conversationId: v2.id,
    messageId: a2.id, visitorToken: v2.visitorToken, feedback: "helpful" }));
  check("改选有帮助不撤销已发生的转人工",
    fb2flip.status === "waiting" && fb2flip.transferred === false);
  const fb2back = dataOf(await action("submitAiFeedback", { conversationId: v2.id,
    messageId: a2.id, visitorToken: v2.visitorToken, feedback: "unhelpful" }));
  check("改回没解决已在等待只记录、未匹配同会话不重复计数",
    fb2back.status === "waiting" && fb2back.transferred === false
    && (await unmatchedOf())[0]?.count === 1);
  check("洞察有帮助 1/没解决 1 有帮助率 50%",
    JSON.stringify(await insightsOf())
      === JSON.stringify({ helpful: 1, unhelpful: 1, total: 2, helpfulRate: 50 }),
    JSON.stringify(await insightsOf()));

  // C：不可反馈与越权——欢迎语/访客消息/跨会话令牌/无令牌全拒绝
  const badWelcome = await action("submitAiFeedback", { conversationId: v1.id,
    messageId: welcome.id, visitorToken: v1.visitorToken, feedback: "unhelpful" });
  const visitorMsg = (d1.messages ?? []).find((m) => m.sender === "visitor");
  const badVisitor = await action("submitAiFeedback", { conversationId: v1.id,
    messageId: visitorMsg.id, visitorToken: v1.visitorToken, feedback: "unhelpful" });
  const badCross = await action("submitAiFeedback", { conversationId: v2.id,
    messageId: a2.id, visitorToken: v1.visitorToken, feedback: "helpful" });
  const badNone = await action("submitAiFeedback", { conversationId: v2.id,
    messageId: a2.id, visitorToken: "", feedback: "helpful" });
  check("欢迎语/访客消息不可反馈、跨会话与无令牌拒绝",
    badWelcome.status >= 400 && badVisitor.status >= 400
    && badCross.status >= 400 && badNone.status >= 400,
    JSON.stringify([badWelcome.status, badVisitor.status, badCross.status, badNone.status]));

  // D：接待中点没解决——只记录不改状态，原问题仍进知识闭环
  const v3 = await ask("接待中访客417", "退款多久到账417");
  const a3 = aiAnswerOf(await detailOf(v3));
  await action("updateConversation", { ...S, id: v3.id, intent: "accept", status: "active" });
  const fb3 = dataOf(await action("submitAiFeedback", { conversationId: v3.id,
    messageId: a3.id, visitorToken: v3.visitorToken, feedback: "unhelpful" }));
  check("接待中点没解决只记录不改状态",
    fb3.status === "active" && fb3.transferred === false, JSON.stringify(fb3));
  check("接待中没解决原问题进未匹配",
    (await unmatchedOf()).some((u) => u.question === "退款多久到账417"
      && u.reason === "ai_unhelpful"));

  // E：已结束点没解决——只记录不复活会话
  const v4 = await ask("已结束访客417", "物流多久送达417");
  const a4 = aiAnswerOf(await detailOf(v4));
  await action("updateConversation", { visitorToken: v4.visitorToken, id: v4.id, status: "closed" });
  const fb4 = dataOf(await action("submitAiFeedback", { conversationId: v4.id,
    messageId: a4.id, visitorToken: v4.visitorToken, feedback: "unhelpful" }));
  check("已结束点没解决只记录不复活",
    fb4.status === "closed" && fb4.transferred === false, JSON.stringify(fb4));
  check("洞察终局有帮助 1/没解决 3 有帮助率 25%",
    JSON.stringify(await insightsOf())
      === JSON.stringify({ helpful: 1, unhelpful: 3, total: 4, helpfulRate: 25 }),
    JSON.stringify(await insightsOf()));

  // F：版本清单首条 4.1.7
  const ver = dataOf(await action("getVersionInfo", S));
  const history = ver.history ?? ver.versions ?? [];
  check("getVersionInfo 首条 4.1.7",
    (ver.currentVersion ?? ver.version) === "4.1.7"
    || history[0]?.version === "4.1.7",
    JSON.stringify(ver).slice(0, 200));
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
