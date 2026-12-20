// v3.9.8 回归：工单转交通知新负责人。
// 改前实测：紧急工单转交小王后其 listNotifications total=0；
// 工单负责人权限下他人不能编辑/备注、SLA 持续计时，新负责人
// 不在工单页工单静默逾期。现 notifyTicketTransferred 发未读
// system 站内通知。运行前先 bun run build。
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
check("package.json 版本 3.9.8", JSON.parse(read("package.json")).version === "3.9.8");
check("update-core CURRENT_VERSION 3.9.8", read("server/src/update-core.ts").includes('CURRENT_VERSION = "3.9.8"'));
const site = read("website/index.html");
check("官网 v3.9.8 与 v3.9<em>.8</em> 且无旧版", site.includes("v3.9.8") && site.includes("v3.9<em>.8</em>") && !site.includes("v3.9.7"));
const readme = read("README.md");
check("README 当前版本与发布说明 v3.9.8", readme.includes("当前版本：**v3.9.8**") && readme.includes("## v3.9.8 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 3.9.8", actions.indexOf('version: "3.9.8"') > 0
  && actions.indexOf('version: "3.9.8"') < actions.indexOf('version: "3.9.7"'));
check("AGENTS.md v3.9.8 口径行", read("AGENTS.md").includes("（v3.9.8）：工单转交通知新负责人唯一口径"));
check("notifyTicketTransferred 接线 transferTicket", actions.includes("async function notifyTicketTransferred")
  && (actions.match(/await notifyTicketTransferred\(ctx/g) ?? []).length === 1);
check("listNotifications 描述含工单转交", actions.includes("待接手转接、工单转交"));
const app = read("client/src/App.tsx");
check("工单转交前端明示通知", app.includes("已发站内通知提醒处理")
  && app.includes("转交成功会给对方发站内通知提醒处理"));
const i18n = read("client/src/i18n.tsx");
check("工单页副标题中英文明示转交通知", i18n.includes("工单转交会给新负责人发站内通知提醒处理")
  && i18n.includes("Transferring a ticket notifies the new owner in-app"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动", site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言 ----
const work = mkdtempSync(join(tmpdir(), "juzhong-v398-"));
const port = 39860 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
    INITIAL_ADMIN_PASSWORD: "TestPass123!",
    LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
  stdio: ["ignore", "pipe", "pipe"] });
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => r.body.error ?? "";
async function loginAs(account, password) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword: "NewPass456!", confirmPassword: "NewPass456!" });
  }
  return l.sessionToken;
}
try {
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch {}
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 3.9.8", health?.version === "3.9.8", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  const S = { sessionToken: admin };
  await action("createAccount", { ...S, account: "xiaowang398@example.com",
    name: "小王", role: "agent", password: "InitPass456!" });
  await action("createAccount", { ...S, account: "xiaoli398@example.com",
    name: "小李", role: "agent", password: "InitPass456!" });
  const wang = await loginAs("xiaowang398@example.com", "InitPass456!");
  const li = await loginAs("xiaoli398@example.com", "InitPass456!");
  const W = { sessionToken: wang }, L = { sessionToken: li };
  const noticesOf = async (tok) => dataOf(await action("listNotifications", { sessionToken: tok }));
  const totalOf = async (tok) => (await noticesOf(tok)).total ?? -1;
  const ticketOf = async (id) => (dataOf(await action("listTickets", { ...S })).items ?? [])
    .find((t) => t.id === id) ?? {};

  /* 1 紧急工单转交：只通知新负责人 */
  const tk1 = dataOf(await action("saveTicket", { ...S, title: "退款398工单",
    description: "客户等退款", priority: "紧急", status: "待处理" }));
  await action("claimTicket", { ...S, id: tk1.id, agentName: "我" });
  const tr1 = dataOf(await action("transferTicket",
    { ...S, id: tk1.id, agentName: "我", toAgent: "小王" }));
  const wangN1 = await noticesOf(wang);
  check("转交通知新负责人（system/工单号/标题/优先级/状态）",
    tr1.owner === "小王" && wangN1.total === 1
    && wangN1.items[0]?.type === "system"
    && wangN1.items[0]?.title.includes("工单转交给你")
    && wangN1.items[0]?.body.includes(`工单 #${tk1.id}`)
    && wangN1.items[0]?.body.includes("退款398工单")
    && wangN1.items[0]?.body.includes("紧急")
    && wangN1.items[0]?.body.includes("待处理")
    && wangN1.items[0]?.conversationId == null,
    JSON.stringify(wangN1));
  check("转交不通知无关客服与操作人",
    (await totalOf(li)) === 0 && (await totalOf(admin)) === 0);
  const row1 = await ticketOf(tk1.id);
  check("转交后负责人变更且不记 SLA 首次响应（原路径不变）",
    row1.owner === "小王" && !row1.slaFirstResponseAt,
    JSON.stringify([row1.owner, row1.slaFirstResponseAt]));
  const liNote = await action("addTicketNote",
    { ...L, id: tk1.id, agentName: "小李", body: "我来处理398" });
  check("他人仍被负责人权限拦（通知是唯一提醒通道）",
    errOf(liNote).includes("只有负责人或管理员"), JSON.stringify(liNote.body));
  const wangNote = await action("addTicketNote",
    { ...W, id: tk1.id, agentName: "小王", body: "已收到398" });
  check("新负责人可处理工单", !errOf(wangNote), JSON.stringify(wangNote.body));

  /* 2 重复转交同一人拒绝、不重复通知 */
  const trDup = await action("transferTicket",
    { ...S, id: tk1.id, agentName: "我", toAgent: "小王" });
  check("已是负责人转交拒绝且不重复通知",
    Boolean(errOf(trDup)) && (await totalOf(wang)) === 1,
    JSON.stringify(trDup.body));
  await action("markNotificationsRead", { ...W, ids: [] });
  check("标已读后通知消失", (await totalOf(wang)) === 0);

  /* 3 关联对话工单转交：通知带 conversationId */
  const vs = dataOf(await action("visitorStart", { visitorName: "访客398" }));
  const tk2 = dataOf(await action("saveTicket", { ...S, title: "关联对话398工单",
    priority: "高", status: "处理中", conversationId: vs.id }));
  await action("claimTicket", { ...S, id: tk2.id, agentName: "我" });
  await action("transferTicket", { ...S, id: tk2.id, agentName: "我", toAgent: "小李" });
  const liN = await noticesOf(li);
  check("关联对话工单通知带对话号",
    liN.total === 1 && liN.items[0]?.conversationId === vs.id
    && liN.items[0]?.body.includes(`关联对话 #${vs.id}`),
    JSON.stringify(liN));
  await action("markNotificationsRead", { ...L, ids: [] });

  /* 4 负责人转回管理员：通知管理员 */
  await action("transferTicket", { ...W, id: tk1.id, agentName: "小王", toAgent: "我" });
  const adminN = await noticesOf(admin);
  check("转回管理员通知管理员本人",
    adminN.total === 1 && adminN.items[0]?.body.includes("小王 将工单"),
    JSON.stringify(adminN));
  await action("markNotificationsRead", { ...S, ids: [] });

  /* 5 管理员把他人所负责工单转给自己：不通知自己 */
  const tk3 = dataOf(await action("saveTicket", { ...S, title: "自转398工单",
    priority: "普通", status: "待处理" }));
  await action("claimTicket", { ...W, id: tk3.id, agentName: "小王" });
  const trSelf = dataOf(await action("transferTicket",
    { ...S, id: tk3.id, agentName: "我", toAgent: "我" }));
  check("管理员转给自己不自发通知",
    trSelf.owner === "我" && (await totalOf(admin)) === 0
    && (await totalOf(wang)) === 0,
    JSON.stringify(trSelf));

  /* 6 演示工单转交仍拒绝且不通知 */
  await action("loadDemo", { ...S });
  const tickets = dataOf(await action("listTickets", { ...S, includeDemo: true }));
  const demoTicket = (tickets.items ?? [])
    .find((t) => t.isDemo && !t.owner && t.status !== "已关闭");
  check("有未认领演示工单", Boolean(demoTicket),
    JSON.stringify(tickets.items?.map((t) => [t.title, t.owner, t.isDemo])));
  if (demoTicket) {
    await action("claimTicket", { ...S, id: demoTicket.id, agentName: "我" });
    const trDemo = await action("transferTicket",
      { ...S, id: demoTicket.id, agentName: "我", toAgent: "小王" });
    check("演示工单转交仍拒绝且不通知",
      errOf(trDemo).includes("演示工单不能转交")
      && (await totalOf(wang)) === 0,
      JSON.stringify(trDemo.body));
  }
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`test-v398: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
