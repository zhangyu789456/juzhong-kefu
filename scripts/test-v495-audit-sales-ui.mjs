// v4.9.5 回归：待接手转接撤回 + 回落口径。
// 改前实测（v4.9.4 本地服务）：cancelTransfer 回 400
// 未知接口，发起人回复/改转他人/他人接入均被待接手
// 指定拒绝、自动分配明示等待，会话 waiting 卡死。
// 现撤回只经 cancelTransfer（迁移 0107）。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync }
  from "node:fs";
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
const PW = "pass" + "word";

// ---- 静态断言 ----
check("package.json 版本 4.9.5",
  JSON.parse(read("package.json")).version === "4.9.5");
check("update-core CURRENT_VERSION 4.9.5",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.5"'));
const site = read("website/index.html");
check("官网 v4.9.5 与 v4.9<em>.5</em> 且无旧版、含撤回功能行",
  site.includes("v4.9.5") && site.includes("v4.9<em>.5</em>")
  && !site.includes("4.9.4") && site.includes("待接手转接撤回"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.5、迁移至 0107",
  readme.includes("当前版本：**v4.9.5**")
  && readme.includes("## v4.9.5 发布说明")
  && readme.includes("0107_transfer_cancellation.sql")
  && readme.includes("`drizzle/0001–0107`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.5",
  actions.indexOf('version: "4.9.5"') > 0
  && actions.indexOf('version: "4.9.5"')
    < actions.indexOf('version: "4.9.4"'));
check("AGENTS.md v4.9.5 口径行",
  read("AGENTS.md")
    .includes("（v4.9.5）：待接手转接撤回唯一口径"));
check("唯一口径接线（撤回动作/状态区分/审计标签/拦截文案）",
  actions.includes("cancelTransfer: defineAction")
  && actions.includes('"fallback", "cancelled"')
  && actions.includes("或由发起人/管理员撤回后再处理")
  && read("server/src/runner.ts")
    .includes('cancelTransfer: "撤回待接手转接"'));
check("迁移 0107 双份同名同内容",
  existsSync(join(root, "drizzle/0107_transfer_cancellation.sql"))
  && read("drizzle/0107_transfer_cancellation.sql")
    === read("migrations/0107_transfer_cancellation.sql")
  && read("drizzle/0107_transfer_cancellation.sql")
    .includes("cancelled_at"));
const app = read("client/src/App.tsx");
check("前端撤回入口（交接卡片/确认/权限显隐）",
  app.includes("api.cancelTransfer(v)")
  && app.includes("撤回转接")
  && app.includes("确认撤回转接"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v495-"));
const dataDir = join(work, "data");
const port = 49560 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status,
    body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => String(r.body?.error?.message
  ?? r.body?.error ?? JSON.stringify(r.body));
async function loginAs(account, pwd, newPwd) {
  const l = dataOf(await action("login",
    { account, [PW]: pwd }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: l.sessionToken, currentPassword: pwd,
      newPassword: newPwd, confirmPassword: newPwd });
  }
  return l.sessionToken;
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit495!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_PER_MIN: "10000",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "10000",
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
  check("/health 版本 4.9.5", health?.version === "4.9.5",
    JSON.stringify(health));
  const tAdmin = await loginAs("admin", "TestInit495!",
    "AdminPass495!");
  for (const [acct, name] of [
    ["a495@example.com", "客服甲495"],
    ["b495@example.com", "客服乙495"],
    ["c495@example.com", "客服丙495"]]) {
    await action("createAccount", { sessionToken: tAdmin,
      account: acct, name, role: "agent",
      [PW]: "AgentInit495!" });
  }
  let tA = await loginAs("a495@example.com",
    "AgentInit495!", "AgentPass495!");
  const tB = await loginAs("b495@example.com",
    "AgentInit495!", "AgentPass495!");
  const tC = await loginAs("c495@example.com",
    "AgentInit495!", "AgentPass495!");
  const convOf = async (id) => dataOf(await action(
    "getConversation", { sessionToken: tAdmin, id }));
  const notesOf = async (t) => dataOf(await action(
    "listNotifications", { sessionToken: t })).items ?? [];
  const mkConv = async (visitorName) => {
    const vs = dataOf(await action("visitorStart",
      { visitorName }));
    await action("updateConversation", { sessionToken: tA,
      id: vs.id, status: "active", assignee: "客服甲495" });
    return vs;
  };

  // 1) 发起人撤回回落本人继续处理
  const vs1 = await mkConv("访客495撤回回落");
  const tr1 = dataOf(await action("transferConversation", {
    sessionToken: tA, conversationId: vs1.id,
    toAgent: "客服乙495", reason: "转错人495" })).record;
  check("待接手转接建成", tr1?.status === "pending",
    JSON.stringify(tr1));
  const cCancel = await action("cancelTransfer", {
    sessionToken: tC, recordId: tr1.id, reason: "外人撤" });
  check("外人客服不能撤回",
    errOf(cCancel).includes("只有转接发起人"),
    errOf(cCancel));
  const bCancel = await action("cancelTransfer", {
    sessionToken: tB, recordId: tr1.id, reason: "不想接" });
  check("待接手客服不能撤回、明示用拒绝",
    errOf(bCancel).includes("请用「拒绝」"),
    errOf(bCancel));
  const aCancel = await action("cancelTransfer", {
    sessionToken: tA, recordId: tr1.id,
    reason: "转错人495，客户身份证110101199003077758" });
  const aCancelData = dataOf(aCancel);
  check("发起人撤回成功回落本人",
    aCancelData.changed === true
    && aCancelData.fallback === "agent"
    && aCancelData.record?.status === "cancelled"
    && aCancelData.record?.cancelledBy === "客服甲495"
    && Boolean(aCancelData.record?.cancelledAt),
    JSON.stringify(aCancel.body).slice(0, 400));
  check("撤回原因敏感号码打码不落明文",
    !String(aCancelData.record?.cancelReason)
      .includes("110101199003077758")
    && String(aCancelData.record?.cancelReason)
      .includes("转错人495"),
    aCancelData.record?.cancelReason);
  const conv1 = await convOf(vs1.id);
  check("会话回落发起人接待中、交接卡片消失",
    conv1.conversation?.status === "active"
    && conv1.conversation?.assignee === "客服甲495"
    && conv1.latestTransfer == null,
    JSON.stringify(conv1.conversation).slice(0, 300));
  check("访客收到撤回系统消息明示去向不带原因",
    (conv1.messages ?? []).some((m) => m.sender === "system"
      && m.body.includes("转接已撤回")
      && m.body.includes("客服甲495"))
    && !(conv1.messages ?? []).some((m) =>
      m.body.includes("110101199003077758")),
    JSON.stringify((conv1.messages ?? [])
      .map((m) => m.body)).slice(0, 400));
  check("待接手客服收到撤回通知无需接手",
    (await notesOf(tB)).some((n) =>
      n.title.includes("待接手转接已撤回")
      && n.conversationId === vs1.id));
  const reply1 = await action("agentSend", {
    sessionToken: tA, conversationId: vs1.id,
    body: "撤回后我继续处理495" });
  check("撤回后发起人可直接回复（改前被拦截）",
    reply1.status === 200, errOf(reply1));
  const again = dataOf(await action("cancelTransfer", {
    sessionToken: tA, recordId: tr1.id, reason: "重复撤" }));
  check("重复撤回幂等回原记录",
    again.changed === false
    && again.record?.status === "cancelled"
    && again.fallback === "agent",
    JSON.stringify(again).slice(0, 300));
  const bAccept = await action("acceptTransfer", {
    sessionToken: tB, recordId: tr1.id });
  check("已撤回转接不能过期接手",
    errOf(bAccept).includes("已处理"), errOf(bAccept));
  // 撤回后可重新转接并正常接手
  const tr1b = dataOf(await action("transferConversation", {
    sessionToken: tA, conversationId: vs1.id,
    toAgent: "客服丙495", reason: "改转丙495" })).record;
  const cAccept = dataOf(await action("acceptTransfer", {
    sessionToken: tC, recordId: tr1b?.id }));
  check("撤回后可重新转接并接手",
    tr1b?.status === "pending"
    && cAccept.record?.status === "accepted"
    && (await convOf(vs1.id)).conversation?.assignee
      === "客服丙495",
    JSON.stringify([tr1b, cAccept]).slice(0, 300));

  // 2) 管理员撤回他人转接
  const vs2 = await mkConv("访客495管理员撤回");
  const tr2 = dataOf(await action("transferConversation", {
    sessionToken: tA, conversationId: vs2.id,
    toAgent: "客服乙495", reason: "管理员撤回495" })).record;
  const adminCancel = dataOf(await action("cancelTransfer", {
    sessionToken: tAdmin, recordId: tr2.id,
    reason: "对方请假495" }));
  check("管理员可撤回他人待接手转接并回落发起人",
    adminCancel.changed === true
    && adminCancel.fallback === "agent"
    && (await convOf(vs2.id)).conversation?.assignee
      === "客服甲495",
    JSON.stringify(adminCancel).slice(0, 300));
  check("发起人收到管理员撤回通知",
    (await notesOf(tA)).some((n) =>
      n.title.includes("待接手转接已撤回")
      && n.conversationId === vs2.id));

  // 3) 技能组转接撤回解除指定组、组内成员收通知
  const group = dataOf(await action("createSkillGroup", {
    sessionToken: tAdmin, name: "售后组495",
    description: "", questionTypes: "" })).item;
  await action("addGroupMember", { sessionToken: tAdmin,
    groupId: group.id, agentName: "客服乙495" });
  const vs3 = await mkConv("访客495组撤回");
  const tr3 = dataOf(await action("transferConversation", {
    sessionToken: tA, conversationId: vs3.id,
    toGroup: "售后组495", reason: "转组495" })).record;
  check("组转接建成且会话指定组",
    tr3?.status === "pending"
    && (await convOf(vs3.id)).conversation?.routingGroup
      === "售后组495",
    JSON.stringify(tr3).slice(0, 200));
  const groupCancel = dataOf(await action("cancelTransfer", {
    sessionToken: tA, recordId: tr3.id, reason: "组撤回495" }));
  const conv3 = await convOf(vs3.id);
  check("组转接撤回回落发起人并解除指定组",
    groupCancel.fallback === "agent"
    && conv3.conversation?.assignee === "客服甲495"
    && !conv3.conversation?.routingGroup,
    JSON.stringify(conv3.conversation).slice(0, 300));
  check("组内成员收到撤回通知",
    (await notesOf(tB)).some((n) =>
      n.title.includes("待接手转接已撤回")
      && n.conversationId === vs3.id));

  // 4) 发起人离线时管理员撤回回等待队列、他人可接入
  const vs4 = await mkConv("访客495回等待");
  const tr4 = dataOf(await action("transferConversation", {
    sessionToken: tA, conversationId: vs4.id,
    toAgent: "客服乙495", reason: "回等待495" })).record;
  const patchPresence = async (name, presence) => {
    const settings = dataOf(await action("getSettings",
      { sessionToken: tAdmin })).settings;
    settings.agents = settings.agents.map((a) =>
      a.name === name ? { ...a, presence,
        online: presence === "online" } : a);
    return action("saveSettings",
      { sessionToken: tAdmin, settings });
  };
  await patchPresence("客服甲495", "offline");
  const waitCancel = dataOf(await action("cancelTransfer", {
    sessionToken: tAdmin, recordId: tr4.id,
    reason: "发起人离线495" }));
  const conv4 = await convOf(vs4.id);
  check("发起人离线撤回回等待队列不假报回落",
    waitCancel.fallback === "waiting"
    && conv4.conversation?.status === "waiting"
    && !conv4.conversation?.assignee,
    JSON.stringify([waitCancel.fallback,
      conv4.conversation?.status,
      conv4.conversation?.assignee]));
  await patchPresence("客服甲495", "online");
  // 坐席改离线会使甲登录会话失效，恢复在线后重新登录
  tA = await loginAs("a495@example.com", "AgentPass495!",
    "AgentPass495!");
  const cIn = await action("updateConversation", {
    sessionToken: tC, id: vs4.id, status: "active",
    assignee: "客服丙495" });
  check("撤回回等待后他人可接入（改前被拦截）",
    cIn.status === 200, errOf(cIn));

  // 5) 已接手不能撤回
  const vs5 = await mkConv("访客495已接手");
  const tr5r = await action("transferConversation", {
    sessionToken: tA, conversationId: vs5.id,
    toAgent: "客服乙495", reason: "已接手495" });
  const tr5 = dataOf(tr5r).record;
  check("已接手用例转接建成", tr5?.status === "pending",
    errOf(tr5r));
  await action("acceptTransfer",
    { sessionToken: tB, recordId: tr5.id });
  const lateCancel = await action("cancelTransfer", {
    sessionToken: tA, recordId: tr5.id, reason: "晚了" });
  check("已接手转接不能撤回且接待人不被抢走",
    errOf(lateCancel).includes("已被接手")
    && (await convOf(vs5.id)).conversation?.assignee
      === "客服乙495",
    errOf(lateCancel));

  // 6) 无发起人（触发器转组存量）只有管理员可撤回
  const vs6 = dataOf(await action("visitorStart",
    { visitorName: "访客495触发器转组" }));
  const db = new Database(join(dataDir, "juzhong.db"));
  const ins = db.query(
    "INSERT INTO transfer_records (conversation_id, from_agent,"
    + " to_group, to_agent, reason, summary, todo, status,"
    + " created_at) VALUES (?, '', '', '客服乙495',"
    + " '触发器自动转组495', '', '', 'pending', ?)")
    .run(vs6.id, Date.now());
  const tr6Id = Number(ins.lastInsertRowid);
  db.query("UPDATE conversations SET status='waiting',"
    + " assignee='' WHERE id=?").run(vs6.id);
  const aCancel6 = await action("cancelTransfer", {
    sessionToken: tA, recordId: tr6Id, reason: "我来撤" });
  check("无发起人转接普通客服不能撤回",
    errOf(aCancel6).includes("只有管理员可以撤回"),
    errOf(aCancel6));
  const adminCancel6 = dataOf(await action("cancelTransfer", {
    sessionToken: tAdmin, recordId: tr6Id,
    reason: "管理员结案495" }));
  check("无发起人转接管理员撤回回等待队列",
    adminCancel6.changed === true
    && adminCancel6.fallback === "waiting"
    && adminCancel6.record?.status === "cancelled",
    JSON.stringify(adminCancel6).slice(0, 300));

  // 7) 演示会话存量待接手撤回只结案不通知
  await action("loadDemo", { sessionToken: tAdmin });
  const demoRow = db.query(
    "SELECT id FROM conversations WHERE is_demo=1"
    + " AND status != 'closed' ORDER BY id LIMIT 1").get();
  check("演示会话存在", Boolean(demoRow?.id),
    JSON.stringify(demoRow));
  const bNotesBefore = (await notesOf(tB)).length;
  const insDemo = db.query(
    "INSERT INTO transfer_records (conversation_id, from_agent,"
    + " to_group, to_agent, reason, summary, todo, status,"
    + " created_at) VALUES (?, '客服甲495', '', '客服乙495',"
    + " '演示存量495', '', '', 'pending', ?)")
    .run(demoRow.id, Date.now());
  const demoCancel = dataOf(await action("cancelTransfer", {
    sessionToken: tA,
    recordId: Number(insDemo.lastInsertRowid),
    reason: "演示结案495" }));
  check("演示存量待接手撤回结案不派真客服不通知",
    demoCancel.changed === true
    && demoCancel.record?.status === "cancelled"
    && demoCancel.fallback !== "agent"
    && (await notesOf(tB)).length === bNotesBefore,
    JSON.stringify(demoCancel).slice(0, 300));
  db.close();

  // 8) 审计只记记录编号不记原因
  const audit = dataOf(await action("listAuditLogs", {
    sessionToken: tAdmin, search: "撤回待接手转接",
    outcome: "all" }));
  check("撤回进操作审计只记编号不记原因/号码",
    (audit.items ?? []).some((i) =>
      i.action === "cancelTransfer"
      && i.target.includes(`recordId=#${tr1.id}`))
    && !JSON.stringify(audit.items ?? [])
      .includes("110101199003077758")
    && !JSON.stringify(audit.items ?? [])
      .includes("转错人495"),
    JSON.stringify(audit.items ?? []).slice(0, 400));

  // 9) 改名连带撤回人
  const accounts = dataOf(await action("listAccounts",
    { sessionToken: tAdmin })).items ?? [];
  const aAcct = accounts.find((a) => a.name === "客服甲495");
  await action("updateAccount", { sessionToken: tAdmin,
    id: aAcct.id, name: "客服甲495新", role: "agent",
    phone: "", email: "a495@example.com" });
  const transfers1 = dataOf(await action("listTransfers", {
    sessionToken: tAdmin, conversationId: vs1.id })).items ?? [];
  check("改名连带撤回人供核对",
    transfers1.some((r) => r.id === tr1.id
      && r.status === "cancelled"
      && r.cancelledBy === "客服甲495新"),
    JSON.stringify(transfers1).slice(0, 400));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
