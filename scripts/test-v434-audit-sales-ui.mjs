// v4.3.4 回归：客服绩效明细报表（按人首响/满意度/工单 SLA）。
// 改前实测（v4.3.3 本地服务）：两名客服各接待一条会话后
// stats.byAgent 只有对话量 1/1，agentPerformanceReport 与
// exportAgentPerformanceCsv 均 400 未知接口——谁首响慢、谁
// 满意度低、谁工单 SLA 逾期无从按人复盘、也不能导出。
// 现查看与导出共用 computeAgentPerformance 唯一口径：
// 管理员全员、普通客服只看自己、演示不计入、无样本回 null。
// 运行前先 build。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.3.4", JSON.parse(read("package.json")).version === "4.3.4");
check("update-core CURRENT_VERSION 4.3.4",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.3.4"'));
const site = read("website/index.html");
check("官网 v4.3.4 与 v4.3<em>.4</em> 且无旧版",
  site.includes("v4.3.4") && site.includes("v4.3<em>.4</em>")
  && !site.includes("v4.3.3"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.3.4、无迁移至 0054",
  readme.includes("当前版本：**v4.3.4**")
  && readme.includes("## v4.3.4 发布说明")
  && readme.includes("无迁移（drizzle/0001–0054 不变）"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.3.4",
  actions.indexOf('version: "4.3.4"') > 0
  && actions.indexOf('version: "4.3.4"') < actions.indexOf('version: "4.3.3"'));
check("AGENTS.md v4.3.4 口径行",
  read("AGENTS.md").includes("（v4.3.4）：客服绩效明细唯一口径"));
check("服务端绩效查看/导出动作共用唯一聚合",
  actions.includes("agentPerformanceReport: defineAction")
  && actions.includes("exportAgentPerformanceCsv: defineAction")
  && actions.includes("async function computeAgentPerformance"));
const runner = read("server/src/runner.ts");
check("runner 只读登记+导出进审计清单",
  runner.includes('"agentPerformanceReport", "exportAgentPerformanceCsv"')
  && runner.includes('exportAgentPerformanceCsv: "导出客服绩效明细"'));
check("sdk-client 绩效导出长动作登记",
  read("client/src/sdk-client.ts").includes('"exportAgentPerformanceCsv"'));
const app = read("client/src/App.tsx");
check("前端客服绩效明细表与导出",
  app.includes("客服绩效明细") && app.includes("导出绩效 CSV")
  && app.includes("agentPerformanceReport"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v434-"));
const port = 44134 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => r.body.error ?? "";
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
  }
  return l.sessionToken;
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass434!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.3.4", health?.version === "4.3.4", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass434!", "NewPass434!");
  const S = { sessionToken: admin };

  // 造数：甲乙丙三名客服（丙零接待）
  const toks = {};
  for (const [acc, name] of [["a434@example.com", "客服甲434"],
      ["b434@example.com", "客服乙434"], ["c434@example.com", "客服丙434"]]) {
    await action("createAccount", { ...S, account: acc, name,
      role: "agent", password: "AgentInit434!" });
    toks[name] = await loginAs(acc, "AgentInit434!", "AgentPass434!");
  }
  // 甲：接待一条→结束→访客 5 分；工单归甲并解决
  const v1 = dataOf(await action("visitorStart",
    { visitorName: "绩效访客一434", memberId: "P434A" }));
  await action("visitorSend", { conversationId: v1.id,
    visitorToken: v1.visitorToken, body: "甲的问题434" });
  await action("agentSend", { sessionToken: toks["客服甲434"],
    conversationId: v1.id, body: "甲的回复434" });
  const tk1 = dataOf(await action("saveTicket", { ...S,
    title: "绩效工单甲434", conversationId: v1.id }));
  await action("claimTicket", { sessionToken: toks["客服甲434"],
    id: tk1.id, agentName: "客服甲434" });
  await action("updateTicketStatus", { sessionToken: toks["客服甲434"],
    id: tk1.id, status: "处理中", agentName: "客服甲434" });
  await action("updateTicketStatus", { sessionToken: toks["客服甲434"],
    id: tk1.id, status: "已解决", agentName: "客服甲434" });
  await action("updateConversation",
    { sessionToken: toks["客服甲434"], id: v1.id, status: "closed" });
  await action("updateConversation", { visitorToken: v1.visitorToken,
    id: v1.id, satisfaction: 5, satisfactionComment: "很满意434" });
  // 乙：接待一条未结束、无评价；工单归乙未结
  const v2 = dataOf(await action("visitorStart",
    { visitorName: "绩效访客二434", memberId: "P434B" }));
  await action("visitorSend", { conversationId: v2.id,
    visitorToken: v2.visitorToken, body: "乙的问题434" });
  await action("agentSend", { sessionToken: toks["客服乙434"],
    conversationId: v2.id, body: "乙的回复434" });
  const tk2 = dataOf(await action("saveTicket", { ...S,
    title: "绩效工单乙434", conversationId: v2.id }));
  await action("claimTicket", { sessionToken: toks["客服乙434"],
    id: tk2.id, agentName: "客服乙434" });
  // 无人接待一条直接结束（进 AI/未分配汇总，不算个人）
  const v3 = dataOf(await action("visitorStart",
    { visitorName: "绩效访客三434", memberId: "P434C" }));
  await action("updateConversation", { visitorToken: v3.visitorToken,
    id: v3.id, status: "closed" });

  // A：管理员全员明细口径
  const rep = dataOf(await action("agentPerformanceReport",
    { ...S, range: "all", timeZone: "Asia/Shanghai" }));
  const rowOf = (rows, name) => rows.find((r) => r.name === name);
  const jia = rowOf(rep.rows ?? [], "客服甲434");
  const yi = rowOf(rep.rows ?? [], "客服乙434");
  const bing = rowOf(rep.rows ?? [], "客服丙434");
  const un = (rep.rows ?? []).find((r) => r.isUnassigned);
  check("管理员 scope=all 且甲乙丙+未分配行齐全",
    rep.scope === "all" && jia && yi && bing && un,
    JSON.stringify(rep.rows?.map((r) => r.name)));
  check("甲：对话1/已结束1/结束率100/满意度5(1条)/首响有样本",
    jia?.conversations === 1 && jia?.closed === 1
    && jia?.closedRate === 100 && jia?.satisfactionAvg === 5
    && jia?.satisfactionCount === 1
    && jia?.firstResponseCount >= 1
    && jia?.avgFirstResponseSeconds != null,
    JSON.stringify(jia));
  check("甲：工单1/已解决1/未结0/SLA达成100(样本1)",
    jia?.tickets === 1 && jia?.ticketsResolved === 1
    && jia?.ticketsOpen === 0 && jia?.slaResolveRate === 100
    && jia?.slaResolvedCount === 1, JSON.stringify(jia));
  check("乙：对话1/接待中1/无评价满意度null/工单未结1/SLA null 不拿0冒充",
    yi?.conversations === 1 && yi?.active === 1
    && yi?.satisfactionAvg === null && yi?.satisfactionCount === 0
    && yi?.tickets === 1 && yi?.ticketsOpen === 1
    && yi?.slaResolveRate === null, JSON.stringify(yi));
  check("丙零接待补行：对话0/结束率null/现任坐席",
    bing?.conversations === 0 && bing?.closedRate === null
    && bing?.isCurrentAgent === true, JSON.stringify(bing));
  check("AI/未分配汇总行含无人会话且不算个人",
    un?.name === "AI/未分配" && un?.conversations >= 1
    && un?.closed >= 1, JSON.stringify(un));
  const rep7 = dataOf(await action("agentPerformanceReport",
    { ...S, range: "7d", timeZone: "Asia/Shanghai" }));
  check("近7天范围含今日甲对话1",
    rowOf(rep7.rows ?? [], "客服甲434")?.conversations === 1,
    JSON.stringify(rep7.rows?.map((r) => [r.name, r.conversations])));

  // B：权限隔离——普通客服只看/只导出自己，未登录/访客令牌拒绝
  const own = dataOf(await action("agentPerformanceReport",
    { sessionToken: toks["客服甲434"], range: "all" }));
  check("普通客服 scope=own 只回自己一行",
    own.scope === "own" && own.rows?.length === 1
    && own.rows[0].name === "客服甲434", JSON.stringify(own));
  const ownCsv = dataOf(await action("exportAgentPerformanceCsv",
    { sessionToken: toks["客服甲434"], range: "all" }));
  check("普通客服导出只含自己不含同事",
    ownCsv.scope === "own" && ownCsv.count === 1
    && ownCsv.csv.includes("客服甲434")
    && !ownCsv.csv.includes("客服乙434"), ownCsv.csv?.slice(0, 200));
  const anon = await action("agentPerformanceReport",
    { sessionToken: "", range: "all" });
  check("未登录不能看绩效", anon.status !== 200, errOf(anon));
  const visitorTry = await action("agentPerformanceReport",
    { sessionToken: v1.visitorToken, range: "all" });
  check("访客令牌不能看绩效", visitorTry.status !== 200, errOf(visitorTry));

  // C：管理员导出 CSV 同口径 + 进操作审计
  const exp = dataOf(await action("exportAgentPerformanceCsv",
    { ...S, range: "all", timeZone: "Asia/Shanghai" }));
  check("管理员导出含甲乙表头与 BOM、文件名绩效",
    exp.scope === "all" && exp.csv.startsWith("\uFEFF")
    && exp.csv.includes('"客服"') && exp.csv.includes("平均首次响应"),
    exp.csv?.slice(0, 120));
  check("导出含甲乙丙与未分配行",
    exp.csv.includes("客服甲434") && exp.csv.includes("客服乙434")
    && exp.csv.includes("客服丙434") && exp.csv.includes("AI/未分配")
    && exp.filename.includes("agent-performance"));
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "绩效", outcome: "all" }));
  check("导出绩效进操作审计（成功留痕）",
    (audit.items ?? []).some((i) =>
      i.action === "exportAgentPerformanceCsv"
      && i.outcome === "success"), JSON.stringify(audit.items?.slice(0, 3)));

  // D：演示数据不计入绩效
  const before = rowOf(dataOf(await action("agentPerformanceReport",
    { ...S, range: "all" })).rows ?? [], "客服甲434");
  await action("loadDemo", S);
  const after = rowOf(dataOf(await action("agentPerformanceReport",
    { ...S, range: "all" })).rows ?? [], "客服甲434");
  check("载入演示后甲绩效不变（演示不计入）",
    before?.conversations === after?.conversations
    && before?.tickets === after?.tickets
    && after?.conversations === 1,
    JSON.stringify({ before, after }));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
