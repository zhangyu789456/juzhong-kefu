#!/usr/bin/env bun
/**
 * 聚众客服 v1.9.0 回归测试（统计预聚合 / 全文检索 / 备份异地同步）。
 * 用法：先 bun run build，再 bun scripts/test-v190.mjs [--bench]
 * - 造确定性数据（含跨时区边界、演示数据、状态/坐席变更、删除），
 *   用脚本内复刻的 v1.8.0 全表算法与 stats/mySummary 逐项对比；
 * - 全文检索：中文 2 字词/单字/多词 AND/英文前缀/散布误报过滤/
 *   工单/知识库命中与排序/更新删除后索引同步；
 * - 备份异地同步：本地 mock S3（独立验 SigV4 签名）测成功、5xx 重试、
 *   鉴权失败不重试、密钥不进日志/health、配置不完整启动报错；
 * - 旧数据升级：只用 0001–0022 迁移建库造数据，再用 v1.9.0 启动，
 *   验 0023 回填后统计/搜索/登录正常；
 * - --bench：大批量种子下对比旧全表算法与预聚合 stats 的耗时。
 * 全部在临时目录跑，不碰真实 data/。切勿对生产库执行。
 */
import { Database } from "bun:sqlite";
import { createHash, createHmac } from "node:crypto";
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, rmSync, writeFileSync,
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

let portSeq = 32100 + Math.floor(Math.random() * 500);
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
async function loginAdmin(base) {
  const r = await action(base, "login", { account: "admin", password: "admin123456" });
  if (!r.ok) throw new Error(`管理员登录失败: ${r.message}`);
  await action(base, "changeAccountPassword", {
    sessionToken: r.sessionToken, currentPassword: "admin123456",
    newPassword: "admin-pass-190", confirmPassword: "admin-pass-190",
  });
  return r.sessionToken;
}

