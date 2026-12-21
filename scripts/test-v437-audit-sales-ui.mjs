// v4.3.7 回归：客户数据擦除（隐私删除权）。
// 改前实测（v4.3.6 本地服务）：建客户会话后调
// previewCustomerErasure/eraseCustomerData 均 400 未知接口、
// 前端零引用，客户要求删数据无入口。现客户详情画像管理员
// 危险区先预览计数/拦截/保账保留，再输姓名确认整批擦除。
// 运行前先 build。
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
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
check("package.json 版本 4.3.7", JSON.parse(read("package.json")).version === "4.3.7");
check("update-core CURRENT_VERSION 4.3.7",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.3.7"'));
const site = read("website/index.html");
check("官网 v4.3.7 与 v4.3<em>.7</em> 且无旧版",
  site.includes("v4.3.7") && site.includes("v4.3<em>.7</em>")
  && !site.includes("v4.3.6"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.3.7、无迁移至 0055",
  readme.includes("当前版本：**v4.3.7**")
  && readme.includes("## v4.3.7 发布说明")
  && readme.includes("drizzle/0001–0055 不变"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.3.7",
  actions.indexOf('version: "4.3.7"') > 0
  && actions.indexOf('version: "4.3.7"') < actions.indexOf('version: "4.3.6"'));
check("AGENTS.md v4.3.7 口径行",
  read("AGENTS.md").includes("（v4.3.7）：客户数据擦除唯一口径"));
check("无新迁移 0056",
  !existsSync(join(root, "drizzle/0056_customer_erasure.sql"))
  && !existsSync(join(root, "migrations/0056_customer_erasure.sql")));
check("擦除两接口与共用计划接线",
  actions.includes("previewCustomerErasure: defineAction")
  && actions.includes("eraseCustomerData: defineAction")
  && actions.includes("collectCustomerErasure"));
const runner = read("server/src/runner.ts");
check("擦除进审计清单、预览只读",
  runner.includes('eraseCustomerData: "擦除客户数据"')
  && runner.includes('"previewCustomerErasure"'));
const app = read("client/src/App.tsx");
check("前端客户擦除危险区",
  app.includes("function CustomerErasurePanel")
  && app.includes("客户数据擦除（隐私删除）")
  && app.includes("预览擦除范围")
  && app.includes("既有备份不会被回写修改")
  && app.includes("确认擦除（不可撤销）"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v437-"));
const port = 44137 + Math.floor(Math.random() * 400);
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
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass437!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.3.7", health?.version === "4.3.7", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass437!", "NewPass437!");
  const S = { sessionToken: admin };
  await action("createAccount", { ...S, account: "a437@example.com",
    name: "客服甲437", role: "agent", password: "AgentInit437!" });
  const tokA = await loginAs("a437@example.com", "AgentInit437!", "AgentPass437!");

  // 客户甲：两条同会员会话（异写法）+ 备注/工单/等级/黑名单
  const a1 = dataOf(await action("visitorStart",
    { visitorName: "擦除客户437", memberId: "M437", contact: "13800000437" }));
  const a2 = dataOf(await action("visitorStart",
    { visitorName: "擦除客户437", memberId: "m437", contact: "+86 138-0000-0437" }));
  await action("visitorSend", { conversationId: a1.id,
    visitorToken: a1.visitorToken, body: "绝密订单问题437甲" });
  await action("visitorSend", { conversationId: a2.id,
    visitorToken: a2.visitorToken, body: "绝密地址问题437乙" });
  await action("addInternalNote", { ...S, conversationId: a1.id,
    body: "内部备注437" });
  const ticket = dataOf(await action("saveTicket", { ...S,
    title: "擦除客户工单437", conversationId: a1.id }));
  const orphanTicket = dataOf(await action("saveTicket", { ...S,
    title: "同联系方式工单437", contact: "+86 138-0000-0437" }));
  await action("setMemberLevel", { ...S, name: "擦除客户437", level: 2 });
  await action("blockVisitor", { ...S, conversationId: a1.id, days: 30 });
  // 客户乙：隔离对照，不应被擦除波及
  const b1 = dataOf(await action("visitorStart",
    { visitorName: "保留客户437", memberId: "B437", contact: "13900000437" }));
  await action("visitorSend", { conversationId: b1.id,
    visitorToken: b1.visitorToken, body: "保留客户问题437" });
  // 同名两位：擦一位等级键保留给另一位
  const c1 = dataOf(await action("visitorStart",
    { visitorName: "同名客户437", memberId: "C437" }));
  const d1 = dataOf(await action("visitorStart",
    { visitorName: "同名客户437", memberId: "D437" }));
  await action("setMemberLevel", { ...S, name: "同名客户437", level: 3 });

  // 已结清转账保账 + 进行中通话拦截（直插夹具行）
  const db = new Database(join(work, "data", "juzhong.db"));
  const now = Date.now();
  db.query(`INSERT INTO chat_transfers
    (conversation_id, sender_role, sender_name, receiver_name, kind,
     amount_cents, message, status, created_at)
    VALUES (?, 'visitor', '擦除客户437', '客服', 'transfer', 100, '', 'paid', ?)`)
    .run(a1.id, now);
  const callId = Number(db.query(`INSERT INTO call_sessions
    (conversation_id, type, caller_role, caller_name, status, created_at)
    VALUES (?, 'voice', 'visitor', '擦除客户437', 'accepted', ?)
    RETURNING id`).get(a1.id, now).id);

  // 权限：普通客服预览/擦除均被拒
  const agentPreview = await action("previewCustomerErasure",
    { sessionToken: tokA, customerKey: "member:m437" });
  check("普通客服预览擦除被拒", agentPreview.status !== 200,
    String(agentPreview.status));
  const agentErase = await action("eraseCustomerData",
    { sessionToken: tokA, customerKey: "member:m437", confirmName: "擦除客户437" });
  check("普通客服擦除被拒", agentErase.status !== 200, String(agentErase.status));

  // 预览计数与拦截/保账明示
  const preview = dataOf(await action("previewCustomerErasure",
    { ...S, customerKey: "member:M437" }));
  check("预览计数（2 会话/2 工单/1 备注/等级 1）",
    preview.conversations === 2 && preview.tickets === 2
    && preview.notes === 1 && preview.memberLevelEntries === 1
    && preview.messages >= 2,
    JSON.stringify(preview));
  check("预览明示通话拦截与财务/黑名单保留",
    preview.blockers.some((x) => x.includes("通话"))
    && preview.financeRetained === 1 && preview.blocklistRetained >= 1,
    JSON.stringify(preview));

  // 拦截中执行：拒绝且数据完好
  const blocked = await action("eraseCustomerData",
    { ...S, customerKey: "member:m437", confirmName: "擦除客户437" });
  check("进行中通话拦截擦除", blocked.status !== 200
    && JSON.stringify(blocked.body).includes("通话"),
    JSON.stringify(blocked.body).slice(0, 200));
  const stillThere = dataOf(await action("listCustomers", { ...S, search: "擦除客户437" }));
  check("拦截后客户仍在", (stillThere.items ?? []).length === 1);

  // 通话结束、确认姓名写错：拒绝且数据完好
  db.query("UPDATE call_sessions SET status='ended' WHERE id=?").run(callId);
  const wrongName = await action("eraseCustomerData",
    { ...S, customerKey: "member:m437", confirmName: "别人437" });
  check("确认姓名不一致拒绝擦除", wrongName.status !== 200
    && JSON.stringify(wrongName.body).includes("不一致"));
  check("写错姓名后客户仍在",
    (dataOf(await action("listCustomers", { ...S, search: "擦除客户437" })).items ?? []).length === 1);

  // 正确擦除
  const erased = dataOf(await action("eraseCustomerData",
    { ...S, customerKey: "member:m437", confirmName: "擦除客户437" }));
  check("擦除成功回计数",
    erased.ok === true && erased.conversations === 2 && erased.tickets === 2,
    JSON.stringify(erased));
  check("擦除后客户列表无此客户",
    (dataOf(await action("listCustomers", { ...S, search: "擦除客户437" })).items ?? []).length === 0);
  const profile = dataOf(await action("getCustomerProfile",
    { ...S, customerKey: "member:m437" }));
  check("擦除后客户画像为空", profile.customer === null);
  const convGone = await action("getConversation", { ...S, id: a1.id });
  check("擦除后会话读不到", convGone.status !== 200
    || dataOf(convGone).conversation == null,
    JSON.stringify(convGone.body).slice(0, 160));
  const search = dataOf(await action("searchAll",
    { ...S, keyword: "绝密订单问题437" }));
  check("擦除后全文搜索无正文残留",
    (search.items ?? []).length === 0 && search.total === 0,
    JSON.stringify(search).slice(0, 200));
  const ticketsLeft = dataOf(await action("listTickets", S)).items ?? [];
  check("关联与同联系方式工单已删",
    !ticketsLeft.some((t) => [ticket.id, orphanTicket.id].includes(t.id)));
  const again = await action("eraseCustomerData",
    { ...S, customerKey: "member:m437", confirmName: "擦除客户437" });
  check("重复擦除明示客户不存在", again.status !== 200
    && JSON.stringify(again.body).includes("不存在"));

  // 隔离：保留客户与同名另一位完好，等级键保留
  const kept = dataOf(await action("listCustomers", { ...S, search: "保留客户437" }));
  check("保留客户不受波及", (kept.items ?? []).length === 1);
  const previewC = dataOf(await action("previewCustomerErasure",
    { ...S, customerKey: "member:c437" }));
  check("同名客户预览等级键保留（不误伤另一位）",
    previewC.memberLevelEntries === 0, JSON.stringify(previewC));
  await action("eraseCustomerData",
    { ...S, customerKey: "member:c437", confirmName: "同名客户437" });
  const dLeft = dataOf(await action("listCustomers", { ...S, search: "同名客户437" }));
  check("同名另一位仍在且等级保留",
    (dLeft.items ?? []).length === 1 && dLeft.items[0].memberLevel === 3,
    JSON.stringify(dLeft.items));

  // 审计：成功/失败都记，只记计数不记客户标识
  const audit = dataOf(await action("listAuditLogs", { ...S, search: "擦除" })).items ?? [];
  const eraseLogs = audit.filter((i) => i.action === "eraseCustomerData");
  check("擦除审计成功与失败都有",
    eraseLogs.some((i) => i.outcome === "success")
    && eraseLogs.some((i) => i.outcome === "failure"),
    JSON.stringify(eraseLogs.map((i) => i.outcome)));
  check("审计不含客户姓名/联系方式/会员标识",
    !JSON.stringify(eraseLogs).includes("擦除客户437")
    && !JSON.stringify(eraseLogs).includes("13800000437")
    && !JSON.stringify(eraseLogs).toLowerCase().includes("m437"),
    JSON.stringify(eraseLogs).slice(0, 300));
  check("审计成功详情含删除计数",
    eraseLogs.some((i) => i.outcome === "success"
      && i.detail.includes("conversations=2")),
    JSON.stringify(eraseLogs.map((i) => i.detail)));
  db.close();
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
