/* v3.3.9 审计/UI/售卖回归：演示清除删除连带与已删条目保存
   不假成功（此前 clearDemo 只删演示对话+消息，内部备注/
   @通知/待接手转接/质检/日志成孤儿，demoSummary 报 0 却
   清不干净；saveKnowledge/savePhrase 传已删 id 更新空转
   仍报成功。现连带清理与保留策略同口径、含转账/通话的
   演示对话保账明示、已删保存明确报错）。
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
const actSrc = read("server/src/actions.ts");
check("版本 3.3.9 多处一致", CUR === "3.3.9"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.3<em>.9</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.3.9）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("删除连带接线（clearDemo 关联表/保账/前端明示/已删保存）",
  actSrc.includes("skippedConversations")
  && actSrc.includes("delete(schema.internalNotes)")
  && actSrc.includes("delete(schema.transferRecords)")
  && actSrc.includes("delete(schema.agentNotifications)")
  && actSrc.includes("知识条目不存在或已被删除")
  && actSrc.includes("话术不存在或已被删除")
  && appSrc.includes("已保留保账未清除"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v339-"));
const port = 33900 + Math.floor(Math.random() * 90);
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

  /* 已删条目保存不假成功：新建→正常编辑→删除→再保存报错 */
  const kb = dataOf(await action("saveKnowledge", { ...S,
    question: "问题339", answer: "答案339", category: "通用", enabled: true }));
  check("知识条目新建", kb.id > 0, JSON.stringify(kb));
  const kbEdit = await action("saveKnowledge", { ...S, id: kb.id,
    question: "问题339改", answer: "答案339改", category: "通用", enabled: true });
  check("知识条目正常编辑仍成功", dataOf(kbEdit).id === kb.id, errOf(kbEdit));
  await action("deleteKnowledge", { ...S, id: kb.id });
  const kbGhost = await action("saveKnowledge", { ...S, id: kb.id,
    question: "问题339再改", answer: "答案", category: "通用", enabled: true });
  check("已删知识条目保存报错不假成功",
    errOf(kbGhost).includes("不存在或已被删除"), JSON.stringify(kbGhost.body));
  const kbNever = await action("saveKnowledge", { ...S, id: 999999,
    question: "幽灵问题339", answer: "答案", category: "通用", enabled: true });
  check("不存在知识 id 保存报错", errOf(kbNever).includes("不存在或已被删除"),
    JSON.stringify(kbNever.body));

  const ph = dataOf(await action("savePhrase", { ...S,
    title: "话术339", body: "内容339", category: "通用", scope: "team" }));
  check("话术新建", ph.id > 0, JSON.stringify(ph));
  await action("deletePhrase", { ...S, id: ph.id });
  const phGhost = await action("savePhrase", { ...S, id: ph.id,
    title: "话术339改", body: "内容改", category: "通用", scope: "team" });
  check("已删话术保存报错不假成功",
    errOf(phGhost).includes("不存在或已被删除"), JSON.stringify(phGhost.body));

  /* 演示会话上产生关联记录：备注@同事/转接/关闭质检 */
  await action("loadDemo", S);
  const list = dataOf(await action("listConversations",
    { ...S, bucket: "all", includeDemo: true }));
  const demos = (list.conversations ?? []).filter((c) => c.isDemo);
  check("演示对话载入 5 条", demos.length === 5, JSON.stringify(demos.length));
  const demoA = demos.find((c) => c.status === "waiting") ?? demos[0];
  const demoB = demos.find((c) => c.status === "active") ?? demos[1];
  const demoC = demos.find((c) => c.id !== demoA.id && c.id !== demoB.id);
  const note = dataOf(await action("addInternalNote", { ...S,
    conversationId: demoA.id, body: "演示备注339 @小王 请看" }));
  check("演示会话内部备注+@通知产生", note.id > 0
    && (note.mentions ?? []).includes("小王"), JSON.stringify(note));
  const transfer = dataOf(await action("transferConversation", { ...S,
    conversationId: demoA.id, toAgent: "我", reason: "演示转接339" }));
  check("演示会话待接手转接产生", transfer.record?.status === "pending",
    JSON.stringify(transfer));
  await action("updateConversation", { ...S, id: demoB.id, status: "closed" });

  /* 真实会话对照：清演示不得动真实数据 */
  const real = dataOf(await action("visitorStart",
    { visitorName: "真实客户339", contact: "13800000339", channel: "网站" }));
  await action("addInternalNote", { ...S,
    conversationId: real.id, body: "真实备注339" });

  /* 停服直写其余关联行与保账样本，模拟试用期存量 */
  await stopServer();
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const run = (sqlText, ...params) => db.query(sqlText).run(...params);
  run(`INSERT INTO sensitive_logs (conversation_id, message_id, sender, word, action, operator, created_at)
    VALUES (?, 0, 'visitor', '演示敏感词339', 'flagged', '', ?)`, demoA.id, now);
  run(`INSERT INTO trigger_logs (rule_id, rule_name, conversation_id, event, dedupe_key, matched_conditions, actions, status, created_at)
    VALUES (999, '演示规则339', ?, 'message_received', '', '', '[]', 'success', ?)`, demoA.id, now);
  run(`INSERT INTO qa_samples (conversation_id, rule_id, rule_type, sampled_by, created_at)
    VALUES (?, NULL, 'manual', '我', ?)`, demoA.id, now);
  run(`INSERT INTO conversation_events (conversation_id, type, operator, from_agent, to_agent, detail, created_at)
    VALUES (?, 'accept', '我', '', '我', '演示事件339', ?)`, demoA.id, now);
  run(`INSERT INTO unmatched_questions (question, normalized, reason, status, count, first_at, last_at, last_conversation_id, related_conversation_ids, created_at, updated_at)
    VALUES ('演示未匹配339', '演示未匹配339', 'no_match', 'pending', 1, ?, ?, ?, ?, ?, ?)`,
    now, now, demoA.id, JSON.stringify([demoA.id, real.id]), now, now);
  run(`INSERT INTO faq_candidates (question, normalized, answer, category, source_type, source_conversation_ids, occurrences, status, created_at, updated_at)
    VALUES ('演示候选339', '演示候选339', '答', '通用', 'local_rule', ?, 1, 'pending', ?, ?)`,
    JSON.stringify([demoA.id]), now, now);
  const realTicket = db.query(`INSERT INTO tickets
    (title, description, contact, priority, status, conversation_id, owner, source, is_demo, created_at, updated_at)
    VALUES ('真实工单339', '', '', '普通', '待处理', ?, '', 'manual', 0, ?, ?) RETURNING id`)
    .get(demoA.id, now, now).id;
  /* 保账样本：demoC 含聊天转账，清演示须保留并明示 */
  run(`INSERT INTO chat_transfers (conversation_id, sender_role, sender_name, receiver_name, kind, amount_cents, message, status, created_at)
    VALUES (?, 'agent', '我', '访客', 'transfer', 100, '演示转账339', 'paid', ?)`, demoC.id, now);
  const qualityBefore = db.query(
    "SELECT COUNT(*) AS c FROM ai_quality WHERE conversation_id = ?")
    .get(demoB.id).c;
  db.close();
  check("关闭演示会话产生质检行（清前）", qualityBefore >= 1,
    String(qualityBefore));

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  const S2 = { sessionToken: admin2 };
  const cleared = dataOf(await action("clearDemo", S2));
  check("清演示计数：清 4 条演示对话、保账保留 1 条明示",
    cleared.conversations === 4 && cleared.skippedConversations === 1
    && cleared.tickets === 2 && cleared.knowledge === 5
    && cleared.phrases === 4, JSON.stringify(cleared));
  const summary = dataOf(await action("demoSummary", S2));
  check("清后演示统计只剩保账对话", summary.conversations === 1
    && summary.tickets === 0 && summary.knowledge === 0
    && summary.phrases === 0, JSON.stringify(summary));

  const notesAfter = dataOf(await action("listInternalNotes",
    { ...S2, conversationId: demoA.id }));
  const transfersAfter = dataOf(await action("listTransfers",
    { ...S2, conversationId: demoA.id }));
  check("演示备注/待接手转接孤儿已清",
    notesAfter.total === 0 && transfersAfter.total === 0,
    JSON.stringify({ notesAfter, transfersAfter }));
  const realNotes = dataOf(await action("listInternalNotes",
    { ...S2, conversationId: real.id }));
  check("真实会话备注未受影响", realNotes.total === 1,
    JSON.stringify(realNotes));
  const ticketsAfter = dataOf(await action("listTickets",
    { ...S2, includeDemo: false, search: "真实工单339" }));
  const keptTicket = (ticketsAfter.items ?? []).find((t) => t.id === realTicket);
  check("真实工单保留且解除演示会话关联",
    Boolean(keptTicket) && keptTicket.conversationId == null,
    JSON.stringify(keptTicket));

  await stopServer();
  const db2 = new Database(join(dataDir, "juzhong.db"), { readonly: true });
  const count = (table, col, id) => db2.query(
    `SELECT COUNT(*) AS c FROM ${table} WHERE ${col} = ?`).get(id).c;
  const orphans = {
    sensitive: count("sensitive_logs", "conversation_id", demoA.id),
    trigger: count("trigger_logs", "conversation_id", demoA.id),
    qaSample: count("qa_samples", "conversation_id", demoA.id),
    events: count("conversation_events", "conversation_id", demoA.id),
    notifications: count("agent_notifications", "conversation_id", demoA.id),
    quality: count("ai_quality", "conversation_id", demoB.id),
    demoAConv: count("conversations", "id", demoA.id),
  };
  check("日志/抽检/事件/通知/质检孤儿全清",
    Object.values(orphans).every((n) => n === 0), JSON.stringify(orphans));
  const unmatched = db2.query(
    "SELECT last_conversation_id, related_conversation_ids FROM unmatched_questions WHERE question = '演示未匹配339'").get();
  const faq = db2.query(
    "SELECT source_conversation_ids FROM faq_candidates WHERE question = '演示候选339'").get();
  check("未匹配/FAQ 行保留、已删演示 id 摘除、真实 id 保留",
    unmatched?.last_conversation_id == null
    && JSON.parse(unmatched?.related_conversation_ids ?? "[]").join() === String(real.id)
    && JSON.parse(faq?.source_conversation_ids ?? "[]").length === 0,
    JSON.stringify({ unmatched, faq }));
  const keptConv = count("conversations", "id", demoC.id);
  const keptTransfer = count("chat_transfers", "conversation_id", demoC.id);
  check("保账演示对话与转账记录保留", keptConv === 1 && keptTransfer === 1,
    JSON.stringify({ keptConv, keptTransfer }));
  db2.close();
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.3.9 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