/* ---------- v1.8.0 旧算法复刻（无拉取上限，种子量在旧上限内） ---------- */
function oldStats(db, { range, timeZone, role, agentName, memberLevels, memberLevelNames }) {
  const dayFmt = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const dayKey = (ms) => {
    const parts = dayFmt.formatToParts(new Date(ms));
    const get = (t) => Number(parts.find((x) => x.type === t)?.value ?? 0);
    return Date.UTC(get("year"), get("month") - 1, get("day"));
  };
  const todayKey = dayKey(Date.now());
  const DAY = 86400000;
  const rangeDays = range === "7d" ? 7 : range === "30d" ? 30 : null;
  const rangeStartKey = rangeDays == null ? null : todayKey - (rangeDays - 1) * DAY;
  const prevStartKey = rangeStartKey == null ? null : rangeStartKey - rangeDays * DAY;
  const inRange = (ms) => rangeStartKey == null || dayKey(ms) >= rangeStartKey;
  const inPrev = (ms) => prevStartKey != null && dayKey(ms) >= prevStartKey && dayKey(ms) < rangeStartKey;
  const allConvs = db.query("SELECT * FROM conversations").all();
  const realConvs = allConvs.filter((c) => c.is_demo !== 1
    && (role === "admin" || c.assignee === agentName));
  const convs = realConvs.filter((c) => inRange(c.created_at));
  const prevConvs = prevStartKey == null ? null : realConvs.filter((c) => inPrev(c.created_at));
  /* v3.7.0：AI 独立解决率是团队口径，不随客服作用域缩放 */
  const teamRealConvs = allConvs.filter((c) => c.is_demo !== 1);
  const teamConvs = teamRealConvs.filter((c) => inRange(c.created_at));
  const teamPrevConvs = prevStartKey == null ? null
    : teamRealConvs.filter((c) => inPrev(c.created_at));
  const allMsgs = db.query(
    "SELECT id, conversation_id, sender, created_at FROM messages ORDER BY id").all();
  const realTickets = db.query("SELECT * FROM tickets").all()
    .filter((t) => t.is_demo !== 1 && (role === "admin" || t.owner === agentName));
  const tix = realTickets.filter((t) => inRange(t.created_at));
  const prevTix = prevStartKey == null ? null : realTickets.filter((t) => inPrev(t.created_at));
  const computePeriod = (periodConvs, periodTickets, teamPeriodConvs) => {
    const ids = new Set(periodConvs.map((c) => c.id));
    const periodMsgs = allMsgs.filter((m) => ids.has(m.conversation_id));
    const periodClosed = periodConvs.filter((c) => c.status === "closed");
    const rated = periodConvs.filter((c) => c.satisfaction != null);
    const firstVisitorAt = new Map(), firstReplyAt = new Map(), agentReplied = new Set();
    for (const m of periodMsgs) {
      if (m.sender === "visitor") {
        if (!firstVisitorAt.has(m.conversation_id)) firstVisitorAt.set(m.conversation_id, m.created_at);
      } else if (m.sender === "ai" || m.sender === "agent") {
        if (m.sender === "agent") agentReplied.add(m.conversation_id);
        if (firstVisitorAt.has(m.conversation_id) && !firstReplyAt.has(m.conversation_id)) {
          firstReplyAt.set(m.conversation_id, m.created_at);
        }
      }
    }
    const responseSeconds = [];
    for (const [convId, replyAt] of firstReplyAt) {
      const visitorAt = firstVisitorAt.get(convId);
      if (visitorAt != null && replyAt >= visitorAt) responseSeconds.push((replyAt - visitorAt) / 1000);
    }
    const handoff = periodConvs.filter((c) =>
      c.handoff_at != null || c.handoff_reason !== "" || c.assignee !== ""
      || agentReplied.has(c.id)).length;
    /* v3.7.0：AI 独立解决只算已结束、无接待人、从未转人工/
       无客服回复（旧复刻只认无接待人，直转人工也算独立解决），
       且按团队全部已结束算分母（普通客服不再恒 0%） */
    const teamAgentReplied = new Set(allMsgs
      .filter((m) => m.sender === "agent").map((m) => m.conversation_id));
    const teamClosed = teamPeriodConvs.filter((c) => c.status === "closed");
    const aiClosed = teamClosed.filter((c) => !c.assignee
      && c.handoff_at == null && c.handoff_reason === ""
      && !teamAgentReplied.has(c.id)).length;
    const total = periodConvs.length;
    return {
      total,
      waiting: periodConvs.filter((c) => c.status === "waiting").length,
      bot: periodConvs.filter((c) => c.status === "bot").length,
      active: periodConvs.filter((c) => c.status === "active").length,
      /* v3.7.2：状态分布补已暂停，五状态之和=总量 */
      snoozed: periodConvs.filter((c) => c.status === "snoozed").length,
      closed: periodClosed.length,
      messageTotal: periodMsgs.length,
      avgFirstResponseSeconds: responseSeconds.length
        ? Math.round((responseSeconds.reduce((a, x) => a + x, 0) / responseSeconds.length) * 10) / 10 : null,
      firstResponseCount: responseSeconds.length,
      handoffCount: handoff,
      handoffRate: total ? Math.round((handoff / total) * 1000) / 10 : 0,
      aiResolvedRate: teamClosed.length ? Math.round((aiClosed / teamClosed.length) * 100) : 0,
      aiClosedTotal: teamClosed.length,
      satisfactionAvg: rated.length
        ? Math.round((rated.reduce((a, c) => a + c.satisfaction, 0) / rated.length) * 10) / 10 : 0,
      satisfactionCount: rated.length,
      ticketOpen: periodTickets.filter((t) => t.status === "待处理" || t.status === "处理中").length,
      ticketTotal: periodTickets.length,
    };
  };
  const cur = computePeriod(convs, tix, teamConvs);
  const prev = prevConvs == null ? null
    : computePeriod(prevConvs, prevTix, teamPrevConvs);
  const todayCount = realConvs.filter((c) => dayKey(c.created_at) === todayKey).length;
  const yesterdayCount = realConvs.filter((c) => dayKey(c.created_at) === todayKey - DAY).length;
  const round1 = (x) => Math.round(x * 10) / 10;
  const compare = (current, previous, sample, prevSample) => ({
    current, previous,
    delta: current == null || previous == null ? null : round1(current - previous),
    deltaPct: current == null || previous == null || previous === 0
      ? null : round1(((current - previous) / Math.abs(previous)) * 100),
    sample, prevSample,
  });
  const comparisons = {
    todayCount: compare(todayCount, yesterdayCount, todayCount, yesterdayCount),
    total: compare(cur.total, prev?.total ?? null, cur.total, prev?.total ?? null),
    waiting: compare(cur.waiting, prev?.waiting ?? null, cur.total, prev?.total ?? null),
    bot: compare(cur.bot, prev?.bot ?? null, cur.total, prev?.total ?? null),
    active: compare(cur.active, prev?.active ?? null, cur.total, prev?.total ?? null),
    snoozed: compare(cur.snoozed, prev?.snoozed ?? null, cur.total, prev?.total ?? null),
    closed: compare(cur.closed, prev?.closed ?? null, cur.total, prev?.total ?? null),
    messageTotal: compare(cur.messageTotal, prev?.messageTotal ?? null, cur.total, prev?.total ?? null),
    avgFirstResponseSeconds: compare(cur.avgFirstResponseSeconds,
      prev?.avgFirstResponseSeconds ?? null, cur.firstResponseCount, prev?.firstResponseCount ?? null),
    handoffRate: compare(cur.handoffRate, prev?.handoffRate ?? null, cur.total, prev?.total ?? null),
    aiResolvedRate: compare(cur.aiResolvedRate, prev?.aiResolvedRate ?? null, cur.aiClosedTotal, prev?.aiClosedTotal ?? null),
    satisfactionAvg: compare(
      cur.satisfactionCount ? cur.satisfactionAvg : null,
      prev == null ? null : prev.satisfactionCount ? prev.satisfactionAvg : null,
      cur.satisfactionCount, prev?.satisfactionCount ?? null),
    ticketOpen: compare(cur.ticketOpen, prev?.ticketOpen ?? null, cur.ticketTotal, prev?.ticketTotal ?? null),
  };
  const levelOf = (name) => memberLevels[name] ?? 0;
  const memberConvs = convs.filter((c) => levelOf(c.visitor_name) > 0 || c.member_id).length;
  /* v3.3.4：会员总数/各等级按作用域内到访客户直接计数
     （旧复刻的「到访数−全局会员数」在客服作用域算出负数） */
  const visitedLevels = [...new Set(realConvs.map((c) => c.visitor_name))]
    .map((name) => levelOf(name));
  const memberStats = {
    totalMembers: visitedLevels.filter((lv) => lv > 0).length,
    byLevel: memberLevelNames.map((name, level) => ({
      level, name,
      count: visitedLevels.filter((lv) => lv === level).length,
    })),
    memberConvs,
    memberConvRate: convs.length ? Math.round((memberConvs / convs.length) * 1000) / 10 : 0,
  };
  const channelMap = new Map(), agentMap = new Map();
  for (const c of convs) {
    channelMap.set(c.channel, (channelMap.get(c.channel) ?? 0) + 1);
    if (c.assignee) agentMap.set(c.assignee, (agentMap.get(c.assignee) ?? 0) + 1);
  }
  const trend = [];
  const convDayKeys = convs.map((c) => dayKey(c.created_at));
  const dayLabel = (key) => { const d = new Date(key); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; };
  if (range !== "all") {
    const days = range === "7d" ? 7 : 30;
    for (let i = days - 1; i >= 0; i--) {
      const key = todayKey - i * DAY;
      trend.push({ day: dayLabel(key), count: convDayKeys.filter((k) => k === key).length });
    }
  } else if (convs.length === 0) {
    for (let i = 6; i >= 0; i--) trend.push({ day: dayLabel(todayKey - i * DAY), count: 0 });
  } else {
    const earliestKey = Math.min(...convDayKeys);
    const spanDays = Math.round((todayKey - earliestKey) / DAY) + 1;
    if (spanDays <= 62) {
      for (let i = 0; i < spanDays; i++) {
        const key = earliestKey + i * DAY;
        trend.push({ day: dayLabel(key), count: convDayKeys.filter((k) => k === key).length });
      }
    } else if (spanDays <= 366) {
      const weeks = Math.ceil(spanDays / 7);
      for (let i = 0; i < weeks; i++) {
        const from = earliestKey + i * 7 * DAY, to = from + 7 * DAY;
        trend.push({ day: dayLabel(from), count: convDayKeys.filter((k) => k >= from && k < to).length });
      }
    } else {
      const first = new Date(earliestKey), last = new Date(todayKey);
      let y = first.getUTCFullYear(), m = first.getUTCMonth();
      while (y < last.getUTCFullYear() || (y === last.getUTCFullYear() && m <= last.getUTCMonth())) {
        const from = Date.UTC(y, m, 1), to = Date.UTC(y, m + 1, 1);
        trend.push({ day: `${y}/${m + 1}`, count: convDayKeys.filter((k) => k >= from && k < to).length });
        m++; if (m > 11) { m = 0; y++; }
      }
    }
  }
  const convIds = new Set(convs.map((c) => c.id));
  const calls = db.query("SELECT * FROM call_sessions").all()
    .filter((c) => convIds.has(c.conversation_id) && inRange(c.created_at));
  const slaState = (t) => {
    const done = t.status === "已解决" || t.status === "已关闭";
    if (done) return t.sla_resolve_due_at && t.updated_at > t.sla_resolve_due_at ? "overdue" : "normal";
    const deadlines = [];
    if (!t.sla_first_response_at && t.sla_first_response_due_at) deadlines.push(t.sla_first_response_due_at);
    if (t.sla_resolve_due_at) deadlines.push(t.sla_resolve_due_at);
    if (!deadlines.length) return "normal";
    return Math.min(...deadlines) <= Date.now() ? "overdue" : "normal";
  };
  const resolved = tix.filter((t) => (t.status === "已解决" || t.status === "已关闭") && t.sla_resolve_due_at);
  const onTime = resolved.filter((t) => t.updated_at <= t.sla_resolve_due_at).length;
  const sortMap = (map) => [...map.entries()].map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  return {
    range, total: cur.total, todayCount, bot: cur.bot, waiting: cur.waiting,
    active: cur.active, snoozed: cur.snoozed, closed: cur.closed, aiResolvedRate: cur.aiResolvedRate,
    satisfactionAvg: cur.satisfactionAvg, satisfactionCount: cur.satisfactionCount,
    avgFirstResponseSeconds: cur.avgFirstResponseSeconds,
    firstResponseCount: cur.firstResponseCount, handoffCount: cur.handoffCount,
    handoffRate: cur.handoffRate, messageTotal: cur.messageTotal, ticketOpen: cur.ticketOpen,
    callsTotal: calls.length,
    /* v3.7.2：已接通只算 accepted+ended，拒接单独计数，
       接通率不再把拒接/响铃算接通 */
    callsConnected: calls.filter((c) => c.status === "accepted" || c.status === "ended").length,
    callsMissed: calls.filter((c) => c.status === "missed").length,
    callsRejected: calls.filter((c) => c.status === "rejected").length,
    slaResolveRate: resolved.length ? Math.round((onTime / resolved.length) * 1000) / 10 : null,
    slaResolvedCount: resolved.length,
    slaOverdueOpen: tix.filter((t) => t.status !== "已解决" && t.status !== "已关闭"
      && slaState(t) === "overdue").length,
    memberStats, byChannel: sortMap(channelMap),
    /* v4.4.7：来源活动归因分布（同范围同作用域、演示与
       已合并不计，活动/来源各前 20+精确余量） */
    utmStats: (() => {
      const rows = convs.filter((c) => !c.merged_into_id);
      const tagged = rows.filter((c) => c.utm_source
        || c.utm_medium || c.utm_campaign).length;
      const top = (col) => {
        const map = new Map();
        for (const c of rows) {
          if (c[col]) map.set(c[col], (map.get(c[col]) ?? 0) + 1);
        }
        const sorted = sortMap(map);
        return { list: sorted.slice(0, 20),
          other: sorted.slice(20).reduce((a, r) => a + r.value, 0) };
      };
      const camps = top("utm_campaign"), srcs = top("utm_source");
      return { tagged, untagged: rows.length - tagged,
        byCampaign: camps.list, bySource: srcs.list,
        otherCampaigns: camps.other, otherSources: srcs.other };
    })(),
    trend, byAgent: sortMap(agentMap),
    comparisons,
  };
}
function oldMySummary(db, { timeZone, role, agentName }) {
  const dayFmt = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const dayKey = (ms) => {
    const parts = dayFmt.formatToParts(new Date(ms));
    const get = (t) => Number(parts.find((x) => x.type === t)?.value ?? 0);
    return Date.UTC(get("year"), get("month") - 1, get("day"));
  };
  const todayKey = dayKey(Date.now());
  const realConvs = db.query("SELECT id, is_demo, assignee FROM conversations").all()
    .filter((c) => c.is_demo !== 1);
  const realIds = new Set(realConvs.map((c) => c.id));
  const assigneeOf = new Map(realConvs.map((c) => [c.id, c.assignee]));
  const ownOnly = role !== "admin";
  const handled = new Set();
  for (const m of db.query("SELECT conversation_id, sender, body, created_at FROM messages").all()) {
    if (!realIds.has(m.conversation_id) || dayKey(m.created_at) !== todayKey) continue;
    if (ownOnly) {
      if ((m.sender === "system" && m.body === `客服 ${agentName} 已接入`)
        || (m.sender === "agent" && assigneeOf.get(m.conversation_id) === agentName)) {
        handled.add(m.conversation_id);
      }
    } else if (m.sender === "agent" || (m.sender === "system" && /^客服 .+ 已接入$/.test(m.body))) {
      handled.add(m.conversation_id);
    }
  }
  const openTickets = db.query("SELECT status, is_demo, owner FROM tickets").all()
    .filter((t) => t.is_demo !== 1 && (t.status === "待处理" || t.status === "处理中") /* v3.3.5 待处理口径 */
      && (!ownOnly || t.owner === agentName || t.owner === "")).length;
  return { todayHandled: handled.size, openTickets };
}

