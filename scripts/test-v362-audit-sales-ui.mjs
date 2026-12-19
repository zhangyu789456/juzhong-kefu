/* v3.6.2 审计/UI/售卖回归：演示会话不进质检补漏网
   （此前手动抽检演示会话回成功、界面弹「已抽检进入质检
   队列」，队列计数却恒 0；关闭演示会话生成不可见质检行
   并跑 AI 摘要/质检模型；存量演示质检复核也报成功——
   改前实测三处全假成功，队列 total 始终 0）。登录页未动；
   微信/QQ/在线支付未配置不变。用 bun 运行。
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
check("版本 3.6.2 多处一致", CUR === "3.6.2"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.6<em>.2</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.6.2）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("演示不进质检接线", actSrc.includes("演示会话不进质检队列，不能抽检")
  && actSrc.includes("演示会话不进质检队列/报表，不能复核")
  && actSrc.includes("if (conv.isDemo === 1) return;")
  && appSrc.includes("手动抽检（真实会话 ID，演示会话不能抽检）"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v362-"));
const port = 36200 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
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
const errOf = (res) => String(res.body.error ?? "");

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const first = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  let admin = first.sessionToken;
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: admin,
      currentPassword: "TestPass123!", newPassword: "AgentPass456!",
      confirmPassword: "AgentPass456!" });
    admin = dataOf(await action("login",
      { account: "admin", password: "AgentPass456!" })).sessionToken;
  }
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const dbExec = (sql, ...params) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    const out = db.query(sql).all(...params);
    db.close();
    return out;
  };
  const qaRows = (convId) => dbExec(
    "SELECT conversation_id, source, review_status FROM ai_quality WHERE conversation_id = ?",
    convId);
  const queue = async () =>
    dataOf(await action("listQaQueue", { ...S, status: "all" }));

  await action("loadDemo", S);
  const demos = dbExec(
    "SELECT id, status FROM conversations WHERE is_demo = 1 ORDER BY id");
  const demoWaiting = demos.find((d) => d.status === "waiting");
  const demoActive = demos.find((d) => d.status === "active");
  const demoBot = demos.find((d) => d.status === "bot");
  check("演示会话已载入", Boolean(demoWaiting && demoActive && demoBot),
    JSON.stringify(demos));

  /* ---- A 手动抽检演示会话明确拒绝 ---- */
  const sampleDemo = await action("sampleConversation",
    { ...S, conversationId: demoWaiting.id });
  check("手动抽检演示会话拒绝并指明",
    errOf(sampleDemo).includes("演示会话不进质检队列"),
    JSON.stringify(sampleDemo.body));
  check("抽检被拒不写质检行", qaRows(demoWaiting.id).length === 0);
  const q0 = await queue();
  check("质检队列仍为空", q0.total === 0 && q0.counts?.total === 0,
    JSON.stringify(q0.counts));

  /* ---- B 关闭演示会话不生成质检/摘要 ---- */
  const closeDemo = await action("updateConversation",
    { ...S, id: demoActive.id, status: "closed" });
  check("关闭演示会话本身成功", dataOf(closeDemo).ok === true,
    JSON.stringify(closeDemo.body));
  check("关闭演示不写质检行", qaRows(demoActive.id).length === 0,
    JSON.stringify(qaRows(demoActive.id)));
  const demoSummary = dbExec(
    "SELECT ai_summary FROM conversations WHERE id = ?", demoActive.id)[0];
  check("关闭演示不生成 AI 摘要", !demoSummary?.ai_summary,
    JSON.stringify(demoSummary));

  /* ---- C 存量演示质检行复核拒绝 ---- */
  dbExec(`INSERT INTO ai_quality (conversation_id, source, review_status,
    sensitive_hits, sample_rule, sampled_by, reviewer, review_comment, created_at)
    VALUES (?, 'sampled', 'pending_review', '', '手动抽检', '旧版', '', '', ?)`,
    demoBot.id, Date.now());
  const reviewDemo = await action("reviewQuality", { ...S,
    conversationId: demoBot.id, agree: false, finalScore: 5,
    finalResolved: true, comment: "演示复核362" });
  check("复核存量演示质检拒绝并指明",
    errOf(reviewDemo).includes("演示会话不进质检队列/报表"),
    JSON.stringify(reviewDemo.body));
  check("演示质检行保持待复核未被改写",
    qaRows(demoBot.id)[0]?.review_status === "pending_review",
    JSON.stringify(qaRows(demoBot.id)));

  /* ---- D 真实会话抽检/复核/关闭质检不变 ---- */
  const visitor = dataOf(await action("visitorStart",
    { visitorName: "访客362", channel: "网站" }));
  check("访客建真实会话", visitor.id > 0, JSON.stringify(visitor));
  const sampleReal = await action("sampleConversation",
    { ...S, conversationId: visitor.id });
  check("手动抽检真实会话成功",
    dataOf(sampleReal).already === false
      && dataOf(sampleReal).conversationId === visitor.id,
    JSON.stringify(sampleReal.body));
  const q1 = await queue();
  check("真实抽检进质检队列",
    q1.total === 1 && q1.items?.some((i) => i.conversationId === visitor.id),
    JSON.stringify({ total: q1.total, counts: q1.counts }));
  const reviewReal = await action("reviewQuality", { ...S,
    conversationId: visitor.id, agree: false, finalScore: 4,
    finalResolved: true, comment: "真实复核362" });
  check("复核真实质检成功", dataOf(reviewReal).ok === true
    && dataOf(reviewReal).finalScore === 4,
    JSON.stringify(reviewReal.body));

  const visitor2 = dataOf(await action("visitorStart",
    { visitorName: "访客362乙", channel: "网站" }));
  const closeReal = await action("updateConversation",
    { ...S, id: visitor2.id, status: "closed" });
  check("关闭真实会话成功", dataOf(closeReal).ok === true,
    JSON.stringify(closeReal.body));
  check("关闭真实会话生成自动质检行",
    qaRows(visitor2.id).some((r) => r.source === "auto"),
    JSON.stringify(qaRows(visitor2.id)));

  /* ---- E 清演示删存量演示质检、真实质检保留 ---- */
  const cleared = dataOf(await action("clearDemo", S));
  check("清演示成功", cleared.ok === true, JSON.stringify(cleared));
  check("存量演示质检行随清演示删除", qaRows(demoBot.id).length === 0);
  check("真实质检行保留",
    qaRows(visitor.id).length === 1 && qaRows(visitor2.id).length === 1,
    JSON.stringify([qaRows(visitor.id), qaRows(visitor2.id)]));

  console.log(`\n结果：${pass} 通过，${fail} 失败`);
  if (fail) process.exitCode = 1;
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
