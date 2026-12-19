/* v3.4.2 审计/UI/售卖回归：宏引用完整、接待绕过与改名连带
   身份归一（此前宏指派不存在的人保存假成功、异写法落库执行
   写进 assignee 绕接待量计数、同名宏并存、空宏可保存；账号
   到期时宏仍能接待新会话；标签合并超限回复先发半执行；成员
   改名连带只认旧名精确写法，存量异写法引用停在旧名指向不
   存在的人）。登录页未动；微信/QQ/在线支付未配置不变。
   用 bun 运行。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const CUR = JSON.parse(read("package.json")).version;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 900)); }
};
const appSrc = read("client/src/App.tsx");
const actSrc = read("server/src/actions.ts");
check("版本 3.4.2 多处一致", CUR === "3.4.2"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.4<em>.2</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.4.2）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("宏校验/接待拦截/改名归一接线",
  actSrc.includes("validateMacroInput")
  && actSrc.includes("macroReassigns")
  && actSrc.includes("宏追加后标签总长度超过 200 字")
  && appSrc.includes("宏至少要有一个可执行步骤"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v342-"));
const port = 34200 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!" },
    stdio: ["ignore", "pipe", "pipe"],
  });
};
const stopServer = async () => {
  if (!proc) return;
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  proc = null;
};
const waitHealth = async () => {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return await r.json(); }
    catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
};
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (res) => res.body.data ?? {};
const errOf = (res) => String(res.body.error ?? "");
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return "";
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    const again = dataOf(await action("login",
      { account, password: "AgentPass456!" }));
    return again.sessionToken ?? "";
  }
  return first.sessionToken;
};
const macrosOf = async (S) =>
  dataOf(await action("listMacros", S)).items ?? [];
const convOf = async (S, id) =>
  dataOf(await action("getConversation", { ...S, id })).conversation ?? {};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const accounts0 = dataOf(await action("listAccounts", S)).items ?? [];
  const adminName = accounts0.find((a) => a.role === "admin")?.agentName
    || accounts0.find((a) => a.role === "admin")?.name || "admin";

  /* 成员 Alice342 并登录上线（坐席 online） */
  const mk = await action("createAccount", { ...S,
    account: "alice342@example.com", name: "Alice342",
    role: "agent", password: "InitPass456!" });
  check("建成员 Alice342", dataOf(mk).ok === true, errOf(mk));
  const aliceToken = await loginAs("alice342@example.com", "InitPass456!");
  check("Alice 登录上线", Boolean(aliceToken));

  /* 宏保存校验：异写法指派归一、不存在/空宏/同名拒绝 */
  const assignMacro = dataOf(await action("createMacro", { ...S,
    name: "转Alice342", assignee: "alice342" }));
  const macroList1 = await macrosOf(S);
  check("异写法指派宏保存归一到现有写法",
    assignMacro.id > 0
    && macroList1.find((m) => m.id === assignMacro.id)?.assignee === "Alice342",
    JSON.stringify(macroList1));
  const ghost = await action("createMacro", { ...S,
    name: "转幽灵342", assignee: "幽灵客服342" });
  check("指派不存在的人保存拒绝不假成功",
    errOf(ghost).includes("不存在")
    && !(await macrosOf(S)).some((m) => m.name === "转幽灵342"),
    JSON.stringify(ghost.body));
  const empty = await action("createMacro", { ...S, name: "空宏342" });
  check("四步全空宏保存拒绝",
    errOf(empty).includes("至少要有一个可执行步骤")
    && !(await macrosOf(S)).some((m) => m.name === "空宏342"),
    JSON.stringify(empty.body));
  const replyMacro = dataOf(await action("createMacro", { ...S,
    name: "Refund342", replyBody: "您好，退款已受理342" }));
  const dup = await action("createMacro", { ...S,
    name: "refund342", replyBody: "另一条" });
  check("同名宏（大小写异写法）保存拒绝",
    replyMacro.id > 0 && errOf(dup).includes("已有名为"),
    JSON.stringify(dup.body));
  const badUpdate = await action("updateMacro", { ...S,
    id: replyMacro.id, name: "Refund342", replyBody: "",
    addTags: "", assignee: "", setStatus: "" });
  check("改成空宏拒绝且原宏不变",
    errOf(badUpdate).includes("至少要有一个可执行步骤")
    && (await macrosOf(S)).find((m) => m.id === replyMacro.id)
      ?.replyBody === "您好，退款已受理342",
    JSON.stringify(badUpdate.body));

  /* 正常执行指派宏：会话 assignee 为归一写法 */
  const vs1 = dataOf(await action("visitorStart", { visitorName: "访客342甲" }));
  const exec1 = await action("executeMacro", { ...S,
    conversationId: vs1.id, macroId: assignMacro.id });
  const conv1 = await convOf(S, vs1.id);
  check("执行指派宏会话接待人为归一写法",
    dataOf(exec1).ok === true && conv1.assignee === "Alice342",
    JSON.stringify([exec1.body, conv1.assignee]));

  /* 标签合并超限：回复不先发、不半执行 */
  const tagMacro = dataOf(await action("createMacro", { ...S,
    name: "长标签342", replyBody: "长标签回复342不应发出",
    addTags: "b".repeat(20) }));
  const vs2 = dataOf(await action("visitorStart", { visitorName: "访客342乙" }));
  await action("updateConversation", { ...S, id: vs2.id,
    tags: "a".repeat(190) });
  const execTag = await action("executeMacro", { ...S,
    conversationId: vs2.id, macroId: tagMacro.id });
  const detail2 = dataOf(await action("getConversation", { ...S, id: vs2.id }));
  check("标签合并超限拒绝且回复未发出",
    errOf(execTag).includes("超过 200 字")
    && !(detail2.messages ?? []).some(
      (m) => m.body === "长标签回复342不应发出")
    && (detail2.conversation?.tags ?? "").length === 190,
    JSON.stringify(execTag.body));

  /* 账号到期：宏接待新会话拦截，整理类宏不拦 */
  const assignAdminMacro = dataOf(await action("createMacro", { ...S,
    name: "转管理员342", assignee: adminName }));
  const vs3 = dataOf(await action("visitorStart", { visitorName: "访客342丙" }));
  await action("executeMacro", { ...S,
    conversationId: vs3.id, macroId: assignAdminMacro.id });
  const conv3Before = await convOf(S, vs3.id);
  check("到期前宏指派管理员成功（等待中已指派）",
    conv3Before.assignee === adminName && conv3Before.status !== "active",
    JSON.stringify(conv3Before));
  const settings = dataOf(await action("getSettings", S)).settings;
  settings.accountStatus = "expired";
  await action("saveSettings", { ...S, settings });
  const execExpired = await action("executeMacro", { ...S,
    conversationId: vs3.id, macroId: replyMacro.id });
  const conv3After = await convOf(S, vs3.id);
  const detail3 = dataOf(await action("getConversation", { ...S, id: vs3.id }));
  check("到期后回复宏接待新会话被拦且未发回复",
    errOf(execExpired).includes("账号已到期")
    && conv3After.status === conv3Before.status
    && !(detail3.messages ?? []).some(
      (m) => m.body === "您好，退款已受理342"),
    JSON.stringify([execExpired.body, conv3After.status]));
  const execReassign = await action("executeMacro", { ...S,
    conversationId: vs3.id, macroId: assignMacro.id });
  check("到期后宏改派他人被拦",
    errOf(execReassign).includes("账号已到期")
    && (await convOf(S, vs3.id)).assignee === adminName,
    JSON.stringify(execReassign.body));
  const tagOnlyMacro = dataOf(await action("createMacro", { ...S,
    name: "只打标签342", addTags: "到期整理342" }));
  const execTagOnly = await action("executeMacro", { ...S,
    conversationId: vs3.id, macroId: tagOnlyMacro.id });
  check("到期后只打标签整理宏不拦",
    dataOf(execTagOnly).ok === true
    && (await convOf(S, vs3.id)).tags.includes("到期整理342"),
    JSON.stringify(execTagOnly.body));
  const settings2 = dataOf(await action("getSettings", S)).settings;
  settings2.accountStatus = "trial";
  await action("saveSettings", { ...S, settings: settings2 });

  /* 存量异写法夹具：宏/触发器/会话/工单/组/备注/话术/通知/
     已读/抽检全部停在 alice342 异写法 */
  await stopServer();
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const legacyMacroId = db.query(`INSERT INTO macros
    (name, reply_body, add_tags, assignee, set_status, created_at)
    VALUES ('存量异写法宏342', '', '', 'alice342', '', ?) RETURNING id`)
    .get(now).id;
  const legacyConvId = db.query(`INSERT INTO conversations
    (visitor_name, status, assignee, is_demo, created_at, updated_at)
    VALUES ('存量访客342', 'active', 'alice342', 0, ?, ?) RETURNING id`)
    .get(now, now).id;
  db.query(`INSERT INTO trigger_rules
    (name, enabled, match_mode, events, conditions, actions, sort_order,
     created_at, updated_at)
    VALUES ('存量触发器342', 1, 'all', '["message_received"]', '[]',
     ?, 99, ?, ?)`).run(
    JSON.stringify([{ type: "assign_agent", agent: "alice342" }]), now, now);
  db.query(`INSERT INTO tickets
    (title, status, owner, is_demo, created_at, updated_at)
    VALUES ('存量工单342', '处理中', 'alice342', 0, ?, ?)`).run(now, now);
  const groupId = db.query(`INSERT INTO skill_groups
    (name, description, question_types, created_at)
    VALUES ('存量组342', '', '', ?) RETURNING id`).get(now).id;
  db.query(`INSERT INTO group_members (group_id, agent_name, created_at)
    VALUES (?, 'alice342', ?)`).run(groupId, now);
  db.query(`INSERT INTO internal_notes
    (conversation_id, author, body, mentions, created_at)
    VALUES (?, 'alice342', '存量备注342', 'alice342', ?)`).run(legacyConvId, now);
  db.query(`INSERT INTO phrases (title, body, category, scope, owner, is_demo, created_at)
    VALUES ('存量个人话术342', '话术内容342', '通用', 'personal', 'alice342', 0, ?)`)
    .run(now);
  db.query(`INSERT INTO agent_notifications
    (agent_name, conversation_id, type, title, body, is_read, created_at)
    VALUES ('alice342', ?, 'mention', '存量通知342', '通知内容342', 0, ?)`)
    .run(legacyConvId, now);
  const noticeId = db.query(`INSERT INTO system_notices
    (kind, severity, title, body, audience, dedupe_key, is_active,
     created_by, created_at)
    VALUES ('manual', 'info', '存量系统通知342', '', 'all', '', 1, 'admin', ?)
    RETURNING id`).get(now).id;
  db.query(`INSERT INTO system_notice_reads (notice_id, agent_name, read_at)
    VALUES (?, 'alice342', ?)`).run(noticeId, now);
  db.query(`INSERT INTO qa_sample_rules
    (name, type, ratio, agent_name, tag, enabled, created_by, created_at)
    VALUES ('存量抽检342', 'agent', 100, 'alice342', '', 1, 'admin', ?)`)
    .run(now);
  db.close();
  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  const S2 = { sessionToken: admin2 };
  check("重启后管理员登录", Boolean(admin2));

  /* 存量异写法宏执行归一 */
  const vs4 = dataOf(await action("visitorStart", { visitorName: "访客342丁" }));
  const execLegacy = await action("executeMacro", { ...S2,
    conversationId: vs4.id, macroId: legacyMacroId });
  check("存量异写法宏执行会话接待人归一",
    dataOf(execLegacy).ok === true
    && (await convOf(S2, vs4.id)).assignee === "Alice342",
    JSON.stringify(execLegacy.body));

  /* 改名 Alice342 -> Alicia342：异写法引用一并改到新名 */
  const accounts = dataOf(await action("listAccounts", S2)).items ?? [];
  const alice = accounts.find((a) => a.name === "Alice342");
  const renamed = await action("updateAccount", { ...S2,
    id: alice.id, name: "Alicia342", role: "agent", phone: "",
    email: "alice342@example.com" });
  check("成员改名成功", dataOf(renamed).ok === true, errOf(renamed));
  const macroAfter = await macrosOf(S2);
  check("改名后宏指派（含存量异写法）改到新名",
    macroAfter.find((m) => m.id === legacyMacroId)?.assignee === "Alicia342"
    && macroAfter.find((m) => m.id === assignMacro.id)?.assignee === "Alicia342",
    JSON.stringify(macroAfter.map((m) => [m.name, m.assignee])));
  check("改名后存量会话接待人改到新名",
    (await convOf(S2, legacyConvId)).assignee === "Alicia342");
  const rules = dataOf(await action("listTriggerRules", S2)).items ?? [];
  check("改名后触发器指派改到新名",
    rules.some((r) => r.name === "存量触发器342"
      && r.actions?.some((a) => a.type === "assign_agent"
        && a.agent === "Alicia342")),
    JSON.stringify(rules.map((r) => [r.name, r.actions])));
  const tickets = dataOf(await action("listTickets",
    { ...S2, search: "存量工单342" })).items ?? [];
  check("改名后工单负责人改到新名",
    tickets.some((t) => t.owner === "Alicia342"),
    JSON.stringify(tickets));
  const groups = dataOf(await action("listSkillGroups", S2)).items ?? [];
  check("改名后技能组成员改到新名且不重复",
    groups.find((g) => g.name === "存量组342")?.members
      ?.filter((m) => m === "Alicia342").length === 1,
    JSON.stringify(groups));
  const notes = dataOf(await action("listInternalNotes",
    { ...S2, conversationId: legacyConvId })).items ?? [];
  check("改名后备注作者与提及改到新名",
    notes.some((n) => n.author === "Alicia342"
      && n.mentions.includes("Alicia342")),
    JSON.stringify(notes));
  const qaRules = dataOf(await action("listQaSampleRules", S2)).rules ?? [];
  check("改名后抽检指定客服改到新名",
    qaRules.some((r) => r.name === "存量抽检342"
      && r.agentName === "Alicia342"),
    JSON.stringify(qaRules));
  const aliciaToken = await loginAs("alice342@example.com", "AgentPass456!");
  const SA = { sessionToken: aliciaToken };
  const phrases = dataOf(await action("listPhrases", SA)).items ?? [];
  check("改名后个人话术归属改到新名（本人可见）",
    phrases.some((x) => x.title === "存量个人话术342"
      && x.owner === "Alicia342"),
    JSON.stringify(phrases.map((x) => [x.title, x.owner])));
  const notifs = dataOf(await action("listNotifications", SA));
  check("改名后未读通知改到新名（本人角标可见）",
    (notifs.items ?? []).some((n) => n.title === "存量通知342"),
    JSON.stringify(notifs));
  const notices = dataOf(await action("listSystemNotices", SA));
  const legacyNotice = (notices.items ?? [])
    .find((n) => n.title === "存量系统通知342");
  check("改名后系统通知已读不复活",
    Boolean(legacyNotice) && legacyNotice.isRead === true,
    JSON.stringify(legacyNotice));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.4.2 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