/* ---------- 种子数据 ---------- */
const H = 3600000, D = 86400000;
function seed(db, now) {
  const conv = db.prepare(`INSERT INTO conversations
    (visitor_name, channel, status, assignee, satisfaction, member_id, is_demo,
     handoff_reason, handoff_question, handoff_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`);
  const msg = db.prepare(`INSERT INTO messages (conversation_id, sender, body, created_at)
    VALUES (?, ?, ?, ?)`);
  const addConv = (o, msgs) => {
    const id = conv.get(o.visitor, o.channel ?? "网站", o.status, o.assignee ?? "",
      o.satisfaction ?? null, o.memberId ?? "", o.isDemo ?? 0,
      o.handoffReason ?? "", o.handoffQuestion ?? "", o.handoffAt ?? null,
      o.createdAt, o.createdAt).id;
    for (const [sender, body, at] of msgs) msg.run(id, sender, body, at);
    return id;
  };
  const ids = {};
  ids.c1 = addConv({ visitor: "张三", status: "active", assignee: "小王", satisfaction: 5, memberId: "M100", createdAt: now - H }, [
    ["ai", "您好，有什么可以帮您", now - 70 * 60000],
    ["visitor", "我想退款到银行卡", now - 60 * 60000],
    ["system", "客服 小王 已接入", now - 59.5 * 60000],
    ["agent", "好的，退款3天到账", now - 59 * 60000],
  ]);
  ids.c2 = addConv({ visitor: "李四", channel: "公众号", status: "closed", satisfaction: 4, createdAt: now - 2 * H }, [
    ["visitor", "物流到哪了", now - 2 * H],
    ["ai", "已发货，明天送达", now - 2 * H + 30000],
  ]);
  ids.c3 = addConv({ visitor: "张三", status: "waiting", assignee: "小李", createdAt: now - D,
    handoffReason: "AI 答不上来", handoffQuestion: "怎么开发票", handoffAt: now - D + 120000 }, [
    ["visitor", "怎么开发票", now - D],
    ["ai", "正在为您转人工", now - D + 120000],
  ]);
  ids.c4 = addConv({ visitor: "王五", status: "bot", createdAt: now - 3 * D }, [
    ["visitor", "在吗", now - 3 * D],
  ]);
  ids.c5 = addConv({ visitor: "赵六", status: "closed", assignee: "小王", satisfaction: 3, createdAt: now - 10 * D }, [
    ["visitor", "尺码不合适想换货", now - 10 * D],
    ["agent", "可以换货，请寄回", now - 10 * D + 600000],
    ["visitor", "好的", now - 10 * D + 700000],
  ]);
  ids.c6 = addConv({ visitor: "钱七", status: "snoozed", assignee: "小李", createdAt: now - 40 * D }, [
    ["visitor", "投诉", now - 40 * D],
    ["system", "客服 小李 已接入", now - 40 * D + 60000],
    ["agent", "抱歉给您添麻烦了", now - 40 * D + 120000],
  ]);
  ids.c7 = addConv({ visitor: "孙八", status: "closed", satisfaction: 5, createdAt: now - 400 * D }, [
    ["visitor", "谢谢", now - 400 * D],
    ["ai", "不客气", now - 400 * D + 10000],
  ]);
  ids.c8 = addConv({ visitor: "演示客", status: "active", assignee: "小王", isDemo: 1, createdAt: now - H }, [
    ["visitor", "演示退款问题", now - H],
    ["agent", "演示回复", now - H + 60000],
  ]);
  ids.c9 = addConv({ visitor: "周九", channel: "APP", status: "waiting", createdAt: now - 30 * 60000 }, [
    ["visitor", "退款政策是什么", now - 30 * 60000],
  ]);
  ids.c10 = addConv({ visitor: "吴十", status: "active", assignee: "小王", createdAt: now - 8 * D }, [
    ["visitor", "上周的问题还没解决", now - 8 * D],
    ["agent", "正在跟进", now - 8 * D + 300000],
  ]);
  ids.c11 = addConv({ visitor: "郑十一", status: "closed", assignee: "小李", satisfaction: 2, createdAt: now - 2 * D }, [
    ["visitor", "退货流程和款项说明在哪看", now - 2 * D],
    ["agent", "在帮助中心", now - 2 * D + 180000],
  ]);
  ids.c12 = addConv({ visitor: "待删客", status: "active", assignee: "小王", createdAt: now - H }, [
    ["visitor", "这条会被删除", now - H],
    ["agent", "好的", now - H + 60000],
  ]);
  // 状态/坐席/满意度变更（触发器搬移贡献）+ 删除对话
  db.query("UPDATE conversations SET assignee = '小王', status = 'active', satisfaction = 4 WHERE id = ?").run(ids.c11);
  db.query("DELETE FROM messages WHERE conversation_id = ?").run(ids.c12);
  db.query("DELETE FROM conversations WHERE id = ?").run(ids.c12);

  const ticket = db.prepare(`INSERT INTO tickets
    (title, description, contact, status, conversation_id, owner, is_demo,
     sla_first_response_due_at, sla_resolve_due_at, sla_first_response_at,
     created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`);
  ids.t1 = ticket.get("退款工单处理", "客户要求退款到银行卡", "138", "待处理", ids.c1, "小王", 0,
    now - H, now - 30 * 60000, null, now - 2 * H, now - 2 * H).id;
  ids.t2 = ticket.get("换货工单", "尺码问题", "", "已解决", ids.c5, "小王", 0,
    now - 2 * D, now - D, now - 2 * D + H, now - 2 * D, now - D - H).id;
  ids.t3 = ticket.get("投诉工单", "态度问题", "", "已关闭", ids.c6, "小李", 0,
    now - 10 * D, now - 9 * D, null, now - 10 * D, now - 8 * D).id;
  ids.t4 = ticket.get("发票工单", "开专票", "", "处理中", ids.c3, "", 0,
    now + H, now + D, null, now - H, now - H).id;
  ids.t5 = ticket.get("演示工单", "演示", "", "待处理", null, "小王", 1,
    null, null, null, now - H, now - H).id;
  ids.t6 = ticket.get("上周工单", "跟进", "", "待处理", ids.c10, "小李", 0,
    now - 8 * D + H, now - 7 * D, null, now - 8 * D, now - 8 * D).id;

  const call = db.prepare(`INSERT INTO call_sessions
    (conversation_id, status, created_at) VALUES (?, ?, ?)`);
  call.run(ids.c1, "ended", now - 50 * 60000);
  call.run(ids.c9, "missed", now - 20 * 60000);
  call.run(ids.c5, "missed", now - 10 * D + H);
  call.run(ids.c5, "ended", now - 10 * 60000);
  /* v3.7.2：拒接/响铃不算接通，对照须覆盖 */
  call.run(ids.c1, "rejected", now - 40 * 60000);
  call.run(ids.c9, "ringing", now - 5 * 60000);

  const kb = db.prepare(`INSERT INTO knowledge
    (question, answer, category, enabled, hits, created_at, updated_at)
    VALUES (?, ?, ?, 1, ?, ?, ?) RETURNING id`);
  ids.k1 = kb.get("退款政策", "退款到银行卡需要3个工作日到账", "售后", 9, now - 5 * D, now - 5 * D).id;
  ids.k2 = kb.get("物流查询", "在订单页查看物流进度", "物流", 5, now - 5 * D, now - 5 * D).id;
  ids.k3 = kb.get("How to get a refund", "Refunds go back to your card", "billing", 2, now - 5 * D, now - 5 * D).id;
  return ids;
}

