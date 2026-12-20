// v4.0.1 回归：AI 辅助演示/已关闭会话不烧额度。
// 改前实测（假模型+额度包）：演示会话 suggestReply 扣 1 条
// （余额 10000→9999、aiGenerated=true）、演示 polishReply
// 再扣 1 条、已关闭真实会话 suggestReply 再扣 1 条，流水
// feature 明记 suggest_reply/polish_reply。现演示/已关闭
// 建议只回本地话术/知识（aiGenerated=false）、润色原样
// 返回（polished=false），均不调模型不扣额度；真实进行中
// 会话建议/润色照常调模型各扣 1 条。运行前先 bun run build。
import { spawn } from "node:child_process";
import { createServer } from "node:http";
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
check("package.json 版本 4.0.1", JSON.parse(read("package.json")).version === "4.0.1");
check("update-core CURRENT_VERSION 4.0.1", read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.0.1"'));
const site = read("website/index.html");
check("官网 v4.0.1 与 v4.0<em>.1</em> 且无旧版", site.includes("v4.0.1") && site.includes("v4.0<em>.1</em>") && !site.includes("v4.0.0"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.0.1", readme.includes("当前版本：**v4.0.1**") && readme.includes("## v4.0.1 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.0.1", actions.indexOf('version: "4.0.1"') > 0
  && actions.indexOf('version: "4.0.1"') < actions.indexOf('version: "4.0.0"'));
check("AGENTS.md v4.0.1 口径行", read("AGENTS.md").includes("（v4.0.1）：AI 辅助演示/已关闭会话不烧额度唯一口径"));
check("suggestReply/polishReply 描述含 v4.0.1 口径",
  actions.includes("演示/已关闭会话不调用模型、不扣 AI 额度，只回本地话术/知识建议（v4.0.1")
  && actions.includes("带 conversationId 且为演示/已关闭会话时不调用模型、不扣 AI 额度，原样返回（v4.0.1"));
check("suggestReply 演示/已关闭跳过模型接线",
  actions.includes('if (conv.isDemo !== 1 && conv.status !== "closed") try {'));
const app = read("client/src/App.tsx");
check("前端润色传 conversationId 且演示/已关闭禁用明示",
  app.includes("api.polishReply({ text, conversationId: selected ?? undefined })")
  && app.includes("演示/已关闭会话不调用 AI 模型润色、不扣 AI 额度")
  && app.includes("演示/已关闭会话不调用 AI 模型、不扣 AI 额度，仅本地话术/知识建议"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动", site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地假大模型，OpenAI 兼容 chat/completions）----
let llmCalls = 0;
const llm = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    llmCalls++;
    let prompt = "";
    try { prompt = JSON.parse(raw)?.messages?.map((m) => m.content).join("\n") ?? ""; } catch { /* 忽略 */ }
    const reply = prompt.includes("候选回复")
      ? { suggestions: ["您好，已为您核实处理。"] }
      : prompt.includes("润色")
        ? { text: "您好，请您稍等，我马上为您核实。" }
        : { reply: "已收到您的咨询，正在为您核实处理。", transfer: false };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
  });
});
await new Promise((r) => llm.listen(0, "127.0.0.1", r));

