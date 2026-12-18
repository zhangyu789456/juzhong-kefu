/* v3.3.0 审计/UI/售卖回归：技能组与成员删除连带一致性
   （删组此前只删组行+成员关系：待接手转接查不到组回退放行、
   组外客服可接手/拒绝越界，触发器指派/转组报组不存在失效，
   渠道继续指定已删组；删成员此前只删账号+坐席：接待中会话
   挂幽灵客服、待接手转接指定已删客服卡死、拒绝回落幽灵
   客服、未完工单负责人/技能组幽灵成员/触发器宏抽检指已删
   名静默失效、同名新账号继承已读）。登录页未动；微信/QQ/
   在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.3.0 多处一致", CUR === "3.3.0"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.3<em>.0</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.3.0）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("删除连带接线", [
  "v3.3.0 技能组删除连带",
  "v3.3.0 成员删除连带",
  "removeTriggerActions",
].every((x) => actSrc.includes(x))
  && appSrc.includes("删组会清空未结束会话指定组")
  && appSrc.includes("其接待中的未结束会话回等待队列"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v330-"));
const port = 33000 + Math.floor(Math.random() * 90);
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
  if (!first.sessionToken) return { token: "", user: null };
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    const again = dataOf(await action("login",
      { account, password: "AgentPass456!" }));
    return { token: again.sessionToken ?? "", user: again.user ?? first.user };
  }
  return { token: first.sessionToken, user: first.user };
};
const convOf = async (S, id) =>
  dataOf(await action("getConversation", { ...S, id })).conversation;

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const { token: admin } = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  for (const [account, name] of [
    ["in330@example.com", "组内客服330"],
    ["out330@example.com", "组外客服330"],
    ["del330@example.com", "待删客服330"],
    ["take330@example.com", "接手客服330"],
  ]) {
    const mk = await action("createAccount", { ...S, account, name,
      role: "agent", password: "InitPass456!" });
    check(`建坐席 ${name}`, dataOf(mk).ok === true, errOf(mk));
  }
  const outTok = (await loginAs("out330@example.com", "InitPass456!")).token;
  const delTok = (await loginAs("del330@example.com", "InitPass456!")).token;
  const takeTok = (await loginAs("take330@example.com", "InitPass456!")).token;
  check("客服登录", Boolean(outTok && delTok && takeTok));

  /* ---- 技能组删除连带 ---- */
  const grp = dataOf(await action("createSkillGroup", { ...S,
    name: "售后组330", description: "", questionTypes: "退款" }));
  const groupId = grp.item?.id;
  check("建技能组", Boolean(groupId), JSON.stringify(grp));
  await action("addGroupMember", { ...S, groupId, agentName: "组内客服330" });
  const settings = dataOf(await action("getSettings", S)).settings;
  const saveSet = await action("saveSettings", { ...S, settings: {
    ...settings,
    agents: settings.agents.map((a) => a.name === "组内客服330"
      ? { ...a, group: "售后组330" } : a),
    channels: settings.channels.map((c, i) => i === 0
      ? { ...c, assignGroup: "售后组330" } : c),
  } });
  check("坐席所属组/渠道指定组设为待删组", dataOf(saveSet).ok === true,
    errOf(saveSet));

  const vsA = dataOf(await action("visitorStart",
    { visitorName: "访客330甲", channel: "网站" }));
  const trA = dataOf(await action("transferConversation", { ...S,
    conversationId: vsA.id, toGroup: "售后组330", toAgent: "",
    reason: "删组连带330" }));
  check("转接到待删组建待接手记录", Boolean(trA.record?.id)
    && trA.record?.toGroup === "售后组330", JSON.stringify(trA));
  const vsB = dataOf(await action("visitorStart",
    { visitorName: "访客330乙", channel: "网站" }));
  await action("transferConversation", { ...S, conversationId: vsB.id,
    toGroup: "售后组330", toAgent: "", reason: "删组历史330" });
  await action("updateConversation", { ...S, id: vsB.id, status: "closed" });

  await action("createTriggerRule", { ...S, name: "指派组330",
    enabled: false, matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["330"] }],
    actions: [{ type: "assign_group", group: "售后组330" },
      { type: "auto_reply", body: "收到330" }] });
  await action("createTriggerRule", { ...S, name: "转组330",
    enabled: true, matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["转组330"] }],
    actions: [{ type: "transfer_group", group: "售后组330" }] });

  const delGroup = await action("deleteSkillGroup", { ...S, id: groupId });
  check("删除技能组成功", dataOf(delGroup).ok === true, errOf(delGroup));
  const groups = dataOf(await action("listSkillGroups", S));
  check("技能组已删", !groups.items?.some((g) => g.id === groupId),
    JSON.stringify(groups.items?.map((g) => g.name)));
  const transfersA = dataOf(await action("listTransfers",
    { ...S, conversationId: vsA.id }));
  check("待接手转接目标组清空进公共池",
    transfersA.items?.find((x) => x.id === trA.record.id)?.toGroup === "",
    JSON.stringify(transfersA.items));
  check("未结束会话指定组清空",
    (await convOf(S, vsA.id))?.routingGroup === "",
    JSON.stringify(await convOf(S, vsA.id)));
  check("已结束会话保留原组名作历史",
    (await convOf(S, vsB.id))?.routingGroup === "售后组330",
    JSON.stringify(await convOf(S, vsB.id)));
  const settings2 = dataOf(await action("getSettings", S)).settings;
  check("坐席所属组/渠道指定组清空",
    settings2.agents.find((a) => a.name === "组内客服330")?.group === ""
    && settings2.channels[0]?.assignGroup === "",
    JSON.stringify({ agents: settings2.agents.map((a) => [a.name, a.group]),
      ch0: settings2.channels[0]?.assignGroup }));
  const rules = dataOf(await action("listTriggerRules", S));
  const ruleAssign = rules.items?.find((x) => x.name === "指派组330");
  const ruleTransfer = rules.items?.find((x) => x.name === "转组330");
  check("触发器指派组动作移除、其余动作保留",
    ruleAssign?.actions?.length === 1
    && ruleAssign.actions[0].type === "auto_reply",
    JSON.stringify(ruleAssign));
  check("触发器动作全移除的规则自动停用",
    ruleTransfer?.actions?.length === 0 && ruleTransfer?.enabled === false,
    JSON.stringify(ruleTransfer));
  const outAccept = await action("acceptTransfer",
    { sessionToken: outTok, recordId: trA.record.id });
  check("删组后转接在公共池可被接手（明示非越界）",
    dataOf(outAccept).record?.status === "accepted", errOf(outAccept));

  /* ---- 成员删除连带 ---- */
  const keepGrp = dataOf(await action("createSkillGroup", { ...S,
    name: "保留组330", description: "", questionTypes: "" }));
  await action("addGroupMember", { ...S, groupId: keepGrp.item.id,
    agentName: "待删客服330" });
  await action("addGroupMember", { ...S, groupId: keepGrp.item.id,
    agentName: "组内客服330" });

  const vsC = dataOf(await action("visitorStart",
    { visitorName: "访客330丙", channel: "网站" }));
  await action("updateConversation", { sessionToken: delTok, id: vsC.id,
    status: "active", assignee: "待删客服330", intent: "accept" });
  const vsD = dataOf(await action("visitorStart",
    { visitorName: "访客330丁", channel: "网站" }));
  const trD = dataOf(await action("transferConversation", { ...S,
    conversationId: vsD.id, toGroup: "", toAgent: "待删客服330",
    reason: "删成员连带330" }));
  check("转接指定待删客服建记录", Boolean(trD.record?.id)
    && trD.record?.toAgent === "待删客服330", JSON.stringify(trD));
  const vsE = dataOf(await action("visitorStart",
    { visitorName: "访客330戊", channel: "网站" }));
  await action("updateConversation", { sessionToken: delTok, id: vsE.id,
    status: "active", assignee: "待删客服330", intent: "accept" });
  const trE = dataOf(await action("transferConversation",
    { sessionToken: delTok, conversationId: vsE.id, toGroup: "",
      toAgent: "接手客服330", reason: "原客服待删330" }));
  check("待删客服转出建记录", Boolean(trE.record?.id)
    && trE.record?.fromAgent === "待删客服330", JSON.stringify(trE));
  const vsF = dataOf(await action("visitorStart",
    { visitorName: "访客330己", channel: "网站" }));
  await action("updateConversation", { sessionToken: delTok, id: vsF.id,
    status: "active", assignee: "待删客服330", intent: "accept" });
  await action("updateConversation", { ...S, id: vsF.id, status: "closed" });

  const ticket = dataOf(await action("saveTicket", { ...S,
    title: "工单330", description: "删成员负责人清空" }));
  await action("claimTicket", { sessionToken: delTok, id: ticket.id,
    agentName: "待删客服330" });
  await action("saveQaSampleRule", { ...S, name: "指定客服330",
    type: "agent", agentName: "待删客服330", enabled: true });
  await action("createMacro", { ...S, name: "宏330", replyBody: "您好330",
    addTags: "", assignee: "待删客服330", setStatus: "" });
  await action("createTriggerRule", { ...S, name: "指派人330",
    enabled: false, matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["指派330"] }],
    actions: [{ type: "assign_agent", agent: "待删客服330" },
      { type: "auto_reply", body: "收到" }] });
  await action("savePhrase", { sessionToken: delTok, title: "个人话术330",
    body: "个人内容330", category: "通用", scope: "personal" });
  const hb = dataOf(await action("visitorHeartbeat",
    { visitorId: "visitor330", visitorName: "在线访客330" }));
  const invite = dataOf(await action("inviteVisitor",
    { sessionToken: delTok, visitorId: "visitor330" }));
  check("待删客服发起主动邀请", invite.inviteId > 0, JSON.stringify(invite));
  const notice = dataOf(await action("publishSystemNotice", { ...S,
    title: "通知330", body: "删成员已读清理", severity: "info",
    audience: "all", expiresDays: 0 }));
  await action("markSystemNoticesRead",
    { sessionToken: delTok, ids: [notice.id] });

  const accounts = dataOf(await action("listAccounts", S)).items;
  const delRow = accounts.find((a) => a.name === "待删客服330");
  const delAccount = await action("deleteAccount", { ...S, id: delRow.id });
  check("删除成员成功", dataOf(delAccount).ok === true, errOf(delAccount));

  const convC = await convOf(S, vsC.id);
  check("接待中会话回等待队列、接待人清空",
    convC?.assignee === "" && convC?.status === "waiting",
    JSON.stringify(convC));
  const convF = await convOf(S, vsF.id);
  check("已结束会话保留原接待人作历史",
    convF?.assignee === "待删客服330" && convF?.status === "closed",
    JSON.stringify(convF));
  const transfersD = dataOf(await action("listTransfers",
    { ...S, conversationId: vsD.id }));
  check("待接手转接解除指定已删客服",
    transfersD.items?.find((x) => x.id === trD.record.id)?.toAgent === "",
    JSON.stringify(transfersD.items));
  const takeAccept = await action("acceptTransfer",
    { sessionToken: takeTok, recordId: trD.record.id });
  check("解除指定后普通客服可接手（不卡死）",
    dataOf(takeAccept).record?.status === "accepted", errOf(takeAccept));
  const transfersE = dataOf(await action("listTransfers",
    { ...S, conversationId: vsE.id }));
  check("待接手转接原客服已删清空",
    transfersE.items?.find((x) => x.id === trE.record.id)?.fromAgent === "",
    JSON.stringify(transfersE.items));
  const rejectE = await action("rejectTransfer",
    { sessionToken: takeTok, recordId: trE.record.id, reason: "忙330" });
  const convE = await convOf(S, vsE.id);
  check("拒绝转接回落等待队列、不派回幽灵客服",
    dataOf(rejectE).record?.status === "rejected"
    && convE?.assignee === "" && convE?.status === "waiting",
    JSON.stringify({ reject: errOf(rejectE), convE }));
  const tickets = dataOf(await action("listTickets", S));
  check("未完工单负责人清空",
    tickets.items?.find((x) => x.id === ticket.id)?.owner === "",
    JSON.stringify(tickets.items?.find((x) => x.id === ticket.id)));
  const groups2 = dataOf(await action("listSkillGroups", S));
  const keep = groups2.items?.find((g) => g.id === keepGrp.item.id);
  check("技能组幽灵成员移除、人数不虚高",
    JSON.stringify(keep?.members) === JSON.stringify(["组内客服330"]),
    JSON.stringify(keep));
  const qaRules = dataOf(await action("listQaSampleRules", S));
  const qa330 = qaRules.rules?.find((x) => x.name === "指定客服330");
  check("抽检指定已删客服规则停用并清空",
    qa330?.agentName === "" && qa330?.enabled === false,
    JSON.stringify(qa330));
  const macros = dataOf(await action("listMacros", S));
  check("宏指派已删客服清空",
    macros.items?.find((x) => x.name === "宏330")?.assignee === "",
    JSON.stringify(macros.items));
  const rules2 = dataOf(await action("listTriggerRules", S));
  const ruleAgent = rules2.items?.find((x) => x.name === "指派人330");
  check("触发器指派已删客服动作移除",
    ruleAgent?.actions?.length === 1
    && ruleAgent.actions[0].type === "auto_reply",
    JSON.stringify(ruleAgent));
  const hb2 = dataOf(await action("visitorHeartbeat",
    { visitorId: "visitor330", heartbeatToken: hb.heartbeatToken,
      visitorName: "在线访客330" }));
  check("待回应邀请已过期、不再下发",
    !hb2.pendingInvite, JSON.stringify(hb2));
  const settings3 = dataOf(await action("getSettings", S)).settings;
  check("坐席名单移除已删成员",
    !settings3.agents.some((a) => a.name === "待删客服330"),
    JSON.stringify(settings3.agents.map((a) => a.name)));

  /* 同名新账号不继承已读/个人话术 */
  const reMk = await action("createAccount", { ...S,
    account: "del330b@example.com", name: "待删客服330",
    role: "agent", password: "InitPass456!" });
  check("同名新账号可建", dataOf(reMk).ok === true, errOf(reMk));
  const reTok = (await loginAs("del330b@example.com", "InitPass456!")).token;
  const notices = dataOf(await action("listSystemNotices",
    { sessionToken: reTok }));
  check("同名新账号不继承已读状态",
    notices.items?.find((x) => x.id === notice.id)?.isRead === false,
    JSON.stringify(notices.items?.find((x) => x.id === notice.id)));
  const phrases = dataOf(await action("listPhrases",
    { sessionToken: reTok }));
  check("同名新账号不继承个人话术",
    !(phrases.items ?? []).some((x) => x.title === "个人话术330"),
    JSON.stringify((phrases.items ?? []).map((x) => x.title)));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.3.0 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