async function phaseFunctional() {
  console.log("== 统计预聚合 + 全文检索 ==");
  const dir = mkdtempSync(join(tmpdir(), "jz190-fn-"));
  const srv = await startServer({ DATA_DIR: dir, BACKUP_ENABLED: "false" });
  try {
    const health = await (await fetch(`${srv.base}/health`, { headers: { "x-health-token": "test-health-token" } })).json();
    check("health 版本 ≥2.0.0 / 迁移 ≥23", health.version >= "2.0.0" && health.db.migrations >= 23,
      JSON.stringify(health.db));
    check("未配置异地同步如实关闭", health.backup.remote.configured === false);
    const admin = await loginAdmin(srv.base);
    await action(srv.base, "createAccount", {
      sessionToken: admin, account: "13800000001", name: "小王",
      role: "agent", password: "agent123456",
    });
    const agentLogin = await action(srv.base, "login",
      { account: "13800000001", password: "agent123456" });
    await action(srv.base, "changeAccountPassword", {
      sessionToken: agentLogin.sessionToken, currentPassword: "agent123456",
      newPassword: "agent-pass-190", confirmPassword: "agent-pass-190",
    });
    const agent = agentLogin.sessionToken;
    await action(srv.base, "setMemberLevel", { sessionToken: admin, name: "张三", level: 2 });
    await action(srv.base, "setMemberLevel", { sessionToken: admin, name: "李四", level: 1 });

    const db = new Database(join(dir, "juzhong.db"));
    const ids = seed(db, Date.now());
    const memberLevels = { "张三": 2, "李四": 1 };
    const memberLevelNames = ["普通", "银卡", "金卡", "钻石卡"];
    for (const range of ["7d", "30d", "all"]) {
      for (const timeZone of ["Asia/Shanghai", "America/New_York", "Asia/Kathmandu"]) {
        const got = await action(srv.base, "stats",
          { sessionToken: admin, range, timeZone });
        eq(`stats 管理员 ${range} ${timeZone} 与旧算法一致`, got,
          oldStats(db, { range, timeZone, role: "admin", agentName: "", memberLevels, memberLevelNames }));
        const gotAgent = await action(srv.base, "stats",
          { sessionToken: agent, range, timeZone });
        eq(`stats 客服小王 ${range} ${timeZone} 与旧算法一致`, gotAgent,
          oldStats(db, { range, timeZone, role: "agent", agentName: "小王", memberLevels, memberLevelNames }));
      }
    }
    for (const timeZone of ["Asia/Shanghai", "America/New_York"]) {
      eq(`mySummary 管理员 ${timeZone}`, await action(srv.base, "mySummary",
        { sessionToken: admin, timeZone }),
        oldMySummary(db, { timeZone, role: "admin", agentName: "" }));
      eq(`mySummary 客服小王 ${timeZone}`, await action(srv.base, "mySummary",
        { sessionToken: agent, timeZone }),
        oldMySummary(db, { timeZone, role: "agent", agentName: "小王" }));
    }

    /* 全文检索 */
    const search = (keyword, extra = {}) =>
      action(srv.base, "searchAll", { sessionToken: admin, keyword, ...extra });
    const refund = await search("退款");
    const kinds = new Set(refund.items.map((i) => i.kind));
    check("搜索「退款」命中消息/工单/知识库三类",
      kinds.has("message") && kinds.has("ticket") && kinds.has("knowledge"),
      JSON.stringify(refund.items.map((i) => [i.kind, i.id])));
    check("搜索「退款」跨会话命中 c1 与 c9",
      refund.items.some((i) => i.conversationId === ids.c1)
      && refund.items.some((i) => i.conversationId === ids.c9));
    check("散布 bigram 误报被过滤（退货流程和款项说明不命中退款）",
      !refund.items.some((i) => i.conversationId === ids.c11));
    check("演示数据命中带 isDemo 标记",
      refund.items.some((i) => i.conversationId === ids.c8 && i.isDemo));
    check("片段含关键词", refund.items.every((i) => i.snippet.includes("退款")
      || i.title.includes("退款")));
    const bank = await search("退款 银行卡");
    check("多词 AND：退款+银行卡命中 c1、不命中只有退款政策的 c9",
      bank.items.some((i) => i.conversationId === ids.c1)
      && !bank.items.some((i) => i.conversationId === ids.c9));
    const single = await search("退");
    check("单字搜索「退」有命中", single.total > 0);
    const en = await search("ref");
    check("英文前缀 ref 命中 refund 知识条目",
      en.items.some((i) => i.kind === "knowledge" && i.id === ids.k3));
    const none = await search("不存在的词组xyzqq");
    check("无命中返回空", none.total === 0 && none.items.length === 0);
    const onlyKb = await search("退款", { kinds: ["knowledge"] });
    check("kinds 过滤只回知识库",
      onlyKb.items.length > 0 && onlyKb.items.every((i) => i.kind === "knowledge"));
    const ranked = await search("退款政策");
    check("标题命中排在前面（知识库退款政策居首或靠前）",
      ranked.items.slice(0, 2).some((i) => i.kind === "knowledge" && i.id === ids.k1),
      JSON.stringify(ranked.items.map((i) => [i.kind, i.title])));
    // 新消息立即可搜（索引队列排空）
    await action(srv.base, "agentSend", {
      sessionToken: agent, conversationId: ids.c1,
      body: "发票已开好，请查收邮箱", agentName: "小王",
    });
    const inv = await search("发票已开好");
    check("新发送消息立即可搜", inv.items.some((i) => i.conversationId === ids.c1));
    // 知识更新/工单删除后索引同步
    await action(srv.base, "saveKnowledge", {
      sessionToken: admin, id: ids.k2, question: "物流查询",
      answer: "在订单页查看包裹轨迹与签收状态", category: "物流", enabled: true,
    });
    const track = await search("包裹轨迹");
    check("知识更新后新内容可搜", track.items.some((i) => i.id === ids.k2));
    const stale = await search("物流进度");
    check("知识更新后旧内容不再命中该条目",
      !stale.items.some((i) => i.kind === "knowledge" && i.id === ids.k2));
    await action(srv.base, "deleteTicket", { sessionToken: admin, id: ids.t1 });
    const afterDel = await search("退款工单处理");
    check("工单删除后不再命中", !afterDel.items.some((i) => i.kind === "ticket" && i.id === ids.t1));
    // 未登录拒绝
    const unauth = await fetch(`${srv.base}/actions`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "searchAll", args: { keyword: "退款" } }),
    });
    check("未登录搜索被拒绝", !unauth.ok);
    db.close();
  } finally {
    await srv.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

/* ---------- mock S3（独立验 SigV4） ---------- */
function startMockS3({ secret, failFirst = 0, alwaysFail = false }) {
  const objects = new Map();
  let puts = 0;
  const server = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    async fetch(req) {
      const url = new URL(req.url);
      if (req.method !== "PUT") return new Response("no", { status: 405 });
      puts++;
      const body = Buffer.from(await req.arrayBuffer());
      // 独立复算签名
      const auth = req.headers.get("authorization") || "";
      const m = auth.match(/Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]+)/);
      if (!m) return new Response("bad auth", { status: 403 });
      const [, , dateStamp, region, signedHeaders, signature] = m;
      const payloadHash = createHash("sha256").update(body).digest("hex");
      if (payloadHash !== req.headers.get("x-amz-content-sha256")) {
        return new Response("hash mismatch", { status: 400 });
      }
      const canonicalHeaders = signedHeaders.split(";")
        .map((h) => `${h}:${h === "host" ? url.host : req.headers.get(h)}\n`).join("");
      const canonicalRequest = ["PUT", url.pathname, "", canonicalHeaders,
        signedHeaders, payloadHash].join("\n");
      const scope = `${dateStamp}/${region}/s3/aws4_request`;
      const stringToSign = ["AWS4-HMAC-SHA256", req.headers.get("x-amz-date"), scope,
        createHash("sha256").update(canonicalRequest).digest("hex")].join("\n");
      const hmac = (k, d) => createHmac("sha256", k).update(d).digest();
      const signingKey = hmac(hmac(hmac(hmac(`AWS4${secret}`, dateStamp), region), "s3"), "aws4_request");
      const expected = createHmac("sha256", signingKey).update(stringToSign).digest("hex");
      if (expected !== signature) return new Response("signature mismatch", { status: 403 });
      if (alwaysFail || puts <= failFirst) {
        return new Response("mock 500", { status: 500 });
      }
      objects.set(url.pathname, body);
      return new Response("", { status: 200, headers: { etag: '"mock-etag"' } });
    },
  });
  return { server, objects, puts: () => puts, endpoint: `http://127.0.0.1:${server.port}` };
}
async function waitHealth(base, pred, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let health;
  while (Date.now() < deadline) {
    health = await (await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } })).json();
    if (pred(health)) return health;
    await Bun.sleep(300);
  }
  return health;
}

