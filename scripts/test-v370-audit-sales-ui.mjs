/* v3.7.0 审计/UI/售卖回归：AI 独立解决率口径修正
   （改前实测：AI 关闭直转人工、无人接待、访客结束对话后，
   stats.aiResolvedRate=100、getAiInsights 1/1=100%，同时
   handoffCount=1——只认「已结束且无接待人」，转人工会话
   也算 AI 独立解决；普通客服按本人接待过滤分子恒 0，
   永远 0%。现分子只算已结束、无接待人、从未转人工/无
   客服回复，分母为团队全部已结束，普通客服同看团队数。）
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
check("版本 3.7.0 多处一致", CUR === "3.7.0"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.7<em>.0</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.7.0）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("AI 独立解决口径接线（分子减转人工、团队分母）",
  actSrc.includes("conv_count - handoff_count")
  && actSrc.includes("aiClosedTotal")
  && appSrc.includes("团队已结束")
  && read("client/src/i18n.tsx").includes("AI 独立解决率是团队口径"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v370-"));
const port = 37000 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_AUTH_PER_MIN: "1000" },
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
const loginAs = async (account, password, newPassword) => {
  let r = dataOf(await action("login", { account, password }));
  if (r.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: r.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
    r = dataOf(await action("login", { account, password: newPassword }));
  }
  return r.sessionToken;
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!", "AgentPass456!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  await action("clearDemo", S);
  const patchSettings = async (fn) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    fn(settings);
    return action("saveSettings", { ...S, settings });
  };
  const statsOf = async (token = admin, range = "all") =>
    dataOf(await action("stats", { sessionToken: token, range }));
  const insightsOf = async (token = admin) =>
    dataOf(await action("getAiInsights", { sessionToken: token }));
  const visitorClose = async (conv) =>
    action("updateConversation", { id: conv.id,
      visitorToken: conv.visitorToken, status: "closed" });
  const startVisitor = async (name) =>
    dataOf(await action("visitorStart", { visitorName: name, channel: "网站" }));

  /* ---- A AI 关闭直转人工：改前解决率 100%，现 0 ---- */
  await patchSettings((s) => {
    s.aiMode = "off";
    for (const a of s.agents) a.online = false;
  });
  const convA = await startVisitor("访客甲370");
  check("AI 关闭直进人工队列", convA.status === "waiting",
    JSON.stringify(convA));
  await action("visitorSend", { conversationId: convA.id,
    visitorToken: convA.visitorToken, body: "你好，有人吗370" });
  await visitorClose(convA);
  let st = await statsOf();
  let ins = await insightsOf();
  check("直转人工无人接待结束不算 AI 独立解决（改前双 100%）",
    st.closed === 1 && st.handoffCount === 1 && st.aiResolvedRate === 0
    && ins.closedCount === 1 && ins.aiResolvedCount === 0
    && ins.aiResolvedRate === 0,
    JSON.stringify({ st: st.aiResolvedRate, ins }));

  /* ---- B AI 知识命中答完结束：真独立解决 ---- */
  await patchSettings((s) => { s.aiMode = "always"; });
  await action("saveKnowledge", { ...S,
    question: "营业时间是几点370", answer: "每天九点到二十一点370",
    category: "通用", enabled: true });
  const convB = await startVisitor("访客乙370");
  const sendB = dataOf(await action("visitorSend",
    { conversationId: convB.id, visitorToken: convB.visitorToken,
      body: "营业时间是几点370" }));
  check("AI 知识命中仍在 AI 接待", sendB.status === "bot",
    JSON.stringify(sendB));
  await visitorClose(convB);
  st = await statsOf(); ins = await insightsOf();
  check("AI 答完结束算独立解决 1/2=50%",
    st.aiResolvedRate === 50 && ins.aiResolvedCount === 1
    && ins.closedCount === 2 && ins.aiResolvedRate === 50,
    JSON.stringify({ st: st.aiResolvedRate, ins }));

  /* ---- C AI 中转人工后无人接待结束：不算 ---- */
  const convC = await startVisitor("访客丙370");
  const sendC = dataOf(await action("visitorSend",
    { conversationId: convC.id, visitorToken: convC.visitorToken,
      body: "转人工" }));
  check("访客要求转人工进等待队列", sendC.status === "waiting",
    JSON.stringify(sendC));
  await visitorClose(convC);
  st = await statsOf(); ins = await insightsOf();
  check("已转人工结束不算独立解决 1/3=33%",
    st.aiResolvedRate === 33 && ins.aiResolvedCount === 1
    && ins.closedCount === 3 && ins.aiResolvedRate === 33,
    JSON.stringify({ st: st.aiResolvedRate, ins }));

  /* ---- D 客服接待关闭 + 普通客服看团队口径（改前恒 0%） ---- */
  await action("createAccount", { ...S, account: "agent370@example.com",
    name: "客服370", role: "agent", password: "AgentPass789!" });
  const agent = await loginAs("agent370@example.com",
    "AgentPass789!", "AgentPass000!");
  await patchSettings((s) => {
    for (const a of s.agents) a.online = a.name === "客服370";
  });
  const convD = await startVisitor("访客丁370");
  const accept = await action("updateConversation",
    { sessionToken: agent, id: convD.id, status: "active",
      assignee: "客服370" });
  check("客服接入会话", dataOf(accept).ok === true,
    JSON.stringify(accept.body));
  await action("agentSend", { sessionToken: agent,
    conversationId: convD.id, body: "您好，我来处理370" });
  await action("updateConversation",
    { sessionToken: agent, id: convD.id, status: "closed" });
  st = await statsOf(); ins = await insightsOf();
  check("人工接待关闭只进分母 1/4=25%",
    st.aiResolvedRate === 25 && ins.aiResolvedCount === 1
    && ins.closedCount === 4 && ins.aiResolvedRate === 25,
    JSON.stringify({ st: st.aiResolvedRate, ins }));
  const agentStats = await statsOf(agent, "7d");
  const agentIns = await insightsOf(agent);
  check("普通客服看团队解决率（改前恒 0%）且其余指标仍只看自己",
    agentStats.aiResolvedRate === 25 && agentStats.closed === 1
    && agentStats.comparisons.aiResolvedRate.sample === 4
    && agentIns.aiResolvedCount === 1 && agentIns.closedCount === 4
    && agentIns.aiResolvedRate === 25,
    JSON.stringify({ agentStats: agentStats.aiResolvedRate,
      closed: agentStats.closed,
      sample: agentStats.comparisons?.aiResolvedRate?.sample, agentIns }));

  /* ---- E AI 独立解决会话重开转人工再结束：分子回退 ---- */
  const reopen = dataOf(await action("visitorSend",
    { conversationId: convB.id, visitorToken: convB.visitorToken,
      body: "转人工" }));
  check("已结束会话留言重开转人工", reopen.status === "waiting",
    JSON.stringify(reopen));
  await visitorClose(convB);
  st = await statsOf(); ins = await insightsOf();
  check("重开转人工后不再算独立解决 0/4=0%",
    st.aiResolvedRate === 0 && ins.aiResolvedCount === 0
    && ins.closedCount === 4 && ins.aiResolvedRate === 0,
    JSON.stringify({ st: st.aiResolvedRate, ins }));

  /* ---- F 演示数据不进分子分母 ---- */
  await action("loadDemo", S);
  st = await statsOf(); ins = await insightsOf();
  check("载入演示后口径不变（演示已结束会话不计）",
    st.closed === 4 && st.aiResolvedRate === 0
    && ins.closedCount === 4 && ins.aiResolvedCount === 0,
    JSON.stringify({ closed: st.closed, ins }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.7.0: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
