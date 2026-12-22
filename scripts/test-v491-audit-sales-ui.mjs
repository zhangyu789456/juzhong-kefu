// v4.9.1 回归：知识库分语言。改前实测（v4.9.0
// 本地服务）：保存带 locale=en/zh-CN 的条目被
// 静默丢弃、清单无语言字段，帮助中心带 zh-CN
// 搜 Berlin 照样下发英文条目，中文访客问英文
// 问题 AI 回英文答案、英文访客问中文问题 AI
// 回中文答案。现适用语言只经 knowledgeLocaleCond
// （空=通用、非空认 8 种访客语言）。迁移 0103。
// 运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.9.1",
  JSON.parse(read("package.json")).version === "4.9.1");
check("update-core CURRENT_VERSION 4.9.1",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.9.1"'));
const site = read("website/index.html");
check("官网 v4.9.1 与 v4.9<em>.1</em> 且无旧版、含分语言功能行",
  site.includes("v4.9.1") && site.includes("v4.9<em>.1</em>")
  && !site.includes("4.9.0") && site.includes("知识库分语言"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.1、迁移至 0103",
  readme.includes("当前版本：**v4.9.1**")
  && readme.includes("## v4.9.1 发布说明")
  && readme.includes("0103_knowledge_locale.sql")
  && readme.includes("`drizzle/0001–0103`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.1",
  actions.indexOf('version: "4.9.1"') > 0
  && actions.indexOf('version: "4.9.1"')
    < actions.indexOf('version: "4.9.0"'));
check("AGENTS.md v4.9.1 口径行",
  read("AGENTS.md").includes("（v4.9.1）：知识库分语言唯一口径"));
check("唯一口径接线（访客AI/帮助中心/建议/清单/保存）",
  actions.includes("function knowledgeLocaleCond")
  && actions.includes("knowledgePublicCond(new Date(), conv.locale)")
  && actions.includes("knowledgePublicCond(new Date(), args.locale || undefined)")
  && actions.includes("knowledgeLiveCond(new Date(), conv.locale)")
  && actions.includes("locale: knowledgeLocaleEnum.optional()")
  && actions.includes("localizedCount"));
check("迁移 0103 双份同名同内容",
  existsSync(join(root, "drizzle/0103_knowledge_locale.sql"))
  && read("drizzle/0103_knowledge_locale.sql")
    === read("migrations/0103_knowledge_locale.sql")
  && read("drizzle/0103_knowledge_locale.sql")
    .includes("ADD COLUMN locale"));
const app = read("client/src/App.tsx");
check("前端语言筛选/编辑/胶囊/帮助中心传语言",
  app.includes("KbLocaleSelect")
  && app.includes("知识适用语言筛选")
  && app.includes("只答该语言访客")
  && app.includes("api.searchHelpCenter({ query, category, locale })")
  && (app.match(/<HelpCenterPanel vt=\{vt\} locale=\{visitorLocale\}/g) ?? []).length === 2);
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v491-"));
const dataDir = join(work, "data");
const port = 49160 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => String(r.body?.error?.message
  ?? r.body?.error ?? JSON.stringify(r.body));
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: l.sessionToken, currentPassword: password,
      newPassword, confirmPassword: newPassword });
  }
  return l.sessionToken;
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit491!",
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
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.9.1", health?.version === "4.9.1",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit491!",
    "AdminPass491!") };
  await action("createAccount", { ...S,
    account: "agent491@example.com", name: "客服甲491",
    role: "agent", password: "AgentInit491!" });
  const A1 = { sessionToken: await loginAs("agent491@example.com",
    "AgentInit491!", "AgentPass491!") };

  const save = async (args) => dataOf(await action("saveKnowledge",
    { ...S, enabled: true, ...args })).id;
  const kEn = await save({
    question: "How long is shipping to Berlin491?",
    answer: "ENANSWER491: Shipping to Berlin takes 7 days.",
    category: "Shipping491", locale: "en" });
  const kZh = await save({
    question: "国内发货要多久",
    answer: "中文答案：国内发货需要三天。",
    category: "物流491", locale: "zh-CN" });
  const kAny = await save({
    question: "营业时间是几点",
    answer: "通用答案：每天九点到十八点。",
    category: "通用491" });
  const kInternal = await save({
    question: "内部底价491",
    answer: "内部口径491：底价八五折。",
    category: "内部491", visibility: "internal" });
  const list = async (args = {}) =>
    dataOf(await action("listKnowledge", { ...S, ...args }));
  const itemOf = async (id) =>
    (await list()).items.find((x) => x.id === id);

  check("新建分语言/通用默认落库",
    (await itemOf(kEn)).locale === "en"
    && (await itemOf(kZh)).locale === "zh-CN"
    && (await itemOf(kAny)).locale === ""
    && (await itemOf(kInternal)).locale === "");
  const onlyEn = await list({ locale: "en" });
  const onlyAny = await list({ locale: "any" });
  const summary = (await list()).usageSummary;
  check("按适用语言筛选与汇总计数",
    onlyEn.items.length === 1 && onlyEn.items[0].id === kEn
    && onlyAny.items.some((x) => x.id === kAny)
    && !onlyAny.items.some((x) => x.id === kEn)
    && summary.localizedCount === 2
    && summary.anyLocaleCount === 2,
    JSON.stringify({ e: onlyEn.total, a: onlyAny.total, summary }));

  // 旧客户端启停不带 locale 保留标注
  await action("saveKnowledge", { ...S, id: kEn,
    question: "How long is shipping to Berlin491?",
    answer: "ENANSWER491: Shipping to Berlin takes 7 days.",
    category: "Shipping491", enabled: false });
  const toggledOff = await itemOf(kEn);
  await action("saveKnowledge", { ...S, id: kEn,
    question: "How long is shipping to Berlin491?",
    answer: "ENANSWER491: Shipping to Berlin takes 7 days.",
    category: "Shipping491", enabled: true });
  check("旧客户端启停不冲掉适用语言",
    toggledOff.locale === "en" && toggledOff.enabled === false
    && (await itemOf(kEn)).locale === "en");

  // 普通客服无维护入口
  const agentSave = await action("saveKnowledge", { ...A1,
    question: "客服私自建491", answer: "x", category: "售前",
    enabled: true, locale: "en" });
  check("普通客服不能维护分语言条目", agentSave.status !== 200,
    String(agentSave.status));

  // 自助问答分语言
  const cur = dataOf(await action("getSettings", S)).settings;
  await action("saveSettings", { ...S,
    settings: { ...cur, helpCenterEnabled: true } });
  const helpZhEn = dataOf(await action("searchHelpCenter",
    { query: "Berlin491", locale: "zh-CN" }));
  const helpEnEn = dataOf(await action("searchHelpCenter",
    { query: "Berlin491", locale: "en" }));
  const helpEnZh = dataOf(await action("searchHelpCenter",
    { query: "国内发货要多久", locale: "en" }));
  const helpZhAny = dataOf(await action("searchHelpCenter",
    { query: "营业时间是几点", locale: "zh-CN" }));
  const helpEnAny = dataOf(await action("searchHelpCenter",
    { query: "营业时间是几点", locale: "en" }));
  check("自助问答只下发通用与访客语言条目",
    helpZhEn.articles.length === 0
    && helpEnEn.articles.some((x) => x.id === kEn)
    && helpEnZh.articles.length === 0
    && helpZhAny.articles.some((x) => x.id === kAny)
    && helpEnAny.articles.some((x) => x.id === kAny)
    && !helpZhEn.categories.some((c) => c.name === "Shipping491")
    && !helpEnZh.categories.some((c) => c.name === "物流491"),
    JSON.stringify({ a: helpZhEn.articles.length,
      b: helpEnEn.articles.length, c: helpEnZh.articles.length }));
  const viewCross = dataOf(await action("recordHelpCenterView",
    { id: kEn, locale: "zh-CN" }));
  const viewSame = dataOf(await action("recordHelpCenterView",
    { id: kEn, locale: "en" }));
  const fbCross = dataOf(await action("submitHelpCenterFeedback",
    { id: kEn, result: "resolved",
      visitorKey: "visitor491cross", locale: "zh-CN" }));
  const fbSame = dataOf(await action("submitHelpCenterFeedback",
    { id: kEn, result: "resolved",
      visitorKey: "visitor491same", locale: "en" }));
  check("展开计数/反馈跨语言不记、同语言照常",
    viewCross.counted === false && viewSame.counted === true
    && fbCross.recorded === false && fbSame.recorded === true
    && (await itemOf(kEn)).hits === 1);

  // 访客 AI 分语言
  const ask = async (name, locale, body) => {
    const vis = dataOf(await action("visitorStart",
      { visitorName: name, locale }));
    const send = dataOf(await action("visitorSend",
      { conversationId: vis.id, visitorToken: vis.visitorToken, body }));
    const detail = dataOf(await action("getConversation",
      { ...S, id: vis.id }));
    return { vis, send,
      text: JSON.stringify((detail.messages ?? []).map((m) => m.body)) };
  };
  const zhAskEn = await ask("中文访客491", "zh-CN",
    "How long is shipping to Berlin491?");
  const enAskEn = await ask("English491", "en",
    "How long is shipping to Berlin491?");
  const enAskZh = await ask("English491b", "en", "国内发货要多久");
  const zhAskAny = await ask("中文访客491b", "zh-CN", "营业时间是几点");
  check("访客 AI 跨语言不作答转人工、同语言与通用照常",
    zhAskEn.send.status === "waiting"
    && !zhAskEn.text.includes("ENANSWER491")
    && enAskEn.text.includes("ENANSWER491")
    && enAskZh.send.status === "waiting"
    && !enAskZh.text.includes("中文答案")
    && zhAskAny.text.includes("通用答案"),
    JSON.stringify({ a: zhAskEn.send.status,
      b: enAskEn.send.status, c: enAskZh.send.status }));

  // 客服建议认会话语言+通用（含仅内部通用）
  const suggestZhQ = dataOf(await action("suggestReply", { ...A1,
    conversationId: enAskEn.vis.id, draft: "国内发货要多久491" }));
  const suggestEnQ = dataOf(await action("suggestReply", { ...A1,
    conversationId: enAskEn.vis.id,
    draft: "How long is shipping to Berlin491?" }));
  const suggestInternal = dataOf(await action("suggestReply", { ...A1,
    conversationId: enAskEn.vis.id, draft: "内部底价491" }));
  check("客服建议不带其它语言答案、内部通用仍标注",
    !JSON.stringify(suggestZhQ.suggestions ?? [])
      .includes("中文答案")
    && JSON.stringify(suggestEnQ.suggestions ?? [])
      .includes("ENANSWER491")
    && JSON.stringify(suggestInternal.suggestions ?? [])
      .includes("仅内部"),
    JSON.stringify({ a: suggestZhQ.suggestions,
      b: suggestEnQ.suggestions }).slice(0, 300));

  // 全局搜索认全部并标注语言
  const search = dataOf(await action("searchAll", { ...A1,
    keyword: "Berlin491" }));
  check("全局搜索知识结果标注适用语言",
    (search.items ?? []).some((x) => x.kind === "knowledge"
      && x.id === kEn && x.meta.includes("英语")),
    JSON.stringify(search.items).slice(0, 300));

  // CSV 往返：导出含语言列；旧 CSV 无列覆盖保留；
  // 有列改语言；认不出语言计无效
  const exported = dataOf(await action("exportKnowledgeCsv", S));
  check("知识 CSV 导出适用语言列",
    exported.csv.includes("适用语言")
    && exported.csv.includes("Berlin491")
    && /,en,/.test(exported.csv)
    && exported.csv.includes("通用"),
    exported.csv.slice(0, 400));
  const oldCsv = "问题,分类,答案,启用状态\r\n"
    + "\"How long is shipping to Berlin491?\",Shipping491,"
    + "\"ENANSWER491: Shipping to Berlin takes 7 days.\",启用";
  await action("importKnowledgeCsv", { ...S, csv: oldCsv,
    mode: "overwrite", fileName: "旧格式491.csv" });
  const afterOldCsv = await itemOf(kEn);
  const jaCsv = "问题,分类,答案,启用状态,适用语言\r\n"
    + "\"How long is shipping to Berlin491?\",Shipping491,"
    + "\"ENANSWER491: Shipping to Berlin takes 7 days.\",启用,ja\r\n"
    + "\"坏语言491\",分类491,\"答案491\",启用,xx-YY";
  const jaImport = dataOf(await action("importKnowledgeCsv",
    { ...S, csv: jaCsv, mode: "overwrite", fileName: "改语言491.csv" }));
  const afterJaCsv = await itemOf(kEn);
  check("CSV 旧格式保留语言、有列覆盖、坏语言计无效",
    afterOldCsv.locale === "en"
    && afterJaCsv.locale === "ja"
    && jaImport.invalid === 1,
    JSON.stringify({ a: afterOldCsv.locale,
      b: afterJaCsv.locale, jaImport }));
  // 改回 en 供后续版本历史验证
  await action("saveKnowledge", { ...S, id: kEn,
    question: "How long is shipping to Berlin491?",
    answer: "ENANSWER491: Shipping to Berlin takes 7 days.",
    category: "Shipping491", enabled: true, locale: "en" });

  // 版本历史带语言、恢复认快照
  await action("saveKnowledge", { ...S, id: kEn,
    question: "How long is shipping to Berlin491?",
    answer: "ENANSWER491: Shipping to Berlin takes 7 days.",
    category: "Shipping491", enabled: true, locale: "fr" });
  const versions = dataOf(await action("listKnowledgeVersions",
    { ...S, knowledgeId: kEn }));
  const enVersion = (versions.items ?? []).find((v) => v.locale === "en");
  check("版本历史快照带适用语言",
    Boolean(enVersion)
    && versions.current?.locale === "fr",
    JSON.stringify(versions.items?.slice(0, 3)).slice(0, 300));
  if (enVersion) {
    await action("restoreKnowledgeVersion", { ...S,
      knowledgeId: kEn, versionId: enVersion.versionId });
  }
  check("恢复旧版认快照语言",
    (await itemOf(kEn)).locale === "en");

  // 未匹配：英文访客问题加为中文条目问法被拒；
  // 新建 FAQ 可标语言
  const enUnknown = await ask("English491c", "en",
    "Where is my parcel491xyz today?");
  const unmatched = dataOf(await action("listUnmatchedQuestions",
    { ...S, status: "pending", search: "parcel491xyz" }));
  const um = unmatched.items?.[0];
  check("英文未匹配问题入待处理", Boolean(um),
    JSON.stringify(unmatched).slice(0, 200));
  if (um) {
    const aliasCross = await action("resolveUnmatchedQuestion",
      { ...S, id: um.id, mode: "alias", knowledgeId: kZh });
    check("跨语言加问法被拒不假报已解决",
      aliasCross.status !== 200
      && errOf(aliasCross).includes("语言"),
      errOf(aliasCross));
    const created = dataOf(await action("resolveUnmatchedQuestion",
      { ...S, id: um.id, mode: "create",
        answer: "Your parcel491xyz arrives tomorrow.",
        category: "Shipping491", locale: "en" }));
    check("未匹配新建 FAQ 标适用语言",
      created.knowledgeId > 0
      && (await itemOf(created.knowledgeId)).locale === "en",
      JSON.stringify(created));
  }

  // FAQ 候选审核标语言（直插候选行）
  const db = new Database(join(dataDir, "juzhong.db"));
  const cand = db.query(`INSERT INTO faq_candidates
    (question, normalized, answer, category, source_type,
     source_conversation_ids, occurrences, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'local_rule', '[]', 1, 'pending', ?, ?)
    RETURNING id`).get("한국 배송491", "한국배송491",
    "한국 답변491", "배송491", Date.now(), Date.now());
  db.close();
  const reviewed = dataOf(await action("reviewFaqCandidate",
    { ...S, id: cand.id, decision: "approve", locale: "ko" }));
  check("FAQ 候选审核通过标适用语言",
    reviewed.knowledgeId > 0
    && (await itemOf(reviewed.knowledgeId)).locale === "ko",
    JSON.stringify(reviewed));

  // 文件导入带语言 + 整批撤销
  const fileImport = dataOf(await action("confirmKnowledgeFileImport",
    { ...S, fileName: "德语491.txt", items: [{
      question: "Versand nach München491?",
      answer: "DEANTWORT491: Drei Tage.",
      category: "Versand491", action: "import", locale: "de",
    }] }));
  const deItem = (await list({ locale: "de" })).items[0];
  check("文件导入条目标适用语言",
    fileImport.imported === 1 && deItem?.locale === "de",
    JSON.stringify({ fileImport, deItem }).slice(0, 300));
  const undone = dataOf(await action("undoKnowledgeImport",
    { ...S, importId: fileImport.importId }));
  check("导入整批撤销删分语言条目",
    undone.removed === 1
    && (await list({ locale: "de" })).items.length === 0,
    JSON.stringify(undone));

  // 模板标语言转正、清演示不删
  await action("loadStarter", S);
  const demoItem = (await list()).items.find((x) => x.isDemo);
  check("模板条目载入为演示通用",
    Boolean(demoItem) && demoItem.locale === "",
    JSON.stringify(demoItem).slice(0, 200));
  if (demoItem) {
    await action("saveKnowledge", { ...S, id: demoItem.id,
      question: demoItem.question, answer: demoItem.answer,
      category: demoItem.category, enabled: demoItem.enabled,
      locale: "es" });
    const adopted = await itemOf(demoItem.id);
    await action("clearDemo", S);
    const afterClear = await itemOf(demoItem.id);
    check("模板标语言转正且清演示保留",
      adopted.isDemo === false && adopted.locale === "es"
      && Boolean(afterClear) && afterClear.locale === "es",
      JSON.stringify({ adopted, afterClear }).slice(0, 300));
  }
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
