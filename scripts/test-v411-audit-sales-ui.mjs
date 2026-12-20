// v4.1.1 回归：工作时间支持跨夜夜班（班次归开始日）。
// 改前实测（v4.1.0 本地服务）：保存每天 20:00–02:00 直接 400
// 「工作时段开始时间须早于结束时间」——夜班配不进去，只能拆段
// 或关工作时间。现 start>end 为跨夜班次（周五 20:00–02:00 到
// 周六凌晨），凌晨判昨夜延续，start=end 仍拒绝。运行前先 build。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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
check("package.json 版本 4.1.1", JSON.parse(read("package.json")).version === "4.1.1");
check("update-core CURRENT_VERSION 4.1.1",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.1.1"'));
const site = read("website/index.html");
check("官网 v4.1.1 与 v4.1<em>.1</em> 且无旧版",
  site.includes("v4.1.1") && site.includes("v4.1<em>.1</em>") && !site.includes("v4.1.0"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.1.1、无新迁移",
  readme.includes("当前版本：**v4.1.1**") && readme.includes("## v4.1.1 发布说明")
  && readme.includes("drizzle/0001–0045"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.1.1",
  actions.indexOf('version: "4.1.1"') > 0
  && actions.indexOf('version: "4.1.1"') < actions.indexOf('version: "4.1.0"'));
check("AGENTS.md v4.1.1 口径行",
  read("AGENTS.md").includes("（v4.1.1）：跨夜夜班唯一口径"));
check("服务端跨夜判定认昨日延续且只拒开始等于结束",
  actions.includes("inYesterdayOvernight")
  && actions.includes("d.start !== d.end")
  && !actions.includes("d.start < d.end"));
const app = read("client/src/App.tsx");
check("前端设置页明示跨夜口径且保存只拦相等",
  app.includes("跨夜至次日") && app.includes("班次归开始日")
  && app.includes("d.enabled && d.start === d.end")
  && !app.includes("不支持跨夜班次"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
// 用 Etc/GMT 时区偏移把「当地时刻」钉到目标整点附近，与运行
// 时刻无关地覆盖凌晨/晚间场景；当地星期几用 Intl 实算。
function tzAtLocalHour(targetHour) {
  for (let offset = -12; offset <= 14; offset++) {
    const tz = offset === 0 ? "Etc/GMT"
      : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, weekday: "short", hour: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date());
    const get = (t) => parts.find((p) => p.type === t)?.value ?? "";
    if (Number(get("hour")) === targetHour) {
      const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
        .indexOf(get("weekday"));
      return { tz, weekday };
    }
  }
  throw new Error(`找不到当地 ${targetHour} 点的时区偏移`);
}

const work = mkdtempSync(join(tmpdir(), "juzhong-v411-"));
const port = 41170 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const start = () => {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass411!" },
    stdio: ["ignore", "pipe", "pipe"] });
};
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const waitHealth = async () => {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return await r.json(); } catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
};
try {
  start();
  const health = await waitHealth();
  check("/health 版本 4.1.1", health?.version === "4.1.1", JSON.stringify(health));
  const login = dataOf(await action("login",
    { account: "admin", password: "TestPass411!" }));
  await action("changeAccountPassword", { sessionToken: login.sessionToken,
    currentPassword: "TestPass411!", newPassword: "AdminPass411!",
    confirmPassword: "AdminPass411!" });
  const S = { sessionToken: login.sessionToken };

  const saveWh = async (timezone, days) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    return action("saveSettings", { ...S, settings: { ...settings,
      workHours: { enabled: true, timezone,
        offHoursMessage: "当前不在工作时间内，留言将自动生成工单。", days } } });
  };
  const onlyDay = (weekday, startT, endT) => [0, 1, 2, 3, 4, 5, 6].map((d) => ({
    weekday: d, enabled: d === weekday, start: startT, end: endT,
  }));
  const status = async () => dataOf(await action("getWorkHoursStatus", {})).workHours;

  // A：每天夜班 20:00–02:00 可保存（改前 400 被拒）
  const saveAll = await saveWh("UTC",
    [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday, enabled: true, start: "20:00", end: "02:00" })));
  check("每天跨夜班次保存成功（改前 400）", saveAll.status === 200,
    JSON.stringify(saveAll.body).slice(0, 300));
  const stAll = await status();
  check("排班文案明示次日", stAll.scheduleLabel.includes("20:00–次日02:00"),
    stAll.scheduleLabel);

  // B：当地凌晨 1 点、只有昨日夜班（今日休息）→ 仍在昨夜班内，
  // 访客留言照常接待不转工单
  const b = tzAtLocalHour(1);
  await saveWh(b.tz, onlyDay((b.weekday + 6) % 7, "20:00", "02:00"));
  const stB = await status();
  check("凌晨 1 点昨夜班延续判工作时间",
    stB.inHours === true && stB.todayLabel.includes("凌晨在昨日")
    && stB.todayLabel.includes("夜班内") && stB.message === "",
    JSON.stringify(stB));
  const vB = dataOf(await action("visitorStart", { visitorName: "夜班访客411" }));
  const sendB = dataOf(await action("visitorSend", {
    conversationId: vB.id, visitorToken: vB.visitorToken,
    body: "凌晨咨询一下订单" }));
  check("昨夜班内访客留言不转工单",
    vB.workHours.inHours === true && sendB.offHours === false
    && sendB.ticketId === null, JSON.stringify(sendB));

  // C：当地凌晨 3 点、昨日夜班已结束 → 非工作时间，留言转工单，
  // 下次工作时间为下一班次开始（昨日同星期 20:00）
  const c = tzAtLocalHour(3);
  await saveWh(c.tz, onlyDay((c.weekday + 6) % 7, "20:00", "02:00"));
  const stC = await status();
  check("凌晨 3 点夜班已结束判非工作时间",
    stC.inHours === false && stC.message.includes("不在工作时间")
    && stC.nextOpenLabel.includes("20:00"), JSON.stringify(stC));
  const vC = dataOf(await action("visitorStart", { visitorName: "班后访客411" }));
  const sendC = dataOf(await action("visitorSend", {
    conversationId: vC.id, visitorToken: vC.visitorToken,
    body: "夜班结束了还有人吗" }));
  check("夜班结束后留言自动转工单",
    vC.workHours.inHours === false && sendC.offHours === true
    && sendC.ticketId > 0, JSON.stringify(sendC));

  // D：当地晚 9 点、今日夜班 20:00–02:00 → 已开班
  const d = tzAtLocalHour(21);
  await saveWh(d.tz, onlyDay(d.weekday, "20:00", "02:00"));
  const stD = await status();
  check("晚 9 点今日夜班已开班",
    stD.inHours === true && stD.todayLabel.includes("20:00–次日02:00"),
    JSON.stringify(stD));

  // E：当地晚 7 点、今日夜班未开始 → 非工作时间且下次为今日 20:00
  const e = tzAtLocalHour(19);
  await saveWh(e.tz, onlyDay(e.weekday, "20:00", "02:00"));
  const stE = await status();
  check("晚 7 点夜班未开始下次报今日开始时刻",
    stE.inHours === false && stE.nextOpenLabel === "今日 20:00",
    JSON.stringify(stE));

  // F：普通白天班次不回归（当地 10 点 09:00–18:00 在班内）
  const f = tzAtLocalHour(10);
  await saveWh(f.tz, onlyDay(f.weekday, "09:00", "18:00"));
  const stF = await status();
  check("白天班次判定不回归",
    stF.inHours === true && stF.todayLabel.includes("09:00–18:00")
    && !stF.scheduleLabel.includes("次日"), JSON.stringify(stF));

  // G：开始等于结束仍拒绝并指明改法；停用日相等不拦
  const g1 = await saveWh("UTC", onlyDay(1, "09:00", "09:00"));
  check("开始等于结束保存被拒",
    g1.status !== 200 && JSON.stringify(g1.body).includes("不能相同"),
    JSON.stringify(g1.body).slice(0, 300));
  const g2 = await saveWh("UTC", [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday, enabled: weekday === 1, start: "09:00",
    end: weekday === 1 ? "18:00" : "09:00" })));
  check("停用日开始等于结束不拦保存", g2.status === 200,
    JSON.stringify(g2.body).slice(0, 300));
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