async function phaseS3() {
  console.log("== 备份异地同步（mock S3） ==");
  const dir = mkdtempSync(join(tmpdir(), "jz190-s3-"));
  const SECRET = "mock-secret-key-do-not-leak";
  // 先建一份本地备份，模拟已有备份待同步
  mkdirSync(join(dir, "backups"), { recursive: true });
  const seedDb = new Database(join(dir, "backups", "juzhong-20261211-000000.db"));
  seedDb.exec("CREATE TABLE t (x)"); seedDb.close();
  const s3Env = (endpoint, secret = SECRET) => ({
    DATA_DIR: dir, BACKUP_ENABLED: "true", BACKUP_INTERVAL_HOURS: "24",
    BACKUP_S3_ENDPOINT: endpoint, BACKUP_S3_BUCKET: "mybucket",
    BACKUP_S3_ACCESS_KEY_ID: "mock-access-key",
    BACKUP_S3_SECRET_ACCESS_KEY: secret,
    BACKUP_S3_PREFIX: "backups/juzhong/",
    BACKUP_S3_RETRIES: "3", BACKUP_S3_RETRY_DELAY_MS: "100",
  });

  // 1) 前两次 500、第三次成功
  let mock = startMockS3({ secret: SECRET, failFirst: 2 });
  let srv = await startServer(s3Env(mock.endpoint));
  let health = await waitHealth(srv.base, (h) => h.backup.remote.lastUploadAt);
  check("异地同步重试后成功", Boolean(health.backup.remote.lastUploadAt),
    JSON.stringify(health.backup.remote));
  check("重试次数记录为 3", health.backup.remote.attempts === 3);
  check("对象 key 带前缀", health.backup.remote.lastUploadKey
    === "backups/juzhong/juzhong-20261211-000000.db", health.backup.remote.lastUploadKey);
  const stored = [...mock.objects.entries()];
  check("mock 收到对象且路径为 path-style /bucket/prefix/file",
    stored.length === 1 && stored[0][0] === "/mybucket/backups/juzhong/juzhong-20261211-000000.db",
    JSON.stringify(stored.map(([k]) => k)));
  check("上传内容为 SQLite 文件",
    stored[0]?.[1].subarray(0, 15).toString() === "SQLite format 3");
  check("密钥不进 health 与日志",
    !JSON.stringify(health).includes(SECRET) && !srv.log().includes(SECRET));
  await srv.stop(); mock.server.stop(true);

  // 2) 一直 500：重试耗尽、本地备份保留、health 记录失败
  mock = startMockS3({ secret: SECRET, alwaysFail: true });
  srv = await startServer({ ...s3Env(mock.endpoint), BACKUP_S3_RETRIES: "2" });
  health = await waitHealth(srv.base, (h) => h.backup.remote.lastError);
  check("异地同步持续失败记录 lastError",
    health.backup.remote.lastError.includes("HTTP 500"),
    JSON.stringify(health.backup.remote));
  check("失败重试 2 次后停", health.backup.remote.attempts === 2 && mock.puts() === 2);
  check("本地备份不受异地失败影响",
    existsSync(join(dir, "backups", "juzhong-20261211-000000.db"))
    && health.backup.retained >= 1);
  await srv.stop(); mock.server.stop(true);

  // 3) 密钥错误：403 不重试
  mock = startMockS3({ secret: SECRET });
  srv = await startServer(s3Env(mock.endpoint, "wrong-secret"));
  health = await waitHealth(srv.base, (h) => h.backup.remote.lastError);
  check("鉴权失败 403 且不重试",
    health.backup.remote.lastError.includes("HTTP 403")
    && health.backup.remote.attempts === 1 && mock.puts() === 1,
    JSON.stringify(health.backup.remote));
  check("错误密钥不进日志", !srv.log().includes("wrong-secret"));
  await srv.stop(); mock.server.stop(true);

  // 4) 配置不完整：启动报错退出
  const proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
    cwd: ROOT,
    env: { ...process.env, INITIAL_ADMIN_PASSWORD: "admin123456", HEALTH_DETAIL_TOKEN: "test-health-token", PORT: String(++portSeq), DATA_DIR: dir,
      BACKUP_S3_ENDPOINT: "https://s3.example.com" },
    stdout: "pipe", stderr: "pipe",
  });
  const out = await new Response(proc.stdout).text()
    + await new Response(proc.stderr).text();
  const code = await proc.exited;
  check("S3 配置不完整启动报错并指明缺项",
    code === 1 && out.includes("BACKUP_S3_BUCKET"), `code=${code} out=${out.slice(0, 300)}`);
  rmSync(dir, { recursive: true, force: true });
}

