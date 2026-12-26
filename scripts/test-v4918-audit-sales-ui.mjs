// v4.9.18 回归：双向实时互译安全版。本地假翻译
// Webhook 验证未开启/未配置、成功（敏感占位还原、
// 缓存）、失败降级、占位丢失、语言不确定/同语言、
// 预览权限拒绝、未确认译文发送拒绝、确认发送访客
// 见译文可查原文、自动模式发送、限流、审计落账无
// 原文、撤回清原文、健康版本。运行前先 build。
// 测试输出不打印敏感原文。
import { spawn } from "node:child_process";
import { createServer } from "node:http";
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
const ORDER = "JZ20261223018";
const PHONE = "1380013" + "8518";
const EMAIL = "buyer4918@example.com";

check("package.json 版本 4.9.18",
  JSON.parse(read("package.json")).version === "4.9.18");
check("update-core CURRENT_VERSION 4.9.18",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.18"'));
const site = read("website/index.html");
check("官网 v4.9.18 且无旧版、含双向实时互译功能行",
  site.includes("v4.9.18") && !site.includes("4.9.17")
  && site.includes("双向实时互译"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.18、迁移至 0120",
  readme.includes("当前版本：**v4.9.18**")
  && readme.includes("## v4.9.18 发布说明")
  && readme.includes("0120_realtime_translation.sql")
  && readme.includes("`drizzle/0001–0120`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.18",
  actions.indexOf('version: "4.9.18"') > 0
  && actions.indexOf('version: "4.9.18"')
    < actions.indexOf('version: "4.9.17"'));
check("AGENTS.md v4.9.18 口径行",
  read("AGENTS.md").includes(
    "（v4.9.18）：双向实时互译安全版唯一口径"));
check("唯一口径接线（判定/调用/占位/审计/预览/自动模式）",
  actions.includes("function resolveMessageLocale")
  && actions.includes("async function runTranslation")
  && actions.includes("function protectSensitiveForTranslation")
  && actions.includes("function restoreSensitiveFromTranslation")
  && actions.includes("recordTranslationAudit")
  && actions.includes("previewReplyTranslation")
  && actions.includes("translationAutoReplyEnabled")
  && actions.includes("claimPreviewTranslationAttempt")
  && actions.includes("未配置实时互译")
  && actions.includes("TRANSLATION_MAX_CHARS = 4000"));
check("迁移 0120 双份同名同内容",
  existsSync(join(root, "drizzle/0120_realtime_translation.sql"))
  && read("drizzle/0120_realtime_translation.sql")
    === read("migrations/0120_realtime_translation.sql")
  && read("drizzle/0120_realtime_translation.sql")
    .includes("translation_original_body"));
check("schema 译文三列与翻译审计枚举",
  read("server/src/schema.ts")
    .includes('"translation_original_body"')
  && read("server/src/schema.ts").includes('"translation"'));
const app = read("client/src/App.tsx");
check("前端自动互译开关/预览/确认发送/机器翻译标注",
  app.includes("自动互译模式")
  && app.includes("译成访客语言预览")
  && app.includes("确认发送译文")
  && app.includes("改回原文")
  && app.includes("未配置实时互译")
  && app.includes("机器翻译")
  && app.includes("previewReplyTranslation"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

/* ---- 本地假翻译 Webhook ---- */
let trMode = "ok", trCalls = 0, trLastText = "";
const fakeTr = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => { body += c; });
  req.on("end", () => {
    trCalls++;
    let parsed = {};
    try { parsed = JSON.parse(body); } catch { /* 忽略 */ }
    trLastText = String(parsed.text ?? "");
    if (trMode === "fail") {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "boom" }));
      return;
    }
    let text = `[译:${parsed.targetLocale ?? ""}] ${trLastText}`;
    if (trMode === "drop") {
      text = text.replace(/⟦JZ[^⟧]*⟧/g, "");
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ translatedText: text }));
  });
});
await new Promise((r) => fakeTr.listen(0, "127.0.0.1", r));
const trPort = fakeTr.address().port;

