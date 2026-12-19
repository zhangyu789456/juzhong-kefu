/* v3.5.8 审计/UI/售卖回归：设置页坐席改名/移除连带与身份防裂
   （此前坐席名单改姓名只改坐席行，账号/会话接待人/工单负责人/
   技能组成员/宏与触发器指派/个人话术/未结转账停在旧名，同一人
   裂成两个身份；移除仍在接待的坐席后接待人成幽灵，有账号者
   移除坐席仍可登录接待）。登录页未动；微信/QQ/在线支付未配置
   不变。用 bun 运行。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知问题，
   本脚本只钉当前版本。 */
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
check("版本 3.5.8 多处一致", CUR === "3.5.8"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.5<em>.8</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.5.8）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("改名连带唯一辅助接线", actSrc.includes("renameAgentIdentity")
  && actSrc.includes("seatIdentityInUse")
  && appSrc.includes("坐席改名保存时自动同步账号姓名"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v358-"));
const port = 35800 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000" },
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

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const dbExec = (sql, ...params) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    const out = db.query(sql).all(...params);
    db.close();
    return out;
  };
  const getSettings = async () =>
    dataOf(await action("getSettings", S)).settings;
  const saveAgents = async (mutate) => {
    const settings = await getSettings();
    settings.agents = mutate(settings.agents);
    return action("saveSettings", { ...S, settings });
  };

  /* ---- A 坐席改名同步全部当前归属 ---- */
  await action("createAccount", { ...S, account: "seat358@example.com",
    name: "SeatOld358", role: "agent", password: "InitPass456!" });
  await action("createAccount", { ...S, account: "other358@example.com",
    name: "Other358", role: "agent", password: "InitPass456!" });
  const fixture = await saveAgents((agents) => agents.map((a) => ({
    ...a, capacity: 20,
    ...(a.name === "小王" || a.name === "小李"
      ? { presence: "offline", online: false } : {}),
  })));
  check("夹具设置保存", !errOf(fixture), errOf(fixture));
  const seat = await loginAs("seat358@example.com", "InitPass456!");
  check("坐席客服登录", Boolean(seat));
  const A = { sessionToken: seat };
  const vs = dataOf(await action("visitorStart", { visitorName: "访客358" }));
  await action("updateConversation",
    { ...S, id: vs.id, status: "active", assignee: "SeatOld358" });
  const ticket = dataOf(await action("saveTicket",
    { ...S, title: "工单358", description: "x" }));
  await action("claimTicket", { ...A, id: ticket.id, agentName: "SeatOld358" });
  const grp = dataOf(await action("createSkillGroup",
    { ...S, name: "组358" })).item;
  await action("addGroupMember",
    { ...S, groupId: grp.id, agentName: "SeatOld358" });
  await action("createMacro", { ...S, name: "宏358", reply: "",
    tags: [], assignee: "SeatOld358", setStatus: "" });
  await action("createTriggerRule", { ...S, name: "派单358", enabled: true,
    matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["派单358"] }],
    actions: [{ type: "assign_agent", agent: "SeatOld358" }] });
  await action("savePhrase", { ...A, title: "个人话术358", body: "hi",
    category: "通用", scope: "personal" });
  const now = Date.now();
  dbExec(`INSERT INTO agent_notifications
    (agent_name, conversation_id, type, title, body, is_read, created_at)
    VALUES ('SeatOld358', ?, 'mention', '提及358', '摘录358', 0, ?)`,
    vs.id, now);
  dbExec(`INSERT INTO chat_transfers
    (conversation_id, sender_role, sender_name, receiver_name, kind,
     amount_cents, status, created_at)
    VALUES (?, 'visitor', '访客358', 'SeatOld358', 'transfer', 1000,
     'pending', ?)`, vs.id, now);
  dbExec(`INSERT INTO transfer_records
    (conversation_id, from_agent, to_agent, to_group, reason, status,
     created_at)
    VALUES (?, '我', 'SeatOld358', '', '转接358', 'pending', ?)`,
    vs.id, now);

  const renamed = await saveAgents((agents) => agents.map((a) =>
    a.name === "SeatOld358" ? { ...a, name: "SeatNew358" } : a));
  check("设置页坐席改名保存成功", !errOf(renamed), errOf(renamed));
  const acct = dbExec(`SELECT name, agent_name FROM accounts
    WHERE username='seat358@example.com'`)[0];
  check("账号姓名/agentName 同步新名",
    acct?.name === "SeatNew358" && acct?.agent_name === "SeatNew358",
    JSON.stringify(acct));
  check("会话接待人同步新名",
    dbExec("SELECT assignee FROM conversations WHERE id=?", vs.id)[0]
      ?.assignee === "SeatNew358");
  check("工单负责人同步新名",
    dbExec("SELECT owner FROM tickets WHERE id=?", ticket.id)[0]
      ?.owner === "SeatNew358");
  check("技能组成员同步新名",
    dbExec("SELECT agent_name FROM group_members WHERE group_id=?",
      grp.id)[0]?.agent_name === "SeatNew358");
  check("宏指派同步新名",
    dbExec("SELECT assignee FROM macros WHERE name='宏358'")[0]
      ?.assignee === "SeatNew358");
  check("触发器指派同步新名",
    String(dbExec("SELECT actions FROM trigger_rules WHERE name='派单358'")[0]
      ?.actions ?? "").includes("SeatNew358"));
  check("个人话术 owner 同步新名",
    dbExec("SELECT owner FROM phrases WHERE title='个人话术358'")[0]
      ?.owner === "SeatNew358");
  check("未读通知收件人同步新名",
    dbExec(`SELECT agent_name FROM agent_notifications
      WHERE title='提及358'`)[0]?.agent_name === "SeatNew358");
  check("未结转账收款人同步新名",
    dbExec(`SELECT receiver_name FROM chat_transfers
      WHERE conversation_id=?`, vs.id)[0]?.receiver_name === "SeatNew358");
  check("待接手转接目标同步新名",
    dbExec(`SELECT to_agent FROM transfer_records
      WHERE conversation_id=? AND status='pending'`, vs.id)[0]
      ?.to_agent === "SeatNew358");
  const reply = await action("agentSend",
    { ...A, conversationId: vs.id, body: "改名后本人回复358" });
  check("改名后本人原会话回复不被占用拦截", !errOf(reply), errOf(reply));
  const claim2 = dataOf(await action("saveTicket",
    { ...S, title: "工单358乙", description: "y" }));
  const claimRes = await action("claimTicket",
    { ...A, id: claim2.id, agentName: "SeatNew358" });
  check("改名后本人认领工单（坐席校验认新名）",
    !errOf(claimRes) && dataOf(claimRes).owner === "SeatNew358",
    errOf(claimRes));

  /* ---- B 纯写法变更同步展示写法 ---- */
  const variant = await saveAgents((agents) => agents.map((a) =>
    a.name === "SeatNew358" ? { ...a, name: "seatnew358" } : a));
  check("纯大小写写法变更保存成功", !errOf(variant), errOf(variant));
  check("写法变更账号与接待人同步新写法",
    dbExec(`SELECT agent_name FROM accounts
      WHERE username='seat358@example.com'`)[0]?.agent_name === "seatnew358"
    && dbExec("SELECT assignee FROM conversations WHERE id=?", vs.id)[0]
      ?.assignee === "seatnew358");
  const variantBack = await saveAgents((agents) => agents.map((a) =>
    a.name === "seatnew358" ? { ...a, name: "SeatNew358" } : a));
  check("写法改回保存成功", !errOf(variantBack), errOf(variantBack));

  /* ---- C 改名撞其他成员拒绝且不落库 ---- */
  const clash = await saveAgents((agents) => agents.map((a) =>
    a.name === "SeatNew358" ? { ...a, name: "Other358" } : a));
  check("坐席改名撞其他坐席拒绝",
    errOf(clash).includes("重复") || errOf(clash).includes("已被其他成员使用"),
    errOf(clash));
  /* 只有账号无坐席行的同名成员：坐席重名校验看不见，靠改名
     防合并校验拒绝（否则归属并到另一个人头上） */
  dbExec(`INSERT INTO accounts
    (username, name, role, password_hash, must_change_password, enabled,
     agent_name, created_at, updated_at)
    VALUES ('ghost358@example.com', 'Ghost358', 'agent', 'x', 0, 1,
     'Ghost358', ?, ?)`, now, now);
  const clashAccount = await saveAgents((agents) => agents.map((a) =>
    a.name === "SeatNew358" ? { ...a, name: "Ghost358" } : a));
  check("坐席改名撞无坐席账号拒绝防身份合并",
    errOf(clashAccount).includes("已被其他成员使用"), errOf(clashAccount));
  check("拒绝后坐席名单不变",
    (await getSettings()).agents.some((a) => a.name === "SeatNew358"));

  /* ---- D 移除有账号坐席拒绝 ---- */
  const removeAcct = await saveAgents((agents) =>
    agents.filter((a) => a.name !== "SeatNew358"));
  check("移除有账号坐席拒绝并指明成员管理",
    errOf(removeAcct).includes("仍有登录账号")
    && errOf(removeAcct).includes("成员管理"), errOf(removeAcct));
  check("拒绝后坐席仍在名单",
    (await getSettings()).agents.some((a) => a.name === "SeatNew358"));

  /* ---- E 纯坐席：有归属移除拒绝、无归属可移除/整批替换 ---- */
  const addPure = await saveAgents((agents) => [...agents,
    { name: "PureA358", group: "", online: true, account: "",
      presence: "online", enabled: true, capacity: 5 },
    { name: "PureB358", group: "", online: true, account: "",
      presence: "online", enabled: true, capacity: 5 },
    { name: "PureIdle358", group: "", online: false, account: "",
      presence: "offline", enabled: true, capacity: 5 }]);
  check("新增纯坐席保存成功", !errOf(addPure), errOf(addPure));
  const vsA = dataOf(await action("visitorStart", { visitorName: "访客358甲" }));
  await action("updateConversation",
    { ...S, id: vsA.id, status: "active", assignee: "PureA358" });
  const vsB = dataOf(await action("visitorStart", { visitorName: "访客358乙" }));
  await action("updateConversation",
    { ...S, id: vsB.id, status: "active", assignee: "PureB358" });
  const removePure = await saveAgents((agents) =>
    agents.filter((a) => a.name !== "PureA358"));
  check("移除接待中纯坐席拒绝",
    errOf(removePure).includes("仍在接待未结束会话"), errOf(removePure));
  const removeIdle = await saveAgents((agents) =>
    agents.filter((a) => a.name !== "PureIdle358"));
  check("移除无账号无归属纯坐席放行", !errOf(removeIdle), errOf(removeIdle));

  /* ---- F 多位同时改名无对应拒绝、逐位改名同步 ---- */
  const bulkRename = await saveAgents((agents) => agents.map((a) =>
    a.name === "PureA358" ? { ...a, name: "PureC358" }
      : a.name === "PureB358" ? { ...a, name: "PureD358" } : a));
  check("多位纯坐席同时改名无账号对应拒绝（不猜配对）",
    errOf(bulkRename).includes("不能直接在坐席名单里移除或改名"),
    errOf(bulkRename));
  check("拒绝后归属不变",
    dbExec("SELECT assignee FROM conversations WHERE id=?", vsA.id)[0]
      ?.assignee === "PureA358");
  const singleRename = await saveAgents((agents) => agents.map((a) =>
    a.name === "PureA358" ? { ...a, name: "PureC358" } : a));
  check("纯坐席逐位改名保存成功", !errOf(singleRename), errOf(singleRename));
  check("纯坐席改名接待人同步",
    dbExec("SELECT assignee FROM conversations WHERE id=?", vsA.id)[0]
      ?.assignee === "PureC358");

  /* ---- G 成员改名仍走同一连带（抽取 helper 回归） ---- */
  const accounts = dataOf(await action("listAccounts", S)).items ?? [];
  const seatId = accounts.find((a) => a.name === "SeatNew358")?.id;
  const memberRename = await action("updateAccount", { ...S, id: seatId,
    name: "SeatFinal358", role: "agent", phone: "",
    email: "seat358@example.com" });
  check("成员管理改名保存成功", !errOf(memberRename), errOf(memberRename));
  check("成员改名坐席行与接待人同步",
    (await getSettings()).agents.some((a) => a.name === "SeatFinal358")
    && dbExec("SELECT assignee FROM conversations WHERE id=?", vs.id)[0]
      ?.assignee === "SeatFinal358"
    && dbExec("SELECT owner FROM tickets WHERE id=?", ticket.id)[0]
      ?.owner === "SeatFinal358");

  /* ---- H 普通设置保存不受影响 ---- */
  const normal = await saveAgents((agents) => agents.map((a) =>
    a.name === "SeatFinal358" ? { ...a, capacity: 9 } : a));
  check("普通坐席容量调整保存成功", !errOf(normal), errOf(normal));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.5.8 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