async function phaseUpgrade() {
  console.log("== 旧数据升级（0022 → 0023 回填） ==");
  const dir = mkdtempSync(join(tmpdir(), "jz190-up-"));
  const migDir = mkdtempSync(join(tmpdir(), "jz190-mig-"));
  for (const f of readdirSync(join(ROOT, "drizzle")).filter((f) => f.endsWith(".sql"))) {
    // v3.3.3：模拟 0022 旧库只装 0022 及以前——0039 依赖
    // 0023 的统计表，真实升级按序执行无此问题，模拟须同序
    if (f >= "0023") continue;
    copyFileSync(join(ROOT, "drizzle", f), join(migDir, f));
  }
  let srv = await startServer({
    DATA_DIR: dir, MIGRATIONS_DIR: migDir, BACKUP_ENABLED: "false",
  });
  const admin = await loginAdmin(srv.base);
  const db = new Database(join(dir, "juzhong.db"));
  const ids = seed(db, Date.now());
  db.close();
  await srv.stop();
  srv = await startServer({ DATA_DIR: dir, BACKUP_ENABLED: "false" });
  try {
    const health = await (await fetch(`${srv.base}/health`, { headers: { "x-health-token": "test-health-token" } })).json();
    check("升级后迁移 ≥23 / 版本 ≥2.0.0",
      health.db.migrations >= 23 && health.version >= "2.0.0");
    const stats = await action(srv.base, "stats",
      { sessionToken: admin, range: "all", timeZone: "Asia/Shanghai" });
    check("回填后统计总量正确（10 真实对话，演示不计）", stats.total === 10, `total=${stats.total}`);
    check("回填后消息量正确", stats.messageTotal === 22, `msg=${stats.messageTotal}`);
    const found = await action(srv.base, "searchAll",
      { sessionToken: admin, keyword: "退款到银行卡" });
    check("历史消息回填索引后可搜",
      found.items.some((i) => i.conversationId === ids.c1),
      JSON.stringify(found.items.map((i) => [i.kind, i.conversationId])));
    const relogin = await action(srv.base, "login",
      { account: "admin", password: "admin-pass-190" });
    check("升级后原账号可登录", relogin.ok === true);
  } finally {
    await srv.stop();
    rmSync(dir, { recursive: true, force: true });
    rmSync(migDir, { recursive: true, force: true });
  }
}

