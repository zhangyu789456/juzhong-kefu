// v4.4.7 回归：来源活动归因（投放链接咨询按活动算量）。
// 改前实测（v4.4.6 本地服务）：330 字投放链接（utm 三参
// 数+gclid）visitorStart 回 400 参数校验失败（接口来源页
// 上限 200 字、嵌入脚本传 500 字），长链接访客建不了会
// 话；短链接建会话成功但列表/详情无 UTM 字段、stats 无
// 活动维度。现建会话只经 parseUtmAttribution 解析落库
// （迁移 0062），来源页上限统一 500，资料区/搜索/统计/
// 导出认归因，访客模式不下发。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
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
check("package.json 版本 4.4.7",
  JSON.parse(read("package.json")).version === "4.4.7");
check("update-core CURRENT_VERSION 4.4.7",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.4.7"'));
const site = read("website/index.html");
check("官网 v4.4.7 与 v4.4<em>.7</em> 且无旧版、含来源活动归因说明",
  site.includes("v4.4.7") && site.includes("v4.4<em>.7</em>")
  && !site.includes("v4.4.6") && site.includes("来源活动归因"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.4.7、迁移至 0062",
  readme.includes("当前版本：**v4.4.7**")
  && readme.includes("## v4.4.7 发布说明")
  && readme.includes("drizzle/0001–0062"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.4.7",
  actions.indexOf('version: "4.4.7"') > 0
  && actions.indexOf('version: "4.4.7"')
    < actions.indexOf('version: "4.4.6"'));
check("AGENTS.md v4.4.7 口径行",
  read("AGENTS.md").includes("（v4.4.7）：来源活动归因唯一口径"));
check("唯一解析助手接线（建会话落库、访客模式清空）",
  actions.includes("function parseUtmAttribution")
  && actions.includes("...parseUtmAttribution(args.sourcePage")
  && actions.includes('conv.utmCampaign = "";'));
check("迁移 0062 双份同步且内容一致",
  read("drizzle/0062_utm_attribution.sql")
    === read("migrations/0062_utm_attribution.sql")
  && read("drizzle/0062_utm_attribution.sql")
    .includes("ADD COLUMN utm_campaign"));
const app = read("client/src/App.tsx");
check("前端资料区来源活动+统计归因区块+本地搜索含归因",
  app.includes("来源活动归因")
  && app.includes("conv.utmCampaign")
  && app.includes("c.utmCampaign, c.utmSource, c.utmMedium"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v447-"));
const port = 44700 + Math.floor(Math.random() * 300);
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
      currentPassword: password, newPassword,
      confirmPassword: newPassword });
  }
  return l.sessionToken;
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass447!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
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
  check("/health 版本 4.4.7", health?.version === "4.4.7",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs(
    "admin", "TestPass447!", "NewPass447!") };
  await action("createAccount", { ...S,
    account: "a447@example.com", name: "客服甲447",
    role: "agent", password: "AgentInit447!" });
  const A = { sessionToken: await loginAs(
    "a447@example.com", "AgentInit447!", "AgentPass447!") };

  const start = (visitorName, sourcePage, extra = {}) =>
    action("visitorStart", { visitorName, sourcePage, ...extra });
  const detail = async (id, who = S) =>
    dataOf(await action("getConversation", { ...who, id })).conversation;

  // 长投放链接（>200 字）：改前 400，改后建会话并解析归因
  const longUrl = "https://shop.example.com/products/spring-sale-2026"
    + "?utm_source=douyin&utm_medium=cpc"
    + "&utm_campaign=spring_sale_2026&utm_term="
    + "keyword".repeat(20) + "&gclid=" + "x".repeat(60);
  const r1 = await start("投放访客447", longUrl);
  const c1 = dataOf(r1);
  const d1 = c1.id ? await detail(c1.id) : null;
  check("长投放链接建会话成功并解析 UTM 三字段",
    r1.status === 200 && longUrl.length > 200
    && d1?.utmSource === "douyin" && d1?.utmMedium === "cpc"
    && d1?.utmCampaign === "spring_sale_2026"
    && d1?.sourcePage === longUrl,
    errOf(r1) + JSON.stringify(d1?.utmCampaign));

  // 大写键+中文编码+同键重复首个为准
  const r2 = await start("搜索访客447",
    "https://shop.example.com/p?UTM_SOURCE=baidu"
    + "&utm_campaign=%E6%98%A5%E5%AD%A3%E5%A4%A7%E4%BF%83"
    + "&utm_campaign=second_ignored");
  const d2 = await detail(dataOf(r2).id);
  check("大写键/中文编码解析、同键首个为准",
    d2?.utmSource === "baidu" && d2?.utmCampaign === "春季大促",
    JSON.stringify(d2));

  // SPA 哈希路由查询串
  const r3 = await start("哈希访客447",
    "https://shop.example.com/app#/landing"
    + "?utm_source=wechat&utm_campaign=hash_camp");
  const d3 = await detail(dataOf(r3).id);
  check("哈希路由查询串解析归因",
    d3?.utmSource === "wechat" && d3?.utmCampaign === "hash_camp",
    JSON.stringify(d3));

  // 非 URL 标题文本含 utm_ 字样不误认；无标记链接为空
  const r4 = await start("标题访客447", "utm_campaign=假活动 页面标题");
  const d4 = await detail(dataOf(r4).id);
  const r5 = await start("自然访客447", "https://shop.example.com/about");
  const d5 = await detail(dataOf(r5).id);
  check("标题文本不误认归因、无标记链接归因为空",
    d4?.utmCampaign === "" && d5?.utmCampaign === ""
    && d5?.utmSource === "",
    JSON.stringify({ d4: d4?.utmCampaign, d5: d5?.utmCampaign }));

  // 访客模式详情清空归因（内部运营信息不下发）
  const visitorDetail = dataOf(await action("getConversation",
    { id: c1.id, visitorToken: c1.visitorToken })).conversation;
  check("访客模式详情 UTM 三字段清空",
    visitorDetail?.utmCampaign === ""
    && visitorDetail?.utmSource === ""
    && visitorDetail?.utmMedium === "",
    JSON.stringify(visitorDetail?.utmCampaign));

  // 列表搜索认活动名与投放来源
  const searchCamp = dataOf(await action("listConversations",
    { ...S, search: "spring_sale" }));
  const searchSource = dataOf(await action("listConversations",
    { ...S, search: "douyin" }));
  check("列表搜索按活动名/投放来源定位会话",
    searchCamp.conversations?.length === 1
    && searchCamp.conversations[0].id === c1.id
    && searchCamp.conversations[0].utmCampaign === "spring_sale_2026"
    && searchSource.conversations?.some((c) => c.id === c1.id),
    JSON.stringify(searchCamp.conversations?.map((c) => c.id)));

  // 统计归因分布：管理员全量、普通客服只看自己（无人接待=0）
  const statsAdmin = dataOf(await action("stats",
    { ...S, range: "all" }));
  const utm = statsAdmin.utmStats ?? {};
  const campMap = Object.fromEntries(
    (utm.byCampaign ?? []).map((c) => [c.name, c.value]));
  const sourceMap = Object.fromEntries(
    (utm.bySource ?? []).map((c) => [c.name, c.value]));
  check("统计 utmStats 带标记/未标记与活动来源分布",
    utm.tagged === 3 && utm.untagged === 2
    && campMap.spring_sale_2026 === 1 && campMap["春季大促"] === 1
    && campMap.hash_camp === 1
    && sourceMap.douyin === 1 && sourceMap.baidu === 1
    && sourceMap.wechat === 1
    && utm.otherCampaigns === 0 && utm.otherSources === 0,
    JSON.stringify(utm));
  const statsAgent = dataOf(await action("stats",
    { ...A, range: "all" }));
  check("普通客服统计归因只看自己接待（本例为 0）",
    statsAgent.utmStats?.tagged === 0
    && statsAgent.utmStats?.untagged === 0,
    JSON.stringify(statsAgent.utmStats));

  // 对话 CSV：末尾三列 + 关键词认活动名
  const csvAll = dataOf(await action("exportConversationsCsv", S));
  const csvKw = dataOf(await action("exportConversationsCsv",
    { ...S, keyword: "spring_sale" }));
  check("对话 CSV 带来源活动三列、关键词认活动名",
    (csvAll.csv ?? "").includes("来源活动,投放来源,投放媒介")
    && (csvAll.csv ?? "").includes("春季大促")
    && csvKw.count === 1
    && (csvKw.csv ?? "").includes('"spring_sale_2026","douyin","cpc"'),
    JSON.stringify({ count: csvKw.count }));

  // 聊天记录：客服版带来源活动、访客版不带
  const staffText = dataOf(await action("exportConversationTranscript",
    { ...S, id: c1.id })).text ?? "";
  const visitorText = dataOf(await action("exportConversationTranscript",
    { id: c1.id, visitorToken: c1.visitorToken })).text ?? "";
  check("客服版聊天记录带来源活动、访客版不带",
    staffText.includes("来源活动：活动 spring_sale_2026")
    && !visitorText.includes("spring_sale_2026"),
    staffText.slice(0, 200));

  // 合并继承：保留会话无归因、被合并会话有归因
  const target = dataOf(await start("合并客户447",
    "https://shop.example.com/home", { memberId: "m447" }));
  const source = dataOf(await start("合并客户447",
    "https://shop.example.com/p?utm_source=xiaohongshu"
    + "&utm_campaign=merge_camp", { memberId: "m447" }));
  const utmBefore = dataOf(await action("stats",
    { ...S, range: "all" })).utmStats;
  const merged = await action("mergeConversations",
    { ...S, sourceId: source.id, targetId: target.id });
  const dTarget = await detail(target.id);
  const utmAfter = dataOf(await action("stats",
    { ...S, range: "all" })).utmStats;
  check("合并后保留会话整组继承归因、活动量不丢不重",
    merged.status === 200
    && dTarget?.utmCampaign === "merge_camp"
    && dTarget?.utmSource === "xiaohongshu"
    && utmBefore.tagged === 4 && utmAfter.tagged === 4
    && utmBefore.untagged === 3 && utmAfter.untagged === 2,
    errOf(merged) + JSON.stringify({ utmBefore, utmAfter }));

  // 演示隔离：载入演示不进归因统计、演示会话归因为空
  await action("loadDemo", S);
  const utmDemo = dataOf(await action("stats",
    { ...S, range: "all" })).utmStats;
  const demoList = dataOf(await action("listConversations",
    { ...S, includeDemo: true }));
  const demoRows = (demoList.conversations ?? [])
    .filter((c) => c.isDemo);
  check("演示数据不进归因统计且演示会话无归因",
    utmDemo.tagged === 4 && utmDemo.untagged === 2
    && demoRows.length > 0
    && demoRows.every((c) => !c.utmCampaign && !c.utmSource),
    JSON.stringify({ utmDemo, demo: demoRows.length }));

  // 主动邀请接受建会话：长当前页不截断、归因同口径
  const inviteUrl = "https://shop.example.com/landing"
    + "?utm_source=invite_src&utm_campaign=invite_camp&pad="
    + "y".repeat(180);
  const hb = dataOf(await action("visitorHeartbeat", {
    visitorId: "visitor447", visitorName: "在线访客447",
    url: inviteUrl }));
  const invite = dataOf(await action("inviteVisitor",
    { ...S, visitorId: "visitor447" }));
  const accept = dataOf(await action("respondInvite", {
    inviteId: invite.inviteId, visitorId: "visitor447",
    heartbeatToken: hb.heartbeatToken, response: "accepted" }));
  const dInvite = accept.conversationId
    ? await detail(accept.conversationId) : null;
  check("邀请接受建会话长链接归因不截断",
    Boolean(accept.conversationId)
    && dInvite?.utmCampaign === "invite_camp"
    && dInvite?.utmSource === "invite_src",
    JSON.stringify({ accept, utm: dInvite?.utmCampaign }));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
