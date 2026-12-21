// v4.5.0 回归：重复工单合并（同一客户重复建单并成一张
// 跟进）。改前实测（v4.4.9 本地服务）：建两张同联系方式
// 重复工单调 mergeTickets 回 400 未知接口，只能手动关单
// 丢记录。现 mergeTickets 同步事务合并、源单标已合并只作
// 历史不计 SLA 办结。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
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
check("package.json 版本 4.5.0",
  JSON.parse(read("package.json")).version === "4.5.0");
check("update-core CURRENT_VERSION 4.5.0",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.5.0"'));
const site = read("website/index.html");
check("官网 v4.5.0 与 v4.5<em>.0</em> 且无旧版、含重复工单合并说明",
  site.includes("v4.5.0") && site.includes("v4.5<em>.0</em>")
  && !site.includes("v4.4.9") && site.includes("重复工单合并"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.5.0、迁移至 0064",
  readme.includes("当前版本：**v4.5.0**")
  && readme.includes("## v4.5.0 发布说明")
  && readme.includes("0064_ticket_merged_into.sql"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.5.0",
  actions.indexOf('version: "4.5.0"') > 0
  && actions.indexOf('version: "4.5.0"')
    < actions.indexOf('version: "4.4.9"'));
check("AGENTS.md v4.5.0 口径行",
  read("AGENTS.md").includes("（v4.5.0）：重复工单合并唯一口径"));
check("唯一口径接线（mergeTickets+已合并守卫+列表下发）",
  actions.includes("mergeTickets: defineAction")
  && actions.includes("function assertTicketNotMerged")
  && actions.includes("mergedIntoTitle"));
check("迁移 0064 双份一致",
  read("drizzle/0064_ticket_merged_into.sql")
    === read("migrations/0064_ticket_merged_into.sql")
  && read("drizzle/0064_ticket_merged_into.sql")
    .includes("ADD COLUMN merged_into_id"));
check("runner 审计标签 mergeTickets",
  read("server/src/runner.ts")
    .includes('mergeTickets: "合并重复工单"'));
const app = read("client/src/App.tsx");
check("前端合并入口+二次确认+已合并徽标接线",
  app.includes("合并到…")
  && app.includes("api.mergeTickets")
  && app.includes("确认合并")
  && app.includes("已合并到工单 #"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v450-"));
const port = 45000 + Math.floor(Math.random() * 300);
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
      INITIAL_ADMIN_PASSWORD: "TestPass450!",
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
  check("/health 版本 4.5.0", health?.version === "4.5.0",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs(
    "admin", "TestPass450!", "NewPass450!") };
  await action("createAccount", { ...S,
    account: "a450@example.com", name: "客服甲450",
    role: "agent", password: "AgentInit450!" });
  await action("createAccount", { ...S,
    account: "b450@example.com", name: "客服乙450",
    role: "agent", password: "AgentInit450!" });
  const A = { sessionToken: await loginAs(
    "a450@example.com", "AgentInit450!", "AgentPass450!") };
  const B = { sessionToken: await loginAs(
    "b450@example.com", "AgentInit450!", "AgentPass450!") };
  const list = async (who = S, extra = {}) =>
    dataOf(await action("listTickets",
      { ...who, includeDemo: true, ...extra })).items ?? [];
  const byId = async (id, who = S) =>
    (await list(who)).find((t) => t.id === id);
  const noticesOf = async (who) =>
    dataOf(await action("listNotifications", who)).items ?? [];
  const mk = async (who, args) =>
    dataOf(await action("saveTicket", { ...who, ...args })).id;

  // 主场景：保留单甲负责/普通/无联系方式，重复单乙负责/
  // 紧急/处理中/带联系方式与备注
  const target = await mk(A, { title: "无法登录450（保留）",
    description: "保留单描述450", priority: "普通" });
  await action("claimTicket", { ...A, id: target, agentName: "客服甲450" });
  const source = await mk(B, { title: "无法登录450（重复）",
    description: "重复单描述450", contact: "13800004500",
    priority: "紧急" });
  await action("claimTicket", { ...B, id: source, agentName: "客服乙450" });
  await action("updateTicketStatus", { ...B, id: source,
    status: "处理中", agentName: "客服乙450" });
  await action("addTicketNote", { ...B, id: source,
    agentName: "客服乙450", body: "已电话核实450" });
  const beforeT = await byId(target), beforeS = await byId(source);

  // 权限：甲不能合并乙名下的重复单；访客无入口；合并到自己拒绝
  const byOther = await action("mergeTickets",
    { ...A, sourceId: source, targetId: target });
  check("普通客服不能合并他人名下工单",
    byOther.status >= 400 && errOf(byOther).includes("认领"),
    errOf(byOther));
  const byVisitor = await action("mergeTickets",
    { sourceId: source, targetId: target });
  check("访客无合并入口", byVisitor.status >= 400, errOf(byVisitor));
  const selfMerge = await action("mergeTickets",
    { ...S, sourceId: target, targetId: target });
  check("不能合并到自己",
    selfMerge.status >= 400 && errOf(selfMerge).includes("自己"),
    errOf(selfMerge));
  check("拒绝后两单原样未动",
    (await byId(source))?.status === "处理中"
    && (await byId(target))?.priority === "普通");

  // 管理员合并成功：字段互补/取高/取早/记录迁入/源单留痕
  const merged = dataOf(await action("mergeTickets",
    { ...S, sourceId: source, targetId: target }));
  const afterT = await byId(target), afterS = await byId(source);
  check("合并成功回迁入计数",
    merged.ok === true && merged.movedEvents >= 3
    && merged.owner === "客服甲450", JSON.stringify(merged));
  check("保留单优先级取高、状态取靠前、联系方式互补、描述追加",
    afterT?.priority === "紧急" && afterT?.status === "处理中"
    && afterT?.contact === "13800004500"
    && afterT?.description.includes("保留单描述450")
    && afterT?.description.includes("重复单描述450")
    && afterT?.description.includes(`合并自工单 #${source}`),
    JSON.stringify(afterT).slice(0, 300));
  check("SLA 到期取两单较早者不放松",
    afterT?.slaResolveDueAt
      === [beforeT.slaResolveDueAt, beforeS.slaResolveDueAt].sort()[0]
    && afterT?.slaFirstResponseDueAt
      === [beforeT.slaFirstResponseDueAt,
        beforeS.slaFirstResponseDueAt].sort()[0]);
  check("处理记录逐条迁入标来源、认原操作人",
    afterT?.events.some((e) => e.detail.includes("已电话核实450")
      && e.detail.includes(`合并自工单 #${source}`)
      && e.operator === "客服乙450")
    && afterT?.events.some((e) => e.detail.includes("已合并重复工单")));
  check("源单关闭标已合并、不记解决时刻、SLA 不报逾期",
    afterS?.status === "已关闭" && afterS?.mergedIntoId === target
    && afterS?.mergedIntoTitle.includes("保留")
    && afterS?.slaResolvedAt === null && afterS?.sla === "normal",
    JSON.stringify(afterS).slice(0, 300));
  check("搜索保留单标题能找到已合并源单",
    (await list(S, { search: "无法登录450（保留）" }))
      .some((t) => t.id === source));
  check("保留单负责人与原负责人收合并通知",
    (await noticesOf(A)).some((n) => JSON.stringify(n).includes("重复工单已合并"))
    && (await noticesOf(B)).some((n) => JSON.stringify(n).includes("重复工单已合并")));

  // 已合并源单各入口守卫
  const editMerged = await action("saveTicket", { ...S, id: source,
    title: "改名复活450", status: "已关闭" });
  const claimMerged = await action("claimTicket",
    { ...A, id: source, agentName: "客服甲450" });
  const noteMerged = await action("addTicketNote", { ...S, id: source,
    agentName: "管理员", body: "补备注450" });
  const statusMerged = await action("updateTicketStatus",
    { ...S, id: source, status: "已关闭", agentName: "管理员" });
  const remerge = await action("mergeTickets",
    { ...S, sourceId: source, targetId: target });
  const intoMerged = await action("mergeTickets",
    { ...S, sourceId: target, targetId: source });
  check("已合并源单编辑/认领/备注/改状态/再合并/作保留单全拒绝",
    [editMerged, claimMerged, noteMerged, statusMerged,
      remerge, intoMerged].every((r) => r.status >= 400
      && errOf(r).includes("已合并")),
    [editMerged, claimMerged, noteMerged, statusMerged,
      remerge, intoMerged].map(errOf).join(" | "));
  const batchMerged = dataOf(await action("batchUpdateTickets",
    { ...S, ids: [source], action: "priority", priority: "低" }));
  check("批量处理已合并源单逐条报失败",
    batchMerged.failed?.length === 1
    && batchMerged.failed[0].reason.includes("已合并"),
    JSON.stringify(batchMerged));

  // 状态/结构边界：已解决源单、已关闭保留单、子工单作保留单
  const resolved = await mk(S, { title: "已解决450" });
  await action("updateTicketStatus", { ...S, id: resolved,
    status: "已解决", agentName: "管理员" });
  const open1 = await mk(S, { title: "在办450甲" });
  const mergeResolved = await action("mergeTickets",
    { ...S, sourceId: resolved, targetId: open1 });
  check("已解决工单不合并",
    mergeResolved.status >= 400 && errOf(mergeResolved).includes("已办结"),
    errOf(mergeResolved));
  const closed1 = await mk(S, { title: "已关闭450" });
  await action("updateTicketStatus", { ...S, id: closed1,
    status: "已关闭", agentName: "管理员" });
  const mergeIntoClosed = await action("mergeTickets",
    { ...S, sourceId: open1, targetId: closed1 });
  check("不能并入已关闭保留单",
    mergeIntoClosed.status >= 400
    && errOf(mergeIntoClosed).includes("已办结"),
    errOf(mergeIntoClosed));

  // 子工单改挂：源单带子工单合并，子工单改挂保留单
  const parentSrc = await mk(S, { title: "重复父单450" });
  const child = await mk(S, { title: "仓库确认450", parentId: parentSrc });
  const parentTgt = await mk(S, { title: "保留父单450" });
  const mergeChildTarget = await action("mergeTickets",
    { ...S, sourceId: open1, targetId: child });
  check("子工单不能作保留单",
    mergeChildTarget.status >= 400
    && errOf(mergeChildTarget).includes("子工单"),
    errOf(mergeChildTarget));
  const mergedParent = dataOf(await action("mergeTickets",
    { ...S, sourceId: parentSrc, targetId: parentTgt }));
  check("子工单随合并改挂保留单并留痕",
    mergedParent.movedChildren === 1
    && (await byId(child))?.parentId === parentTgt
    && (await byId(parentTgt))?.childTotal === 1
    && (await byId(child))?.events.some(
      (e) => e.detail.includes("改挂保留工单")),
    JSON.stringify(mergedParent));

  // 源单是子工单：合并后父单子工单全部完成、通知父单负责人
  const parent2 = await mk(A, { title: "父单二450" });
  await action("claimTicket", { ...A, id: parent2, agentName: "客服甲450" });
  const child2 = await mk(S, { title: "重复子单450", parentId: parent2 });
  const tgt2 = await mk(S, { title: "保留单二450" });
  await action("mergeTickets", { ...S, sourceId: child2, targetId: tgt2 });
  check("子工单合并关闭后父单进度完成并通知负责人",
    (await byId(parent2))?.childOpen === 0
    && (await byId(parent2))?.childDone === 1
    && (await noticesOf(A)).some(
      (n) => JSON.stringify(n).includes("子工单全部完成")));

  // 访客关联：访客留言单并入无对话保留单，保留单继承
  // 关联对话、访客收合并系统消息
  const conv = dataOf(await action("visitorStart", {
    visitorName: "访客450", contact: "13600004500", channel: "网站" }));
  const visitorTicket = dataOf(await action("saveTicket", {
    visitorToken: conv.visitorToken, conversationId: conv.id,
    title: "访客留言重复450", contact: "13600004500" })).id;
  const tgt3 = await mk(S, { title: "保留单三450" });
  await action("mergeTickets",
    { ...S, sourceId: visitorTicket, targetId: tgt3 });
  const detail = dataOf(await action("getConversation",
    { id: conv.id, visitorToken: conv.visitorToken }));
  check("保留单继承关联对话、访客收合并提示",
    (await byId(tgt3))?.conversationId === conv.id
    && (detail.messages ?? []).some((m) => m.sender === "system"
      && m.body.includes(`工单 #${visitorTicket}`)
      && m.body.includes("合并处理")),
    JSON.stringify(detail.messages ?? []).slice(0, 300));

  // 演示隔离：演示与真实不混并、两张演示可合并练习不发通知
  const db = new Database(join(work, "data", "juzhong.db"));
  const nowMs = Date.now();
  const demoSrc = Number(db.query(
    "INSERT INTO tickets (title, is_demo, created_at, updated_at) VALUES ('演示重复450', 1, ?, ?) RETURNING id")
    .get(nowMs, nowMs).id);
  const demoTgt = Number(db.query(
    "INSERT INTO tickets (title, is_demo, created_at, updated_at) VALUES ('演示保留450', 1, ?, ?) RETURNING id")
    .get(nowMs, nowMs).id);
  const mixMerge = await action("mergeTickets",
    { ...S, sourceId: demoSrc, targetId: tgt3 });
  check("演示与真实不混并",
    mixMerge.status >= 400 && errOf(mixMerge).includes("演示"),
    errOf(mixMerge));
  const noticesBefore = (await noticesOf(A)).length;
  const demoMerged = dataOf(await action("mergeTickets",
    { ...S, sourceId: demoSrc, targetId: demoTgt }));
  check("两张演示可合并练习且不发真实通知",
    demoMerged.ok === true
    && (await byId(demoSrc))?.mergedIntoId === demoTgt
    && (await noticesOf(A)).length === noticesBefore);
  await action("clearDemo", S);
  check("清演示删演示合并单、真实保留单保留",
    !(await byId(demoSrc)) && !(await byId(demoTgt))
    && Boolean(await byId(target)));

  // CSV 导出含已合并列；删保留单解除源单标记保留历史
  const csv = dataOf(await action("exportTicketsCsv", { ...S }));
  check("工单 CSV 导出含已合并到工单ID列与值",
    csv.csv?.includes("已合并到工单ID")
    && csv.csv?.includes(`,${target},`),
    (csv.csv ?? "").slice(0, 200));
  await action("deleteTicket", { ...S, id: target });
  const orphan = await byId(source);
  check("删保留单后源单解除合并标记、保持已关闭并留记录",
    orphan?.mergedIntoId === null && orphan?.status === "已关闭"
    && orphan?.events.some((e) => e.detail.includes("解除合并标记")),
    JSON.stringify(orphan).slice(0, 300));

  // 审计：只记编号与计数，不记标题/联系方式
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "合并重复工单" }));
  const auditText = JSON.stringify(audit);
  check("合并进审计且不记标题联系方式",
    (audit.items ?? []).some((x) => x.action === "mergeTickets")
    && !auditText.includes("无法登录450")
    && !auditText.includes("13800004500"),
    auditText.slice(0, 400));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
