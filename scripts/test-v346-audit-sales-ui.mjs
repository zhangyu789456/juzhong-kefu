/* v3.4.6 审计/UI/售卖回归：非接待中保留接待人回复归属与
   接待绕过（此前等待/暂停/AI 中保留原接待人时，他人回复/
   发图/宏回复后会话变接待中却挂原接待人名下，发送人第二句
   被「已被原接待人接入」卡死；原接待人离线/停用/接满照样
   复活，本人恢复绕过容量/停用；占用过期释放后首句回复
   无归属）。登录页未动；微信/QQ/在线支付未配置不变。
   用 bun 运行。 */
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
check("版本 3.4.6 多处一致", CUR === "3.4.6"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.4<em>.6</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.4.6）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("非接待中保留接待人统一口径接线",
  actSrc.includes("function isResumeAccept")
  && actSrc.includes("async function assertResumeAccept")
  && actSrc.includes("macroReplyAccept")
  && actSrc.includes("macroResumeRetained")
  && !actSrc.includes("assignee: conv.assignee || agentName")
  && appSrc.includes("已指派")
  && appSrc.includes("曾接待"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v346-"));
const port = 34600 + Math.floor(Math.random() * 80);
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
  const patchSettings = async (fn) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    fn(settings);
    return action("saveSettings", { ...S, settings });
  };
  const origStatus = dataOf(await action("getSettings", S)).settings.accountStatus;
  /* 管理员接待量调高，避免多场景累积占满干扰归属断言
     （容量口径在小王本人恢复场景单独验） */
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "我"
      ? { ...a, capacity: 20 } : a);
  });
  /* 夹具：接待中指派后改等待中，保留原接待人 */
  const waitingRetained = async (visitorName, agent) => {
    const vs = dataOf(await action("visitorStart", { visitorName }));
    await action("updateConversation",
      { ...S, id: vs.id, status: "active", assignee: agent });
    await action("updateConversation",
      { ...S, id: vs.id, status: "waiting" });
    return vs;
  };

  const mkWang = await action("createAccount", { ...S,
    account: "xiaowang346@example.com", name: "小王",
    role: "agent", password: "InitPass456!" });
  check("建小王账号", dataOf(mkWang).ok === true, errOf(mkWang));
  let wang = await loginAs("xiaowang346@example.com", "InitPass456!");
  check("小王登录", Boolean(wang));
  const W = { sessionToken: wang };

  /* 他人回复等待中保留接待人：归属发送者，第二句不被卡死 */
  const v1 = await waitingRetained("访客346他人回复", "小王");
  const before1 = await convOf(v1.id);
  const send1 = await action("agentSend",
    { ...S, conversationId: v1.id, body: "我来处理346" });
  const conv1 = await convOf(v1.id);
  const send1b = await action("agentSend",
    { ...S, conversationId: v1.id, body: "第二句346" });
  const events1 = dataOf(await action("listConversationEvents",
    { ...S, conversationId: v1.id })).items ?? [];
  check("他人回复等待中保留接待人归属发送者且可续聊",
    before1.status === "waiting" && before1.assignee === "小王"
    && dataOf(send1).delivered === true
    && conv1.status === "active" && conv1.assignee === "我"
    && conv1.assignDetail.includes("原接待 小王")
    && dataOf(send1b).delivered === true
    && events1.some((e) => e.type === "accept"
      && e.fromAgent === "小王" && e.toAgent === "我"),
    JSON.stringify([before1.status, before1.assignee, send1.body,
      conv1.status, conv1.assignee, conv1.assignDetail, send1b.body, events1]));

  /* 暂停中保留接待人发表情：归属发送者 */
  const vs2 = dataOf(await action("visitorStart", { visitorName: "访客346暂停发图" }));
  await action("updateConversation",
    { ...S, id: vs2.id, status: "active", assignee: "小王" });
  await action("updateConversation", { ...S, id: vs2.id,
    snoozeUntil: new Date(Date.now() + 3600000).toISOString() });
  const sticker = await action("sendImageMessage", { ...S,
    conversationId: vs2.id, senderRole: "agent", sticker: "hello" });
  const conv2 = await convOf(vs2.id);
  check("暂停中保留接待人发表情归属发送者",
    dataOf(sticker).ok === true
    && conv2.status === "active" && conv2.assignee === "我"
    && !conv2.snoozedUntil,
    JSON.stringify([sticker.body, conv2.status, conv2.assignee]));

  /* 账号到期：等待中保留接待人回复被拦且不落消息 */
  const v3 = await waitingRetained("访客346到期", "小王");
  await patchSettings((s) => { s.accountStatus = "expired"; });
  const sendExpired = await action("agentSend",
    { ...S, conversationId: v3.id, body: "到期回复346" });
  const conv3 = await convOf(v3.id);
  check("账号到期等待中保留接待人回复被拦不半执行",
    errOf(sendExpired).includes("账号已到期")
    && conv3.status === "waiting" && conv3.assignee === "小王"
    && !(await msgsOf(v3.id)).some((m) => String(m.body).includes("到期回复346")),
    JSON.stringify([sendExpired.body, conv3.status, conv3.assignee]));
  await patchSettings((s) => { s.accountStatus = origStatus; });
  await action("updateConversation", { ...S, id: v3.id, status: "closed" });

  /* 原接待人停用：他人回复接管，不复活停用接待人 */
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "小李"
      ? { ...a, presence: "online", online: true } : a);
  });
  const v4 = await waitingRetained("访客346停用原接待", "小李");
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "小李"
      ? { ...a, enabled: false } : a);
  });
  const send4 = await action("agentSend",
    { ...S, conversationId: v4.id, body: "接管停用346" });
  const conv4 = await convOf(v4.id);
  check("原接待人停用他人回复接管不复活",
    dataOf(send4).delivered === true
    && conv4.status === "active" && conv4.assignee === "我",
    JSON.stringify([send4.body, conv4.status, conv4.assignee]));
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "小李"
      ? { ...a, enabled: true, presence: "offline", online: false } : a);
  });

  /* 占用过期释放：首句回复即归属发送者，不无归属 */
  const vs5 = dataOf(await action("visitorStart", { visitorName: "访客346占用释放" }));
  await action("updateConversation",
    { ...S, id: vs5.id, status: "active", assignee: "小王" });
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "小王"
      ? { ...a, presence: "offline", online: false } : a);
  });
  const send5 = await action("agentSend",
    { ...S, conversationId: vs5.id, body: "释放后首句346" });
  const conv5 = await convOf(vs5.id);
  const send5b = await action("agentSend",
    { ...S, conversationId: vs5.id, body: "释放后第二句346" });
  check("占用释放后首句回复归属发送者",
    dataOf(send5).delivered === true
    && conv5.status === "active" && conv5.assignee === "我"
    && dataOf(send5b).delivered === true,
    JSON.stringify([send5.body, conv5.status, conv5.assignee, send5b.body]));
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "小王"
      ? { ...a, presence: "online", online: true } : a);
  });
  wang = await loginAs("xiaowang346@example.com", "AgentPass456!");
  W.sessionToken = wang;
  check("小王恢复在线重新登录", Boolean(wang));

  /* 本人恢复接待容量校验：接满时回复被拦，释放后可恢复 */
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "小王"
      ? { ...a, capacity: 1 } : a);
  });
  const v6 = await waitingRetained("访客346本人恢复", "小王");
  const vsFill = dataOf(await action("visitorStart", { visitorName: "访客346占满" }));
  await action("updateConversation",
    { ...S, id: vsFill.id, status: "active", assignee: "小王" });
  const sendFull = await action("agentSend",
    { ...W, conversationId: v6.id, body: "接满恢复346" });
  const conv6 = await convOf(v6.id);
  check("本人恢复接待接满被拦不绕容量",
    errOf(sendFull).includes("接待已满")
    && conv6.status === "waiting" && conv6.assignee === "小王"
    && !(await msgsOf(v6.id)).some((m) => String(m.body).includes("接满恢复346")),
    JSON.stringify([sendFull.body, conv6.status, conv6.assignee]));
  await action("updateConversation", { ...S, id: vsFill.id, status: "closed" });
  const sendResume = await action("agentSend",
    { ...W, conversationId: v6.id, body: "本人恢复346" });
  const conv6b = await convOf(v6.id);
  check("本人恢复接待容量释放后可恢复且归属本人",
    dataOf(sendResume).delivered === true
    && conv6b.status === "active" && conv6b.assignee === "小王",
    JSON.stringify([sendResume.body, conv6b.status, conv6b.assignee]));
  await action("updateConversation", { ...S, id: v6.id, status: "closed" });
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "小王"
      ? { ...a, capacity: 5 } : a);
  });

  /* 宏回复等待中保留接待人：归属执行者，摘要明示 */
  const replyMacro = dataOf(await action("createMacro", { ...S,
    name: "回复宏346", replyBody: "宏回复346" }));
  const v7 = await waitingRetained("访客346宏回复", "小王");
  const run7 = await action("executeMacro",
    { ...S, conversationId: v7.id, macroId: replyMacro.id });
  const conv7 = await convOf(v7.id);
  const send7 = await action("agentSend",
    { ...S, conversationId: v7.id, body: "宏后续聊346" });
  check("宏回复等待中保留接待人归属执行者",
    dataOf(run7).ok === true
    && String(dataOf(run7).summary).includes("已接入（原接待 小王）")
    && conv7.status === "active" && conv7.assignee === "我"
    && dataOf(send7).delivered === true,
    JSON.stringify([run7.body, conv7.status, conv7.assignee, send7.body]));

  /* 宏只有改接待中步：恢复原接待人，不偷换执行者 */
  const activeMacro = dataOf(await action("createMacro", { ...S,
    name: "改接待宏346", setStatus: "active" }));
  const v8 = await waitingRetained("访客346宏改接待", "小王");
  const run8 = await action("executeMacro",
    { ...S, conversationId: v8.id, macroId: activeMacro.id });
  const conv8 = await convOf(v8.id);
  check("宏只有改接待中步恢复原接待人",
    dataOf(run8).ok === true
    && conv8.status === "active" && conv8.assignee === "小王",
    JSON.stringify([run8.body, conv8.status, conv8.assignee]));
  await action("updateConversation", { ...S, id: v8.id, status: "closed" });

  /* 宏回复+改接待中：归属执行者 */
  const replyActiveMacro = dataOf(await action("createMacro", { ...S,
    name: "回复接待宏346", replyBody: "宏回复接待346", setStatus: "active" }));
  const v9 = await waitingRetained("访客346宏回复接待", "小王");
  const run9 = await action("executeMacro",
    { ...S, conversationId: v9.id, macroId: replyActiveMacro.id });
  const conv9 = await convOf(v9.id);
  check("宏回复加改接待中归属执行者",
    dataOf(run9).ok === true
    && conv9.status === "active" && conv9.assignee === "我"
    && conv9.unread === 0,
    JSON.stringify([run9.body, conv9.status, conv9.assignee, conv9.unread]));

  /* AI 接待中保留接待人：回复归属发送者 */
  const vs10 = dataOf(await action("visitorStart", { visitorName: "访客346AI保留" }));
  await action("updateConversation",
    { ...S, id: vs10.id, status: "bot", assignee: "小王" });
  const before10 = await convOf(vs10.id);
  const send10 = await action("agentSend",
    { ...S, conversationId: vs10.id, body: "AI中接管346" });
  const conv10 = await convOf(vs10.id);
  check("AI接待中保留接待人回复归属发送者",
    before10.status === "bot" && before10.assignee === "小王"
    && dataOf(send10).delivered === true
    && conv10.status === "active" && conv10.assignee === "我",
    JSON.stringify([before10.status, before10.assignee, send10.body,
      conv10.status, conv10.assignee]));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.4.6 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
