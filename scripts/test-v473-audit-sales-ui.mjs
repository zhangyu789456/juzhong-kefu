// v4.7.3 回归：会话结单小结（咨询分类与处理结果
// 结构化，统计页按类型复盘）。改前实测（v4.7.2 本地
// 服务）：setConversationWrapup/getWrapupStats 均
// 400 未知接口，会话详情无小结字段，stats 无分类
// 分布，设置无分类清单。现填写只经
// setConversationWrapup、分布只经 getWrapupStats、
// 分类清单只经设置 wrapupCategories。运行前先 build。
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
check("package.json 版本 4.7.3",
  JSON.parse(read("package.json")).version === "4.7.3");
check("update-core CURRENT_VERSION 4.7.3",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.7.3"'));
const site = read("website/index.html");
check("官网 v4.7.3 与 v4.7<em>.3</em> 且无旧版、含结单小结功能行",
  site.includes("v4.7.3") && site.includes("v4.7<em>.3</em>")
  && !site.includes("4.7.2") && site.includes("会话结单小结"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.7.3、迁移至 0087",
  readme.includes("当前版本：**v4.7.3**")
  && readme.includes("## v4.7.3 发布说明")
  && readme.includes("0087_conversation_wrapup.sql")
  && readme.includes("drizzle/0001–0087"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.7.3",
  actions.indexOf('version: "4.7.3"') > 0
  && actions.indexOf('version: "4.7.3"')
    < actions.indexOf('version: "4.7.2"'));
check("AGENTS.md v4.7.3 口径行",
  read("AGENTS.md").includes("（v4.7.3）：会话结单小结唯一口径"));
check("唯一口径接线（填写/统计/分类清单/重开清小结）",
  actions.includes("setConversationWrapup: defineAction")
  && actions.includes("getWrapupStats: defineAction")
  && actions.includes("normalizeWrapupCategories")
  && actions.includes("wrapupCategories: args.settings.wrapupCategories")
  && actions.includes('"wrapupCategories",')
  && actions.includes("wrapupCategories: s.wrapupCategories,")
  && actions.includes('wrapupCategory: "", wrapupOutcome: ""'));
check("级联接线（改名连带填写人/访客清字段）",
  actions.includes("db.update(schema.conversations).set({ wrapupBy: newName })")
  && actions.includes('conv.wrapupCategory = ""; conv.wrapupOutcome = "";'));
check("迁移 0087 双份一致且加四列与索引",
  existsSync(join(root, "drizzle/0087_conversation_wrapup.sql"))
  && existsSync(join(root, "migrations/0087_conversation_wrapup.sql"))
  && read("drizzle/0087_conversation_wrapup.sql")
    === read("migrations/0087_conversation_wrapup.sql")
  && read("drizzle/0087_conversation_wrapup.sql")
    .includes("ADD COLUMN wrapup_category")
  && read("drizzle/0087_conversation_wrapup.sql")
    .includes("idx_conv_wrapup_at"));
const runner = read("server/src/runner.ts");
check("runner 只读登记统计、审计登记填写、开放 API 带小结",
  runner.includes('"getWrapupStats"')
  && runner.includes('setConversationWrapup: "填写结单小结"')
  && runner.includes("wrapup_category AS wrapupCategory"));
const app = read("client/src/App.tsx");
check("前端资料区小结编辑/统计分布/设置分类维护",
  app.includes("api.setConversationWrapup")
  && app.includes("api.getWrapupStats")
  && app.includes("结单小结统计")
  && app.includes('aria-label="结单小结分类"'));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v473-"));
const dataDir = join(work, "data");
const port = 47360 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 300);
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword,
      confirmPassword: newPassword });
  }
  return l.sessionToken;
}
function dbAll(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { return db.query(sql).all(...params); } finally { db.close(); }
}
function dbRun(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { return db.query(sql).run(...params); } finally { db.close(); }
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit473!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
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
  check("/health 版本 4.7.3", health?.version === "4.7.3",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit473!",
    "AdminPass473!") };
  await action("createAccount", { ...S,
    account: "agent1-473@example.com", name: "客服甲473",
    role: "agent", password: "Agent1Init473!" });
  await action("createAccount", { ...S,
    account: "agent2-473@example.com", name: "客服乙473",
    role: "agent", password: "Agent2Init473!" });
  const A1 = { sessionToken: await loginAs("agent1-473@example.com",
    "Agent1Init473!", "Agent1Pass473!") };
  const A2 = { sessionToken: await loginAs("agent2-473@example.com",
    "Agent2Init473!", "Agent2Pass473!") };

  // A：默认分类清单与管理员维护（重名/空清单拒绝）
  const cur0 = dataOf(await action("getSettings", S)).settings;
  check("默认分类清单下发",
    Array.isArray(cur0.wrapupCategories)
    && cur0.wrapupCategories.includes("退款售后")
    && cur0.wrapupCategories.includes("其他"),
    JSON.stringify(cur0.wrapupCategories));
  const dupSave = await action("saveSettings", { ...S, settings: {
    ...cur0, wrapupCategories: ["退款售后", "退款售后"] } });
  check("分类重名保存拒绝", dupSave.status >= 400
    && errOf(dupSave).includes("重复"), errOf(dupSave));
  const emptySave = await action("saveSettings", { ...S, settings: {
    ...cur0, wrapupCategories: [] } });
  check("分类空清单保存拒绝", emptySave.status >= 400, errOf(emptySave));
  const cur1 = dataOf(await action("getSettings", S)).settings;
  const saveCats = await action("saveSettings", { ...S, settings: {
    ...cur1,
    wrapupCategories: ["退款售后", "订单物流", "VIP-退款", "其他"] } });
  const cur2 = dataOf(await action("getSettings", A1)).settings;
  check("管理员改分类清单、普通客服读到同一清单",
    saveCats.status === 200
    && JSON.stringify(cur2.wrapupCategories)
      === JSON.stringify(["退款售后", "订单物流", "VIP-退款", "其他"]),
    errOf(saveCats) + JSON.stringify(cur2.wrapupCategories));
  // 旧客户端不带分类保存保留原清单
  const { wrapupCategories: _drop, ...legacySettings } = cur2;
  const legacySave = await action("saveSettings",
    { ...S, settings: legacySettings });
  const cur3 = dataOf(await action("getSettings", S)).settings;
  check("旧客户端不带分类保存保留原清单",
    legacySave.status === 200
    && cur3.wrapupCategories.includes("VIP-退款"),
    errOf(legacySave) + JSON.stringify(cur3.wrapupCategories));

  // B：会话甲（客服甲接待）关闭后填小结与守卫
  const visA = dataOf(await action("visitorStart",
    { visitorName: "结单访客473甲", contact: "wrapa473@example.com" }));
  await action("agentSend", { ...A1, conversationId: visA.id,
    body: "您好，退款已为您提交473" });
  const earlyWrap = await action("setConversationWrapup",
    { ...A1, conversationId: visA.id,
      category: "退款售后", outcome: "已解决" });
  check("未结束会话填小结拒绝", earlyWrap.status >= 400
    && errOf(earlyWrap).includes("结束后"), errOf(earlyWrap));
  await action("updateConversation",
    { ...A1, id: visA.id, status: "closed" });
  const anonWrap = await action("setConversationWrapup",
    { conversationId: visA.id, category: "退款售后", outcome: "已解决" });
  const visitorWrap = await action("setConversationWrapup",
    { visitorToken: visA.visitorToken, conversationId: visA.id,
      category: "退款售后", outcome: "已解决" });
  check("未登录/访客令牌填小结一律拒绝",
    anonWrap.status >= 400 && visitorWrap.status >= 400,
    errOf(anonWrap) + errOf(visitorWrap));
  const otherWrap = await action("setConversationWrapup",
    { ...A2, conversationId: visA.id,
      category: "退款售后", outcome: "已解决" });
  check("非接待同事填他人小结拒绝", otherWrap.status >= 400
    && errOf(otherWrap).includes("接待客服或管理员"), errOf(otherWrap));
  const partialWrap = await action("setConversationWrapup",
    { ...A1, conversationId: visA.id, category: "退款售后", outcome: "" });
  const badCat = await action("setConversationWrapup",
    { ...A1, conversationId: visA.id,
      category: "不存在的分类473", outcome: "已解决" });
  const badOutcome = await action("setConversationWrapup",
    { ...A1, conversationId: visA.id,
      category: "退款售后", outcome: "差不多解决了" });
  check("只填一项/分类不在清单/结果非枚举一律拒绝且不落库",
    partialWrap.status >= 400 && badCat.status >= 400
    && badOutcome.status >= 400
    && dbAll("SELECT wrapup_category AS c FROM conversations WHERE id = ?",
      visA.id)[0]?.c === "",
    errOf(partialWrap) + errOf(badCat) + errOf(badOutcome));
  const wrapA = dataOf(await action("setConversationWrapup",
    { ...A1, conversationId: visA.id,
      category: "ｖｉｐ-退款", outcome: "已解决" }));
  check("全角异写法分类归一命中清单原文落库",
    wrapA.ok === true && wrapA.wrapupCategory === "VIP-退款"
    && wrapA.wrapupOutcome === "已解决"
    && wrapA.wrapupBy === "客服甲473" && Boolean(wrapA.wrapupAt)
    && wrapA.unchanged === false, JSON.stringify(wrapA));
  const wrapAgain = dataOf(await action("setConversationWrapup",
    { ...S, conversationId: visA.id,
      category: "VIP-退款", outcome: "已解决" }));
  check("同值重复提交幂等不改填写人",
    wrapAgain.unchanged === true && wrapAgain.wrapupBy === "客服甲473",
    JSON.stringify(wrapAgain));
  const detailAgent = dataOf(await action("getConversation",
    { ...A1, id: visA.id }));
  const detailVisitor = dataOf(await action("getConversation",
    { id: visA.id, visitorToken: visA.visitorToken }));
  check("客服详情见小结、访客模式清空小结字段",
    detailAgent.conversation?.wrapupCategory === "VIP-退款"
    && detailVisitor.conversation?.wrapupCategory === ""
    && detailVisitor.conversation?.wrapupOutcome === ""
    && detailVisitor.conversation?.wrapupBy === ""
    && detailVisitor.conversation?.wrapupAt === null,
    JSON.stringify(detailVisitor.conversation?.wrapupCategory));

  // C：无接待人会话公共池可填 + 未填会话 + 演示/已合并排除
  const visB = dataOf(await action("visitorStart",
    { visitorName: "结单访客473乙", contact: "wrapb473@example.com" }));
  await action("updateConversation",
    { ...S, id: visB.id, status: "closed" });
  dbRun("UPDATE conversations SET assignee = '' WHERE id = ?", visB.id);
  const wrapB = dataOf(await action("setConversationWrapup",
    { ...A2, conversationId: visB.id,
      category: "订单物流", outcome: "部分解决" }));
  check("无接待人已结束会话公共池全员可填",
    wrapB.ok === true && wrapB.wrapupBy === "客服乙473",
    JSON.stringify(wrapB));
  const visC = dataOf(await action("visitorStart",
    { visitorName: "结单访客473丙", contact: "wrapc473@example.com" }));
  await action("agentSend", { ...A1, conversationId: visC.id,
    body: "您好473" });
  await action("updateConversation",
    { ...A1, id: visC.id, status: "closed" });
  dbRun("INSERT INTO conversations (visitor_name, contact, channel,"
    + " status, is_demo, wrapup_category, wrapup_outcome,"
    + " created_at, updated_at) VALUES ('演示访客473',"
    + " 'demo473@example.com', '网站', 'closed', 1, '退款售后',"
    + " '已解决', ?, ?)", Date.now(), Date.now());
  const demoId = dbAll("SELECT id FROM conversations WHERE is_demo = 1")[0]?.id;
  const demoWrap = await action("setConversationWrapup",
    { ...S, conversationId: demoId,
      category: "退款售后", outcome: "已解决" });
  check("演示会话填小结拒绝", demoWrap.status >= 400
    && errOf(demoWrap).includes("演示"), errOf(demoWrap));
  dbRun("UPDATE conversations SET merged_into_id = ? WHERE id = ?",
    visA.id, visC.id);
  const mergedWrap = await action("setConversationWrapup",
    { ...S, conversationId: visC.id,
      category: "其他", outcome: "无效咨询" });
  check("已合并会话填小结拒绝并明示去向", mergedWrap.status >= 400
    && errOf(mergedWrap).includes("已合并"), errOf(mergedWrap));
  dbRun("UPDATE conversations SET merged_into_id = NULL WHERE id = ?",
    visC.id);

  // D：统计口径（团队/本人/覆盖率/解决率/分布）
  const statsAdmin = dataOf(await action("getWrapupStats",
    { ...S, range: "all" }));
  check("管理员团队统计（演示排除、未填明示）",
    statsAdmin.scope === "team" && statsAdmin.closedTotal === 3
    && statsAdmin.wrapped === 2 && statsAdmin.unwrapped === 1
    && statsAdmin.coverageRate === 66.7
    && statsAdmin.resolvedRate === 50
    && statsAdmin.byCategory.length === 2
    && statsAdmin.byOutcome.some(
      (r) => r.name === "已解决" && r.value === 1)
    && statsAdmin.byOutcome.some(
      (r) => r.name === "部分解决" && r.value === 1),
    JSON.stringify(statsAdmin));
  const statsMine = dataOf(await action("getWrapupStats",
    { ...A1, range: "all" }));
  check("普通客服只看自己接待（不下发团队总量）",
    statsMine.scope === "mine" && statsMine.closedTotal === 2
    && statsMine.wrapped === 1 && statsMine.resolvedRate === 100,
    JSON.stringify(statsMine));
  const anonStats = await action("getWrapupStats", { range: "all" });
  check("未登录读小结统计拒绝", anonStats.status >= 400,
    errOf(anonStats));

  // E：CSV 导出三列与关键词、开放 API 同步、审计
  const csv = dataOf(await action("exportConversationsCsv",
    { ...S, keyword: "VIP-退款" }));
  check("对话 CSV 带小结三列且关键词认分类",
    csv.csv.includes("咨询分类,处理结果,结单小结填写人")
    && csv.csv.includes("VIP-退款") && csv.csv.includes("客服甲473")
    && csv.count === 1, (csv.csv ?? "").slice(0, 400));
  const created = dataOf(await action("createApiKey", { ...S,
    name: "小结同步473", scopes: ["conversations:read"],
    expiresInDays: 30 }));
  const openRes = await fetch(
    `${base}/open-api/v1/conversations?status=closed&limit=50`,
    { headers: { "x-api-key": created.apiKey } });
  const openBody = await openRes.json().catch(() => ({}));
  const openA = (openBody.items ?? []).find((i) => i.id === visA.id);
  check("开放 API 会话同步带小结字段",
    openRes.status === 200 && openA?.wrapupCategory === "VIP-退款"
    && openA?.wrapupOutcome === "已解决"
    && openA?.wrapupBy === "客服甲473" && Boolean(openA?.wrapupAt),
    JSON.stringify(openA));
  const auditRows = dbAll("SELECT action, outcome, detail FROM audit_logs"
    + " WHERE action = 'setConversationWrapup'");
  check("填写小结进操作审计成功只记编号、不记已填分类结果",
    auditRows.filter((r) => r.outcome === "success").length >= 2
    && auditRows.filter((r) => r.outcome === "success")
      .every((r) => String(r.detail) === "")
    && auditRows.every((r) => !String(r.detail).includes("VIP-退款")),
    JSON.stringify(auditRows));

  // F：分类移出清单历史保留、改名连带、重开清小结、清空
  const cur4 = dataOf(await action("getSettings", S)).settings;
  await action("saveSettings", { ...S, settings: { ...cur4,
    wrapupCategories: ["退款售后", "订单物流", "其他"] } });
  const statsAfterRemove = dataOf(await action("getWrapupStats",
    { ...S, range: "all" }));
  const reselect = await action("setConversationWrapup",
    { ...A1, conversationId: visA.id,
      category: "VIP-退款", outcome: "部分解决" });
  check("分类移出清单后历史统计保留但不能再新选",
    statsAfterRemove.byCategory.some(
      (r) => r.name === "VIP-退款" && r.value === 1)
    && reselect.status >= 400,
    JSON.stringify(statsAfterRemove.byCategory) + errOf(reselect));
  const accounts = dataOf(await action("listAccounts", S));
  const acctA1 = (accounts.items ?? [])
    .find((a) => a.agentName === "客服甲473");
  await action("updateAccount", { ...S, id: acctA1.id,
    name: "客服甲473新", role: "agent",
    email: "agent1-473@example.com" });
  check("改名连带小结填写人",
    dbAll("SELECT wrapup_by AS b FROM conversations WHERE id = ?",
      visA.id)[0]?.b === "客服甲473新");
  await action("visitorSend", { conversationId: visA.id,
    visitorToken: visA.visitorToken, body: "我又来问一下473" });
  const reopened = dbAll("SELECT status, wrapup_category AS c,"
    + " wrapup_outcome AS o, wrapup_by AS b, wrapup_at AS at"
    + " FROM conversations WHERE id = ?", visA.id)[0];
  check("访客留言重开随旧评价清小结",
    reopened.status !== "closed" && reopened.c === ""
    && reopened.o === "" && reopened.b === "" && reopened.at === null,
    JSON.stringify(reopened));
  const clearWrap = dataOf(await action("setConversationWrapup",
    { ...A2, conversationId: visB.id, category: "", outcome: "" }));
  const statsCleared = dataOf(await action("getWrapupStats",
    { ...S, range: "all" }));
  check("清空小结后统计同步回退",
    clearWrap.ok === true && clearWrap.wrapupCategory === ""
    && statsCleared.wrapped === 0
    && statsCleared.resolvedRate === null,
    JSON.stringify(clearWrap) + JSON.stringify(statsCleared));
} catch (e) {
  failed++;
  console.log(`FAIL - 脚本异常 ${e instanceof Error ? e.stack : e}`);
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
