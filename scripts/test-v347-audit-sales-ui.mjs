/* v3.4.7 审计/UI/售卖回归：待接手转接不被抢走/自动分配不
   绕过（此前转接等待期间第三位客服已接入后，指定客服点
   接手照样抢走正在接待的会话；有待接手转接时自动分配照样
   派给别人且记录悬空；暂停中直调自动分配绕过暂停）。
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
check("版本 3.4.7 多处一致", CUR === "3.4.7"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.4<em>.7</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.4.7）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("待接手不抢/不绕接线",
  actSrc.includes("待接手期间已被接待不抢走")
  && actSrc.includes("待接手转接/暂停不被自动分配绕过")
  && appSrc.includes("已有待接手转接时不显示自动分配")
  && appSrc.includes("不能直接接手这条转接"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v347-"));
const port = 34700 + Math.floor(Math.random() * 80);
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
  const transfersOf = async (id) =>
    dataOf(await action("listTransfers", { ...S, conversationId: id })).items ?? [];
  const patchSettings = async (fn) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    fn(settings);
    return action("saveSettings", { ...S, settings });
  };
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "我"
      ? { ...a, capacity: 20 }
      : a.name === "小李" ? { ...a, presence: "online", online: true } : a);
  });
  const pendingTransfer = async (visitorName, fromAgent, toAgent) => {
    const vs = dataOf(await action("visitorStart", { visitorName }));
    await action("updateConversation",
      { ...S, id: vs.id, status: "active", assignee: fromAgent });
    const tr = dataOf(await action("transferConversation",
      { ...S, conversationId: vs.id, toAgent, reason: "接手测试347" }));
    return { vs, recordId: tr.record?.id };
  };

  const mkWang = await action("createAccount", { ...S,
    account: "xiaowang347@example.com", name: "小王",
    role: "agent", password: "InitPass456!" });
  check("建小王账号", dataOf(mkWang).ok === true, errOf(mkWang));
  const wang = await loginAs("xiaowang347@example.com", "InitPass456!");
  check("小王登录", Boolean(wang));
  const W = { sessionToken: wang };

  /* 已被第三人接待：指定客服接手被拒不抢走，记录保留 */
  const t1 = await pendingTransfer("访客347被抢", "我", "小王");
  await action("updateConversation",
    { ...S, id: t1.vs.id, status: "active", assignee: "小李" });
  const accSteal = await action("acceptTransfer",
    { ...W, recordId: t1.recordId });
  const convSteal = await convOf(t1.vs.id);
  const recSteal = (await transfersOf(t1.vs.id))
    .find((x) => x.id === t1.recordId);
  check("已被他人接待时接手被拒不抢走且记录保留",
    errOf(accSteal).includes("已由 小李 接待")
    && convSteal.status === "active" && convSteal.assignee === "小李"
    && recSteal?.status === "pending"
    && !(await msgsOf(t1.vs.id))
      .some((m) => String(m.body).includes("小王 客服已接手")),
    JSON.stringify([accSteal.body, convSteal.status,
      convSteal.assignee, recSteal?.status]));
  /* 管理员接手同样不豁免抢走 */
  const accAdminSteal = await action("acceptTransfer",
    { ...S, recordId: t1.recordId });
  check("管理员接手已被他人接待会话同样被拒",
    errOf(accAdminSteal).includes("已由 小李 接待")
    && (await convOf(t1.vs.id)).assignee === "小李",
    JSON.stringify(accAdminSteal.body));
  /* 拒绝结案不抢走（与 v3.4.5 kept 口径衔接） */
  const rejKept = await action("rejectTransfer",
    { ...W, recordId: t1.recordId, reason: "已有人接347" });
  check("被拒后拒绝转接结案不抢走会话",
    dataOf(rejKept).fallback === "kept"
    && (await convOf(t1.vs.id)).assignee === "小李",
    JSON.stringify(rejKept.body));

  /* 有待接手转接：自动分配不派单，之后正常接手仍可 */
  const t2 = await pendingTransfer("访客347自动分配", "我", "小王");
  const autoPending = dataOf(await action("autoAssign",
    { ...S, conversationId: t2.vs.id }));
  const convAuto = await convOf(t2.vs.id);
  check("有待接手转接时自动分配不派单并明示目标",
    autoPending.assigned === ""
    && autoPending.message.includes("待接手转接")
    && autoPending.message.includes("小王")
    && convAuto.status === "waiting" && !convAuto.assignee
    && (await transfersOf(t2.vs.id))
      .find((x) => x.id === t2.recordId)?.status === "pending",
    JSON.stringify([autoPending, convAuto.status, convAuto.assignee]));
  const accNormal = await action("acceptTransfer",
    { ...W, recordId: t2.recordId });
  const convNormal = await convOf(t2.vs.id);
  check("自动分配未绕过后指定客服正常接手",
    dataOf(accNormal).record?.status === "accepted"
    && convNormal.status === "active" && convNormal.assignee === "小王",
    JSON.stringify([accNormal.body, convNormal.status, convNormal.assignee]));

  /* 已被本人接待：接手只收尾记录，不重复消息/不重置接手时间 */
  const t3 = await pendingTransfer("访客347本人已接", "我", "小王");
  const sendSelf = await action("agentSend",
    { ...W, conversationId: t3.vs.id, body: "我先回复347" });
  const convSelf0 = await convOf(t3.vs.id);
  const accSelf = await action("acceptTransfer",
    { ...W, recordId: t3.recordId });
  const convSelf = await convOf(t3.vs.id);
  check("已被本人接待时接手只收尾记录不重复发消息",
    dataOf(sendSelf).delivered === true
    && convSelf0.status === "active" && convSelf0.assignee === "小王"
    && dataOf(accSelf).record?.status === "accepted"
    && convSelf.status === "active" && convSelf.assignee === "小王"
    && convSelf.handledAt === convSelf0.handledAt
    && !(await msgsOf(t3.vs.id))
      .some((m) => String(m.body).includes("小王 客服已接手")),
    JSON.stringify([sendSelf.body, accSelf.body, convSelf0.handledAt,
      convSelf.handledAt]));

  /* 占用已过期（接待人离线）：释放后指定客服可接手 */
  const t4 = await pendingTransfer("访客347占用过期", "我", "小王");
  await action("updateConversation",
    { ...S, id: t4.vs.id, status: "active", assignee: "小李" });
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "小李"
      ? { ...a, presence: "offline", online: false } : a);
  });
  const accStale = await action("acceptTransfer",
    { ...W, recordId: t4.recordId });
  const convStale = await convOf(t4.vs.id);
  check("占用过期释放后指定客服可接手",
    dataOf(accStale).record?.status === "accepted"
    && convStale.status === "active" && convStale.assignee === "小王",
    JSON.stringify([accStale.body, convStale.status, convStale.assignee]));

  /* 暂停中：自动分配明确拒绝，不绕过暂停 */
  const vsSnooze = dataOf(await action("visitorStart",
    { visitorName: "访客347暂停" }));
  await action("updateConversation",
    { ...S, id: vsSnooze.id, status: "active", assignee: "我" });
  await action("updateConversation", { ...S, id: vsSnooze.id,
    snoozeUntil: new Date(Date.now() + 3600000).toISOString() });
  const autoSnooze = await action("autoAssign",
    { ...S, conversationId: vsSnooze.id });
  const convSnooze = await convOf(vsSnooze.id);
  check("暂停中自动分配被拒不绕过暂停",
    errOf(autoSnooze).includes("已暂停")
    && convSnooze.status === "snoozed" && convSnooze.assignee === "我"
    && Boolean(convSnooze.snoozedUntil),
    JSON.stringify([autoSnooze.body, convSnooze.status,
      convSnooze.assignee]));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.4.7 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
