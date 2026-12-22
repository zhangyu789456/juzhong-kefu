// v4.7.8 回归：访客自助问答答案反馈（展开答案点
// 已解决/未解决，自助分流解决率可量化）。改前实测
// （v4.7.7 本地服务）：开启自助问答、访客搜到并
// 展开「退款多久到账」后调 submitHelpCenterFeedback
// 回 400 未知接口，知识列表无自助计数、使用汇总
// 无解决率。现反馈只经 submitHelpCenterFeedback
// 落 help_center_feedback（同访客同条目唯一、改
// 选更新、标识只存哈希），知识页/CSV/开放 API/
// 每日简报同步。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.7.8",
  JSON.parse(read("package.json")).version === "4.7.8");
check("update-core CURRENT_VERSION 4.7.8",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.7.8"'));
const site = read("website/index.html");
check("官网 v4.7.8 与 v4.7<em>.8</em> 且无旧版、含自助反馈功能行",
  site.includes("v4.7.8") && site.includes("v4.7<em>.8</em>")
  && !site.includes("4.7.7") && site.includes("自助问答答案反馈"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.7.8、迁移至 0092",
  readme.includes("当前版本：**v4.7.8**")
  && readme.includes("## v4.7.8 发布说明")
  && readme.includes("0092_help_center_feedback.sql")
  && readme.includes("drizzle/0001–0092"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.7.8",
  actions.indexOf('version: "4.7.8"') > 0
  && actions.indexOf('version: "4.7.8"')
    < actions.indexOf('version: "4.7.7"'));
check("AGENTS.md v4.7.8 口径行",
  read("AGENTS.md").includes("（v4.7.8）：访客自助问答答案反馈唯一口径"));
check("唯一口径接线（反馈动作/聚合/排序筛选/连带删除）",
  actions.includes("submitHelpCenterFeedback: defineAction")
  && actions.includes("help_center_feedback")
  && actions.includes("help_unresolved_desc")
  && actions.includes("helpResolutionRate")
  && actions.includes("cascadeKnowledgeRemoved"));
check("迁移 0092 双份一致且建反馈表与同访客唯一索引",
  existsSync(join(root, "drizzle/0092_help_center_feedback.sql"))
  && existsSync(join(root, "migrations/0092_help_center_feedback.sql"))
  && read("drizzle/0092_help_center_feedback.sql")
    === read("migrations/0092_help_center_feedback.sql")
  && read("drizzle/0092_help_center_feedback.sql")
    .includes("CREATE TABLE help_center_feedback")
  && read("drizzle/0092_help_center_feedback.sql")
    .includes("idx_help_center_feedback_one"));
const runner = read("server/src/runner.ts");
check("runner 反馈进访客敏感限流、开放 API 带 helpCenter",
  runner.includes('"submitHelpCenterFeedback"')
  && runner.includes("helpCenter: {"));
const app = read("client/src/App.tsx");
const i18n = read("client/src/i18n.tsx");
check("前端访客反馈按钮/知识页解决率与排序筛选、8 语言文案",
  app.includes("api.submitHelpCenterFeedback")
  && app.includes("help_unresolved_desc")
  && app.includes("自助问答已解决")
  && (i18n.match(/helpFeedbackQ:/g) ?? []).length === 9);
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v478-"));
const dataDir = join(work, "data");
const port = 47860 + Math.floor(Math.random() * 200);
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
  try { db.query(sql).run(...params); } finally { db.close(); }
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass478!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "ignore", "ignore"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) health = await r.json();
    } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.7.8", health?.version === "4.7.8",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestPass478!", "NewPass478!") };
  await action("createAccount", { ...S, account: "a478@example.com",
    name: "客服甲478", role: "agent", password: "AgentInit478!" });
  const A = { sessionToken: await loginAs(
    "a478@example.com", "AgentInit478!", "AgentPass478!") };
  const getSettings = async () =>
    dataOf(await action("getSettings", S)).settings;
  const savePatch = async (patch) => {
    const cur = await getSettings();
    return action("saveSettings", { ...S, settings: { ...cur, ...patch } });
  };
  const mkKb = async (question, extra = {}) => dataOf(await action(
    "saveKnowledge", { ...S, question, answer: `${question}的答案478`,
      category: "售后478", enabled: true, ...extra })).id;
  const k1 = await mkKb("退款多久到账478");
  const k2 = await mkKb("物流怎么查478");
  const kInternal = await mkKb("内部底价478", { visibility: "internal" });
  const kOff = await mkKb("停用问题478", { enabled: false });
  const kDemo = await mkKb("演示问题478");
  dbRun("UPDATE knowledge SET is_demo=1 WHERE id=?", kDemo);
  const fb = (id, result, visitorKey) =>
    action("submitHelpCenterFeedback", { id, result, visitorKey });
  const listKb = async (extra = {}) =>
    dataOf(await action("listKnowledge", { ...S, ...extra }));
  const rowOf = (list, id) => (list.items ?? []).find((x) => x.id === id);

  // A：未开启不记录、不泄露；无样本解决率回 null
  const offFb = dataOf(await fb(k1, "resolved", "visitor-478-a"));
  check("帮助中心未开启反馈回 recorded:false 不记录",
    offFb.recorded === false && offFb.result === "",
    JSON.stringify(offFb));
  let list = await listKb();
  check("无反馈样本解决率回 null 不拿 0 冒充、逐条计数为 0",
    list.usageSummary.helpResolved === 0
    && list.usageSummary.helpUnresolved === 0
    && list.usageSummary.helpResolutionRate === null
    && rowOf(list, k1)?.helpResolved === 0
    && rowOf(list, k1)?.helpFeedbackAt === null,
    JSON.stringify(list.usageSummary));

  // B：开启后正常反馈、幂等、改选、多访客
  await savePatch({ helpCenterEnabled: true });
  const r1 = dataOf(await fb(k1, "resolved", "visitor-478-a"));
  const r1again = dataOf(await fb(k1, "resolved", "visitor-478-a"));
  const r2 = dataOf(await fb(k1, "unresolved", "visitor-478-b"));
  const r3 = dataOf(await fb(k2, "unresolved", "visitor-478-a"));
  const r4 = dataOf(await fb(k2, "unresolved", "visitor-478-c"));
  check("开启后反馈记录成功且不下发计数",
    [r1, r1again, r2, r3, r4].every((r) => r.recorded === true)
    && !("helpResolved" in r1) && !("count" in r1),
    JSON.stringify([r1, r2]));
  list = await listKb();
  check("逐条计数与汇总解决率（已解决1/未解决3=25%）、重复提交不双计",
    rowOf(list, k1)?.helpResolved === 1
    && rowOf(list, k1)?.helpUnresolved === 1
    && Boolean(rowOf(list, k1)?.helpFeedbackAt)
    && rowOf(list, k2)?.helpUnresolved === 2
    && list.usageSummary.helpResolved === 1
    && list.usageSummary.helpUnresolved === 3
    && list.usageSummary.helpResolutionRate === 25,
    JSON.stringify(list.usageSummary));
  const change = dataOf(await fb(k1, "unresolved", "visitor-478-a"));
  list = await listKb();
  check("改选更新原行（已解决0/未解决4、解决率0%有样本）",
    change.recorded === true && change.result === "unresolved"
    && rowOf(list, k1)?.helpResolved === 0
    && rowOf(list, k1)?.helpUnresolved === 2
    && list.usageSummary.helpResolutionRate === 0,
    JSON.stringify(list.usageSummary));
  const hashRows = dbAll(
    "SELECT visitor_key_hash, result FROM help_center_feedback"
    + " WHERE knowledge_id=? ORDER BY id", k1);
  check("访客标识只存 SHA-256 哈希不存原文、同访客同条目一行",
    hashRows.length === 2
    && hashRows[0].visitor_key_hash === createHash("sha256")
      .update("help-center-feedback:visitor-478-a").digest("hex")
    && !JSON.stringify(hashRows).includes("visitor-478"),
    JSON.stringify(hashRows).slice(0, 200));

  // C：守卫——内部/停用/演示/不存在一律不记录不泄露
  const guards = [
    dataOf(await fb(kInternal, "resolved", "visitor-478-a")),
    dataOf(await fb(kOff, "resolved", "visitor-478-a")),
    dataOf(await fb(kDemo, "resolved", "visitor-478-a")),
    dataOf(await fb(999999, "resolved", "visitor-478-a")),
  ];
  check("仅内部/停用/演示/不存在条目反馈回 recorded:false 同文案",
    guards.every((g) => g.recorded === false && g.result === ""),
    JSON.stringify(guards));
  const badKey = await fb(k1, "resolved", "短");
  const badResult = await action("submitHelpCenterFeedback",
    { id: k1, result: "maybe", visitorKey: "visitor-478-a" });
  check("访客标识过短/结果非法拒绝",
    badKey.status >= 400 && badResult.status >= 400,
    `${errOf(badKey)} | ${errOf(badResult)}`);
  const agentList = await action("listKnowledge", A);
  check("普通客服不能看知识反馈计数（列表仅管理员）",
    agentList.status >= 400, errOf(agentList));

  // D：排序与筛选
  const sorted = await listKb({ sort: "help_unresolved_desc" });
  const unresolvedOnly = await listKb({ usage: "unresolved" });
  check("按自助未解决最多排序、只看有未解决反馈筛选",
    sorted.items[0]?.helpUnresolved >= 2
    && unresolvedOnly.items.length === 2
    && unresolvedOnly.items.every((x) => x.helpUnresolved > 0)
    && !unresolvedOnly.items.some((x) => x.id === kInternal),
    JSON.stringify(unresolvedOnly.items.map((x) => x.id)));

  // E：CSV 两列只供核对、导回不伪造反馈
  const csvOut = dataOf(await action("exportKnowledgeCsv", S));
  check("知识 CSV 带自助已解决/未解决两列与计数",
    csvOut.csv.includes("自助已解决,自助未解决")
    && csvOut.csv.includes("退款多久到账478"),
    csvOut.csv.slice(0, 200));
  const beforeRows = dbAll("SELECT COUNT(*) AS c FROM help_center_feedback")[0].c;
  const imp = await action("importKnowledgeCsv", { ...S,
    fileName: "v478.csv", csv: csvOut.csv, mode: "skip" });
  const afterRows = dbAll("SELECT COUNT(*) AS c FROM help_center_feedback")[0].c;
  check("整份导回不伪造反馈行（计数列导回不认）",
    imp.status === 200 && afterRows === beforeRows,
    `${errOf(imp)} rows ${beforeRows}->${afterRows}`);

  // F：开放 API 统计 + 每日简报（昨日反馈经改时刻构造）
  const created = dataOf(await action("createApiKey", { ...S,
    name: "报表478", scopes: ["stats:read"], expiresInDays: 30 }));
  const statsRes = await fetch(`${base}/open-api/v1/stats`,
    { headers: { "x-api-key": created.apiKey } });
  const stats = await statsRes.json().catch(() => ({}));
  check("开放 API 统计带 helpCenter 已解决/未解决/解决率",
    statsRes.status === 200 && stats.helpCenter?.resolved === 0
    && stats.helpCenter?.unresolved === 4
    && stats.helpCenter?.resolutionRate === 0,
    JSON.stringify(stats.helpCenter));
  dbRun("UPDATE help_center_feedback SET updated_at = updated_at - 86400000");
  const digestAdmin = dataOf(await action("previewReportDigest", S));
  const digestAgent = dataOf(await action("previewReportDigest", A));
  check("每日简报管理员带昨日自助反馈、普通客服不下发团队总量",
    digestAdmin.metrics?.helpUnresolved === 4
    && digestAdmin.metrics?.helpResolved === 0
    && String(digestAdmin.body).includes("昨日自助问答已解决 0 条、未解决 4 条")
    && digestAgent.metrics?.helpUnresolved === 0
    && !String(digestAgent.body).includes("自助问答"),
    JSON.stringify(digestAdmin.metrics));

  // G：改仅内部后历史反馈不进汇总；删条目连带删行
  await action("saveKnowledge", { ...S, id: k2,
    question: "物流怎么查478", answer: "物流怎么查478的答案478",
    category: "售后478", enabled: true, visibility: "internal" });
  list = await listKb();
  check("条目改仅内部后历史反馈不进汇总（未解决 4->2）",
    list.usageSummary.helpUnresolved === 2,
    JSON.stringify(list.usageSummary));
  await action("deleteKnowledge", { ...S, id: k1 });
  const leftRows = dbAll(
    "SELECT COUNT(*) AS c FROM help_center_feedback WHERE knowledge_id=?",
    k1)[0].c;
  list = await listKb();
  check("删条目连带删反馈行、汇总同步清零",
    leftRows === 0 && list.usageSummary.helpUnresolved === 0
    && list.usageSummary.helpResolutionRate === null,
    `left=${leftRows} ${JSON.stringify(list.usageSummary)}`);
} catch (e) {
  failed++;
  console.log(`FAIL - 脚本异常 ${e instanceof Error ? e.stack : e}`);
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
