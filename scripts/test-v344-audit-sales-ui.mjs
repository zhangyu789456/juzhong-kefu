/* v3.4.4 审计/UI/售卖回归：直调改派/重新开启接待绕过与
   接待中无人假状态（此前 assertCanAccept 只在 intent=accept
   查：不带 intent 直调 active+接待人、intent=transfer 改派、
   只改 status=active 沿用原接待人重开，账号到期/坐席已满
   照样变接待中；active 无人假状态再回复/发图只看 status
   跳过账号校验；沿用原接待人不查坐席离线/停用/接满）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.4.4 多处一致", CUR === "3.4.4"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.4<em>.4</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.4.4）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("直调接待判定与重开接线",
  actSrc.includes("becomesActive")
  && actSrc.includes("会话改为接待中须先指派客服")
  && (appSrc.match(/conv\.assignee \? "active" : "waiting"/g) ?? []).length === 3);

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v344-"));
const port = 34400 + Math.floor(Math.random() * 80);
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
  const setStatus = async (accountStatus) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    settings.accountStatus = accountStatus;
    return action("saveSettings", { ...S, settings });
  };
  const origStatus = dataOf(await action("getSettings", S)).settings.accountStatus;

  /* 正常状态：直调变接待中、假状态拒绝、清空接待人拒绝 */
  const vs1 = dataOf(await action("visitorStart", { visitorName: "访客344甲" }));
  const direct = await action("updateConversation",
    { ...S, id: vs1.id, status: "active", assignee: "小王" });
  const conv1 = await convOf(vs1.id);
  check("正常直调变接待中成功且发接入消息",
    dataOf(direct).ok === true && conv1.status === "active"
    && conv1.assignee === "小王"
    && (await msgsOf(vs1.id)).some((m) => String(m.body).includes("客服 小王 已接入")),
    JSON.stringify([direct.body, conv1.status, conv1.assignee]));

  const vs2 = dataOf(await action("visitorStart", { visitorName: "访客344乙" }));
  const activeEmpty = await action("updateConversation",
    { ...S, id: vs2.id, status: "active" });
  const conv2 = await convOf(vs2.id);
  check("接待中无人假状态拒绝且状态不变",
    errOf(activeEmpty).includes("须先指派客服")
    && conv2.status !== "active" && !conv2.assignee,
    JSON.stringify([activeEmpty.body, conv2.status, conv2.assignee]));
  const clearAssignee = await action("updateConversation",
    { ...S, id: vs1.id, assignee: "" });
  check("接待中清空接待人拒绝且接待人不变",
    errOf(clearAssignee).includes("须先指派客服")
    && (await convOf(vs1.id)).assignee === "小王",
    JSON.stringify(clearAssignee.body));

  /* 预置：等待中已指派、已关闭沿用原接待人、存量假状态候选 */
  const vs4 = dataOf(await action("visitorStart", { visitorName: "访客344丁" }));
  await action("updateConversation",
    { ...S, id: vs4.id, status: "waiting", assignee: "小王" });
  const vs5 = dataOf(await action("visitorStart", { visitorName: "访客344戊" }));
  await action("updateConversation",
    { ...S, id: vs5.id, status: "active", assignee: "小王" });
  await action("updateConversation", { ...S, id: vs5.id, status: "closed" });
  const vsLegacy = dataOf(await action("visitorStart",
    { visitorName: "访客344存量" }));

  /* 账号到期：三条直调入口全拦、同人整理放行 */
  await setStatus("expired");
  const vs3 = dataOf(await action("visitorStart", { visitorName: "访客344丙" }));
  const directExpired = await action("updateConversation",
    { ...S, id: vs3.id, status: "active", assignee: "我" });
  const conv3 = await convOf(vs3.id);
  check("到期直调变接待中被拦且不变",
    errOf(directExpired).includes("账号已到期")
    && conv3.status !== "active" && !conv3.assignee,
    JSON.stringify([directExpired.body, conv3.status, conv3.assignee]));
  const transferExpired = await action("updateConversation",
    { ...S, id: vs1.id, status: "active", assignee: "我", intent: "transfer" });
  check("到期 transfer 改派被拦且接待人不变",
    errOf(transferExpired).includes("账号已到期")
    && (await convOf(vs1.id)).assignee === "小王",
    JSON.stringify(transferExpired.body));
  const reassignExpired = await action("updateConversation",
    { ...S, id: vs1.id, assignee: "我" });
  check("到期接待中直调改派被拦",
    errOf(reassignExpired).includes("账号已到期")
    && (await convOf(vs1.id)).assignee === "小王",
    JSON.stringify(reassignExpired.body));
  const waitingReassign = await action("updateConversation",
    { ...S, id: vs4.id, assignee: "我" });
  check("到期等待中改派他人被拦（与宏同口径）",
    errOf(waitingReassign).includes("账号已到期")
    && (await convOf(vs4.id)).assignee === "小王",
    JSON.stringify(waitingReassign.body));
  const reopenExpired = await action("updateConversation",
    { ...S, id: vs5.id, status: "active" });
  check("到期沿用原接待人重开变接待中被拦且仍已关闭",
    errOf(reopenExpired).includes("账号已到期")
    && (await convOf(vs5.id)).status === "closed",
    JSON.stringify(reopenExpired.body));
  const reopenWaiting = await action("updateConversation",
    { ...S, id: vs5.id, status: "waiting" });
  const conv5w = await convOf(vs5.id);
  check("到期重开回等待队列放行（不接待）",
    dataOf(reopenWaiting).ok === true && conv5w.status === "waiting"
    && conv5w.assignee === "小王",
    JSON.stringify([reopenWaiting.body, conv5w.status, conv5w.assignee]));
  const waitingToActive = await action("updateConversation",
    { ...S, id: vs5.id, status: "active" });
  check("到期等待中沿用原接待人变接待中被拦",
    errOf(waitingToActive).includes("账号已到期")
    && (await convOf(vs5.id)).status === "waiting",
    JSON.stringify(waitingToActive.body));
  const tidyExpired = await action("updateConversation",
    { ...S, id: vs1.id, tags: "整理344", pinned: true });
  const conv1t = await convOf(vs1.id);
  check("到期已接待同人改标签/置顶整理放行",
    dataOf(tidyExpired).ok === true && conv1t.status === "active"
    && conv1t.assignee === "小王" && String(conv1t.tags).includes("整理344"),
    JSON.stringify([tidyExpired.body, conv1t]));

  /* 坐席已满同口径 */
  await setStatus("seatsFull");
  const seatsFullDirect = await action("updateConversation",
    { ...S, id: vs3.id, status: "active", assignee: "我" });
  check("坐席已满直调变接待中被拦",
    errOf(seatsFullDirect).includes("坐席已满")
    && (await convOf(vs3.id)).status !== "active",
    JSON.stringify(seatsFullDirect.body));

  /* 存量接待中无人（旧版数据直改库模拟）：回复/发图按新接入拦 */
  await setStatus("expired");
  await stopServer();
  const seed = new Database(join(dataDir, "juzhong.db"));
  seed.query("UPDATE conversations SET status='active', assignee='' WHERE id=?")
    .run(vsLegacy.id);
  seed.close();
  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后管理员登录", Boolean(admin2));
  S.sessionToken = admin2;
  const legacySend = await action("agentSend",
    { ...S, conversationId: vsLegacy.id, body: "到期存量回复344" });
  const convLegacy = await convOf(vsLegacy.id);
  check("到期存量接待中无人回复被拦且不成为接待人",
    errOf(legacySend).includes("账号已到期")
    && convLegacy.status === "active" && !convLegacy.assignee,
    JSON.stringify([legacySend.body, convLegacy.status, convLegacy.assignee]));
  const legacySticker = await action("sendImageMessage",
    { ...S, conversationId: vsLegacy.id, senderRole: "agent", sticker: "hello" });
  check("到期存量接待中无人发表情被拦",
    errOf(legacySticker).includes("账号已到期")
    && !(await convOf(vsLegacy.id)).assignee,
    JSON.stringify(legacySticker.body));
  const legacyTidy = await action("updateConversation",
    { ...S, id: vsLegacy.id, tags: "存量整理344" });
  check("存量接待中无人改标签整理不拦（可修复存量）",
    dataOf(legacyTidy).ok === true,
    JSON.stringify(legacyTidy.body));

  /* 恢复正常：存量回复接入、沿用原接待人重开、离线沿用拒绝 */
  await setStatus(origStatus);
  const legacyOk = await action("agentSend",
    { ...S, conversationId: vsLegacy.id, body: "恢复后回复344" });
  const convLegacy2 = await convOf(vsLegacy.id);
  check("恢复后存量接待中无人回复正常接入",
    dataOf(legacyOk).delivered === true
    && convLegacy2.status === "active" && Boolean(convLegacy2.assignee),
    JSON.stringify([legacyOk.body, convLegacy2.status, convLegacy2.assignee]));
  const reopenOk = await action("updateConversation",
    { ...S, id: vs5.id, status: "active" });
  const conv5 = await convOf(vs5.id);
  check("恢复后沿用原接待人变接待中成功且清未读",
    dataOf(reopenOk).ok === true && conv5.status === "active"
    && conv5.assignee === "小王" && conv5.unread === 0,
    JSON.stringify([reopenOk.body, conv5.status, conv5.assignee, conv5.unread]));

  const vs7 = dataOf(await action("visitorStart", { visitorName: "访客344庚" }));
  await action("updateConversation",
    { ...S, id: vs7.id, status: "active", assignee: "小王" });
  await action("updateConversation", { ...S, id: vs7.id, status: "closed" });
  const settingsOff = dataOf(await action("getSettings", S)).settings;
  settingsOff.agents = settingsOff.agents.map((a) => a.name === "小王"
    ? { ...a, presence: "offline", online: false } : a);
  await action("saveSettings", { ...S, settings: settingsOff });
  const reopenOffline = await action("updateConversation",
    { ...S, id: vs7.id, status: "active" });
  check("原接待人离线时沿用重开变接待中拒绝",
    errOf(reopenOffline).includes("离线")
    && (await convOf(vs7.id)).status === "closed",
    JSON.stringify(reopenOffline.body));
  const settingsOn = dataOf(await action("getSettings", S)).settings;
  settingsOn.agents = settingsOn.agents.map((a) => a.name === "小王"
    ? { ...a, presence: "online", online: true } : a);
  await action("saveSettings", { ...S, settings: settingsOn });
  const reopenOnline = await action("updateConversation",
    { ...S, id: vs7.id, status: "active" });
  check("原接待人恢复在线后重开成功",
    dataOf(reopenOnline).ok === true
    && (await convOf(vs7.id)).status === "active",
    JSON.stringify(reopenOnline.body));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.4.4 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
