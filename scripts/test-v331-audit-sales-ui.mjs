/* v3.3.1 审计/UI/售卖回归：渠道停用服务端拦截一致性
   （此前停用渠道只在访客端隐藏选项，服务端建会话不查开关：
   旧嵌入页/直调 visitorStart 仍能在已停用渠道新建会话；
   主动邀请接受写死「网站」渠道，网站停用照样建会话；
   saveSettings 可直调把五渠道全停用/重复提交/省略清空，
   设置页拦截服务端没有；访客公开配置下发分配技能组）。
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
check("版本 3.3.1 多处一致", CUR === "3.3.1"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.3<em>.1</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.3.1）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("渠道停用拦截接线", [
  "assertChannelEnabled(s, args.channel)",
  "inviteChannelOf(await loadSettings(ctx))",
  "normalizeChannels",
  "至少启用一个接入渠道",
].every((x) => actSrc.includes(x))
  && appSrc.includes("停用某渠道后该渠道不能再新建会话"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v331-"));
const port = 33100 + Math.floor(Math.random() * 90);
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

  /* 停用前：公众号可新建会话（存量会话停用后继续聊） */
  const before = dataOf(await action("visitorStart",
    { visitorName: "访客331甲", channel: "公众号" }));
  check("停用前公众号可建会话", Boolean(before.id && before.visitorToken),
    JSON.stringify(before));

  const getChannels = async () =>
    dataOf(await action("getSettings", S)).settings.channels;
  const saveChannels = async (channels) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    return action("saveSettings", { ...S, settings: { ...settings, channels } });
  };

  /* v3.4.3：渠道分配组须真实存在，夹具先建组再配（此前幽灵组也保存成功） */
  await action("createSkillGroup", { ...S, name: "售后组331" });
  /* 停用公众号 + 给它配分配组（验公开配置不下发） */
  let channels = await getChannels();
  check("默认五渠道齐全", channels.length === 5, JSON.stringify(channels));
  const save1 = await saveChannels(channels.map((c) =>
    c.name === "公众号" ? { ...c, enabled: false, assignGroup: "售后组331" } : c));
  check("停用公众号保存成功", dataOf(save1).ok === true, errOf(save1));

  const blocked = await action("visitorStart",
    { visitorName: "访客331乙", channel: "公众号" });
  check("停用渠道直调建会话被服务端拒绝",
    !dataOf(blocked).id && errOf(blocked).includes("渠道已停用"),
    JSON.stringify(blocked.body).slice(0, 400));
  const okStart = dataOf(await action("visitorStart",
    { visitorName: "访客331丙", channel: "网站" }));
  check("启用渠道照常建会话", Boolean(okStart.id), JSON.stringify(okStart));

  /* 已开始的公众号会话停用后继续发消息不受影响 */
  const cont = await action("visitorSend", {
    conversationId: before.id, visitorToken: before.visitorToken,
    body: "停用后继续咨询331",
  });
  check("存量会话停用后可继续发消息",
    Boolean(dataOf(cont).status), JSON.stringify(cont.body).slice(0, 400));

  /* 访客公开配置：五渠道、停用标记、分配组不下发 */
  const cfg = dataOf(await action("getVisitorConfig", {}));
  check("公开配置渠道五类且停用标记正确",
    cfg.channels?.length === 5
    && cfg.channels.find((c) => c.name === "公众号")?.enabled === false
    && cfg.channels.find((c) => c.name === "网站")?.enabled === true,
    JSON.stringify(cfg.channels));
  check("公开配置不下发分配技能组",
    cfg.channels?.every((c) => c.assignGroup === ""),
    JSON.stringify(cfg.channels));

  /* 全停用直调保存被拒且设置不变 */
  channels = await getChannels();
  const saveAllOff = await saveChannels(
    channels.map((c) => ({ ...c, enabled: false })));
  check("五渠道全停用保存被拒绝",
    errOf(saveAllOff).includes("至少启用一个接入渠道"), errOf(saveAllOff));
  channels = await getChannels();
  check("全停用被拒后设置不变",
    channels.find((c) => c.name === "网站")?.enabled === true
    && channels.find((c) => c.name === "公众号")?.enabled === false,
    JSON.stringify(channels));

  /* 重复渠道提交被拒 */
  const dup = await saveChannels(
    [...channels.slice(0, 4), { ...channels[0], enabled: false }]);
  check("重复渠道提交被拒绝", errOf(dup).includes("重复提交"), errOf(dup));

  /* 省略渠道提交：保留原配置、五类齐全不被清空 */
  const saveOmit = await saveChannels(
    channels.filter((c) => c.name === "网站" || c.name === "公众号"));
  check("省略渠道保存成功", dataOf(saveOmit).ok === true, errOf(saveOmit));
  channels = await getChannels();
  check("省略的渠道保留原配置五类齐全",
    channels.length === 5
    && channels.find((c) => c.name === "小程序")?.enabled === true
    && channels.find((c) => c.name === "公众号")?.enabled === false,
    JSON.stringify(channels));

  /* 网站也停用后邀请接受走第一个启用渠道（小程序），不写死网站 */
  const saveNoSite = await saveChannels(channels.map((c) =>
    c.name === "网站" ? { ...c, enabled: false } : c));
  check("停用网站保存成功", dataOf(saveNoSite).ok === true, errOf(saveNoSite));
  const hb = dataOf(await action("visitorHeartbeat",
    { visitorId: "visitor331", visitorName: "在线访客331" }));
  const invite = dataOf(await action("inviteVisitor",
    { ...S, visitorId: "visitor331" }));
  check("发主动邀请", Boolean(invite.inviteId), JSON.stringify(invite));
  const accept = dataOf(await action("respondInvite", {
    inviteId: invite.inviteId, visitorId: "visitor331",
    heartbeatToken: hb.heartbeatToken, response: "accepted",
  }));
  check("邀请接受建会话", Boolean(accept.conversationId),
    JSON.stringify(accept));
  const conv = dataOf(await action("getConversation",
    { ...S, id: accept.conversationId })).conversation;
  check("邀请会话走第一个启用渠道而非已停用网站",
    conv?.channel === "小程序", JSON.stringify(conv?.channel));

  /* 恢复启用后停用渠道可再建会话 */
  channels = await getChannels();
  await saveChannels(channels.map((c) => ({ ...c, enabled: true })));
  const again = dataOf(await action("visitorStart",
    { visitorName: "访客331丁", channel: "公众号" }));
  check("重新启用后可再建会话", Boolean(again.id), JSON.stringify(again));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.3.1 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