const work = mkdtempSync(join(tmpdir(), "juzhong-v4918-"));
const dataDir = join(work, "data");
const port = 49180 + Math.floor(Math.random() * 200);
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
async function savePatch(S, patch) {
  const cur = dataOf(await action("getSettings", S)).settings;
  const r = await action("saveSettings",
    { ...S, settings: { ...cur, ...patch } });
  return r.status;
}
const convOf = async (auth, id) => dataOf(await action(
  "getConversation", { ...auth, id }));

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit4918!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_PER_MIN: "10000",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "10000",
      JZ_TOOL_LOOPBACK_TEST: "1",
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
  check("/health 版本 4.9.18", health?.version === "4.9.18",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin",
    "TestInit4918!", "AdminPass4918!") };
  await action("createAccount", { ...S,
    account: "a4918agent@example.com", name: "客服甲4918",
    role: "agent", [PW]: "AgentInit4918!" });
  const A = { sessionToken: await loginAs(
    "a4918agent@example.com", "AgentInit4918!",
    "AgentPass4918!") };
  await action("createAccount", { ...S,
    account: "b4918agent@example.com", name: "客服乙4918",
    role: "agent", [PW]: "AgentInit4918!" });
  const B = { sessionToken: await loginAs(
    "b4918agent@example.com", "AgentInit4918!",
    "AgentPass4918!") };

  const settings0 = dataOf(await action("getSettings", S)).settings;
  const settingsA = dataOf(await action("getSettings", A)).settings;
  check("自动互译默认关、普通客服可见状态但地址不下发",
    settings0.translationAutoReplyEnabled === false
    && settingsA.translationAutoReplyEnabled === false
    && settingsA.translationWebhookUrl === ""
    && settingsA.translationWebhookToken === "");

  // 英语访客会话 + 带敏感值的访客消息
  const vEn = dataOf(await action("visitorStart", {
    visitorName: "访客4918甲", channel: "网站", locale: "en" }));
  await action("visitorSend", { conversationId: vEn.id,
    visitorToken: vEn.visitorToken,
    body: `Hello, where is my order ${ORDER}? Please help me, `
      + `my phone is ${PHONE} and email ${EMAIL}, thank you` });
  const convEn0 = await convOf(S, vEn.id);
  const enMsg = (convEn0.messages ?? [])
    .find((m) => m.sender === "visitor");
  check("取到英语访客消息", Boolean(enMsg?.id));

  // 1) 未开启：disabled 明示判定
  const tOff = dataOf(await action("translateMessage", { ...S,
    conversationId: vEn.id, messageId: enMsg.id,
    targetLocale: "zh-CN" }));
  check("未开启回 disabled、localeSource=window、译文为空",
    tOff.status === "disabled" && tOff.translatedText === ""
    && tOff.localeSource === "window"
    && tOff.localeUncertain === false
    && tOff.machineTranslated === false
    && tOff.sourceLocale === "en", JSON.stringify(tOff));
  const pOff = dataOf(await action("previewReplyTranslation",
    { ...S, conversationId: vEn.id, text: "您好，订单已发货" }));
  check("未开启预览回 disabled、autoReplyEnabled=false",
    pOff.status === "disabled"
    && pOff.autoReplyEnabled === false
    && pOff.translatedText === ""
    && pOff.targetLocale === "en", JSON.stringify(pOff));

  // 2) 开启未配置：not_configured 明示未配置实时互译
  check("保存开启未填翻译地址", await savePatch(S, {
    translationEnabled: true, translationWebhookUrl: "",
  }) === 200);
  const tNc = dataOf(await action("translateMessage", { ...S,
    conversationId: vEn.id, messageId: enMsg.id,
    targetLocale: "zh-CN" }));
  check("未配置回 not_configured 明示未配置实时互译",
    tNc.status === "not_configured"
    && tNc.translatedText === ""
    && tNc.message.includes("未配置实时互译")
    && trCalls === 0, JSON.stringify(tNc));
  const pNc = dataOf(await action("previewReplyTranslation",
    { ...S, conversationId: vEn.id, text: "您好，订单已发货" }));
  check("未配置预览回 not_configured 不乱译",
    pNc.status === "not_configured"
    && pNc.message.includes("未配置实时互译")
    && trCalls === 0, JSON.stringify(pNc));

  // 3) 配置假翻译：成功 + 敏感占位保护还原 + 缓存
  check("保存假翻译 Webhook 配置", await savePatch(S, {
    translationEnabled: true,
    translationWebhookUrl: `http://127.0.0.1:${trPort}/translate`,
  }) === 200);
  const tOk = dataOf(await action("translateMessage", { ...S,
    conversationId: vEn.id, messageId: enMsg.id,
    targetLocale: "zh-CN" }));
  check("翻译成功、机器翻译标注、敏感值还原",
    tOk.status === "ok" && tOk.machineTranslated === true
    && tOk.translatedText.includes(PHONE)
    && tOk.translatedText.includes(EMAIL)
    && tOk.translatedText.includes(ORDER)
    && tOk.cached === false, JSON.stringify(tOk));
  check("敏感原文不进翻译 Webhook（占位符代替）",
    !trLastText.includes(PHONE) && !trLastText.includes(EMAIL)
    && !trLastText.includes(ORDER)
    && trLastText.includes("⟦JZ"));
  const callsAfterOk = trCalls;
  const tCache = dataOf(await action("translateMessage", { ...S,
    conversationId: vEn.id, messageId: enMsg.id,
    targetLocale: "zh-CN" }));
  check("同消息同目标回缓存不重复调用",
    tCache.status === "ok" && tCache.cached === true
    && trCalls === callsAfterOk, JSON.stringify(tCache));
  const tSame = dataOf(await action("translateMessage", { ...S,
    conversationId: vEn.id, messageId: enMsg.id,
    targetLocale: "en" }));
  check("同语言回 same_locale 译文为空不调用",
    tSame.status === "same_locale"
    && tSame.translatedText === ""
    && trCalls === callsAfterOk, JSON.stringify(tSame));

  // 4) 语言不确定：默认会话 + 无强信号文字不乱译
  const vZh = dataOf(await action("visitorStart", {
    visitorName: "访客4918乙", channel: "网站", locale: "zh-CN" }));
  await action("visitorSend", { conversationId: vZh.id,
    visitorToken: vZh.visitorToken, body: "12345" });
  const convZh = await convOf(S, vZh.id);
  const zhMsg = (convZh.messages ?? [])
    .find((m) => m.sender === "visitor");
  const tUnc = dataOf(await action("translateMessage", { ...S,
    conversationId: vZh.id, messageId: zhMsg.id,
    targetLocale: "en" }));
  check("语言不确定回 uncertain 明示不乱译",
    tUnc.status === "uncertain"
    && tUnc.localeUncertain === true
    && tUnc.localeSource === "uncertain"
    && tUnc.translatedText === ""
    && trCalls === callsAfterOk, JSON.stringify(tUnc));
  const pUnc = dataOf(await action("previewReplyTranslation",
    { ...S, conversationId: vZh.id, text: "您好，请稍等" }));
  check("访客语言不确定预览回 uncertain",
    pUnc.status === "uncertain"
    && pUnc.localeUncertain === true
    && pUnc.translatedText === "", JSON.stringify(pUnc));

  // 5) 预览权限：接待客服可、非接待/访客/未登录拒绝
  await action("updateConversation", { ...S, id: vEn.id,
    status: "active", assignee: "客服甲4918" });
  const draft = `您好，您的订单已经发货，订单号${ORDER}，`
    + `联系电话${PHONE}，请留意查收`;
  const pOk = dataOf(await action("previewReplyTranslation",
    { ...A, conversationId: vEn.id, text: draft }));
  check("接待客服预览成功、敏感还原、语言对明示",
    pOk.status === "ok" && pOk.targetLocale === "en"
    && pOk.sourceLocale === "zh-CN"
    && pOk.localeSource === "window"
    && pOk.localeUncertain === false
    && pOk.translatedText.includes(ORDER)
    && pOk.translatedText.includes(PHONE)
    && pOk.originalText === draft, JSON.stringify(pOk));
  check("预览敏感原文不进 Webhook",
    !trLastText.includes(PHONE) && !trLastText.includes(ORDER));
  check("非接待客服预览拒绝",
    (await action("previewReplyTranslation",
      { ...B, conversationId: vEn.id, text: draft }))
      .status !== 200);
  check("访客令牌预览拒绝",
    (await action("previewReplyTranslation",
      { sessionToken: vEn.visitorToken,
        conversationId: vEn.id, text: draft })).status !== 200);
  check("未登录预览拒绝",
    (await action("previewReplyTranslation",
      { conversationId: vEn.id, text: draft })).status !== 200);
  check("预览超 2000 字拒绝",
    (await action("previewReplyTranslation",
      { ...A, conversationId: vEn.id, text: "好".repeat(2001) }))
      .status !== 200);

  // 6) 未确认译文发送拒绝；确认发送访客见译文可查原文
  const meta = {
    translationOriginalBody: draft,
    translationSourceLocale: "zh-CN",
    translationTargetLocale: "en",
  };
  check("未确认译文发送拒绝",
    (await action("agentSend", { ...A, conversationId: vEn.id,
      body: pOk.translatedText, ...meta,
      translationConfirmed: false })).status !== 200);
  check("译文目标语言不等于会话语言拒绝",
    (await action("agentSend", { ...A, conversationId: vEn.id,
      body: pOk.translatedText, ...meta,
      translationTargetLocale: "ja",
      translationConfirmed: true })).status !== 200);
  const sent = dataOf(await action("agentSend", { ...A,
    conversationId: vEn.id, body: pOk.translatedText,
    ...meta, translationConfirmed: true,
    clientMessageId: "v4918-confirmed-1" }));
  check("确认发送译文成功 translationStatus=ok",
    sent.ok === true && sent.delivered === true
    && sent.translationStatus === "ok", JSON.stringify(sent));
  const convVisitor = await convOf(
    { visitorToken: vEn.visitorToken }, vEn.id);
  const trMsg = (convVisitor.messages ?? []).find(
    (m) => m.machineTranslated);
  check("访客见译文、机器翻译标注、可查原文",
    Boolean(trMsg)
    && trMsg.body === pOk.translatedText
    && trMsg.translationOriginalBody === draft
    && trMsg.translationSourceLocale === "zh-CN"
    && trMsg.translationTargetLocale === "en",
    JSON.stringify(trMsg));
  check("他人访客令牌看不到本会话原文",
    (await action("getConversation",
      { id: vEn.id, visitorToken: vZh.visitorToken }))
      .status !== 200);

  // 7) 占位丢失回 failed 不发错译；Webhook 失败回 failed
  trMode = "drop";
  const pDrop = dataOf(await action("previewReplyTranslation",
    { ...A, conversationId: vEn.id, text: draft }));
  check("占位符丢失回 failed 译文为空",
    pDrop.status === "failed" && pDrop.translatedText === ""
    && pDrop.message.includes("占位符"), JSON.stringify(pDrop));
  trMode = "fail";
  const pFail = dataOf(await action("previewReplyTranslation",
    { ...A, conversationId: vEn.id, text: "您好，请稍等片刻" }));
  check("翻译服务失败回 failed 不编造",
    pFail.status === "failed" && pFail.translatedText === "",
    JSON.stringify(pFail));

  // 8) 自动模式：自动翻译发送；失败降级发原文
  trMode = "ok";
  check("保存开启自动互译模式", await savePatch(S, {
    translationAutoReplyEnabled: true,
  }) === 200);
  const settingsAuto = dataOf(await action("getSettings", A))
    .settings;
  check("普通客服可见自动模式开启、地址仍不下发",
    settingsAuto.translationAutoReplyEnabled === true
    && settingsAuto.translationWebhookUrl === "");
  const autoDraft = "您好，包裹预计明天送达，请保持电话畅通";
  const sentAuto = dataOf(await action("agentSend", { ...A,
    conversationId: vEn.id, body: autoDraft,
    clientMessageId: "v4918-auto-1" }));
  check("自动模式发送 translationStatus=ok",
    sentAuto.ok === true
    && sentAuto.translationStatus === "ok"
    && sentAuto.translationMessage.includes("自动互译"),
    JSON.stringify(sentAuto));
  const convVisitor2 = await convOf(
    { visitorToken: vEn.visitorToken }, vEn.id);
  const autoMsg = (convVisitor2.messages ?? []).find(
    (m) => m.translationOriginalBody === autoDraft);
  check("自动译文下发访客、原文存档可查",
    Boolean(autoMsg) && autoMsg.machineTranslated === true
    && autoMsg.body !== autoDraft
    && autoMsg.body.includes("[译:en]"),
    JSON.stringify(autoMsg));
  trMode = "fail";
  const sentDegrade = dataOf(await action("agentSend", { ...A,
    conversationId: vEn.id, body: "您好，正在为您核实进度",
    clientMessageId: "v4918-auto-2" }));
  check("自动翻译失败降级发原文并明示",
    sentDegrade.ok === true
    && sentDegrade.delivered === true
    && sentDegrade.translationStatus === "failed"
    && sentDegrade.translationMessage.includes("按原文发送"),
    JSON.stringify(sentDegrade));
  const convVisitor3 = await convOf(
    { visitorToken: vEn.visitorToken }, vEn.id);
  check("降级消息访客见原文",
    (convVisitor3.messages ?? []).some(
      (m) => m.body === "您好，正在为您核实进度"
        && !m.machineTranslated));
  trMode = "ok";

  // 9) 预览限流 20 次/分钟/客服+会话
  let rateLimited = false;
  for (let i = 0; i < 25 && !rateLimited; i++) {
    const r = dataOf(await action("previewReplyTranslation",
      { ...A, conversationId: vEn.id, text: "您好，请稍等" }));
    if (r.status === "rate_limited") rateLimited = true;
  }
  check("预览超 20 次/分钟回 rate_limited", rateLimited);

  // 10) 审计落账无原文；判定链含实时互译
  const logs = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: vEn.id }));
  const trLogs = (logs.items ?? [])
    .filter((x) => x.outcome === "translation");
  check("翻译事件落审计（成功/未开启/未配置/失败/限流）",
    trLogs.length >= 6
    && trLogs.every((x) => x.sourceType === "translation"
      && x.toolName === "translation_webhook")
    && trLogs.some((x) => String(x.sourceRef).includes("状态 ok"))
    && trLogs.some((x) =>
      String(x.sourceRef).includes("状态 disabled"))
    && trLogs.some((x) =>
      String(x.sourceRef).includes("状态 not_configured"))
    && trLogs.some((x) =>
      String(x.sourceRef).includes("状态 failed"))
    && trLogs.some((x) =>
      String(x.sourceRef).includes("状态 rate_limited")),
    JSON.stringify(trLogs.map((x) => x.sourceRef)));
  check("审计不落原文译文敏感值",
    !JSON.stringify(logs).includes(PHONE)
    && !JSON.stringify(logs).includes(EMAIL)
    && !JSON.stringify(logs).includes(ORDER)
    && !JSON.stringify(logs).includes(autoDraft));
  const logsZh = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: vZh.id }));
  check("不确定事件落审计",
    (logsZh.items ?? []).some((x) =>
      x.outcome === "translation"
      && String(x.sourceRef).includes("状态 uncertain")));
  const chain = dataOf(await action("getAiDecisionChain",
    { ...S, conversationId: vEn.id }));
  check("判定时间线含实时互译事件且无敏感原文",
    (chain.items ?? []).some((x) => x.kind === "translation"
      && x.title === "实时互译")
    && !JSON.stringify(chain).includes(PHONE)
    && !JSON.stringify(chain).includes(ORDER));

  // 11) 撤回译文消息清空原文列
  const recalled = dataOf(await action("recallMessage", { ...A,
    conversationId: vEn.id, messageId: autoMsg.id }));
  const convVisitor4 = await convOf(
    { visitorToken: vEn.visitorToken }, vEn.id);
  const recalledMsg = (convVisitor4.messages ?? [])
    .find((m) => m.id === autoMsg.id);
  check("撤回后译文原文清空、不再标注机器翻译",
    recalled.ok === true && Boolean(recalledMsg?.recalledAt)
    && recalledMsg.translationOriginalBody === ""
    && recalledMsg.machineTranslated === false,
    JSON.stringify(recalledMsg));

  // 12) 落库三列与审计无敏感原文
  const db = new Database(join(dataDir, "juzhong.db"),
    { readonly: true });
  const msgRows = db.query(
    "SELECT translation_original_body, translation_source_locale,"
    + " translation_target_locale FROM messages"
    + " WHERE translation_original_body <> ''").all();
  const auditRows = db.query(
    "SELECT source_ref, handoff_reason FROM ai_decision_logs"
    + " WHERE outcome='translation'").all();
  db.close();
  check("落库译文原文三列、审计不存敏感原文",
    msgRows.length >= 1
    && msgRows.every((r) =>
      r.translation_target_locale === "en")
    && auditRows.length >= 8
    && !JSON.stringify(auditRows).includes(PHONE)
    && !JSON.stringify(auditRows).includes(EMAIL)
    && !JSON.stringify(auditRows).includes(ORDER));
} catch (e) {
  failed++;
  console.log("FAIL - 异常", e?.stack ?? e);
} finally {
  proc?.kill();
  fakeTr.close();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
