// v4.2.3 回归：节假日停业与调休上班例外。
// 改前实测（v4.2.2 本地服务）：全周 00:00–23:59 保存今日停业
// 例外被静默丢弃、回读无 exceptions 字段，状态仍判工作时间、
// 访客留言 offHours=false 且不转工单。现 exceptions 按日期
// 覆盖周排班（停业/调休）、下次工作时间跳停业认调休、旧客户
// 端不带字段保留原值。运行前先 build。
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
check("package.json 版本 4.2.3", JSON.parse(read("package.json")).version === "4.2.3");
check("update-core CURRENT_VERSION 4.2.3",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.2.3"'));
const site = read("website/index.html");
check("官网 v4.2.3 与 v4.2<em>.3</em> 且无旧版",
  site.includes("v4.2.3") && site.includes("v4.2<em>.3</em>") && !site.includes("4.2.2"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.2.3、无迁移 0049 不变",
  readme.includes("当前版本：**v4.2.3**") && readme.includes("## v4.2.3 发布说明")
  && readme.includes("drizzle/0001–0049"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.2.3",
  actions.indexOf('version: "4.2.3"') > 0
  && actions.indexOf('version: "4.2.3"') < actions.indexOf('version: "4.2.2"'));
check("AGENTS.md v4.2.3 口径行",
  read("AGENTS.md").includes("（v4.2.3）：节假日停业/调休上班例外唯一口径"));
check("服务端例外 schema+shiftOf 唯一判定+旧客户端保留",
  actions.includes("const workHoursExceptionSchema")
  && actions.includes("const shiftOf = (dateStr: string, wd: number)")
  && actions.includes("?? prev.workHours.exceptions ?? []"));
const app = read("client/src/App.tsx");
check("前端例外编辑区+保存校验",
  app.includes("节假日/调休例外（{exceptions.length}/60）")
  && app.includes("添加例外日期")
  && app.includes("节假日例外同一天只能设置一条停业或调休"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
// 找一个当地正好 targetHour 点的固定偏移时区，保证任意时刻可跑
function tzAtLocalHour(targetHour) {
  for (let offset = -12; offset <= 14; offset++) {
    const tz = offset === 0 ? "UTC"
      : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, weekday: "short", hour: "2-digit", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date());
    const get = (t) => parts.find((p) => p.type === t)?.value ?? "";
    if (Number(get("hour")) === targetHour) {
      const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
        .indexOf(get("weekday"));
      return { tz, weekday, date: `${get("year")}-${get("month")}-${get("day")}` };
    }
  }
  throw new Error(`找不到当地 ${targetHour} 点的时区偏移`);
}
const shiftDate = (date, offset) => {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset, 12));
  const pad = (n) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
};

const work = mkdtempSync(join(tmpdir(), "juzhong-v423-"));
const port = 42370 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass423!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.2.3", health?.version === "4.2.3", JSON.stringify(health));
  const login = dataOf(await action("login",
    { account: "admin", password: "TestPass423!" }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass423!", newPassword: "NewPass423!",
      confirmPassword: "NewPass423!" });
  }
  const S = { sessionToken: login.sessionToken };
  // exceptions 传 undefined = 旧客户端不带该字段
  const saveWh = async (timezone, days, exceptions, enabled = true) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    return action("saveSettings", { ...S, settings: { ...settings,
      workHours: { enabled, timezone,
        offHoursMessage: "节假日休息，您的留言将自动生成工单。",
        days, ...(exceptions === undefined ? {} : { exceptions }) } } });
  };
  const allDays = (start, end) => [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday, enabled: true, start, end }));
  const onlyDay = (weekday, start, end) => [0, 1, 2, 3, 4, 5, 6].map((d) => ({
    weekday: d, enabled: d === weekday, start, end }));
  const status = async () => dataOf(await action("getWorkHoursStatus", {})).workHours;
  const closed = (date, label = "") =>
    ({ date, type: "closed", label, start: "09:00", end: "18:00" });
  const open = (date, label, start, end) =>
    ({ date, type: "open", label, start, end });

  // A：今日+明日停业覆盖全周工作日 → 非工作时间、留言转工单
  const a = tzAtLocalHour(10);
  const saveA = await saveWh(a.tz, allDays("00:00", "23:59"), [
    closed(shiftDate(a.date, 1), "春节"),
    closed(a.date, "春节"),
  ]);
  check("停业例外保存成功（改前被静默丢弃）", saveA.status === 200,
    JSON.stringify(saveA.body).slice(0, 300));
  const readA = dataOf(await action("getSettings", S)).settings.workHours;
  check("例外回读且按日期排序",
    readA.exceptions?.length === 2
    && readA.exceptions[0].date === a.date
    && readA.exceptions[1].date === shiftDate(a.date, 1),
    JSON.stringify(readA.exceptions));
  const stA = await status();
  check("停业日判非工作时间且明示停业名称",
    stA.inHours === false && stA.todayLabel.includes("停业（春节）")
    && stA.message.includes("自动生成工单"), JSON.stringify(stA));
  check("下次工作时间跳过明日停业、排班文案带例外",
    stA.nextOpenLabel.includes("00:00")
    && !stA.nextOpenLabel.includes("明日")
    && stA.scheduleLabel.includes(`例外：${a.date} 停业（春节）`),
    JSON.stringify(stA));
  const vA = dataOf(await action("visitorStart", { visitorName: "停业访客423" }));
  const sendA = dataOf(await action("visitorSend", {
    conversationId: vA.id, visitorToken: vA.visitorToken,
    body: "春节期间咨询一下" }));
  check("停业日访客留言自动转工单（改前不转）",
    vA.workHours.inHours === false && sendA.offHours === true
    && sendA.ticketId > 0, JSON.stringify(sendA));

  // B：今日调休上班覆盖周排班休息 → 工作时间内、留言不转工单
  const b = tzAtLocalHour(10);
  await saveWh(b.tz, onlyDay((b.weekday + 3) % 7, "09:00", "18:00"), [
    open(b.date, "调休补班", "09:00", "18:00")]);
  const stB = await status();
  check("调休日判工作时间且明示调休",
    stB.inHours === true && stB.todayLabel.includes("调休上班（调休补班）")
    && stB.todayLabel.includes("09:00–18:00"), JSON.stringify(stB));
  const vB = dataOf(await action("visitorStart", { visitorName: "调休访客423" }));
  const sendB = dataOf(await action("visitorSend", {
    conversationId: vB.id, visitorToken: vB.visitorToken,
    body: "调休日咨询" }));
  check("调休日留言不转工单",
    vB.workHours.inHours === true && sendB.offHours === false
    && sendB.ticketId === null, JSON.stringify(sendB));

  // C：长假连停 8 天 → 下次工作时间带月日（跨周不歧义）
  const c = tzAtLocalHour(10);
  await saveWh(c.tz, allDays("09:00", "18:00"),
    Array.from({ length: 8 }, (_, i) => closed(shiftDate(c.date, i), "长假")));
  const stC = await status();
  check("长假下次工作时间跳过 8 天停业并带月日",
    stC.inHours === false && /月\d+日/.test(stC.nextOpenLabel)
    && stC.nextOpenLabel.includes("09:00"), JSON.stringify(stC));
  check("排班文案例外只展示最近 3 条",
    (stC.scheduleLabel.match(/停业（长假）/g) ?? []).length === 3,
    stC.scheduleLabel);

  // D：昨日调休夜班延续到今日停业日凌晨，不被腰斩
  const d = tzAtLocalHour(1);
  await saveWh(d.tz, onlyDay(d.weekday, "09:00", "18:00"), [
    open(shiftDate(d.date, -1), "夜班调休", "20:00", "02:00"),
    closed(d.date, "春节"),
  ]);
  const stD = await status();
  check("前一日夜班延续到停业日凌晨仍在班内",
    stD.inHours === true && stD.todayLabel.includes("凌晨在昨日")
    && stD.todayLabel.includes("夜班内"), JSON.stringify(stD));

  // E：校验——同日重复 / 非真实日历日 / 调休起止相同一律拒绝
  const e = tzAtLocalHour(10);
  const dup = await saveWh(e.tz, allDays("09:00", "18:00"),
    [closed(e.date, "春节"), open(e.date, "调休", "09:00", "18:00")]);
  check("同日停业+调休重复保存被拒并指明日期",
    dup.status !== 200 && JSON.stringify(dup.body).includes(e.date)
    && JSON.stringify(dup.body).includes("只能设置一条"),
    JSON.stringify(dup.body).slice(0, 300));
  const badDate = await saveWh(e.tz, allDays("09:00", "18:00"),
    [closed("2027-02-30", "不存在")]);
  check("非真实日历日保存被拒",
    badDate.status !== 200 && JSON.stringify(badDate.body).includes("真实日历日"),
    JSON.stringify(badDate.body).slice(0, 300));
  const sameTime = await saveWh(e.tz, allDays("09:00", "18:00"),
    [open(e.date, "调休", "09:00", "09:00")]);
  check("调休开始等于结束保存被拒",
    sameTime.status !== 200 && JSON.stringify(sameTime.body).includes("不能相同"),
    JSON.stringify(sameTime.body).slice(0, 300));

  // F：旧客户端保存排班不带 exceptions → 已配例外保留不被清空
  const f = tzAtLocalHour(10);
  await saveWh(f.tz, allDays("09:00", "18:00"), [closed(f.date, "春节")]);
  const oldSave = await saveWh(f.tz, allDays("08:00", "20:00"), undefined);
  const readF = dataOf(await action("getSettings", S)).settings.workHours;
  check("旧客户端不带例外保存保留原例外",
    oldSave.status === 200 && readF.exceptions?.length === 1
    && readF.exceptions[0].date === f.date
    && readF.days[0].start === "08:00", JSON.stringify(readF.exceptions));
  const stF = await status();
  check("保留的停业例外继续生效", stF.inHours === false, JSON.stringify(stF));

  // G：关闭工作时间时例外不生效（全天接待口径不变）
  await saveWh(f.tz, allDays("09:00", "18:00"), [closed(f.date, "春节")], false);
  const stG = await status();
  check("未启用工作时间全天接待、例外不误拦",
    stG.enabled === false && stG.inHours === true, JSON.stringify(stG));

  // H：无例外时周排班判定不回归
  const h = tzAtLocalHour(10);
  await saveWh(h.tz, onlyDay(h.weekday, "09:00", "18:00"), []);
  const stH = await status();
  check("无例外白天班次判定不回归",
    stH.inHours === true && stH.todayLabel.includes("工作时间 09:00–18:00")
    && !stH.scheduleLabel.includes("例外"), JSON.stringify(stH));
} finally {
  proc?.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
