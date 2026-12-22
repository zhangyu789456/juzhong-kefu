// v4.8.4 回归：工单解决确认与未解决重开。改前
// 实测（v4.8.3 本地服务）：工单已解决后访客调
// respondTicketResolution（确认/重开）均回 400
// 未知接口，催单被拒「已处理完成无需催单」，
// 工单列表与关联工单进度无确认/重开字段。
// 现确认/重开只经 respondTicketResolution，
// 条件更新认仍已解决。迁移 0096。运行前先 build。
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
check("package.json 版本 4.8.4",
  JSON.parse(read("package.json")).version === "4.8.4");
check("update-core CURRENT_VERSION 4.8.4",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.8.4"'));
const site = read("website/index.html");
check("官网 v4.8.4 与 v4.8<em>.4</em> 且无旧版、含确认重开功能行",
  site.includes("v4.8.4") && site.includes("v4.8<em>.4</em>")
  && !site.includes("4.8.3") && site.includes("工单解决确认与未解决重开"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.8.4、迁移至 0096",
  readme.includes("当前版本：**v4.8.4**")
  && readme.includes("## v4.8.4 发布说明")
  && readme.includes("0096_ticket_resolution_confirm.sql")
  && readme.includes("`drizzle/0001–0096`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.8.4",
  actions.indexOf('version: "4.8.4"') > 0
  && actions.indexOf('version: "4.8.4"')
    < actions.indexOf('version: "4.8.3"'));
check("AGENTS.md v4.8.4 口径行",
  read("AGENTS.md").includes("（v4.8.4）：工单解决确认与未解决重开唯一口径"));
check("唯一口径接线（动作/审计/限流/开放 API）",
  actions.includes("respondTicketResolution: defineAction")
  && actions.includes("reopenedOnly")
  && read("server/src/runner.ts")
    .includes('respondTicketResolution: "访客确认工单解决"')
  && read("server/src/runner.ts")
    .includes('"respondTicketResolution"')
  && read("server/src/runner.ts").includes("reopen_count AS reopenCount"));
check("迁移 0096 双份同名同内容",
  existsSync(join(root, "drizzle/0096_ticket_resolution_confirm.sql"))
  && read("drizzle/0096_ticket_resolution_confirm.sql")
    === read("migrations/0096_ticket_resolution_confirm.sql")
  && read("drizzle/0096_ticket_resolution_confirm.sql")
    .includes("resolution_confirmed_at"));
const app = read("client/src/App.tsx");
check("前端确认入口/重开页签/胶囊",
  app.includes("respondTicketResolution")
  && app.includes("重开工单") && app.includes("reopenedOnly: true")
  && app.includes("客户已确认解决") && app.includes("客户已重开"));
const i18n = read("client/src/i18n.tsx");
check("访客确认文案 8 种语言齐全",
  (i18n.match(/ticketConfirmYes:/g) ?? []).length === 9
  && (i18n.match(/ticketReopened:/g) ?? []).length === 9);
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v484-"));
const dataDir = join(work, "data");
const port = 48460 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 300);
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword,
      confirmPassword: newPassword });
  }
  return l.sessionToken;
}
function dbRun(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { db.query(sql).run(...params); } finally { db.close(); }
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit484!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_PER_MIN: "10000",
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
  check("/health 版本 4.8.4", health?.version === "4.8.4",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit484!",
    "AdminPass484!") };
  await action("createAccount", { ...S,
    account: "agent1-484@example.com", name: "客服甲484",
    role: "agent", password: "Agent1Init484!" });
  await action("createAccount", { ...S,
    account: "agent2-484@example.com", name: "客服乙484",
    role: "agent", password: "Agent2Init484!" });
  const A1 = { sessionToken: await loginAs("agent1-484@example.com",
    "Agent1Init484!", "Agent1Pass484!") };
  const A2 = { sessionToken: await loginAs("agent2-484@example.com",
    "Agent2Init484!", "Agent2Pass484!") };
  const ticketOf = async (id, extra = {}) => {
    const list = dataOf(await action("listTickets", { ...S, ...extra }));
    return { list, item: (list.items ?? []).find((t) => t.id === id) };
  };
  const mkTicket = async (vis, title, ownerTok, ownerName) => {
    const t = dataOf(await action("saveTicket", { ...S,
      title, description: "请处理", contact: "confirm484@example.com",
      priority: "普通", status: "处理中",
      conversationId: vis?.id ?? null, agentName: "" }));
    if (ownerTok) {
      await action("claimTicket",
        { ...ownerTok, id: t.id, agentName: ownerName });
    }
    return t;
  };
  const resolve = (tok, id) => action("updateTicketStatus",
    { ...tok, id, status: "已解决", agentName: "我" });
  const noticesOf = async (tok) =>
    JSON.stringify(dataOf(await action("listNotifications", tok)));

  // A：守卫 + 第 1 次重开（清评价/SLA 解决时刻）
  const vis1 = dataOf(await action("visitorStart",
    { visitorName: "确认访客484甲", contact: "confirm484@example.com" }));
  const a = await mkTicket(vis1, "退款未到账484", A1, "客服甲484");
  await action("setTicketWatcher",
    { ...A2, ticketId: a.id, watching: true });
  const agentConfirm = await action("respondTicketResolution",
    { ...A1, ticketId: a.id, resolved: true, note: "" });
  check("客服只带登录会话不能代确认",
    agentConfirm.status >= 400
    && errOf(agentConfirm).includes("不能代确认"),
    errOf(agentConfirm));
  const wrongTok = await action("respondTicketResolution",
    { ticketId: a.id, visitorToken: "wrong-token-484",
      resolved: true, note: "" });
  check("伪造访客令牌确认拒绝", wrongTok.status >= 400,
    errOf(wrongTok));
  const early = await action("respondTicketResolution",
    { ticketId: a.id, visitorToken: vis1.visitorToken,
      resolved: true, note: "" });
  check("处理中不可确认解决",
    early.status >= 400 && errOf(early).includes("处理完成后再确认"),
    errOf(early));
  await resolve(A1, a.id);
  await action("rateTicket", { ticketId: a.id,
    visitorToken: vis1.visitorToken, score: 2, comment: "没到账484" });
  const reopened1 = dataOf(await action("respondTicketResolution",
    { ticketId: a.id, visitorToken: vis1.visitorToken,
      resolved: false, note: "钱还没到账484" }));
  check("还没解决重开回处理中并累计次数",
    reopened1.ok === true && reopened1.status === "处理中"
    && reopened1.changed === true && reopened1.reopenCount === 1,
    JSON.stringify(reopened1));
  const tA1 = (await ticketOf(a.id)).item;
  check("重开清旧评价与首次解决时刻、留处理记录、不抬优先级",
    tA1?.status === "处理中" && tA1?.reopenCount === 1
    && Boolean(tA1?.lastReopenAt) && tA1?.satisfaction == null
    && tA1?.slaResolvedAt == null && tA1?.priority === "普通"
    && (tA1?.events ?? []).some((e) =>
      e.detail.includes("还没解决") && e.detail.includes("钱还没到账484")),
    JSON.stringify({ s: tA1?.satisfaction, r: tA1?.slaResolvedAt }));
  check("负责人与关注人收重开通知、管理员第 1 次不收",
    (await noticesOf(A1)).includes("还没解决")
    && (await noticesOf(A2)).includes("已重开")
    && !(await noticesOf(S)).includes("重开"),
    (await noticesOf(S)).slice(0, 200));
  const reopenedList = dataOf(await action("listTickets",
    { ...S, reopenedOnly: true }));
  check("重开筛选只出被重开未办结单且计数精确",
    reopenedList.reopenedTotal === 1
    && (reopenedList.items ?? []).some((t) => t.id === a.id),
    JSON.stringify({ total: reopenedList.reopenedTotal }));
  const visDetail = dataOf(await action("getConversation",
    { id: vis1.id, visitorToken: vis1.visitorToken }));
  const linked = (visDetail.conversation?.linkedTickets ?? [])
    .find((x) => x.id === a.id);
  check("访客关联工单带重开次数",
    linked?.reopenCount === 1 && linked?.status === "处理中",
    JSON.stringify(linked));

  // B：第 2 次重开升级管理员；确认关单+幂等+确认后评价
  await resolve(A1, a.id);
  const reopened2 = dataOf(await action("respondTicketResolution",
    { ticketId: a.id, visitorToken: vis1.visitorToken,
      resolved: false, note: "还是没到484" }));
  check("第 2 次重开次数累计",
    reopened2.reopenCount === 2, JSON.stringify(reopened2));
  check("第 2 次重开同时通知管理员升级跟进",
    (await noticesOf(S)).includes("多次反馈未解决"),
    (await noticesOf(S)).slice(0, 200));
  await resolve(A1, a.id);
  const confirmed = dataOf(await action("respondTicketResolution",
    { ticketId: a.id, visitorToken: vis1.visitorToken,
      resolved: true, note: "到账了484" }));
  check("确认解决关单并记确认时刻",
    confirmed.ok === true && confirmed.status === "已关闭"
    && confirmed.changed === true
    && Boolean(confirmed.resolutionConfirmedAt),
    JSON.stringify(confirmed));
  const tA2 = (await ticketOf(a.id)).item;
  const eventCount = (tA2?.events ?? []).length;
  const confirmedAgain = dataOf(await action("respondTicketResolution",
    { ticketId: a.id, visitorToken: vis1.visitorToken,
      resolved: true, note: "" }));
  const tA3 = (await ticketOf(a.id)).item;
  check("重复确认幂等不重复留痕",
    confirmedAgain.ok === true && confirmedAgain.changed === false
    && (tA3?.events ?? []).length === eventCount
    && Boolean(tA3?.resolutionConfirmedAt),
    JSON.stringify(confirmedAgain));
  const reopenClosed = await action("respondTicketResolution",
    { ticketId: a.id, visitorToken: vis1.visitorToken,
      resolved: false, note: "又坏了484" });
  check("已确认关单不可再重开",
    reopenClosed.status >= 400
    && errOf(reopenClosed).includes("已关闭"),
    errOf(reopenClosed));
  const rated = dataOf(await action("rateTicket",
    { ticketId: a.id, visitorToken: vis1.visitorToken,
      score: 5, comment: "解决了484" }));
  check("确认关单后可重新评价（旧评价已随重开清空）",
    rated.ok === true && rated.score === 5, JSON.stringify(rated));
  check("负责人收确认解决通知",
    (await noticesOf(A1)).includes("已确认工单解决")
    || (await noticesOf(A1)).includes("确认"),
    (await noticesOf(A1)).slice(0, 200));

  // C：未认领重开回待处理通知管理员；未关联/拉黑/敏感词
  const vis2 = dataOf(await action("visitorStart",
    { visitorName: "确认访客484乙", contact: "confirm2-484@example.com" }));
  const b = await mkTicket(vis2, "未认领工单484", null, "");
  await resolve(S, b.id);
  const reopenedB = dataOf(await action("respondTicketResolution",
    { ticketId: b.id, visitorToken: vis2.visitorToken,
      resolved: false, note: "" }));
  check("未认领工单重开回待处理进公共池",
    reopenedB.status === "待处理" && reopenedB.reopenCount === 1,
    JSON.stringify(reopenedB));
  const unlinked = await mkTicket(null, "电话工单484", A1, "客服甲484");
  await resolve(A1, unlinked.id);
  const unlinkedResp = await action("respondTicketResolution",
    { ticketId: unlinked.id, visitorToken: vis1.visitorToken,
      resolved: true, note: "" });
  check("未关联会话工单不可在线确认",
    unlinkedResp.status >= 400
    && errOf(unlinkedResp).includes("没有关联会话"),
    errOf(unlinkedResp));
  const vis3 = dataOf(await action("visitorStart",
    { visitorName: "确认访客484丙", contact: "block484@example.com" }));
  const c = await mkTicket(vis3, "拉黑工单484", A1, "客服甲484");
  await resolve(A1, c.id);
  await action("blockVisitor", { ...S, conversationId: vis3.id,
    reason: "确认回归拉黑484", days: 1 });
  const blocked = await action("respondTicketResolution",
    { ticketId: c.id, visitorToken: vis3.visitorToken,
      resolved: false, note: "骚扰484" });
  check("被拉黑访客不能重开工单", blocked.status >= 400,
    errOf(blocked));
  const blocklist = dataOf(await action("listBlocklist", S));
  for (const item of blocklist.items ?? []) {
    await action("unblockVisitor", { ...S, id: item.id });
  }
  await action("saveSensitiveWord",
    { ...S, word: "禁词484", category: "违规" });
  const patchSettings = async (fn) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    fn(settings);
    return action("saveSettings", { ...S, settings });
  };
  await patchSettings((s) => { s.sensitiveMode = "mask"; });
  const masked = dataOf(await action("respondTicketResolution",
    { ticketId: c.id, visitorToken: vis3.visitorToken,
      resolved: false, note: "禁词484还没修好" }));
  const tC = (await ticketOf(c.id)).item;
  check("打码模式重开说明打码落处理记录",
    masked.ok === true && masked.reopenCount === 1
    && (tC?.events ?? []).some((e) =>
      e.detail.includes("还没解决") && e.detail.includes("***")
      && !e.detail.includes("禁词484")),
    JSON.stringify((tC?.events ?? []).map((e) => e.detail)));
  await patchSettings((s) => { s.sensitiveMode = "confirm"; });

  // D：前置单被重开通知后置单负责人并留记录
  const vis4 = dataOf(await action("visitorStart",
    { visitorName: "确认访客484丁", contact: "dep484@example.com" }));
  const pre = await mkTicket(vis4, "先修设备484", A1, "客服甲484");
  const post = await mkTicket(vis4, "再发补偿484", A2, "客服乙484");
  await action("setTicketDependency",
    { ...A2, ticketId: post.id, dependsOnTicketId: pre.id,
      blocked: true });
  await resolve(A1, pre.id);
  await resolve(A2, post.id);
  const reopenedPre = dataOf(await action("respondTicketResolution",
    { ticketId: pre.id, visitorToken: vis4.visitorToken,
      resolved: false, note: "设备又坏了484" }));
  const tPost = (await ticketOf(post.id)).item;
  check("前置单被重开后置单留复核记录、负责人收通知",
    reopenedPre.ok === true
    && (tPost?.events ?? []).some((e) =>
      e.detail.includes("前置工单") && e.detail.includes("复核"))
    && (await noticesOf(A2)).includes("前置工单被客户重开"),
    JSON.stringify((tPost?.events ?? []).map((e) => e.detail)));

  // E：合并重开次数相加、已合并不可确认
  const vis5 = dataOf(await action("visitorStart",
    { visitorName: "确认访客484戊", contact: "merge484@example.com" }));
  const keep = await mkTicket(vis5, "保留工单484", A1, "客服甲484");
  await resolve(A1, keep.id);
  await action("respondTicketResolution",
    { ticketId: keep.id, visitorToken: vis5.visitorToken,
      resolved: false, note: "" });
  const dup = await mkTicket(vis5, "重复工单484", A1, "客服甲484");
  await resolve(A1, dup.id);
  await action("respondTicketResolution",
    { ticketId: dup.id, visitorToken: vis5.visitorToken,
      resolved: false, note: "" });
  const merged = dataOf(await action("mergeTickets",
    { ...S, sourceId: dup.id, targetId: keep.id }));
  const tKeep = (await ticketOf(keep.id)).item;
  check("合并后重开次数相加",
    merged.ok === true && tKeep?.reopenCount === 2,
    JSON.stringify({ merged, c: tKeep?.reopenCount }));
  const mergedResp = await action("respondTicketResolution",
    { ticketId: dup.id, visitorToken: vis5.visitorToken,
      resolved: true, note: "" });
  check("已合并源单不可确认", mergedResp.status >= 400,
    errOf(mergedResp));

  // F：CSV 确认/重开三列+整份导回不重复；开放 API
  const csvOut = dataOf(await action("exportTicketsCsv", S));
  check("工单 CSV 含确认/重开三列与保留单 2 次",
    (csvOut.csv ?? "").includes("确认解决时间,重开次数,最近重开时间")
    && (csvOut.csv ?? "").split("\r\n")
      .some((l) => l.includes("保留工单484") && /,2,20/.test(l)),
    (csvOut.csv ?? "").slice(0, 300));
  const csvIn = dataOf(await action("importTicketsCsv",
    { ...S, csv: csvOut.csv }));
  check("带确认/重开列 CSV 整份导回不重复建单",
    csvIn.imported === 0 && csvIn.invalid === 0,
    JSON.stringify(csvIn));
  const created = dataOf(await action("createApiKey", { ...S,
    name: "确认同步484", scopes: ["tickets:read"],
    expiresInDays: 90 }));
  const openRes = await fetch(`${base}/open-api/v1/tickets?limit=500`,
    { headers: { "x-api-key": created.apiKey ?? "" } });
  const openBody = await openRes.json().catch(() => ({}));
  const openKeep = (openBody.items ?? []).find((t) => t.id === keep.id);
  const openA = (openBody.items ?? []).find((t) => t.id === a.id);
  check("开放 API 工单同步带确认/重开字段",
    openRes.status === 200 && openKeep?.reopenCount === 2
    && Boolean(openKeep?.lastReopenAt)
    && Boolean(openA?.resolutionConfirmedAt),
    JSON.stringify(openKeep).slice(0, 240));

  // G：演示隔离（演示重开不进重开计数、不可确认）
  await action("loadDemo", S);
  const withDemo = dataOf(await action("listTickets",
    { ...S, includeDemo: true }));
  const demoTicket = (withDemo.items ?? []).find((t) => t.isDemo);
  check("演示工单存在", Boolean(demoTicket),
    JSON.stringify(withDemo.items?.length));
  if (demoTicket) {
    dbRun("UPDATE tickets SET reopen_count = 9 WHERE id = ?",
      demoTicket.id);
    const reopenedAfterDemo = dataOf(await action("listTickets",
      { ...S, reopenedOnly: true, includeDemo: false }));
    check("演示工单不进重开计数（真实未办结重开单 4 张）",
      reopenedAfterDemo.reopenedTotal === 4
      && !(reopenedAfterDemo.items ?? [])
        .some((t) => t.id === demoTicket.id),
      JSON.stringify(reopenedAfterDemo.reopenedTotal));
  }

  // H：审计留痕只记编号不记说明
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "respondTicketResolution",
      outcome: "success" }));
  check("确认/重开审计留痕且不带说明原文",
    (audit.items ?? []).length > 0
    && !JSON.stringify(audit.items ?? []).includes("钱还没到账484"),
    JSON.stringify(audit.items).slice(0, 300));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
