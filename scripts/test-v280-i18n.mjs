/* v2.8.0 多语言回归：
   访客窗 8 种语言归一化、欢迎语/离线/非工作时间按语言存与回退、
   触发器自动回复按会话语言、翻译开关未开启/未配置诚实降级、
   配置后 SSRF 拒绝内网地址、旧客户端保存不冲掉多语言与翻译设置、
   token 不回读。真实翻译 Webhook 成功路径需公网 https 服务，
   本地无法验证（与 AI HTTP 工具同口径，不为测试放宽 SSRF）。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败

const root = new URL("..", import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, extra); }
};
const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v280-"));
const port = 28000 + Math.floor(Math.random() * 2000);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!" },
    stdio: ["ignore", "pipe", "pipe"],
  });
};
const stopServer = async () => {
  if (!proc) return;
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  proc = null;
};
const waitHealth = async () => {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return await r.json(); }
    catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
};
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (res) => res.body.data ?? {};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动且版本（当前版本）", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const login = await action("login", { account: "admin", password: "TestPass123!" });
  const t0 = dataOf(login).sessionToken;
  await action("changeAccountPassword", {
    sessionToken: t0, currentPassword: "TestPass123!", newPassword: "TestPass456!",
    confirmPassword: "TestPass456!",
  });
  const admin = dataOf(await action("login",
    { account: "admin", password: "TestPass456!" })).sessionToken;
  check("管理员登录", Boolean(admin));

  const settings0 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("默认多语言/翻译设置齐全且翻译未开启未配置",
    settings0 && typeof settings0.welcomeByLocale === "object"
    && settings0.translationEnabled === false
    && settings0.translationConfigured === false
    && settings0.translationWebhookToken === "",
    JSON.stringify({ w: settings0?.welcomeByLocale, t: settings0?.translationEnabled }));

  /* ---- 按语言存欢迎语/离线，翻译先开启但不配置 ---- */
  const save1 = await action("saveSettings", { sessionToken: admin, settings: {
    ...settings0,
    welcome: "中文欢迎语",
    welcomeByLocale: { ja: "日本語の歓迎", en: "English welcome", "zh-TW": "繁體歡迎", "zh-CN": "不应保存", fr: "  " },
    offlineByLocale: { ja: "日本語のオフライン" },
    translationEnabled: true, translationWebhookUrl: "", translationWebhookToken: "",
  } });
  check("保存按语言欢迎语+开启翻译未配置", save1.status === 200, JSON.stringify(save1.body));
  const settings1 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("zh-CN/空串不入表，其余语言保留",
    settings1.welcomeByLocale.ja === "日本語の歓迎"
    && settings1.welcomeByLocale.en === "English welcome"
    && !("zh-CN" in settings1.welcomeByLocale)
    && !("fr" in settings1.welcomeByLocale),
    JSON.stringify(settings1.welcomeByLocale));

  const cfgJa = dataOf(await action("getVisitorConfig", { locale: "ja-JP" }));
  check("访客公开配置按 ja 下发欢迎语+8 种语言+翻译未配置状态",
    cfgJa.welcome === "日本語の歓迎" && cfgJa.locales?.length === 8
    && cfgJa.translation?.enabled === true && cfgJa.translation?.configured === false,
    JSON.stringify(cfgJa).slice(0, 300));
  const cfgFr = dataOf(await action("getVisitorConfig", { locale: "fr" }));
  check("未配语言 fr 回退默认欢迎语原文", cfgFr.welcome === "中文欢迎语", cfgFr.welcome);
  const cfgTw = dataOf(await action("getVisitorConfig", { locale: "zh-HK" }));
  check("zh-HK 归一化 zh-TW 欢迎语", cfgTw.welcome === "繁體歡迎", cfgTw.welcome);

  /* ---- 建会话语言落库 + 欢迎语按语言 ---- */
  const vsJa = dataOf(await action("visitorStart",
    { visitorName: "日语访客", locale: "ja" }));
  const detailJa = dataOf(await action("getConversation",
    { id: vsJa.id, visitorToken: vsJa.visitorToken }));
  check("ja 会话 locale 落库且首条为日语欢迎语",
    detailJa.conversation?.locale === "ja"
    && detailJa.messages?.some((m) => m.body === "日本語の歓迎"),
    JSON.stringify(detailJa.conversation).slice(0, 200));
  const vsUnknown = dataOf(await action("visitorStart",
    { visitorName: "未知语言访客", locale: "xx-YY" }));
  const detailUnknown = dataOf(await action("getConversation",
    { id: vsUnknown.id, visitorToken: vsUnknown.visitorToken }));
  check("未知语言回退 zh-CN 默认欢迎语",
    detailUnknown.conversation?.locale === "zh-CN"
    && detailUnknown.messages?.some((m) => m.body === "中文欢迎语"),
    JSON.stringify(detailUnknown.conversation).slice(0, 200));

  /* ---- 触发器自动回复按会话语言 ---- */
  const rule = await action("createTriggerRule", {
    sessionToken: admin, name: "退款自动回复多语言", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["refund-i18n"] }],
    actions: [{ type: "auto_reply", body: "中文自动回复",
      bodiesByLocale: { ja: "日本語の自動返信" } }],
  });
  check("建触发器规则（专业版试用）", rule.status === 200, JSON.stringify(rule.body));
  await action("visitorSend", { conversationId: vsJa.id,
    visitorToken: vsJa.visitorToken, body: "refund-i18n please" });
  const afterJa = dataOf(await action("getConversation",
    { id: vsJa.id, visitorToken: vsJa.visitorToken }));
  check("ja 会话触发自动回复为日语版",
    afterJa.messages?.some((m) => m.body === "日本語の自動返信"),
    JSON.stringify(afterJa.messages?.map((m) => m.body)));
  const vsZh = dataOf(await action("visitorStart", { visitorName: "中文访客" }));
  await action("visitorSend", { conversationId: vsZh.id,
    visitorToken: vsZh.visitorToken, body: "refund-i18n 谢谢" });
  const afterZh = dataOf(await action("getConversation",
    { id: vsZh.id, visitorToken: vsZh.visitorToken }));
  check("中文会话触发自动回复为默认版",
    afterZh.messages?.some((m) => m.body === "中文自动回复"),
    JSON.stringify(afterZh.messages?.map((m) => m.body)));

  /* ---- 翻译诚实降级：开启未配置 ---- */
  const msgJa = afterJa.messages.find((m) => m.sender === "visitor");
  const tr1 = dataOf(await action("translateMessage", {
    conversationId: vsJa.id, visitorToken: vsJa.visitorToken,
    messageId: msgJa.id, targetLocale: "zh-CN",
  }));
  check("翻译开启未配置回 not_configured 且译文为空",
    tr1.status === "not_configured" && tr1.translatedText === ""
    && tr1.message.includes("未配置"), JSON.stringify(tr1));

  /* ---- 关闭翻译 ---- */
  const settings2 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  await action("saveSettings", { sessionToken: admin, settings: {
    ...settings2, translationEnabled: false,
  } });
  const tr2 = dataOf(await action("translateMessage", {
    conversationId: vsJa.id, visitorToken: vsJa.visitorToken,
    messageId: msgJa.id, targetLocale: "zh-CN",
  }));
  check("翻译未开启回 disabled 且译文为空",
    tr2.status === "disabled" && tr2.translatedText === "", JSON.stringify(tr2));

  /* ---- 配置内网地址：保存可存 https，调用时 SSRF 拒绝 ---- */
  const settings3 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  const saveTr = await action("saveSettings", { sessionToken: admin, settings: {
    ...settings3, translationEnabled: true,
    translationWebhookUrl: "https://127.0.0.1:9/translate",
    translationWebhookToken: "secret-token-xyz",
  } });
  check("保存翻译 Webhook 配置", saveTr.status === 200, JSON.stringify(saveTr.body));
  const settings4 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("token 不回读明文、has 标记与 configured 推导正确",
    settings4.translationWebhookToken === ""
    && settings4.hasTranslationWebhookToken === true
    && settings4.translationConfigured === true,
    JSON.stringify({ has: settings4.hasTranslationWebhookToken, cfg: settings4.translationConfigured }));
  const tr3 = dataOf(await action("translateMessage", {
    conversationId: vsJa.id, visitorToken: vsJa.visitorToken,
    messageId: msgJa.id, targetLocale: "zh-CN",
  }));
  check("内网 Webhook 调用被 SSRF 拒绝回 failed 不编造译文",
    tr3.status === "failed" && tr3.translatedText === "", JSON.stringify(tr3));
  const trBad = await action("translateMessage", {
    conversationId: vsJa.id, visitorToken: "wrong-token",
    messageId: msgJa.id, targetLocale: "zh-CN",
  });
  check("伪造访客令牌翻译被拒绝", trBad.status === 401, String(trBad.status));
  const saveBadUrl = await action("saveSettings", { sessionToken: admin, settings: {
    ...settings4, translationWebhookUrl: "http://example.com/translate",
  } });
  check("非 https 翻译地址保存被拒绝", saveBadUrl.status !== 200, String(saveBadUrl.status));

  /* ---- 旧客户端保存不冲掉多语言/翻译 ---- */
  const settings5 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  const legacy = { ...settings5 };
  delete legacy.welcomeByLocale; delete legacy.offlineByLocale;
  delete legacy.translationEnabled; delete legacy.translationWebhookUrl;
  delete legacy.translationWebhookToken;
  delete legacy.workHours.offHoursMessageByLocale;
  const saveLegacy = await action("saveSettings",
    { sessionToken: admin, settings: legacy });
  const settings6 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("旧客户端保存保留多语言与翻译配置",
    saveLegacy.status === 200
    && settings6.welcomeByLocale.ja === "日本語の歓迎"
    && settings6.translationEnabled === true
    && settings6.translationConfigured === true
    && settings6.hasTranslationWebhookToken === true,
    JSON.stringify({ st: saveLegacy.status, w: settings6.welcomeByLocale }));

  /* ---- 静态：访客语言包 8 种、embed data-language、登录页文案未动 ---- */
  const i18n = readFileSync(join(root, "client/src/i18n.tsx"), "utf8");
  check("访客语言包含 8 种语言",
    ["zh-CN", "en", "zh-TW", "ja", "ko", "es", "fr", "de"]
      .every((l) => i18n.includes(`"${l}"`) || i18n.includes(`${l}:`)));
  const embed = readFileSync(join(root, "server/src/embed.ts"), "utf8");
  check("embed data-language 含 8 种", embed.includes("zh-TW|ja|ko|es|fr|de"));
  const migration = readFileSync(join(root, "drizzle/0032_visitor_locale.sql"), "utf8");
  check("迁移 0032 会话语言列", migration.includes("ADD COLUMN locale"));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.8.0 多语言回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
