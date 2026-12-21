// v4.6.1 回归：知识库内部可见性（内部口径只供客服
// 参考，不再被访客 AI 与自助问答泄露）。改前实测
// （v4.6.0 本地服务）：保存带 visibility=internal 的
// 条目该字段被静默丢弃、条目无可见范围字段，未登录
// 访客开启自助问答后搜到「内部口径：底价八五折」
// 原文、访客 AI 同样把原文发给访客。现公开/仅内部
// 两档，访客侧只经 knowledgePublicCond。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync } from "node:fs";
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
check("package.json 版本 4.6.1",
  JSON.parse(read("package.json")).version === "4.6.1");
check("update-core CURRENT_VERSION 4.6.1",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.6.1"'));
const site = read("website/index.html");
check("官网 v4.6.1 与 v4.6<em>.1</em> 且无旧版、含内部可见性说明",
  site.includes("v4.6.1") && site.includes("v4.6<em>.1</em>")
  && !site.includes("v4.6.0") && site.includes("知识库内部可见性"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.6.1、迁移至 0075",
  readme.includes("当前版本：**v4.6.1**")
  && readme.includes("## v4.6.1 发布说明")
  && readme.includes("0075_knowledge_visibility.sql")
  && readme.includes("drizzle/0001–0075"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.6.1",
  actions.indexOf('version: "4.6.1"') > 0
  && actions.indexOf('version: "4.6.1"')
    < actions.indexOf('version: "4.6.0"'));
check("AGENTS.md v4.6.1 口径行",
  read("AGENTS.md").includes("（v4.6.1）：知识库内部可见性唯一口径"));
check("唯一口径接线（knowledgePublicCond 访客三入口+客服标注）",
  actions.includes("function knowledgePublicCond")
  && (actions.match(/knowledgePublicCond\(\)/g) ?? []).length >= 3
  && actions.includes("内部知识：")
  && actions.includes("勿直接发给访客"));
check("迁移 0075 双份一致且重建版本触发器",
  existsSync(join(root, "drizzle/0075_knowledge_visibility.sql"))
  && existsSync(join(root, "migrations/0075_knowledge_visibility.sql"))
  && read("drizzle/0075_knowledge_visibility.sql")
    === read("migrations/0075_knowledge_visibility.sql")
  && read("drizzle/0075_knowledge_visibility.sql")
    .includes("ADD COLUMN visibility")
  && read("drizzle/0075_knowledge_visibility.sql")
    .includes("'visibility', OLD.visibility"));
const app = read("client/src/App.tsx");
check("前端可见范围选择+徽标+筛选+设置文案",
  app.includes('aria-label="知识可见范围"')
  && app.includes('aria-label="知识可见范围筛选"')
  && app.includes("仅内部（访客不可见）")
  && app.includes("把条目设为「仅内部」"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v461-"));
const dataDir = join(work, "data");
const port = 46150 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 240);
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
  }
  return l.sessionToken;
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass461!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.6.1", health?.version === "4.6.1", JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestPass461!", "NewPass461!") };
  await action("createAccount", { ...S, account: "a461@example.com",
    name: "客服甲461", role: "agent", password: "AgentInit461!" });
  const A = { sessionToken: await loginAs("a461@example.com", "AgentInit461!", "AgentPass461!") };

  const save = async (args) => dataOf(await action("saveKnowledge",
    { ...S, enabled: true, ...args })).id;
  const kPublic = await save({ question: "运费怎么算",
    answer: "公开答案PUBLIC461：满99元包邮。", category: "售前" });
  const kInternal = await save({ question: "大客户折扣底价",
    answer: "内部口径INTERNAL461：底价八五折，超过须主管审批。",
    category: "内部口径", visibility: "internal" });
  const list = async (args = {}) =>
    dataOf(await action("listKnowledge", { ...S, ...args }));
  const itemOf = async (id) => (await list()).items.find((x) => x.id === id);

  check("新建默认公开、显式仅内部落库",
    (await itemOf(kPublic)).visibility === "public"
    && (await itemOf(kInternal)).visibility === "internal");
  const onlyInternal = await list({ visibility: "internal" });
  const onlyPublic = await list({ visibility: "public" });
  check("按可见范围筛选",
    onlyInternal.items.every((x) => x.visibility === "internal")
    && onlyInternal.items.some((x) => x.id === kInternal)
    && onlyPublic.items.every((x) => x.visibility === "public")
    && onlyPublic.items.some((x) => x.id === kPublic));
  const summary = (await list()).usageSummary;
  check("使用汇总只认公开、internalCount 单列",
    summary.internalCount === 1 && summary.enabledCount === 1
    && summary.neverHitEnabled === 1, JSON.stringify(summary));

  // 权限：普通客服不能维护/查看知识库清单
  const agentList = await action("listKnowledge", { ...A });
  const agentSave = await action("saveKnowledge", { ...A,
    question: "客服私自建461", answer: "x", category: "售前",
    enabled: true, visibility: "internal" });
  check("普通客服无知识维护入口",
    agentList.status !== 200 && agentSave.status !== 200,
    `${agentList.status}/${agentSave.status}`);

  // 自助问答：内部不下发、不进分类、展开不计数
  const cur = dataOf(await action("getSettings", S)).settings;
  await action("saveSettings", { ...S, settings: { ...cur, helpCenterEnabled: true } });
  const helpInternal = dataOf(await action("searchHelpCenter",
    { query: "大客户折扣底价" }));
  const helpAll = dataOf(await action("searchHelpCenter", { query: "" }));
  check("自助问答搜不到仅内部条目且分类不泄露",
    helpInternal.articles.length === 0
    && !JSON.stringify(helpAll).includes("INTERNAL461")
    && !helpAll.categories.some((c) => c.name === "内部口径"),
    JSON.stringify(helpAll).slice(0, 300));
  const helpPublic = dataOf(await action("searchHelpCenter",
    { query: "运费怎么算" }));
  check("自助问答公开条目照常可搜",
    helpPublic.articles.some((x) => x.id === kPublic));
  const viewInternal = dataOf(await action("recordHelpCenterView",
    { id: kInternal }));
  const viewPublic = dataOf(await action("recordHelpCenterView",
    { id: kPublic }));
  check("展开计数内部 counted:false、公开照常计数",
    viewInternal.counted === false && viewPublic.counted === true
    && (await itemOf(kInternal)).hits === 0
    && (await itemOf(kPublic)).hits === 1);

  // 访客 AI：问内部问题不泄露原文、转人工、记未匹配
  const vis = dataOf(await action("visitorStart", { visitorName: "隔离访客461" }));
  const send = dataOf(await action("visitorSend", { conversationId: vis.id,
    visitorToken: vis.visitorToken, body: "大客户折扣底价" }));
  const detail = dataOf(await action("getConversation", { ...S, id: vis.id }));
  const visitorSeen = JSON.stringify(detail.messages ?? []);
  check("访客 AI 不泄露内部原文并转人工",
    send.status === "waiting"
    && !visitorSeen.includes("INTERNAL461")
    && !visitorSeen.includes("八五折"), visitorSeen.slice(0, 300));
  check("内部条目访客提问不计命中", (await itemOf(kInternal)).hits === 0);

  // 未匹配不能加为仅内部条目的问法
  const unmatched = dataOf(await action("listUnmatchedQuestions",
    { ...S, status: "pending", search: "大客户折扣底价" }));
  const um = unmatched.items?.[0];
  check("内部问题进未匹配待处理", Boolean(um), JSON.stringify(unmatched).slice(0, 200));
  if (um) {
    const aliasTry = await action("resolveUnmatchedQuestion", { ...S,
      id: um.id, mode: "alias", knowledgeId: kInternal });
    check("加为仅内部条目问法被拒并指明改法",
      aliasTry.status !== 200 && errOf(aliasTry).includes("仅内部"),
      errOf(aliasTry));
    await action("resolveUnmatchedQuestion", { ...S, id: um.id, mode: "ignore" });
  }

  // 客服 AI 建议可用内部条目但标注来源；全局搜索标注仅内部
  const suggest = dataOf(await action("suggestReply", { ...A,
    conversationId: vis.id, draft: "大客户折扣底价" }));
  check("客服建议含内部条目且标注勿直接发给访客",
    (suggest.suggestions ?? []).some((x) =>
      x.sourceRef.includes("内部知识") && x.sourceRef.includes("勿直接发给访客")),
    JSON.stringify(suggest).slice(0, 300));
  const search = dataOf(await action("searchAll", { ...A,
    keyword: "底价", kinds: ["knowledge"] }));
  check("工作台全局搜索内部条目标注仅内部",
    (search.items ?? []).some((x) => x.id === kInternal
      && x.meta.includes("仅内部")), JSON.stringify(search).slice(0, 300));

  // 旧客户端保存不带 visibility：保留原值不冲回公开
  await action("saveKnowledge", { ...S, id: kInternal,
    question: "大客户折扣底价", answer: "内部口径INTERNAL461：底价八五折，超过须主管审批。",
    category: "内部口径", enabled: false });
  const afterOldClient = await itemOf(kInternal);
  check("旧客户端启停不带 visibility 保留仅内部",
    afterOldClient.visibility === "internal" && afterOldClient.enabled === false);
  await action("saveKnowledge", { ...S, id: kInternal,
    question: "大客户折扣底价", answer: "内部口径INTERNAL461：底价八五折，超过须主管审批。",
    category: "内部口径", enabled: true, visibility: "internal" });

  // 版本历史：改范围留快照、恢复认快照、删后找回仍内部
  const kSwitch = await save({ question: "切换范围461",
    answer: "切换答案461", category: "售前" });
  await action("saveKnowledge", { ...S, id: kSwitch, question: "切换范围461",
    answer: "切换答案461", category: "售前", enabled: true,
    visibility: "internal" });
  const vers = dataOf(await action("listKnowledgeVersions",
    { ...S, knowledgeId: kSwitch }));
  check("可见范围变更进版本快照",
    vers.current?.visibility === "internal"
    && vers.items?.[0]?.visibility === "public",
    JSON.stringify(vers).slice(0, 300));
  await action("restoreKnowledgeVersion", { ...S, knowledgeId: kSwitch,
    versionId: vers.items[0].versionId });
  check("恢复旧版认快照可见范围",
    (await itemOf(kSwitch)).visibility === "public");
  await action("saveKnowledge", { ...S, id: kSwitch, question: "切换范围461",
    answer: "切换答案461", category: "售前", enabled: true,
    visibility: "internal" });
  await action("deleteKnowledge", { ...S, id: kSwitch });
  const deleted = dataOf(await action("listDeletedKnowledge", { ...S }));
  const delItem = deleted.items?.find((x) => x.knowledgeId === kSwitch);
  check("已删内部条目快照标仅内部", delItem?.visibility === "internal",
    JSON.stringify(deleted).slice(0, 300));
  await action("restoreKnowledgeVersion", { ...S, knowledgeId: kSwitch,
    versionId: delItem.versionId });
  check("找回已删内部条目仍为仅内部",
    (await itemOf(kSwitch)).visibility === "internal");
  await action("deleteKnowledge", { ...S, id: kSwitch });

  // CSV 往返：导出带可见范围列、整份导回跳过、未知写法 invalid、
  // 旧 CSV 无列覆盖保留原范围
  const exported = dataOf(await action("exportKnowledgeCsv", { ...S }));
  check("CSV 导出带可见范围列与仅内部值",
    exported.csv.includes("可见范围") && exported.csv.includes("仅内部")
    && exported.csv.includes("公开"));
  const reimport = dataOf(await action("importKnowledgeCsv", { ...S,
    fileName: "roundtrip461.csv", csv: exported.csv, mode: "overwrite" }));
  check("CSV 整份导回内容相同跳过不重复建",
    reimport.imported === 0 && reimport.overwritten === 0,
    JSON.stringify(reimport));
  const badCsv = "问题,分类,答案,可见范围\r\n"
    + "新内部问题461,内部口径,新内部答案461,仅内部\r\n"
    + "写法错误461,内部口径,不应导入461,绝密\r\n";
  const badImport = dataOf(await action("importKnowledgeCsv", { ...S,
    fileName: "bad461.csv", csv: badCsv, mode: "skip" }));
  const newInternal = (await list({ search: "新内部问题461" })).items[0];
  check("CSV 仅内部导入落库、未知写法计 invalid 不静默公开",
    badImport.imported === 1 && badImport.invalid === 1
    && newInternal?.visibility === "internal"
    && (await list({ search: "写法错误461" })).items.length === 0,
    JSON.stringify(badImport));
  const oldCsv = "问题,分类,答案,启用状态\r\n"
    + "大客户折扣底价,内部口径,内部口径INTERNAL461改：底价八五折，须主管审批。,启用\r\n";
  const oldImport = dataOf(await action("importKnowledgeCsv", { ...S,
    fileName: "old461.csv", csv: oldCsv, mode: "overwrite" }));
  check("旧 CSV 无可见范围列覆盖保留仅内部",
    oldImport.overwritten === 1
    && (await itemOf(kInternal)).visibility === "internal",
    JSON.stringify(oldImport));

  // 文件导入覆盖不改原范围；整批撤销认快照，人工改范围后撤销保留
  const fileImport = dataOf(await action("confirmKnowledgeFileImport", { ...S,
    fileName: "内部口径461.txt",
    items: [{ question: "大客户折扣底价", answer: "文件导入覆盖461",
      category: "内部口径", action: "overwrite", duplicateOfId: kInternal }] }));
  check("文件导入覆盖不改仅内部范围",
    fileImport.overwritten === 1
    && (await itemOf(kInternal)).visibility === "internal");
  const undo1 = dataOf(await action("undoKnowledgeImport", { ...S,
    importId: fileImport.importId }));
  const afterUndo = await itemOf(kInternal);
  check("导入整批撤销还原答案且范围仍仅内部",
    undo1.restored === 1 && afterUndo.visibility === "internal"
    && afterUndo.answer.includes("INTERNAL461改"),
    JSON.stringify(undo1));
  const fileImport2 = dataOf(await action("confirmKnowledgeFileImport", { ...S,
    fileName: "内部口径461b.txt",
    items: [{ question: "大客户折扣底价", answer: "文件导入覆盖461b",
      category: "内部口径", action: "overwrite", duplicateOfId: kInternal }] }));
  await action("saveKnowledge", { ...S, id: kInternal,
    question: "大客户折扣底价", answer: "文件导入覆盖461b",
    category: "内部口径", enabled: true, visibility: "public" });
  const undo2 = dataOf(await action("undoKnowledgeImport", { ...S,
    importId: fileImport2.importId }));
  check("撤销前人工改过可见范围保留现状计 keptEdited",
    undo2.keptEdited === 1
    && (await itemOf(kInternal)).visibility === "public",
    JSON.stringify(undo2));
  await action("saveKnowledge", { ...S, id: kInternal,
    question: "大客户折扣底价",
    answer: "内部口径INTERNAL461：底价八五折，超过须主管审批。",
    category: "内部口径", enabled: true, visibility: "internal" });

  // 长期未用/从未命中不误判内部条目
  const db = new Database(join(dataDir, "juzhong.db"));
  db.query("UPDATE knowledge SET created_at=? WHERE id=?")
    .run(Date.now() - 40 * 86400000, kInternal);
  db.close();
  const staleList = await list({ usage: "stale" });
  const neverList = await list({ usage: "never" });
  check("仅内部条目不进长期未用/从未命中筛选",
    !staleList.items.some((x) => x.id === kInternal)
    && !neverList.items.some((x) => x.id === kInternal)
    && (await itemOf(kInternal)).stale === false);

  // 审计：保存知识留痕且不带答案原文
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "saveKnowledge" }));
  check("保存知识进审计且不含内部答案原文",
    (audit.items ?? []).length > 0
    && !JSON.stringify(audit.items).includes("INTERNAL461"),
    JSON.stringify(audit).slice(0, 300));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
