// v4.3.5 回归：工单 SLA 临期/逾期主动提醒。
// 改前实测（v4.3.4 本地服务）：紧急工单（首响 0.1 小时）临期、
// 回拨到期逾期后，负责人与管理员站内通知均为 0——SLA 只有
// 工单列表胶囊，不打开工单页就静默逾期。
// 现通知轮询/工单列表懒扫描 scanTicketSlaReminders：首响与
// 解决两到期点分别临期/逾期各提醒一次（标记认领防重复），
// 负责人未停用只通知负责人，未认领/负责人停用通知管理员，
// 已解决/演示不提醒。运行前先 build。回拨到期用 bun:sqlite
// 直改临时库（模拟时间流逝），不走任何生产路径。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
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
check("package.json 版本 4.3.5", JSON.parse(read("package.json")).version === "4.3.5");
check("update-core CURRENT_VERSION 4.3.5",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.3.5"'));
const site = read("website/index.html");
check("官网 v4.3.5 与 v4.3<em>.5</em> 且无旧版",
  site.includes("v4.3.5") && site.includes("v4.3<em>.5</em>")
  && !site.includes("v4.3.4"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.3.5、迁移至 0055",
  readme.includes("当前版本：**v4.3.5**")
  && readme.includes("## v4.3.5 发布说明")
  && readme.includes("0055_ticket_sla_reminders.sql"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.3.5",
  actions.indexOf('version: "4.3.5"') > 0
  && actions.indexOf('version: "4.3.5"') < actions.indexOf('version: "4.3.4"'));
check("AGENTS.md v4.3.5 口径行",
  read("AGENTS.md").includes("（v4.3.5）：工单 SLA 临期/逾期主动提醒唯一口径"));
check("迁移 0055 双份一致",
  read("drizzle/0055_ticket_sla_reminders.sql")
    === read("migrations/0055_ticket_sla_reminders.sql")
  && read("drizzle/0055_ticket_sla_reminders.sql").includes("sla_reminded_keys"));
check("服务端扫描唯一口径+两入口接线",
  actions.includes("async function scanTicketSlaReminders")
  && (actions.match(/await scanTicketSlaReminders\(ctx\)/g) ?? []).length === 2);
const app = read("client/src/App.tsx");
check("前端设置页 SLA 主动提醒说明",
  app.includes("系统还会主动发站内通知提醒负责人"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v435-"));
const port = 44135 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
  }
  return l.sessionToken;
}
const noticesOf = async (tok) =>
  dataOf(await action("listNotifications", { sessionToken: tok }));
const slaNotices = (n, ticketId) => (n.items ?? []).filter((i) =>
  i.title.startsWith("工单 SLA") && i.body.includes(`工单 #${ticketId}「`));
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass435!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.3.5", health?.version === "4.3.5", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass435!", "NewPass435!");
  const S = { sessionToken: admin };
  const toks = {};
  for (const [acc, name] of [["a435@example.com", "客服甲435"],
      ["b435@example.com", "客服乙435"]]) {
    await action("createAccount", { ...S, account: acc, name,
      role: "agent", password: "AgentInit435!" });
    toks[name] = await loginAs(acc, "AgentInit435!", "AgentPass435!");
  }
  const tokA = toks["客服甲435"], tokB = toks["客服乙435"];
  // 紧急首响 0.1 小时（6 分钟，临期阈值下限 15 分钟→建单即临期）、解决 4 小时不临期
  const settings = dataOf(await action("getSettings", S)).settings;
  settings.sla = { ...settings.sla, 紧急: { firstResponseHours: 0.1, resolveHours: 4 } };
  check("保存 SLA 设置", (await action("saveSettings", { ...S, settings })).status === 200);

  // T1 紧急认领给甲 → 甲收首响临期，管理员/乙不收，重复轮询不重复
  const t1 = dataOf(await action("saveTicket", { ...S, title: "紧急工单435", priority: "紧急" }));
  await action("claimTicket", { sessionToken: tokA, id: t1.id, agentName: "客服甲435" });
  let nA = await noticesOf(tokA);
  check("临期提醒负责人（首响）",
    slaNotices(nA, t1.id).length === 1
    && slaNotices(nA, t1.id)[0].title === "工单 SLA 即将到期"
    && slaNotices(nA, t1.id)[0].body.includes("首次响应到期"),
    JSON.stringify(nA.items?.map((i) => i.title)));
  const totalA1 = nA.total;
  nA = await noticesOf(tokA);
  check("重复轮询不重复提醒", nA.total === totalA1 && slaNotices(nA, t1.id).length === 1);
  check("负责人未停用时管理员不收", slaNotices(await noticesOf(admin), t1.id).length === 0);
  check("无关客服不收", slaNotices(await noticesOf(tokB), t1.id).length === 0);

  // 回拨首响到期到过去 → 甲收逾期，重复不刷屏
  const db = new Database(join(work, "data", "juzhong.db"));
  db.query("UPDATE tickets SET sla_first_response_due_at = ? WHERE id = ?")
    .run(Date.now() - 3600 * 1000, t1.id);
  nA = await noticesOf(tokA);
  check("逾期提醒负责人",
    slaNotices(nA, t1.id).length === 2
    && slaNotices(nA, t1.id).some((i) => i.title === "工单 SLA 已逾期"),
    JSON.stringify(slaNotices(nA, t1.id).map((i) => i.title)));
  const totalA2 = nA.total;
  nA = await noticesOf(tokA);
  check("逾期重复轮询不重复", nA.total === totalA2);

  // T2 紧急未认领 → 管理员收临期，甲乙不收
  const t2 = dataOf(await action("saveTicket", { ...S, title: "未认领紧急435", priority: "紧急" }));
  const nAdmin = await noticesOf(admin);
  check("未认领提醒管理员",
    slaNotices(nAdmin, t2.id).length === 1
    && slaNotices(nAdmin, t2.id)[0].body.includes("尚未认领"),
    JSON.stringify(nAdmin.items?.map((i) => i.title)));
  check("未认领不通知普通客服",
    slaNotices(await noticesOf(tokA), t2.id).length === 0
    && slaNotices(await noticesOf(tokB), t2.id).length === 0);

  // T3 普通优先级（首响 8 小时/解决 24 小时）未进临期阈值 → 不提醒
  const t3 = dataOf(await action("saveTicket", { ...S, title: "普通工单435", priority: "普通" }));
  await action("claimTicket", { sessionToken: tokA, id: t3.id, agentName: "客服甲435" });
  check("未临期不提醒", slaNotices(await noticesOf(tokA), t3.id).length === 0);

  // T3 改优先级普通→紧急重算到期 → 按新到期点提醒甲
  await action("saveTicket", { sessionToken: tokA, id: t3.id,
    title: "普通工单435", priority: "紧急", status: "待处理" });
  check("改优先级重算到期后重新提醒",
    slaNotices(await noticesOf(tokA), t3.id).length === 1);

  // T4 紧急认领给乙后停用乙 → 管理员收提醒（无人能处理不静默）
  const t4 = dataOf(await action("saveTicket", { ...S, title: "停用负责人435", priority: "紧急" }));
  await action("claimTicket", { sessionToken: tokB, id: t4.id, agentName: "客服乙435" });
  const accounts = dataOf(await action("listAccounts", S)).items ?? [];
  const accB = accounts.find((a) => a.name === "客服乙435");
  await action("setAccountEnabled", { ...S, id: accB.id, enabled: false });
  check("负责人停用提醒管理员",
    slaNotices(await noticesOf(admin), t4.id).length >= 1,
    JSON.stringify((await noticesOf(admin)).items?.map((i) => i.body)));

  // T5 紧急认领后直接解决 → 不提醒
  const t5 = dataOf(await action("saveTicket", { ...S, title: "已解决紧急435", priority: "紧急" }));
  await action("claimTicket", { sessionToken: tokA, id: t5.id, agentName: "客服甲435" });
  await action("updateTicketStatus", { sessionToken: tokA, id: t5.id, status: "处理中", agentName: "客服甲435" });
  await action("updateTicketStatus", { sessionToken: tokA, id: t5.id, status: "已解决", agentName: "客服甲435" });
  check("已解决不提醒", slaNotices(await noticesOf(tokA), t5.id).length === 0);

  // 演示工单逾期不提醒（直插临时库模拟演示数据）
  const past = Date.now() - 3600 * 1000;
  const demo = db.query(`INSERT INTO tickets (title, priority, status, owner, is_demo,
    sla_first_response_due_at, sla_resolve_due_at, created_at, updated_at)
    VALUES ('演示逾期435', '紧急', '待处理', '客服甲435', 1, ?, ?, ?, ?) RETURNING id`)
    .get(past, past, past, past);
  check("演示工单不提醒", slaNotices(await noticesOf(tokA), demo.id).length === 0);
  db.close();

  // 访客/无凭证无通知入口
  const v = dataOf(await action("visitorStart", { visitorName: "访客435" }));
  const noAuth = await action("listNotifications", { sessionToken: "" });
  check("无凭证读通知被拒", noAuth.status !== 200, String(noAuth.status));
  check("访客建会话不带 SLA 内部字段", !JSON.stringify(v).includes("slaReminded"));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
