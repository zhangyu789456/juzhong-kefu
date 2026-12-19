/* v3.7.4 审计/UI/售卖回归：响铃通话服务端过期
   （改前实测：响铃通话创建时间回拨 10 分钟后，listRingingCalls
   仍下发该来电、同会话再 startCall 被「已有通话响铃中」堵住、
   acceptCall 还能接听成功并把会话归属接听者——过期只靠发起方
   前端 60 秒计时，发起方关页面/断网即永久死响铃。现响铃超过
   90 秒服务端自动记未接听，全部通话入口先懒过期。）
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行
   （需先 bun run build 生成当前 server.bundle.mjs）。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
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
check("版本 3.7.4 多处一致", CUR === "3.7.4"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.7<em>.4</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.7.4）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("响铃过期接线（helper+90秒+入口懒过期+前端文案）",
  actSrc.includes("async function expireStaleRingingCalls(")
  && actSrc.includes("CALL_RINGING_TTL_MS = 90 * 1000")
  && (actSrc.match(/expireStaleRingingCalls\(ctx/g) ?? []).length >= 9
  && appSrc.includes("服务端将记为未接听")
  && !appSrc.includes("未接来电已记为未接听"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v374-"));
const port = 37400 + Math.floor(Math.random() * 80);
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

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  let login = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass123!", newPassword: "AgentPass456!",
      confirmPassword: "AgentPass456!" });
    login = dataOf(await action("login",
      { account: "admin", password: "AgentPass456!" }));
  }
  const admin = login.sessionToken;
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  const backdate = (callId, msAgo) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    db.query("UPDATE call_sessions SET created_at = ? WHERE id = ?")
      .run(Date.now() - msAgo, callId);
    db.close();
  };
  const mkCall = async (name) => {
    const vs = dataOf(await action("visitorStart", { visitorName: name }));
    const call = dataOf(await action("startCall", {
      conversationId: vs.id, visitorToken: vs.visitorToken,
      callerRole: "visitor", type: "voice" })).call;
    return { vs, call };
  };
  const callsOf = async (id) =>
    dataOf(await action("listCallHistory", { ...S, conversationId: id })).items ?? [];
  const callOf = async (convId, callId) =>
    (await callsOf(convId)).find((c) => c.id === callId);
  const missedMsgCount = async (convId) => {
    const d = dataOf(await action("getConversation", { ...S, id: convId }));
    return (d.messages ?? []).filter(
      (m) => m.sender === "system" && m.body === "对方未接听").length;
  };
  const convOf = async (id) =>
    dataOf(await action("getConversation", { ...S, id })).conversation ?? {};

  /* 新鲜响铃不误过期：全局来电可见、正常接听 */
  const a = await mkCall("访客374新鲜");
  const ringingA = dataOf(await action("listRingingCalls", S));
  check("新鲜响铃进全局来电列表",
    ringingA.items?.some((c) => c.id === a.call.id && c.status === "ringing"),
    JSON.stringify(ringingA));
  const accA = dataOf(await action("acceptCall", { ...S, sessionId: a.call.id })).call;
  check("新鲜响铃正常接听", accA?.status === "accepted", JSON.stringify(accA));
  await action("endCall", { ...S, sessionId: a.call.id });

  /* 90 秒内响铃不误过期，正常拒绝记已拒绝 */
  const b = await mkCall("访客374八十秒");
  backdate(b.call.id, 80 * 1000);
  const ringingB = dataOf(await action("listRingingCalls", S));
  check("80 秒响铃未过期仍在全局来电",
    ringingB.items?.some((c) => c.id === b.call.id), JSON.stringify(ringingB));
  const rejB = dataOf(await action("rejectCall", { ...S, sessionId: b.call.id })).call;
  check("80 秒响铃正常拒绝记已拒绝", rejB?.status === "rejected",
    JSON.stringify(rejB));

  /* 超时响铃：全局来电轮询自动记未接听且不重复刷消息 */
  const c = await mkCall("访客374死来电");
  backdate(c.call.id, 10 * 60 * 1000);
  const ringingC = dataOf(await action("listRingingCalls", S));
  check("10 分钟死响铃不再进全局来电",
    !ringingC.items?.some((x) => x.id === c.call.id)
    && ringingC.total === (ringingC.items?.length ?? 0),
    JSON.stringify(ringingC));
  const cAfter = await callOf(c.vs.id, c.call.id);
  check("死响铃已记未接听并落结束时间",
    cAfter?.status === "missed" && Boolean(cAfter?.endedAt)
    && cAfter?.durationSeconds === 0, JSON.stringify(cAfter));
  await action("listRingingCalls", S);
  check("重复轮询不重复追加未接听消息",
    (await missedMsgCount(c.vs.id)) === 1,
    String(await missedMsgCount(c.vs.id)));

  /* 超时来电迟到接听：明确报错、会话不归属接听者 */
  const d = await mkCall("访客374迟到接听");
  backdate(d.call.id, 10 * 60 * 1000);
  const accD = await action("acceptCall", { ...S, sessionId: d.call.id });
  const convD = await convOf(d.vs.id);
  check("超时来电接听被拒且会话不归属",
    errOf(accD).includes("超时未接听")
    && (await callOf(d.vs.id, d.call.id))?.status === "missed"
    && convD.status === "waiting" && !convD.assignee,
    JSON.stringify([accD.body, convD.status, convD.assignee]));

  /* 超时来电迟到拒绝：不把未接听翻成已拒绝 */
  const e = await mkCall("访客374迟到拒绝");
  backdate(e.call.id, 10 * 60 * 1000);
  const rejE = await action("rejectCall", { ...S, sessionId: e.call.id });
  check("超时来电拒绝被拒且仍记未接听",
    errOf(rejE).includes("超时未接听")
    && (await callOf(e.vs.id, e.call.id))?.status === "missed",
    JSON.stringify(rejE.body));

  /* 死响铃不再堵同会话再发起 */
  const f = await mkCall("访客374再发起");
  backdate(f.call.id, 10 * 60 * 1000);
  const again = dataOf(await action("startCall", {
    conversationId: f.vs.id, visitorToken: f.vs.visitorToken,
    callerRole: "visitor", type: "voice" })).call;
  check("死响铃过期后同会话可再发起",
    again?.status === "ringing" && again.id !== f.call.id
    && (await callOf(f.vs.id, f.call.id))?.status === "missed",
    JSON.stringify(again));
  await action("endCall", { ...S, sessionId: again.id });

  /* 迟到挂断幂等回未接听，消息只一条 */
  const g = await mkCall("访客374迟到挂断");
  backdate(g.call.id, 10 * 60 * 1000);
  const endG1 = dataOf(await action("endCall", { ...S, sessionId: g.call.id })).call;
  const endG2 = dataOf(await action("endCall", { ...S, sessionId: g.call.id })).call;
  check("迟到挂断幂等回未接听且消息只一条",
    endG1?.status === "missed" && endG2?.status === "missed"
    && (await missedMsgCount(g.vs.id)) === 1,
    JSON.stringify([endG1, endG2, await missedMsgCount(g.vs.id)]));

  /* 超时响铃信令/令牌不续命，轮询状态同步 missed */
  const h = await mkCall("访客374信令令牌");
  backdate(h.call.id, 10 * 60 * 1000);
  const sigH = await action("sendCallSignal", {
    visitorToken: h.vs.visitorToken, sessionId: h.call.id,
    sender: "visitor", kind: "offer", payload: "{}" });
  const tokH = await action("getLiveKitToken", { ...S, sessionId: h.call.id });
  const pollH = dataOf(await action("getCallSignals",
    { ...S, sessionId: h.call.id, afterId: 0 }));
  check("超时响铃信令/令牌被拒且轮询见未接听",
    errOf(sigH).includes("通话已结束")
    && errOf(tokH).includes("通话已结束")
    && pollH.call?.status === "missed",
    JSON.stringify([sigH.body, tokH.body, pollH.call]));

  /* 已接听通话不自动过期（不误杀长通话） */
  const i = await mkCall("访客374长通话");
  await action("acceptCall", { ...S, sessionId: i.call.id });
  backdate(i.call.id, 2 * 3600 * 1000);
  const iAfter = await callOf(i.vs.id, i.call.id);
  check("已接听通话回拨 2 小时仍通话中",
    iAfter?.status === "accepted", JSON.stringify(iAfter));
  const endI = dataOf(await action("endCall", { ...S, sessionId: i.call.id })).call;
  check("长通话正常挂断记已结束", endI?.status === "ended",
    JSON.stringify(endI));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.7.4 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
