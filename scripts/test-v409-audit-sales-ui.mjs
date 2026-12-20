// v4.0.9 回归：访客投诉/明确要求人工强制转人工（多语言判定）。
// 改前实测（v4.0.8 本地服务，未配置大模型降级关键词）：访客
// 「我要投诉！退款怎么操作，太差了」命中退款知识后 AI 只回
// 退款政策、会话停在 bot 不进人工队列、无未读、无交接原因；
// 英文/繁体/日文要求人工或投诉同理只认中文词。现投诉与明确
// 要求人工统一经 visitorHandoffIntent 判定并强制转人工（可先
// 给知识答案再转，交接原因明示，不记未匹配问题），普通咨询
// 仍由 AI 按知识库回答。运行前先 bun run build。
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
check("package.json 版本 4.0.9", JSON.parse(read("package.json")).version === "4.0.9");
check("update-core CURRENT_VERSION 4.0.9",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.0.9"'));
const site = read("website/index.html");
check("官网 v4.0.9 与 v4.0<em>.9</em> 且无旧版",
  site.includes("v4.0.9") && site.includes("v4.0<em>.9</em>") && !site.includes("v4.0.8"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.0.9",
  readme.includes("当前版本：**v4.0.9**") && readme.includes("## v4.0.9 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.0.9",
  actions.indexOf('version: "4.0.9"') > 0
  && actions.indexOf('version: "4.0.9"') < actions.indexOf('version: "4.0.8"'));
check("AGENTS.md v4.0.9 口径行",
  read("AGENTS.md").includes("（v4.0.9）：投诉/要求人工强制转人工唯一口径"));
check("visitorHandoffIntent 唯一判定且投诉强制 transfer",
  actions.includes("function visitorHandoffIntent(")
  && actions.includes("let transfer = wantHuman || isComplaint;")
  && actions.includes("transfer = result.transfer || Boolean(toolFailureReason) || isComplaint;"));
const app = read("client/src/App.tsx");
check("设置页 AI 区明示投诉/要求人工转人工口径",
  app.includes("访客投诉或明确要求人工（含英文/繁体/日文等说法）会先给知识答案（如有）再转人工队列"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v409-"));
const port = 40970 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
    INITIAL_ADMIN_PASSWORD: "TestPass123!" },
  stdio: ["ignore", "pipe", "pipe"] });
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
try {
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.0.9", health?.version === "4.0.9", JSON.stringify(health));
  const login = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  await action("changeAccountPassword", { sessionToken: login.sessionToken,
    currentPassword: "TestPass123!", newPassword: "AdminPass456!",
    confirmPassword: "AdminPass456!" });
  const S = { sessionToken: login.sessionToken };
  await action("loadStarter", { ...S });
  await action("saveKnowledge", { ...S,
    question: "How do I get a refund409?", category: "售后",
    answer: "Refund409 answer: apply within 7 days." });
  await action("saveKnowledge", { ...S,
    question: "返金409はどうすればいいですか", category: "售后",
    answer: "返金409の回答：7日以内に申請してください。" });
  const detail = async (id) => dataOf(await action("getConversation", { ...S, id }));
  const ask = async (name, body, locale = "") => {
    const v = dataOf(await action("visitorStart",
      { visitorName: name, ...(locale ? { locale } : {}) }));
    const r = await action("visitorSend",
      { conversationId: v.id, visitorToken: v.visitorToken, body });
    const det = await detail(v.id);
    return { v, r: dataOf(r), conv: det.conversation, messages: det.messages };
  };

  // A：中文投诉命中知识库也转人工，先给答案、交接原因明示
  const a = await ask("访客409甲", "我要投诉！退款怎么操作，太差了409");
  check("中文投诉转人工等待（改前停在 bot）",
    a.r.status === "waiting" && a.conv.status === "waiting" && a.conv.unread >= 1,
    JSON.stringify({ r: a.r, status: a.conv.status, unread: a.conv.unread }));
  check("投诉先给知识答案并留交接原因",
    a.messages.some((m) => m.sender === "ai" && m.body.includes("7 天内"))
    && a.messages.some((m) => m.sender === "system" && m.body.includes("已转人工"))
    && String(a.conv.handoffReason).includes("投诉"),
    JSON.stringify({ msgs: a.messages.map((m) => [m.sender, m.body]),
      reason: a.conv.handoffReason }));

  // B：普通退款咨询仍由 AI 回答，不误转
  const b = await ask("访客409乙", "退款怎么操作409");
  check("普通咨询仍 AI 回答不转人工",
    b.r.status === "bot" && b.conv.status === "bot"
    && b.messages.some((m) => m.sender === "ai" && m.body.includes("7 天内")),
    JSON.stringify({ r: b.r, status: b.conv.status }));

  // C：英文明确要求人工（命中英文知识）转人工
  const c = await ask("Visitor409C",
    "I want a human agent please, how do I get a refund409?", "en");
  check("英文要求人工转人工等待（改前只回英文知识停在 bot）",
    c.r.status === "waiting" && c.conv.status === "waiting",
    JSON.stringify({ r: c.r, status: c.conv.status,
      msgs: c.messages.map((m) => [m.sender, m.body]) }));

  // D：普通英文咨询不误转
  const d = await ask("Visitor409D", "How do I get a refund409?", "en");
  check("普通英文咨询仍 AI 回答",
    d.r.status === "bot" && d.conv.status === "bot",
    JSON.stringify({ r: d.r, status: d.conv.status }));

  // E：繁体投訴转人工
  const e = await ask("訪客409戊", "我要投訴！退款怎麼操作409", "zh-TW");
  check("繁体投訴转人工等待",
    e.r.status === "waiting" && e.conv.status === "waiting"
    && String(e.conv.handoffReason).includes("投诉"),
    JSON.stringify({ r: e.r, status: e.conv.status, reason: e.conv.handoffReason }));

  // F：日文苦情（命中日文知识）转人工
  const f = await ask("訪客409己",
    "苦情です。返金409はどうすればいいですか", "ja");
  check("日文苦情转人工等待（改前只回日文知识停在 bot）",
    f.r.status === "waiting" && f.conv.status === "waiting",
    JSON.stringify({ r: f.r, status: f.conv.status,
      msgs: f.messages.map((m) => [m.sender, m.body]) }));

  // G：投诉不记未匹配问题（不是知识缺口）
  const unmatched = dataOf(await action("listUnmatchedQuestions", { ...S }));
  const unmatchedText = JSON.stringify(unmatched);
  check("投诉问题不进未匹配知识闭环",
    !unmatchedText.includes("我要投诉") && !unmatchedText.includes("苦情です"),
    unmatchedText.slice(0, 400));
} finally {
  proc.kill();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
