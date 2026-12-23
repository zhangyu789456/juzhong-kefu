// v4.9.12 回归：AI 引导流程运行审计与效果统计。
// 改前：流程命中只累计 hits 总数，访客走完/卡步/
// 转人工无账。现命中落运行记录，反馈推进/卡住/
// 完成/转人工更新状态，管理员看完成率与卡点。
// 运行前先 build。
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

check("package.json 版本 4.9.12",
  JSON.parse(read("package.json")).version === "4.9.12");
check("update-core CURRENT_VERSION 4.9.12",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.12"'));
const site = read("website/index.html");
check("官网 v4.9.12 且无旧版、含流程审计功能行",
  site.includes("v4.9.12") && !site.includes("4.9.11")
  && site.includes("AI 引导流程运行审计与效果统计"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.12、迁移至 0114",
  readme.includes("当前版本：**v4.9.12**")
  && readme.includes("## v4.9.12 发布说明")
  && readme.includes("0114_ai_flow_runs.sql")
  && readme.includes("`drizzle/0001–0114`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.12",
  actions.indexOf('version: "4.9.12"') > 0
  && actions.indexOf('version: "4.9.12"')
    < actions.indexOf('version: "4.9.11"'));
check("AGENTS.md v4.9.12 口径行",
  read("AGENTS.md")
    .includes("（v4.9.12）：AI 引导流程运行审计与效果统计唯一口径"));
check("唯一口径接线（反馈识别/运行落账/统计/删除连带）",
  actions.includes("function flowStepFeedback")
  && actions.includes("schema.aiFlowRuns")
  && actions.includes("getAiFlowStats")
  && actions.includes("delete(schema.aiFlowRuns)"));
check("迁移 0114 双份同名同内容",
  existsSync(join(root, "drizzle/0114_ai_flow_runs.sql"))
  && read("drizzle/0114_ai_flow_runs.sql")
    === read("migrations/0114_ai_flow_runs.sql"));
check("runner READ_ONLY 登记 getAiFlowStats",
  read("server/src/runner.ts").includes('"getAiFlowStats"'));
const app = read("client/src/App.tsx");
check("前端流程效果统计与运行记录",
  app.includes("getAiFlowStats") && app.includes("完成率暂无样本")
  && app.includes("流程运行记录"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v4912-"));
const dataDir = join(work, "data");
const port = 49120 + Math.floor(Math.random() * 200);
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
const lastAi = async (S, id) => {
  const r = dataOf(await action("getConversation", { ...S, id }));
  const msgs = r.messages ?? r.conversation?.messages ?? [];
  return [...msgs].reverse().find((m) => m.sender === "ai")?.body ?? "";
};

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit4912!",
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
  check("/health 版本 4.9.12", health?.version === "4.9.12",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin",
    "TestInit4912!", "AdminPass4912!") };

  // 建流程
  const flow = dataOf(await action("saveAiFlow", { ...S,
    name: "退货引导4912", triggerKeywords: ["怎么退货4912"],
    steps: [
      { title: "打开订单", body: "在我的订单找到要退的订单" },
      { title: "申请退货", body: "点申请退货选原因" },
      { title: "寄回商品", body: "按页面地址寄回填运单号" },
    ], enabled: true, sortOrder: 0 }));
  check("建引导流程", flow.id > 0, JSON.stringify(flow));

  // 无运行记录：完成率为空不拿 0 冒充
  const st0 = dataOf(await action("getAiFlowStats", S));
  const item0 = st0.items?.find((x) => x.flowId === flow.id);
  check("无样本完成率 null",
    item0?.runs === 0 && item0?.completionRate === null,
    JSON.stringify(item0));

  // 访客甲：命中→卡在第2步→下一步→完成了
  const v1 = dataOf(await action("visitorStart", {
    visitorName: "访客4912甲", channel: "网站", locale: "zh-CN" }));
  const send1 = (body) => action("visitorSend", {
    conversationId: v1.id, visitorToken: v1.visitorToken, body });
  await send1("请问怎么退货4912");
  check("命中流程按步骤回复",
    (await lastAi(S, v1.id)).includes("打开订单"));
  await send1("我卡在第2步了，找不到入口");
  check("卡步反馈重发该步",
    (await lastAi(S, v1.id)).includes("第 2/3 步"));
  await send1("下一步");
  check("下一步推进到第3步",
    (await lastAi(S, v1.id)).includes("第 3/3 步"));
  await send1("完成了");
  check("完成反馈确认", (await lastAi(S, v1.id)).includes("已全部完成"));

  // 访客乙：命中→转人工
  const v2 = dataOf(await action("visitorStart", {
    visitorName: "访客4912乙", channel: "网站", locale: "zh-CN" }));
  await action("visitorSend", { conversationId: v2.id,
    visitorToken: v2.visitorToken, body: "怎么退货4912" });
  await action("visitorSend", { conversationId: v2.id,
    visitorToken: v2.visitorToken, body: "转人工" });

  // 种知识让普通咨询可答（否则无知识转人工属正常口径）
  await action("saveKnowledge", { ...S,
    question: "运费谁承担", answer: "退货运费由买家承担，质量问题由商家承担。",
    category: "售后", enabled: true });
  // 访客丙：命中后普通咨询不误判反馈
  const v3 = dataOf(await action("visitorStart", {
    visitorName: "访客4912丙", channel: "网站", locale: "zh-CN" }));
  await action("visitorSend", { conversationId: v3.id,
    visitorToken: v3.visitorToken, body: "怎么退货4912" });
  await action("visitorSend", { conversationId: v3.id,
    visitorToken: v3.visitorToken, body: "运费谁承担呢" });

  const st = dataOf(await action("getAiFlowStats", S));
  const item = st.items?.find((x) => x.flowId === flow.id);
  check("统计运行3完成1转人工1",
    item?.runs === 3 && item?.completed === 1
    && item?.transferred === 1, JSON.stringify(item));
  check("完成率 33.3 且最常卡第2步",
    item?.completionRate === 33.3 && item?.topStuckStep === 2,
    JSON.stringify(item));
  check("最近运行记录含完成/转人工/进行中",
    st.recentRuns?.length === 3
    && st.recentRuns.some((r) => r.status === "completed")
    && st.recentRuns.some((r) => r.status === "transferred")
    && st.recentRuns.some((r) =>
      ["started", "progressing"].includes(r.status)),
    JSON.stringify(st.recentRuns));
  check("运行记录不含访客原文",
    !JSON.stringify(st).includes("找不到入口"));

  // 权限：未登录拒绝
  const anon = await action("getAiFlowStats", {});
  check("未登录查统计拒绝", anon.status !== 200, String(anon.status));
} catch (e) {
  failed++;
  console.log("FAIL - 异常", e?.stack ?? e);
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
