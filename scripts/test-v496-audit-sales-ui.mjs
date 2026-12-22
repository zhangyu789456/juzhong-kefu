// v4.9.6 回归：定时发送改期编辑与未发出重约。
// 改前实测（v4.9.5 本地服务）：updateScheduledMessage
// 回 400 未知接口，待发清单只有取消、未发出只能看
// 原因。现改期只经 updateScheduledMessage（迁移
// 0108）。运行前先 build。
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
check("package.json 版本 4.9.6",
  JSON.parse(read("package.json")).version === "4.9.6");
check("update-core CURRENT_VERSION 4.9.6",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.6"'));
const site = read("website/index.html");
check("官网 v4.9.6 与 v4.9<em>.6</em> 且无旧版、含改期功能行",
  site.includes("v4.9.6") && site.includes("v4.9<em>.6</em>")
  && !site.includes("4.9.5")
  && site.includes("定时发送改期编辑与未发出重约"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.6、迁移至 0108",
  readme.includes("当前版本：**v4.9.6**")
  && readme.includes("## v4.9.6 发布说明")
  && readme.includes("0108_scheduled_message_edit.sql")
  && readme.includes("`drizzle/0001–0108`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.6",
  actions.indexOf('version: "4.9.6"') > 0
  && actions.indexOf('version: "4.9.6"')
    < actions.indexOf('version: "4.9.5"'));
check("AGENTS.md v4.9.6 口径行",
  read("AGENTS.md")
    .includes("（v4.9.6）：定时发送改期编辑与未发出重约唯一口径"));
check("唯一口径接线（改期动作/审计标签/竞态认 sendAt）",
  actions.includes("updateScheduledMessage: defineAction")
  && actions.includes("eq(schema.scheduledMessages.sendAt, row.sendAt)")
  && read("server/src/runner.ts")
    .includes('updateScheduledMessage: "改期编辑定时发送"'));
check("迁移 0108 双份同名同内容",
  existsSync(join(root, "drizzle/0108_scheduled_message_edit.sql"))
  && read("drizzle/0108_scheduled_message_edit.sql")
    === read("migrations/0108_scheduled_message_edit.sql")
  && read("drizzle/0108_scheduled_message_edit.sql")
    .includes("edit_count"));
const app = read("client/src/App.tsx");
check("前端改期入口（清单本人行/弹窗/确认）",
  app.includes("api.updateScheduledMessage")
  && app.includes("改期编辑") && app.includes("改期重约")
  && app.includes("确认改期保存"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v496-"));
const dataDir = join(work, "data");
const port = 49660 + Math.floor(Math.random() * 200);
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
const inMs = (ms) => new Date(Date.now() + ms).toISOString();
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
      INITIAL_ADMIN_PASSWORD: "TestInit496!",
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
  check("/health 版本 4.9.6", health?.version === "4.9.6",
    JSON.stringify(health));
  const tAdmin = await loginAs("admin", "TestInit496!",
    "AdminPass496!");
  const S = { sessionToken: tAdmin };
  for (const [acct, name] of [
    ["a496@example.com", "客服甲496"],
    ["b496@example.com", "客服乙496"]]) {
    await action("createAccount", { ...S, account: acct,
      name, role: "agent", [PW]: "AgentInit496!" });
  }
  const A = { sessionToken: await loginAs("a496@example.com",
    "AgentInit496!", "AgentPass496!") };
  const B = { sessionToken: await loginAs("b496@example.com",
    "AgentInit496!", "AgentPass496!") };
  const listSched = async (tok, convId) =>
    dataOf(await action("listScheduledMessages",
      { ...tok, conversationId: convId })).items ?? [];
  const backdate = (id) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    db.query("UPDATE scheduled_messages SET send_at = ? WHERE id = ?")
      .run(Date.now() - 60000, id);
    db.close();
  };
  const mkConv = async (visitorName) => {
    const vs = dataOf(await action("visitorStart",
      { visitorName }));
    await action("updateConversation", { ...A, id: vs.id,
      status: "active", assignee: "客服甲496" });
    return vs;
  };

  // 1) 待发改期编辑：权限/幂等/校验/留痕
  const vs1 = await mkConv("访客496改期");
  const made1 = dataOf(await action("scheduleMessage",
    { ...A, conversationId: vs1.id,
      body: "明天上午确认后回复496（约错）",
      sendAt: inMs(3600e3) })).scheduled;
  check("待发定时消息建成且改动留痕为空",
    made1?.status === "pending" && made1.editCount === 0
    && made1.editedAt === null, JSON.stringify(made1));
  const byOther = await action("updateScheduledMessage",
    { ...B, id: made1.id, conversationId: vs1.id,
      body: "乙代改496", sendAt: inMs(7200e3) });
  check("他人客服不能改期编辑",
    errOf(byOther).includes("只有定时发送的客服本人"),
    errOf(byOther));
  const byAdmin = await action("updateScheduledMessage",
    { ...S, id: made1.id, conversationId: vs1.id,
      body: "管理员代改496", sendAt: inMs(7200e3) });
  check("管理员不能代改、明示只能取消",
    errOf(byAdmin).includes("管理员不能代改")
    && errOf(byAdmin).includes("取消"), errOf(byAdmin));
  const past = await action("updateScheduledMessage",
    { ...A, id: made1.id, conversationId: vs1.id,
      body: "过去时刻496", sendAt: inMs(-3600e3) });
  const tooFar = await action("updateScheduledMessage",
    { ...A, id: made1.id, conversationId: vs1.id,
      body: "太久496", sendAt: inMs(8 * 86400e3) });
  check("改期时刻过去/超 7 天拒绝",
    past.status >= 400 && tooFar.status >= 400,
    errOf(past) + errOf(tooFar));
  const newAt = inMs(7200e3);
  const edited = dataOf(await action("updateScheduledMessage",
    { ...A, id: made1.id, conversationId: vs1.id,
      body: "改到下午确认后回复496，身份证110101199003077758",
      sendAt: newAt }));
  check("作者改期成功、敏感号码打码、留痕落记录",
    edited.changed === true
    && edited.scheduled?.status === "pending"
    && edited.scheduled?.sendAt === newAt
    && edited.scheduled?.editCount === 1
    && edited.scheduled?.editedBy === "客服甲496"
    && Boolean(edited.scheduled?.editedAt)
    && !edited.scheduled?.body.includes("110101199003077758")
    && edited.scheduled?.body.includes("改到下午"),
    JSON.stringify(edited).slice(0, 400));
  const same = dataOf(await action("updateScheduledMessage",
    { ...A, id: made1.id, conversationId: vs1.id,
      body: edited.scheduled.body, sendAt: newAt }));
  check("同内容同时刻重复提交幂等不虚增改动次数",
    same.changed === false && same.scheduled?.editCount === 1,
    JSON.stringify(same).slice(0, 300));
  const visitorView = dataOf(await action("getConversation",
    { id: vs1.id, visitorToken: vs1.visitorToken }));
  check("访客看不到待发改期内容",
    !(visitorView.messages ?? [])
      .some((m) => m.body.includes("改到下午")));

  // 2) 改期后到期按新正文投递、已发送不可再改
  backdate(made1.id);
  await action("listScheduledMessages",
    { ...A, conversationId: vs1.id });
  const sent1 = (await listSched(A, vs1.id))
    .find((m) => m.id === made1.id);
  const conv1 = dataOf(await action("getConversation",
    { ...S, id: vs1.id }));
  check("改期后到期按新正文投递、旧正文未发出",
    sent1?.status === "sent"
    && (conv1.messages ?? []).some((m) =>
      m.sender === "agent" && m.body.includes("改到下午"))
    && !(conv1.messages ?? []).some((m) =>
      m.body.includes("约错")),
    JSON.stringify(sent1));
  const editSent = await action("updateScheduledMessage",
    { ...A, id: made1.id, conversationId: vs1.id,
      body: "已发送还想改496", sendAt: inMs(3600e3) });
  check("已发送不可改期编辑",
    errOf(editSent).includes("已发送"), errOf(editSent));

  // 3) 未发出重约：他人接待先拦、恢复后重约成功再投递
  const vs2 = await mkConv("访客496重约");
  const made2 = dataOf(await action("scheduleMessage",
    { ...A, conversationId: vs2.id,
      body: "未发出待重约496", sendAt: inMs(3600e3) })).scheduled;
  await action("updateConversation", { ...S, id: vs2.id,
    assignee: "客服乙496", intent: "transfer" });
  backdate(made2.id);
  const failed2 = (await listSched(S, vs2.id))
    .find((m) => m.id === made2.id);
  check("到期他人接待标未发出（重约前置）",
    failed2?.status === "failed"
    && failed2.failReason.includes("客服乙496"),
    JSON.stringify(failed2));
  const editWhileOther = await action("updateScheduledMessage",
    { ...A, id: made2.id, conversationId: vs2.id,
      body: "他人接待时重约496", sendAt: inMs(3600e3) });
  check("会话他人接待时重约拒绝并指明先接入",
    errOf(editWhileOther).includes("客服乙496"),
    errOf(editWhileOther));
  await action("updateConversation", { ...S, id: vs2.id,
    assignee: "客服甲496", intent: "transfer" });
  const requeued = dataOf(await action("updateScheduledMessage",
    { ...A, id: made2.id, conversationId: vs2.id,
      body: "恢复接待后重约送达496", sendAt: inMs(3600e3) }));
  check("未发出改期重约重新待发、清失败原因、留痕",
    requeued.changed === true
    && requeued.scheduled?.status === "pending"
    && requeued.scheduled?.failReason === ""
    && requeued.scheduled?.editCount === 1,
    JSON.stringify(requeued).slice(0, 300));
  backdate(made2.id);
  await action("listScheduledMessages",
    { ...A, conversationId: vs2.id });
  const conv2 = dataOf(await action("getConversation",
    { ...S, id: vs2.id }));
  check("重约到期投递新正文",
    (await listSched(A, vs2.id))
      .find((m) => m.id === made2.id)?.status === "sent"
    && (conv2.messages ?? []).some((m) =>
      m.sender === "agent" && m.body.includes("重约送达496")));

  // 4) 敏感词 needConfirm 不保存、确认后保存
  const word = dataOf(await action("saveSensitiveWord",
    { ...S, word: "违禁词496" }));
  const made3 = dataOf(await action("scheduleMessage",
    { ...A, conversationId: vs2.id,
      body: "干净待发496", sendAt: inMs(3600e3) })).scheduled;
  const needConfirm = dataOf(await action(
    "updateScheduledMessage",
    { ...A, id: made3.id, conversationId: vs2.id,
      body: "含违禁词496的改期", sendAt: inMs(7200e3) }));
  const stillClean = (await listSched(A, vs2.id))
    .find((m) => m.id === made3.id);
  check("改期命中敏感词未确认不保存回 needConfirm",
    needConfirm.ok === false && needConfirm.needConfirm === true
    && needConfirm.hits.includes("违禁词496")
    && stillClean?.body === "干净待发496"
    && stillClean?.editCount === 0,
    JSON.stringify(needConfirm));
  const confirmed = dataOf(await action(
    "updateScheduledMessage",
    { ...A, id: made3.id, conversationId: vs2.id,
      body: "含违禁词496的改期", sendAt: inMs(7200e3),
      confirmSensitive: true }));
  check("确认坚持后改期保存",
    confirmed.changed === true
    && confirmed.scheduled?.editCount === 1,
    JSON.stringify(confirmed).slice(0, 300));
  await action("deleteSensitiveWord", { ...S, id: word.id });

  // 5) 已取消不可改；未登录无入口
  await action("cancelScheduledMessage",
    { ...A, id: made3.id, conversationId: vs2.id });
  const editCancelled = await action("updateScheduledMessage",
    { ...A, id: made3.id, conversationId: vs2.id,
      body: "已取消还想改496", sendAt: inMs(3600e3) });
  const noAuth = await action("updateScheduledMessage",
    { sessionToken: "", id: made3.id, conversationId: vs2.id,
      body: "未登录改496", sendAt: inMs(3600e3) });
  check("已取消不可改、未登录拒绝",
    errOf(editCancelled).includes("已取消")
    && noAuth.status >= 400,
    errOf(editCancelled) + errOf(noAuth));

  // 6) 未发出重约复检待发上限（本人 20 条）
  const vs3 = await mkConv("访客496上限");
  const made4 = dataOf(await action("scheduleMessage",
    { ...A, conversationId: vs3.id,
      body: "上限待重约496", sendAt: inMs(3600e3) })).scheduled;
  await action("updateConversation", { ...S, id: vs3.id,
    assignee: "客服乙496", intent: "transfer" });
  backdate(made4.id);
  await listSched(S, vs3.id);
  await action("updateConversation", { ...S, id: vs3.id,
    assignee: "客服甲496", intent: "transfer" });
  const db = new Database(join(dataDir, "juzhong.db"));
  const ins = db.query(`INSERT INTO scheduled_messages
    (conversation_id, agent_name, body, send_at, status,
     confirm_sensitive, sensitive_hits, fail_reason,
     edited_by, edit_count, created_at, updated_at)
    VALUES (?, '客服甲496', '占位待发496', ?, 'pending',
     0, '', '', '', 0, ?, ?)`);
  for (let i = 0; i < 20; i++) {
    ins.run(vs3.id, Date.now() + 3600e3, Date.now(), Date.now());
  }
  db.close();
  const overCap = await action("updateScheduledMessage",
    { ...A, id: made4.id, conversationId: vs3.id,
      body: "上限重约496", sendAt: inMs(3600e3) });
  check("未发出重约复检本人待发上限 20 条",
    errOf(overCap).includes("20 条上限"), errOf(overCap));

  // 7) 审计只记编号不记正文；改名连带改动人
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "改期编辑定时发送", outcome: "all" }));
  check("改期进操作审计且不含正文",
    (audit.items ?? []).some((i) =>
      i.action === "updateScheduledMessage")
    && !JSON.stringify(audit.items ?? [])
      .includes("改到下午"),
    JSON.stringify(audit.items ?? []).slice(0, 400));
  const accounts = dataOf(await action("listAccounts", S))
    .items ?? [];
  const aAcct = accounts.find((a) => a.name === "客服甲496");
  await action("updateAccount", { ...S, id: aAcct.id,
    name: "客服甲496新", role: "agent", phone: "",
    email: "a496@example.com" });
  const renamed = (await listSched(S, vs1.id))
    .find((m) => m.id === made1.id);
  check("改名连带改动人供核对",
    renamed?.editedBy === "客服甲496新"
    && renamed?.agentName === "客服甲496新",
    JSON.stringify(renamed));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
