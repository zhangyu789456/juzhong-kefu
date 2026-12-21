// v4.5.6 回归：访客预约回访（排队久/非工作时间不用
// 干等，留联系方式与期望时刻，客服认领后回访）。
// 改前实测（v4.5.5 本地服务）：访客建会话成功后调
// requestCallback、客服调 listCallbackRequests/
// claimCallbackRequest 均回 400 未知接口，会话详情无
// callbackRequest 字段；「明天下午打我电话」只能写进
// 聊天正文靠客服自己记。现预约只经 requestCallback、
// 认领/释放/完成/取消只经四动作（迁移 0070）。
// 运行前先 build。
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
check("package.json 版本 4.5.6",
  JSON.parse(read("package.json")).version === "4.5.6");
check("update-core CURRENT_VERSION 4.5.6",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.5.6"'));
const site = read("website/index.html");
check("官网 v4.5.6 与 v4.5<em>.6</em> 且无旧版、含访客预约回访说明",
  site.includes("v4.5.6") && site.includes("v4.5<em>.6</em>")
  && !site.includes("v4.5.5") && site.includes("访客预约回访"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.5.6、迁移至 0070",
  readme.includes("当前版本：**v4.5.6**")
  && readme.includes("## v4.5.6 发布说明")
  && readme.includes("0070_callback_requests.sql")
  && readme.includes("drizzle/0001–0070"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.5.6",
  actions.indexOf('version: "4.5.6"') > 0
  && actions.indexOf('version: "4.5.6"')
    < actions.indexOf('version: "4.5.5"'));
check("AGENTS.md v4.5.6 口径行",
  read("AGENTS.md").includes("（v4.5.6）：访客预约回访唯一口径"));
check("唯一口径接线（五动作+脱敏+逾期扫描+合并/擦除连带）",
  actions.includes("requestCallback: defineAction")
  && actions.includes("listCallbackRequests: defineAction")
  && actions.includes("claimCallbackRequest: defineAction")
  && actions.includes("scanOverdueCallbacks")
  && actions.includes("maskCallbackContact")
  && actions.includes('"scheduled_messages", "callback_requests"'));
check("迁移 0070 双份一致",
  read("drizzle/0070_callback_requests.sql")
    === read("migrations/0070_callback_requests.sql")
  && read("drizzle/0070_callback_requests.sql")
    .includes("CREATE TABLE IF NOT EXISTS callback_requests")
  && read("drizzle/0070_callback_requests.sql")
    .includes("callback_requests_active_uq"));
const app = read("client/src/App.tsx");
check("前端访客两窗预约条+工单页回访队列+列表行标",
  (app.match(/<CallbackBar/g) ?? []).length === 2
  && app.includes("预约回访队列")
  && app.includes("认领回访")
  && app.includes("c.callbackRequest"));
check("访客窗预约文案 8 语言",
  (read("client/src/i18n.tsx").match(/callbackPending:/g) ?? []).length === 9);
const runner = read("server/src/runner.ts");
check("审计/只读/访客敏感限流登记预约回访五动作",
  runner.includes('requestCallback: "访客预约回访"')
  && runner.includes('"listCallbackRequests", // v4.5.6')
  && runner.includes('"requestCallback",\n]);')
  && runner.includes('"cancelCallbackRequest", // v4.5.6'));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v456-"));
const port = 45600 + Math.floor(Math.random() * 300);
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
const iso = (ms) => new Date(ms).toISOString();

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass456!",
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
  check("/health 版本 4.5.6", health?.version === "4.5.6",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs(
    "admin", "TestPass456!", "NewPass456!") };
  for (const [acc, name] of [["a456@example.com", "客服甲456"],
    ["b456@example.com", "客服乙456"]]) {
    await action("createAccount", { ...S, account: acc, name,
      role: "agent", password: "AgentInit456!" });
  }
  const A = { sessionToken: await loginAs(
    "a456@example.com", "AgentInit456!", "AgentPass456!") };
  const B = { sessionToken: await loginAs(
    "b456@example.com", "AgentInit456!", "AgentPass456!") };

  // 访客预约：成功、访客脱敏、客服原文、管理员通知不带联系方式
  const conv = dataOf(await action("visitorStart",
    { visitorName: "回访访客456", contact: "13800004560" }));
  const req1 = await action("requestCallback", {
    conversationId: conv.id, visitorToken: conv.visitorToken,
    contact: "13800004560", preferredAt: iso(Date.now() + 3600000),
    topic: "想了解专业版报价" });
  const cb1 = dataOf(req1).callback;
  check("访客预约成功（待认领、访客侧联系方式脱敏）",
    req1.status === 200 && cb1?.status === "pending"
    && cb1?.contact === "138***60" && dataOf(req1).updated === false,
    errOf(req1) + JSON.stringify(cb1));
  const detailAgent = dataOf(await action("getConversation",
    { ...A, id: conv.id }));
  const detailVisitor = dataOf(await action("getConversation",
    { id: conv.id, visitorToken: conv.visitorToken }));
  check("详情客服见联系方式原文、访客只见脱敏与状态",
    detailAgent.conversation?.callbackRequest?.contact === "13800004560"
    && detailVisitor.conversation?.callbackRequest?.contact === "138***60"
    && detailVisitor.conversation?.callbackRequest?.outcome === "",
    JSON.stringify(detailVisitor.conversation?.callbackRequest));
  check("预约留系统消息确认",
    (detailVisitor.messages ?? []).some((m) => m.sender === "system"
      && m.body.includes("已收到您的预约回访")),
    JSON.stringify((detailVisitor.messages ?? []).map((m) => m.body)));
  const adminNotices = dataOf(await action("listNotifications", S));
  check("管理员收预约通知且通知不带联系方式",
    (adminNotices.items ?? []).some((n) => n.title === "新的预约回访"
      && !n.body.includes("13800004560")),
    JSON.stringify(adminNotices.items?.map((n) => n.title)));
  const listB = dataOf(await action("listCallbackRequests", B));
  check("待认领池全员可见原文、计数准确",
    listB.items?.some((x) => x.id === cb1.id
      && x.contact === "13800004560")
    && listB.counts?.pending === 1 && listB.counts?.claimed === 0,
    JSON.stringify(listB.counts));

  // 待认领改期=更新同一条；非法时刻/联系方式/伪造令牌拒绝
  const req2 = await action("requestCallback", {
    conversationId: conv.id, visitorToken: conv.visitorToken,
    contact: "13800004560", preferredAt: iso(Date.now() + 7200000),
    topic: "改到两小时后" });
  check("待认领再约即改期同一条",
    req2.status === 200 && dataOf(req2).updated === true
    && dataOf(req2).callback?.id === cb1.id
    && dataOf(req2).callback?.topic === "改到两小时后", errOf(req2));
  const bads = [
    await action("requestCallback", { conversationId: conv.id,
      visitorToken: conv.visitorToken, contact: "13800004560",
      preferredAt: iso(Date.now() - 3600000) }),
    await action("requestCallback", { conversationId: conv.id,
      visitorToken: conv.visitorToken, contact: "13800004560",
      preferredAt: iso(Date.now() + 15 * 86400000) }),
    await action("requestCallback", { conversationId: conv.id,
      visitorToken: conv.visitorToken, contact: "abc",
      preferredAt: iso(Date.now() + 3600000) }),
    await action("requestCallback", { conversationId: conv.id,
      visitorToken: "forged-token-456", contact: "13800004560",
      preferredAt: iso(Date.now() + 3600000) }),
  ];
  check("过去/超14天/无效联系方式/伪造令牌一律拒绝",
    bads.every((r) => r.status >= 400), bads.map(errOf).join(" | "));

  // 认领防同抢、幂等、已认领访客改期拒绝、他人脱敏与越权拒绝
  const claimA = await action("claimCallbackRequest", { ...A, id: cb1.id });
  const claimB = await action("claimCallbackRequest", { ...B, id: cb1.id });
  const claimAgain = await action("claimCallbackRequest",
    { ...A, id: cb1.id });
  check("认领成功、他人同抢拒绝点名、本人重复认领幂等",
    claimA.status === 200
    && dataOf(claimA).callback?.claimedBy === "客服甲456"
    && claimB.status >= 400
    && JSON.stringify(claimB.body).includes("客服甲456")
    && claimAgain.status === 200,
    [claimA, claimB, claimAgain].map(errOf).join(" | "));
  const reqClaimed = await action("requestCallback", {
    conversationId: conv.id, visitorToken: conv.visitorToken,
    contact: "13800004560", preferredAt: iso(Date.now() + 3600000) });
  const listB2 = dataOf(await action("listCallbackRequests", B));
  const completeByB = await action("completeCallbackRequest",
    { ...B, id: cb1.id, outcome: "乙越权完成" });
  const releaseByB = await action("releaseCallbackRequest",
    { ...B, id: cb1.id });
  check("已认领访客改期拒绝、他人清单脱敏、越权完成/释放拒绝",
    reqClaimed.status >= 400
    && listB2.items?.find((x) => x.id === cb1.id)?.contact === "138***60"
    && completeByB.status >= 400 && releaseByB.status >= 400,
    [reqClaimed, completeByB, releaseByB].map(errOf).join(" | "));

  // 释放回池→待认领不能直接完成→乙认领完成→完结历史隔离
  const releaseA = await action("releaseCallbackRequest",
    { ...A, id: cb1.id });
  const completePending = await action("completeCallbackRequest",
    { ...B, id: cb1.id, outcome: "未认领直接完成" });
  const claimB2 = await action("claimCallbackRequest", { ...B, id: cb1.id });
  const completeB = await action("completeCallbackRequest",
    { ...B, id: cb1.id, outcome: "已电话沟通专业版报价" });
  check("释放回池、待认领先认领再完成、认领人完成记结果",
    releaseA.status === 200
    && dataOf(releaseA).callback?.status === "pending"
    && completePending.status >= 400
    && claimB2.status === 200 && completeB.status === 200
    && dataOf(completeB).callback?.status === "done"
    && dataOf(completeB).callback?.outcome === "已电话沟通专业版报价",
    [releaseA, completePending, completeB].map(errOf).join(" | "));
  const detailAfterDone = dataOf(await action("getConversation",
    { id: conv.id, visitorToken: conv.visitorToken }));
  const doneListA = dataOf(await action("listCallbackRequests",
    { ...A, status: "done" }));
  const doneListAdmin = dataOf(await action("listCallbackRequests",
    { ...S, status: "done" }));
  check("完成后访客详情无未完结预约、完结历史只给认领人/管理员",
    detailAfterDone.conversation?.callbackRequest === null
    && !(doneListA.items ?? []).some((x) => x.id === cb1.id)
    && (doneListAdmin.items ?? []).some((x) => x.id === cb1.id
      && x.contact === "13800004560"),
    JSON.stringify({ a: doneListA.total, admin: doneListAdmin.total }));

  // 取消口径：待认领普通客服不能取消、管理员可取消；访客取消后可再约
  const conv2 = dataOf(await action("visitorStart",
    { visitorName: "取消访客456", contact: "13900004561" }));
  const cb2 = dataOf(await action("requestCallback", {
    conversationId: conv2.id, visitorToken: conv2.visitorToken,
    contact: "13900004561", preferredAt: iso(Date.now() + 3600000) }))
    .callback;
  const cancelByAgent = await action("cancelCallbackRequest",
    { ...B, id: cb2.id, conversationId: conv2.id });
  const cancelByAdmin = await action("cancelCallbackRequest",
    { ...S, id: cb2.id, conversationId: conv2.id });
  const conv3 = dataOf(await action("visitorStart",
    { visitorName: "自取消访客456", contact: "13900004562" }));
  await action("requestCallback", {
    conversationId: conv3.id, visitorToken: conv3.visitorToken,
    contact: "13900004562", preferredAt: iso(Date.now() + 3600000) });
  const cancelByVisitor = await action("cancelCallbackRequest", {
    conversationId: conv3.id, visitorToken: conv3.visitorToken });
  const reRequest = await action("requestCallback", {
    conversationId: conv3.id, visitorToken: conv3.visitorToken,
    contact: "13900004562", preferredAt: iso(Date.now() + 5400000) });
  check("待认领普通客服取消拒绝/管理员可取消、访客取消后可重新预约",
    cancelByAgent.status >= 400 && cancelByAdmin.status === 200
    && cancelByVisitor.status === 200 && reRequest.status === 200
    && dataOf(reRequest).callback?.status === "pending",
    [cancelByAgent, cancelByAdmin, cancelByVisitor, reRequest]
      .map(errOf).join(" | "));

  // 访客无清单入口；逾期懒扫描通知且不重复
  const visitorList = await action("listCallbackRequests",
    { sessionToken: "" });
  const db = new Database(join(work, "data", "juzhong.db"));
  const cb3 = dataOf(reRequest).callback;
  db.query(`UPDATE callback_requests SET preferred_at=?, reminded_at=NULL
    WHERE id=?`).run(Date.now() - 3600000, cb3.id);
  const notices1 = dataOf(await action("listNotifications", S));
  const overdueCount1 = (notices1.items ?? [])
    .filter((n) => n.title === "预约回访已逾期未处理").length;
  await action("listNotifications", S);
  const notices2 = dataOf(await action("listNotifications", S));
  const overdueCount2 = (notices2.items ?? [])
    .filter((n) => n.title === "预约回访已逾期未处理").length;
  const listOverdue = dataOf(await action("listCallbackRequests", S));
  check("访客无清单入口、逾期通知管理员一次不重复、清单标逾期",
    visitorList.status >= 400 && overdueCount1 === 1
    && overdueCount2 === 1
    && listOverdue.items?.find((x) => x.id === cb3.id)?.overdue === true
    && listOverdue.counts?.overdue >= 1,
    JSON.stringify({ overdueCount1, overdueCount2,
      counts: listOverdue.counts }));

  // 合并：双方都有未完结预约，保留会话为准、被合并取消留痕迁入
  const mTarget = dataOf(await action("visitorStart",
    { visitorName: "合并客户456", contact: "13700004563",
      memberId: "M456" }));
  const mSource = dataOf(await action("visitorStart",
    { visitorName: "合并客户456", contact: "13700004563",
      memberId: "M456" }));
  const cbT = dataOf(await action("requestCallback", {
    conversationId: mTarget.id, visitorToken: mTarget.visitorToken,
    contact: "13700004563", preferredAt: iso(Date.now() + 3600000),
    topic: "保留会话预约" })).callback;
  const cbS = dataOf(await action("requestCallback", {
    conversationId: mSource.id, visitorToken: mSource.visitorToken,
    contact: "13700004563", preferredAt: iso(Date.now() + 7200000),
    topic: "被合并预约" })).callback;
  const merged = await action("mergeConversations",
    { ...S, sourceId: mSource.id, targetId: mTarget.id });
  const mergedDetail = dataOf(await action("getConversation",
    { ...S, id: mTarget.id }));
  const cancelledList = dataOf(await action("listCallbackRequests",
    { ...S, status: "cancelled", search: "合并客户456" }));
  check("合并后保留会话预约为准、被合并预约取消留痕迁入保留会话",
    merged.status === 200
    && mergedDetail.conversation?.callbackRequest?.id === cbT.id
    && (cancelledList.items ?? []).some((x) => x.id === cbS.id
      && x.conversationId === mTarget.id
      && x.outcome.includes("重复会话合并")),
    errOf(merged) + JSON.stringify(cancelledList.items));
  const reqMerged = await action("requestCallback", {
    conversationId: mSource.id, visitorToken: mSource.visitorToken,
    contact: "13700004563", preferredAt: iso(Date.now() + 3600000) });
  check("已合并会话预约拒绝（请到保留会话）",
    reqMerged.status >= 400, errOf(reqMerged));

  // 擦除：预览计数含预约、擦除后预约消失
  const preview = dataOf(await action("previewCustomerErasure",
    { ...S, customerKey: "member:M456" }));
  const erased = await action("eraseCustomerData",
    { ...S, customerKey: "member:M456", confirmName: "合并客户456" });
  const afterErase = dataOf(await action("listCallbackRequests",
    { ...S, status: "all", search: "合并客户456" }));
  check("客户擦除预览计预约、擦除后预约联系方式一并删除",
    preview.callbackRequests >= 2 && erased.status === 200
    && (afterErase.items ?? []).length === 0,
    JSON.stringify({ preview: preview.callbackRequests,
      erased: errOf(erased), left: afterErase.total }));

  // 审计：预约动作留痕且不记联系方式
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "预约回访" }));
  const auditText = JSON.stringify(audit);
  check("操作审计含预约回访动作且不记联系方式",
    (audit.items ?? []).some((x) => x.action === "requestCallback"
      || x.label === "访客预约回访")
    && !auditText.includes("13800004560"),
    auditText.slice(0, 300));
  db.close();
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
