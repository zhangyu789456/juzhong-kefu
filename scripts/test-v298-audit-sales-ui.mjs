/* v2.9.8 审计/UI/售卖回归：系统通知未读优先+全部已读全量、
   导入可撤销优先、未匹配/FAQ 待处理优先、上下线截断明示。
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
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};
const appSrc = read("client/src/App.tsx");
check("版本 2.9.8 多处一致", CUR === "2.9.8"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v2.9<em>.8</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("全部已读/清空 bulk 全量+截断明示",
  appSrc.includes("{ bulk: true }")
  && appSrc.includes("markNotificationsRead({ ids: [] })")
  && appSrc.includes("可撤销批次优先显示")
  && appSrc.includes("条上下线记录，仅显示最近"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v298-"));
const port = 29800 + Math.floor(Math.random() * 200);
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

let oldUnreadId = 0, undoableId = 0, pendingUqId = 0, pendingFaqId = 0;
try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR, JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  await stopServer();

  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const agentName = db.query(
    "SELECT agent_name FROM accounts WHERE username = 'admin'").get()?.agent_name ?? "我";
  db.transaction(() => {
    /* 系统通知：1 条更早未读 + 105 条近期已读 */
    const insNotice = db.query(`INSERT INTO system_notices
      (kind, severity, title, body, audience, is_active, created_by, created_at)
      VALUES ('manual', 'critical', ?, '', 'all', 1, '管理员', ?) RETURNING id`);
    for (let i = 0; i < 104; i++) insNotice.get(`未读通知${i}`, now - 9500000 + i);
    oldUnreadId = insNotice.get("更早未读授权提醒", now - 9000000).id;
    const insRead = db.query(`INSERT INTO system_notice_reads
      (notice_id, agent_name, read_at) VALUES (?, ?, ?)`);
    for (let i = 0; i < 105; i++) {
      const id = insNotice.get(`已读通知${i}`, now + i).id;
      insRead.run(id, agentName, now + i);
    }
    /* 未读总数 105 > 窗口 100，全部已读须全量清掉 */
    /* 知识库导入：1 批更早可撤销 + 55 批近期已撤销 */
    const insImp = db.query(`INSERT INTO knowledge_imports
      (file_name, total_entries, imported_count, skipped_count,
       overwritten_count, operator, detail_saved, undone_at, created_at)
      VALUES (?, 1, 1, 0, 0, '管理员', 1, ?, ?) RETURNING id`);
    undoableId = insImp.get("可撤销批次.txt", null, now - 9000000).id;
    for (let i = 0; i < 55; i++) insImp.get(`已撤销${i}.txt`, now + i, now + i);
    /* 未匹配：1 条低频待处理 + 205 条高频已解决 */
    const insUq = db.query(`INSERT INTO unmatched_questions
      (question, normalized, reason, status, count, first_at, last_at, created_at, updated_at)
      VALUES (?, ?, 'no_match', ?, ?, ?, ?, ?, ?) RETURNING id`);
    pendingUqId = insUq.get("待处理问题", "待处理问题", "pending", 1,
      now - 9000000, now - 9000000, now - 9000000, now - 9000000).id;
    for (let i = 0; i < 205; i++) {
      insUq.get(`已解决问题${i}`, `已解决问题${i}`, "resolved", 99, now, now + i, now, now);
    }
    /* FAQ 候选：1 条低频待审核 + 205 条高频已通过 */
    const insFaq = db.query(`INSERT INTO faq_candidates
      (question, normalized, answer, status, occurrences, created_at, updated_at)
      VALUES (?, ?, '答', ?, ?, ?, ?) RETURNING id`);
    pendingFaqId = insFaq.get("待审核候选", "待审核候选", "pending", 1,
      now - 9000000, now - 9000000).id;
    for (let i = 0; i < 205; i++) {
      insFaq.get(`已通过候选${i}`, `已通过候选${i}`, "approved", 99, now, now + i);
    }
    /* 上下线记录 105 条 */
    const insPe = db.query(`INSERT INTO presence_events
      (agent_name, presence, source, created_at) VALUES (?, 'online', 'manual', ?)`);
    for (let i = 0; i < 105; i++) insPe.run(agentName, now + i);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const notices = dataOf(await action("listSystemNotices", { sessionToken: admin2 }));
  check("系统通知未读优先入窗",
    notices.items?.some((n) => n.id === oldUnreadId && !n.isRead)
    && notices.items?.[0]?.isRead === false
    && notices.unreadCount >= 105 && notices.truncated === true,
    JSON.stringify({ n: notices.items?.length, unread: notices.unreadCount }));

  const marked = dataOf(await action("markSystemNoticesRead",
    { sessionToken: admin2, ids: [] }));
  const after = dataOf(await action("listSystemNotices", { sessionToken: admin2 }));
  check("全部已读全量清掉窗口外未读",
    marked.readCount >= 105 && after.unreadCount === 0,
    JSON.stringify({ marked, unread: after.unreadCount }));

  const imports = dataOf(await action("listKnowledgeImports", { sessionToken: admin2 }));
  check("导入记录可撤销优先入窗",
    imports.items?.[0]?.id === undoableId && imports.items?.[0]?.canUndo === true
    && imports.total === 56 && imports.truncated === true,
    JSON.stringify({ first: imports.items?.[0]?.id, total: imports.total }));

  const uq = dataOf(await action("listUnmatchedQuestions",
    { sessionToken: admin2, status: "all" }));
  check("未匹配全部状态待处理优先",
    uq.items?.[0]?.id === pendingUqId && uq.total === 206 && uq.truncated === true,
    JSON.stringify({ first: uq.items?.[0]?.id, total: uq.total }));

  const faq = dataOf(await action("listFaqCandidates",
    { sessionToken: admin2, status: "all" }));
  check("FAQ 全部状态待审核优先",
    faq.items?.[0]?.id === pendingFaqId && faq.total === 206 && faq.truncated === true,
    JSON.stringify({ first: faq.items?.[0]?.id, total: faq.total }));

  const presence = dataOf(await action("listPresenceEvents",
    { sessionToken: admin2, agentName: "", limit: 100 }));
  check("上下线记录截断明示",
    presence.total >= 105 && presence.truncated === true
    && presence.limit === 100 && presence.items?.length === 100,
    JSON.stringify({ total: presence.total, n: presence.items?.length }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.9.8 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
