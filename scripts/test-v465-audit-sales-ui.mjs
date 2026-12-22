// v4.6.5 回归：工单满意度评价（离线留言/售后工单
// 解决后客户能打分，低分不沉底、绩效按负责人汇总）。
// 改前实测（v4.6.4 本地服务）：访客工单已解决后调
// rateTicket 回 400 未知接口，工单列表无 satisfaction
// 字段、客服绩效无工单满意度。现 rateTicket 唯一口径
// +低分页签/绩效/CSV/开放 API 同步。运行前先 build。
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
check("package.json 版本 4.6.5",
  JSON.parse(read("package.json")).version === "4.6.5");
check("update-core CURRENT_VERSION 4.6.5",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.6.5"'));
const site = read("website/index.html");
check("官网 v4.6.5 与 v4.6<em>.5</em> 且无旧版、含工单满意度功能行",
  site.includes("v4.6.5") && site.includes("v4.6<em>.5</em>")
  && !site.includes("4.6.4") && site.includes("工单满意度评价"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.6.5、迁移至 0079",
  readme.includes("当前版本：**v4.6.5**")
  && readme.includes("## v4.6.5 发布说明")
  && readme.includes("0079_ticket_satisfaction.sql")
  && readme.includes("drizzle/0001–0079"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.6.5",
  actions.indexOf('version: "4.6.5"') > 0
  && actions.indexOf('version: "4.6.5"')
    < actions.indexOf('version: "4.6.4"'));
check("AGENTS.md v4.6.5 口径行",
  read("AGENTS.md").includes("（v4.6.5）：工单满意度唯一口径"));
check("唯一口径接线（rateTicket/条件认领/归属快照/绩效聚合）",
  actions.includes("rateTicket: defineAction")
  && actions.includes("isNull(schema.tickets.satisfaction)")
  && actions.includes("satisfactionOwner: ticket.owner")
  && actions.includes("ticketSatisfactionAvg")
  && actions.includes("lowSatisfactionOnly"));
check("迁移 0079 双份一致且加满意度四列",
  existsSync(join(root, "drizzle/0079_ticket_satisfaction.sql"))
  && existsSync(join(root, "migrations/0079_ticket_satisfaction.sql"))
  && read("drizzle/0079_ticket_satisfaction.sql")
    === read("migrations/0079_ticket_satisfaction.sql")
  && read("drizzle/0079_ticket_satisfaction.sql")
    .includes("ADD COLUMN satisfaction_owner"));
const runner = read("server/src/runner.ts");
check("runner 审计登记+访客敏感限流+开放 API 满意度字段",
  runner.includes('rateTicket: "访客评价工单"')
  && runner.includes('"rateTicket", // v4.6.5')
  && runner.includes("satisfaction_owner AS satisfactionOwner"));
const app = read("client/src/App.tsx");
check("前端访客星级评价/低分页签/满意度胶囊/绩效列",
  app.includes("api.rateTicket")
  && app.includes("低分工单")
  && app.includes("满意度 {t.satisfaction}/5")
  && app.includes("工单满意度"));
const i18n = read("client/src/i18n.tsx");
check("访客 8 语言工单评价文案齐",
  (i18n.match(/ticketRateLabel: \(id\)/g) ?? []).length === 8
  && (i18n.match(/ticketRated: \(score\)/g) ?? []).length === 8);
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v465-"));
const dataDir = join(work, "data");
const port = 46550 + Math.floor(Math.random() * 200);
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
function dbAll(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { return db.query(sql).all(...params); } finally { db.close(); }
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit465!",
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
  check("/health 版本 4.6.5", health?.version === "4.6.5",
    JSON.stringify(health));
  const adminTok = await loginAs("admin", "TestInit465!", "AdminPass465!");
  const S = { sessionToken: adminTok };
  await action("createAccount", { ...S,
    account: "agent1-465@example.com", name: "客服甲465",
    role: "agent", password: "Agent1Init465!" });
  await action("createAccount", { ...S,
    account: "agent2-465@example.com", name: "客服乙465",
    role: "agent", password: "Agent2Init465!" });
  const A1 = { sessionToken: await loginAs("agent1-465@example.com",
    "Agent1Init465!", "Agent1Pass465!") };
  const A2 = { sessionToken: await loginAs("agent2-465@example.com",
    "Agent2Init465!", "Agent2Pass465!") };
  const ticketOf = async (id, extra = {}) => {
    const list = dataOf(await action("listTickets", { ...S, ...extra }));
    return (list.items ?? []).find((t) => t.id === id);
  };
  const mkTicket = async (vis, title, ownerTok, ownerName) => {
    const t = dataOf(await action("saveTicket", { ...S,
      title, description: "请处理", contact: "rate465@example.com",
      priority: "普通", status: "处理中",
      conversationId: vis?.id ?? null, agentName: "" }));
    if (ownerTok) {
      await action("claimTicket",
        { ...ownerTok, id: t.id, agentName: ownerName });
    }
    return t;
  };
  const resolve = (id) => action("updateTicketStatus",
    { ...S, id, status: "已解决", agentName: "我" });

  // A：正常评价（5 分）+ 列表/访客详情/处理记录
  const vis1 = dataOf(await action("visitorStart",
    { visitorName: "评价访客465甲", contact: "rate465@example.com" }));
  const a = await mkTicket(vis1, "离线留言工单465甲", A1, "客服甲465");
  const early = await action("rateTicket", { ticketId: a.id,
    visitorToken: vis1.visitorToken, score: 5, comment: "太早" });
  check("处理中工单不可评价",
    early.status >= 400 && errOf(early).includes("处理完成后"),
    errOf(early));
  await resolve(a.id);
  const agentRate = await action("rateTicket",
    { ...A1, ticketId: a.id, score: 5, comment: "自己刷分" });
  check("客服只带登录会话不能代评",
    agentRate.status >= 400 && errOf(agentRate).includes("不能代评"),
    errOf(agentRate));
  const wrongTok = await action("rateTicket", { ticketId: a.id,
    visitorToken: "wrong-token-465", score: 5, comment: "" });
  check("伪造访客令牌评价拒绝", wrongTok.status >= 400, errOf(wrongTok));
  for (const score of [0, 6]) {
    const bad = await action("rateTicket", { ticketId: a.id,
      visitorToken: vis1.visitorToken, score, comment: "" });
    check(`分数 ${score} 拒绝`, bad.status >= 400, errOf(bad));
  }
  const rated = dataOf(await action("rateTicket", { ticketId: a.id,
    visitorToken: vis1.visitorToken, score: 5,
    comment: "处理很快465" }));
  const tA = await ticketOf(a.id);
  check("访客评价 5 分落库（留言/时刻/负责人快照）",
    rated.ok === true && tA?.satisfaction === 5
    && tA?.satisfactionComment === "处理很快465"
    && Boolean(tA?.satisfactionAt)
    && tA?.satisfactionOwner === "客服甲465",
    JSON.stringify({ rated, tA: tA?.satisfaction }));
  check("评价留处理记录",
    (tA?.events ?? []).some((e) =>
      e.detail.includes("工单满意度 5/5")),
    JSON.stringify((tA?.events ?? []).map((e) => e.detail)));
  const visDetail = dataOf(await action("getConversation",
    { id: vis1.id, visitorToken: vis1.visitorToken }));
  const linked = (visDetail.conversation?.linkedTickets ?? [])
    .find((x) => x.id === a.id);
  check("访客详情关联工单带本人评价",
    linked?.satisfaction === 5
    && linked?.satisfactionComment === "处理很快465",
    JSON.stringify(linked));
  const again = await action("rateTicket", { ticketId: a.id,
    visitorToken: vis1.visitorToken, score: 1, comment: "改分" });
  check("已评价不可重复评价/改分",
    again.status >= 400 && errOf(again).includes("不能重复评价"),
    errOf(again));

  // B：低分评价（1 分）通知+低分筛选+搜索留言
  const vis2 = dataOf(await action("visitorStart",
    { visitorName: "评价访客465乙", contact: "low465@example.com" }));
  const b = await mkTicket(vis2, "售后工单465乙", A1, "客服甲465");
  await resolve(b.id);
  const low = dataOf(await action("rateTicket", { ticketId: b.id,
    visitorToken: vis2.visitorToken, score: 1,
    comment: "等了三天没人理465" }));
  check("低分评价落库", low.ok === true && low.score === 1,
    JSON.stringify(low));
  const lowList = dataOf(await action("listTickets",
    { ...S, lowSatisfactionOnly: true }));
  check("低分工单筛选只出低分单且计数精确",
    lowList.lowSatisfactionTotal === 1
    && (lowList.items ?? []).some((t) => t.id === b.id)
    && !(lowList.items ?? []).some((t) => t.id === a.id),
    JSON.stringify({ total: lowList.lowSatisfactionTotal,
      ids: (lowList.items ?? []).map((t) => t.id) }));
  const searched = dataOf(await action("listTickets",
    { ...S, search: "等了三天没人理465" }));
  check("工单搜索认评价留言",
    (searched.items ?? []).some((t) => t.id === b.id),
    JSON.stringify((searched.items ?? []).map((t) => t.id)));
  const notesA1 = dataOf(await action("listNotifications", A1));
  const notesAdmin = dataOf(await action("listNotifications", S));
  const notesA2 = dataOf(await action("listNotifications", A2));
  const hasLow = (n) => (n.items ?? []).some((x) =>
    x.title.includes("低分工单") && x.body.includes(`工单 #${b.id}`));
  check("低分通知负责人与管理员、不通知无关同事",
    hasLow(notesA1) && hasLow(notesAdmin) && !hasLow(notesA2),
    JSON.stringify({ a1: hasLow(notesA1),
      admin: hasLow(notesAdmin), a2: hasLow(notesA2) }));

  // C：边界（无关联会话/子工单/不存在/跨会话令牌）
  const noConv = await mkTicket(null, "电话工单465", A1, "客服甲465");
  await resolve(noConv.id);
  const noConvRate = await action("rateTicket", { ticketId: noConv.id,
    visitorToken: vis1.visitorToken, score: 5, comment: "" });
  check("未关联会话工单如实拒绝在线评价",
    noConvRate.status >= 400
    && errOf(noConvRate).includes("没有关联会话"),
    errOf(noConvRate));
  const cross = await action("rateTicket", { ticketId: b.id,
    visitorToken: vis1.visitorToken, score: 5, comment: "" });
  check("跨会话令牌不能评他人会话工单",
    cross.status >= 400, errOf(cross));
  const missing = await action("rateTicket", { ticketId: 999999,
    visitorToken: vis1.visitorToken, score: 5, comment: "" });
  check("不存在工单拒绝",
    missing.status >= 400 && errOf(missing).includes("不存在"),
    errOf(missing));

  // D：绩效工单满意度（甲均分 3.0/2 条、乙无样本 null）
  const perf = dataOf(await action("agentPerformanceReport",
    { ...S, range: "all" }));
  const row1 = (perf.rows ?? []).find((r) => r.name === "客服甲465");
  const row2 = (perf.rows ?? []).find((r) => r.name === "客服乙465");
  check("绩效工单满意度：甲 3.0/2 条、乙无样本 null",
    row1?.ticketSatisfactionAvg === 3
    && row1?.ticketSatisfactionCount === 2
    && row2?.ticketSatisfactionAvg === null
    && row2?.ticketSatisfactionCount === 0,
    JSON.stringify({ row1, row2 }));
  const perfOwn = dataOf(await action("agentPerformanceReport",
    { ...A1, range: "all" }));
  check("普通客服绩效只看自己一行（含工单满意度）",
    perfOwn.scope === "own" && perfOwn.rows?.length === 1
    && perfOwn.rows[0]?.ticketSatisfactionCount === 2,
    JSON.stringify(perfOwn).slice(0, 240));
  const perfCsv = dataOf(await action("exportAgentPerformanceCsv",
    { ...S, range: "all" }));
  check("绩效 CSV 含工单满意度列与甲 3 分/2 条",
    (perfCsv.csv ?? "").includes("工单满意度(1-5)")
    && (perfCsv.csv ?? "").includes("客服甲465")
    && /,3,2/.test(perfCsv.csv ?? ""),
    (perfCsv.csv ?? "").slice(0, 300));

  // E：黑名单拒绝 + 敏感词打码
  const vis3 = dataOf(await action("visitorStart",
    { visitorName: "评价访客465丙", contact: "block465@example.com" }));
  const c = await mkTicket(vis3, "拉黑工单465", A2, "客服乙465");
  await resolve(c.id);
  await action("blockVisitor", { ...S, conversationId: vis3.id,
    reason: "工单评价回归拉黑465", days: 1 });
  const blocked = await action("rateTicket", { ticketId: c.id,
    visitorToken: vis3.visitorToken, score: 1, comment: "骚扰465" });
  check("被拉黑访客不能评价工单",
    blocked.status >= 400, errOf(blocked));
  const blocklist = dataOf(await action("listBlocklist", S));
  for (const item of blocklist.items ?? []) {
    await action("unblockVisitor", { ...S, id: item.id });
  }
  await action("saveSensitiveWord",
    { ...S, word: "禁词465", category: "违规" });
  const patchSettings = async (fn) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    fn(settings);
    return action("saveSettings", { ...S, settings });
  };
  await patchSettings((s) => { s.sensitiveMode = "mask"; });
  const masked = dataOf(await action("rateTicket", { ticketId: c.id,
    visitorToken: vis3.visitorToken, score: 4,
    comment: "禁词465评价留言" }));
  const tC = await ticketOf(c.id);
  check("打码模式评价留言打码落库",
    masked.ok === true && tC?.satisfaction === 4
    && !(tC?.satisfactionComment ?? "").includes("禁词465")
    && (tC?.satisfactionComment ?? "").includes("***"),
    JSON.stringify(tC?.satisfactionComment));
  await patchSettings((s) => { s.sensitiveMode = "confirm"; });

  // F：工单 CSV 满意度列+整份导回不重复/不伪造；开放 API
  const csvOut = dataOf(await action("exportTicketsCsv", S));
  check("工单 CSV 含满意度三列与低分单 1 分留言",
    (csvOut.csv ?? "").includes("满意度,满意度留言,评价时间")
    && (csvOut.csv ?? "").split("\r\n")
      .some((l) => l.includes("售后工单465乙")
        && l.includes("等了三天没人理465")),
    (csvOut.csv ?? "").slice(0, 300));
  const csvIn = dataOf(await action("importTicketsCsv",
    { ...S, csv: csvOut.csv }));
  check("带满意度列 CSV 整份导回不重复建单",
    csvIn.imported === 0 && csvIn.invalid === 0,
    JSON.stringify(csvIn));
  const created = dataOf(await action("createApiKey", { ...S,
    name: "满意度同步465", scopes: ["tickets:read"],
    expiresInDays: 90 }));
  const openRes = await fetch(`${base}/open-api/v1/tickets?limit=500`,
    { headers: { "x-api-key": created.apiKey ?? "" } });
  const openBody = await openRes.json().catch(() => ({}));
  const openItem = (openBody.items ?? []).find((t) => t.id === b.id);
  check("开放 API 工单同步带满意度 1 分与归属快照",
    openRes.status === 200 && openItem?.satisfaction === 1
    && openItem?.satisfactionOwner === "客服甲465"
    && Boolean(openItem?.satisfactionAt),
    JSON.stringify(openItem).slice(0, 240));

  // G：演示隔离（演示工单不可评、不进低分计数）
  await action("loadDemo", S);
  const withDemo = dataOf(await action("listTickets",
    { ...S, includeDemo: true }));
  const demoTicket = (withDemo.items ?? []).find((t) => t.isDemo);
  check("演示工单存在", Boolean(demoTicket),
    JSON.stringify(withDemo.items?.length));
  if (demoTicket) {
    dbAll("UPDATE tickets SET satisfaction = 1 WHERE id = ?",
      demoTicket.id);
    const lowAfter = dataOf(await action("listTickets",
      { ...S, lowSatisfactionOnly: true, includeDemo: false }));
    check("演示低分不进低分计数",
      lowAfter.lowSatisfactionTotal === 1,
      JSON.stringify(lowAfter.lowSatisfactionTotal));
    await action("clearDemo", S);
  }

  // H：审计只记编号不记留言/联系方式
  const audit = dataOf(await action("listAuditLogs", S));
  const auditText = JSON.stringify(audit);
  check("访客评价工单进操作审计且不带留言/联系方式",
    auditText.includes("访客评价工单")
    && !auditText.includes("等了三天没人理465")
    && !auditText.includes("low465@example.com"),
    auditText.slice(0, 300));
} finally {
  if (proc) proc.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
