// v4.4.5 回归：工单子工单（复杂售后拆分协作，父单等
// 子单全完成才能关）。改前实测（v4.4.4 本地服务）：建
// 父单后带 parentId 建「仓库确认退货」被静默吞掉建成
// 无关联独立工单，listTickets 无 parentId/子工单计数，
// 父单在子任务未处理时直接改已关闭成功。现只一层拆分、
// 父单三入口守卫、全部完成通知负责人、访客不能挂单、
// 演示不混挂、删父单子单解除保留。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { mkdtempSync } from "node:fs";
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
check("package.json 版本 4.4.5", JSON.parse(read("package.json")).version === "4.4.5");
check("update-core CURRENT_VERSION 4.4.5",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.4.5"'));
const site = read("website/index.html");
check("官网 v4.4.5 与 v4.4<em>.5</em> 且无旧版、含工单子工单说明",
  site.includes("v4.4.5") && site.includes("v4.4<em>.5</em>")
  && !site.includes("v4.4.4") && site.includes("工单子工单"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.4.5、迁移至 0061",
  readme.includes("当前版本：**v4.4.5**")
  && readme.includes("## v4.4.5 发布说明")
  && readme.includes("drizzle/0001–0061"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.4.5",
  actions.indexOf('version: "4.4.5"') > 0
  && actions.indexOf('version: "4.4.5"') < actions.indexOf('version: "4.4.4"'));
check("AGENTS.md v4.4.5 口径行",
  read("AGENTS.md").includes("（v4.4.5）：工单子工单唯一口径"));
check("唯一校验/守卫/通知助手接线（三入口共用守卫）",
  actions.includes("async function validateTicketParent")
  && actions.includes("async function assertParentCanResolve")
  && actions.includes("async function notifyParentChildrenDone")
  && (actions.match(/assertParentCanResolve\(ctx,/g) ?? []).length >= 3
  && (actions.match(/notifyParentChildrenDone\(ctx,/g) ?? []).length >= 4);
check("迁移 0061 双份同步",
  existsSync(join(root, "drizzle/0061_ticket_parent.sql"))
  && existsSync(join(root, "migrations/0061_ticket_parent.sql"))
  && read("drizzle/0061_ticket_parent.sql")
    === read("migrations/0061_ticket_parent.sql")
  && read("drizzle/0061_ticket_parent.sql").includes("parent_id"));
const app = read("client/src/App.tsx");
check("前端建子工单入口+父子徽标进度+详情子工单清单",
  app.includes("建子工单")
  && app.includes("子工单 · 父单 #")
  && app.includes("已完成")
  && app.includes("子工单（{t.childDone}/{t.childTotal} 已完成）"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v445-"));
const port = 44500 + Math.floor(Math.random() * 400);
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
      currentPassword: password, newPassword, confirmPassword: newPassword });
  }
  return l.sessionToken;
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass445!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.4.5", health?.version === "4.4.5", JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestPass445!", "NewPass445!") };
  await action("createAccount", { ...S, account: "a445@example.com",
    name: "客服甲445", role: "agent", password: "AgentInit445!" });
  await action("createAccount", { ...S, account: "b445@example.com",
    name: "客服乙445", role: "agent", password: "AgentInit445!" });
  const A = { sessionToken: await loginAs("a445@example.com", "AgentInit445!", "AgentPass445!") };
  const B = { sessionToken: await loginAs("b445@example.com", "AgentInit445!", "AgentPass445!") };

  const list = async (who = S, extra = {}) =>
    dataOf(await action("listTickets", { ...who, includeDemo: true, ...extra })).items ?? [];
  const byId = async (id, who = S) => (await list(who)).find((t) => t.id === id);
  const noticesOf = async (who) =>
    dataOf(await action("listNotifications", who)).items ?? [];

  // 父单 + 两张子工单（联系方式继承、归属下发、进度计数）
  const parent = dataOf(await action("saveTicket", { ...A,
    title: "复杂售后445：换货加退款加发票", description: "需仓库/财务协作",
    contact: "13800004445", priority: "高" })).id;
  await action("claimTicket", { ...A, id: parent, agentName: "客服甲445" });
  const c1 = dataOf(await action("saveTicket", { ...A,
    title: "仓库确认退货445", parentId: parent, priority: "普通" })).id;
  const c2 = dataOf(await action("saveTicket", { ...S,
    title: "财务退款445", parentId: parent, contact: "13900004445" })).id;
  check("子工单建成且父单进度 0/2、子单归属与联系方式继承",
    parent > 0 && c1 > 0 && c2 > 0
    && (await byId(parent))?.childTotal === 2
    && (await byId(parent))?.childOpen === 2
    && (await byId(parent))?.childDone === 0
    && (await byId(c1))?.parentId === parent
    && (await byId(c1))?.parentTitle.includes("复杂售后445")
    && (await byId(c1))?.contact === "13800004445"
    && (await byId(c2))?.contact === "13900004445"
    && (await byId(c1))?.conversationId === null);
  check("搜索父单标题能找到子工单",
    (await list(S, { search: "复杂售后445" })).some((t) => t.id === c1));
  check("父子双方处理记录留痕",
    (await byId(parent))?.events.some((e) => e.detail.includes(`新增子工单 #${c1}`))
    && (await byId(c1))?.events.some((e) => e.detail.includes("子工单")));

  // 权限与结构边界
  const byOther = await action("saveTicket", { ...B,
    title: "乙擅自拆单445", parentId: parent });
  check("他人名下父单下拆子工单拒绝", byOther.status >= 400, errOf(byOther));
  const grandChild = await action("saveTicket", { ...A,
    title: "孙工单445", parentId: c1 });
  check("子工单不能再拆子工单（只一层）",
    grandChild.status >= 400 && errOf(grandChild).includes("只拆一层"),
    errOf(grandChild));
  const selfParent = await action("saveTicket", { ...A, id: c1,
    title: "仓库确认退货445", parentId: c1, status: "待处理" });
  check("工单不能把自己设为父工单", selfParent.status >= 400, errOf(selfParent));
  const other = dataOf(await action("saveTicket", { ...S,
    title: "另一张普通工单445" })).id;
  const parentAsChild = await action("saveTicket", { ...S, id: parent,
    title: "复杂售后445：换货加退款加发票", contact: "13800004445",
    priority: "高", status: "处理中", parentId: other });
  check("已有子工单的单不能再挂为子工单",
    parentAsChild.status >= 400, errOf(parentAsChild));
  const ghostParent = await action("saveTicket", { ...S,
    title: "挂幽灵父单445", parentId: 999999 });
  check("父工单不存在拒绝", ghostParent.status >= 400, errOf(ghostParent));

  // 已有工单挂/摘
  const loose = dataOf(await action("saveTicket", { ...S,
    title: "待挂靠的发票工单445" })).id;
  await action("saveTicket", { ...S, id: loose,
    title: "待挂靠的发票工单445", status: "待处理", parentId: parent });
  check("已有工单可挂到父单下、进度变 0/3",
    (await byId(loose))?.parentId === parent
    && (await byId(parent))?.childTotal === 3);
  await action("saveTicket", { ...S, id: loose,
    title: "待挂靠的发票工单445", status: "待处理", parentId: null });
  check("解除子工单关系变独立工单、进度回 0/2 并留痕",
    (await byId(loose))?.parentId === null
    && (await byId(parent))?.childTotal === 2
    && (await byId(loose))?.events.some((e) => e.detail.includes("解除")));

  // 父单守卫三入口
  const closeQuick = await action("updateTicketStatus", { ...A,
    id: parent, status: "已关闭", agentName: "客服甲445" });
  check("快捷改状态：子工单未完成父单不能关闭",
    closeQuick.status >= 400 && errOf(closeQuick).includes("子工单未完成"),
    errOf(closeQuick));
  const closeEdit = await action("saveTicket", { ...A, id: parent,
    title: "复杂售后445：换货加退款加发票", contact: "13800004445",
    priority: "高", status: "已解决" });
  check("编辑保存：子工单未完成父单不能解决",
    closeEdit.status >= 400 && errOf(closeEdit).includes("子工单未完成"),
    errOf(closeEdit));
  const batch = dataOf(await action("batchUpdateTickets", { ...A,
    ids: [parent, c1], action: "status", status: "已解决" }));
  check("批量改状态：父单逐条失败保留、子工单同批成功",
    batch.failed?.some((f) => f.id === parent && f.reason.includes("子工单未完成"))
    && batch.succeeded?.includes(c1)
    && (await byId(parent))?.status !== "已解决"
    && (await byId(parent))?.childDone === 1,
    JSON.stringify(batch));
  check("子工单未全完成时不通知父单负责人",
    !(await noticesOf(A)).some((n) => n.title === "子工单全部完成，可推进父工单"));

  // 最后一张子工单由同事完成 -> 通知父单负责人、不通知操作人
  await action("updateTicketStatus", { ...B, id: c2,
    status: "已解决", agentName: "客服乙445" });
  check("子工单全部完成通知父单负责人、操作人不自通知",
    (await noticesOf(A)).some((n) => n.title === "子工单全部完成，可推进父工单"
      && n.body.includes(`#${parent}`))
    && !(await noticesOf(B)).some((n) => n.title === "子工单全部完成，可推进父工单"));
  const resolveParent = await action("updateTicketStatus", { ...A,
    id: parent, status: "已解决", agentName: "客服甲445" });
  const closeParent = await action("updateTicketStatus", { ...A,
    id: parent, status: "已关闭", agentName: "客服甲445" });
  check("子工单全完成后父单可解决并关闭",
    resolveParent.status === 200 && closeParent.status === 200
    && (await byId(parent))?.status === "已关闭");
  const underClosed = await action("saveTicket", { ...S,
    title: "关闭后拆单445", parentId: parent });
  check("已关闭父单不能再拆子工单",
    underClosed.status >= 400 && errOf(underClosed).includes("已关闭"),
    errOf(underClosed));

  // 访客隔离：留言 parentId 强制剥离；已关联对话工单不能改挂
  const openParent = dataOf(await action("saveTicket", { ...S,
    title: "访客隔离父单445", contact: "13700004445" })).id;
  const conv = dataOf(await action("visitorStart", {
    visitorName: "访客445", contact: "13600004445", channel: "网站" }));
  const visitorTicket = dataOf(await action("saveTicket", {
    visitorToken: conv.visitorToken, conversationId: conv.id,
    title: "访客留言445", parentId: openParent })).id;
  check("访客留言 parentId 被剥离、建成独立关联对话工单",
    visitorTicket > 0
    && (await byId(visitorTicket))?.parentId === null
    && (await byId(visitorTicket))?.conversationId === conv.id
    && (await byId(openParent))?.childTotal === 0);
  const attachLinked = await action("saveTicket", { ...S, id: visitorTicket,
    title: "访客留言445", status: "待处理", parentId: openParent });
  check("已关联对话工单不能改挂子工单",
    attachLinked.status >= 400 && errOf(attachLinked).includes("已关联对话"),
    errOf(attachLinked));
  const childWithConv = await action("saveTicket", { ...S,
    title: "带对话的子工单445", parentId: openParent, conversationId: conv.id });
  check("新建子工单带关联对话拒绝",
    childWithConv.status >= 400, errOf(childWithConv));

  // 演示隔离：演示父单子单同演示、真实单不能挂演示父单、清演示一并删
  const db = new Database(join(work, "data", "juzhong.db"));
  const nowMs = Date.now();
  const demoParent = Number(db.query(
    "INSERT INTO tickets (title, is_demo, created_at, updated_at) VALUES ('演示父单445', 1, ?, ?) RETURNING id")
    .get(nowMs, nowMs).id);
  const demoChild = dataOf(await action("saveTicket", { ...S,
    title: "演示子单445", parentId: demoParent })).id;
  check("演示父单的子工单继承演示标记",
    demoChild > 0 && (await byId(demoChild))?.isDemo === true
    && (await byId(demoChild))?.parentId === demoParent);
  const realUnderDemo = await action("saveTicket", { ...S, id: loose,
    title: "待挂靠的发票工单445", status: "待处理", parentId: demoParent });
  check("真实工单不能挂演示父单", realUnderDemo.status >= 400, errOf(realUnderDemo));
  await action("clearDemo", S);
  check("清演示删演示父子工单、真实工单保留",
    !(await byId(demoParent)) && !(await byId(demoChild))
    && Boolean(await byId(parent)));

  // 删父单：子工单解除保留
  const delParent = dataOf(await action("saveTicket", { ...S,
    title: "待删父单445" })).id;
  const orphan = dataOf(await action("saveTicket", { ...S,
    title: "删父单后保留的子单445", parentId: delParent })).id;
  await action("deleteTicket", { ...S, id: delParent });
  check("删父单子工单解除关系保留并留痕",
    !(await byId(delParent))
    && (await byId(orphan))?.parentId === null
    && (await byId(orphan))?.events.some((e) => e.detail.includes("已被管理员删除")));

  // 子工单上限 100
  const capParent = dataOf(await action("saveTicket", { ...S,
    title: "上限父单445" })).id;
  const ins = db.prepare(
    "INSERT INTO tickets (title, parent_id, created_at, updated_at) VALUES (?, ?, ?, ?)");
  for (let i = 0; i < 100; i++) ins.run(`上限子单445-${i}`, capParent, nowMs, nowMs);
  const overCap = await action("saveTicket", { ...S,
    title: "第101张子单445", parentId: capParent });
  check("单父单子工单上限 100 张",
    overCap.status >= 400 && errOf(overCap).includes("上限"),
    errOf(overCap));
  db.close();

  // CSV 导出含父工单ID列
  const csv = dataOf(await action("exportTicketsCsv", { ...S }));
  check("工单 CSV 导出含父工单ID列与子单行",
    csv.csv?.includes("父工单ID")
    && csv.csv?.includes("仓库确认退货445")
    && csv.csv?.includes(`,${parent},`));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
