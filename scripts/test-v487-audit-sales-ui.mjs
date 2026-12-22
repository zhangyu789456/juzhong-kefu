// v4.8.7 回归：访客隐私同意台账。改前实测
// （v4.8.6 本地服务）：getVisitorConfig 无
// privacyConsent、未同意 visitorStart 直接建会话
// 成功、listVisitorConsents 回 400 未知接口、
// getSettings 无 privacyConsentEnabled。现复检
// 只经 assertPrivacyConsent、落账只经
// recordVisitorConsent、台账只经
// listVisitorConsents/exportVisitorConsentsCsv。
// 迁移 0099。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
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
check("package.json 版本 4.8.7",
  JSON.parse(read("package.json")).version === "4.8.7");
check("update-core CURRENT_VERSION 4.8.7",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.8.7"'));
const site = read("website/index.html");
check("官网 v4.8.7 与 v4.8<em>.7</em> 且无旧版、含隐私同意功能行",
  site.includes("v4.8.7") && site.includes("v4.8<em>.7</em>")
  && !site.includes("4.8.6") && site.includes("访客隐私同意台账"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.8.7、迁移至 0099",
  readme.includes("当前版本：**v4.8.7**")
  && readme.includes("## v4.8.7 发布说明")
  && readme.includes("0099_visitor_privacy_consents.sql")
  && readme.includes("`drizzle/0001–0099`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.8.7",
  actions.indexOf('version: "4.8.7"') > 0
  && actions.indexOf('version: "4.8.7"')
    < actions.indexOf('version: "4.8.6"'));
check("AGENTS.md v4.8.7 口径行",
  read("AGENTS.md").includes("（v4.8.7）：访客隐私同意台账唯一口径"));
check("唯一口径接线（复检/落账/台账/审计/开放 API）",
  actions.includes("assertPrivacyConsent")
  && actions.includes("recordVisitorConsent")
  && actions.includes("listVisitorConsents: defineAction")
  && actions.includes("exportVisitorConsentsCsv: defineAction")
  && read("server/src/runner.ts")
    .includes('exportVisitorConsentsCsv: "导出隐私同意台账"')
  && read("server/src/runner.ts").includes("privacyConsentVersion"));
check("迁移 0099 双份同名同内容",
  existsSync(join(root, "drizzle/0099_visitor_privacy_consents.sql"))
  && read("drizzle/0099_visitor_privacy_consents.sql")
    === read("migrations/0099_visitor_privacy_consents.sql")
  && read("drizzle/0099_visitor_privacy_consents.sql")
    .includes("visitor_consents"));
const app = read("client/src/App.tsx");
check("前端同意勾选/台账/资料区明示",
  app.includes("PrivacyConsentField")
  && app.includes("PrivacyConsentLedger")
  && app.includes("privacyConsent")
  && app.includes("consentAccepted"));
check("访客窗 8 语言同意文案",
  (read("client/src/i18n.tsx").match(/privacyConsentLabel:/g) ?? []).length >= 9);
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v487-"));
const dataDir = join(work, "data");
const port = 48760 + Math.floor(Math.random() * 200);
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

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit487!",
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
  check("/health 版本 4.8.7", health?.version === "4.8.7",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit487!",
    "AdminPass487!") };
  await action("createAccount", { ...S,
    account: "agent487@example.com", name: "客服甲487",
    role: "agent", password: "AgentInit487!" });
  const A1 = { sessionToken: await loginAs("agent487@example.com",
    "AgentInit487!", "AgentPass487!") };
  const detailOf = async (tok, id) =>
    dataOf(await action("getConversation", { ...tok, id }));
  const saveConsent = async (patch) => {
    const cur = dataOf(await action("getSettings", S)).settings;
    return action("saveSettings",
      { ...S, settings: { ...cur, ...patch } });
  };

  // A：默认关闭存量不变、无台账不冒充已同意
  const cfg0 = dataOf(await action("getVisitorConfig", {}));
  check("默认同意门关闭且不下发草稿",
    cfg0.privacyConsent?.required === false
    && cfg0.privacyConsent.version === "",
    JSON.stringify(cfg0.privacyConsent));
  const vis0 = dataOf(await action("visitorStart",
    { visitorName: "存量访客487", contact: "old487@example.com" }));
  const detail0 = await detailOf(S, vis0.id);
  check("关闭时未同意可建会话且详情无同意记录",
    Boolean(vis0.id) && detail0.conversation.privacyConsent === null,
    JSON.stringify(detail0.conversation.privacyConsent));
  const ledger0 = dataOf(await action("listVisitorConsents", S));
  check("关闭时台账为空", ledger0.total === 0,
    JSON.stringify(ledger0));

  // B：保存校验（无版本/无说明链接/坏链接整包拒绝）
  const bad1 = await saveConsent({ privacyConsentEnabled: true,
    privacyConsentVersion: "", privacyConsentText: "说明487",
    privacyConsentUrl: "" });
  check("开启无版本被拒绝", bad1.status >= 400
    && errOf(bad1).includes("隐私说明版本"), errOf(bad1));
  const bad2 = await saveConsent({ privacyConsentEnabled: true,
    privacyConsentVersion: "2026-12-22", privacyConsentText: "",
    privacyConsentUrl: "" });
  check("开启无说明无链接被拒绝", bad2.status >= 400
    && errOf(bad2).includes("至少一项"), errOf(bad2));
  const bad3 = await saveConsent({ privacyConsentEnabled: true,
    privacyConsentVersion: "2026-12-22", privacyConsentText: "",
    privacyConsentUrl: "javascript:alert(1)" });
  check("政策链接非 https 被拒绝", bad3.status >= 400
    && errOf(bad3).includes("https"), errOf(bad3));

  // C：开启后未同意/版本不对拒绝且不落数据，同意落账
  const saved = await saveConsent({ privacyConsentEnabled: true,
    privacyConsentVersion: "2026-12-22",
    privacyConsentText: "我们收集称呼与联系方式用于客服接待487。",
    privacyConsentUrl: "https://example.com/privacy487" });
  check("开启同意门保存成功", saved.status === 200, errOf(saved));
  const cfg1 = dataOf(await action("getVisitorConfig", {}));
  check("访客配置下发当前版本/说明/链接",
    cfg1.privacyConsent?.required === true
    && cfg1.privacyConsent.version === "2026-12-22"
    && cfg1.privacyConsent.text.includes("487")
    && cfg1.privacyConsent.url.includes("privacy487"),
    JSON.stringify(cfg1.privacyConsent));
  const noConsent = await action("visitorStart",
    { visitorName: "未同意访客487", contact: "no487@example.com" });
  check("未勾选同意拒绝建会话", noConsent.status >= 400
    && errOf(noConsent).includes("勾选同意"), errOf(noConsent));
  const wrongVer = await action("visitorStart",
    { visitorName: "旧版访客487", contact: "wrong487@example.com",
      consentAccepted: true, consentVersion: "2025-01-01" });
  check("同意版本不一致拒绝并提示刷新", wrongVer.status >= 400
    && errOf(wrongVer).includes("已更新"), errOf(wrongVer));
  const ledgerAfterReject = dataOf(
    await action("listVisitorConsents", S));
  check("拒绝建会话不落台账", ledgerAfterReject.total === 0,
    JSON.stringify(ledgerAfterReject));
  const vis1 = dataOf(await action("visitorStart",
    { visitorName: "同意访客487甲", contact: "consent487a@example.com",
      consentAccepted: true, consentVersion: "2026-12-22",
      locale: "en" }));
  check("勾选同意当前版本建会话成功", Boolean(vis1.id),
    JSON.stringify(vis1).slice(0, 200));
  const detail1 = await detailOf(S, vis1.id);
  check("详情下发同意版本/时刻/来源",
    detail1.conversation.privacyConsent?.version === "2026-12-22"
    && Boolean(detail1.conversation.privacyConsent.agreedAt)
    && detail1.conversation.privacyConsent.source === "visitor_start",
    JSON.stringify(detail1.conversation.privacyConsent));
  const visDetail1 = dataOf(await action("getConversation",
    { id: vis1.id, visitorToken: vis1.visitorToken }));
  check("访客模式同见本人同意版本",
    visDetail1.conversation.privacyConsent?.version === "2026-12-22",
    JSON.stringify(visDetail1.conversation.privacyConsent));
  const list1 = dataOf(await action("listConversations", S));
  const row1 = (list1.conversations ?? []).find((c) => c.id === vis1.id);
  check("列表行下发同意版本",
    row1?.privacyConsent?.version === "2026-12-22",
    JSON.stringify(row1?.privacyConsent));

  // D：台账权限/脱敏/快照/搜索/导出
  const agentLedger = await action("listVisitorConsents", A1);
  check("普通客服查台账被拒绝", agentLedger.status >= 400,
    errOf(agentLedger));
  const ledger1 = dataOf(await action("listVisitorConsents", S));
  const item1 = ledger1.items?.[0];
  check("台账一条含快照且联系方式脱敏",
    ledger1.total === 1
    && item1?.visitorName === "同意访客487甲"
    && item1.policyVersion === "2026-12-22"
    && item1.policyText.includes("487")
    && item1.contact.includes("***")
    && !item1.contact.includes("consent487a"),
    JSON.stringify(item1));
  const ledgerSearch = dataOf(await action("listVisitorConsents",
    { ...S, search: "2026-12-22" }));
  check("台账按版本搜索命中", ledgerSearch.total === 1,
    JSON.stringify(ledgerSearch.total));
  const ledgerCsv = dataOf(await action("exportVisitorConsentsCsv", S));
  check("台账 CSV 含版本快照且联系方式脱敏",
    (ledgerCsv.csv ?? "").includes("同意版本")
    && (ledgerCsv.csv ?? "").includes("2026-12-22")
    && !(ledgerCsv.csv ?? "").includes("consent487a@example.com")
    && ledgerCsv.count === 1,
    (ledgerCsv.csv ?? "").slice(0, 300));

  // E：说明更新后历史快照不改写、旧版本同意失效
  await saveConsent({ privacyConsentVersion: "2026-12-23",
    privacyConsentText: "新版说明487乙。" });
  const oldPage = await action("visitorStart",
    { visitorName: "旧页面访客487", contact: "oldpage487@example.com",
      consentAccepted: true, consentVersion: "2026-12-22" });
  check("说明更新后旧版本同意失效", oldPage.status >= 400,
    errOf(oldPage));
  const ledger2 = dataOf(await action("listVisitorConsents", S));
  check("历史同意快照不被新说明改写",
    ledger2.items?.[0]?.policyVersion === "2026-12-22"
    && ledger2.items[0].policyText.includes("客服接待487"),
    JSON.stringify(ledger2.items?.[0]));

  // F：主动邀请未同意保持待回应、同意后落账
  const hb = dataOf(await action("visitorHeartbeat", {
    visitorId: "visitor487", visitorName: "邀请访客487",
    url: "https://shop.example.com/landing487" }));
  const invite = dataOf(await action("inviteVisitor",
    { ...S, visitorId: "visitor487" }));
  const acceptNo = await action("respondInvite", {
    inviteId: invite.inviteId, visitorId: "visitor487",
    heartbeatToken: hb.heartbeatToken, response: "accepted" });
  check("邀请未同意接受被拒绝", acceptNo.status >= 400
    && errOf(acceptNo).includes("勾选同意"), errOf(acceptNo));
  const acceptYes = dataOf(await action("respondInvite", {
    inviteId: invite.inviteId, visitorId: "visitor487",
    heartbeatToken: hb.heartbeatToken, response: "accepted",
    consentAccepted: true, consentVersion: "2026-12-23" }));
  check("邀请勾选同意后接受成功（拒绝未消费邀请）",
    Boolean(acceptYes.conversationId), JSON.stringify(acceptYes));
  const inviteDetail = await detailOf(S, acceptYes.conversationId);
  check("邀请同意来源落账",
    inviteDetail.conversation.privacyConsent?.version === "2026-12-23"
    && inviteDetail.conversation.privacyConsent.source === "invite",
    JSON.stringify(inviteDetail.conversation.privacyConsent));

  // F2：旧会话已关闭不能借旧同意跳过本次复检
  const hb2 = dataOf(await action("visitorHeartbeat", {
    visitorId: "visitor487b", visitorName: "复访访客487",
    url: "https://shop.example.com/again487" }));
  const visOld = dataOf(await action("visitorStart",
    { visitorName: "复访访客487", contact: "again487@example.com",
      visitorId: "visitor487b",
      heartbeatToken: hb2.heartbeatToken,
      consentAccepted: true, consentVersion: "2026-12-23" }));
  await action("updateConversation",
    { ...S, id: visOld.id, status: "closed" });
  const invite2 = dataOf(await action("inviteVisitor",
    { ...S, visitorId: "visitor487b" }));
  const acceptStale = await action("respondInvite", {
    inviteId: invite2.inviteId, visitorId: "visitor487b",
    heartbeatToken: hb2.heartbeatToken, response: "accepted" });
  check("旧会话已关闭时未勾选接受邀请被拒绝",
    acceptStale.status >= 400
    && errOf(acceptStale).includes("勾选同意"),
    errOf(acceptStale));
  const acceptFresh = dataOf(await action("respondInvite", {
    inviteId: invite2.inviteId, visitorId: "visitor487b",
    heartbeatToken: hb2.heartbeatToken, response: "accepted",
    consentAccepted: true, consentVersion: "2026-12-23" }));
  check("勾选后新建会话不复用已关闭旧会话",
    Boolean(acceptFresh.conversationId)
    && acceptFresh.conversationId !== visOld.id,
    JSON.stringify(acceptFresh));

  // G：合并迁入 + CSV/开放 API + 擦除预览
  const visSrc = dataOf(await action("visitorStart",
    { visitorName: "合并访客487", contact: "merge487@example.com",
      consentAccepted: true, consentVersion: "2026-12-23" }));
  const visTgt = dataOf(await action("visitorStart",
    { visitorName: "合并访客487", contact: "merge487@example.com",
      consentAccepted: true, consentVersion: "2026-12-23" }));
  const merged = await action("mergeConversations",
    { ...S, sourceId: visSrc.id, targetId: visTgt.id });
  const ledgerMerge = dataOf(await action("listVisitorConsents",
    { ...S, search: "合并访客487" }));
  check("合并后同意台账迁入保留会话",
    merged.status === 200 && ledgerMerge.total === 2
    && ledgerMerge.items.every((x) => x.conversationId === visTgt.id),
    JSON.stringify(ledgerMerge.items));
  const csvOut = dataOf(await action("exportConversationsCsv", S));
  check("对话 CSV 含隐私同意版本/时间列",
    (csvOut.csv ?? "").includes("隐私同意版本,隐私同意时间")
    && (csvOut.csv ?? "").split("\r\n")
      .some((l) => l.includes("同意访客487甲")
        && l.includes("2026-12-22")),
    (csvOut.csv ?? "").slice(0, 300));
  const created = dataOf(await action("createApiKey", { ...S,
    name: "同意同步487", scopes: ["conversations:read"],
    expiresInDays: 90 }));
  const openRes = await fetch(
    `${base}/open-api/v1/conversations?limit=500`,
    { headers: { "x-api-key": created.apiKey ?? "" } });
  const openBody = await openRes.json().catch(() => ({}));
  const open1 = (openBody.items ?? []).find((c) => c.id === vis1.id);
  check("开放 API 同步同意版本/时刻不带快照",
    openRes.status === 200
    && open1?.privacyConsentVersion === "2026-12-22"
    && Boolean(open1.privacyConsentAt)
    && !JSON.stringify(open1).includes("客服接待487"),
    JSON.stringify(open1).slice(0, 300));
  const preview = dataOf(await action("previewCustomerErasure",
    { ...S, customerKey: "contact:consent487a@example.com" }));
  check("客户擦除预览含同意台账计数",
    preview.visitorConsents === 1,
    JSON.stringify(preview).slice(0, 300));

  // H：旧客户端保存不带四字段保留开启 + 演示隔离 + 审计
  const cur = dataOf(await action("getSettings", S)).settings;
  const { privacyConsentEnabled, privacyConsentVersion,
    privacyConsentText, privacyConsentUrl, ...legacy } = cur;
  const legacySave = await action("saveSettings",
    { ...S, settings: legacy });
  const cfgLegacy = dataOf(await action("getVisitorConfig", {}));
  check("旧客户端保存不冲掉同意门",
    legacySave.status === 200
    && cfgLegacy.privacyConsent?.required === true
    && cfgLegacy.privacyConsent.version === "2026-12-23",
    errOf(legacySave) + JSON.stringify(cfgLegacy.privacyConsent));
  await action("loadDemo", S);
  const listDemo = dataOf(await action("listConversations",
    { ...S, includeDemo: true }));
  const demoRow = (listDemo.conversations ?? []).find((c) => c.isDemo);
  check("演示会话无同意记录不串真实台账",
    Boolean(demoRow) && demoRow.privacyConsent === null,
    JSON.stringify(demoRow?.privacyConsent));
  await action("clearDemo", S);
  const ledgerAfterDemo = dataOf(await action("listVisitorConsents", S));
  check("清演示不影响真实同意台账",
    ledgerAfterDemo.total === 6,
    JSON.stringify(ledgerAfterDemo.total));
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "exportVisitorConsentsCsv",
      outcome: "success" }));
  check("台账导出审计留痕且不带访客标识",
    (audit.items ?? []).length > 0
    && !JSON.stringify(audit.items ?? []).includes("同意访客487甲"),
    JSON.stringify(audit.items).slice(0, 300));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
