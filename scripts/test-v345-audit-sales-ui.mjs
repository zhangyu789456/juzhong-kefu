/* v3.4.5 审计/UI/售卖回归：转接拒绝回落接待绕过与触发器
   幽灵接待人（此前 rejectTransfer 只看 fromAgent 非空就无条件
   变接待中：账号到期/坐席已满拒绝转接绕过接待拦截，原客服
   离线/停用/接满/不存在照样复活；触发器转组无人接待时
   fromAgent 写字面「触发器」，拒绝后接待人是「触发器」，
   真客服回复被占用卡死）。登录页未动；微信/QQ/在线支付
   未配置不变。用 bun 运行。 */
import { spawn } from "node:child_process";
import { Database } from "bun:sqlite";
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
check("版本 3.4.5 多处一致", CUR === "3.4.5"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.4<em>.5</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.4.5）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("拒绝回落校验与提示接线",
  actSrc.includes("转接拒绝回落接待绕过")
  && actSrc.includes('fallback: z.enum(["agent", "waiting", "kept"])')
  && actSrc.includes("fromAgent: fresh.assignee,")
  && !actSrc.includes('fromAgent: fresh.assignee || "触发器"')
  && appSrc.includes('r.fallback === "agent"')
  && appSrc.includes("原客服可接待时回落、否则回等待队列"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v345-"));
const port = 34500 + Math.floor(Math.random() * 80);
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
  const noticesOf = async (token) =>
    dataOf(await action("listNotifications", { sessionToken: token })).items ?? [];
  const patchSettings = async (fn) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    fn(settings);
    return action("saveSettings", { ...S, settings });
  };
  const origStatus = dataOf(await action("getSettings", S)).settings.accountStatus;
  /* 待接手转接夹具：访客建会话→指派接待人变接待中→转接目标 */
  const pendingTransfer = async (visitorName, fromAgent, toAgent) => {
    const vs = dataOf(await action("visitorStart", { visitorName }));
    await action("updateConversation",
      { ...S, id: vs.id, status: "active", assignee: fromAgent });
    const tr = dataOf(await action("transferConversation",
      { ...S, conversationId: vs.id, toAgent, reason: "回落测试345" }));
    return { vs, recordId: tr.record?.id };
  };

  /* 小王账号（坐席已有同名，关联原坐席），用于以目标客服身份拒绝 */
  const mkWang = await action("createAccount", { ...S,
    account: "xiaowang345@example.com", name: "小王",
    role: "agent", password: "InitPass456!" });
  check("建小王账号", dataOf(mkWang).ok === true, errOf(mkWang));
  let wang = await loginAs("xiaowang345@example.com", "InitPass456!");
  check("小王登录", Boolean(wang));
  const W = { sessionToken: wang };

  /* 正常回落：原客服可接待→接待中+清未读+通知原客服 */
  const n1 = await pendingTransfer("访客345正常", "我", "小王");
  await action("visitorSend", { conversationId: n1.vs.id,
    visitorToken: n1.vs.visitorToken, body: "等待中补充345" });
  const beforeReject = await convOf(n1.vs.id);
  const rej1 = await action("rejectTransfer",
    { ...W, recordId: n1.recordId, reason: "忙345" });
  const conv1 = await convOf(n1.vs.id);
  check("正常拒绝回落原客服接待中且清未读",
    dataOf(rej1).fallback === "agent"
    && dataOf(rej1).record?.status === "rejected"
    && beforeReject.unread > 0
    && conv1.status === "active" && conv1.assignee === "我"
    && conv1.unread === 0,
    JSON.stringify([rej1.body, beforeReject.unread, conv1]));
  check("回落成功通知原客服",
    (await noticesOf(admin)).some((x) => x.title.includes("回落给你")),
    JSON.stringify(await noticesOf(admin)));

  /* 触发器转组无人接待：fromAgent 留空，拒绝回等待队列且能接 */
  const grp = dataOf(await action("createSkillGroup",
    { ...S, name: "转组345组", questionTypes: "售后" }));
  await action("addGroupMember", { ...S, groupId: grp.item?.id, agentName: "小王" });
  const rule = dataOf(await action("createTriggerRule", { ...S,
    name: "转组345规则", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["转组345"] }],
    actions: [{ type: "transfer_group", group: "转组345组" }],
  }));
  check("建触发器转组规则", rule.id > 0, JSON.stringify(rule));
  const vsTrig = dataOf(await action("visitorStart", { visitorName: "访客345触发器" }));
  await action("visitorSend", { conversationId: vsTrig.id,
    visitorToken: vsTrig.visitorToken, body: "请转组345处理" });
  const trigTransfers = dataOf(await action("listTransfers",
    { ...S, conversationId: vsTrig.id })).items ?? [];
  const trigPending = trigTransfers.find((x) => x.status === "pending");
  const convTrig0 = await convOf(vsTrig.id);
  check("触发器转组待接手且原客服留空不写触发器",
    Boolean(trigPending) && trigPending.fromAgent === ""
    && convTrig0.status === "waiting" && !convTrig0.assignee,
    JSON.stringify([trigPending, convTrig0.status, convTrig0.assignee]));
  const rejTrig = await action("rejectTransfer",
    { ...W, recordId: trigPending?.id, reason: "组内忙345" });
  const convTrig = await convOf(vsTrig.id);
  check("触发器转组拒绝回等待队列不派幽灵接待人",
    dataOf(rejTrig).fallback === "waiting"
    && convTrig.status === "waiting" && !convTrig.assignee,
    JSON.stringify([rejTrig.body, convTrig.status, convTrig.assignee]));
  const sendAfterTrig = await action("agentSend",
    { ...S, conversationId: vsTrig.id, body: "我来接345" });
  check("拒绝后真客服可回复接入不被幽灵占用卡死",
    dataOf(sendAfterTrig).delivered === true
    && (await convOf(vsTrig.id)).assignee === "我",
    JSON.stringify(sendAfterTrig.body));

  /* 待接手期间已被他人接待：拒绝只结记录不抢走 */
  const k1 = await pendingTransfer("访客345已接", "我", "小王");
  await action("updateConversation",
    { ...S, id: k1.vs.id, status: "active", assignee: "小王" });
  const rejKept = await action("rejectTransfer",
    { ...W, recordId: k1.recordId, reason: "已有人接345" });
  const convKept = await convOf(k1.vs.id);
  check("已被他人接待时拒绝不抢走会话",
    dataOf(rejKept).fallback === "kept"
    && dataOf(rejKept).record?.status === "rejected"
    && convKept.status === "active" && convKept.assignee === "小王"
    && !(await msgsOf(k1.vs.id)).some((m) => String(m.body).includes("回落至原客服")),
    JSON.stringify([rejKept.body, convKept.status, convKept.assignee]));

  /* 账号到期/坐席已满：拒绝照常结单、回等待队列不绕过接待 */
  const e1 = await pendingTransfer("访客345到期", "我", "小王");
  const e2 = await pendingTransfer("访客345坐席满", "我", "小王");
  await patchSettings((s) => { s.accountStatus = "expired"; });
  const rejExpired = await action("rejectTransfer",
    { ...W, recordId: e1.recordId, reason: "到期拒绝345" });
  const convExpired = await convOf(e1.vs.id);
  const msgsExpired = await msgsOf(e1.vs.id);
  check("到期拒绝转接回等待队列不派回原客服",
    dataOf(rejExpired).fallback === "waiting"
    && dataOf(rejExpired).record?.status === "rejected"
    && convExpired.status === "waiting" && !convExpired.assignee
    && msgsExpired.some((m) => String(m.body).includes("回到等待队列"))
    && !msgsExpired.some((m) => String(m.body).includes("账号已到期")),
    JSON.stringify([rejExpired.body, convExpired.status, convExpired.assignee]));
  check("到期回等待队列通知原客服写明原因",
    (await noticesOf(admin)).some((x) => x.title.includes("回到等待队列")
      && x.body.includes("账号已到期")),
    JSON.stringify(await noticesOf(admin)));
  await patchSettings((s) => { s.accountStatus = "seatsFull"; });
  const rejSeats = await action("rejectTransfer",
    { ...W, recordId: e2.recordId, reason: "坐席满拒绝345" });
  const convSeats = await convOf(e2.vs.id);
  check("坐席已满拒绝转接回等待队列",
    dataOf(rejSeats).fallback === "waiting"
    && convSeats.status === "waiting" && !convSeats.assignee,
    JSON.stringify([rejSeats.body, convSeats.status, convSeats.assignee]));
  await patchSettings((s) => { s.accountStatus = origStatus; });

  /* 原客服离线：回等待队列并通知原客服 */
  const o1 = await pendingTransfer("访客345离线", "小王", "我");
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "小王"
      ? { ...a, presence: "offline", online: false } : a);
  });
  const rejOffline = await action("rejectTransfer",
    { ...S, recordId: o1.recordId, reason: "离线拒绝345" });
  const convOffline = await convOf(o1.vs.id);
  check("原客服离线拒绝回等待队列不复活接待",
    dataOf(rejOffline).fallback === "waiting"
    && convOffline.status === "waiting" && !convOffline.assignee,
    JSON.stringify([rejOffline.body, convOffline.status, convOffline.assignee]));
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "小王"
      ? { ...a, presence: "online", online: true } : a);
  });
  /* 设置页把坐席改离线会踢其登录会话（强制离线口径），恢复
     在线后重新登录再读通知、后续拒绝也用新会话 */
  wang = await loginAs("xiaowang345@example.com", "AgentPass456!");
  W.sessionToken = wang;
  check("原客服离线回等待队列通知可达",
    Boolean(wang)
    && (await noticesOf(wang)).some((x) => x.body.includes("离线")),
    JSON.stringify(await noticesOf(wang)));

  /* 原客服停用：回等待队列 */
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "小李"
      ? { ...a, presence: "online", online: true } : a);
  });
  const d1 = await pendingTransfer("访客345停用", "小李", "小王");
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "小李"
      ? { ...a, enabled: false } : a);
  });
  const rejDisabled = await action("rejectTransfer",
    { ...W, recordId: d1.recordId, reason: "停用拒绝345" });
  const convDisabled = await convOf(d1.vs.id);
  check("原客服停用拒绝回等待队列",
    dataOf(rejDisabled).fallback === "waiting"
    && convDisabled.status === "waiting" && !convDisabled.assignee,
    JSON.stringify([rejDisabled.body, convDisabled.status, convDisabled.assignee]));
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "小李"
      ? { ...a, enabled: true, presence: "offline", online: false } : a);
  });

  /* 原客服接待接满：回等待队列不超容量 */
  await patchSettings((s) => {
    s.agents = [...s.agents, { name: "容量345", group: "", online: true,
      account: "", presence: "online", enabled: true, capacity: 1 }];
  });
  const c1 = await pendingTransfer("访客345接满", "容量345", "小王");
  const vsFill = dataOf(await action("visitorStart", { visitorName: "访客345占满" }));
  await action("updateConversation",
    { ...S, id: vsFill.id, status: "active", assignee: "容量345" });
  const rejFull = await action("rejectTransfer",
    { ...W, recordId: c1.recordId, reason: "接满拒绝345" });
  const convFull = await convOf(c1.vs.id);
  check("原客服接待接满拒绝回等待队列不超容量",
    dataOf(rejFull).fallback === "waiting"
    && convFull.status === "waiting" && !convFull.assignee,
    JSON.stringify([rejFull.body, convFull.status, convFull.assignee]));

  /* 存量幽灵 fromAgent（旧版触发器字面值）：直改库模拟后重启 */
  const g1 = await pendingTransfer("访客345存量幽灵", "我", "小王");
  await stopServer();
  const seed = new Database(join(dataDir, "juzhong.db"));
  seed.query("UPDATE transfer_records SET from_agent='触发器' WHERE id=?")
    .run(g1.recordId);
  seed.close();
  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后管理员登录", Boolean(admin2));
  S.sessionToken = admin2;
  const wang2 = await loginAs("xiaowang345@example.com", "AgentPass456!");
  const rejGhost = await action("rejectTransfer",
    { sessionToken: wang2, recordId: g1.recordId, reason: "存量幽灵拒绝345" });
  const convGhost = await convOf(g1.vs.id);
  check("存量触发器幽灵原客服拒绝回等待队列",
    dataOf(rejGhost).fallback === "waiting"
    && convGhost.status === "waiting" && !convGhost.assignee,
    JSON.stringify([rejGhost.body, convGhost.status, convGhost.assignee]));
  const sendAfterGhost = await action("agentSend",
    { ...S, conversationId: g1.vs.id, body: "存量幽灵后接入345" });
  check("存量幽灵拒绝后真客服可回复接入",
    dataOf(sendAfterGhost).delivered === true
    && (await convOf(g1.vs.id)).assignee === "我",
    JSON.stringify(sendAfterGhost.body));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.4.5 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
