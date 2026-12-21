// v4.5.4 回归：客服消息署名（转接后前任客服的话不再
// 显示成新接待人的名字）。
// 改前实测（v4.5.3 本地服务）：客服甲报价后会话改派给
// 乙，甲乙两条客服消息下发均无 agentName 字段、接待人
// 已是乙，前端气泡拿当前接待人署名，甲的报价显示成乙
// 说的；导出聊天记录只写「客服」；甲撤回自己的消息被
// 拒（500 只有当前接待客服或管理员）、乙却能撤回甲的
// 消息。现 messages.agent_name 记实际发送者、
// quoted_agent_name 记引用署名快照（迁移 0068）。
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
check("package.json 版本 4.5.4",
  JSON.parse(read("package.json")).version === "4.5.4");
check("update-core CURRENT_VERSION 4.5.4",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.5.4"'));
const site = read("website/index.html");
check("官网 v4.5.4 与 v4.5<em>.4</em> 且无旧版、含客服消息署名说明",
  site.includes("v4.5.4") && site.includes("v4.5<em>.4</em>")
  && !site.includes("v4.5.3") && site.includes("客服消息署名"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.5.4、迁移至 0068",
  readme.includes("当前版本：**v4.5.4**")
  && readme.includes("## v4.5.4 发布说明")
  && readme.includes("0068_message_agent_name.sql")
  && readme.includes("drizzle/0001–0068"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.5.4",
  actions.indexOf('version: "4.5.4"') > 0
  && actions.indexOf('version: "4.5.4"')
    < actions.indexOf('version: "4.5.3"'));
check("AGENTS.md v4.5.4 口径行",
  read("AGENTS.md").includes("（v4.5.4）：客服消息署名唯一口径"));
check("唯一口径接线（仅 agent 落署名+引用快照+改名连带+导出署名）",
  actions.includes('agentName: sender === "agent" ? agentName : ""')
  && actions.includes("quotedAgentName: target.sender === \"agent\"")
  && actions.includes("keyIn(schema.messages.agentName)")
  && actions.includes("keyIn(schema.messages.quotedAgentName)")
  && actions.includes("客服（${agentName}）"));
check("迁移 0068 双份一致",
  read("drizzle/0068_message_agent_name.sql")
    === read("migrations/0068_message_agent_name.sql")
  && read("drizzle/0068_message_agent_name.sql")
    .includes("ADD COLUMN agent_name")
  && read("drizzle/0068_message_agent_name.sql")
    .includes("ADD COLUMN quoted_agent_name"));
const app = read("client/src/App.tsx");
check("前端气泡/头像/引用认署名、换发送者重新署名",
  app.includes("m.agentName || agentLabel")
  && app.includes("m.quotedAgentName || agentLabel")
  && app.includes('(prevMsg.agentName || "") !== (m.agentName || "")'));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v454-"));
const port = 45400 + Math.floor(Math.random() * 300);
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
const pdf = Buffer.from("%PDF-1.4\n" + "x".repeat(1000)).toString("base64");

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass454!",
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
  check("/health 版本 4.5.4", health?.version === "4.5.4",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs(
    "admin", "TestPass454!", "NewPass454!") };
  for (const [acc, name] of [["a454@example.com", "客服甲454"],
    ["b454@example.com", "客服乙454"], ["c454@example.com", "客服丙454"]]) {
    await action("createAccount", { ...S, account: acc, name,
      role: "agent", password: "AgentInit454!" });
  }
  const A = { sessionToken: await loginAs(
    "a454@example.com", "AgentInit454!", "AgentPass454!") };
  const B = { sessionToken: await loginAs(
    "b454@example.com", "AgentInit454!", "AgentPass454!") };
  const C = { sessionToken: await loginAs(
    "c454@example.com", "AgentInit454!", "AgentPass454!") };

  // 甲接待发文本+文件+表情，三入口都署甲；AI/访客消息署名为空
  const conv = dataOf(await action("visitorStart",
    { visitorName: "署名访客454", contact: "13800000454" }));
  await action("visitorSend", { conversationId: conv.id,
    visitorToken: conv.visitorToken, body: "这个多少钱？",
    clientMessageId: "v454-v1" });
  await action("agentSend", { ...A, conversationId: conv.id,
    body: "甲的报价：一百元整", clientMessageId: "v454-a1" });
  await action("agentSend", { ...A, conversationId: conv.id,
    body: "甲的补充：含税", clientMessageId: "v454-a2" });
  await action("sendFileMessage", { ...A, conversationId: conv.id,
    senderRole: "agent", fileName: "报价单.pdf", dataBase64: pdf,
    clientMessageId: "v454-a3" });
  await action("sendImageMessage", { ...A, conversationId: conv.id,
    senderRole: "agent", sticker: "ok", clientMessageId: "v454-a4" });
  let detail = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  const byBody = (frag) => (detail.messages ?? [])
    .find((m) => m.body.includes(frag));
  const msgA1 = byBody("甲的报价");
  const msgA2 = byBody("甲的补充");
  check("甲文本/文件/表情消息都署甲，AI 与访客消息署名为空",
    msgA1?.agentName === "客服甲454"
    && msgA2?.agentName === "客服甲454"
    && (detail.messages ?? []).find((m) => m.kind === "file")
      ?.agentName === "客服甲454"
    && (detail.messages ?? []).find((m) => m.body === "[表情]")
      ?.agentName === "客服甲454"
    && (detail.messages ?? []).filter((m) => m.sender !== "agent")
      .every((m) => m.agentName === ""),
    JSON.stringify(detail.messages).slice(0, 400));

  // 改派给乙，乙引用甲的报价回复：甲消息仍署甲，引用快照署甲
  await action("updateConversation", { ...S, id: conv.id,
    status: "active", assignee: "客服乙454" });
  await action("agentSend", { ...B, conversationId: conv.id,
    body: "乙的跟进：已确认库存", quotedMessageId: msgA1.id,
    clientMessageId: "v454-b1" });
  detail = dataOf(await action("getConversation", { ...S, id: conv.id }));
  const msgB1 = byBody("乙的跟进");
  check("转接后甲消息仍署甲、乙消息署乙、引用快照署甲",
    detail.conversation?.assignee === "客服乙454"
    && byBody("甲的报价")?.agentName === "客服甲454"
    && msgB1?.agentName === "客服乙454"
    && msgB1?.quotedAgentName === "客服甲454"
    && msgB1?.quotedBody.includes("甲的报价"),
    JSON.stringify(msgB1).slice(0, 300));
  const detailV = dataOf(await action("getConversation",
    { id: conv.id, visitorToken: conv.visitorToken }));
  check("访客侧同样分得清甲乙署名",
    (detailV.messages ?? []).find((m) => m.body.includes("甲的报价"))
      ?.agentName === "客服甲454"
    && (detailV.messages ?? []).find((m) => m.body.includes("乙的跟进"))
      ?.agentName === "客服乙454",
    JSON.stringify(detailV.messages).slice(0, 300));

  // 导出聊天记录带署名（客服版与访客版）
  const transcript = dataOf(await action("exportConversationTranscript",
    { ...S, id: conv.id }));
  const transcriptV = dataOf(await action("exportConversationTranscript",
    { id: conv.id, visitorToken: conv.visitorToken }));
  check("导出记录写客服（姓名）且引用行带署名",
    String(transcript.text).includes("客服（客服甲454）：甲的报价")
    && String(transcript.text).includes("客服（客服乙454）：乙的跟进")
    && String(transcript.text).includes("引用 客服（客服甲454）")
    && String(transcriptV.text).includes("客服（客服甲454）：甲的报价"),
    String(transcript.text).slice(0, 400));

  // 撤回权限：无关同事丙拒绝；原发送者甲转接后可撤回自己的
  const recallByC = await action("recallMessage", { ...C,
    messageId: msgA1.id, conversationId: conv.id });
  const recallByA = await action("recallMessage", { ...A,
    messageId: msgA2.id, conversationId: conv.id });
  check("无关同事撤回拒绝、原发送者转接后撤回自己的成功",
    recallByC.status >= 400 && recallByA.status === 200,
    `${errOf(recallByC)} | ${errOf(recallByA)}`);

  // 当前接待人乙撤回甲的报价：引用快照与署名一并清空
  const recallByB = await action("recallMessage", { ...B,
    messageId: msgA1.id, conversationId: conv.id });
  detail = dataOf(await action("getConversation", { ...S, id: conv.id }));
  const msgB1After = (detail.messages ?? [])
    .find((m) => m.body.includes("乙的跟进"));
  check("接待人撤回前任消息成功、引用快照与署名清空",
    recallByB.status === 200
    && msgB1After?.quotedBody === "[已撤回]"
    && msgB1After?.quotedAgentName === "",
    `${errOf(recallByB)} ${JSON.stringify(msgB1After).slice(0, 200)}`);

  // 宏回复署执行者；定时投递署作者（拨回 send_at 触发懒扫描）
  const conv2 = dataOf(await action("visitorStart",
    { visitorName: "署名访客乙454", contact: "13800001454" }));
  await action("agentSend", { ...A, conversationId: conv2.id,
    body: "甲先接待", clientMessageId: "v454-a5" });
  const macro = dataOf(await action("createMacro", { ...S,
    name: "署名宏454", replyBody: "宏回复：已收到" }));
  await action("executeMacro", { ...A, conversationId: conv2.id,
    macroId: macro.id ?? macro.macroId });
  const sched = await action("scheduleMessage", { ...A,
    conversationId: conv2.id, body: "定时回复：明早确认",
    sendAt: new Date(Date.now() + 3600_000).toISOString() });
  const db = new Database(join(work, "data", "juzhong.db"));
  db.query("UPDATE scheduled_messages SET send_at = ? WHERE body LIKE '定时回复%'")
    .run(Date.now() - 1000);
  await action("listConversations", { ...S });
  const detail2 = dataOf(await action("getConversation",
    { ...S, id: conv2.id }));
  check("宏回复与定时投递都署实际发送者甲",
    sched.status === 200
    && (detail2.messages ?? []).find((m) => m.body.includes("宏回复"))
      ?.agentName === "客服甲454"
    && (detail2.messages ?? []).find((m) => m.body.includes("定时回复"))
      ?.agentName === "客服甲454",
    `${errOf(sched)} ${JSON.stringify(detail2.messages).slice(0, 300)}`);

  // 存量无署名消息：下发空串（前端兜底）、导出只写「客服」
  db.query("INSERT INTO messages (conversation_id, sender, body,"
    + " created_at, updated_at) VALUES (?, 'agent', '存量无署名回复', ?, ?)")
    .run(conv2.id, Date.now(), Date.now());
  const detail3 = dataOf(await action("getConversation",
    { ...S, id: conv2.id }));
  const transcript2 = dataOf(await action("exportConversationTranscript",
    { ...S, id: conv2.id }));
  check("存量无署名消息下发空串、导出只写客服不冒充",
    (detail3.messages ?? []).find((m) => m.body.includes("存量无署名"))
      ?.agentName === ""
    && String(transcript2.text).includes("] 客服：存量无署名回复"),
    String(transcript2.text).slice(-400));

  // 改名连带：乙改名后历史消息署名同步新名
  const accounts = dataOf(await action("listAccounts", { ...S }));
  const acctB = (accounts.items ?? accounts.accounts ?? [])
    .find((x) => x.name === "客服乙454");
  const renamed = await action("updateAccount", { ...S, id: acctB?.id,
    name: "客服乙新454", role: "agent",
    email: "b454@example.com" });
  const detail4 = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  check("改名连带历史消息署名同步新名",
    renamed.status === 200
    && (detail4.messages ?? []).find((m) => m.body.includes("乙的跟进"))
      ?.agentName === "客服乙新454",
    `${errOf(renamed)} ${JSON.stringify(acctB).slice(0, 200)}`);

  // 演示种子署名认演示接待人；清演示不影响真实署名消息
  await action("loadDemo", { ...S });
  const demoRow = db.query(
    "SELECT m.agent_name AS n, c.assignee AS a FROM messages m"
    + " JOIN conversations c ON c.id = m.conversation_id"
    + " WHERE c.is_demo = 1 AND m.sender = 'agent' LIMIT 1").get();
  await action("clearDemo", { ...S });
  const realRow = db.query(
    "SELECT agent_name AS n FROM messages WHERE body LIKE '乙的跟进%'").get();
  check("演示客服消息署演示接待人、清演示不影响真实署名",
    demoRow && demoRow.n === demoRow.a && demoRow.n !== ""
    && realRow?.n === "客服乙新454",
    `${JSON.stringify(demoRow)} ${JSON.stringify(realRow)}`);
  db.close();
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
