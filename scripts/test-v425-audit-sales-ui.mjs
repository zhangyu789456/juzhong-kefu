// v4.2.5 回归：工单批量处理（批量指派/改状态/改优先级）。
// 改前实测（v4.2.4 本地服务）：建 3 张待处理工单调
// batchUpdateTickets 直接 400 未知接口、状态原地不动，前端
// 工单页无多选。现单批最多 50 张逐条隔离失败，与单张入口
// 同口径（负责人权限/演示拒绝/状态向前/SLA 重算/汇总通知/
// 关联会话回流）。运行前先 build。
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
check("package.json 版本 4.2.5", JSON.parse(read("package.json")).version === "4.2.5");
check("update-core CURRENT_VERSION 4.2.5",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.2.5"'));
const site = read("website/index.html");
check("官网 v4.2.5 与 v4.2<em>.5</em> 且无旧版",
  site.includes("v4.2.5") && site.includes("v4.2<em>.5</em>") && !site.includes("4.2.4"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.2.5、无迁移至 0050",
  readme.includes("当前版本：**v4.2.5**") && readme.includes("## v4.2.5 发布说明")
  && readme.includes("无迁移（drizzle/0001–0050 不变）"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.2.5",
  actions.indexOf('version: "4.2.5"') > 0
  && actions.indexOf('version: "4.2.5"') < actions.indexOf('version: "4.2.4"'));
check("AGENTS.md v4.2.5 口径行",
  read("AGENTS.md").includes("（v4.2.5）：工单批量处理唯一口径"));
check("无新迁移（0051 不存在）",
  !existsSync(join(root, "drizzle/0051_batch_tickets.sql"))
  && existsSync(join(root, "drizzle/0050_knowledge_expiry.sql")));
check("服务端 batchUpdateTickets 逐条隔离+汇总通知+回流",
  actions.includes("batchUpdateTickets: defineAction")
  && actions.includes("有工单批量指派给你处理")
  && actions.includes("notifyLinkedTicketStatus(ctx, ticket, ticket.status, next)"));
const app = read("client/src/App.tsx");
check("前端工单多选批量面板",
  app.includes("ticketBatchSelected") && app.includes("批量指派")
  && app.includes("批量改状态") && app.includes("批量改优先级")
  && app.includes("演示工单不能批量操作"));
check("sdk-client 长动作登记 batchUpdateTickets",
  read("client/src/sdk-client.ts").includes('"batchUpdateTickets"'));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v425-"));
const port = 42570 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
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
      currentPassword: password, newPassword: "NewPass425!",
      confirmPassword: "NewPass425!" });
  }
  return l.sessionToken;
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass425!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.2.5", health?.version === "4.2.5", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass425!");
  const S = { sessionToken: admin };
  await action("createAccount", { ...S, account: "xiaowang425@example.com",
    name: "小王425", role: "agent", password: "InitPass425!" });
  await action("createAccount", { ...S, account: "xiaoli425@example.com",
    name: "小李425", role: "agent", password: "InitPass425!" });
  const wang = await loginAs("xiaowang425@example.com", "InitPass425!");
  const li = await loginAs("xiaoli425@example.com", "InitPass425!");
  const W = { sessionToken: wang }, L = { sessionToken: li };
  const noticesOf = async (tok) =>
    dataOf(await action("listNotifications", { sessionToken: tok }));
  const ticketOf = async (id) =>
    (dataOf(await action("listTickets", { ...S, includeDemo: true })).items ?? [])
      .find((t) => t.id === id) ?? {};
  const mkTicket = async (title, extra = {}) => dataOf(await action("saveTicket",
    { ...S, title, description: "晨间分诊425", priority: "普通",
      status: "待处理", ...extra })).id;

  // A：批量指派 3 张未认领工单给小王，只发一条汇总通知
  const ids = [await mkTicket("分诊425甲"), await mkTicket("分诊425乙"),
    await mkTicket("分诊425丙")];
  const dueBefore = (await ticketOf(ids[0])).slaResolveDueAt;
  const assign = dataOf(await action("batchUpdateTickets",
    { ...S, ids, action: "assign", toAgent: "小王425" }));
  check("批量指派 3 张全成功（改前 400 未知接口）",
    assign.ok === true && assign.succeeded.length === 3
    && assign.failed.length === 0, JSON.stringify(assign));
  const owners = [];
  for (const id of ids) owners.push((await ticketOf(id)).owner);
  check("批量指派后负责人均为小王425",
    owners.every((o) => o === "小王425"), owners.join(","));
  const wangN = await noticesOf(wang);
  check("批量指派只发一条汇总通知（张数+工单号）",
    wangN.total === 1 && wangN.items[0]?.title === "有工单批量指派给你处理"
    && wangN.items[0]?.body.includes("3 张工单")
    && ids.every((id) => wangN.items[0]?.body.includes(`#${id}`)),
    JSON.stringify(wangN));
  check("批量指派不通知无关客服与操作人",
    (await noticesOf(li)).total === 0 && (await noticesOf(admin)).total === 0);
  const evA = (await ticketOf(ids[0])).events ?? [];
  check("处理记录留批量指派痕迹",
    evA.some((e) => e.detail.includes("批量指派")), JSON.stringify(evA));

  // B：重复指派同一人逐条报已是负责人、不重复通知
  const assignDup = dataOf(await action("batchUpdateTickets",
    { ...S, ids, action: "assign", toAgent: "小王425" }));
  check("重复批量指派逐条失败且不重复通知",
    assignDup.succeeded.length === 0 && assignDup.failed.length === 3
    && assignDup.failed.every((f) => f.reason.includes("已经由"))
    && (await noticesOf(wang)).total === 1, JSON.stringify(assignDup));

  // C：负责人权限——小李不能批量推进小王的工单，小王本人可以
  const liBatch = dataOf(await action("batchUpdateTickets",
    { ...L, ids, action: "status", status: "处理中" }));
  check("他人批量改状态逐条被负责人权限拦",
    liBatch.succeeded.length === 0 && liBatch.failed.length === 3
    && liBatch.failed.every((f) => f.reason.includes("只有负责人或管理员"))
    && (await ticketOf(ids[0])).status === "待处理",
    JSON.stringify(liBatch));
  const wangBatch = dataOf(await action("batchUpdateTickets",
    { ...W, ids, action: "status", status: "处理中" }));
  check("负责人批量改状态全成功",
    wangBatch.ok === true && wangBatch.succeeded.length === 3
    && (await ticketOf(ids[1])).status === "处理中",
    JSON.stringify(wangBatch));
  const backBatch = dataOf(await action("batchUpdateTickets",
    { ...W, ids, action: "status", status: "待处理" }));
  const sameBatch = dataOf(await action("batchUpdateTickets",
    { ...W, ids, action: "status", status: "处理中" }));
  check("批量状态回退/同状态逐条报原因不假成功",
    backBatch.failed.length === 3
    && backBatch.failed.every((f) => f.reason.includes("只能向前流转"))
    && sameBatch.failed.length === 3
    && sameBatch.failed.every((f) => f.reason.includes("已经是")),
    JSON.stringify([backBatch, sameBatch]));

  // D：批量改优先级按建单时刻重算 SLA，同优先级逐条失败
  const priBatch = dataOf(await action("batchUpdateTickets",
    { ...W, ids, action: "priority", priority: "紧急" }));
  const rowD = await ticketOf(ids[0]);
  check("批量改紧急优先级且 SLA 解决到期提前重算",
    priBatch.succeeded.length === 3 && rowD.priority === "紧急"
    && dueBefore && rowD.slaResolveDueAt < dueBefore,
    JSON.stringify([priBatch, dueBefore, rowD.slaResolveDueAt]));
  const priDup = dataOf(await action("batchUpdateTickets",
    { ...W, ids, action: "priority", priority: "紧急" }));
  check("同优先级批量逐条报已经是",
    priDup.succeeded.length === 0 && priDup.failed.length === 3,
    JSON.stringify(priDup));

  // E：批量改状态回流关联会话访客进度
  const vs = dataOf(await action("visitorStart", { visitorName: "访客425" }));
  const linkedId = await mkTicket("关联425工单", { conversationId: vs.id });
  await action("batchUpdateTickets",
    { ...S, ids: [linkedId], action: "status", status: "处理中" });
  await action("batchUpdateTickets",
    { ...S, ids: [linkedId], action: "status", status: "已解决" });
  const convE = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken }));
  const bodiesE = (convE.messages ?? []).map((m) => m.body).join("\n");
  check("批量改状态逐张回流访客会话进度",
    bodiesE.includes(`工单 #${linkedId} 已开始处理`)
    && bodiesE.includes(`工单 #${linkedId} 已处理完成`), bodiesE);

  // F：混合批次逐条隔离——不存在/已关闭不拖垮同批成功项
  const closedId = await mkTicket("已关闭425工单", { status: "已关闭" });
  const openId = await mkTicket("待分派425工单");
  const mixed = dataOf(await action("batchUpdateTickets",
    { ...S, ids: [999999, closedId, openId, openId],
      action: "assign", toAgent: "小李425" }));
  check("混合批次逐条隔离（不存在/已关闭失败、去重后成功 1 张）",
    mixed.succeeded.length === 1 && mixed.succeeded[0] === openId
    && mixed.failed.length === 2
    && mixed.failed.some((f) => f.reason === "工单不存在")
    && mixed.failed.some((f) => f.reason.includes("已关闭"))
    && (await ticketOf(openId)).owner === "小李425",
    JSON.stringify(mixed));
  const badTarget = await action("batchUpdateTickets",
    { ...S, ids: [openId], action: "assign", toAgent: "不存在的人425" });
  check("指派对象不在团队整批拒绝",
    errOf(badTarget).includes("不在团队成员中"), JSON.stringify(badTarget.body));

  // G：演示工单不能批量操作
  await action("loadDemo", S);
  const demoTicket = (dataOf(await action("listTickets",
    { ...S, includeDemo: true })).items ?? []).find((t) => t.isDemo);
  check("演示工单样本存在", Boolean(demoTicket), JSON.stringify(demoTicket));
  if (demoTicket) {
    const demoBatch = dataOf(await action("batchUpdateTickets",
      { ...S, ids: [demoTicket.id], action: "assign", toAgent: "小王425" }));
    check("演示工单批量指派逐条拒绝且负责人不变",
      demoBatch.succeeded.length === 0 && demoBatch.failed.length === 1
      && demoBatch.failed[0].reason.includes("演示工单不能批量操作")
      && (await ticketOf(demoTicket.id)).owner === demoTicket.owner,
      JSON.stringify(demoBatch));
  }

  // H：单张入口原路径不变
  const single = dataOf(await action("updateTicketStatus",
    { ...W, id: ids[0], status: "已解决", agentName: "小王425" }));
  check("单张改状态原路径不变",
    single.ok === true && single.status === "已解决"
    && (await ticketOf(ids[0])).status === "已解决",
    JSON.stringify(single));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
