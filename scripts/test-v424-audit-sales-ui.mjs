// v4.2.4 回归：知识条目有效期。
// 改前实测（v4.2.3 本地服务）：保存带过去有效期的活动知识
// 被静默丢弃、回读无 expiresAt 字段，访客问活动优惠 AI 照
// 答已结束活动的旧答案。现到期条目访客 AI 与客服建议回复
// 都不再检索、列表标已过期，CSV 往返带有效期。运行前先 build。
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
check("package.json 版本 4.2.4", JSON.parse(read("package.json")).version === "4.2.4");
check("update-core CURRENT_VERSION 4.2.4",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.2.4"'));
const site = read("website/index.html");
check("官网 v4.2.4 与 v4.2<em>.4</em> 且无旧版",
  site.includes("v4.2.4") && site.includes("v4.2<em>.4</em>") && !site.includes("4.2.3"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.2.4、迁移至 0050",
  readme.includes("当前版本：**v4.2.4**") && readme.includes("## v4.2.4 发布说明")
  && readme.includes("drizzle/0001–0050"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.2.4",
  actions.indexOf('version: "4.2.4"') > 0
  && actions.indexOf('version: "4.2.4"') < actions.indexOf('version: "4.2.3"'));
check("AGENTS.md v4.2.4 口径行",
  read("AGENTS.md").includes("（v4.2.4）：知识条目有效期唯一口径"));
check("迁移 0050 双份一致",
  read("drizzle/0050_knowledge_expiry.sql") === read("migrations/0050_knowledge_expiry.sql")
  && read("drizzle/0050_knowledge_expiry.sql").includes("ALTER TABLE knowledge ADD COLUMN expires_at"));
check("两检索入口共用 knowledgeLiveCond",
  (actions.match(/knowledgeLiveCond\(\)/g) ?? []).length >= 2
  && actions.includes("function knowledgeLiveCond"));
const app = read("client/src/App.tsx");
check("前端有效期编辑+过期徽标",
  app.includes("知识有效期至") && app.includes("已过期（AI 不再作答）")
  && app.includes("有效期至 {k.expiresAt.slice(0, 10)}"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v424-"));
const port = 42470 + Math.floor(Math.random() * 20);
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
      INITIAL_ADMIN_PASSWORD: "TestPass424!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.2.4", health?.version === "4.2.4", JSON.stringify(health));
  const login = dataOf(await action("login",
    { account: "admin", password: "TestPass424!" }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass424!", newPassword: "NewPass424!",
      confirmPassword: "NewPass424!" });
  }
  const S = { sessionToken: login.sessionToken };
  const kbItem = async (q) => dataOf(await action("listKnowledge",
    { ...S, search: q })).items?.[0];

  // A：已过期活动知识保存回读、AI 不再作答（改前照答旧优惠）
  const past = "2020-01-01T00:00:00.000Z";
  const saveA = dataOf(await action("saveKnowledge", { ...S,
    question: "双十一活动优惠券怎么领424",
    answer: "双十一活动满100减50旧答案424", category: "活动",
    enabled: true, expiresAt: past }));
  const itemA = await kbItem("双十一活动优惠券怎么领424");
  check("过期有效期保存回读且标 expired（改前被静默丢弃）",
    saveA.id > 0 && itemA?.expiresAt === past && itemA?.expired === true,
    JSON.stringify(itemA));
  const vA = dataOf(await action("visitorStart", { visitorName: "过期访客424" }));
  const sendA = dataOf(await action("visitorSend", {
    conversationId: vA.id, visitorToken: vA.visitorToken,
    body: "双十一活动优惠券怎么领424" }));
  const convA = dataOf(await action("getConversation", { ...S, id: vA.id }));
  const bodiesA = (convA.messages ?? []).map((m) => m.body).join("\n");
  check("过期知识 AI 不作答旧优惠、转人工",
    !bodiesA.includes("满100减50旧答案424") && sendA.status === "waiting",
    `${sendA.status} ${bodiesA}`);
  check("过期条目命中数不涨", (await kbItem("双十一活动优惠券怎么领424"))?.hits === 0);

  // B：未过期知识照常作答；建议回复不带过期答案
  const future = new Date(Date.now() + 30 * 86400000).toISOString();
  await action("saveKnowledge", { ...S,
    question: "春节营业时间安排424", answer: "春节期间正常营业424",
    category: "营业", enabled: true, expiresAt: future });
  const itemB = await kbItem("春节营业时间安排424");
  check("未过期条目 expired=false 且带有效期",
    itemB?.expired === false && itemB?.expiresAt === future, JSON.stringify(itemB));
  const vB = dataOf(await action("visitorStart", { visitorName: "营业访客424" }));
  await action("visitorSend", { conversationId: vB.id,
    visitorToken: vB.visitorToken, body: "春节营业时间安排424" });
  const convB = dataOf(await action("getConversation", { ...S, id: vB.id }));
  check("未过期知识 AI 照常作答",
    (convB.messages ?? []).some((m) => m.body.includes("春节期间正常营业424")),
    JSON.stringify(convB.messages?.map((m) => m.body)));
  const sug = dataOf(await action("suggestReply",
    { ...S, conversationId: vA.id, draft: "双十一活动优惠券怎么领424" }));
  check("客服建议回复不带过期活动答案",
    !(sug.suggestions ?? []).some((s) => s.text.includes("满100减50")),
    JSON.stringify(sug));

  // C：旧客户端不带 expiresAt 保存/启停保留；格式错拒绝；清空改长期
  await action("saveKnowledge", { ...S, id: itemA.id,
    question: itemA.question, answer: itemA.answer,
    category: itemA.category, enabled: false });
  const itemC1 = await kbItem("双十一活动优惠券怎么领424");
  check("旧客户端不带有效期保存保留原值",
    itemC1?.expiresAt === past && itemC1?.enabled === false, JSON.stringify(itemC1));
  const bad = await action("saveKnowledge", { ...S,
    question: "坏日期问题424", answer: "x", category: "活动",
    enabled: true, expiresAt: "不是日期" });
  check("有效期格式不对保存被拒",
    bad.status !== 200 && JSON.stringify(bad.body).includes("有效期格式不对"),
    JSON.stringify(bad.body).slice(0, 200));

  // D：CSV 导出带有效期列；旧 CSV 无列覆盖保留；有列空改长期；坏日期计无效
  const exp = dataOf(await action("exportKnowledgeCsv", { ...S }));
  check("CSV 导出含有效期列与到期时刻",
    exp.csv.includes("启用状态,有效期") && exp.csv.includes(past),
    exp.csv.slice(0, 300));
  const oldCsv = "问题,分类,答案,启用状态\r\n"
    + '"双十一活动优惠券怎么领424","活动","双十一活动满100减50旧答案424","启用"';
  const imp1 = dataOf(await action("importKnowledgeCsv",
    { ...S, csv: oldCsv, mode: "overwrite" }));
  const itemD1 = await kbItem("双十一活动优惠券怎么领424");
  check("旧 CSV 无有效期列覆盖导入保留原有效期",
    imp1.overwritten === 1 && itemD1?.expiresAt === past,
    `${JSON.stringify(imp1)} ${JSON.stringify(itemD1)}`);
  const clearCsv = "问题,分类,答案,启用状态,有效期\r\n"
    + '"双十一活动优惠券怎么领424","活动","双十一活动满100减50旧答案424","启用",""';
  await action("importKnowledgeCsv", { ...S, csv: clearCsv, mode: "overwrite" });
  const itemD2 = await kbItem("双十一活动优惠券怎么领424");
  check("CSV 有效期列为空覆盖改长期",
    itemD2?.expiresAt === null && itemD2?.expired === false, JSON.stringify(itemD2));
  const badCsv = "问题,分类,答案,启用状态,有效期\r\n"
    + '"坏日期导入424","活动","答案424","启用","昨天"\r\n'
    + '"好日期导入424","活动","答案424","启用","2999-01-01"';
  const impBad = dataOf(await action("importKnowledgeCsv",
    { ...S, csv: badCsv, mode: "skip" }));
  check("CSV 有效期认不出计无效不静默当长期",
    impBad.invalid === 1 && impBad.imported === 1, JSON.stringify(impBad));

  // E：未匹配问题不能加为已过期条目问法（先把活动条目改回过期）
  await action("saveKnowledge", { ...S, id: itemA.id,
    question: itemA.question, answer: itemA.answer,
    category: itemA.category, enabled: true, expiresAt: past });
  const unmatched = dataOf(await action("listUnmatchedQuestions",
    { ...S, status: "pending", search: "双十一" }));
  const row = (unmatched.items ?? [])[0];
  check("过期未命中问题进未匹配待处理", Boolean(row), JSON.stringify(unmatched).slice(0, 300));
  if (row) {
    const res = await action("resolveUnmatchedQuestion", { ...S,
      id: row.id, mode: "alias", knowledgeId: itemA.id,
      question: "双十一优惠券领取424" });
    check("加为已过期条目问法被拒不假报已解决",
      res.status !== 200 && JSON.stringify(res.body).includes("已过期"),
      JSON.stringify(res.body).slice(0, 300));
  }

  // F：清空有效期改长期后 AI 恢复作答
  await action("saveKnowledge", { ...S, id: itemA.id,
    question: itemA.question, answer: itemA.answer,
    category: itemA.category, enabled: true, expiresAt: null });
  const vF = dataOf(await action("visitorStart", { visitorName: "恢复访客424" }));
  await action("visitorSend", { conversationId: vF.id,
    visitorToken: vF.visitorToken, body: "双十一活动优惠券怎么领424" });
  const convF = dataOf(await action("getConversation", { ...S, id: vF.id }));
  check("改长期后 AI 恢复作答",
    (convF.messages ?? []).some((m) => m.body.includes("满100减50旧答案424")),
    JSON.stringify(convF.messages?.map((m) => m.body)));
} finally {
  proc?.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
