// v4.7.5 回归：访客工单催单（处理慢不用干等，
// 催一下直达负责人）。改前实测（v4.7.4 本地服务）：
// 访客调 urgeTicket 回 400 未知接口、工单列表与
// 关联工单进度无催单字段。现催单只经 urgeTicket，
// 4 小时冷却、被催页签/胶囊、CSV/开放 API 同步。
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
check("package.json 版本 4.7.5",
  JSON.parse(read("package.json")).version === "4.7.5");
check("update-core CURRENT_VERSION 4.7.5",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.7.5"'));
const site = read("website/index.html");
check("官网 v4.7.5 与 v4.7<em>.5</em> 且无旧版、含访客工单催单功能行",
  site.includes("v4.7.5") && site.includes("v4.7<em>.5</em>")
  && !site.includes("4.7.4") && site.includes("访客工单催单"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.7.5、迁移至 0089",
  readme.includes("当前版本：**v4.7.5**")
  && readme.includes("## v4.7.5 发布说明")
  && readme.includes("0089_ticket_urges.sql")
  && readme.includes("drizzle/0001–0089"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.7.5",
  actions.indexOf('version: "4.7.5"') > 0
  && actions.indexOf('version: "4.7.5"')
    < actions.indexOf('version: "4.7.4"'));
check("AGENTS.md v4.7.5 口径行",
  read("AGENTS.md").includes("（v4.7.5）：访客工单催单唯一口径"));
check("唯一口径接线（urgeTicket/冷却/被催筛选/合并相加）",
  actions.includes("urgeTicket: defineAction")
  && actions.includes("TICKET_URGE_COOLDOWN_MS")
  && actions.includes("urgedOnly")
  && actions.includes("urgeCount: tgt.urgeCount + src.urgeCount"));
check("迁移 0089 双份一致且加催单两列",
  existsSync(join(root, "drizzle/0089_ticket_urges.sql"))
  && existsSync(join(root, "migrations/0089_ticket_urges.sql"))
  && read("drizzle/0089_ticket_urges.sql")
    === read("migrations/0089_ticket_urges.sql")
  && read("drizzle/0089_ticket_urges.sql")
    .includes("ADD COLUMN urge_count")
  && read("drizzle/0089_ticket_urges.sql")
    .includes("ADD COLUMN last_urge_at"));
const runner = read("server/src/runner.ts");
check("runner 审计登记催单、敏感桶、开放 API 催单字段",
  runner.includes('urgeTicket: "访客催单"')
  && runner.includes('"urgeTicket", // v4.7.5')
  && runner.includes("urge_count AS urgeCount"));
const app = read("client/src/App.tsx");
check("前端访客催单入口与被催工单页签/胶囊",
  app.includes("api.urgeTicket")
  && app.includes("被催工单")
  && app.includes("客户已催")
  && app.includes("urgedOnly: true"));
check("i18n 催单文案八种语言齐",
  (read("client/src/i18n.tsx").match(/ticketUrge: "/g) ?? []).length === 8);
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v475-"));
const dataDir = join(work, "data");
const port = 47560 + Math.floor(Math.random() * 200);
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
function dbRun(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { db.query(sql).run(...params); } finally { db.close(); }
}
function dbAll(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { return db.query(sql).all(...params); } finally { db.close(); }
}
// 把最近催单时刻拨回 5 小时前，越过 4 小时冷却
const backdateUrge = (id) => dbRun(
  "UPDATE tickets SET last_urge_at = ? WHERE id = ?",
  Date.now() - 5 * 60 * 60 * 1000, id);

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit475!",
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
  check("/health 版本 4.7.5", health?.version === "4.7.5",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit475!",
    "AdminPass475!") };
  await action("createAccount", { ...S,
    account: "agent1-475@example.com", name: "客服甲475",
    role: "agent", password: "Agent1Init475!" });
  await action("createAccount", { ...S,
    account: "agent2-475@example.com", name: "客服乙475",
    role: "agent", password: "Agent2Init475!" });
  const A1 = { sessionToken: await loginAs("agent1-475@example.com",
    "Agent1Init475!", "Agent1Pass475!") };
  const A2 = { sessionToken: await loginAs("agent2-475@example.com",
    "Agent2Init475!", "Agent2Pass475!") };
  const ticketOf = async (id, extra = {}) => {
    const list = dataOf(await action("listTickets", { ...S, ...extra }));
    return { list, item: (list.items ?? []).find((t) => t.id === id) };
  };
  const mkTicket = async (vis, title, ownerTok, ownerName) => {
    const t = dataOf(await action("saveTicket", { ...S,
      title, description: "请处理", contact: "urge475@example.com",
      priority: "普通", status: "处理中",
      conversationId: vis?.id ?? null, agentName: "" }));
    if (ownerTok) {
      await action("claimTicket",
        { ...ownerTok, id: t.id, agentName: ownerName });
    }
    return t;
  };
  const noticesOf = async (tok) =>
    JSON.stringify(dataOf(await action("listNotifications", tok)));

  // A：正常催单 + 守卫 + 冷却 + 通知口径
  const vis1 = dataOf(await action("visitorStart",
    { visitorName: "催单访客475甲", contact: "urge475@example.com" }));
  const a = await mkTicket(vis1, "售后工单475甲", A1, "客服甲475");
  await action("setTicketWatcher",
    { ...A2, ticketId: a.id, watching: true });
  const agentUrge = await action("urgeTicket",
    { ...A1, ticketId: a.id, note: "自己催自己" });
  check("客服只带登录会话不能代催",
    agentUrge.status >= 400 && errOf(agentUrge).includes("不能代催"),
    errOf(agentUrge));
  const wrongTok = await action("urgeTicket", { ticketId: a.id,
    visitorToken: "wrong-token-475", note: "" });
  check("伪造访客令牌催单拒绝", wrongTok.status >= 400, errOf(wrongTok));
  const urged1 = dataOf(await action("urgeTicket", { ticketId: a.id,
    visitorToken: vis1.visitorToken, note: "急475明天要发货" }));
  check("访客催单成功回次数与下次可催时刻",
    urged1.ok === true && urged1.urgeCount === 1
    && Boolean(urged1.lastUrgeAt) && Boolean(urged1.nextUrgeAt),
    JSON.stringify(urged1));
  const { item: tA } = await ticketOf(a.id);
  check("工单列表下发催单次数/时刻、处理记录留痕、不抬优先级",
    tA?.urgeCount === 1 && Boolean(tA?.lastUrgeAt)
    && tA?.priority === "普通"
    && (tA?.events ?? []).some((e) =>
      e.detail.includes("访客催单（第 1 次）")
      && e.detail.includes("急475明天要发货")),
    JSON.stringify({ c: tA?.urgeCount, p: tA?.priority }));
  check("负责人与关注人收催单通知、管理员第 1 次不收",
    (await noticesOf(A1)).includes("客户催单提醒")
    && (await noticesOf(A2)).includes("客户催单（第 1 次）")
    && !(await noticesOf(S)).includes("催单"),
    (await noticesOf(S)).slice(0, 200));
  const cooling = await action("urgeTicket", { ticketId: a.id,
    visitorToken: vis1.visitorToken, note: "再催" });
  check("4 小时冷却内重复催单拒绝且不计数",
    cooling.status >= 400 && errOf(cooling).includes("已催过")
    && (await ticketOf(a.id)).item?.urgeCount === 1,
    errOf(cooling));
  const visDetail = dataOf(await action("getConversation",
    { id: vis1.id, visitorToken: vis1.visitorToken }));
  const linked = (visDetail.conversation?.linkedTickets ?? [])
    .find((x) => x.id === a.id);
  check("访客关联工单带催单次数与冷却结束时刻",
    linked?.urgeCount === 1 && Boolean(linked?.urgeCooldownUntil),
    JSON.stringify(linked));
  const urgedList = dataOf(await action("listTickets",
    { ...S, urgedOnly: true }));
  check("被催筛选只出被催未办结单且计数精确",
    urgedList.urgedTotal === 1
    && (urgedList.items ?? []).some((t) => t.id === a.id),
    JSON.stringify({ total: urgedList.urgedTotal }));

  // B：第 3 次催单升级通知管理员；等待客户中催单自动恢复
  backdateUrge(a.id);
  const urged2 = dataOf(await action("urgeTicket", { ticketId: a.id,
    visitorToken: vis1.visitorToken, note: "" }));
  backdateUrge(a.id);
  const urged3 = dataOf(await action("urgeTicket", { ticketId: a.id,
    visitorToken: vis1.visitorToken, note: "第三次475" }));
  check("越过冷却可再催、次数累计",
    urged2.urgeCount === 2 && urged3.urgeCount === 3,
    JSON.stringify({ urged2, urged3 }));
  check("第 3 次催单同时通知管理员升级跟进",
    (await noticesOf(S)).includes("客户多次催单"),
    (await noticesOf(S)).slice(0, 200));
  await action("setTicketWaitingCustomer",
    { ...A1, id: a.id, waiting: true });
  const waitingBefore = (await ticketOf(a.id)).item;
  backdateUrge(a.id);
  const urged4 = dataOf(await action("urgeTicket", { ticketId: a.id,
    visitorToken: vis1.visitorToken, note: "资料已补475" }));
  const afterWaiting = (await ticketOf(a.id)).item;
  check("等待客户中催单自动恢复处理并留痕",
    Boolean(waitingBefore?.waitingCustomerSince)
    && urged4.urgeCount === 4
    && !afterWaiting?.waitingCustomerSince
    && (afterWaiting?.events ?? []).some((e) =>
      e.detail.includes("自动恢复处理")),
    JSON.stringify({ w: afterWaiting?.waitingCustomerSince }));

  // C：已解决/未关联不可催；拉黑拒绝；敏感词打码
  await action("updateTicketStatus",
    { ...S, id: a.id, status: "已解决", agentName: "我" });
  const resolvedUrge = await action("urgeTicket", { ticketId: a.id,
    visitorToken: vis1.visitorToken, note: "" });
  check("已解决工单不可催单",
    resolvedUrge.status >= 400
    && errOf(resolvedUrge).includes("无需催单"),
    errOf(resolvedUrge));
  const urgedAfterResolve = dataOf(await action("listTickets",
    { ...S, urgedOnly: true }));
  check("已解决被催单不进被催计数",
    urgedAfterResolve.urgedTotal === 0,
    JSON.stringify(urgedAfterResolve.urgedTotal));
  const unlinked = await mkTicket(null, "电话工单475", A1, "客服甲475");
  const unlinkedUrge = await action("urgeTicket",
    { ticketId: unlinked.id, visitorToken: vis1.visitorToken, note: "" });
  check("未关联会话工单不可在线催单",
    unlinkedUrge.status >= 400
    && errOf(unlinkedUrge).includes("没有关联会话"),
    errOf(unlinkedUrge));
  const vis2 = dataOf(await action("visitorStart",
    { visitorName: "催单访客475乙", contact: "block475@example.com" }));
  const b = await mkTicket(vis2, "拉黑工单475", A1, "客服甲475");
  await action("blockVisitor", { ...S, conversationId: vis2.id,
    reason: "催单回归拉黑475", days: 1 });
  const blocked = await action("urgeTicket", { ticketId: b.id,
    visitorToken: vis2.visitorToken, note: "骚扰475" });
  check("被拉黑访客不能催单", blocked.status >= 400, errOf(blocked));
  const blocklist = dataOf(await action("listBlocklist", S));
  for (const item of blocklist.items ?? []) {
    await action("unblockVisitor", { ...S, id: item.id });
  }
  await action("saveSensitiveWord",
    { ...S, word: "禁词475", category: "违规" });
  const patchSettings = async (fn) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    fn(settings);
    return action("saveSettings", { ...S, settings });
  };
  await patchSettings((s) => { s.sensitiveMode = "mask"; });
  const masked = dataOf(await action("urgeTicket", { ticketId: b.id,
    visitorToken: vis2.visitorToken, note: "禁词475催单留言" }));
  const tB = (await ticketOf(b.id)).item;
  check("打码模式催单留言打码落处理记录",
    masked.ok === true && masked.urgeCount === 1
    && (tB?.events ?? []).some((e) =>
      e.detail.includes("访客催单") && e.detail.includes("***")
      && !e.detail.includes("禁词475")),
    JSON.stringify((tB?.events ?? []).map((e) => e.detail)));
  await patchSettings((s) => { s.sensitiveMode = "confirm"; });

  // D：合并次数相加、已合并不可催
  const vis3 = dataOf(await action("visitorStart",
    { visitorName: "催单访客475丙", contact: "merge475@example.com" }));
  const c = await mkTicket(vis3, "保留工单475", A1, "客服甲475");
  await action("urgeTicket", { ticketId: c.id,
    visitorToken: vis3.visitorToken, note: "" });
  const d = await mkTicket(vis3, "重复工单475", A1, "客服甲475");
  await action("urgeTicket", { ticketId: d.id,
    visitorToken: vis3.visitorToken, note: "" });
  const merged = dataOf(await action("mergeTickets",
    { ...S, sourceId: d.id, targetId: c.id }));
  const tC = (await ticketOf(c.id)).item;
  check("合并后催单次数相加",
    merged.ok === true && tC?.urgeCount === 2,
    JSON.stringify({ merged, c: tC?.urgeCount }));
  const mergedUrge = await action("urgeTicket", { ticketId: d.id,
    visitorToken: vis3.visitorToken, note: "" });
  check("已合并源单不可催单", mergedUrge.status >= 400,
    errOf(mergedUrge));

  // E：CSV 催单两列+整份导回不重复/不伪造；开放 API
  const csvOut = dataOf(await action("exportTicketsCsv", S));
  check("工单 CSV 含催单两列与保留单 2 次",
    (csvOut.csv ?? "").includes("催单次数,最近催单时间")
    && (csvOut.csv ?? "").split("\r\n")
      .some((l) => l.includes("保留工单475") && /,2,20/.test(l)),
    (csvOut.csv ?? "").slice(0, 300));
  const csvIn = dataOf(await action("importTicketsCsv",
    { ...S, csv: csvOut.csv }));
  check("带催单列 CSV 整份导回不重复建单",
    csvIn.imported === 0 && csvIn.invalid === 0,
    JSON.stringify(csvIn));
  const created = dataOf(await action("createApiKey", { ...S,
    name: "催单同步475", scopes: ["tickets:read"],
    expiresInDays: 90 }));
  const openRes = await fetch(`${base}/open-api/v1/tickets?limit=500`,
    { headers: { "x-api-key": created.apiKey ?? "" } });
  const openBody = await openRes.json().catch(() => ({}));
  const openItem = (openBody.items ?? []).find((t) => t.id === c.id);
  check("开放 API 工单同步带催单次数与时刻",
    openRes.status === 200 && openItem?.urgeCount === 2
    && Boolean(openItem?.lastUrgeAt),
    JSON.stringify(openItem).slice(0, 240));

  // F：演示隔离（演示催单不进被催计数）
  await action("loadDemo", S);
  const withDemo = dataOf(await action("listTickets",
    { ...S, includeDemo: true }));
  const demoTicket = (withDemo.items ?? []).find((t) => t.isDemo);
  check("演示工单存在", Boolean(demoTicket),
    JSON.stringify(withDemo.items?.length));
  if (demoTicket) {
    dbRun("UPDATE tickets SET urge_count = 9 WHERE id = ?",
      demoTicket.id);
    const urgedDemo = dataOf(await action("listTickets",
      { ...S, urgedOnly: true, includeDemo: false }));
    check("演示被催不进被催计数",
      urgedDemo.urgedTotal === 2,
      JSON.stringify(urgedDemo.urgedTotal));
    await action("clearDemo", S);
  }

  // G：审计只记编号不记留言/联系方式
  const auditRows = dbAll("SELECT action, outcome, detail, target"
    + " FROM audit_logs WHERE action = 'urgeTicket'");
  check("访客催单进操作审计且不记留言",
    auditRows.filter((r) => r.outcome === "success").length >= 5
    && auditRows.every((r) =>
      !String(r.detail).includes("急475明天要发货")
      && !String(r.target).includes("urge475@example.com")),
    JSON.stringify(auditRows).slice(0, 300));
} catch (e) {
  failed++;
  console.log(`FAIL - 脚本异常 ${e instanceof Error ? e.stack : e}`);
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
