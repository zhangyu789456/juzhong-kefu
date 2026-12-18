/* v3.2.9 审计/UI/售卖回归：成员与技能组改名连带一致性
   （技能组改名此前只改组名行：待接手转接查不到组回退放行、
   组外客服可接手越界，触发器指派/转组报组不存在失效，渠道
   指定组/会话指定组/坐席所属组停在旧名；成员改名此前漏
   系统通知已读（已读复活未读）、抽检指定客服（永远抽不到）、
   内部备注作者（本人删备注被拒）、待回应邀请）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.2.9 多处一致", CUR === "3.2.9"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.2<em>.9</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.2.9）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("改名连带接线", [
  "v3.2.9 技能组改名连带",
  "v3.2.9 改名连带补齐",
  "schema.systemNoticeReads",
  "schema.qaSampleRules",
  "schema.visitorInvites",
].every((x) => actSrc.includes(x))
  && appSrc.includes("改组名会自动同步")
  && appSrc.includes("已读通知不会因改名重新变未读"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v329-"));
const port = 32900 + Math.floor(Math.random() * 90);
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

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const { token: admin } = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  for (const [account, name] of [
    ["in329@example.com", "组内客服329"],
    ["out329@example.com", "组外客服329"],
    ["rename329@example.com", "待改名329"],
  ]) {
    const mk = await action("createAccount", { ...S, account, name,
      role: "agent", password: "InitPass456!" });
    check(`建坐席 ${name}`, dataOf(mk).ok === true, errOf(mk));
  }
  const inTok = (await loginAs("in329@example.com", "InitPass456!")).token;
  const outTok = (await loginAs("out329@example.com", "InitPass456!")).token;
  const renTok = (await loginAs("rename329@example.com", "InitPass456!")).token;
  check("三位客服登录", Boolean(inTok && outTok && renTok));

  /* ---- 技能组改名连带 ---- */
  const grp = dataOf(await action("createSkillGroup", { ...S,
    name: "售后组329", description: "", questionTypes: "退款" }));
  const groupId = grp.item?.id;
  check("建技能组", Boolean(groupId), JSON.stringify(grp));
  await action("addGroupMember", { ...S, groupId, agentName: "组内客服329" });

  const settings = dataOf(await action("getSettings", S)).settings;
  const saveSet = await action("saveSettings", { ...S, settings: {
    ...settings,
    agents: settings.agents.map((a) => a.name === "组内客服329"
      ? { ...a, group: "售后组329" } : a),
    channels: settings.channels.map((c, i) => i === 0
      ? { ...c, assignGroup: "售后组329" } : c),
  } });
  check("坐席所属组/渠道指定组设为旧组名", dataOf(saveSet).ok === true,
    errOf(saveSet));

  const vs = dataOf(await action("visitorStart",
    { visitorName: "访客329", channel: "网站" }));
  const transfer = dataOf(await action("transferConversation", { ...S,
    conversationId: vs.id, toGroup: "售后组329", toAgent: "",
    reason: "改名连带329" }));
  const recordId = transfer.record?.id;
  check("转接到技能组建待接手记录", Boolean(recordId)
    && transfer.record?.toGroup === "售后组329", JSON.stringify(transfer));

  const rule = await action("createTriggerRule", { ...S,
    name: "指派组329", enabled: false, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["329"] }],
    actions: [{ type: "assign_group", group: "售后组329" }],
  });
  check("触发器指派旧组名保存", dataOf(rule).id > 0, errOf(rule));

  const renamed = await action("updateSkillGroup", { ...S, id: groupId,
    name: "售后组329新", description: "", questionTypes: "退款" });
  check("技能组改名成功", dataOf(renamed).item?.name === "售后组329新",
    errOf(renamed));

  const transfers = dataOf(await action("listTransfers",
    { ...S, conversationId: vs.id }));
  check("待接手转接 toGroup 同步新组名",
    transfers.items?.find((x) => x.id === recordId)?.toGroup === "售后组329新",
    JSON.stringify(transfers.items));
  const convList = dataOf(await action("listConversations", { ...S }));
  check("会话指定技能组同步新组名",
    convList.conversations?.find((x) => x.id === vs.id)?.routingGroup === "售后组329新",
    JSON.stringify(convList.conversations?.find((x) => x.id === vs.id)));
  const rules = dataOf(await action("listTriggerRules", S));
  const rule329 = rules.items?.find((x) => x.name === "指派组329");
  check("触发器指派组动作同步新组名",
    rule329?.actions?.[0]?.group === "售后组329新", JSON.stringify(rule329));
  const settings2 = dataOf(await action("getSettings", S)).settings;
  check("坐席所属组/渠道指定组同步新组名",
    settings2.agents.find((a) => a.name === "组内客服329")?.group === "售后组329新"
    && settings2.channels[0]?.assignGroup === "售后组329新",
    JSON.stringify({ agents: settings2.agents.map((a) => [a.name, a.group]),
      ch0: settings2.channels[0]?.assignGroup }));

  const outAccept = await action("acceptTransfer",
    { sessionToken: outTok, recordId });
  check("改名后组外客服仍不能接手（不越界）",
    /只有组内客服/.test(errOf(outAccept)), errOf(outAccept));
  const inAccept = await action("acceptTransfer",
    { sessionToken: inTok, recordId });
  check("组内客服可接手", dataOf(inAccept).record?.status === "accepted",
    errOf(inAccept));

  /* ---- 成员改名连带 ---- */
  const notice = dataOf(await action("publishSystemNotice", { ...S,
    title: "通知329", body: "改名已读测试", severity: "info",
    audience: "all", expiresDays: 0 }));
  check("发布系统通知", notice.id > 0, JSON.stringify(notice));
  await action("markSystemNoticesRead",
    { sessionToken: renTok, ids: [notice.id] });
  const before = dataOf(await action("listSystemNotices",
    { sessionToken: renTok }));
  const beforeItem = before.items?.find((x) => x.id === notice.id);
  check("改名前通知已读", beforeItem?.isRead === true,
    JSON.stringify(beforeItem));

  const qa = await action("saveQaSampleRule", { ...S, name: "指定客服329",
    type: "agent", agentName: "待改名329", enabled: true });
  check("建指定客服抽检规则", dataOf(qa).id > 0, errOf(qa));

  const vs2 = dataOf(await action("visitorStart",
    { visitorName: "访客329乙", channel: "网站" }));
  const note1 = dataOf(await action("addInternalNote",
    { sessionToken: renTok, conversationId: vs2.id,
      body: "备注329 @组内客服329 请留意" }));
  const note2 = dataOf(await action("addInternalNote",
    { ...S, conversationId: vs2.id, body: "@待改名329 请跟进329" }));
  check("内部备注作者/@ 落库", note1.id > 0
    && JSON.stringify(note2.mentions) === JSON.stringify(["待改名329"]),
    JSON.stringify({ note1, note2 }));

  const hb = dataOf(await action("visitorHeartbeat",
    { visitorId: "visitor329", visitorName: "在线访客329" }));
  const invite = dataOf(await action("inviteVisitor",
    { sessionToken: renTok, visitorId: "visitor329" }));
  check("待改名客服发起主动邀请", invite.inviteId > 0, JSON.stringify(invite));

  const accounts = dataOf(await action("listAccounts", S)).items;
  const renRow = accounts.find((a) => a.name === "待改名329");
  const upd = await action("updateAccount", { ...S, id: renRow.id,
    name: "已改名329", role: "agent", phone: "",
    email: "rename329@example.com" });
  check("成员改名成功", dataOf(upd).ok === true, errOf(upd));

  const after = dataOf(await action("listSystemNotices",
    { sessionToken: renTok }));
  const afterItem = after.items?.find((x) => x.id === notice.id);
  check("改名后已读不复活、未读数不变",
    afterItem?.isRead === true && after.unreadCount === before.unreadCount,
    JSON.stringify({ afterItem, before: before.unreadCount,
      after: after.unreadCount }));
  const qaRules = dataOf(await action("listQaSampleRules", S));
  check("抽检指定客服同步新名",
    qaRules.rules?.find((x) => x.name === "指定客服329")?.agentName === "已改名329",
    JSON.stringify(qaRules.rules));
  const notes = dataOf(await action("listInternalNotes",
    { ...S, conversationId: vs2.id }));
  const n1 = notes.items?.find((x) => x.id === note1.id);
  const n2 = notes.items?.find((x) => x.id === note2.id);
  check("备注作者/@ 名单同步新名",
    n1?.author === "已改名329"
    && JSON.stringify(n2?.mentions) === JSON.stringify(["已改名329"]),
    JSON.stringify({ n1, n2 }));
  const delNote = await action("deleteInternalNote",
    { sessionToken: renTok, id: note1.id });
  check("改名后本人可删自己备注", dataOf(delNote).ok === true, errOf(delNote));
  const hb2 = dataOf(await action("visitorHeartbeat",
    { visitorId: "visitor329", heartbeatToken: hb.heartbeatToken,
      visitorName: "在线访客329" }));
  check("待回应邀请同步新名",
    hb2.pendingInvite?.agentName === "已改名329", JSON.stringify(hb2));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.2.9 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
