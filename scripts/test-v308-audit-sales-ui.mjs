/* v3.0.8 审计/UI/售卖回归：质检队列/触发器日志/知识库导入记录/
   AI 额度流水关键词搜索下推服务端 + 设置页接待量精确计数。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.0.8 多处一致", CUR === "3.0.8"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.0<em>.8</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("前端四处搜索传参服务端 + 设置页接待量精确计数",
  appSrc.includes("search: qSearch.trim()")
  && appSrc.includes("search: logSearch.trim()")
  && appSrc.includes("search: importHistorySearch.trim()")
  && appSrc.includes("search: ledgerSearch.trim()")
  && appSrc.includes("seatConvsQ.data?.counts?.activeLoads?.[name]"));


const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v308-"));
const port = 30800 + Math.floor(Math.random() * 90);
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
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return "";
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    return dataOf(await action("login",
      { account, password: "AgentPass456!" })).sessionToken ?? "";
  }
  return first.sessionToken;
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR, JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  await stopServer();

  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  let qaId = 0;
  db.transaction(() => {
    const insC = db.query(`INSERT INTO conversations
      (visitor_name, contact, channel, status, assignee, tags, member_id,
       is_demo, created_at, updated_at)
      VALUES (?, '', '网站', ?, ?, ?, '', ?, ?, ?) RETURNING id`);
    const insQ = db.query(`INSERT INTO ai_quality
      (conversation_id, sensitive_hits, source, sample_rule, sampled_by,
       review_status, reviewer, review_comment, created_at)
      VALUES (?, ?, 'auto', '', '', ?, ?, ?, ?)`);
    // 505 条近期已复核刷满 500 窗口，靠后待复核旧记录在窗口外
    for (let i = 0; i < 505; i++) {
      const id = insC.get(`普通访客${i}`, "closed", "客服乙", "", 0,
        now - 1000 - i, now - 1000 - i).id;
      insQ.run(id, "", "reviewed", "复核员甲", "常规复核", now - 1000 - i);
    }
    qaId = insC.get("靠后质检访客", "closed", "客服甲", "投诉,退款", 0,
      now - 86400000, now - 86400000).id;
    insQ.run(qaId, "辱骂词甲", "pending_review", "", "", now - 86400000);
    const demoId = insC.get("演示质检访客", "closed", "客服甲", "", 1,
      now - 86000000, now - 86000000).id;
    insQ.run(demoId, "", "pending_review", "", "", now - 86000000);
    // 设置页接待量：客服甲 3 条接待中（精确计数口径）
    for (let i = 0; i < 3; i++) {
      insC.get(`接待中访客${i}`, "active", "客服甲", "", 0,
        now - 85000000 - i, now - 85000000 - i);
    }
    const insLog = db.query(`INSERT INTO trigger_logs
      (rule_id, rule_name, conversation_id, event, matched_conditions,
       actions, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    for (let i = 0; i < 105; i++) {
      insLog.run(1, "现存规则", qaId, "message_received", "关键词:物流",
        "[]", "success", now - 1000 - i);
    }
    insLog.run(999, "已删旧规则", qaId, "message_received", "关键词:退款",
      JSON.stringify([{ type: "auto_reply", ok: false, detail: "失败原因XYZ" }]),
      "failed", now - 86400000);
    const insImp = db.query(`INSERT INTO knowledge_imports
      (file_name, total_entries, imported_count, skipped_count,
       overwritten_count, operator, detail_saved, created_at)
      VALUES (?, 1, 1, 0, 0, ?, 1, ?)`);
    for (let i = 0; i < 55; i++) {
      insImp.run(`近期导入${i}.docx`, "王五", now - 1000 - i);
    }
    insImp.run("靠后导入文件.docx", "张三", now - 86400000);
    const insLed = db.query(`INSERT INTO ai_quota_ledger
      (delta, balance_after, kind, feature, pack_code, amount_cents,
       operator, note, ref_key, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (let i = 0; i < 55; i++) {
      insLed.run(-1, 9000 - i, "consume", "reply", "", 0, "", "模型调用扣减",
        "", now - 1000 - i);
    }
    insLed.run(10000, 10000, "grant", "", "pack99", 9900, "李四",
      "额度包发放核账", "grant:PAYREF308", now - 86400000);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const qaAll = dataOf(await action("listQaQueue",
    { sessionToken: admin2, status: "all" }));
  const qaHit = dataOf(await action("listQaQueue",
    { sessionToken: admin2, status: "all", search: "靠后质检" }));
  const qaByWord = dataOf(await action("listQaQueue",
    { sessionToken: admin2, status: "pending_review", search: "辱骂词甲" }));
  const qaDemo = dataOf(await action("listQaQueue",
    { sessionToken: admin2, status: "all", search: "演示质检" }));
  check("质检队列搜索服务端全量（窗口外待复核可定位、演示不计、counts 全局）",
    qaAll.total === 506 && qaAll.truncated === true && qaAll.limit === 500
    && qaHit.total === 1 && qaHit.items?.[0]?.conversationId === qaId
    && qaByWord.total === 1
    && qaDemo.total === 0
    && qaHit.counts?.total === 506 && qaHit.counts?.pending === 1,
    JSON.stringify({ all: qaAll.total, hit: qaHit.total, word: qaByWord.total,
      demo: qaDemo.total, counts: qaHit.counts }));

  const logAll = dataOf(await action("listTriggerLogs",
    { sessionToken: admin2, limit: 100 }));
  const logHit = dataOf(await action("listTriggerLogs",
    { sessionToken: admin2, search: "已删旧规则" }));
  const logDetail = dataOf(await action("listTriggerLogs",
    { sessionToken: admin2, search: "失败原因XYZ" }));
  check("触发器日志搜索（已删规则/失败明细窗口外可定位）",
    logAll.total === 106 && logAll.truncated === true
    && logHit.total === 1 && logHit.items?.[0]?.ruleName === "已删旧规则"
    && logDetail.total === 1,
    JSON.stringify({ all: logAll.total, hit: logHit.total, detail: logDetail.total }));

  const impAll = dataOf(await action("listKnowledgeImports",
    { sessionToken: admin2 }));
  const impHit = dataOf(await action("listKnowledgeImports",
    { sessionToken: admin2, search: "靠后导入" }));
  const impNone = dataOf(await action("listKnowledgeImports",
    { sessionToken: admin2, search: "不存在的文件" }));
  check("导入记录搜索（窗口外可撤销批次可定位、空与无匹配区分）",
    impAll.total === 56 && impAll.grandTotal === 56 && impAll.truncated === true
    && impHit.total === 1 && impHit.items?.[0]?.canUndo === true
    && impHit.items?.[0]?.operator === "张三"
    && impNone.total === 0 && impNone.grandTotal === 56,
    JSON.stringify({ all: impAll.total, hit: impHit.total, none: impNone }));

  const quotaAll = dataOf(await action("getAiQuota", { sessionToken: admin2 }));
  const quotaHit = dataOf(await action("getAiQuota",
    { sessionToken: admin2, search: "PAYREF308" }));
  const quotaNone = dataOf(await action("getAiQuota",
    { sessionToken: admin2, search: "不存在的凭证" }));
  check("AI 额度流水按付款凭证核账（凭证号只匹配不回读）",
    quotaAll.ledgerTotal === 56 && quotaAll.ledgerGrandTotal === 56
    && quotaAll.ledgerTruncated === true
    && quotaHit.ledgerTotal === 1
    && quotaHit.ledger?.[0]?.note === "额度包发放核账"
    && quotaHit.ledger?.[0]?.operator === "李四"
    && !("refKey" in (quotaHit.ledger?.[0] ?? {}))
    && quotaNone.ledgerTotal === 0 && quotaNone.ledgerGrandTotal === 56,
    JSON.stringify({ all: quotaAll.ledgerTotal, hit: quotaHit.ledgerTotal,
      none: quotaNone.ledgerTotal }));

  const list = dataOf(await action("listConversations", { sessionToken: admin2 }));
  check("坐席接待量服务端精确计数（设置页同口径）",
    list.counts?.activeLoads?.["客服甲"] === 3,
    JSON.stringify({ loads: list.counts?.activeLoads }));

  const unauth = await action("listKnowledgeImports", { sessionToken: "" });
  check("未登录拒绝导入记录", unauth.status >= 400,
    JSON.stringify({ status: unauth.status }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.0.8 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
