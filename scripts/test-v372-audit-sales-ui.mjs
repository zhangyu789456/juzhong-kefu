/* v3.7.2 审计/UI/售卖回归：统计状态与通话接通口径补齐
   （改前实测：1 条暂停会话 stats total=1、waiting/bot/
   active/closed 全 0 且无 snoozed 字段，五状态之和与
   总量对不上；访客来电响铃中与被拒接后 callsTotal=1、
   callsMissed=0，前端接通率=(总数-未接听)/总数 显示
   100%，拒接/响铃被算成接通。现 stats 回 snoozed 与
   comparisons.snoozed、callsConnected（accepted+ended）
   与 callsRejected，接通率=已接通/总数。）
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行
   （需先 bun run build 生成当前 server.bundle.mjs）。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本；统计口径对照同步
   scripts/test-v190.mjs。 */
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
check("版本 3.7.2 多处一致", CUR === "3.7.2"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.7<em>.2</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.7.2）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("统计口径接线（已暂停卡+接通率新公式）",
  appSrc.includes("t.cardSnoozed")
  && appSrc.includes("s.callsConnected / s.callsTotal")
  && !appSrc.includes("(s.callsTotal - s.callsMissed) / s.callsTotal")
  && actSrc.includes("snoozed: byStatus(\"snoozed\")")
  && actSrc.includes("cf.status IN ('accepted', 'ended')"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v372-"));
const port = 37200 + Math.floor(Math.random() * 80);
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
  const stats = async (range = "all") =>
    dataOf(await action("stats", { ...S, range }));
  const rate = (st) => st.callsTotal
    ? Math.round((st.callsConnected / st.callsTotal) * 100) : null;

  /* ---- A 暂停会话进状态分布，五态之和=总量 ---- */
  const v = dataOf(await action("visitorStart",
    { visitorName: "统计访客372", channel: "网站" }));
  check("真实访客会话建成", Boolean(v.id && v.visitorToken),
    JSON.stringify(v));
  const snooze = await action("updateConversation", { ...S, id: v.id,
    status: "snoozed",
    snoozeUntil: new Date(Date.now() + 3600000).toISOString() });
  check("会话暂停成功", dataOf(snooze).ok === true,
    JSON.stringify(snooze.body));
  let st = await stats();
  check("暂停会话计入 snoozed（改前无此字段、四态全 0）",
    st.total === 1 && st.snoozed === 1
    && st.waiting === 0 && st.bot === 0 && st.active === 0 && st.closed === 0,
    JSON.stringify({ total: st.total, waiting: st.waiting, bot: st.bot,
      active: st.active, snoozed: st.snoozed, closed: st.closed }));
  check("五状态之和等于对话总量",
    st.waiting + st.bot + st.active + st.snoozed + st.closed === st.total);
  check("已暂停环比本期值同步",
    st.comparisons?.snoozed?.current === 1,
    JSON.stringify(st.comparisons?.snoozed));
  const st7 = await stats("7d");
  check("近 7 天口径同样含已暂停", st7.total === 1 && st7.snoozed === 1,
    JSON.stringify({ total: st7.total, snoozed: st7.snoozed }));

  /* ---- B 响铃/拒接不算接通 ---- */
  await action("updateConversation", { ...S, id: v.id, status: "waiting" });
  const call1 = dataOf(await action("startCall",
    { conversationId: v.id, visitorToken: v.visitorToken,
      type: "voice", callerRole: "visitor" })).call;
  check("访客来电响铃建成", call1?.status === "ringing",
    JSON.stringify(call1));
  st = await stats();
  check("响铃中不算接通（改前接通率显示 100%）",
    st.callsTotal === 1 && st.callsConnected === 0
    && st.callsMissed === 0 && st.callsRejected === 0 && rate(st) === 0,
    JSON.stringify({ t: st.callsTotal, c: st.callsConnected,
      m: st.callsMissed, r: st.callsRejected }));
  const rej = await action("rejectCall", { ...S, sessionId: call1.id });
  check("客服拒接成功", dataOf(rej).call?.status === "rejected",
    JSON.stringify(rej.body));
  st = await stats();
  check("拒接单独计数且不算接通（改前接通率 100%）",
    st.callsTotal === 1 && st.callsConnected === 0
    && st.callsRejected === 1 && st.callsMissed === 0 && rate(st) === 0,
    JSON.stringify({ t: st.callsTotal, c: st.callsConnected,
      m: st.callsMissed, r: st.callsRejected }));

  /* ---- C 接听后算接通，结束仍算 ---- */
  const call2 = dataOf(await action("startCall",
    { conversationId: v.id, visitorToken: v.visitorToken,
      type: "voice", callerRole: "visitor" })).call;
  const acc = await action("acceptCall", { ...S, sessionId: call2.id });
  check("客服接听成功", dataOf(acc).call?.status === "accepted",
    JSON.stringify(acc.body));
  st = await stats();
  check("通话中计入已接通",
    st.callsTotal === 2 && st.callsConnected === 1
    && st.callsRejected === 1 && rate(st) === 50,
    JSON.stringify({ t: st.callsTotal, c: st.callsConnected,
      m: st.callsMissed, r: st.callsRejected }));
  const end = await action("endCall", { ...S, sessionId: call2.id });
  check("通话结束", dataOf(end).call?.status === "ended",
    JSON.stringify(end.body));
  st = await stats();
  check("已结束仍计入已接通",
    st.callsTotal === 2 && st.callsConnected === 1 && rate(st) === 50,
    JSON.stringify({ t: st.callsTotal, c: st.callsConnected }));

  /* ---- D 未接听单独计数 ---- */
  const call3 = dataOf(await action("startCall",
    { conversationId: v.id, visitorToken: v.visitorToken,
      type: "voice", callerRole: "visitor" })).call;
  const miss = await action("endCall",
    { visitorToken: v.visitorToken, sessionId: call3.id });
  check("响铃中挂断记未接听", dataOf(miss).call?.status === "missed",
    JSON.stringify(miss.body));
  st = await stats();
  check("未接听/拒接/已接通三口径互斥且和=总数",
    st.callsTotal === 3 && st.callsConnected === 1
    && st.callsMissed === 1 && st.callsRejected === 1
    && st.callsConnected + st.callsMissed + st.callsRejected === st.callsTotal,
    JSON.stringify({ t: st.callsTotal, c: st.callsConnected,
      m: st.callsMissed, r: st.callsRejected }));

  /* ---- E 演示数据不计入 ---- */
  await action("loadDemo", S);
  st = await stats();
  check("载入演示后统计总量/通话不变（演示不计）",
    st.total === 1 && st.callsTotal === 3,
    JSON.stringify({ total: st.total, callsTotal: st.callsTotal }));
  check("演示载入后五状态之和仍等于总量",
    st.waiting + st.bot + st.active + st.snoozed + st.closed === st.total,
    JSON.stringify({ total: st.total, waiting: st.waiting, bot: st.bot,
      active: st.active, snoozed: st.snoozed, closed: st.closed }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.7.2 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
