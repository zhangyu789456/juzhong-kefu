// v4.7.0 回归：工单关注人（抄送协作者跟进他人
// 负责的售后工单，进展自动站内通知）。改前实测
// （v4.6.9 本地服务）：setTicketWatcher/
// addTicketWatcher/listTicketWatchers 均 400 未知
// 接口，工单列表无 watchers 字段，负责人加备注/
// 改状态后协作者通知为 0。现增删只经
// setTicketWatcher、进展通知只经
// notifyTicketWatchers 唯一口径。运行前先 build。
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
check("package.json 版本 4.7.0",
  JSON.parse(read("package.json")).version === "4.7.0");
check("update-core CURRENT_VERSION 4.7.0",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.7.0"'));
const site = read("website/index.html");
check("官网 v4.7.0 与 v4.7<em>.0</em> 且无旧版、含工单关注人功能行",
  site.includes("v4.7.0") && site.includes("v4.7<em>.0</em>")
  && !site.includes("4.6.9") && site.includes("工单关注人"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.7.0、迁移至 0084",
  readme.includes("当前版本：**v4.7.0**")
  && readme.includes("## v4.7.0 发布说明")
  && readme.includes("0084_ticket_watchers.sql")
  && readme.includes("drizzle/0001–0084"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.7.0",
  actions.indexOf('version: "4.7.0"') > 0
  && actions.indexOf('version: "4.7.0"')
    < actions.indexOf('version: "4.6.9"'));
check("AGENTS.md v4.7.0 口径行",
  read("AGENTS.md").includes("（v4.7.0）：工单关注人唯一口径"));
check("唯一口径接线（增删/通知/负责人解除/列表下发）",
  actions.includes("setTicketWatcher: defineAction")
  && actions.includes("async function notifyTicketWatchers")
  && actions.includes("async function removeTicketWatcherForOwner")
  && actions.includes("watchedOnly")
  && actions.includes("watchedTotal"));
check("级联接线（改名/移除/删单/清演示/擦除/合并）",
  actions.includes("DELETE FROM ticket_watchers")
  && actions.includes("db.delete(schema.ticketWatchers)")
  && actions.includes("movedWatchers"));
check("迁移 0084 双份一致且建表与唯一索引",
  existsSync(join(root, "drizzle/0084_ticket_watchers.sql"))
  && existsSync(join(root, "migrations/0084_ticket_watchers.sql"))
  && read("drizzle/0084_ticket_watchers.sql")
    === read("migrations/0084_ticket_watchers.sql")
  && read("drizzle/0084_ticket_watchers.sql")
    .includes("CREATE TABLE ticket_watchers")
  && read("drizzle/0084_ticket_watchers.sql")
    .includes("idx_ticket_watchers_unique"));
const runner = read("server/src/runner.ts");
check("runner 审计登记关注人设置",
  runner.includes('setTicketWatcher: "设置工单关注人"'));
const app = read("client/src/App.tsx");
check("前端我关注的页签/关注/抄送/移除",
  app.includes("api.setTicketWatcher")
  && app.includes("我关注的")
  && app.includes("抄送关注给")
  && app.includes("取消关注"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v470-"));
const dataDir = join(work, "data");
const port = 47050 + Math.floor(Math.random() * 200);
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
const notesOf = async (who) =>
  dataOf(await action("listNotifications", who)).items ?? [];
const watcherNotes = async (who) =>
  (await notesOf(who)).filter((x) =>
    x.title === "关注的工单有新进展");

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit470!",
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
  check("/health 版本 4.7.0", health?.version === "4.7.0",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit470!",
    "AdminPass470!") };
  const agents = {};
  for (const [n, label] of [[1, "甲"], [2, "乙"], [3, "丙"],
    [4, "丁"], [5, "戊"]]) {
    await action("createAccount", { ...S,
      account: `agent${n}-470@example.com`, name: `客服${label}470`,
      role: "agent", password: `Agent${n}Init470!` });
    /* 只登录前三位（坐席上限内）；丁/戊只作被抄送/
       停用对象，不登录 */
    if (n <= 3) {
      agents[label] = { sessionToken: await loginAs(
        `agent${n}-470@example.com`, `Agent${n}Init470!`,
        `Agent${n}Pass470!`) };
    }
  }
  const [A1, A2, A3] = [agents["甲"], agents["乙"], agents["丙"]];

  // A：未登录无入口 + 本人关注/幂等/列表筛选计数
  const anon = await action("setTicketWatcher",
    { ticketId: 1, watching: true });
  check("未登录设置关注人拒绝", anon.status >= 400, errOf(anon));
  const t1 = dataOf(await action("saveTicket", { ...A1,
    title: "退款需财务复核470", description: "客户退款等财务确认",
    contact: "13800000470", priority: "高" }));
  await action("claimTicket", { ...A1, id: t1.id, agentName: "客服甲470" });
  const watch1 = dataOf(await action("setTicketWatcher",
    { ...A2, ticketId: t1.id, watching: true }));
  check("协作者本人关注成功",
    watch1.ok === true && watch1.watching === true
    && watch1.watchedByMe === true
    && watch1.watchers.includes("客服乙470"),
    JSON.stringify(watch1));
  const watchAgain = dataOf(await action("setTicketWatcher",
    { ...A2, ticketId: t1.id, watching: true }));
  check("重复关注幂等不重复名单",
    watchAgain.watchers.length === 1, JSON.stringify(watchAgain));
  const listA2 = dataOf(await action("listTickets",
    { ...A2, watchedOnly: true }));
  const itemA2 = (listA2.items ?? []).find((x) => x.id === t1.id);
  check("我关注的筛选/计数/名单下发",
    itemA2?.watchedByMe === true
    && (itemA2?.watchers ?? []).includes("客服乙470")
    && listA2.watchedTotal === 1 && listA2.total === 1,
    JSON.stringify({ total: listA2.total,
      watchedTotal: listA2.watchedTotal }));
  const listA3 = dataOf(await action("listTickets",
    { ...A3, watchedOnly: true }));
  check("未关注者我关注的为空计数 0",
    listA3.total === 0 && listA3.watchedTotal === 0,
    JSON.stringify(listA3.total));

  // B：备注/状态进展通知关注人，不带正文与联系方式
  await action("addTicketNote", { ...A1, id: t1.id,
    agentName: "客服甲470", body: "财务内部口径470勿外传" });
  let wn = await watcherNotes(A2);
  check("处理记录进展通知关注人且不带正文/联系方式",
    wn.length === 1 && wn[0].body.includes("添加了处理记录")
    && !wn[0].body.includes("勿外传")
    && !wn[0].body.includes("13800000470"),
    JSON.stringify(wn.map((x) => x.body)));
  check("操作人不收自己进展的关注通知",
    (await watcherNotes(A1)).length === 0);
  await action("updateTicketStatus", { ...A1, id: t1.id,
    status: "处理中", agentName: "客服甲470" });
  wn = await watcherNotes(A2);
  check("状态变更进展通知关注人",
    wn.length === 2
    && wn.some((x) => x.body.includes("变更为「处理中」")),
    JSON.stringify(wn.map((x) => x.body)));

  // C：抄送权限/负责人不兼任/对象校验
  const ccByOther = await action("setTicketWatcher",
    { ...A3, ticketId: t1.id, agentName: "客服丁470", watching: true });
  check("非负责人非管理员抄送他人拒绝",
    ccByOther.status >= 400, errOf(ccByOther));
  const removeByOther = await action("setTicketWatcher",
    { ...A3, ticketId: t1.id, agentName: "客服乙470", watching: false });
  check("非负责人非管理员移除他人拒绝",
    removeByOther.status >= 400, errOf(removeByOther));
  const ccOwner = await action("setTicketWatcher",
    { ...A1, ticketId: t1.id, agentName: "客服甲470", watching: true });
  check("负责人加为关注人拒绝", ccOwner.status >= 400, errOf(ccOwner));
  const ccGhost = await action("setTicketWatcher",
    { ...A1, ticketId: t1.id, agentName: "不存在470", watching: true });
  check("抄送不在坐席名单拒绝", ccGhost.status >= 400, errOf(ccGhost));
  const accounts0 = dataOf(await action("listAccounts", S));
  const acctA5 = (accounts0.items ?? [])
    .find((a) => a.agentName === "客服戊470");
  await action("setAccountEnabled", { ...S, id: acctA5.id,
    enabled: false });
  const ccDisabled = await action("setTicketWatcher",
    { ...A1, ticketId: t1.id, agentName: "客服戊470", watching: true });
  check("抄送已停用账号拒绝",
    ccDisabled.status >= 400, errOf(ccDisabled));
  const ccA3 = dataOf(await action("setTicketWatcher",
    { ...A1, ticketId: t1.id, agentName: "客服丙470", watching: true }));
  check("负责人抄送同事关注成功",
    ccA3.watchers.length === 2
    && ccA3.watchers.includes("客服丙470"), JSON.stringify(ccA3));
  const ccNotes = (await notesOf(A3))
    .filter((x) => x.title === "有工单抄送给你关注");
  check("被抄送人收抄送通知", ccNotes.length === 1,
    JSON.stringify(ccNotes.map((x) => x.title)));
  await action("setTicketWatcher",
    { ...A1, ticketId: t1.id, agentName: "客服丙470", watching: true });
  check("重复抄送幂等不重复通知",
    (await notesOf(A3))
      .filter((x) => x.title === "有工单抄送给你关注").length === 1);

  // D：转交给关注人解除其关注、其余关注人收进展
  const a2WatcherBefore = (await watcherNotes(A2)).length;
  await action("transferTicket", { ...A1, id: t1.id,
    agentName: "客服甲470", toAgent: "客服乙470" });
  const afterTransfer = dataOf(await action("listTickets", A1));
  const itemT1 = (afterTransfer.items ?? []).find((x) => x.id === t1.id);
  check("转交后新负责人关注行自动解除",
    itemT1?.owner === "客服乙470"
    && !(itemT1?.watchers ?? []).includes("客服乙470")
    && (itemT1?.watchers ?? []).includes("客服丙470"),
    JSON.stringify(itemT1?.watchers));
  check("新负责人不双份收关注通知",
    (await watcherNotes(A2)).length === a2WatcherBefore);
  check("其余关注人收转交进展",
    (await watcherNotes(A3))
      .some((x) => x.body.includes("转交给 客服乙470")));
  const ownerSelfWatch = await action("setTicketWatcher",
    { ...A2, ticketId: t1.id, watching: true });
  check("负责人本人关注自己工单拒绝",
    ownerSelfWatch.status >= 400, errOf(ownerSelfWatch));

  // E：等待客户标记/恢复 + 批量改状态通知关注人
  await action("setTicketWaitingCustomer",
    { ...A2, id: t1.id, waiting: true });
  await action("setTicketWaitingCustomer",
    { ...A2, id: t1.id, waiting: false });
  const wnA3 = await watcherNotes(A3);
  check("等待标记与恢复进展通知关注人",
    wnA3.some((x) => x.body.includes("等待客户回复"))
    && wnA3.some((x) => x.body.includes("恢复处理")),
    JSON.stringify(wnA3.map((x) => x.body)));
  await action("batchUpdateTickets", { ...A2, ids: [t1.id],
    action: "status", status: "已解决" });
  check("批量改状态进展通知关注人",
    (await watcherNotes(A3))
      .some((x) => x.body.includes("批量处理")));

  // F：合并迁入关注人去重 + 已合并源单拒绝关注
  const t2 = dataOf(await action("saveTicket", { ...A1,
    title: "重复退款单470", contact: "13800000470" }));
  await action("claimTicket", { ...A1, id: t2.id, agentName: "客服甲470" });
  const adminWatch = dataOf(await action("setTicketWatcher",
    { ...S, ticketId: t2.id, watching: true }));
  check("管理员本人关注源单成立", adminWatch.watchedByMe === true,
    JSON.stringify(adminWatch));
  const t3 = dataOf(await action("saveTicket", { ...A1,
    title: "退款保留单470", contact: "13800000470" }));
  await action("claimTicket", { ...A1, id: t3.id, agentName: "客服甲470" });
  await action("setTicketWatcher",
    { ...A3, ticketId: t3.id, watching: true });
  const merged = dataOf(await action("mergeTickets",
    { ...S, sourceId: t2.id, targetId: t3.id }));
  check("合并迁入关注人计数 1", merged.movedWatchers === 1,
    JSON.stringify(merged));
  const listT3 = dataOf(await action("listTickets",
    { ...S, watchedOnly: true }));
  const itemT3 = (listT3.items ?? []).find((x) => x.id === t3.id);
  check("源单关注人迁入保留单、原关注人收合并进展",
    itemT3?.watchedByMe === true
    && (itemT3?.watchers ?? []).includes("客服丙470")
    && (itemT3?.watchers ?? []).length === 2
    && (await watcherNotes(A3))
      .some((x) => x.body.includes("合并到本单")),
    JSON.stringify(itemT3?.watchers));
  const srcRows = dbAll(
    "SELECT COUNT(*) AS n FROM ticket_watchers WHERE ticket_id = ?",
    t2.id);
  check("源单关注行清掉不留孤儿", srcRows[0]?.n === 0,
    JSON.stringify(srcRows));
  const watchMerged = await action("setTicketWatcher",
    { ...A2, ticketId: t2.id, watching: true });
  check("已合并源单关注拒绝", watchMerged.status >= 400,
    errOf(watchMerged));
  // 合并时保留单负责人不兼任：源单关注人=保留单负责人
  const t4 = dataOf(await action("saveTicket", { ...A2,
    title: "合并排除单470乙", contact: "13900000470" }));
  await action("claimTicket", { ...A2, id: t4.id, agentName: "客服乙470" });
  await action("setTicketWatcher",
    { ...A1, ticketId: t4.id, watching: true });
  const t5 = dataOf(await action("saveTicket", { ...A1,
    title: "合并排除保留单470", contact: "13900000470" }));
  await action("claimTicket", { ...A1, id: t5.id, agentName: "客服甲470" });
  const merged2 = dataOf(await action("mergeTickets",
    { ...S, sourceId: t4.id, targetId: t5.id }));
  const t5Rows = dbAll(
    "SELECT agent_name FROM ticket_watchers WHERE ticket_id = ?",
    t5.id);
  check("合并迁入排除保留单负责人",
    merged2.movedWatchers === 0 && t5Rows.length === 0,
    JSON.stringify({ merged2: merged2.movedWatchers, t5Rows }));

  // G：上限 20 + 演示隔离
  const t6 = dataOf(await action("saveTicket", { ...A1,
    title: "关注上限单470", contact: "13700000470" }));
  await action("claimTicket", { ...A1, id: t6.id, agentName: "客服甲470" });
  for (let i = 0; i < 20; i++) {
    dbRun("INSERT INTO ticket_watchers"
      + " (ticket_id, agent_name, agent_name_key, added_by, created_at)"
      + " VALUES (?, ?, ?, ?, ?)",
      t6.id, `占位${i}470`, `占位${i}470`, "客服甲470", Date.now());
  }
  const overLimit = await action("setTicketWatcher",
    { ...A1, ticketId: t6.id, agentName: "客服丁470", watching: true });
  check("单工单关注人上限 20 拒绝",
    overLimit.status >= 400, errOf(overLimit));
  await action("loadDemo", S);
  const withDemo = dataOf(await action("listTickets",
    { ...S, includeDemo: true }));
  const demoTicket = (withDemo.items ?? []).find((t) => t.isDemo);
  check("演示工单存在", Boolean(demoTicket));
  if (demoTicket) {
    const watchDemo = await action("setTicketWatcher",
      { ...A2, ticketId: demoTicket.id, watching: true });
    check("演示工单关注拒绝", watchDemo.status >= 400,
      errOf(watchDemo));
    await action("clearDemo", S);
  }

  // H：搜索认关注人 + 改名/移除/删单级联
  const searched = dataOf(await action("listTickets",
    { ...A1, search: "客服丙470" }));
  check("工单搜索认关注人姓名",
    (searched.items ?? []).some((x) => x.id === t3.id),
    JSON.stringify((searched.items ?? []).map((x) => x.id)));
  const accounts = dataOf(await action("listAccounts", S));
  const acctA3 = (accounts.items ?? [])
    .find((a) => a.agentName === "客服丙470");
  const acctA2 = (accounts.items ?? [])
    .find((a) => a.agentName === "客服乙470");
  await action("setTicketWatcher",
    { ...A2, ticketId: t3.id, watching: true });
  await action("updateAccount", { ...S, id: acctA3.id,
    name: "客服丙470新", role: "agent",
    email: "agent3-470@example.com" });
  const renamedRows = dbAll(
    "SELECT agent_name FROM ticket_watchers WHERE ticket_id = ?"
    + " AND agent_name LIKE '客服丙%'", t3.id);
  check("成员改名连带关注人",
    renamedRows[0]?.agent_name === "客服丙470新",
    JSON.stringify(renamedRows));
  await action("deleteAccount", { ...S, id: acctA2.id });
  const removedRows = dbAll(
    "SELECT COUNT(*) AS n FROM ticket_watchers"
    + " WHERE agent_name = '客服乙470'");
  check("移除成员删其关注行", removedRows[0]?.n === 0,
    JSON.stringify(removedRows));
  await action("deleteTicket", { ...S, id: t1.id });
  const deletedRows = dbAll(
    "SELECT COUNT(*) AS n FROM ticket_watchers WHERE ticket_id = ?",
    t1.id);
  check("删工单连带删关注行", deletedRows[0]?.n === 0,
    JSON.stringify(deletedRows));

  // I：审计只记工单编号
  const audit = dataOf(await action("listAuditLogs", S));
  const auditText = JSON.stringify(audit);
  check("设置关注人进操作审计且记工单编号",
    auditText.includes("设置工单关注人")
    && auditText.includes(`ticketId=#${t1.id}`),
    auditText.slice(0, 300));
} finally {
  if (proc) proc.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
