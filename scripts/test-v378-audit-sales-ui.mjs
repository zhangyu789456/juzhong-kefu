/* v3.7.8 审计/UI/售卖回归：待接手转接不能被直调绕过抢接
   （改前实测：转接指定目标客服等待接手时，非指定客服点
   「接入」/直调 updateConversation 指派自己、直接回复
   （回复即接入）双双成功抢走会话，待接手记录悬空
   pending，目标客服随后点接手反被「已由外人接待」拒绝，
   交接卡片无从结案。现一切变接待人/新接入入口统一认
   待接手指定：直调接入/改派、回复/发图、宏回复/指派、
   抢接、触发器 assign_agent/assign_group 非指定客服/
   组外成员一律拒绝且不落消息不半执行；指定客服本人、
   组内成员、管理员介入原路径不变，目标随后正常接手。）
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行
   （需先 bun run build 生成当前 server.bundle.mjs）。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
check("版本 3.7.8 多处一致", CUR === "3.7.8"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.7<em>.8</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.7.8）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("待接手防绕接线（服务端统一校验+界面隐藏接入/卡片明示）",
  actSrc.includes("assertPendingTransferAllows")
  && actSrc.includes("不能绕过交接卡片直接接入或指派")
  && appSrc.includes("已有待接手转接时等待/AI 中不显示「接入」")
  && appSrc.includes("不能绕过指定客服或技能组（管理员介入除外）"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v378-"));
const port = 37800 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_VISITOR_PER_MIN: "1000",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000" },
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
  const convOf = async (id) =>
    dataOf(await action("getConversation", { ...S, id })).conversation ?? {};
  const msgsOf = async (id) =>
    dataOf(await action("getConversation", { ...S, id })).messages ?? [];
  const recOf = async (id, rid) =>
    (dataOf(await action("listTransfers", { ...S, conversationId: id })).items ?? [])
      .find((x) => x.id === rid);

  for (const [acc, name] of [["target378@example.com", "目标378"],
      ["outsider378@example.com", "外人378"],
      ["xiaowang378@example.com", "小王"]]) {
    await action("createAccount", { ...S, account: acc, name,
      role: "agent", password: "InitPass456!" });
  }
  const T = { sessionToken: await loginAs("target378@example.com", "InitPass456!") };
  const O = { sessionToken: await loginAs("outsider378@example.com", "InitPass456!") };
  const G = { sessionToken: await loginAs("xiaowang378@example.com", "InitPass456!") };
  check("目标/外人/组内登录", Boolean(T.sessionToken && O.sessionToken && G.sessionToken));
  const settings = dataOf(await action("getSettings", S)).settings;
  settings.agents = settings.agents.map((a) => ({
    ...a, capacity: 20, presence: "online", online: true,
  }));
  const savedSettings = await action("saveSettings", { ...S, settings });
  check("坐席设置保存（小王默认属售后组）", savedSettings.status === 200,
    errOf(savedSettings));
  await action("createSkillGroup", { ...S, name: "售后组", questionTypes: "退款" });

  const mkPending = async (visitorName, target) => {
    const vs = dataOf(await action("visitorStart", { visitorName }));
    await action("updateConversation",
      { ...S, id: vs.id, status: "active", assignee: "我" });
    const tr = dataOf(await action("transferConversation",
      { ...S, conversationId: vs.id, ...target, reason: "防绕378" }));
    return { id: vs.id, recordId: tr.record?.id, visitorToken: vs.visitorToken };
  };

  /* A 指定客服：外人直调接入/指派自己/回复/发图全被拒，
     会话仍等待无人、记录仍 pending、无外人消息落库 */
  const p1 = await mkPending("访客378甲", { toAgent: "目标378" });
  const direct = await action("updateConversation",
    { ...O, id: p1.id, intent: "accept", status: "active" });
  const assignSelf = await action("updateConversation",
    { ...O, id: p1.id, status: "active", assignee: "外人378" });
  const reply = await action("agentSend",
    { ...O, conversationId: p1.id, body: "外人抢答378" });
  const sticker = await action("sendImageMessage",
    { ...O, conversationId: p1.id, senderRole: "agent", sticker: "hello" });
  const conv1 = await convOf(p1.id);
  check("指定客服待接手：外人直调接入/指派/回复/发图全拒（改前全成功抢走）",
    errOf(direct).includes("指定由 目标378 接手")
    && errOf(assignSelf).includes("指定由 目标378 接手")
    && errOf(reply).includes("指定由 目标378 接手")
    && errOf(sticker).includes("指定由 目标378 接手")
    && conv1.status === "waiting" && !conv1.assignee
    && (await recOf(p1.id, p1.recordId))?.status === "pending"
    && !(await msgsOf(p1.id)).some((m) => String(m.body).includes("外人抢答378")),
    JSON.stringify([direct.body, reply.body, conv1.status, conv1.assignee]));

  /* B 宏：外人宏回复/宏指派自己被拒不半执行；目标随后正常接手 */
  const replyMacro = dataOf(await action("createMacro",
    { ...S, name: "抢答宏378", replyBody: "宏抢答378" }));
  const assignMacro = dataOf(await action("createMacro",
    { ...S, name: "指派外人宏378", assignee: "外人378" }));
  const macroReply = await action("executeMacro",
    { ...O, conversationId: p1.id, macroId: replyMacro.id });
  const macroAssign = await action("executeMacro",
    { ...O, conversationId: p1.id, macroId: assignMacro.id });
  check("外人宏回复/宏指派被拒且未发消息",
    errOf(macroReply).includes("指定由 目标378 接手")
    && errOf(macroAssign).includes("指定由 目标378 接手")
    && !(await msgsOf(p1.id)).some((m) => String(m.body).includes("宏抢答378"))
    && !(await convOf(p1.id)).assignee,
    JSON.stringify([macroReply.body, macroAssign.body]));
  const acc1 = await action("acceptTransfer", { ...T, recordId: p1.recordId });
  check("拦截后目标客服正常接手（改前被外人抢走后接手被拒）",
    dataOf(acc1).record?.status === "accepted"
    && (await convOf(p1.id)).assignee === "目标378",
    JSON.stringify(acc1.body));

  /* C 指定客服本人回复即接入原路径不变，交接卡片收尾记录 */
  const p2 = await mkPending("访客378乙", { toAgent: "目标378" });
  const sendSelf = await action("agentSend",
    { ...T, conversationId: p2.id, body: "目标本人回复378" });
  const acc2 = await action("acceptTransfer", { ...T, recordId: p2.recordId });
  check("指定客服本人回复接入+卡片收尾不变",
    dataOf(sendSelf).delivered === true
    && (await convOf(p2.id)).assignee === "目标378"
    && dataOf(acc2).record?.status === "accepted",
    JSON.stringify([sendSelf.body, acc2.body]));

  /* D 技能组：组外直调/回复被拒，组内成员可接手 */
  const p3 = await mkPending("访客378丙", { toGroup: "售后组" });
  const outDirect = await action("updateConversation",
    { ...O, id: p3.id, intent: "accept", status: "active" });
  const outReply = await action("agentSend",
    { ...O, conversationId: p3.id, body: "组外抢答378" });
  const inAcc = await action("acceptTransfer", { ...G, recordId: p3.recordId });
  check("技能组待接手：组外直调/回复被拒，组内接手成功",
    errOf(outDirect).includes("面向技能组「售后组」")
    && errOf(outReply).includes("面向技能组「售后组」")
    && dataOf(inAcc).record?.status === "accepted"
    && (await convOf(p3.id)).assignee === "小王",
    JSON.stringify([outDirect.body, outReply.body, inAcc.body]));

  /* E 抢接：管理员先改派自己（豁免），外人抢接被拒，目标可抢接 */
  const p4 = await mkPending("访客378丁", { toAgent: "目标378" });
  await action("updateConversation",
    { ...S, id: p4.id, status: "active", assignee: "我" });
  const takeoverOut = await action("takeoverConversation",
    { ...O, conversationId: p4.id, confirmed: true, reason: "抢接378" });
  check("管理员改派豁免后外人抢接指定会话被拒",
    errOf(takeoverOut).includes("指定由 目标378 接手")
    && (await convOf(p4.id)).assignee === "我"
    && (await recOf(p4.id, p4.recordId))?.status === "pending",
    JSON.stringify(takeoverOut.body));

  /* F 触发器：访客消息命中 assign_agent 外人被拒记日志，
     会话保持待接手；assign_group 改组同样被拒 */
  await action("createSkillGroup", { ...S, name: "售前组", questionTypes: "售前" });
  const rule = dataOf(await action("createTriggerRule", { ...S,
    name: "派外人378", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["派单378"] }],
    actions: [{ type: "assign_agent", agent: "外人378" },
      { type: "assign_group", group: "售前组" }],
  }));
  check("建触发器规则", rule.id > 0, JSON.stringify(rule));
  const p5 = await mkPending("访客378戊", { toAgent: "目标378" });
  await action("visitorSend", { conversationId: p5.id,
    visitorToken: p5.visitorToken, body: "派单378 在吗" });
  const conv5 = await convOf(p5.id);
  const logs = dataOf(await action("listTriggerLogs",
    { ...S, ruleId: rule.id })).items ?? [];
  check("触发器指派外人/改组被拒，会话保持待接手",
    conv5.status === "waiting" && !conv5.assignee
    && conv5.routingGroup !== "售前组"
    && (await recOf(p5.id, p5.recordId))?.status === "pending"
    && logs.some((l) => (l.actions ?? []).every((a) => !a.ok
      && String(a.detail).includes("待接手"))),
    JSON.stringify([conv5.status, conv5.assignee, conv5.routingGroup, logs]).slice(0, 900));
  const acc5 = await action("acceptTransfer", { ...T, recordId: p5.recordId });
  check("触发器未绕过后目标正常接手",
    dataOf(acc5).record?.status === "accepted"
    && (await convOf(p5.id)).assignee === "目标378",
    JSON.stringify(acc5.body));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.7.8 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