async function phaseBench() {
  console.log("== 性能对比（旧全表算法 vs 预聚合） ==");
  const dir = mkdtempSync(join(tmpdir(), "jz190-bench-"));
  const srv = await startServer({ DATA_DIR: dir, BACKUP_ENABLED: "false" });
  try {
    const admin = await loginAdmin(srv.base);
    const db = new Database(join(dir, "juzhong.db"));
    const now = Date.now();
    const CONVS = 5000, MSGS = 20;
    db.exec("BEGIN");
    const conv = db.prepare(`INSERT INTO conversations
      (visitor_name, channel, status, assignee, satisfaction, created_at, updated_at)
      VALUES (?, '网站', ?, ?, ?, ?, ?) RETURNING id`);
    const msg = db.prepare(`INSERT INTO messages (conversation_id, sender, body, created_at)
      VALUES (?, ?, ?, ?)`);
    const statuses = ["bot", "waiting", "active", "closed", "snoozed"];
    for (let i = 0; i < CONVS; i++) {
      const created = now - (i % 90) * D - (i % 24) * H;
      const id = conv.get(`访客${i % 800}`, statuses[i % 5],
        i % 3 === 0 ? "" : `客服${i % 10}`, i % 4 === 0 ? 5 : null,
        created, created).id;
      for (let j = 0; j < MSGS; j++) {
        msg.run(id, j % 3 === 0 ? "visitor" : j % 3 === 1 ? "agent" : "ai",
          j === 5 ? "我想退款到银行卡，请处理" : `第${j}条消息内容测试文本`,
          created + j * 60000);
      }
    }
    db.exec("COMMIT");
    console.log(`  种子：${CONVS} 对话 × ${MSGS} 消息 = ${CONVS * MSGS} 条`);
    // 等后台把种子消息的索引队列排空（历史回填速度），再测热查
    let t = performance.now();
    for (;;) {
      const left = db.query("SELECT COUNT(*) AS c FROM search_dirty").get().c;
      if (left === 0) break;
      if (performance.now() - t > 120000) throw new Error(`索引队列未排空，剩 ${left}`);
      await Bun.sleep(500);
    }
    console.log(`  索引回填 ${CONVS * MSGS} 条耗时 ${((performance.now() - t) / 1000).toFixed(1)}s`
      + "（含等待轮询间隔）");

    const median = (xs) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
    const oldTimes = [], newTimes = [];
    for (let i = 0; i < 5; i++) {
      let t = performance.now();
      oldStats(db, { range: "30d", timeZone: "Asia/Shanghai", role: "admin",
        agentName: "", memberLevels: {}, memberLevelNames: ["普通", "银卡", "金卡", "钻石卡"] });
      oldTimes.push(performance.now() - t);
      t = performance.now();
      await action(srv.base, "stats",
        { sessionToken: admin, range: "30d", timeZone: "Asia/Shanghai" });
      newTimes.push(performance.now() - t);
    }
    console.log(`  stats 30d 旧全表算法中位 ${median(oldTimes).toFixed(1)}ms`
      + ` → 预聚合 ${median(newTimes).toFixed(1)}ms（含 HTTP 往返）`);
    // 搜索对比：LIKE 全表扫 vs FTS
    t = performance.now();
    const likeCount = db.query(
      "SELECT COUNT(*) AS c FROM messages WHERE body LIKE '%退款%'").get().c;
    const likeMs = performance.now() - t;
    const ftsTimes = [];
    let found;
    for (let i = 0; i < 5; i++) {
      t = performance.now();
      found = await action(srv.base, "searchAll",
        { sessionToken: admin, keyword: "退款", kinds: ["message"], limit: 20 });
      ftsTimes.push(performance.now() - t);
    }
    console.log(`  搜索「退款」LIKE 全表扫 ${likeMs.toFixed(1)}ms（命中 ${likeCount}，无排序无片段）`
      + ` → FTS 热查中位 ${median(ftsTimes).toFixed(1)}ms（返回 ${found.items.length} 条，bm25 排序）`);
    db.close();
  } finally {
    await srv.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

if (!existsSync(join(ROOT, "server.bundle.mjs"))) {
  console.error("请先 bun run build");
  process.exit(2);
}
await phaseFunctional();
await phaseS3();
await phaseUpgrade();
if (BENCH) await phaseBench();
console.log(`\n结果：${passed} 通过，${failed} 失败`);
process.exit(failed ? 1 : 0);
