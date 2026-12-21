// v4.4.8 回归：工单 SLA 工作时间计时（周末节假日时钟暂停）。
// 改前实测（v4.4.7 本地服务）：周一至周五 9:00–18:00 工作
// 时间下周一 10:58 建普通工单（首响 8h/解决 24h），首响
// 到期当晚 18:58 下班后、解决到期次日 10:58（只含 9 个
// 工作小时）；保存 slaBusinessHoursOnly 被静默丢弃、
// previewSlaDue 回 400 未知接口。现开关默认关（自然小时
// 存量口径），开启后只累计工作时间，设置页可试算。运行
// 前先 build。
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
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
check("package.json 版本 4.4.8",
  JSON.parse(read("package.json")).version === "4.4.8");
check("update-core CURRENT_VERSION 4.4.8",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.4.8"'));
const site = read("website/index.html");
check("官网 v4.4.8 与 v4.4<em>.8</em> 且无旧版、含 SLA 工作时间计时说明",
  site.includes("v4.4.8") && site.includes("v4.4<em>.8</em>")
  && !site.includes("v4.4.7") && site.includes("工单 SLA 工作时间计时"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.4.8、无迁移至 0062",
  readme.includes("当前版本：**v4.4.8**")
  && readme.includes("## v4.4.8 发布说明")
  && readme.includes("drizzle/0001–0062 不变"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.4.8",
  actions.indexOf('version: "4.4.8"') > 0
  && actions.indexOf('version: "4.4.8"')
    < actions.indexOf('version: "4.4.7"'));
check("AGENTS.md v4.4.8 口径行",
  read("AGENTS.md").includes("（v4.4.8）：工单 SLA 工作时间计时唯一口径"));
check("唯一口径接线（slaDueDates 工作时间分支+共用 shiftOfDate+试算动作）",
  actions.includes("function addWorkHoursDuration")
  && actions.includes("function shiftOfDate")
  && actions.includes("s.slaBusinessHoursOnly && s.workHours.enabled")
  && actions.includes("previewSlaDue: defineAction"));
check("runner 只读登记 previewSlaDue",
  read("server/src/runner.ts").includes('"previewSlaDue"'));
const bundleFields = actions.match(
  /SETTINGS_BUNDLE_FIELDS = \[([\s\S]*?)\] as const/)?.[1] ?? "";
check("设置迁移包白名单 59 项含 slaBusinessHoursOnly",
  (bundleFields.match(/"[^"]+"/g) ?? []).length === 59
  && bundleFields.includes('"slaBusinessHoursOnly"'));
const app = read("client/src/App.tsx");
check("前端 SLA 开关+试算+分组保存接线",
  app.includes("只累计工作时间（非工作时段 SLA 时钟暂停）")
  && app.includes("api.previewSlaDue")
  && app.includes("payload.slaBusinessHoursOnly = form.slaBusinessHoursOnly")
  && app.includes("slaBusinessHoursOnly: s.slaBusinessHoursOnly"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v448-"));
const port = 44800 + Math.floor(Math.random() * 300);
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
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass448!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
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
  check("/health 版本 4.4.8", health?.version === "4.4.8",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs(
    "admin", "TestPass448!", "NewPass448!") };
  await action("createAccount", { ...S,
    account: "a448@example.com", name: "客服甲448",
    role: "agent", password: "AgentInit448!" });
  const A = { sessionToken: await loginAs(
    "a448@example.com", "AgentInit448!", "AgentPass448!") };
  const getSettings = async (who = S) =>
    dataOf(await action("getSettings", who)).settings;
  const save = (settings, who = S) =>
    action("saveSettings", { ...who, settings });
  const preview = async (priority, from, who = S) =>
    action("previewSlaDue", { ...who, priority, from });
  const daysMF = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday, enabled: weekday >= 1 && weekday <= 5,
    start: "09:00", end: "18:00" }));

  // 默认关：自然小时口径不变（周五 17:00 建普通单）
  const s0 = await getSettings();
  check("默认 slaBusinessHoursOnly=false",
    s0.slaBusinessHoursOnly === false, JSON.stringify(s0.slaBusinessHoursOnly));
  const p0 = dataOf(await preview("普通", "2026-12-18T17:00:00+08:00"));
  check("关闭时试算按自然小时（首响周六 01:00、解决周六 17:00 北京时间）",
    p0.businessHoursOnly === false
    && p0.slaFirstResponseDueAt === "2026-12-18T17:00:00.000Z"
    && p0.slaResolveDueAt === "2026-12-19T09:00:00.000Z",
    JSON.stringify(p0));

  // 未启用工作时间就开启：拒绝且不落库
  const bad = await save({ ...s0, slaBusinessHoursOnly: true });
  const sBad = await getSettings();
  check("未启用工作时间开启被拒、开关保持关闭",
    bad.status !== 200 && errOf(bad).includes("工作时间")
    && sBad.slaBusinessHoursOnly === false, errOf(bad));

  // 启用工作时间+开启计时（同包保存）
  const s1 = await getSettings();
  const okSave = await save({ ...s1, slaBusinessHoursOnly: true,
    workHours: { ...s1.workHours, enabled: true,
      timezone: "Asia/Shanghai", days: daysMF, exceptions: [] } });
  const s2 = await getSettings();
  check("启用排班后开启成功并回读",
    okSave.status === 200 && s2.slaBusinessHoursOnly === true
    && s2.workHours.enabled === true, errOf(okSave));

  // 周五 17:00 普通：首响周一 16:00、解决周三 14:00
  const p1 = dataOf(await preview("普通", "2026-12-18T17:00:00+08:00"));
  check("周五下班前建单周末顺延（首响周一16:00/解决周三14:00）",
    p1.businessHoursOnly === true
    && p1.slaFirstResponseDueAt === "2026-12-21T08:00:00.000Z"
    && p1.slaResolveDueAt === "2026-12-23T06:00:00.000Z",
    JSON.stringify(p1));
  // 周六建单：时钟周一 9:00 才走，首响周一 17:00、解决周三 15:00
  const p2 = dataOf(await preview("普通", "2026-12-19T10:00:00+08:00"));
  check("非工作时段建单时钟下个班次才走",
    p2.slaFirstResponseDueAt === "2026-12-21T09:00:00.000Z"
    && p2.slaResolveDueAt === "2026-12-23T07:00:00.000Z",
    JSON.stringify(p2));
  // 周三 17:30 紧急（1h/4h）：首响周四 9:30、解决周四 12:30
  const p3 = dataOf(await preview("紧急", "2026-12-23T17:30:00+08:00"));
  check("临下班建紧急单跨夜顺延",
    p3.slaFirstResponseDueAt === "2026-12-24T01:30:00.000Z"
    && p3.slaResolveDueAt === "2026-12-24T04:30:00.000Z",
    JSON.stringify(p3));

  // 节假日停业+调休上班：周一停业、周六 9–12 调休
  const s3 = await getSettings();
  await save({ ...s3, workHours: { ...s3.workHours, exceptions: [
    { date: "2026-12-21", type: "closed", label: "停业448",
      start: "09:00", end: "18:00" },
    { date: "2026-12-19", type: "open", label: "调休448",
      start: "09:00", end: "12:00" }] } });
  const p4 = dataOf(await preview("普通", "2026-12-18T17:00:00+08:00"));
  check("停业日顺延+调休上班计入（首响周二13:00/解决周四11:00）",
    p4.slaFirstResponseDueAt === "2026-12-22T05:00:00.000Z"
    && p4.slaResolveDueAt === "2026-12-24T03:00:00.000Z",
    JSON.stringify(p4));

  // 跨夜班次：周一至周五 20:00–02:00，周五 23:00 紧急
  const s4 = await getSettings();
  await save({ ...s4, workHours: { ...s4.workHours, exceptions: [],
    days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday, enabled: weekday >= 1 && weekday <= 5,
      start: "20:00", end: "02:00" })) } });
  const p5 = dataOf(await preview("紧急", "2026-12-18T23:00:00+08:00"));
  check("跨夜班次凌晨计入、周末暂停（首响周六00:00/解决周一21:00）",
    p5.slaFirstResponseDueAt === "2026-12-18T16:00:00.000Z"
    && p5.slaResolveDueAt === "2026-12-21T13:00:00.000Z",
    JSON.stringify(p5));

  // 恢复日班后真实建单：到期与试算同口径
  const s5 = await getSettings();
  await save({ ...s5, workHours: { ...s5.workHours, days: daysMF,
    exceptions: [] } });
  const tk = await action("saveTicket", { ...S,
    title: "工作时间计时工单448", priority: "普通" });
  const list = dataOf(await action("listTickets", { ...S }));
  const item = (list.items ?? []).find(
    (x) => x.title === "工作时间计时工单448");
  const pReal = item
    ? dataOf(await preview("普通", item.createdAt)) : {};
  // 建单落库时刻与到期计算时刻差几毫秒，容差 5 秒比对
  const near = (a, b) => Math.abs(new Date(a) - new Date(b)) <= 5000;
  check("真实建单到期与试算一致",
    tk.status === 200 && item
    && near(item.slaFirstResponseDueAt, pReal.slaFirstResponseDueAt)
    && near(item.slaResolveDueAt, pReal.slaResolveDueAt),
    JSON.stringify({item,pReal}).slice(0, 500));
  // 改优先级重算同口径
  await action("saveTicket", { ...S, id: item.id,
    title: item.title, priority: "紧急", status: item.status });
  const list2 = dataOf(await action("listTickets", { ...S }));
  const item2 = (list2.items ?? []).find((x) => x.id === item.id);
  const pUrgent = dataOf(await preview("紧急", item.createdAt));
  check("改优先级按工作时间口径重算到期",
    item2?.priority === "紧急"
    && item2.slaResolveDueAt === pUrgent.slaResolveDueAt,
    JSON.stringify(item2).slice(0, 300));

  // 旧客户端不带字段保存：保留开启
  const s6 = await getSettings();
  const legacy = { ...s6 };
  delete legacy.slaBusinessHoursOnly;
  const legacySave = await save(legacy);
  check("旧客户端不带开关保存保留原值",
    legacySave.status === 200
    && (await getSettings()).slaBusinessHoursOnly === true,
    errOf(legacySave));

  // 已开启时关闭工作时间：拒绝且排班保持启用
  const s7 = await getSettings();
  const badOff = await save({ ...s7,
    workHours: { ...s7.workHours, enabled: false } });
  check("已开启时关工作时间被拒、排班保持启用",
    badOff.status !== 200 && errOf(badOff).includes("工单 SLA")
    && (await getSettings()).workHours.enabled === true, errOf(badOff));

  // 权限：普通客服可试算、不能改设置；访客无入口
  const pAgent = await preview("普通", "2026-12-18T17:00:00+08:00", A);
  check("普通客服可试算", pAgent.status === 200, errOf(pAgent));
  const agentSave = await save({ ...(await getSettings(A)),
    slaBusinessHoursOnly: false }, A);
  check("普通客服不能改 SLA 计时开关",
    agentSave.status !== 200
    && (await getSettings()).slaBusinessHoursOnly === true,
    errOf(agentSave));
  const pVisitor = await action("previewSlaDue",
    { priority: "普通", from: "2026-12-18T17:00:00+08:00" });
  check("访客无试算入口", pVisitor.status !== 200, errOf(pVisitor));
  const pBadFrom = await preview("普通", "不是时间");
  check("试算建单时刻格式不对明示拒绝",
    pBadFrom.status !== 200 && errOf(pBadFrom).includes("格式"),
    errOf(pBadFrom));

  // 迁移包：导出含开关、导入警告、包内关排班整包拒绝
  const exp = dataOf(await action("exportSettingsBundle", S));
  const bundle = JSON.parse(exp.content ?? "{}");
  check("迁移包导出 59 项含开关",
    exp.fieldCount === 59
    && bundle.settings?.slaBusinessHoursOnly === true,
    JSON.stringify(exp).slice(0, 200));
  const imp = await action("importSettingsBundle",
    { ...S, content: exp.content });
  check("迁移包导入开启警告明示",
    imp.status === 200
    && dataOf(imp).warnings?.some((w) => w.includes("工作时间计时")),
    errOf(imp));
  const badBundle = JSON.parse(exp.content);
  badBundle.settings.workHours.enabled = false;
  const impBad = await action("importSettingsBundle",
    { ...S, content: JSON.stringify(badBundle) });
  check("包内开启计时但关排班整包拒绝、当前设置不动",
    impBad.status !== 200
    && (await getSettings()).workHours.enabled === true
    && (await getSettings()).slaBusinessHoursOnly === true,
    errOf(impBad));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
