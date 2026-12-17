/* v2.9.3 审计/UI/售卖回归：过滤后截断修复（筛选下推 SQL/去功能截断）、
   列表截断明示、官网档位口径对齐。登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};
const actionsSrc = read("server/src/actions.ts");
const appSrc = read("client/src/App.tsx");
const site = read("website/index.html");
check("版本多处一致", Boolean(CUR)
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && site.includes(`v${CUR}`) && site.includes(`v${CUR.split(".").slice(0,2).join(".")}<em>.${CUR.split(".")[2]}</em>`)
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actionsSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("功能路径无旧截断（客户聚合/占用/访客/话术查重/售后额度）",
  !actionsSrc.includes(".orderBy(desc(c.updatedAt), desc(c.id)).limit(2000)")
  && !actionsSrc.includes('eq(schema.conversations.status, "active")).orderBy(desc(schema.conversations.updatedAt)).limit(200)')
  && !actionsSrc.includes("visitorSessions.firstSeenAt)).limit(200)")
  && !actionsSrc.includes("eq(schema.phrases.owner, owner))).limit(2000)")
  && !actionsSrc.includes("schema.afterSales.transactionId, args.transactionId)).limit(500)"));
check("列表截断界面明示（内部备注/未匹配/候选/触发器日志）",
  appSrc.includes("更早的备注在此不可见")
  && appSrc.includes("靠后的未匹配问题在此不可见")
  && appSrc.includes("靠后的候选在此不可见")
  && appSrc.includes("更早的日志在此不可见"));
check("官网档位口径与程序一致（摘要/建议/在线更新全档位，质检/客户字段专业版）",
  site.includes("['AI 摘要 / 回复建议',1,1,1]")
  && site.includes("['AI 质检与洞察',0,1,1]")
  && site.includes("['客户自定义字段',0,1,1]")
  && site.includes("['签名在线更新与回滚（维护期内）',1,1,1]")
  && !site.includes("['AI 摘要 / 回复建议 / 质检',0,1,1]"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v293-"));
const port = 29300 + Math.floor(Math.random() * 600);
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
  const conv = dataOf(await action("visitorStart", { visitorName: "截断测试访客" }));
  check("访客建会话", Boolean(conv.id), JSON.stringify(conv).slice(0, 200));

  /* 停服种子：每类都让“其他类记录”占满旧窗口，验证过滤下推后仍查得到 */
  await stopServer();
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const tx = db.transaction(() => {
    const note = db.query(
      "INSERT INTO internal_notes (conversation_id, author, body, mentions, created_at) VALUES (?, 'admin', ?, '', ?)");
    for (let i = 1; i <= 205; i++) note.run(conv.id, `备注${i}`, now + i);
    const log = db.query(
      "INSERT INTO trigger_logs (rule_id, rule_name, conversation_id, event, status, created_at) VALUES (?, ?, ?, 'message_received', 'success', ?)");
    log.run(777, "目标规则", conv.id, now);
    for (let i = 0; i < 501; i++) log.run(999, "其他规则", conv.id, now + i + 1);
    const uq = db.query(
      "INSERT INTO unmatched_questions (question, normalized, status, count, first_at, last_at, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?)");
    uq.run("靠后待处理问题", "靠后待处理问题", "pending", now, now, now, now);
    for (let i = 0; i < 501; i++)
      uq.run(`已解决${i}`, `已解决${i}`, "resolved", now, now + i + 1, now, now);
    const fc = db.query(
      "INSERT INTO faq_candidates (question, normalized, answer, status, occurrences, created_at, updated_at) VALUES (?, ?, '答', ?, 1, ?, ?)");
    fc.run("靠后待审核候选", "靠后待审核候选", "pending", now, now);
    for (let i = 0; i < 501; i++)
      fc.run(`已驳回${i}`, `已驳回${i}`, "rejected", now, now + i + 1);
    const notice = db.query(
      "INSERT INTO system_notices (kind, severity, title, body, audience, is_active, expires_at, created_at) VALUES ('manual', 'info', ?, '', ?, 1, ?, ?)");
    notice.run("全体有效通知", "all", null, now);
    for (let i = 0; i < 101; i++)
      notice.run(`已过期${i}`, "all", now - 1000, now + i + 1);
    // 客户聚合：2001 个较新会话 + 1 个最旧的靠后客户
    const c = db.query(
      "INSERT INTO conversations (visitor_name, contact, status, is_demo, created_at, updated_at) VALUES (?, ?, 'closed', 0, ?, ?)");
    c.run("靠后老客户", "old@example.com", now - 100000, now - 100000);
    for (let i = 0; i < 2001; i++)
      c.run(`新客户${i}`, `new${i}@example.com`, now + i, now + i);
  });
  tx();
  db.close();
  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后管理员登录", Boolean(admin2));

  const notes = dataOf(await action("listInternalNotes",
    { sessionToken: admin2, conversationId: conv.id }));
  check("内部备注回最新 200 条并明示截断",
    notes.total === 205 && notes.truncated === true && notes.limit === 200
    && notes.items?.length === 200
    && notes.items[notes.items.length - 1]?.body === "备注205"
    && notes.items[0]?.body === "备注6",
    JSON.stringify({ t: notes.total, first: notes.items?.[0]?.body, last: notes.items?.at(-1)?.body }));

  const logs = dataOf(await action("listTriggerLogs",
    { sessionToken: admin2, ruleId: 777, limit: 100 }));
  check("触发器日志按规则筛选下推 SQL（不被其他规则占满）",
    logs.total === 1 && logs.items?.length === 1
    && logs.items[0]?.ruleName === "目标规则",
    JSON.stringify(logs).slice(0, 200));

  const unmatched = dataOf(await action("listUnmatchedQuestions",
    { sessionToken: admin2, status: "pending" }));
  check("未匹配问题状态过滤/计数下推 SQL",
    unmatched.counts?.pending === 1 && unmatched.counts?.resolved === 501
    && unmatched.items?.some((x) => x.question === "靠后待处理问题"),
    JSON.stringify(unmatched.counts));

  const candidates = dataOf(await action("listFaqCandidates",
    { sessionToken: admin2, status: "pending" }));
  check("FAQ 候选状态过滤/计数下推 SQL",
    candidates.counts?.pending === 1 && candidates.counts?.rejected === 501
    && candidates.items?.some((x) => x.question === "靠后待审核候选"),
    JSON.stringify(candidates.counts));

  const notices = dataOf(await action("listSystemNotices", { sessionToken: admin2 }));
  check("系统通知过期过滤下推 SQL（有效通知不被过期占满）",
    (notices.items ?? []).some((x) => x.title === "全体有效通知"),
    JSON.stringify((notices.items ?? []).map((x) => x.title)).slice(0, 200));

  const customers = dataOf(await action("listCustomers",
    { sessionToken: admin2, search: "靠后老客户", limit: 10 }));
  check("客户聚合去 2000 截断（靠后老客户可搜索）",
    (customers.items ?? []).some((x) => x.name === "靠后老客户"),
    JSON.stringify(customers).slice(0, 200));
  const profile = dataOf(await action("getCustomerProfile",
    { sessionToken: admin2, customerKey: "contact:old@example.com" }));
  check("靠后老客户画像不再误报不存在",
    profile.customer?.name === "靠后老客户",
    JSON.stringify(profile.customer ?? null).slice(0, 200));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.9.3 审计售卖UI回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
