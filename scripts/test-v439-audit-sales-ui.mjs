// v4.3.9 回归：访客自助问答（帮助中心，知识库先自助后聊天）。
// 改前实测（v4.3.8 本地服务）：建启用知识后调
// searchHelpCenter 回 400 未知接口、getVisitorConfig 无
// helpCenterEnabled、设置无此字段，简单问题也必须开会话。
// 现管理员开启后未登录访客可按分类/关键词搜启用且未过期、
// 非演示知识自助看答案，默认关闭不突然公开存量知识。
// 运行前先 build。
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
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
check("package.json 版本 4.3.9", JSON.parse(read("package.json")).version === "4.3.9");
check("update-core CURRENT_VERSION 4.3.9",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.3.9"'));
const site = read("website/index.html");
check("官网 v4.3.9 与 v4.3<em>.9</em> 且无旧版、含自助问答说明",
  site.includes("v4.3.9") && site.includes("v4.3<em>.9</em>")
  && !site.includes("v4.3.8") && site.includes("访客自助问答（帮助中心）"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.3.9、无迁移至 0056",
  readme.includes("当前版本：**v4.3.9**")
  && readme.includes("## v4.3.9 发布说明")
  && readme.includes("drizzle/0001–0056"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.3.9",
  actions.indexOf('version: "4.3.9"') > 0
  && actions.indexOf('version: "4.3.9"') < actions.indexOf('version: "4.3.8"'));
check("AGENTS.md v4.3.9 口径行",
  read("AGENTS.md").includes("（v4.3.9）：访客自助问答唯一口径"));
check("无新迁移（0057 不存在、0056 双份在）",
  !existsSync(join(root, "drizzle/0057_help_center.sql"))
  && existsSync(join(root, "drizzle/0056_two_factor_totp.sql"))
  && existsSync(join(root, "migrations/0056_two_factor_totp.sql")));
check("服务端接口与唯一口径（knowledgeLiveCond+非演示）",
  actions.includes("searchHelpCenter: defineAction")
  && actions.includes("helpCenterEnabled: z.boolean().default(false)")
  && actions.includes("eq(schema.knowledge.isDemo, 0)"));
const runner = read("server/src/runner.ts");
check("runner 只读登记 + visitor-sensitive 限流",
  (runner.match(/"searchHelpCenter"/g) ?? []).length >= 2);
const app = read("client/src/App.tsx");
check("前端面板双入口+设置开关",
  app.includes("function HelpCenterPanel")
  && app.includes("cfg?.helpCenterEnabled")
  && app.includes("settings.helpCenterEnabled")
  && app.includes("访客自助问答（帮助中心，默认关闭）"));
check("访客文案 8 种语言 helpCenter",
  (read("client/src/i18n.tsx").match(/helpCenter: "/g) ?? []).length === 8);
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v439-"));
const port = 44139 + Math.floor(Math.random() * 400);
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
      INITIAL_ADMIN_PASSWORD: "TestPass439!",
      // 本脚本 1 分钟内多次搜索，放宽敏感限流桶（生产默认
      // 30/分/IP 不变，限流接线静态断言覆盖）
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.3.9", health?.version === "4.3.9", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass439!", "NewPass439!");
  const S = { sessionToken: admin };
  const getSettings = async (tok = S) =>
    dataOf(await action("getSettings", tok)).settings;
  const savePatch = async (patch, tok = S) => {
    const cur = await getSettings(tok);
    return action("saveSettings", { ...tok, settings: { ...cur, ...patch } });
  };

  // 夹具知识：启用 3 / 停用 1 / 过期 1 / 演示 1
  const k1 = dataOf(await action("saveKnowledge", { ...S,
    question: "退款多久到账439", answer: "审核通过后3个工作日到账439",
    category: "售后439", enabled: true, aliases: ["退钱啥时候来439"] })).id;
  const k2 = dataOf(await action("saveKnowledge", { ...S,
    question: "物流怎么查439", answer: "在订单页看物流轨迹439",
    category: "售后439", enabled: true })).id;
  await action("saveKnowledge", { ...S,
    question: "发票怎么开439", answer: "订单完成后自助开票439",
    category: "财务439", enabled: true });
  await action("saveKnowledge", { ...S,
    question: "停用问题439", answer: "停用答案439",
    category: "售后439", enabled: false });
  await action("saveKnowledge", { ...S,
    question: "过期活动439", answer: "过期优惠439",
    category: "活动439", enabled: true,
    expiresAt: new Date(Date.now() - 86400000).toISOString() });
  const kDemo = dataOf(await action("saveKnowledge", { ...S,
    question: "演示问题439", answer: "演示答案439",
    category: "演示439", enabled: true })).id;
  const db = new Database(join(work, "data", "juzhong.db"));
  db.query("UPDATE knowledge SET is_demo=1 WHERE id=?").run(kDemo);
  db.query("UPDATE knowledge SET hits=10 WHERE id=?").run(k2);
  db.query("UPDATE knowledge SET hits=5 WHERE id=?").run(k1);
  db.close();

  // 默认关闭：设置/访客配置/搜索都不公开
  check("默认关闭（设置与访客配置均为 false）",
    (await getSettings()).helpCenterEnabled === false
    && dataOf(await action("getVisitorConfig", {})).helpCenterEnabled === false);
  const off = dataOf(await action("searchHelpCenter", { query: "退款" }));
  check("关闭时搜索回 enabled:false 空结果不泄露条目",
    off.enabled === false && off.articles.length === 0
    && off.categories.length === 0 && off.total === 0, JSON.stringify(off));

  // 权限：普通客服不能开启
  await action("createAccount", { ...S, account: "a439@example.com",
    name: "客服甲439", role: "agent", password: "AgentInit439!" });
  const tokA = await loginAs("a439@example.com", "AgentInit439!", "AgentPass439!");
  const A = { sessionToken: tokA };
  const agentSave = await savePatch({ helpCenterEnabled: true }, A);
  check("普通客服不能开启自助问答",
    agentSave.status >= 400
    && (await getSettings()).helpCenterEnabled === false,
    JSON.stringify(agentSave.body).slice(0, 200));

  // 管理员开启
  check("管理员开启成功", (await savePatch({ helpCenterEnabled: true })).status === 200
    && (await getSettings()).helpCenterEnabled === true
    && dataOf(await action("getVisitorConfig", {})).helpCenterEnabled === true);

  const all = dataOf(await action("searchHelpCenter", {}));
  check("空关键词出常用问题（命中数序）且只含启用未过期非演示",
    all.enabled === true && all.total === 3 && all.truncated === false
    && all.articles[0]?.question === "物流怎么查439"
    && all.articles.some((a) => a.question === "退款多久到账439")
    && !JSON.stringify(all).includes("停用问题439")
    && !JSON.stringify(all).includes("过期活动439")
    && !JSON.stringify(all).includes("演示问题439"),
    JSON.stringify(all).slice(0, 400));
  check("分类计数只算公开条目",
    all.categories.find((c) => c.name === "售后439")?.count === 2
    && all.categories.find((c) => c.name === "财务439")?.count === 1
    && !all.categories.some((c) => c.name === "活动439" || c.name === "演示439"),
    JSON.stringify(all.categories));
  check("文章只下发问题/答案/分类/更新时间等公开字段",
    all.articles.every((a) => Object.keys(a).sort().join(",")
      === "answer,category,id,question,updatedAt")
    && !JSON.stringify(all).includes("退钱啥时候来439"),
    JSON.stringify(all.articles[0]));

  const byAlias = dataOf(await action("searchHelpCenter",
    { query: "退钱啥时候来439" }));
  check("别名问法参与匹配（答案命中、别名不下发）",
    byAlias.articles[0]?.question === "退款多久到账439"
    && byAlias.articles[0]?.answer.includes("3个工作日"),
    JSON.stringify(byAlias).slice(0, 300));
  const byCat = dataOf(await action("searchHelpCenter",
    { category: "售后４３９" }));
  check("分类过滤认全角异写法",
    byCat.total === 2
    && byCat.articles.every((a) => a.category === "售后439"),
    JSON.stringify(byCat).slice(0, 300));
  const none = dataOf(await action("searchHelpCenter",
    { query: "zzzzqqqq" }));
  check("无匹配回空结果", none.enabled === true && none.total === 0
    && none.articles.length === 0, JSON.stringify(none));
  const badCat = dataOf(await action("searchHelpCenter",
    { category: "不存在439" }));
  check("分类不存在回空结果不报错", badCat.total === 0
    && badCat.articles.length === 0);

  // 截断：批量 55 条同分类，单次 50 明示 total/truncated
  const db2 = new Database(join(work, "data", "juzhong.db"));
  const now = Date.now();
  const ins = db2.query(`INSERT INTO knowledge
    (question, answer, category, aliases, image_url, enabled, hits, is_demo, created_at, updated_at)
    VALUES (?, ?, '批量439', '[]', '', 1, 0, 0, ?, ?)`);
  for (let i = 0; i < 55; i++) {
    ins.run(`批量问题439-${i}`, `批量答案439-${i}`, now, now);
  }
  db2.close();
  const bulk = dataOf(await action("searchHelpCenter", { category: "批量439" }));
  check("单次最多 50 条并明示 total/truncated",
    bulk.total === 55 && bulk.articles.length === 50
    && bulk.truncated === true, JSON.stringify({ t: bulk.total, n: bulk.articles.length }));

  // 旧客户端保存不带字段保留原值
  const cur = await getSettings();
  delete cur.helpCenterEnabled;
  const oldSave = await action("saveSettings", { ...S, settings: cur });
  check("旧客户端不带 helpCenterEnabled 保存保留开启",
    oldSave.status === 200
    && (await getSettings()).helpCenterEnabled === true,
    JSON.stringify(oldSave.body).slice(0, 200));

  // 迁移包：54 项含开关，导入开启带警告
  const exp = dataOf(await action("exportSettingsBundle", S));
  const bundle = JSON.parse(exp.content ?? "{}");
  check("迁移包 54 项含 helpCenterEnabled",
    exp.fieldCount === 54 && bundle.settings?.helpCenterEnabled === true,
    JSON.stringify({ f: exp.fieldCount }));
  await savePatch({ helpCenterEnabled: false });
  const imp = dataOf(await action("importSettingsBundle",
    { ...S, content: exp.content }));
  check("导入开启自助问答带公开范围警告且生效",
    imp.warnings?.some((w) => w.includes("访客自助问答"))
    && (await getSettings()).helpCenterEnabled === true,
    JSON.stringify(imp.warnings));

  // 关闭后立即不公开
  await savePatch({ helpCenterEnabled: false });
  const off2 = dataOf(await action("searchHelpCenter", {}));
  check("关闭后搜索立即回空",
    off2.enabled === false && off2.total === 0
    && dataOf(await action("getVisitorConfig", {})).helpCenterEnabled === false);
} finally {
  proc?.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
