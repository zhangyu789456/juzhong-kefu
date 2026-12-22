#!/usr/bin/env bun
/**
 * 聚众客服 v2.0.0 服务端回归（质检/资金预聚合、备份含 blobs、安全加固）。
 * 用法：先 bun run build，再 bun scripts/test-v200.mjs [--bench]
 * - 质检报表/AI 洞察/资金汇总/演示计数：脚本内复刻 v1.9.0 全表算法
 *   与新预聚合逐项对比（含任意起止时间边缘桶、维度变更、删除）；
 * - 安全攻击用例：访客令牌冒充/枚举领取、开放注册、图片伪装、
 *   CSV 公式注入、SSRF 内网地址、SSE 假令牌、转账裸读；
 * - 备份：本地 tar.gz 含 blobs、mock S3 双对象上传、恢复演练
 *   （数据库+blobs 还原后登录与头像可读）、密钥不进日志/health；
 * - 旧数据升级：只用 0001–0023 迁移建库造数据，再用新版启动验回填；
 * - --bench：大批量种子下旧全表算法 vs 预聚合耗时。
 * 全部在临时目录跑，不碰真实 data/。切勿对生产库执行。
 */
import { Database } from "bun:sqlite";
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, rmSync, statSync, utimesSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BENCH = process.argv.includes("--bench");
let passed = 0, failed = 0;
function check(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}
function eq(name, a, b) {
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  check(name, sa === sb, sa === sb ? "" : `\n    新: ${sa}\n    旧: ${sb}`);
}

let portSeq = 33100 + Math.floor(Math.random() * 500);
async function startServer(env = {}) {
  const port = ++portSeq;
  const proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
    cwd: ROOT,
    env: { ...process.env, INITIAL_ADMIN_PASSWORD: "admin123456", HEALTH_DETAIL_TOKEN: "test-health-token", PORT: String(port), HOST: "127.0.0.1", ...env },
    stdout: "pipe", stderr: "pipe",
  });
  let log = "";
  const pump = async (stream) => {
    const reader = stream.getReader();
    const dec = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      log += dec.decode(value);
    }
  };
  void pump(proc.stdout); void pump(proc.stderr);
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20000;
  for (;;) {
    try {
      const r = await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } });
      if (r.ok) break;
    } catch { /* 未起来 */ }
    if (Date.now() > deadline) throw new Error(`服务启动超时\n${log}`);
    await Bun.sleep(200);
  }
  return {
    base, proc, log: () => log,
    async stop() {
      proc.kill("SIGTERM");
      await Promise.race([proc.exited, Bun.sleep(8000)]);
      try { proc.kill("SIGKILL"); } catch { /* 已退出 */ }
    },
  };
}
async function action(base, name, args = {}) {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  const body = await r.json();
  if (!r.ok) throw new Error(`${name} 失败: ${body.error}`);
  return body.data;
}
async function actionFails(base, name, args = {}) {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  const body = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, error: body.error ?? "" };
}
async function loginAdmin(base, password = "admin-pass-200") {
  const r = await action(base, "login", { account: "admin", password: "admin123456" });
  if (!r.ok) {
    const r2 = await action(base, "login", { account: "admin", password });
    if (!r2.ok) throw new Error(`管理员登录失败: ${r.message} / ${r2.message}`);
    return r2.sessionToken;
  }
  await action(base, "changeAccountPassword", {
    sessionToken: r.sessionToken, currentPassword: "admin123456",
    newPassword: password, confirmPassword: password,
  });
  return r.sessionToken;
}

