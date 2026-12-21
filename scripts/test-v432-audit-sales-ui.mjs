// v4.3.2 回归：重复会话合并（同一客户多开会话并入一条）。
// 改前实测（v4.3.1 本地服务）：同会员标识两条 waiting
// 会话并存，调 mergeConversations 400 未知接口——历史
// 割裂、双人可能同回一客户、列表统计双份。现强标识
// 合并迁入保留会话，被合并会话关闭标记、不进列表/
// 计数/统计/导出、不可复活。运行前先 build。
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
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
check("package.json 版本 4.3.2", JSON.parse(read("package.json")).version === "4.3.2");
check("update-core CURRENT_VERSION 4.3.2",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.3.2"'));
const site = read("website/index.html");
check("官网 v4.3.2 与 v4.3<em>.2</em> 且无旧版",
  site.includes("v4.3.2") && site.includes("v4.3<em>.2</em>")
  && !site.includes("v4.3.1"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.3.2、迁移至 0053",
  readme.includes("当前版本：**v4.3.2**")
  && readme.includes("## v4.3.2 发布说明")
  && readme.includes("迁移 0053_conversation_merge.sql"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.3.2",
  actions.indexOf('version: "4.3.2"') > 0
  && actions.indexOf('version: "4.3.2"') < actions.indexOf('version: "4.3.1"'));
check("AGENTS.md v4.3.2 口径行",
  read("AGENTS.md").includes("（v4.3.2）：重复会话合并唯一口径"));
check("服务端合并动作+强标识+已合并守卫",
  actions.includes("mergeConversations: defineAction")
  && actions.includes("sameStrongCustomerIdentity")
  && actions.includes("assertConversationNotMerged"));
check("runner 双会话锁",
  read("server/src/runner.ts").includes('actionName === "mergeConversations"'));
check("sdk-client 长动作登记",
  read("client/src/sdk-client.ts").includes('"mergeConversations"'));
check("迁移 0053 双份一致且含合并列与统计口径",
  existsSync(join(root, "drizzle/0053_conversation_merge.sql"))
  && read("drizzle/0053_conversation_merge.sql")
    === read("migrations/0053_conversation_merge.sql")
  && read("drizzle/0053_conversation_merge.sql").includes("merged_into_id")
  && read("drizzle/0053_conversation_merge.sql").includes("is_merged"));
const app = read("client/src/App.tsx");
check("前端合并入口与弹窗",
  app.includes("合并重复会话") && app.includes("确认把 #")
  && app.includes("合并不可撤销") && app.includes("已合并到会话"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v432-"));
const port = 43270 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => r.body.error ?? "";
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
      INITIAL_ADMIN_PASSWORD: "TestPass432!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.3.2", health?.version === "4.3.2", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass432!", "NewPass432!");
  const S = { sessionToken: admin };

  // A：同会员两条重复会话（保留=先开，重复=后开）
  const target = dataOf(await action("visitorStart",
    { visitorName: "重复客户432", memberId: "M432", contact: "13800000432" }));
  const source = dataOf(await action("visitorStart",
    { visitorName: "重复客户432", memberId: "m432", contact: "+86 138-0000-0432" }));
  await action("visitorSend", { conversationId: target.id,
    visitorToken: target.visitorToken, body: "保留会话问退款432" });
  await action("visitorSend", { conversationId: source.id,
    visitorToken: source.visitorToken, body: "重复会话问物流432" });
  await action("addInternalNote", { ...S, conversationId: source.id,
    body: "重复会话内部备注432" });
  const ticket = dataOf(await action("saveTicket", { ...S,
    title: "重复会话工单432", conversationId: source.id }));
  await action("setConversationFollow", { ...S,
    conversationId: source.id, following: true });
  await action("setConversationFollow", { ...S,
    conversationId: target.id, following: true });
  const remindEarly = new Date(Date.now() + 3600000).toISOString();
  const remindLate = new Date(Date.now() + 7200000).toISOString();
  await action("setConversationReminder", { ...S,
    conversationId: source.id, remindAt: remindEarly, note: "较早提醒432" });
  await action("setConversationReminder", { ...S,
    conversationId: target.id, remindAt: remindLate, note: "较晚提醒432" });
  await action("updateConversation", { ...S, id: source.id,
    tags: "物流432", note: "重复备注432" });
  await action("updateConversation", { ...S, id: target.id, tags: "退款432" });

  const statsBefore = dataOf(await action("stats", S));
  const listBefore = dataOf(await action("listConversations", S));
  check("合并前两条会话并存、统计 total=2",
    listBefore.conversations.filter((c) =>
      [target.id, source.id].includes(c.id)).length === 2
    && statsBefore.total === 2,
    JSON.stringify({ total: statsBefore.total }));

  // B：合并
  const merged = await action("mergeConversations",
    { ...S, sourceId: source.id, targetId: target.id });
  const md = dataOf(merged);
  check("合并成功并回报迁入量",
    merged.status === 200 && md.ok === true
    && md.movedMessages >= 3 && md.movedNotes === 1
    && md.movedTickets === 1, JSON.stringify(merged.body).slice(0, 300));

  const listAfter = dataOf(await action("listConversations", S));
  check("被合并会话移出列表、计数只认保留会话",
    !listAfter.conversations.some((c) => c.id === source.id)
    && listAfter.conversations.some((c) => c.id === target.id)
    && listAfter.counts.buckets.all === 1
    && listAfter.counts.statuses.closed === 0,
    JSON.stringify(listAfter.counts));
  const detail = dataOf(await action("getConversation",
    { ...S, id: target.id }));
  const bodies = detail.messages.map((m) => m.body).join("\n");
  check("保留会话含双方消息与合并留痕",
    bodies.includes("保留会话问退款432")
    && bodies.includes("重复会话问物流432")
    && bodies.includes(`重复会话 #${source.id} 合并到本会话`));
  check("标签合并、关注去重、提醒保留较早、工单迁入",
    detail.conversation.tags.includes("退款432")
    && detail.conversation.tags.includes("物流432")
    && detail.conversation.followers.length === 1
    && detail.conversation.myReminder?.note === "较早提醒432"
    && detail.conversation.linkedTickets.some((t) => t.id === ticket.id),
    JSON.stringify({ tags: detail.conversation.tags,
      followers: detail.conversation.followers,
      reminder: detail.conversation.myReminder,
      tickets: detail.conversation.linkedTickets }));
  const notesAfter = dataOf(await action("listInternalNotes",
    { ...S, conversationId: target.id }));
  check("内部备注迁入保留会话",
    JSON.stringify(notesAfter).includes("重复会话内部备注432"));

  const srcDetail = dataOf(await action("getConversation",
    { ...S, id: source.id }));
  check("被合并会话关闭标记、只剩合并提示",
    srcDetail.conversation.status === "closed"
    && srcDetail.conversation.mergedIntoId === target.id
    && srcDetail.conversation.mergedBy !== ""
    && srcDetail.messages.length === 1
    && srcDetail.messages[0].body.includes(`已合并到会话 #${target.id}`),
    JSON.stringify(srcDetail.conversation).slice(0, 300));
  const srcVisitor = dataOf(await action("getConversation",
    { id: source.id, visitorToken: source.visitorToken }));
  check("访客模式见合并去向不见操作人",
    srcVisitor.conversation.mergedIntoId === target.id
    && srcVisitor.conversation.mergedBy === "");

  const statsAfter = dataOf(await action("stats", S));
  check("统计只认保留会话、消息数随迁不双份",
    statsAfter.total === 1 && statsAfter.closed === 0
    && statsAfter.messageTotal === statsBefore.messageTotal + 1,
    JSON.stringify({ before: statsBefore.messageTotal,
      after: statsAfter.messageTotal, total: statsAfter.total,
      closed: statsAfter.closed }));
  const exported = dataOf(await action("exportConversationsCsv", S));
  check("会话导出不含被合并会话",
    exported.count === 1
    && !exported.csv.split("\r\n").some((l) =>
      l.startsWith(`${source.id},`)),
    JSON.stringify({ count: exported.count }));

  // C：已合并不可复活（访客/客服/批量/关注/提醒/备注）
  const vSend = await action("visitorSend", { conversationId: source.id,
    visitorToken: source.visitorToken, body: "合并后还想说话432" });
  const reopen = await action("updateConversation",
    { ...S, id: source.id, status: "waiting" });
  const follow = await action("setConversationFollow",
    { ...S, conversationId: source.id, following: true });
  const remind = await action("setConversationReminder", { ...S,
    conversationId: source.id, remindAt: remindLate, note: "x" });
  const note = await action("addInternalNote",
    { ...S, conversationId: source.id, body: "合并后备注432" });
  const batch = dataOf(await action("batchUpdateConversations",
    { ...S, ids: [source.id], action: "close" }));
  check("已合并会话访客留言/重开/关注/提醒/备注全拒、批量记失败",
    [vSend, reopen, follow, remind, note].every((r) => r.status !== 200)
    && errOf(vSend).includes("已合并到会话")
    && batch.failed?.length === 1
    && batch.failed[0].reason.includes("已合并"),
    JSON.stringify([vSend.status, reopen.status, follow.status,
      remind.status, note.status, batch]));
  const again = await action("mergeConversations",
    { ...S, sourceId: source.id, targetId: target.id });
  check("重复合并同一会话被拒", again.status !== 200
    && errOf(again).includes("已合并"), errOf(again));

  // D：强标识与目标校验
  const sameNameA = dataOf(await action("visitorStart",
    { visitorName: "同名客户432", memberId: "A432" }));
  const sameNameB = dataOf(await action("visitorStart",
    { visitorName: "同名客户432", memberId: "B432" }));
  const sameNameMerge = await action("mergeConversations",
    { ...S, sourceId: sameNameB.id, targetId: sameNameA.id });
  check("只同名不同强标识拒绝合并防串话",
    sameNameMerge.status !== 200
    && errOf(sameNameMerge).includes("不能确认是同一客户"),
    errOf(sameNameMerge));
  const selfMerge = await action("mergeConversations",
    { ...S, sourceId: sameNameA.id, targetId: sameNameA.id });
  check("合并到自己被拒", selfMerge.status !== 200
    && errOf(selfMerge).includes("它自己"), errOf(selfMerge));
  const closedTarget = dataOf(await action("visitorStart",
    { visitorName: "关闭目标432", memberId: "C432" }));
  const closedSource = dataOf(await action("visitorStart",
    { visitorName: "关闭目标432", memberId: "C432" }));
  await action("updateConversation",
    { ...S, id: closedTarget.id, status: "closed" });
  const closedMerge = await action("mergeConversations",
    { ...S, sourceId: closedSource.id, targetId: closedTarget.id });
  check("保留会话已结束拒绝合并",
    closedMerge.status !== 200
    && errOf(closedMerge).includes("保留会话已结束"),
    errOf(closedMerge));
  const contactOnlyA = dataOf(await action("visitorStart",
    { visitorName: "联系方式客户432", contact: "13900000432" }));
  const contactOnlyB = dataOf(await action("visitorStart",
    { visitorName: "换名客户432", contact: "+86 139-0000-0432" }));
  const contactMerge = await action("mergeConversations",
    { ...S, sourceId: contactOnlyB.id, targetId: contactOnlyA.id });
  check("联系方式归一相同（+86/分隔）可合并",
    contactMerge.status === 200 && dataOf(contactMerge).ok === true,
    JSON.stringify(contactMerge.body).slice(0, 200));

  // E：权限——他人接待中的会话普通客服不能偷合
  await action("createAccount", { ...S, account: "agent432@example.com",
    name: "客服432", role: "agent", password: "AgentInit432!" });
  await action("createAccount", { ...S, account: "agent432b@example.com",
    name: "客服432乙", role: "agent", password: "AgentInit432b!" });
  const agentA = await loginAs("agent432@example.com", "AgentInit432!",
    "AgentPass432!");
  const agentB = await loginAs("agent432b@example.com", "AgentInit432b!",
    "AgentPass432b!");
  const permTarget = dataOf(await action("visitorStart",
    { visitorName: "权限客户432", memberId: "P432" }));
  const permSource = dataOf(await action("visitorStart",
    { visitorName: "权限客户432", memberId: "P432" }));
  await action("visitorSend", { conversationId: permTarget.id,
    visitorToken: permTarget.visitorToken, body: "权限测试432" });
  await action("updateConversation", { sessionToken: agentA,
    id: permTarget.id, status: "active", intent: "accept" });
  const stealMerge = await action("mergeConversations",
    { sessionToken: agentB, sourceId: permSource.id,
      targetId: permTarget.id });
  check("他人接待中的保留会话普通客服不能合并",
    stealMerge.status !== 200
    && errOf(stealMerge).includes("只有双方接待客服本人或管理员"),
    errOf(stealMerge));
  const ownMerge = await action("mergeConversations",
    { sessionToken: agentA, sourceId: permSource.id,
      targetId: permTarget.id });
  check("接待人本人可合并无人接待的重复会话",
    ownMerge.status === 200 && dataOf(ownMerge).ok === true,
    JSON.stringify(ownMerge.body).slice(0, 200));
  const anonMerge = await action("mergeConversations",
    { sessionToken: "", sourceId: sameNameB.id, targetId: sameNameA.id });
  check("未登录合并被拒", anonMerge.status !== 200);
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
