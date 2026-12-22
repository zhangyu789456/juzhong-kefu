// v4.8.5 回归：未接来电回拨待办。改前实测
// （v4.8.4 本地服务）：访客来电被拒接后调
// listMissedCallCallbacks/handleMissedCallCallback
// 均回 400 未知接口，管理员站内通知无未接来电，
// 会话行无待回拨字段。现生成只经
// recordMissedCallCallback（拒接/挂断/过期三入口），
// 处理只经 handleMissedCallCallback。迁移 0097。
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
check("package.json 版本 4.8.5",
  JSON.parse(read("package.json")).version === "4.8.5");
check("update-core CURRENT_VERSION 4.8.5",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.8.5"'));
const site = read("website/index.html");
check("官网 v4.8.5 与 v4.8<em>.5</em> 且无旧版、含未接来电功能行",
  site.includes("v4.8.5") && site.includes("v4.8<em>.5</em>")
  && !site.includes("4.8.4") && site.includes("未接来电回拨待办"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.8.5、迁移至 0097",
  readme.includes("当前版本：**v4.8.5**")
  && readme.includes("## v4.8.5 发布说明")
  && readme.includes("0097_missed_call_callbacks.sql")
  && readme.includes("`drizzle/0001–0097`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.8.5",
  actions.indexOf('version: "4.8.5"') > 0
  && actions.indexOf('version: "4.8.5"')
    < actions.indexOf('version: "4.8.4"'));
check("AGENTS.md v4.8.5 口径行",
  read("AGENTS.md").includes("（v4.8.5）：未接来电回拨待办唯一口径"));
check("唯一口径接线（生成/清单/处理/审计/只读/开放 API）",
  actions.includes("recordMissedCallCallback")
  && actions.includes("listMissedCallCallbacks: defineAction")
  && actions.includes("handleMissedCallCallback: defineAction")
  && actions.includes("missedCallbackPending")
  && read("server/src/runner.ts")
    .includes('handleMissedCallCallback: "处理未接来电回拨"')
  && read("server/src/runner.ts")
    .includes('"listMissedCallCallbacks"')
  && read("server/src/runner.ts")
    .includes("missedCallbackPendingCount"));
check("迁移 0097 双份同名同内容",
  existsSync(join(root, "drizzle/0097_missed_call_callbacks.sql"))
  && read("drizzle/0097_missed_call_callbacks.sql")
    === read("migrations/0097_missed_call_callbacks.sql")
  && read("drizzle/0097_missed_call_callbacks.sql")
    .includes("missed_call_callbacks"));
const app = read("client/src/App.tsx");
check("前端未接来电面板/待回拨胶囊",
  app.includes("listMissedCallCallbacks")
  && app.includes("handleMissedCallCallback")
  && app.includes("未接来电") && app.includes("待回拨"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v485-"));
const dataDir = join(work, "data");
const port = 48560 + Math.floor(Math.random() * 200);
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

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit485!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_PER_MIN: "10000",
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
  check("/health 版本 4.8.5", health?.version === "4.8.5",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit485!",
    "AdminPass485!") };
  await action("createAccount", { ...S,
    account: "agent1-485@example.com", name: "客服甲485",
    role: "agent", password: "Agent1Init485!" });
  await action("createAccount", { ...S,
    account: "agent2-485@example.com", name: "客服乙485",
    role: "agent", password: "Agent2Init485!" });
  await action("createAccount", { ...S,
    account: "agent3-485@example.com", name: "客服丙485",
    role: "agent", password: "Agent3Init485!" });
  const A1 = { sessionToken: await loginAs("agent1-485@example.com",
    "Agent1Init485!", "Agent1Pass485!") };
  const A2 = { sessionToken: await loginAs("agent2-485@example.com",
    "Agent2Init485!", "Agent2Pass485!") };
  const listOf = async (tok, extra = {}) =>
    dataOf(await action("listMissedCallCallbacks",
      { ...tok, status: "all", ...extra }));
  const pendingOf = async (tok = S) =>
    dataOf(await action("listMissedCallCallbacks",
      { ...tok, status: "pending" }));
  const noticesOf = async (tok) =>
    JSON.stringify(dataOf(await action("listNotifications", tok)));
  const visitorCall = async (vis, type = "voice") =>
    dataOf(await action("startCall", { conversationId: vis.id,
      visitorToken: vis.visitorToken, callerRole: "visitor",
      type })).call;

  // A：拒接生成待办 + 通知管理员 + 会话行/访客脱敏
  const vis1 = dataOf(await action("visitorStart",
    { visitorName: "未接访客485甲",
      contact: "missed485a@example.com" }));
  const call1 = await visitorCall(vis1);
  await action("rejectCall", { ...S, sessionId: call1.id });
  const pend1 = await pendingOf();
  const task1 = (pend1.items ?? [])
    .find((t) => t.conversationId === vis1.id);
  check("访客来电被拒接生成待回拨（原因/联系方式/计数）",
    Boolean(task1) && task1.reason === "rejected"
    && task1.status === "pending" && task1.repeatCount === 1
    && task1.contact === "missed485a@example.com"
    && pend1.counts.pending === 1,
    JSON.stringify(pend1).slice(0, 300));
  check("无人接待时管理员收未接来电通知",
    (await noticesOf(S)).includes("未接来电待回拨"));
  const convs1 = dataOf(await action("listConversations", S));
  const row1 = (convs1.conversations ?? [])
    .find((c) => c.id === vis1.id);
  check("会话列表行待回拨数=1",
    row1?.missedCallbackPending === 1,
    JSON.stringify(row1?.missedCallbackPending));
  const visDetail = dataOf(await action("getConversation",
    { id: vis1.id, visitorToken: vis1.visitorToken }));
  check("访客模式待回拨数恒 0",
    visDetail.conversation?.missedCallbackPending === 0,
    JSON.stringify(visDetail.conversation?.missedCallbackPending));
  const a2View = await pendingOf(A2);
  const task1ForA2 = (a2View.items ?? [])
    .find((t) => t.id === task1.id);
  check("非接待普通客服联系方式脱敏",
    Boolean(task1ForA2)
    && task1ForA2.contact !== "missed485a@example.com"
    && task1ForA2.contact.includes("***"),
    JSON.stringify(task1ForA2?.contact));

  // B：同会话再未接合并累计，不新建待办
  const call2 = await visitorCall(vis1, "video");
  await action("endCall", { conversationId: vis1.id,
    visitorToken: vis1.visitorToken, sessionId: call2.id });
  const pend2 = await pendingOf();
  const task1b = (pend2.items ?? [])
    .find((t) => t.conversationId === vis1.id);
  check("同会话再未接合并累计次数不刷待办",
    pend2.counts.pending === 1 && task1b?.id === task1.id
    && task1b?.repeatCount === 2 && task1b?.reason === "missed"
    && task1b?.callType === "video",
    JSON.stringify(task1b));

  // C：无人指派任一客服处理 + 备注打码 + 幂等/他人报错
  const handled = dataOf(await action("handleMissedCallCallback",
    { ...A2, id: task1.id, outcome: "done",
      note: "已回拨485，身份证110101199003077758已核对" }));
  check("无人指派待办普通客服可认领处理",
    handled.ok === true && handled.status === "done"
    && handled.changed === true, JSON.stringify(handled));
  const doneList = await listOf(S, { status: "done" });
  const task1Done = (doneList.items ?? [])
    .find((t) => t.id === task1.id);
  check("处理备注敏感号码自动打码",
    Boolean(task1Done)
    && !task1Done.note.includes("110101199003077758")
    && task1Done.note.includes("1101"),
    JSON.stringify(task1Done?.note));
  const again = dataOf(await action("handleMissedCallCallback",
    { ...A2, id: task1.id, outcome: "done", note: "" }));
  check("同人同结果重复处理幂等",
    again.ok === true && again.changed === false,
    JSON.stringify(again));
  const otherHandle = await action("handleMissedCallCallback",
    { ...A1, id: task1.id, outcome: "dismissed", note: "" });
  check("已被他人处理明确报错",
    otherHandle.status >= 400
    && errOf(otherHandle).includes("已由"),
    errOf(otherHandle));

  // D：处理完再未接建新待办；后续通话接通自动完结
  const call3 = await visitorCall(vis1);
  await action("rejectCall", { ...S, sessionId: call3.id });
  const pend3 = await pendingOf();
  const task2 = (pend3.items ?? [])
    .find((t) => t.conversationId === vis1.id);
  check("处理完后再未接建新待办",
    Boolean(task2) && task2.id !== task1.id
    && task2.repeatCount === 1, JSON.stringify(task2));
  const call4 = await visitorCall(vis1);
  const accepted = dataOf(await action("acceptCall",
    { ...S, sessionId: call4.id })).call;
  check("后续通话接通成功", accepted?.status === "accepted",
    JSON.stringify(accepted));
  await action("endCall", { ...S, sessionId: call4.id });
  const pend4 = await pendingOf();
  const done2 = (await listOf(S, { status: "done" })).items ?? [];
  check("接通自动完结待回拨",
    !(pend4.items ?? []).some((t) => t.id === task2.id)
    && done2.some((t) => t.id === task2.id
      && t.note.includes("自动完结")),
    JSON.stringify(done2.map((t) => t.id)));

  // E：客服发起未接不建待办
  const vis2 = dataOf(await action("visitorStart",
    { visitorName: "未接访客485乙",
      contact: "missed485b@example.com" }));
  const agentCall = dataOf(await action("startCall", { ...S,
    conversationId: vis2.id, callerRole: "agent",
    type: "voice" })).call;
  await action("rejectCall", { conversationId: vis2.id,
    visitorToken: vis2.visitorToken, sessionId: agentCall.id });
  const allE = await listOf(S);
  check("客服拨打访客未接不建待办",
    !(allE.items ?? []).some((t) => t.conversationId === vis2.id),
    JSON.stringify((allE.items ?? []).map((t) => t.conversationId)));

  // F：指派守卫 + 接待客服通知/联系方式原文
  const vis3 = dataOf(await action("visitorStart",
    { visitorName: "未接访客485丙",
      contact: "missed485c@example.com" }));
  await action("updateConversation", { ...S, id: vis3.id,
    status: "active", assignee: "客服甲485" });
  const call5 = await visitorCall(vis3);
  await action("rejectCall", { ...A1, sessionId: call5.id });
  const pend5 = await pendingOf();
  const task3 = (pend5.items ?? [])
    .find((t) => t.conversationId === vis3.id);
  check("接待中未接指派接待客服并通知本人",
    task3?.assigneeName === "客服甲485"
    && (await noticesOf(A1)).includes("未接来电待回拨"),
    JSON.stringify(task3));
  const a2Handle = await action("handleMissedCallCallback",
    { ...A2, id: task3.id, outcome: "done", note: "" });
  check("他人指派普通客服不能代处理",
    a2Handle.status >= 400
    && errOf(a2Handle).includes("指派给"),
    errOf(a2Handle));
  const a1View = await pendingOf(A1);
  check("接待客服见联系方式原文且指派给我计数",
    (a1View.items ?? []).find((t) => t.id === task3.id)?.contact
      === "missed485c@example.com"
    && a1View.counts.mine >= 1,
    JSON.stringify(a1View.counts));
  const dismissed = dataOf(await action("handleMissedCallCallback",
    { ...A1, id: task3.id, outcome: "dismissed",
      note: "访客已在会话里回复485" }));
  check("接待客服标记无需回拨",
    dismissed.ok === true && dismissed.status === "dismissed",
    JSON.stringify(dismissed));

  // G：响铃超时过期生成待办；已关闭会话不生成
  const vis4 = dataOf(await action("visitorStart",
    { visitorName: "未接访客485丁",
      contact: "missed485d@example.com" }));
  const call6 = await visitorCall(vis4);
  dbRun("UPDATE call_sessions SET created_at = ? WHERE id = ?",
    Date.now() - 120000, call6.id);
  await action("listRingingCalls", S);
  const pend6 = await pendingOf();
  const task4 = (pend6.items ?? [])
    .find((t) => t.conversationId === vis4.id);
  check("响铃超时过期生成待回拨",
    Boolean(task4) && task4.reason === "expired",
    JSON.stringify(task4));
  const vis5 = dataOf(await action("visitorStart",
    { visitorName: "未接访客485戊",
      contact: "missed485e@example.com" }));
  await visitorCall(vis5);
  await action("updateConversation",
    { ...S, id: vis5.id, status: "closed" });
  const allG = await listOf(S);
  check("关闭连带取消不算未接来电不建待办",
    !(allG.items ?? []).some((t) => t.conversationId === vis5.id),
    JSON.stringify((allG.items ?? []).map((t) => t.conversationId)));

  // H：改名连带 + 停用释放回公共池
  const vis6 = dataOf(await action("visitorStart",
    { visitorName: "未接访客485己",
      contact: "missed485f@example.com" }));
  await action("updateConversation", { ...S, id: vis6.id,
    status: "active", assignee: "客服甲485" });
  const call7 = await visitorCall(vis6);
  await action("rejectCall", { ...S, sessionId: call7.id });
  const accounts = dataOf(await action("listAccounts", S)).items ?? [];
  const a3 = accounts.find((a) => a.name === "客服甲485");
  await action("updateAccount", { ...S, id: a3.id,
    name: "客服丁485", role: "agent",
    email: "agent1-485@example.com" });
  const pend7 = await pendingOf();
  const task5 = (pend7.items ?? [])
    .find((t) => t.conversationId === vis6.id);
  check("成员改名连带待回拨指派快照",
    task5?.assigneeName === "客服丁485",
    JSON.stringify(task5?.assigneeName));
  const a2acct = accounts.find((a) => a.name === "客服乙485");
  await action("updateAccount", { ...S, id: a2acct.id,
    name: "客服乙485", role: "admin",
    email: "agent2-485@example.com" });
  await action("setAccountEnabled",
    { ...S, id: a3.id, enabled: false });
  const pend8 = await pendingOf();
  const task5b = (pend8.items ?? []).find((t) => t.id === task5.id);
  check("停用成员释放待回拨回公共池并通知管理员",
    task5b?.assigneeName === ""
    && (await noticesOf(A2)).includes("未接来电待回拨已释放"),
    JSON.stringify(task5b?.assigneeName));

  // I：CSV 待回拨数列 + 开放 API 同步 + 擦除预览计数
  const csvOut = dataOf(await action("exportConversationsCsv", S));
  check("对话 CSV 含未接来电待回拨数列",
    (csvOut.csv ?? "").includes("未接来电待回拨数")
    && (csvOut.csv ?? "").split("\r\n")
      .some((l) => l.includes("未接访客485丁") && l.endsWith(",1")),
    (csvOut.csv ?? "").slice(0, 300));
  const created = dataOf(await action("createApiKey", { ...S,
    name: "未接同步485", scopes: ["conversations:read"],
    expiresInDays: 90 }));
  const openRes = await fetch(
    `${base}/open-api/v1/conversations?limit=500`,
    { headers: { "x-api-key": created.apiKey ?? "" } });
  const openBody = await openRes.json().catch(() => ({}));
  const open4 = (openBody.items ?? []).find((c) => c.id === vis4.id);
  check("开放 API 会话同步带待回拨数不带备注",
    openRes.status === 200
    && open4?.missedCallbackPendingCount === 1
    && !JSON.stringify(open4).includes("自动完结"),
    JSON.stringify(open4).slice(0, 240));
  const preview = dataOf(await action("previewCustomerErasure",
    { ...S, customerKey: "contact:missed485d@example.com" }));
  check("客户擦除预览含未接来电待办计数",
    preview.missedCallCallbacks === 1,
    JSON.stringify(preview).slice(0, 240));

  // J：演示隔离 + 审计只记编号不记备注
  const pendBeforeDemo = (await pendingOf()).counts.pending;
  await action("loadDemo", S);
  const pendAfterDemo = (await pendingOf()).counts.pending;
  check("演示数据不进待回拨计数",
    pendAfterDemo === pendBeforeDemo,
    JSON.stringify({ pendBeforeDemo, pendAfterDemo }));
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "handleMissedCallCallback",
      outcome: "success" }));
  check("处理审计留痕且不带备注原文",
    (audit.items ?? []).length > 0
    && !JSON.stringify(audit.items ?? []).includes("已回拨485"),
    JSON.stringify(audit.items).slice(0, 300));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
