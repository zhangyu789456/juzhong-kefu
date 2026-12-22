// v4.7.6 回归：工单上门服务预约（安装/维修/检测
// 上门约时段与上门人，撞单拦截、临近提醒、访客
// 同步）。改前实测（v4.7.5 本地服务）：访客工单
// 调 saveTicketAppointment/listTicketAppointments/
// setTicketAppointmentStatus 均回 400 未知接口、
// 工单列表与关联工单进度无预约字段。现预约只经
// 三动作，地址分级下发、CSV/开放 API 同步（无地址）。
// 运行前先 build。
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
check("package.json 版本 4.7.6",
  JSON.parse(read("package.json")).version === "4.7.6");
check("update-core CURRENT_VERSION 4.7.6",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.7.6"'));
const site = read("website/index.html");
check("官网 v4.7.6 与 v4.7<em>.6</em> 且无旧版、含上门预约功能行",
  site.includes("v4.7.6") && site.includes("v4.7<em>.6</em>")
  && !site.includes("4.7.5") && site.includes("工单上门服务预约"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.7.6、迁移至 0090",
  readme.includes("当前版本：**v4.7.6**")
  && readme.includes("## v4.7.6 发布说明")
  && readme.includes("0090_ticket_appointments.sql")
  && readme.includes("drizzle/0001–0090"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.7.6",
  actions.indexOf('version: "4.7.6"') > 0
  && actions.indexOf('version: "4.7.6"')
    < actions.indexOf('version: "4.7.5"'));
check("AGENTS.md v4.7.6 口径行",
  read("AGENTS.md").includes("（v4.7.6）：工单上门服务预约唯一口径"));
check("唯一口径接线（三动作/撞单请假校验/提醒扫描/合并迁入）",
  actions.includes("saveTicketAppointment: defineAction")
  && actions.includes("listTicketAppointments: defineAction")
  && actions.includes("setTicketAppointmentStatus: defineAction")
  && actions.includes("assertAppointmentAssignee")
  && actions.includes("scanTicketAppointmentReminders")
  && actions.includes("movedAppointments"));
check("迁移 0090 双份一致且建预约表",
  existsSync(join(root, "drizzle/0090_ticket_appointments.sql"))
  && existsSync(join(root, "migrations/0090_ticket_appointments.sql"))
  && read("drizzle/0090_ticket_appointments.sql")
    === read("migrations/0090_ticket_appointments.sql")
  && read("drizzle/0090_ticket_appointments.sql")
    .includes("CREATE TABLE ticket_appointments"));
const runner = read("server/src/runner.ts");
check("runner 审计登记预约、清单只读、开放 API 下一预约（无地址列）",
  runner.includes('saveTicketAppointment: "保存上门预约"')
  && runner.includes('"listTicketAppointments"')
  && runner.includes("nextAppointmentType")
  && !runner.includes("a.address"));
const app = read("client/src/App.tsx");
check("前端上门预约页签/胶囊/预约区/访客进度明示",
  app.includes("api.saveTicketAppointment")
  && app.includes("api.listTicketAppointments")
  && app.includes("api.setTicketAppointmentStatus")
  && app.includes('"上门预约"')
  && app.includes("appointmentOnly: true")
  && app.includes("vt.ticketAppointment"));
check("i18n 上门预约文案八种语言齐",
  (read("client/src/i18n.tsx").match(/ticketAppointment: \(type, when\)/g) ?? [])
    .length === 8);
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v476-"));
const dataDir = join(work, "data");
const port = 47660 + Math.floor(Math.random() * 200);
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
function dbAll(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { return db.query(sql).all(...params); } finally { db.close(); }
}
const H = 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();
const ADDRESS = "阳光小区476号3栋502室";

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit476!",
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
  check("/health 版本 4.7.6", health?.version === "4.7.6",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit476!",
    "AdminPass476!") };
  for (const [acct, name, pw] of [
    ["agent1-476@example.com", "客服甲476", "Agent1Init476!"],
    ["agent2-476@example.com", "客服乙476", "Agent2Init476!"],
    ["agent3-476@example.com", "客服丙476", "Agent3Init476!"],
  ]) {
    await action("createAccount", { ...S, account: acct, name,
      role: "agent", password: pw });
  }
  const A1 = { sessionToken: await loginAs("agent1-476@example.com",
    "Agent1Init476!", "Agent1Pass476!") };
  const A2 = { sessionToken: await loginAs("agent2-476@example.com",
    "Agent2Init476!", "Agent2Pass476!") };
  const A3 = { sessionToken: await loginAs("agent3-476@example.com",
    "Agent3Init476!", "Agent3Pass476!") };
  const mkTicket = async (vis, title, ownerTok, ownerName) => {
    const t = dataOf(await action("saveTicket", { ...S,
      title, description: "请安排上门", contact: "visit476@example.com",
      priority: "普通", status: "处理中",
      conversationId: vis?.id ?? null, agentName: "" }));
    if (ownerTok) {
      await action("claimTicket",
        { ...ownerTok, id: t.id, agentName: ownerName });
    }
    return t;
  };
  const noticesOf = async (tok) =>
    JSON.stringify(dataOf(await action("listNotifications", tok)));
  const now = Date.now();
  const slot1 = { startsAt: iso(now + 1 * H), endsAt: iso(now + 2 * H) };

  // A：正常预约 + 权限 + 地址分级 + 访客同步
  const vis1 = dataOf(await action("visitorStart",
    { visitorName: "上门访客476甲", contact: "visit476@example.com" }));
  const a = await mkTicket(vis1, "空调检修工单476甲", A1, "客服甲476");
  await action("setTicketWatcher",
    { ...A3, ticketId: a.id, watching: true });
  const outsider = await action("saveTicketAppointment",
    { ...A3, ticketId: a.id, serviceType: "上门维修", ...slot1,
      address: ADDRESS, note: "", assigneeName: "客服乙476" });
  check("非负责人/非管理员不能预约他人名下工单",
    outsider.status >= 400 && errOf(outsider).includes("只有负责人或管理员"),
    errOf(outsider));
  const created = dataOf(await action("saveTicketAppointment",
    { ...A1, ticketId: a.id, serviceType: "上门维修", ...slot1,
      address: ADDRESS, note: "带备用滤芯476",
      assigneeName: "客服乙476" }));
  check("负责人预约上门成功回类型/时段/上门人/地址",
    created.ok === true && created.changed === true
    && created.appointment?.serviceType === "上门维修"
    && created.appointment?.assigneeName === "客服乙476"
    && created.appointment?.address === ADDRESS
    && created.appointment?.status === "scheduled",
    JSON.stringify(created).slice(0, 300));
  const apptId = created.appointment.id;
  const again = dataOf(await action("saveTicketAppointment",
    { ...A1, ticketId: a.id, serviceType: "上门维修", ...slot1,
      address: ADDRESS, note: "带备用滤芯476",
      assigneeName: "客服乙476" }));
  check("同槽重复提交幂等不重复建",
    again.changed === false && again.appointment?.id === apptId,
    JSON.stringify(again).slice(0, 200));
  const listAsWatcher = dataOf(await action("listTicketAppointments",
    { ...A3, ticketId: a.id }));
  const listAsAssignee = dataOf(await action("listTicketAppointments",
    { ...A2, ticketId: a.id }));
  check("地址只对上门人下发、关注人明示隐藏",
    listAsWatcher.items?.[0]?.addressHidden === true
    && listAsWatcher.items?.[0]?.address === ""
    && listAsAssignee.items?.[0]?.address === ADDRESS,
    JSON.stringify({ w: listAsWatcher.items?.[0],
      a: listAsAssignee.items?.[0]?.address }).slice(0, 300));
  check("上门人收预约通知带地址、关注人通知不带地址",
    (await noticesOf(A2)).includes("有上门预约安排给你")
    && (await noticesOf(A2)).includes(ADDRESS)
    && (await noticesOf(A3)).includes("预约了上门服务")
    && !(await noticesOf(A3)).includes(ADDRESS),
    (await noticesOf(A3)).slice(0, 240));
  const visDetail = dataOf(await action("getConversation",
    { id: vis1.id, visitorToken: vis1.visitorToken }));
  const linked = (visDetail.conversation?.linkedTickets ?? [])
    .find((x) => x.id === a.id);
  const visText = JSON.stringify(visDetail);
  check("访客进度带下一预约类型时段、系统消息回流且不带地址",
    linked?.nextAppointment?.serviceType === "上门维修"
    && Boolean(linked?.nextAppointment?.startsAt)
    && visText.includes("已为您预约上门服务")
    && !visText.includes(ADDRESS),
    JSON.stringify(linked));
  const apptList = dataOf(await action("listTickets",
    { ...S, appointmentOnly: true }));
  const itemA = (apptList.items ?? []).find((t) => t.id === a.id);
  check("上门预约筛选/计数/下一预约胶囊字段",
    apptList.appointmentTotal === 1 && itemA?.appointmentCount === 1
    && itemA?.nextAppointment?.assigneeName === "客服乙476",
    JSON.stringify({ total: apptList.appointmentTotal,
      next: itemA?.nextAppointment }));
  const searchType = dataOf(await action("listTickets",
    { ...S, search: "上门维修" }));
  const searchAddr = dataOf(await action("listTickets",
    { ...S, search: "阳光小区476" }));
  check("搜索认服务类型不认地址",
    (searchType.items ?? []).some((t) => t.id === a.id)
    && !(searchAddr.items ?? []).some((t) => t.id === a.id),
    JSON.stringify({ t: searchType.items?.length,
      a: searchAddr.items?.length }));

  // B：撞单/请假/校验守卫
  const b = await mkTicket(null, "安装工单476乙", A1, "客服甲476");
  const conflict = await action("saveTicketAppointment",
    { ...A1, ticketId: b.id, serviceType: "安装调试",
      startsAt: iso(now + 1.5 * H), endsAt: iso(now + 2.5 * H),
      address: "另一地址476号", note: "", assigneeName: "客服乙476" });
  check("同一上门人时段撞单拒绝",
    conflict.status >= 400 && errOf(conflict).includes("已有上门预约"),
    errOf(conflict));
  await action("saveAgentLeave", { ...S, agentName: "客服丙476",
    startsAt: iso(now + 48 * H), endsAt: iso(now + 72 * H),
    delegateName: "", reason: "休假476" });
  const leaveHit = await action("saveTicketAppointment",
    { ...A1, ticketId: b.id, serviceType: "安装调试",
      startsAt: iso(now + 50 * H), endsAt: iso(now + 51 * H),
      address: "另一地址476号", note: "", assigneeName: "客服丙476" });
  check("预约时段请假拒绝并明示",
    leaveHit.status >= 400 && errOf(leaveHit).includes("请假"),
    errOf(leaveHit));
  const past = await action("saveTicketAppointment",
    { ...A1, ticketId: b.id, serviceType: "安装调试",
      startsAt: iso(now - 2 * H), endsAt: iso(now - 1 * H),
      address: "另一地址476号", note: "", assigneeName: "客服乙476" });
  const shortSlot = await action("saveTicketAppointment",
    { ...A1, ticketId: b.id, serviceType: "安装调试",
      startsAt: iso(now + 5 * H), endsAt: iso(now + 5 * H + 5 * 60000),
      address: "另一地址476号", note: "", assigneeName: "客服乙476" });
  const noSeat = await action("saveTicketAppointment",
    { ...A1, ticketId: b.id, serviceType: "安装调试",
      startsAt: iso(now + 5 * H), endsAt: iso(now + 6 * H),
      address: "另一地址476号", note: "", assigneeName: "不存在476" });
  check("过去时段/过短时段/上门人不在坐席名单拒绝",
    past.status >= 400 && errOf(past).includes("过去")
    && shortSlot.status >= 400 && errOf(shortSlot).includes("15 分钟")
    && noSeat.status >= 400 && errOf(noSeat).includes("不在团队成员"),
    [errOf(past), errOf(shortSlot), errOf(noSeat)].join(" | "));

  // C：临近提醒一次 + 改期重置 + 状态流转
  await action("listNotifications", A2);
  const remindRows = dbAll(
    "SELECT title, body FROM agent_notifications"
    + " WHERE agent_name = '客服乙476' AND title LIKE '%上门预约提醒%'");
  check("开始前 2 小时提醒上门人一次且带地址",
    remindRows.length === 1
    && String(remindRows[0].body).includes(ADDRESS),
    JSON.stringify(remindRows).slice(0, 240));
  await action("listNotifications", A2);
  const remindRows2 = dbAll(
    "SELECT COUNT(*) AS n FROM agent_notifications"
    + " WHERE agent_name = '客服乙476' AND title LIKE '%上门预约提醒%'");
  check("提醒不重复发送", remindRows2[0]?.n === 1,
    JSON.stringify(remindRows2));
  const rescheduled = dataOf(await action("saveTicketAppointment",
    { ...A1, ticketId: a.id, id: apptId, serviceType: "上门维修",
      startsAt: iso(now + 3 * H), endsAt: iso(now + 4 * H),
      address: ADDRESS, note: "带备用滤芯476",
      assigneeName: "客服乙476" }));
  check("改期成功且提醒标记重置",
    rescheduled.changed === true
    && rescheduled.appointment?.remindedAt === null,
    JSON.stringify(rescheduled.appointment).slice(0, 240));
  const noShowEarly = await action("setTicketAppointmentStatus",
    { ...A2, id: apptId, status: "no_show" });
  check("未到开始时间不能记未上门",
    noShowEarly.status >= 400 && errOf(noShowEarly).includes("还没到"),
    errOf(noShowEarly));
  const completed = dataOf(await action("setTicketAppointmentStatus",
    { ...A2, id: apptId, status: "completed" }));
  const afterComplete = dataOf(await action("listTickets",
    { ...S, appointmentOnly: true }));
  check("上门人标记完成、待上门计数清零",
    completed.changed === true
    && completed.appointment?.status === "completed"
    && afterComplete.appointmentTotal === 0,
    JSON.stringify({ c: completed.appointment?.status,
      total: afterComplete.appointmentTotal }));
  const editCompleted = await action("saveTicketAppointment",
    { ...A1, ticketId: a.id, id: apptId, serviceType: "上门维修",
      startsAt: iso(now + 5 * H), endsAt: iso(now + 6 * H),
      address: ADDRESS, note: "", assigneeName: "客服乙476" });
  check("已完成预约不可改期",
    editCompleted.status >= 400 && errOf(editCompleted).includes("已完成"),
    errOf(editCompleted));
  const restored = dataOf(await action("setTicketAppointmentStatus",
    { ...A1, id: apptId, status: "scheduled" }));
  const cancelled = dataOf(await action("setTicketAppointmentStatus",
    { ...A2, id: apptId, status: "cancelled" }));
  const restored2 = dataOf(await action("setTicketAppointmentStatus",
    { ...A1, id: apptId, status: "scheduled" }));
  check("恢复待上门/取消/再恢复流转",
    restored.appointment?.status === "scheduled"
    && cancelled.appointment?.status === "cancelled"
    && restored2.appointment?.status === "scheduled",
    JSON.stringify({ r: restored.appointment?.status,
      c: cancelled.appointment?.status }));

  // D：合并迁入 + 已合并/已解决/子工单/低分守卫
  const c = await mkTicket(null, "保留工单476丙", A1, "客服甲476");
  const d = await mkTicket(null, "重复工单476丁", A1, "客服甲476");
  await action("saveTicketAppointment",
    { ...A1, ticketId: d.id, serviceType: "现场检测",
      startsAt: iso(now + 8 * H), endsAt: iso(now + 9 * H),
      address: "检测地址476号", note: "", assigneeName: "客服乙476" });
  const merged = dataOf(await action("mergeTickets",
    { ...S, sourceId: d.id, targetId: c.id }));
  const listC = dataOf(await action("listTicketAppointments",
    { ...S, ticketId: c.id }));
  const listD = dataOf(await action("listTicketAppointments",
    { ...S, ticketId: d.id }));
  check("合并迁入上门预约、源单回空",
    merged.movedAppointments === 1 && listC.total === 1
    && listD.total === 0,
    JSON.stringify({ m: merged.movedAppointments,
      c: listC.total, d: listD.total }));
  const mergedSave = await action("saveTicketAppointment",
    { ...S, ticketId: d.id, serviceType: "现场检测",
      startsAt: iso(now + 10 * H), endsAt: iso(now + 11 * H),
      address: "检测地址476号", note: "", assigneeName: "客服乙476" });
  check("已合并源单不可预约", mergedSave.status >= 400,
    errOf(mergedSave));
  await action("updateTicketStatus",
    { ...S, id: b.id, status: "已解决", agentName: "我" });
  const resolvedSave = await action("saveTicketAppointment",
    { ...A1, ticketId: b.id, serviceType: "安装调试",
      startsAt: iso(now + 12 * H), endsAt: iso(now + 13 * H),
      address: "另一地址476号", note: "", assigneeName: "客服乙476" });
  check("已解决工单不能新建上门预约",
    resolvedSave.status >= 400 && errOf(resolvedSave).includes("已解决"),
    errOf(resolvedSave));
  const child = dataOf(await action("saveTicket", { ...A1,
    title: "子工单476", description: "仓库确认", contact: "",
    priority: "普通", status: "待处理", conversationId: null,
    agentName: "客服甲476", parentId: c.id }));
  const childSave = await action("saveTicketAppointment",
    { ...S, ticketId: child.id, serviceType: "取件送件",
      startsAt: iso(now + 14 * H), endsAt: iso(now + 15 * H),
      address: "取件地址476号", note: "", assigneeName: "客服乙476" });
  check("子工单不能预约上门请到父单",
    childSave.status >= 400 && errOf(childSave).includes("子工单"),
    errOf(childSave));
  dbRun("UPDATE tickets SET source = 'low_rating' WHERE id = ?", b.id);
  dbRun("UPDATE tickets SET status = '处理中' WHERE id = ?", b.id);
  const lowSave = await action("saveTicketAppointment",
    { ...S, ticketId: b.id, serviceType: "安装调试",
      startsAt: iso(now + 16 * H), endsAt: iso(now + 17 * H),
      address: "另一地址476号", note: "", assigneeName: "客服乙476" });
  check("低分内部跟进单不能预约上门",
    lowSave.status >= 400 && errOf(lowSave).includes("内部跟进"),
    errOf(lowSave));
  dbRun("UPDATE tickets SET source = '' WHERE id = ?", b.id);

  // E：CSV 下一预约三列（无地址）+ 导回不伪造；开放 API
  const csvOut = dataOf(await action("exportTicketsCsv", S));
  check("工单 CSV 含下一上门预约三列且不带地址",
    (csvOut.csv ?? "").includes(
      "下一上门预约类型,下一上门预约开始,下一上门预约上门人")
    && (csvOut.csv ?? "").includes("空调检修工单476甲")
    && !(csvOut.csv ?? "").includes(ADDRESS),
    (csvOut.csv ?? "").slice(0, 300));
  const apptBefore = dbAll(
    "SELECT COUNT(*) AS n FROM ticket_appointments")[0]?.n;
  const csvIn = dataOf(await action("importTicketsCsv",
    { ...S, csv: csvOut.csv }));
  const apptAfter = dbAll(
    "SELECT COUNT(*) AS n FROM ticket_appointments")[0]?.n;
  check("带预约列 CSV 整份导回不重复建单不伪造预约",
    csvIn.imported === 0 && csvIn.invalid === 0
    && apptAfter === apptBefore,
    JSON.stringify({ csvIn, apptBefore, apptAfter }));
  const createdKey = dataOf(await action("createApiKey", { ...S,
    name: "上门同步476", scopes: ["tickets:read"],
    expiresInDays: 90 }));
  const openRes = await fetch(`${base}/open-api/v1/tickets?limit=500`,
    { headers: { "x-api-key": createdKey.apiKey ?? "" } });
  const openBody = await openRes.json().catch(() => ({}));
  const openItem = (openBody.items ?? []).find((t) => t.id === a.id);
  check("开放 API 同步下一预约类型时段上门人且无地址",
    openRes.status === 200
    && openItem?.nextAppointmentType === "上门维修"
    && Boolean(openItem?.nextAppointmentStartsAt)
    && openItem?.nextAppointmentAssignee === "客服乙476"
    && !JSON.stringify(openBody).includes(ADDRESS),
    JSON.stringify(openItem).slice(0, 300));

  // F：改名连带 + 停用清上门人 + 停用不可指派
  const accounts = dataOf(await action("listAccounts", S));
  const acctA2 = (accounts.items ?? [])
    .find((x) => x.agentName === "客服乙476");
  await action("updateAccount", { ...S, id: acctA2.id,
    name: "客服乙476新", role: "agent",
    email: "agent2-476@example.com" });
  const renamed = dbAll(
    "SELECT assignee_name FROM ticket_appointments WHERE id = ?",
    apptId);
  check("成员改名连带上门人",
    renamed[0]?.assignee_name === "客服乙476新",
    JSON.stringify(renamed));
  await action("createAccount", { ...S,
    account: "admin2-476@example.com", name: "管理员乙476",
    role: "admin", password: "Admin2Init476!" });
  const S2 = { sessionToken: await loginAs("admin2-476@example.com",
    "Admin2Init476!", "Admin2Pass476!") };
  await action("setAccountEnabled",
    { ...S, id: acctA2.id, enabled: false });
  const released = dbAll(
    "SELECT assignee_name FROM ticket_appointments WHERE id = ?",
    apptId);
  check("停用成员清待上门预约上门人并通知管理员改派",
    released[0]?.assignee_name === ""
    && (await noticesOf(S2)).includes("上门预约待改派"),
    JSON.stringify(released));
  const disabledAssign = await action("saveTicketAppointment",
    { ...A1, ticketId: a.id, serviceType: "上门维修",
      startsAt: iso(now + 20 * H), endsAt: iso(now + 21 * H),
      address: ADDRESS, note: "", assigneeName: "客服乙476新" });
  check("停用账号不能指派上门",
    disabledAssign.status >= 400
    && errOf(disabledAssign).includes("已停用"),
    errOf(disabledAssign));

  // G：演示隔离 + 清演示级联 + 删单级联
  await action("loadDemo", S);
  const withDemo = dataOf(await action("listTickets",
    { ...S, includeDemo: true }));
  const demoTicket = (withDemo.items ?? []).find((t) => t.isDemo);
  check("演示工单存在", Boolean(demoTicket),
    JSON.stringify(withDemo.items?.length));
  if (demoTicket) {
    const demoSave = await action("saveTicketAppointment",
      { ...S, ticketId: demoTicket.id, serviceType: "上门维修",
        startsAt: iso(now + 24 * H), endsAt: iso(now + 25 * H),
        address: "演示地址476号", note: "",
        assigneeName: "客服甲476" });
    check("演示工单不能预约上门",
      demoSave.status >= 400 && errOf(demoSave).includes("演示"),
      errOf(demoSave));
    dbRun("INSERT INTO ticket_appointments (ticket_id, service_type,"
      + " starts_at, ends_at, address, created_at, updated_at)"
      + " VALUES (?, '上门维修', ?, ?, '演示地址476号', ?, ?)",
      demoTicket.id, now + 24 * H, now + 25 * H, now, now);
    await action("clearDemo", S);
    const demoRows = dbAll(
      "SELECT COUNT(*) AS n FROM ticket_appointments"
      + " WHERE ticket_id = ?", demoTicket.id);
    check("清演示连带删预约行", demoRows[0]?.n === 0,
      JSON.stringify(demoRows));
  }
  await action("deleteTicket", { ...S, id: c.id });
  const deletedRows = dbAll(
    "SELECT COUNT(*) AS n FROM ticket_appointments"
    + " WHERE ticket_id = ?", c.id);
  check("删工单连带删预约行", deletedRows[0]?.n === 0,
    JSON.stringify(deletedRows));

  // H：审计只记编号不记地址
  const auditRows = dbAll("SELECT action, outcome, detail, target"
    + " FROM audit_logs WHERE action IN"
    + " ('saveTicketAppointment', 'setTicketAppointmentStatus')");
  check("预约保存/状态进操作审计且不记地址备注",
    auditRows.filter((r) => r.outcome === "success").length >= 5
    && auditRows.every((r) =>
      !String(r.detail).includes(ADDRESS)
      && !String(r.target).includes(ADDRESS)
      && !String(r.detail).includes("带备用滤芯476")),
    JSON.stringify(auditRows).slice(0, 300));
} catch (e) {
  failed++;
  console.log(`FAIL - 脚本异常 ${e instanceof Error ? e.stack : e}`);
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