const work = mkdtempSync(join(tmpdir(), "juzhong-v401-"));
const port = 40160 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
    INITIAL_ADMIN_PASSWORD: "TestPass123!",
    LLM_BASE_URL: `http://127.0.0.1:${llm.address().port}/v1`,
    LLM_API_KEY: "fake-key-401", LLM_MODEL: "fake-model-401" },
  stdio: ["ignore", "pipe", "pipe"] });
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => (typeof r.body.error === "string" ? r.body.error : r.body.error?.message) ?? "";
try {
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.0.1", health?.version === "4.0.1", JSON.stringify(health));
  const login = dataOf(await action("login", { account: "admin", password: "TestPass123!" }));
  await action("changeAccountPassword", { sessionToken: login.sessionToken,
    currentPassword: "TestPass123!", newPassword: "AdminPass456!", confirmPassword: "AdminPass456!" });
  const S = { sessionToken: login.sessionToken };
  const quota = async () => dataOf(await action("getAiQuota", { ...S })).quota ?? {};
  const granted = dataOf(await action("grantAiQuotaPack",
    { ...S, packCode: "pack99", paymentRef: "PAY-401-001" })).quota ?? {};
  check("发放 99 元额度包入账 10000 条", granted.mode === "pack" && granted.balance === 10000,
    JSON.stringify(granted));
  await action("saveKnowledge", { ...S, question: "退款多久到账",
    answer: "退款审核通过后 3 个工作日内原路到账。", category: "售后" });
  await action("loadDemo", { ...S });
  const list = dataOf(await action("listConversations",
    { ...S, bucket: "all", includeDemo: true }));
  const demo = (list.conversations ?? []).find((c) => c.isDemo);
  check("载入演示会话", Boolean(demo), JSON.stringify(list.conversations?.length));

  /* 1 演示会话 AI 建议：不调模型、不扣额度、本地知识建议如实标记 */
  const calls1 = llmCalls, bal1 = (await quota()).balance;
  const demoSug = dataOf(await action("suggestReply",
    { ...S, conversationId: demo.id, draft: "退款多久到账" }));
  check("演示建议不调模型不扣额度且 aiGenerated=false",
    llmCalls === calls1 && (await quota()).balance === bal1
      && demoSug.aiGenerated === false,
    JSON.stringify([demoSug, llmCalls, calls1]));
  check("演示建议仍回本地知识建议（练习可用）",
    (demoSug.suggestions ?? []).some((s) => s.text.includes("3 个工作日")),
    JSON.stringify(demoSug));

  /* 2 演示会话 AI 润色（带 conversationId）：原样返回不扣额度 */
  const demoPol = dataOf(await action("polishReply",
    { ...S, text: "等下我看看", conversationId: demo.id }));
  check("演示润色原样返回不调模型不扣额度",
    demoPol.polished === false && demoPol.text === "等下我看看"
      && llmCalls === calls1 && (await quota()).balance === bal1,
    JSON.stringify(demoPol));

  /* 3 真实进行中会话：建议/润色照常调模型各扣 1 条（原路径不回退） */
  const vs = dataOf(await action("visitorStart", { visitorName: "真实访客401" }));
  await action("visitorSend",
    { conversationId: vs.id, visitorToken: vs.visitorToken, body: "我要人工客服" });
  const calls2 = llmCalls, bal2 = (await quota()).balance;
  const realSug = dataOf(await action("suggestReply",
    { ...S, conversationId: vs.id, draft: "" }));
  check("真实会话建议照常 AI 生成并扣 1 条",
    realSug.aiGenerated === true && llmCalls === calls2 + 1
      && (await quota()).balance === bal2 - 1,
    JSON.stringify([realSug, llmCalls, calls2]));
  const realPol = dataOf(await action("polishReply",
    { ...S, text: "等下我看看", conversationId: vs.id }));
  check("真实会话润色照常并扣 1 条",
    realPol.polished === true && realPol.text.includes("稍等")
      && (await quota()).balance === bal2 - 2,
    JSON.stringify(realPol));

  /* 4 已关闭真实会话：建议/润色不调模型不扣额度 */
  await action("updateConversation", { ...S, id: vs.id, status: "closed" });
  const calls3 = llmCalls, bal3 = (await quota()).balance;
  const closedSug = dataOf(await action("suggestReply",
    { ...S, conversationId: vs.id, draft: "退款多久到账" }));
  const closedPol = dataOf(await action("polishReply",
    { ...S, text: "等下我看看", conversationId: vs.id }));
  check("已关闭建议/润色不调模型不扣额度",
    closedSug.aiGenerated === false && closedPol.polished === false
      && closedPol.text === "等下我看看"
      && llmCalls === calls3 && (await quota()).balance === bal3,
    JSON.stringify([closedSug, closedPol, llmCalls, calls3]));

  /* 5 润色带不存在会话 id 明确拒绝；不带 conversationId 旧调用保持原路径 */
  const badPol = await action("polishReply",
    { ...S, text: "等下我看看", conversationId: 999999 });
  check("润色带不存在会话明确拒绝", errOf(badPol).includes("对话不存在"),
    JSON.stringify(badPol.body));
  const bal4 = (await quota()).balance;
  const legacyPol = dataOf(await action("polishReply", { ...S, text: "等下我看看" }));
  check("不带 conversationId 旧调用照常润色扣 1 条",
    legacyPol.polished === true && (await quota()).balance === bal4 - 1,
    JSON.stringify(legacyPol));

  /* 6 流水核对：suggest_reply/polish_reply 只记真实调用 */
  const ledger = dataOf(await action("getAiQuota", { ...S })).ledger ?? [];
  const consume = ledger.filter((r) => r.kind === "consume");
  check("流水 suggest_reply 仅 1 条、polish_reply 仅 2 条（真实+旧调用）",
    consume.filter((r) => r.feature === "suggest_reply").length === 1
      && consume.filter((r) => r.feature === "polish_reply").length === 2,
    JSON.stringify(consume.map((r) => r.feature)));
} finally {
  proc.kill("SIGTERM");
  llm.close();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
