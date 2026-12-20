// v4.2.2 回归：关联工单进度回流访客会话。
// 改前实测（v4.2.1 本地服务）：访客留言建工单后客服推进
// 处理中→已解决，访客详情 linkedTickets 为 undefined、
// 消息流只有开场白，工单已解决访客毫无感知。
// 现状态变更两入口统一落系统消息回流、详情下发
// linkedTickets、访客窗常驻进度条；演示/低分内部跟进
// 不回流访客。运行前先 build。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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
check("package.json 版本 4.2.2", JSON.parse(read("package.json")).version === "4.2.2");
check("update-core CURRENT_VERSION 4.2.2",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.2.2"'));
const site = read("website/index.html");
check("官网 v4.2.2 与 v4.2<em>.2</em> 且无旧版",
  site.includes("v4.2.2") && site.includes("v4.2<em>.2</em>") && !site.includes("4.2.1"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.2.2、无迁移 0049 不变",
  readme.includes("当前版本：**v4.2.2**") && readme.includes("## v4.2.2 发布说明")
  && readme.includes("drizzle/0001–0049"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.2.2",
  actions.indexOf('version: "4.2.2"') > 0
  && actions.indexOf('version: "4.2.2"') < actions.indexOf('version: "4.2.1"'));
check("AGENTS.md v4.2.2 口径行",
  read("AGENTS.md").includes("（v4.2.2）：关联工单进度回流唯一口径"));
check("服务端统一回流助手+两入口接线+详情下发",
  actions.includes("async function notifyLinkedTicketStatus(")
  && actions.includes("await notifyLinkedTicketStatus(ctx, ticket, ticket.status, args.status)")
  && actions.includes("{ ...existing, isDemo: adopted ? 0 : existing.isDemo }")
  && actions.includes("async function linkedTicketsOf(")
  && actions.includes("await linkedTicketsOf(ctx, row.id, visitorMode)")
  && actions.includes('ne(schema.tickets.source, "low_rating")'));
const app = read("client/src/App.tsx");
check("前端进度条两处访客窗+工作台副标题+工单页明示",
  (app.match(/<LinkedTicketBanner/g) ?? []).length === 2
  && app.includes("关联工单 ${conv.linkedTickets.map")
  && app.includes("演示工单与低分评价内部跟进工单不回流访客"));
const i18n = read("client/src/i18n.tsx");
check("访客工单进度文案 8 种语言",
  (i18n.match(/ticketProgress: \(id, status\)/g) ?? []).length === 8);
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
async function startServer(port) {
  const work = mkdtempSync(join(tmpdir(), "juzhong-v422-"));
  const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass422!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  const base = `http://127.0.0.1:${port}`;
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  const action = async (name, args) => {
    const r = await fetch(`${base}/actions`, { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: name, args }) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  return { work, proc, health, action,
    stop: async () => { proc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 500));
      rmSync(work, { recursive: true, force: true }); } };
}
const dataOf = (r) => r.body.data ?? {};

const srv = await startServer(42280 + Math.floor(Math.random() * 20));
try {
  check("/health 版本 4.2.2", srv.health?.version === "4.2.2",
    JSON.stringify(srv.health));
  const login = dataOf(await srv.action("login",
    { account: "admin", password: "TestPass422!" }));
  if (login.user?.mustChangePassword) {
    await srv.action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass422!", newPassword: "NewPass422!",
      confirmPassword: "NewPass422!" });
  }
  const S = { sessionToken: login.sessionToken };
  const agentName = login.user?.agentName ?? "我";
  const visitorDetail = async (v) => dataOf(await srv.action("getConversation",
    { id: v.id, visitorToken: v.visitorToken }));
  const agentDetail = async (id) => dataOf(await srv.action("getConversation",
    { ...S, id }));
  const sysMsgs = (d, ticketId) => (d.messages ?? [])
    .filter((m) => m.sender === "system" && m.body.includes(`工单 #${ticketId}`));

  // A：访客留言建工单 → 详情 linkedTickets 只号/状态/时刻
  const v = dataOf(await srv.action("visitorStart",
    { visitorName: "工单进度422", channel: "网站", contact: "ticket422@example.com" }));
  const t = dataOf(await srv.action("saveTicket", { visitorToken: v.visitorToken,
    conversationId: v.id, title: "发票抬头开错422", description: "请改抬头422",
    contact: "ticket422@example.com" }));
  const d0 = await visitorDetail(v);
  check("访客详情下发关联工单待处理且不带标题/负责人",
    d0.conversation?.linkedTickets?.length === 1
    && d0.conversation.linkedTickets[0].id === t.id
    && d0.conversation.linkedTickets[0].status === "待处理"
    && !("title" in d0.conversation.linkedTickets[0])
    && !("owner" in d0.conversation.linkedTickets[0]),
    JSON.stringify(d0.conversation?.linkedTickets));

  // B：快捷改状态处理中 → 系统消息回流+进度更新+不计未读/SLA
  await srv.action("updateTicketStatus",
    { ...S, id: t.id, status: "处理中", agentName });
  const d1 = await visitorDetail(v);
  const a1 = await agentDetail(v.id);
  check("处理中回流访客会话系统消息且进度条状态更新",
    sysMsgs(d1, t.id).some((m) => m.body.includes("已开始处理"))
    && d1.conversation?.linkedTickets?.[0]?.status === "处理中",
    JSON.stringify({ msgs: (d1.messages ?? []).map((m) => m.body),
      linked: d1.conversation?.linkedTickets }));
  check("系统消息不计客服未读、客服详情同见进度",
    a1.conversation?.unread === 0
    && a1.conversation?.linkedTickets?.[0]?.status === "处理中",
    JSON.stringify({ unread: a1.conversation?.unread,
      linked: a1.conversation?.linkedTickets }));
  const tickets1 = dataOf(await srv.action("listTickets", S)).items ?? [];
  check("状态变更不算 SLA 首次响应",
    tickets1.find((x) => x.id === t.id)?.slaFirstResponseAt == null,
    JSON.stringify(tickets1.find((x) => x.id === t.id)?.slaFirstResponseAt));

  // C：编辑保存改状态已解决 → 同样回流（第二入口）
  await srv.action("saveTicket", { ...S, id: t.id, title: "发票抬头开错422",
    description: "请改抬头422", contact: "ticket422@example.com",
    priority: "普通", status: "已解决", conversationId: v.id, agentName });
  const d2 = await visitorDetail(v);
  check("编辑保存改已解决回流访客会话",
    sysMsgs(d2, t.id).some((m) => m.body.includes("已处理完成"))
    && d2.conversation?.linkedTickets?.[0]?.status === "已解决",
    JSON.stringify((d2.messages ?? []).map((m) => m.body)));

  // D：同状态重复保存不重复发；已关闭回流
  const before = sysMsgs(d2, t.id).length;
  await srv.action("updateTicketStatus",
    { ...S, id: t.id, status: "已解决", agentName });
  const d3 = await visitorDetail(v);
  check("同状态重复保存不重复发系统消息",
    sysMsgs(d3, t.id).length === before,
    JSON.stringify(sysMsgs(d3, t.id).map((m) => m.body)));
  await srv.action("updateTicketStatus",
    { ...S, id: t.id, status: "已关闭", agentName });
  const d4 = await visitorDetail(v);
  check("已关闭回流访客会话且会话状态不被改动",
    sysMsgs(d4, t.id).some((m) => m.body.includes("已关闭"))
    && d4.conversation?.linkedTickets?.[0]?.status === "已关闭"
    && d4.conversation?.status === d0.conversation?.status,
    JSON.stringify({ status: d4.conversation?.status,
      linked: d4.conversation?.linkedTickets }));

  // E：列表行 linkedTickets 恒空（防逐行查询）
  const list = dataOf(await srv.action("listConversations", S));
  check("列表行 linkedTickets 恒空数组",
    (list.conversations ?? []).every((c) => Array.isArray(c.linkedTickets)
      && c.linkedTickets.length === 0),
    JSON.stringify((list.conversations ?? []).map((c) => c.linkedTickets)));

  // F：低分内部跟进不回流访客、客服详情可见
  const v2 = dataOf(await srv.action("visitorStart",
    { visitorName: "低分进度422", channel: "网站", contact: "low422@example.com" }));
  await srv.action("updateConversation",
    { ...S, id: v2.id, intent: "accept", status: "active" });
  await srv.action("agentSend", { ...S, conversationId: v2.id, body: "您好422" });
  await srv.action("updateConversation", { ...S, id: v2.id, status: "closed" });
  await srv.action("updateConversation", { visitorToken: v2.visitorToken, id: v2.id,
    satisfaction: 1, satisfactionComment: "没解决422" });
  const allTickets = dataOf(await srv.action("listTickets", S)).items ?? [];
  const low = allTickets.find((x) => x.source === "low_rating"
    && x.conversationId === v2.id);
  const dv2 = await visitorDetail(v2);
  const av2 = await agentDetail(v2.id);
  check("低分跟进工单访客详情不下发、客服详情可见",
    Boolean(low)
    && !(dv2.conversation?.linkedTickets ?? []).some((x) => x.id === low.id)
    && (av2.conversation?.linkedTickets ?? []).some((x) => x.id === low.id),
    JSON.stringify({ low: low?.id, visitor: dv2.conversation?.linkedTickets,
      agent: av2.conversation?.linkedTickets }));
  if (low) {
    await srv.action("updateTicketStatus",
      { ...S, id: low.id, status: "处理中", agentName });
    const dv2b = await visitorDetail(v2);
    check("低分跟进状态变更不回流访客会话",
      sysMsgs(dv2b, low.id).length === 0
      && dv2b.conversation?.status === "closed",
      JSON.stringify((dv2b.messages ?? []).map((m) => m.body)));
  }

  // G：演示工单不下发不回流（直插演示行模拟）
  const db = new Database(join(srv.work, "data", "juzhong.db"));
  const now = Date.now();
  const demoTicket = db.query(
    `INSERT INTO tickets (title, description, contact, priority, status,
       conversation_id, owner, source, is_demo, created_at, updated_at)
     VALUES ('演示工单422', '', '', '普通', '待处理', ?, '', '', 1, ?, ?)
     RETURNING id`).get(v.id, now, now);
  await srv.action("updateTicketStatus",
    { ...S, id: demoTicket.id, status: "处理中", agentName });
  const d5 = await visitorDetail(v);
  check("演示工单不下发进度且状态变更不回流",
    !(d5.conversation?.linkedTickets ?? []).some((x) => x.id === demoTicket.id)
    && sysMsgs(d5, demoTicket.id).length === 0,
    JSON.stringify(d5.conversation?.linkedTickets));
  db.close();

  // H：无关联会话工单状态变更不报错
  const orphan = dataOf(await srv.action("saveTicket", { ...S,
    title: "无关联工单422", description: "", contact: "", priority: "普通",
    status: "待处理", conversationId: null, agentName }));
  const orphanRes = await srv.action("updateTicketStatus",
    { ...S, id: orphan.id, status: "处理中", agentName });
  check("无关联会话工单状态变更正常",
    orphanRes.status === 200 && dataOf(orphanRes).status === "处理中",
    JSON.stringify(orphanRes.body));
} finally {
  await srv.stop();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
