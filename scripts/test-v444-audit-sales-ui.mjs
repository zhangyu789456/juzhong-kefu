// v4.4.4 回归：知识使用统计（哪条知识在分流、哪条长期
// 没人用）。改前实测（v4.4.3 本地服务）：开启自助问答后
// 访客搜到条目、recordHelpCenterView 400 未知接口、命中
// 仍为 0，listKnowledge 无 lastHitAt/usageSummary、传
// sort=hits_desc 被静默忽略仍按更新时间排。现访客 AI
// 作答命中与自助问答展开查看统一计数并记最近命中，
// 知识库可按命中排序、筛从未命中/长期未用并看汇总。
// 运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { mkdtempSync } from "node:fs";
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
check("package.json 版本 4.4.4", JSON.parse(read("package.json")).version === "4.4.4");
check("update-core CURRENT_VERSION 4.4.4",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.4.4"'));
const site = read("website/index.html");
check("官网 v4.4.4 与 v4.4<em>.4</em> 且无旧版、含知识使用统计说明",
  site.includes("v4.4.4") && site.includes("v4.4<em>.4</em>")
  && !site.includes("v4.4.3") && site.includes("知识使用统计"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.4.4、迁移至 0060",
  readme.includes("当前版本：**v4.4.4**")
  && readme.includes("## v4.4.4 发布说明")
  && readme.includes("drizzle/0001–0060"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.4.4",
  actions.indexOf('version: "4.4.4"') > 0
  && actions.indexOf('version: "4.4.4"') < actions.indexOf('version: "4.4.3"'));
check("AGENTS.md v4.4.4 口径行",
  read("AGENTS.md").includes("（v4.4.4）：知识使用统计唯一口径"));
check("统一计数助手与自助计数动作接线",
  actions.includes("async function recordKnowledgeHit")
  && actions.includes("recordHelpCenterView: defineAction")
  && (actions.match(/recordKnowledgeHit\(ctx,/g) ?? []).length >= 3);
check("迁移 0060 双份同步",
  existsSync(join(root, "drizzle/0060_knowledge_last_hit.sql"))
  && existsSync(join(root, "migrations/0060_knowledge_last_hit.sql"))
  && read("drizzle/0060_knowledge_last_hit.sql")
    === read("migrations/0060_knowledge_last_hit.sql"));
const runner = read("server/src/runner.ts");
check("runner 自助计数进敏感限流、不进只读",
  runner.includes('"recordHelpCenterView"')
  && !/READ_ONLY[\s\S]{0,3000}recordHelpCenterView/.test(
    runner.slice(runner.indexOf("const READ_ONLY"),
      runner.indexOf("const READ_ONLY") + 3000)));
const app = read("client/src/App.tsx");
check("前端展开上报+汇总排序筛选+最近命中标记",
  app.includes("api.recordHelpCenterView")
  && app.includes('aria-label="知识使用统计"')
  && app.includes('aria-label="知识排序"')
  && app.includes("长期未用（30 天未命中）"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v444-"));
const port = 44444 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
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
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass444!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.4.4", health?.version === "4.4.4", JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestPass444!", "NewPass444!") };
  await action("createAccount", { ...S, account: "a444@example.com",
    name: "客服甲444", role: "agent", password: "AgentInit444!" });
  const A = { sessionToken: await loginAs("a444@example.com", "AgentInit444!", "AgentPass444!") };

  const save = async (question, extra = {}) => dataOf(await action("saveKnowledge",
    { ...S, question, answer: `${question}的答案444`, category: "统计444",
      enabled: true, ...extra })).id;
  const kHot = await save("退款多久到账444");
  const kNever = await save("全新问题444");
  const kStaleOld = await save("老问题没人问444");
  const kStaleHit = await save("曾经热门444");
  const kLegacy = await save("历史命中444");
  const kDisabled = await save("停用问题444", { enabled: false });
  const kExpired = await save("过期活动444",
    { expiresAt: new Date(Date.now() - 86400000).toISOString() });
  const kDemo = await save("演示问题444");
  const day = 86400000, now = Date.now();
  const db = new Database(join(work, "data", "juzhong.db"));
  db.query("UPDATE knowledge SET created_at=? WHERE id IN (?,?,?,?)")
    .run(now - 40 * day, kStaleOld, kLegacy, kDisabled, kExpired);
  db.query("UPDATE knowledge SET hits=5, last_hit_at=? WHERE id=?")
    .run(now - 40 * day, kStaleHit);
  db.query("UPDATE knowledge SET hits=7 WHERE id=?").run(kLegacy);
  db.query("UPDATE knowledge SET is_demo=1, hits=99, last_hit_at=? WHERE id=?")
    .run(now, kDemo);
  db.close();

  const list = async (args = {}) =>
    dataOf(await action("listKnowledge", { ...S, search: "444", ...args }));
  const itemOf = async (id) => (await list()).items.find((x) => x.id === id);

  // 自助问答未开启：不计数、不泄露
  const offView = dataOf(await action("recordHelpCenterView", { id: kHot }));
  check("帮助中心未开启展开不计数",
    offView.counted === false && (await itemOf(kHot)).hits === 0);
  const cur = dataOf(await action("getSettings", S)).settings;
  await action("saveSettings", { ...S, settings: { ...cur, helpCenterEnabled: true } });

  // 搜索曝光不计数，展开才计数
  await action("searchHelpCenter", { query: "退款多久到账444" });
  check("自助搜索曝光不计数", (await itemOf(kHot)).hits === 0);
  const v1 = dataOf(await action("recordHelpCenterView", { id: kHot }));
  const v2 = dataOf(await action("recordHelpCenterView", { id: kHot }));
  const hotAfterView = await itemOf(kHot);
  check("自助展开计数且写最近命中、不下发命中数",
    v1.counted === true && v2.counted === true
    && !("hits" in v1) && hotAfterView.hits === 2
    && Math.abs(Date.now() - Date.parse(hotAfterView.lastHitAt)) < 60000,
    JSON.stringify(hotAfterView));

  // 不可见条目不计数不泄露（停用/过期/演示/不存在同回 false）
  for (const [label, id] of [["停用", kDisabled], ["过期", kExpired],
      ["演示", kDemo], ["不存在", 999999]]) {
    const r = dataOf(await action("recordHelpCenterView", { id }));
    check(`自助计数${label}条目 counted:false`, r.counted === false);
  }
  check("演示命中未被自助计数改动", (await itemOf(kDemo)).hits === 99);

  // 访客 AI 作答命中同口径计数；客服建议回复不计数
  const vis = dataOf(await action("visitorStart", { visitorName: "统计访客444" }));
  await action("visitorSend", { conversationId: vis.id,
    visitorToken: vis.visitorToken, body: "退款多久到账444" });
  check("访客 AI 作答命中计数到 3", (await itemOf(kHot)).hits === 3);
  await action("suggestReply", { ...S, conversationId: vis.id,
    draft: "退款多久到账444" });
  check("客服建议回复不计数防虚高", (await itemOf(kHot)).hits === 3);

  // 命中递增不刷知识版本快照
  const versBefore = dataOf(await action("listKnowledgeVersions",
    { ...S, knowledgeId: kHot }));
  await action("recordHelpCenterView", { id: kHot });
  const versAfter = dataOf(await action("listKnowledgeVersions",
    { ...S, knowledgeId: kHot }));
  check("命中递增不产生版本快照",
    (versAfter.items ?? versAfter.versions ?? []).length
      === (versBefore.items ?? versBefore.versions ?? []).length
    && (await itemOf(kHot)).hits === 4);

  // 长期未用判定：老未命中/久未命中判 stale，历史命中/
  // 停用/过期/全新不判
  const all = await list();
  const byId = Object.fromEntries(all.items.map((x) => [x.id, x]));
  check("长期未用判定口径",
    byId[kStaleOld].stale === true && byId[kStaleHit].stale === true
    && byId[kLegacy].stale === false && byId[kDisabled].stale === false
    && byId[kExpired].stale === false && byId[kNever].stale === false
    && byId[kHot].stale === false, JSON.stringify(all.items.map(
      (x) => [x.id, x.hits, x.stale])));
  check("历史命中 lastHitAt 为空不冒充从未命中",
    byId[kLegacy].hits === 7 && byId[kLegacy].lastHitAt === null);

  // 汇总：非演示口径（演示 99 不进），启用 6（热/新/老/
  // 曾热/历史/过期），总命中 4+5+7=16，从未命中启用
  // 3（新/老/过期），长期未用 2，近30天有命中 1（热）
  check("使用汇总非演示口径",
    all.usageSummary?.totalHits === 16
    && all.usageSummary?.enabledCount === 6
    && all.usageSummary?.neverHitEnabled === 3
    && all.usageSummary?.staleEnabled === 2
    && all.usageSummary?.hitLast30dEnabled === 1,
    JSON.stringify(all.usageSummary));

  // 排序：命中最多（历史7>曾热5>热4）、命中最少、长期未用优先
  const descIds = (await list({ sort: "hits_desc" })).items
    .filter((x) => !x.isDemo).map((x) => x.id);
  check("按命中最多排序", descIds[0] === kLegacy && descIds[1] === kStaleHit
    && descIds[2] === kHot, descIds.join(","));
  const ascIds = (await list({ sort: "hits_asc" })).items
    .filter((x) => !x.isDemo).map((x) => x.id);
  check("按命中最少排序", ascIds[ascIds.length - 1] === kLegacy, ascIds.join(","));
  const staleFirst = (await list({ sort: "stale_first" })).items
    .filter((x) => !x.isDemo);
  check("长期未用优先排序（最久未用在前）",
    staleFirst[0].stale === true, staleFirst.map((x) => x.id).join(","));

  // 使用筛选
  const staleList = (await list({ usage: "stale" })).items.map((x) => x.id);
  check("筛长期未用只回两条",
    staleList.length === 2 && staleList.includes(kStaleOld)
    && staleList.includes(kStaleHit), staleList.join(","));
  const neverList = (await list({ usage: "never" })).items.map((x) => x.id);
  check("筛从未命中不含演示/历史命中",
    neverList.includes(kNever) && neverList.includes(kStaleOld)
    && !neverList.includes(kDemo) && !neverList.includes(kLegacy),
    neverList.join(","));

  // 权限：普通客服不能看知识使用统计（listKnowledge 仅管理员）
  const agentList = await action("listKnowledge", { ...A, search: "444" });
  check("普通客服无知识统计入口", agentList.status !== 200,
    JSON.stringify(agentList.body).slice(0, 120));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
