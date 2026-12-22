// v4.6.6 回归：质检申诉复议（复核分不服能申诉，
// 裁定留痕、改判同步报表）。改前实测（v4.6.5 本地
// 服务）：管理员复核定 2 分后客服调 appealQuality/
// listMyQualityReviews、管理员调
// adjudicateQualityAppeal 均 400 未知接口，队列无
// 申诉字段，管理员重审 2 分直接覆写 5 分且初审评语
// 消失。现 appealQuality/adjudicateQualityAppeal
// 唯一口径+我的质检/队列裁定/CSV/审计同步。
// 运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.6.6",
  JSON.parse(read("package.json")).version === "4.6.6");
check("update-core CURRENT_VERSION 4.6.6",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.6.6"'));
const site = read("website/index.html");
check("官网 v4.6.6 与 v4.6<em>.6</em> 且无旧版、含质检申诉功能行",
  site.includes("v4.6.6") && site.includes("v4.6<em>.6</em>")
  && !site.includes("4.6.5") && site.includes("质检申诉复议"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.6.6、迁移至 0080",
  readme.includes("当前版本：**v4.6.6**")
  && readme.includes("## v4.6.6 发布说明")
  && readme.includes("0080_qa_appeals.sql")
  && readme.includes("drizzle/0001–0080"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.6.6",
  actions.indexOf('version: "4.6.6"') > 0
  && actions.indexOf('version: "4.6.6"')
    < actions.indexOf('version: "4.6.5"'));
check("AGENTS.md v4.6.6 口径行",
  read("AGENTS.md").includes("（v4.6.6）：质检申诉唯一口径"));
check("唯一口径接线（申诉/裁定/我的质检/重审守卫/改判写最终分）",
  actions.includes("appealQuality: defineAction")
  && actions.includes("adjudicateQualityAppeal: defineAction")
  && actions.includes("listMyQualityReviews: defineAction")
  && actions.includes("已有待裁定申诉，不能重新复核覆写")
  && actions.includes("QA_APPEAL_WINDOW_MS")
  && actions.includes("qaAppealVisibleTo"));
check("级联接线（擦除/合并/改名/删会话删申诉）",
  actions.includes('"qa_appeals", // v4.6.6')
  && actions.includes("DELETE FROM qa_appeals")
  && actions.includes("schema.qaAppeals).set({ appellant: newName })")
  && actions.includes("db.delete(schema.qaAppeals)"));
check("迁移 0080 双份一致且建 qa_appeals 唯一约束",
  existsSync(join(root, "drizzle/0080_qa_appeals.sql"))
  && existsSync(join(root, "migrations/0080_qa_appeals.sql"))
  && read("drizzle/0080_qa_appeals.sql")
    === read("migrations/0080_qa_appeals.sql")
  && read("drizzle/0080_qa_appeals.sql")
    .includes("conversation_id INTEGER NOT NULL UNIQUE"));
const runner = read("server/src/runner.ts");
check("runner 审计登记+我的质检只读",
  runner.includes('appealQuality: "质检申诉"')
  && runner.includes('adjudicateQualityAppeal: "裁定质检申诉"')
  && runner.includes('"listMyQualityReviews", // v4.6.6'));
const app = read("client/src/App.tsx");
check("前端我的质检/申诉表单/队列裁定/只看申诉/质检卡状态",
  app.includes("api.listMyQualityReviews")
  && app.includes("api.appealQuality")
  && app.includes("api.adjudicateQualityAppeal")
  && app.includes("我的质检")
  && app.includes("只看申诉")
  && app.includes("申诉待裁定"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v466-"));
const dataDir = join(work, "data");
const port = 46650 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 240);
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword,
      confirmPassword: newPassword });
  }
  return l.sessionToken;
}
function dbAll(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { return db.query(sql).all(...params); } finally { db.close(); }
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit466!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) health = await r.json();
    } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.6.6", health?.version === "4.6.6",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit466!",
    "AdminPass466!") };
  await action("createAccount", { ...S,
    account: "agent1-466@example.com", name: "客服甲466",
    role: "agent", password: "Agent1Init466!" });
  await action("createAccount", { ...S,
    account: "agent2-466@example.com", name: "客服乙466",
    role: "agent", password: "Agent2Init466!" });
  const A1 = { sessionToken: await loginAs("agent1-466@example.com",
    "Agent1Init466!", "Agent1Pass466!") };
  const A2 = { sessionToken: await loginAs("agent2-466@example.com",
    "Agent2Init466!", "Agent2Pass466!") };
  // 造一条已复核质检：访客建会话→客服接入→关闭→管理员复核
  const mkReviewed = async (agentTok, visitorName, score, contact) => {
    const vis = dataOf(await action("visitorStart",
      { visitorName, channel: "网站", contact }));
    await action("updateConversation",
      { ...agentTok, id: vis.id, intent: "accept" });
    await action("updateConversation",
      { ...agentTok, id: vis.id, status: "closed" });
    if (score != null) {
      await action("reviewQuality", { ...S, conversationId: vis.id,
        agree: false, finalScore: score, finalResolved: false,
        comment: `初审${score}分466` });
    }
    return vis.id;
  };

  // A：申诉→改判全流程
  const c1 = await mkReviewed(A1, "申诉访客466甲", 2, "qa466a@example.com");
  const mine1 = dataOf(await action("listMyQualityReviews", A1));
  const myItem1 = (mine1.items ?? []).find((i) => i.conversationId === c1);
  check("我的质检见本人已复核记录且可申诉带截止",
    myItem1?.finalScore === 2 && myItem1?.appealable === true
    && Boolean(myItem1?.appealDeadline) && mine1.counts?.total === 1,
    JSON.stringify(myItem1));
  const mine2 = dataOf(await action("listMyQualityReviews", A2));
  check("同事我的质检看不到甲的记录",
    !(mine2.items ?? []).some((i) => i.conversationId === c1)
    && mine2.counts?.total === 0, JSON.stringify(mine2.counts));
  const appealByOther = await action("appealQuality", { ...A2,
    conversationId: c1, reason: "替同事申诉466" });
  check("非被评分客服本人申诉拒绝",
    appealByOther.status >= 400 && errOf(appealByOther).includes("本人"),
    errOf(appealByOther));
  const appealEmpty = await action("appealQuality", { ...A1,
    conversationId: c1, reason: "  " });
  check("申诉理由为空拒绝", appealEmpty.status >= 400, errOf(appealEmpty));
  const appealed = dataOf(await action("appealQuality", { ...A1,
    conversationId: c1, reason: "客户问题已电话解决466理由" }));
  check("申诉提交成功快照原分 2",
    appealed.ok === true && appealed.status === "pending"
    && appealed.originalScore === 2, JSON.stringify(appealed));
  const appealAgain = await action("appealQuality", { ...A1,
    conversationId: c1, reason: "重复申诉466" });
  check("待裁定重复申诉拒绝",
    appealAgain.status >= 400 && errOf(appealAgain).includes("等待裁定"),
    errOf(appealAgain));
  const reReview = await action("reviewQuality", { ...S,
    conversationId: c1, agree: false, finalScore: 5,
    finalResolved: true, comment: "绕过申诉覆写466" });
  check("待裁定期间重新复核覆写拒绝",
    reReview.status >= 400 && errOf(reReview).includes("待裁定申诉"),
    errOf(reReview));
  const queueAppeal = dataOf(await action("listQaQueue",
    { ...S, status: "all", appealOnly: true }));
  const qItem1 = (queueAppeal.items ?? [])
    .find((i) => i.conversationId === c1);
  check("队列只看申诉+待裁定计数+理由下发管理员",
    queueAppeal.counts?.appealsPending === 1
    && qItem1?.appeal?.status === "pending"
    && qItem1?.appeal?.appellant === "客服甲466"
    && qItem1?.appeal?.reason.includes("电话解决466"),
    JSON.stringify({ counts: queueAppeal.counts, qItem1: qItem1?.appeal }));
  const qualityMine = dataOf(await action("getAiQuality",
    { ...A1, conversationId: c1 }));
  const qualityOther = dataOf(await action("getAiQuality",
    { ...A2, conversationId: c1 }));
  check("申诉理由对申诉人可见、对无关同事不下发",
    qualityMine.quality?.appeal?.reason.includes("电话解决466")
    && qualityOther.quality?.appeal === null
    && qualityMine.quality?.finalScore === 2,
    JSON.stringify({ mine: qualityMine.quality?.appeal?.status,
      other: qualityOther.quality?.appeal }));
  const notesAdmin = dataOf(await action("listNotifications", S));
  const notesA2 = dataOf(await action("listNotifications", A2));
  const hasAppealNote = (n) => (n.items ?? []).some((x) =>
    x.title.includes("质检申诉待裁定"));
  check("申诉通知管理员、不通知无关同事",
    hasAppealNote(notesAdmin) && !hasAppealNote(notesA2),
    JSON.stringify({ admin: hasAppealNote(notesAdmin),
      a2: hasAppealNote(notesA2) }));
  const adjByAgent = await action("adjudicateQualityAppeal", { ...A1,
    conversationId: c1, decision: "adjust", finalScore: 5,
    comment: "自己改判466" });
  check("普通客服裁定拒绝", adjByAgent.status >= 400, errOf(adjByAgent));
  const adjSame = await action("adjudicateQualityAppeal", { ...S,
    conversationId: c1, decision: "adjust", finalScore: 2,
    comment: "同分改判466" });
  check("改判分与当前分相同拒绝",
    adjSame.status >= 400 && errOf(adjSame).includes("维持原判"),
    errOf(adjSame));
  const adjNoScore = await action("adjudicateQualityAppeal", { ...S,
    conversationId: c1, decision: "adjust", comment: "没填分466" });
  check("改判未填新分拒绝", adjNoScore.status >= 400, errOf(adjNoScore));
  const adjusted = dataOf(await action("adjudicateQualityAppeal", { ...S,
    conversationId: c1, decision: "adjust", finalScore: 4,
    finalResolved: true, comment: "核对通话记录改判466" }));
  check("管理员改判 2→4 分成功",
    adjusted.ok === true && adjusted.status === "adjusted"
    && adjusted.finalScore === 4 && adjusted.finalResolved === true,
    JSON.stringify(adjusted));
  const qualityAfter = dataOf(await action("getAiQuality",
    { ...A1, conversationId: c1 }));
  check("改判后最终分/是否解决/裁定留痕",
    qualityAfter.quality?.finalScore === 4
    && qualityAfter.quality?.finalResolved === true
    && qualityAfter.quality?.appeal?.status === "adjusted"
    && qualityAfter.quality?.appeal?.originalScore === 2
    && qualityAfter.quality?.appeal?.adjudicatedScore === 4,
    JSON.stringify(qualityAfter.quality));
  const report = dataOf(await action("getQualityReport", S));
  check("质检报表认改判分（均分 4、分布 4 分 1 条）",
    report.overall?.total === 1 && report.overall?.avgScore === 4
    && report.overall?.distribution?.[4] === 1
    && report.overall?.distribution?.[2] === 0,
    JSON.stringify(report.overall));
  const notesA1 = dataOf(await action("listNotifications", A1));
  check("裁定通知申诉人",
    (notesA1.items ?? []).some((x) => x.title.includes("质检申诉已裁定")
      && x.body.includes("改判为 4/5")),
    JSON.stringify((notesA1.items ?? []).map((x) => x.title)));
  const adjAgain = await action("adjudicateQualityAppeal", { ...S,
    conversationId: c1, decision: "uphold", comment: "重复裁定466" });
  check("重复裁定拒绝",
    adjAgain.status >= 400 && errOf(adjAgain).includes("已裁定"),
    errOf(adjAgain));
  const appealAfterAdj = await action("appealQuality", { ...A1,
    conversationId: c1, reason: "裁定后再申诉466" });
  check("裁定后再次申诉拒绝",
    appealAfterAdj.status >= 400 && errOf(appealAfterAdj).includes("最终结论"),
    errOf(appealAfterAdj));
  const reReviewAfter = await action("reviewQuality", { ...S,
    conversationId: c1, agree: false, finalScore: 1,
    comment: "裁定后覆写466" });
  check("裁定后重新复核覆写拒绝",
    reReviewAfter.status >= 400 && errOf(reReviewAfter).includes("最终结论"),
    errOf(reReviewAfter));

  // B：维持原判
  const c2 = await mkReviewed(A1, "申诉访客466乙", 3, "qa466b@example.com");
  await action("appealQuality", { ...A1, conversationId: c2,
    reason: "维持测试申诉466" });
  const upholdWithScore = await action("adjudicateQualityAppeal", { ...S,
    conversationId: c2, decision: "uphold", finalScore: 5,
    comment: "维持带分466" });
  check("维持原判带改判分拒绝", upholdWithScore.status >= 400,
    errOf(upholdWithScore));
  const upheld = dataOf(await action("adjudicateQualityAppeal", { ...S,
    conversationId: c2, decision: "uphold", comment: "复核无误维持466" }));
  const q2 = dataOf(await action("getAiQuality",
    { ...A1, conversationId: c2 }));
  check("维持原判最终分不变且状态 upheld",
    upheld.status === "upheld" && upheld.finalScore === 3
    && q2.quality?.finalScore === 3
    && q2.quality?.appeal?.status === "upheld",
    JSON.stringify({ upheld, appeal: q2.quality?.appeal }));

  // C：边界（待复核/自己复核/不存在/无申诉裁定）
  const c3 = await mkReviewed(A1, "申诉访客466丙", null, "qa466c@example.com");
  const appealPending = await action("appealQuality", { ...A1,
    conversationId: c3, reason: "待复核申诉466" });
  check("待复核质检申诉拒绝",
    appealPending.status >= 400 && errOf(appealPending).includes("未复核定稿"),
    errOf(appealPending));
  const c4 = await mkReviewed(S, "申诉访客466丁", 2, "qa466d@example.com");
  const appealSelf = await action("appealQuality", { ...S,
    conversationId: c4, reason: "自己定的分申诉466" });
  check("复核人本人定的分申诉拒绝",
    appealSelf.status >= 400 && errOf(appealSelf).includes("自己复核"),
    errOf(appealSelf));
  const appealMissing = await action("appealQuality", { ...A1,
    conversationId: 999999, reason: "不存在申诉466" });
  check("不存在质检申诉拒绝", appealMissing.status >= 400,
    errOf(appealMissing));
  const adjMissing = await action("adjudicateQualityAppeal", { ...S,
    conversationId: c3, decision: "uphold", comment: "无申诉裁定466" });
  check("无申诉记录裁定拒绝",
    adjMissing.status >= 400 && errOf(adjMissing).includes("没有申诉"),
    errOf(adjMissing));

  // D：超期（复核时刻拨回 8 天前）
  const c5 = await mkReviewed(A1, "申诉访客466戊", 2, "qa466e@example.com");
  dbAll("UPDATE ai_quality SET reviewed_at = ? WHERE conversation_id = ?",
    Date.now() - 8 * 24 * 3600 * 1000, c5);
  const appealLate = await action("appealQuality", { ...A1,
    conversationId: c5, reason: "超期申诉466" });
  check("复核后超 7 天申诉拒绝",
    appealLate.status >= 400 && errOf(appealLate).includes("申诉期限"),
    errOf(appealLate));
  const mineLate = dataOf(await action("listMyQualityReviews", A1));
  check("超期记录我的质检标不可申诉",
    (mineLate.items ?? []).find((i) => i.conversationId === c5)
      ?.appealable === false,
    JSON.stringify((mineLate.items ?? [])
      .find((i) => i.conversationId === c5)));

  // E：演示隔离
  await action("loadDemo", S);
  const demoConv = dbAll(
    "SELECT id FROM conversations WHERE is_demo = 1 ORDER BY id LIMIT 1")[0];
  check("演示会话存在", Boolean(demoConv), JSON.stringify(demoConv));
  if (demoConv) {
    dbAll("UPDATE conversations SET assignee = '客服甲466' WHERE id = ?",
      demoConv.id);
    dbAll(`INSERT INTO ai_quality (conversation_id, source, review_status,
      final_score, reviewer, review_comment, reviewed_at, sensitive_hits,
      sample_rule, sampled_by, created_at)
      VALUES (?, 'sampled', 'reviewed', 1, '我', '演示复核466', ?, '', '', '', ?)`,
      demoConv.id, Date.now(), Date.now());
    const appealDemo = await action("appealQuality", { ...A1,
      conversationId: demoConv.id, reason: "演示申诉466" });
    check("演示会话质检申诉拒绝",
      appealDemo.status >= 400 && errOf(appealDemo).includes("演示"),
      errOf(appealDemo));
    const queueAfterDemo = dataOf(await action("listQaQueue",
      { ...S, status: "all", appealOnly: true }));
    check("演示不进申诉队列/待裁定计数",
      queueAfterDemo.counts?.appealsPending === 0
      && !(queueAfterDemo.items ?? [])
        .some((i) => i.conversationId === demoConv.id),
      JSON.stringify(queueAfterDemo.counts));
    await action("clearDemo", S);
    check("清演示删演示质检且无申诉孤儿",
      dbAll("SELECT id FROM ai_quality WHERE conversation_id = ?",
        demoConv.id).length === 0
      && dbAll("SELECT id FROM qa_appeals WHERE conversation_id = ?",
        demoConv.id).length === 0);
  }

  // F：会话合并申诉随质检迁入保留会话 + 改名连带
  const c6 = await mkReviewed(A1, "申诉访客466己", 2, "qa466f@example.com");
  await action("appealQuality", { ...A1, conversationId: c6,
    reason: "合并迁入申诉466" });
  const tgt = dataOf(await action("visitorStart",
    { visitorName: "申诉访客466己", channel: "网站",
      contact: "qa466f@example.com" }));
  await action("updateConversation",
    { ...A1, id: tgt.id, intent: "accept" });
  const merged = await action("mergeConversations",
    { ...S, sourceId: c6, targetId: tgt.id });
  check("重复会话合并成功", dataOf(merged).ok === true, errOf(merged));
  const appealRows = dbAll(
    "SELECT conversation_id, appellant, status FROM qa_appeals WHERE reason LIKE '%合并迁入%'");
  check("申诉随质检迁入保留会话",
    appealRows.length === 1
    && appealRows[0].conversation_id === tgt.id
    && appealRows[0].status === "pending",
    JSON.stringify(appealRows));
  const accounts = dataOf(await action("listAccounts", S));
  const acctA1 = (accounts.items ?? accounts.accounts ?? [])
    .find((a) => a.name === "客服甲466" || a.agentName === "客服甲466");
  check("找到客服甲账号", Boolean(acctA1?.id),
    JSON.stringify(accounts).slice(0, 240));
  if (acctA1?.id) {
    await action("updateAccount", { ...S, id: acctA1.id,
      name: "客服甲466新", role: "agent",
      email: "agent1-466@example.com" });
    const renamedRows = dbAll(
      "SELECT appellant FROM qa_appeals WHERE conversation_id = ?",
      tgt.id);
    check("成员改名连带申诉人",
      renamedRows[0]?.appellant === "客服甲466新",
      JSON.stringify(renamedRows));
  }

  // G：CSV 申诉列 + 审计不带理由
  const csvOut = dataOf(await action("exportQualityReportCsv", S));
  check("质检 CSV 含申诉六列与改判行理由",
    (csvOut.csv ?? "").includes("申诉状态,申诉人,申诉理由,裁定人,裁定评语,裁定时间")
    && (csvOut.csv ?? "").split("\r\n")
      .some((l) => l.includes("已改判") && l.includes("电话解决466")),
    (csvOut.csv ?? "").slice(0, 300));
  const audit = dataOf(await action("listAuditLogs", S));
  const auditText = JSON.stringify(audit);
  check("申诉/裁定进操作审计且不带理由评语",
    auditText.includes("质检申诉") && auditText.includes("裁定质检申诉")
    && !auditText.includes("电话解决466理由")
    && !auditText.includes("核对通话记录改判466"),
    auditText.slice(0, 300));
} finally {
  if (proc) proc.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