/* ---------- v1.9.0 旧算法复刻（无拉取上限） ---------- */
function oldQualityReport(db, { agent = "", group = "", fromMs = null, toMs = null }) {
  const convs = new Map(db.query("SELECT * FROM conversations").all()
    .map((c) => [c.id, c]));
  const sens = new Map();
  for (const l of db.query("SELECT conversation_id FROM sensitive_logs").all()) {
    sens.set(l.conversation_id, (sens.get(l.conversation_id) ?? 0) + 1);
  }
  const rows = db.query("SELECT * FROM ai_quality").all().filter((q) => {
    const c = convs.get(q.conversation_id);
    if (!c || c.is_demo === 1) return false;
    if (agent && c.assignee !== agent) return false;
    if (group && c.routing_group !== group) return false;
    if (fromMs != null && q.created_at < fromMs) return false;
    if (toMs != null && q.created_at > toMs) return false;
    return true;
  });
  const agg = (rs) => {
    const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let scoreSum = 0, scoreCount = 0, resolvedCount = 0, resolvedTotal = 0;
    let sensitiveHitCount = 0;
    for (const q of rs) {
      const s = q.final_score ?? q.quality_score;
      if (s != null && s >= 1 && s <= 5) {
        distribution[s]++; scoreSum += s; scoreCount++;
      }
      const r = q.final_resolved != null ? q.final_resolved === 1
        : q.resolved == null ? null : q.resolved === 1;
      if (r != null) { resolvedTotal++; if (r) resolvedCount++; }
      sensitiveHitCount += sens.get(q.conversation_id) ?? 0;
    }
    return {
      total: rs.length,
      reviewed: rs.filter((q) => q.review_status === "reviewed").length,
      pending: rs.filter((q) => q.review_status === "pending_review").length,
      avgScore: scoreCount ? Math.round((scoreSum / scoreCount) * 10) / 10 : null,
      resolvedRate: resolvedTotal
        ? Math.round((resolvedCount / resolvedTotal) * 1000) / 10 : null,
      resolvedCount, resolvedTotal, sensitiveHitCount, distribution,
    };
  };
  const byKey = (fn) => {
    const map = new Map();
    for (const q of rows) {
      const k = fn(q);
      map.set(k, [...(map.get(k) ?? []), q]);
    }
    return [...map.entries()].map(([name, rs]) => ({ name, ...agg(rs) }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  };
  return {
    overall: agg(rows),
    byAgent: byKey((q) => convs.get(q.conversation_id).assignee || "未指派"),
    byGroup: byKey((q) => convs.get(q.conversation_id).routing_group || "未分组"),
  };
}
function oldFundsSummary(db, { fromMs = null, toMs = null }) {
  const inRange = (ms) => (fromMs == null || ms >= fromMs)
    && (toMs == null || ms <= toMs);
  const group = (rows, keyFn, mapFn) => {
    const map = new Map();
    for (const r of rows.filter((x) => inRange(x.created_at))) {
      const k = keyFn(r);
      const prev = map.get(k) ?? { ...mapFn(r), count: 0, amountCents: 0 };
      prev.count++; prev.amountCents += r.amount_cents;
      map.set(k, prev);
    }
    return [...map.values()].sort((a, b) =>
      JSON.stringify(a).localeCompare(JSON.stringify(b)));
  };
  const tx = db.query("SELECT * FROM transactions").all();
  const after = db.query("SELECT * FROM after_sales").all();
  const ledger = db.query("SELECT * FROM ledger").all();
  const chat = db.query("SELECT * FROM chat_transfers").all();
  const sum = (rows, pred) => rows.filter((r) => inRange(r.created_at) && pred(r))
    .reduce((a, r) => a + r.amount_cents, 0);
  return {
    transactions: group(tx, (r) => r.status, (r) => ({ status: r.status })),
    afterSales: group(after, (r) => `${r.type}|${r.status}`,
      (r) => ({ type: r.type, status: r.status })),
    ledger: group(ledger, (r) => `${r.ref_type}|${r.direction}|${r.status}`,
      (r) => ({ refType: r.ref_type, direction: r.direction, status: r.status })),
    chatTransfers: group(chat, (r) => `${r.kind}|${r.status}`,
      (r) => ({ kind: r.kind, status: r.status })),
    totals: {
      transactionCount: tx.filter((r) => inRange(r.created_at)).length,
      transactionAmountCents: sum(tx, () => true),
      afterSaleCompletedCents: sum(after, (r) => r.status === "completed"),
      ledgerInCompletedCents: sum(ledger,
        (r) => r.direction === "in" && r.status === "completed"),
      ledgerOutCompletedCents: sum(ledger,
        (r) => r.direction === "out" && r.status === "completed"),
      chatTransferPaidCents: sum(chat, (r) => r.status === "paid"),
    },
  };
}
function sortFunds(x) {
  const byJson = (a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b));
  return {
    transactions: [...x.transactions].sort(byJson),
    afterSales: [...x.afterSales].sort(byJson),
    ledger: [...x.ledger].sort(byJson),
    chatTransfers: [...x.chatTransfers].sort(byJson),
    totals: x.totals,
  };
}

/* ---------- 种子 ---------- */
function seed(db, now) {
  const H = 3600000, D = 86400000;
  const conv = db.prepare(`INSERT INTO conversations
    (visitor_name, channel, status, assignee, routing_group, is_demo,
     handoff_question, handoff_reason, created_at, updated_at)
    VALUES (?, '网站', 'closed', ?, ?, ?, ?, ?, ?, ?) RETURNING id`);
  const quality = db.prepare(`INSERT INTO ai_quality
    (conversation_id, resolved, sentiment, quality_score, sensitive_hits,
     source, review_status, final_score, final_resolved, reviewer,
     review_comment, reviewed_at, created_at)
    VALUES (?, ?, ?, ?, '', 'auto', ?, ?, ?, ?, ?, ?, ?)`);
  const sens = db.prepare(`INSERT INTO sensitive_logs
    (conversation_id, message_id, sender, word, action, operator, created_at)
    VALUES (?, 0, 'agent', '违禁词', 'warned', ?, ?)`);
  const ids = {};
  const mk = (key, o) => {
    const id = conv.get(o.visitor, o.assignee ?? "", o.group ?? "",
      o.demo ?? 0, o.hq ?? "", o.hr ?? "", o.at, o.at).id;
    ids[key] = id;
    if (o.q) {
      quality.run(id, o.q.resolved ?? null, o.q.sentiment ?? null,
        o.q.score ?? null, o.q.review ?? "pending_review",
        o.q.finalScore ?? null, o.q.finalResolved ?? null,
        o.q.reviewer ?? "", o.q.comment ?? "",
        o.q.review === "reviewed" ? o.at + 60000 : null, o.q.at ?? o.at);
    }
    for (let i = 0; i < (o.sens ?? 0); i++) sens.run(id, o.assignee ?? "", o.at + i);
    return id;
  };
  mk("c1", { visitor: "张三", assignee: "小王", group: "售后组", at: now - 2 * D,
    q: { resolved: 1, sentiment: "positive", score: 5 }, sens: 2 });
  mk("c2", { visitor: "=2+5公式客", assignee: "小王", group: "售后组", at: now - 2 * D + 7 * 60000 + 12345,
    q: { resolved: 0, sentiment: "negative", score: 2, review: "reviewed",
      finalScore: 3, finalResolved: 1, reviewer: "管理员", comment: "复核上调" },
    sens: 1 });
  mk("c3", { visitor: "李四", assignee: "小李", group: "售前组", at: now - 5 * H,
    q: { resolved: null, sentiment: null, score: null } });
  mk("c4", { visitor: "王五", assignee: "", group: "", at: now - 3 * H,
    hq: "怎么开发票", hr: "AI 答不上来，转人工",
    q: { resolved: 1, sentiment: "neutral", score: 4 } });
  mk("c5", { visitor: "演示客", assignee: "小王", group: "售后组", demo: 1, at: now - H,
    q: { resolved: 1, sentiment: "positive", score: 5 }, sens: 3 });
  mk("c6", { visitor: "赵六", assignee: "小李", group: "售前组", at: now - 40 * 60000,
    hq: " 怎么开发票 ", hr: "AI 答不上来",
    q: { resolved: 0, sentiment: "negative", score: 1, review: "reviewed",
      finalScore: 1, finalResolved: 0, reviewer: "管理员", comment: "确认" } });
  mk("c7", { visitor: "钱七", assignee: "小王", group: "售后组", at: now - 26 * 60000,
    hq: "保修期多久", hr: "AI 答不上来，转人工" });
  // 孤儿质检（对话不存在）：旧口径不计，预聚合也不应计
  quality.run(999999, 1, "positive", 5, "pending_review", null, null, "", "", null, now - H);

  const tx = db.prepare(`INSERT INTO transactions
    (order_no, seller_name, buyer_name, product_name, amount_cents, status, created_at)
    VALUES (?, '卖家', '买家', '商品', ?, ?, ?) RETURNING id`);
  ids.tx1 = tx.get("JZ-T1", 10000, "paid", now - 2 * D).id;
  ids.tx2 = tx.get("JZ-T2", 25050, "refunded", now - 5 * H + 999).id;
  ids.tx3 = tx.get("JZ-T3", 3000, "paid", now - 30 * 60000).id;
  const after = db.prepare(`INSERT INTO after_sales
    (transaction_id, type, amount_cents, reason, status, operator, created_at, updated_at)
    VALUES (?, ?, ?, '原因', ?, '小王', ?, ?) RETURNING id`);
  ids.a1 = after.get(ids.tx1, "refund", 4000, "completed", now - D, now - D).id;
  after.get(ids.tx2, "deduction", 1000, "pending", now - 2 * H, now - 2 * H);
  const ledger = db.prepare(`INSERT INTO ledger
    (ref_type, ref_id, direction, amount_cents, reason, operator, status, created_at)
    VALUES (?, ?, ?, ?, '账本', '系统', ?, ?) RETURNING id`);
  ids.l1 = ledger.get("refund", ids.a1, "out", 4000, "completed", now - D).id;
  ledger.get("transfer", 1, "in", 8800, "pending", now - 3 * H);
  ledger.get("redpacket", 2, "out", 6600, "completed", now - 20 * 60000);
  const chat = db.prepare(`INSERT INTO chat_transfers
    (conversation_id, sender_role, sender_name, receiver_name, kind,
     amount_cents, message, status, created_at)
    VALUES (?, 'visitor', '张三', '小王', ?, ?, '', ?, ?)`);
  chat.run(ids.c1, "transfer", 8800, "pending", now - 3 * H);
  chat.run(ids.c1, "redpacket", 6600, "paid", now - 20 * 60000);

  const kb = db.prepare(`INSERT INTO knowledge
    (question, answer, category, enabled, hits, is_demo, created_at, updated_at)
    VALUES (?, '答', '通用', 1, ?, ?, ?, ?)`);
  kb.run("退款政策", 9, 0, now - D, now - D);
  kb.run("模板问答", 0, 1, now - D, now - D);
  const ph = db.prepare(`INSERT INTO phrases
    (title, body, category, scope, owner, is_demo, created_at)
    VALUES (?, '话术', '通用', 'team', '', ?, ?)`);
  ph.run("模板话术", 1, now - D);
  ph.run("自有话术", 0, now - D);
  const ticket = db.prepare(`INSERT INTO tickets
    (title, status, owner, is_demo, created_at, updated_at)
    VALUES ('演示工单', '待处理', '小王', 1, ?, ?)`);
  ticket.run(now - H, now - H);
  return ids;
}

async function compareAll(base, admin, db, now, label) {
  const H = 3600000, D = 86400000;
  const ranges = [
    {}, { agent: "小王" }, { group: "售前组" },
    { from: new Date(now - 2 * D + 3 * 60000 + 777).toISOString(),
      to: new Date(now - 30 * 60000 - 333).toISOString() },
    { from: new Date(now - 45 * 60000).toISOString() },
    { to: new Date(now - 4 * H + 1234).toISOString() },
  ];
  for (const r of ranges) {
    const got = await action(base, "getQualityReport",
      { sessionToken: admin, ...r });
    eq(`${label} 质检报表 ${JSON.stringify(r)}`, got, oldQualityReport(db, {
      agent: r.agent ?? "", group: r.group ?? "",
      fromMs: r.from ? Date.parse(r.from) : null,
      toMs: r.to ? Date.parse(r.to) : null,
    }));
  }
  for (const r of [{}, {
    from: new Date(now - D + 111).toISOString(),
    to: new Date(now - 15 * 60000).toISOString(),
  }]) {
    const got = await action(base, "getFundsSummary",
      { sessionToken: admin, ...r });
    eq(`${label} 资金汇总 ${JSON.stringify(r)}`, sortFunds(got),
      oldFundsSummary(db, {
        fromMs: r.from ? Date.parse(r.from) : null,
        toMs: r.to ? Date.parse(r.to) : null,
      }));
  }
  const demo = await action(base, "demoSummary", { sessionToken: admin });
  const cnt = (sql) => db.query(sql).get().c;
  eq(`${label} 演示计数`, demo, {
    conversations: cnt("SELECT COUNT(*) c FROM conversations WHERE is_demo=1"),
    tickets: cnt("SELECT COUNT(*) c FROM tickets WHERE is_demo=1"),
    knowledge: cnt("SELECT COUNT(*) c FROM knowledge WHERE is_demo=1"),
    phrases: cnt("SELECT COUNT(*) c FROM phrases WHERE is_demo=1"),
    total: demo.conversations + demo.tickets + demo.knowledge + demo.phrases,
  });
  const queue = await action(base, "listQaQueue", { sessionToken: admin });
  const report = oldQualityReport(db, {});
  eq(`${label} 质检队列计数`, queue.counts, {
    pending: report.overall.pending, reviewed: report.overall.reviewed,
    total: report.overall.total,
    appealsPending: 0, // v4.6.6 申诉待裁定计数（种子无申诉）
  });
  const insights = await action(base, "getAiInsights", { sessionToken: admin });
  // 旧算法：知识缺口按 trim 后问题分组、评分/情绪全表聚合
  const convs = new Map(db.query("SELECT * FROM conversations").all()
    .map((c) => [c.id, c]));
  const gapMap = new Map();
  for (const c of convs.values()) {
    if (c.is_demo === 0 && c.handoff_reason.includes("AI 答不上来")
      && c.handoff_question.trim()) {
      const q = c.handoff_question.trim();
      gapMap.set(q, (gapMap.get(q) ?? 0) + 1);
    }
  }
  const oldGaps = [...gapMap.entries()]
    .map(([question, count]) => ({ question, count }))
    .sort((a, b) => b.count - a.count || a.question.localeCompare(b.question))
    .slice(0, 10);
  eq(`${label} AI洞察知识缺口`, insights.knowledgeGaps, oldGaps);
  const qs = db.query("SELECT * FROM ai_quality").all()
    .filter((q) => convs.get(q.conversation_id)?.is_demo === 0);
  const scored = qs.map((q) => q.final_score ?? q.quality_score)
    .filter((v) => v != null);
  eq(`${label} AI洞察评分/情绪`, {
    qualityCount: insights.qualityCount,
    avgQualityScore: insights.avgQualityScore,
    sentimentDistribution: insights.sentimentDistribution,
  }, {
    qualityCount: scored.length,
    avgQualityScore: scored.length
      ? Math.round((scored.reduce((a, b) => a + b, 0) / scored.length) * 10) / 10 : 0,
    sentimentDistribution: {
      positive: qs.filter((q) => q.sentiment === "positive").length,
      neutral: qs.filter((q) => q.sentiment === "neutral").length,
      negative: qs.filter((q) => q.sentiment === "negative").length,
    },
  });
}

async function phaseFunctional() {
  console.log("== 预聚合口径 + 安全攻击用例 ==");
  const dir = mkdtempSync(join(tmpdir(), "jz200-fn-"));
  const srv = await startServer({
    DATA_DIR: dir, BACKUP_ENABLED: "false", SSE_ENABLED: "true",
  });
  try {
    const health = await (await fetch(`${srv.base}/health`, { headers: { "x-health-token": "test-health-token" } })).json();
    check("health 迁移数 >=25 / 备份 blobs 默认开 / 异地未配置如实关闭",
      health.db.migrations >= 25 && health.backup.blobs.enabled === true
      && health.backup.remote.configured === false,
      JSON.stringify(health.backup));
    const admin = await loginAdmin(srv.base);
    const now = Date.now();
    const db = new Database(join(dir, "juzhong.db"));
    const ids = seed(db, now);
    await compareAll(srv.base, admin, db, now, "种子后");

    // 维度变更/复核/删除后仍一致（触发器搬移）
    db.query("UPDATE conversations SET assignee='小李', routing_group='售前组' WHERE id=?")
      .run(ids.c1);
    db.query("UPDATE conversations SET is_demo=1 WHERE id=?").run(ids.c3);
    db.query("DELETE FROM sensitive_logs WHERE conversation_id=?").run(ids.c2);
    db.query("UPDATE transactions SET status='deducted', amount_cents=12345 WHERE id=?")
      .run(ids.tx3);
    db.query("DELETE FROM ledger WHERE id=?").run(ids.l1);
    await action(srv.base, "reviewQuality", {
      sessionToken: admin, conversationId: ids.c4, agree: false,
      finalScore: 2, finalResolved: false, comment: "复核下调",
    });
    await compareAll(srv.base, admin, db, now, "变更后");
    db.query("DELETE FROM conversations WHERE id=?").run(ids.c6);
    db.query("DELETE FROM ai_quality WHERE conversation_id=?").run(ids.c4);
    const afterDel = await action(srv.base, "getQualityReport",
      { sessionToken: admin });
    eq("删除对话/质检后报表", afterDel, oldQualityReport(db, {}));

    // CSV 公式注入中和
    const csv = await action(srv.base, "exportQualityReportCsv",
      { sessionToken: admin });
    check("CSV 公式注入被中和", csv.csv.includes("\"'=2+5公式客\"")
      && !csv.csv.includes("\"=2+5"), csv.csv.slice(0, 300));
    check("CSV truncated 明示字段", csv.truncated === false);

    /* ---- 访客令牌攻击用例 ---- */
    const start = await action(srv.base, "visitorStart",
      { visitorName: "攻击测试客" });
    const noToken = await actionFails(srv.base, "visitorSend",
      { conversationId: start.id, body: "冒充发言" });
    check("无令牌 visitorSend 被拒", !noToken.ok, JSON.stringify(noToken));
    const wrongToken = await actionFails(srv.base, "visitorSend", {
      conversationId: start.id, body: "冒充发言",
      visitorToken: "f".repeat(64),
    });
    check("错令牌 visitorSend 被拒", !wrongToken.ok);
    const okSend = await action(srv.base, "visitorSend", {
      conversationId: start.id, body: "本人发言",
      visitorToken: start.visitorToken,
    });
    check("本人令牌 visitorSend 成功", Boolean(okSend.status));
    const steal = await actionFails(srv.base, "getVisitorToken",
      { conversationId: start.id });
    check("枚举 conversationId 领取他人令牌被拒", !steal.ok,
      JSON.stringify(steal));
    const rotated = await action(srv.base, "getVisitorToken", {
      conversationId: start.id, visitorToken: start.visitorToken,
    });
    check("出示原令牌可轮换", Boolean(rotated.visitorToken)
      && rotated.visitorToken !== start.visitorToken);
    const oldToken = await actionFails(srv.base, "visitorSend", {
      conversationId: start.id, body: "旧令牌发言",
      visitorToken: start.visitorToken,
    });
    check("轮换后旧令牌失效", !oldToken.ok);
    const bareTransfers = await actionFails(srv.base, "listChatTransfers",
      { conversationId: ids.c1 });
    check("转账记录裸读被拒", !bareTransfers.ok);
    const fakeImg = await actionFails(srv.base, "sendImageMessage", {
      conversationId: start.id, senderRole: "visitor",
      visitorToken: rotated.visitorToken,
      dataBase64: Buffer.from("<html><script>alert(1)</script>").toString("base64"),
      mimeType: "image/png",
    });
    check("伪装 PNG 的 HTML 上传被拒", !fakeImg.ok, JSON.stringify(fakeImg));
    const png1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
    const realImg = await action(srv.base, "sendImageMessage", {
      conversationId: start.id, senderRole: "visitor",
      visitorToken: rotated.visitorToken,
      dataBase64: png1x1, mimeType: "image/png",
    });
    check("真 PNG 上传成功", realImg.ok && realImg.imageUrl.startsWith("/blobs/"));
    const blobRes = await fetch(`${srv.base}${realImg.imageUrl}`);
    check("blobs 下发 CSP sandbox + nosniff",
      blobRes.headers.get("content-security-policy") === "sandbox"
      && blobRes.headers.get("x-content-type-options") === "nosniff"
      && (blobRes.headers.get("content-type") ?? "").includes("image/png"));
    const traversal = await fetch(`${srv.base}/blobs/..%2Fjuzhong.db`);
    check("blobs 路径穿越被拒", traversal.status === 404);

    /* ---- 开放注册默认关 ---- */
    const status = await action(srv.base, "authStatus", {});
    check("authStatus 开放注册默认关", status.allowOpenRegistration === false);
    const reg = await actionFails(srv.base, "register", {
      account: "13900000001", name: "陌生人",
      password: "stranger123", confirmPassword: "stranger123",
    });
    check("陌生人自助注册被拒", !reg.ok && reg.error.includes("未开放"),
      JSON.stringify(reg));
    const settings = (await action(srv.base, "getSettings",
      { sessionToken: admin })).settings;
    await action(srv.base, "saveSettings", {
      sessionToken: admin,
      settings: { ...settings, allowOpenRegistration: true },
    });
    const reg2 = await action(srv.base, "register", {
      account: "13900000001", name: "新成员",
      password: "stranger123", confirmPassword: "stranger123",
    });
    check("管理员开启后可注册", reg2.ok === true, JSON.stringify(reg2));
    const settings2 = (await action(srv.base, "getSettings",
      { sessionToken: admin })).settings;
    await action(srv.base, "saveSettings", {
      sessionToken: admin,
      settings: { ...settings2, allowOpenRegistration: false },
    });

    /* ---- SSRF ---- */
    const tool = (url) => action(srv.base, "testHttpTool", {
      sessionToken: admin,
      tool: {
        id: "t1", name: "测试", description: "", url, method: "GET",
        authType: "none", authValue: "", hasAuth: false, params: [],
        enabled: true,
      },
      args: {},
      customer: {
        customer_id: "", customer_unique_id: "", customer_name: "",
        customer_tel: "", customer_email: "",
      },
    });
    for (const url of [
      "https://127.0.0.1/admin", "https://[::ffff:127.0.0.1]/admin",
      "https://169.254.169.254/latest/meta-data/",
      "https://10.0.0.5/internal", "http://example.com/plain",
    ]) {
      const r = await tool(url);
      check(`SSRF 拦截 ${url}`, r.ok === false, JSON.stringify(r));
    }
    const kbImport = await actionFails(srv.base, "previewKnowledgeImport", {
      sessionToken: admin, source: "url",
      url: "http://169.254.169.254/latest/meta-data/",
    });
    check("知识导入 SSRF 拦截云元数据", !kbImport.ok);

    /* ---- SSE 真鉴权（v2.7.11：长期令牌不进 URL，请求头换一次性票） ---- */
    const sseBad = await fetch(`${srv.base}/events?token=bogus`);
    check("SSE 长期令牌走 query 被拒 401", sseBad.status === 401);
    const sseTicketBad = await fetch(`${srv.base}/events/ticket`, {
      method: "POST", headers: { "x-session-token": "bogus" },
    });
    check("SSE 假令牌换票 401", sseTicketBad.status === 401);
    const sseTicket = await fetch(`${srv.base}/events/ticket`, {
      method: "POST", headers: { "x-session-token": admin },
    });
    const sseTicketBody = await sseTicket.json().catch(() => ({}));
    const sseOk = await fetch(
      `${srv.base}/events?ticket=${encodeURIComponent(sseTicketBody.ticket ?? "")}`);
    check("SSE 真令牌换票订阅 200", sseTicket.status === 200 && sseOk.status === 200);
    await sseOk.body?.cancel();

    /* ---- 限流 XFF 伪造不绕过（同 IP 计数） ---- */
    let limited = false;
    for (let i = 0; i < 70; i++) {
      const r = await fetch(`${srv.base}/actions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": `1.2.3.${i}, 9.9.9.9`,
        },
        body: JSON.stringify({
          action: "login",
          args: { account: "nobody", password: "wrong-password" },
        }),
      });
      if (r.status === 429) { limited = true; break; }
    }
    check("伪造 XFF 首跳不能绕过登录限流（取代理写入的末跳）", limited);
    db.close();
  } finally {
    await srv.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

/* ---------- 备份含 blobs + S3 + 恢复演练 ---------- */
async function phaseBackup() {
  console.log("== 备份含 blobs / S3 双对象 / 恢复演练 ==");
  const dir = mkdtempSync(join(tmpdir(), "jz200-bk-"));
  const SECRET = "mock-secret-do-not-leak-200";
  const objects = new Map();
  const mock = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url);
      if (req.method === "PUT") {
        objects.set(url.pathname, Buffer.from(await req.arrayBuffer()));
        return new Response("", { status: 200 });
      }
      return new Response("no", { status: 404 });
    },
  });
  // 预置头像文件 + 一份过期备份，触发启动备份（15 秒后）
  mkdirSync(join(dir, "blobs", "avatars"), { recursive: true });
  mkdirSync(join(dir, "backups"), { recursive: true });
  const avatarBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
    "base64");
  writeFileSync(join(dir, "blobs", "avatars", "me.png"), avatarBytes);
  writeFileSync(join(dir, "blobs", "avatars", "me.png.meta.json"),
    JSON.stringify({ contentType: "image/png", size: avatarBytes.length }));
  const oldBackup = join(dir, "backups", "juzhong-20200101-000000.db");
  writeFileSync(oldBackup, "old");
  const past = new Date(Date.now() - 3 * 86400000);
  utimesSync(oldBackup, past, past);

  const srv = await startServer({
    DATA_DIR: dir, BACKUP_ENABLED: "true", BACKUP_INTERVAL_HOURS: "24",
    BACKUP_S3_ENDPOINT: `http://127.0.0.1:${mock.port}`,
    BACKUP_S3_BUCKET: "mybucket", BACKUP_S3_ACCESS_KEY_ID: "mock-ak",
    BACKUP_S3_SECRET_ACCESS_KEY: SECRET,
    BACKUP_S3_PREFIX: "backups/juzhong/",
    BACKUP_S3_RETRIES: "2", BACKUP_S3_RETRY_DELAY_MS: "100",
  });
  try {
    const admin = await loginAdmin(srv.base);
    check("备份前登录正常", Boolean(admin));
    // 等启动备份 + 双对象上传完成（最多 40 秒）
    const deadline = Date.now() + 40000;
    let health = null;
    for (;;) {
      health = await (await fetch(`${srv.base}/health`, { headers: { "x-health-token": "test-health-token" } })).json();
      if (health.backup.retained >= 1 && health.backup.blobs.retained >= 1
        && health.backup.remote.lastUploadKey
        && health.backup.remote.blobs.lastUploadKey) break;
      if (Date.now() > deadline) break;
      await Bun.sleep(1000);
    }
    check("本地备份含 blobs tar.gz", health.backup.blobs.retained >= 1
      && Boolean(health.backup.blobs.lastBackupAt),
      JSON.stringify(health.backup));
    check("S3 收到数据库+blobs 两个对象",
      [...objects.keys()].some((k) => k.endsWith(".db"))
      && [...objects.keys()].some((k) => k.endsWith(".tar.gz")),
      JSON.stringify([...objects.keys()]));
    check("health 远程 blobs 状态", Boolean(health.backup.remote.blobs.lastUploadAt)
      && health.backup.remote.blobs.lastError === "");
    check("密钥不进 health/日志",
      !JSON.stringify(health).includes(SECRET)
      && !srv.log().includes(SECRET));
    const tarKey = [...objects.keys()]
      .find((k) => k.endsWith(health.backup.remote.blobs.lastUploadKey));
    const tarBytes = objects.get(tarKey);
    const raw = Buffer.from(Bun.gunzipSync(tarBytes));
    check("tar.gz 内含头像路径与内容",
      raw.includes(Buffer.from("blobs/avatars/me.png"))
      && raw.includes(avatarBytes));
    const dbKey = [...objects.keys()]
      .find((k) => k.endsWith(health.backup.remote.lastUploadKey));
    await srv.stop();

    // 恢复演练：新数据目录 = 异地数据库 + 解开的 blobs
    const dir2 = mkdtempSync(join(tmpdir(), "jz200-restore-"));
    writeFileSync(join(dir2, "juzhong.db"), objects.get(dbKey));
    const tarFile = join(dir2, "blobs.tar.gz");
    writeFileSync(tarFile, tarBytes);
    const untar = Bun.spawnSync(["tar", "-xzf", tarFile, "-C", dir2]);
    check("tar 解包成功", untar.exitCode === 0,
      new TextDecoder().decode(untar.stderr));
    const srv2 = await startServer({ DATA_DIR: dir2, BACKUP_ENABLED: "false" });
    try {
      const h2 = await (await fetch(`${srv2.base}/health`, { headers: { "x-health-token": "test-health-token" } })).json();
      check("恢复后 health 正常", h2.ok === true);
      const admin2 = await loginAdmin(srv2.base);
      check("恢复后可登录（数据不丢）", Boolean(admin2));
      /* v2.5.1 起 /blobs 直链须签名，无签名应 404；恢复完整性改验
         磁盘文件内容一致（旧断言按无签名可读写，已过时） */
      const img = await fetch(`${srv2.base}/blobs/avatars/me.png`);
      const got = readFileSync(join(dir2, "blobs", "avatars", "me.png"));
      check("恢复后头像文件内容一致且无签名直链被拒",
        img.status === 404 && got.equals(avatarBytes));
    } finally {
      await srv2.stop();
      rmSync(dir2, { recursive: true, force: true });
    }
  } finally {
    try { await srv.stop(); } catch { /* 已停 */ }
    mock.stop(true);
    rmSync(dir, { recursive: true, force: true });
  }
}

/* ---------- 旧数据升级（0001–0023 → 新版） ---------- */
async function phaseUpgrade() {
  console.log("== 旧数据升级兼容 ==");
  const dir = mkdtempSync(join(tmpdir(), "jz200-up-"));
  const migDir = mkdtempSync(join(tmpdir(), "jz200-mig-"));
  for (const f of readdirSync(join(ROOT, "drizzle"))
    .filter((f) => f.endsWith(".sql") && f <= "0023_stats_search.sql")) {
    copyFileSync(join(ROOT, "drizzle", f), join(migDir, f));
  }
  let srv = await startServer({
    DATA_DIR: dir, MIGRATIONS_DIR: migDir, BACKUP_ENABLED: "false",
  });
  const now = Date.now();
  try {
    await loginAdmin(srv.base);
    const db = new Database(join(dir, "juzhong.db"));
    seed(db, now);
    db.close();
  } finally { await srv.stop(); }
  srv = await startServer({ DATA_DIR: dir, BACKUP_ENABLED: "false" });
  try {
    const health = await (await fetch(`${srv.base}/health`, { headers: { "x-health-token": "test-health-token" } })).json();
    check("升级后迁移补齐", health.db.migrations >= 25,
      JSON.stringify(health.db));
    const admin = await loginAdmin(srv.base);
    const db = new Database(join(dir, "juzhong.db"));
    await compareAll(srv.base, admin, db, now, "升级回填后");
    const convCount = db.query("SELECT COUNT(*) c FROM conversations").get().c;
    check("升级后对话数据不丢", convCount >= 7, String(convCount));
    db.close();
  } finally {
    await srv.stop();
    rmSync(dir, { recursive: true, force: true });
    rmSync(migDir, { recursive: true, force: true });
  }
}

/* ---------- 性能对比 ---------- */
async function phaseBench() {
  console.log("== 性能对比（旧全表 vs 预聚合） ==");
  const dir = mkdtempSync(join(tmpdir(), "jz200-bench-"));
  const srv = await startServer({ DATA_DIR: dir, BACKUP_ENABLED: "false" });
  try {
    const admin = await loginAdmin(srv.base);
    const db = new Database(join(dir, "juzhong.db"));
    const now = Date.now();
    const N = 20000;
    db.exec("BEGIN");
    const conv = db.prepare(`INSERT INTO conversations
      (visitor_name, channel, status, assignee, routing_group, is_demo,
       handoff_question, handoff_reason, created_at, updated_at)
      VALUES (?, '网站', 'closed', ?, ?, 0, '', '', ?, ?) RETURNING id`);
    const quality = db.prepare(`INSERT INTO ai_quality
      (conversation_id, resolved, sentiment, quality_score, review_status,
       created_at) VALUES (?, ?, ?, ?, ?, ?)`);
    const ledger = db.prepare(`INSERT INTO ledger
      (ref_type, ref_id, direction, amount_cents, reason, operator, status,
       created_at) VALUES (?, ?, ?, ?, '账本', '系统', ?, ?)`);
    for (let i = 0; i < N; i++) {
      const at = now - (i % 90) * 86400000 - (i % 1000) * 60000;
      const id = conv.get(`客${i}`, `客服${i % 20}`, `组${i % 5}`, at, at).id;
      quality.run(id, i % 2, ["positive", "neutral", "negative"][i % 3],
        1 + (i % 5), i % 3 ? "pending_review" : "reviewed", at);
      ledger.run(["transfer", "redpacket", "refund", "deduction"][i % 4],
        i, i % 2 ? "in" : "out", 100 + i % 10000,
        ["pending", "completed", "failed"][i % 3], at);
    }
    db.exec("COMMIT");
    const time = async (label, fn) => {
      let best = Infinity; let r;
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now();
        r = await fn();
        best = Math.min(best, performance.now() - t0);
      }
      console.log(`  ${label}: ${best.toFixed(1)}ms（3 次取最快）`);
      return { r, ms: best };
    };
    // 预热
    await action(srv.base, "getQualityReport", { sessionToken: admin });
    const oldQ = await time(`旧质检报表全表算法（${N} 质检）`,
      () => oldQualityReport(db, {}));
    const newQ = await time("新质检报表预聚合",
      () => action(srv.base, "getQualityReport", { sessionToken: admin }));
    eq("bench 质检口径一致", newQ.r, oldQ.r);
    const oldF = await time(`旧资金汇总全表算法（${N} 账本）`,
      () => oldFundsSummary(db, {}));
    const newF = await time("新资金汇总预聚合",
      () => action(srv.base, "getFundsSummary", { sessionToken: admin }));
    eq("bench 资金口径一致", sortFunds(newF.r), oldF.r);
    console.log(`  种子量: 对话/质检/账本各 ${N}；质检 ${oldQ.ms.toFixed(1)}ms → ${newQ.ms.toFixed(1)}ms；资金 ${oldF.ms.toFixed(1)}ms → ${newF.ms.toFixed(1)}ms`);
    db.close();
  } finally {
    await srv.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

await phaseFunctional();
await phaseBackup();
await phaseUpgrade();
if (BENCH) await phaseBench();
console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed ? 1 : 0);
