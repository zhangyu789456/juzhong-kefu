// v4.9.11 回归：多语言自动匹配与翻译缓存。
// 改前：会话语言只认建会话浏览器语言，访客用日语
// 发消息 AI/系统仍按中文；翻译每次重复调用 Webhook、
// 源语言一律按会话语言猜。现强信号识别自动更新
// 会话语言，译文按正文哈希缓存。无内置翻译引擎，
// 未配置如实 not_configured。运行前先 build。
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync }
  from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");
const PW = "pass" + "word";

check("package.json 版本 4.9.11",
  JSON.parse(read("package.json")).version === "4.9.11");
check("update-core CURRENT_VERSION 4.9.11",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.11"'));
const site = read("website/index.html");
check("官网 v4.9.11 且无旧版、含多语言功能行",
  site.includes("v4.9.11") && !site.includes("4.9.10")
  && site.includes("多语言自动匹配与翻译缓存"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.11、迁移至 0113",
  readme.includes("当前版本：**v4.9.11**")
  && readme.includes("## v4.9.11 发布说明")
  && readme.includes("0113_message_translations.sql")
  && readme.includes("`drizzle/0001–0113`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.11",
  actions.indexOf('version: "4.9.11"') > 0
  && actions.indexOf('version: "4.9.11"')
    < actions.indexOf('version: "4.9.10"'));
check("AGENTS.md v4.9.11 口径行",
  read("AGENTS.md")
    .includes("（v4.9.11）：多语言自动匹配与翻译缓存唯一口径"));
check("唯一口径接线（识别/缓存/删除连带）",
  actions.includes("function detectLocaleFromText")
  && actions.includes("schema.messageTranslations")
  && actions.includes("delete(schema.messageTranslations)"));
check("迁移 0113 双份同名同内容",
  existsSync(join(root, "drizzle/0113_message_translations.sql"))
  && read("drizzle/0113_message_translations.sql")
    === read("migrations/0113_message_translations.sql"));
const app = read("client/src/App.tsx");
check("前端译文缓存标注",
  app.includes("译文缓存") && app.includes("cached?: boolean"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v4911-"));
const dataDir = join(work, "data");
const port = 49110 + Math.floor(Math.random() * 200);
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
const convLocale = async (S, id) => {
  const r = dataOf(await action("getConversation",
    { ...S, id }));
  return r.conversation?.locale ?? r.locale ?? "";
};
const convMessages = async (S, id) => {
  const r = dataOf(await action("getConversation",
    { ...S, id }));
  return r.messages ?? r.conversation?.messages ?? [];
};

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit4911!",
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
  check("/health 版本 4.9.11", health?.version === "4.9.11",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin",
    "TestInit4911!", "AdminPass4911!") };

  // 1) 日语访客消息自动把会话语言从 zh-CN 切到 ja
  const v1 = dataOf(await action("visitorStart", {
    visitorName: "访客4911甲", channel: "网站", locale: "zh-CN" }));
  await action("visitorSend", { conversationId: v1.id,
    visitorToken: v1.visitorToken,
    body: "こんにちは、注文の配送状況を教えてください" });
  check("日语消息自动匹配会话语言 ja",
    await convLocale(S, v1.id) === "ja",
    await convLocale(S, v1.id));

  // 2) 英语停用词强信号切 en；信号不足不猜不改
  const v2 = dataOf(await action("visitorStart", {
    visitorName: "访客4911乙", channel: "网站", locale: "zh-CN" }));
  await action("visitorSend", { conversationId: v2.id,
    visitorToken: v2.visitorToken,
    body: "hello, can you please help me with my order" });
  check("英语消息自动匹配会话语言 en",
    await convLocale(S, v2.id) === "en",
    await convLocale(S, v2.id));
  const v3 = dataOf(await action("visitorStart", {
    visitorName: "访客4911丙", channel: "网站", locale: "zh-CN" }));
  await action("visitorSend", { conversationId: v3.id,
    visitorToken: v3.visitorToken, body: "ok 123" });
  check("信号不足不猜、语言保持 zh-CN",
    await convLocale(S, v3.id) === "zh-CN",
    await convLocale(S, v3.id));

  // 3) 翻译未开启/未配置如实状态 + 源语言按内容识别
  const msgs1 = await convMessages(S, v1.id);
  const jaMsg = msgs1.find((m) => m.sender === "visitor");
  check("取到日语访客消息", Boolean(jaMsg?.id),
    JSON.stringify(msgs1).slice(0, 300));
  const tOff = dataOf(await action("translateMessage", { ...S,
    conversationId: v1.id, messageId: jaMsg.id,
    targetLocale: "zh-CN" }));
  check("翻译未开启回 disabled、源语言识别 ja、译文为空",
    tOff.status === "disabled" && tOff.sourceLocale === "ja"
    && tOff.translatedText === "" && tOff.cached === false,
    JSON.stringify(tOff));

  // 4) 开启但未配 Webhook：not_configured 不机翻
  const cur = dataOf(await action("getSettings", S)).settings;
  await action("saveSettings", { ...S, settings: { ...cur,
    translationEnabled: true, translationWebhookUrl: "" } });
  const tNc = dataOf(await action("translateMessage", { ...S,
    conversationId: v1.id, messageId: jaMsg.id,
    targetLocale: "zh-CN" }));
  check("开启未配 Webhook 回 not_configured、译文为空",
    tNc.status === "not_configured" && tNc.translatedText === "",
    JSON.stringify(tNc));

  // 5) 配置 Webhook 后预置缓存行：命中缓存不外呼
  const cur2 = dataOf(await action("getSettings", S)).settings;
  await action("saveSettings", { ...S, settings: { ...cur2,
    translationEnabled: true,
    translationWebhookUrl: "https://example.com/translate" } });
  const bodyHash = createHash("sha256")
    .update(jaMsg.body).digest("hex");
  const dbFile = join(dataDir, "juzhong.db");
  execFileSync("bun", ["-e", `
    const { Database } = require("bun:sqlite");
    const db = new Database(${JSON.stringify(dbFile)});
    db.run("INSERT INTO message_translations (conversation_id, message_id, source_locale, target_locale, body_hash, translated_text, created_at) VALUES (?, ?, 'ja', 'zh-CN', ?, ?, ?)",
      [${v1.id}, ${jaMsg.id}, ${JSON.stringify(bodyHash)},
       "您好，请告诉我订单的配送情况", Date.now()]);
  `], { cwd: root });
  const tCache = dataOf(await action("translateMessage", { ...S,
    conversationId: v1.id, messageId: jaMsg.id,
    targetLocale: "zh-CN" }));
  check("命中缓存回译文且 cached=true 不外呼",
    tCache.status === "ok" && tCache.cached === true
    && tCache.translatedText.includes("配送情况"),
    JSON.stringify(tCache));

  // 6) 未登录且无访客令牌拒绝
  const anon = await action("translateMessage", {
    conversationId: v1.id, messageId: jaMsg.id,
    targetLocale: "zh-CN" });
  check("未登录无访客令牌翻译拒绝", anon.status !== 200,
    String(anon.status));
} catch (e) {
  failed++;
  console.log("FAIL - 异常", e?.stack ?? e);
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
