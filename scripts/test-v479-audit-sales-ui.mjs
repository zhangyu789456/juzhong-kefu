// v4.7.9 回归：工单依赖关系（先修好再补偿，跨工
// 单先后顺序系统管、前置未完成不能办结）。改前实
// 测（v4.7.8 本地服务）：setTicketDependency/
// listTicketDependencies 均回 400 未知接口、工单
// 列表无依赖字段，前置单待处理时后置单直接改已
// 解决成功。现依赖只经两动作，三入口办结守卫、
// 成环拒绝、合并/删除/清演示连带、CSV/开放 API
// 同步。运行前先 build。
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
check("package.json 版本 4.7.9",
  JSON.parse(read("package.json")).version === "4.7.9");
check("update-core CURRENT_VERSION 4.7.9",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.7.9"'));
const site = read("website/index.html");
check("官网 v4.7.9 与 v4.7<em>.9</em> 且无旧版、含工单依赖功能行",
  site.includes("v4.7.9") && site.includes("v4.7<em>.9</em>")
  && !site.includes("4.7.8") && site.includes("工单依赖关系"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.7.9、迁移至 0093",
  readme.includes("当前版本：**v4.7.9**")
  && readme.includes("## v4.7.9 发布说明")
  && readme.includes("0093_ticket_dependencies.sql")
  && readme.includes("drizzle/0001–0093"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.7.9",
  actions.indexOf('version: "4.7.9"') > 0
  && actions.indexOf('version: "4.7.9"')
    < actions.indexOf('version: "4.7.8"'));
check("AGENTS.md v4.7.9 口径行",
  read("AGENTS.md").includes("（v4.7.9）：工单依赖关系唯一口径"));
check("唯一口径接线（两动作/办结守卫/成环/解除通知/合并迁入）",
  actions.includes("setTicketDependency: defineAction")
  && actions.includes("listTicketDependencies: defineAction")
  && actions.includes("assertTicketDependenciesDone")
  && actions.includes("wouldCreateTicketDependencyCycle")
  && actions.includes("notifyUnblockedDependents")
  && actions.includes("movedDependencies"));
check("迁移 0093 双份一致且建依赖表与同对唯一索引",
  existsSync(join(root, "drizzle/0093_ticket_dependencies.sql"))
  && existsSync(join(root, "migrations/0093_ticket_dependencies.sql"))
  && read("drizzle/0093_ticket_dependencies.sql")
    === read("migrations/0093_ticket_dependencies.sql")
  && read("drizzle/0093_ticket_dependencies.sql")
    .includes("CREATE TABLE ticket_dependencies")
  && read("drizzle/0093_ticket_dependencies.sql")
    .includes("idx_ticket_dependencies_pair"));
const runner = read("server/src/runner.ts");
check("runner 审计登记依赖、清单只读、开放 API 依赖字段",
  runner.includes('setTicketDependency: "设置工单依赖"')
  && runner.includes('"listTicketDependencies"')
  && runner.includes("dependencyIds")
  && runner.includes("openDependencyCount"));
const app = read("client/src/App.tsx");
check("前端被阻塞页签/胶囊/依赖区",
  app.includes("api.setTicketDependency")
  && app.includes("api.listTicketDependencies")
  && app.includes('"被阻塞"')
  && app.includes("blockedOnly: true")
  && app.includes("工单依赖"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v479-"));
const dataDir = join(work, "data");
const port = 47960 + Math.floor(Math.random() * 200);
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
function dbAll(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { return db.query(sql).all(...params); } finally { db.close(); }
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit479!",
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
  check("/health 版本 4.7.9", health?.version === "4.7.9",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit479!",
    "AdminPass479!") };
  for (const [acct, name, pw] of [
    ["agent1-479@example.com", "客服甲479", "Agent1Init479!"],
    ["agent2-479@example.com", "客服乙479", "Agent2Init479!"],
    ["agent3-479@example.com", "客服丙479", "Agent3Init479!"],
  ]) {
    await action("createAccount", { ...S, account: acct, name,
      role: "agent", password: pw });
  }
  const A1 = { sessionToken: await loginAs("agent1-479@example.com",
    "Agent1Init479!", "Agent1Pass479!") };
  const A2 = { sessionToken: await loginAs("agent2-479@example.com",
    "Agent2Init479!", "Agent2Pass479!") };
  const A3 = { sessionToken: await loginAs("agent3-479@example.com",
    "Agent3Init479!", "Agent3Pass479!") };
  const mkTicket = async (title, ownerTok, ownerName, contact) => {
    const t = dataOf(await action("saveTicket", { ...S,
      title, description: "售后处理479",
      contact: contact ?? "visit479@example.com",
      priority: "普通", status: "处理中", agentName: "" }));
    if (ownerTok) {
      await action("claimTicket",
        { ...ownerTok, id: t.id, agentName: ownerName });
    }
    return t;
  };
  const noticesOf = async (tok) =>
    JSON.stringify(dataOf(await action("listNotifications", tok)));
  const listItem = async (id, extra = {}) => {
    const l = dataOf(await action("listTickets",
      { ...S, includeDemo: true, ...extra }));
    return { list: l, item: (l.items ?? []).find((t) => t.id === id) };
  };

  // A：设置依赖 + 幂等 + 清单 + 通知前置负责人
  const pre = await mkTicket("先修好设备479", A2, "客服乙479");
  const post = await mkTicket("修好后再发补偿479", A1, "客服甲479");
  await action("setTicketWatcher",
    { ...A3, ticketId: post.id, watching: true });
  const outsider = await action("setTicketDependency",
    { ...A3, ticketId: post.id, dependsOnTicketId: pre.id,
      blocked: true });
  const selfDep = await action("setTicketDependency",
    { ...A1, ticketId: post.id, dependsOnTicketId: post.id,
      blocked: true });
  check("非负责人设置/自依赖拒绝",
    outsider.status >= 400 && errOf(outsider).includes("只有负责人或管理员")
    && selfDep.status >= 400 && errOf(selfDep).includes("不能依赖它自己"),
    [errOf(outsider), errOf(selfDep)].join(" | "));
  const set1 = dataOf(await action("setTicketDependency",
    { ...A1, ticketId: post.id, dependsOnTicketId: pre.id,
      blocked: true }));
  const set2 = dataOf(await action("setTicketDependency",
    { ...A1, ticketId: post.id, dependsOnTicketId: pre.id,
      blocked: true }));
  check("负责人设置依赖成功、重复添加幂等",
    set1.ok === true && set1.changed === true
    && set1.dependencyCount === 1 && set1.openDependencyCount === 1
    && set2.changed === false && set2.dependencyCount === 1,
    JSON.stringify({ set1, set2 }));
  const deps = dataOf(await action("listTicketDependencies",
    { ...A3, ticketId: post.id }));
  const dependents = dataOf(await action("listTicketDependencies",
    { ...S, ticketId: pre.id }));
  check("清单回前置未满足与后置等待",
    deps.total === 1 && deps.openDependencyCount === 1
    && deps.dependencies[0]?.dependsOnTicketId === pre.id
    && deps.dependencies[0]?.satisfied === false
    && dependents.dependents[0]?.ticketId === post.id,
    JSON.stringify({ deps, dependents }).slice(0, 400));
  check("添加通知前置负责人",
    (await noticesOf(A2)).includes("有工单在等你的工单先完成"));

  // B：三入口办结守卫 + 被阻塞页签/搜索/计数
  const single = await action("updateTicketStatus",
    { ...A1, id: post.id, status: "已解决", agentName: "客服甲479" });
  const edit = await action("saveTicket", { ...A1, id: post.id,
    title: "修好后再发补偿479", description: "售后处理479",
    contact: "visit479@example.com", priority: "普通",
    status: "已解决", agentName: "客服甲479" });
  const batch = dataOf(await action("batchUpdateTickets",
    { ...S, ids: [post.id], action: "status", status: "已解决" }));
  check("单条/编辑/批量三入口办结均被依赖守卫拦截",
    single.status >= 400 && errOf(single).includes("前置工单未完成")
    && edit.status >= 400 && errOf(edit).includes("前置工单未完成")
    && batch.succeeded.length === 0 && batch.failed.length === 1
    && batch.failed[0].reason.includes("前置工单未完成"),
    [errOf(single), errOf(edit), JSON.stringify(batch)].join(" | "));
  const blockedList = dataOf(await action("listTickets",
    { ...S, blockedOnly: true }));
  const searchList = dataOf(await action("listTickets",
    { ...S, search: "先修好设备479" }));
  const { item: postItem } = await listItem(post.id);
  const { item: preItem } = await listItem(pre.id);
  check("被阻塞筛选/计数、搜索认前置标题、列表依赖计数",
    blockedList.blockedTotal === 1
    && blockedList.items.some((t) => t.id === post.id)
    && searchList.items.some((t) => t.id === post.id)
    && postItem?.dependencyCount === 1
    && postItem?.openDependencyCount === 1
    && preItem?.dependentCount === 1,
    JSON.stringify({ bt: blockedList.blockedTotal,
      postItem, preItem }).slice(0, 400));

  // C：成环（直接+间接）拒绝
  const third = await mkTicket("补偿后开票479", A1, "客服甲479");
  await action("setTicketDependency",
    { ...A1, ticketId: third.id, dependsOnTicketId: post.id,
      blocked: true });
  const cycleDirect = await action("setTicketDependency",
    { ...A2, ticketId: pre.id, dependsOnTicketId: post.id,
      blocked: true });
  const cycleIndirect = await action("setTicketDependency",
    { ...A2, ticketId: pre.id, dependsOnTicketId: third.id,
      blocked: true });
  check("直接环与间接环均拒绝",
    cycleDirect.status >= 400 && errOf(cycleDirect).includes("互相等待")
    && cycleIndirect.status >= 400
    && errOf(cycleIndirect).includes("互相等待"),
    [errOf(cycleDirect), errOf(cycleIndirect)].join(" | "));

  // D：前置完成通知后置负责人+关注人，后置可办结；
  // 已办结不能新设、前置已办结立即满足
  await action("updateTicketStatus",
    { ...A2, id: pre.id, status: "已解决", agentName: "客服乙479" });
  check("前置完成通知后置负责人与关注人",
    (await noticesOf(A1)).includes("前置工单已完成，可推进后置工单")
    && (await noticesOf(A3)).includes("全部前置已解除阻塞"));
  const resolvePost = await action("updateTicketStatus",
    { ...A1, id: post.id, status: "已解决", agentName: "客服甲479" });
  const doneSet = await action("setTicketDependency",
    { ...A1, ticketId: post.id, dependsOnTicketId: third.id,
      blocked: true });
  const satisfiedSet = dataOf(await action("setTicketDependency",
    { ...A1, ticketId: third.id, dependsOnTicketId: pre.id,
      blocked: true }));
  check("前置完成后后置可办结、已办结不能新设、已办结前置立即满足",
    resolvePost.status === 200
    && doneSet.status >= 400 && errOf(doneSet).includes("不能新设依赖")
    && satisfiedSet.changed === true
    && satisfiedSet.openDependencyCount === 0,
    [errOf(doneSet), JSON.stringify(satisfiedSet)].join(" | "));
  // third 依赖 post（已解决）+ pre（已解决），可办结
  const resolveThird = await action("updateTicketStatus",
    { ...A1, id: third.id, status: "已解决", agentName: "客服甲479" });
  check("链式依赖全部满足后可办结", resolveThird.status === 200,
    errOf(resolveThird));

  // E：解除依赖幂等 + 解除后可办结
  const pre2 = await mkTicket("等仓库确认479", A2, "客服乙479");
  const post2 = await mkTicket("确认后退款479", A1, "客服甲479");
  await action("setTicketDependency",
    { ...A1, ticketId: post2.id, dependsOnTicketId: pre2.id,
      blocked: true });
  const unset1 = dataOf(await action("setTicketDependency",
    { ...A1, ticketId: post2.id, dependsOnTicketId: pre2.id,
      blocked: false }));
  const unset2 = dataOf(await action("setTicketDependency",
    { ...A1, ticketId: post2.id, dependsOnTicketId: pre2.id,
      blocked: false }));
  const resolvePost2 = await action("updateTicketStatus",
    { ...A1, id: post2.id, status: "已解决", agentName: "客服甲479" });
  check("解除依赖幂等、解除后可办结",
    unset1.changed === true && unset1.openDependencyCount === 0
    && unset2.changed === false && resolvePost2.status === 200,
    JSON.stringify({ unset1, unset2 }));

  // F：合并双向迁入（源单前置+等待源单的后置）
  const mPre = await mkTicket("合并前置479", A2, "客服乙479");
  const mSrc = await mkTicket("重复补偿单479", A1, "客服甲479");
  const mTgt = await mkTicket("保留补偿单479", A1, "客服甲479");
  const mPost = await mkTicket("等补偿后回访479", A1, "客服甲479");
  await action("setTicketDependency",
    { ...A1, ticketId: mSrc.id, dependsOnTicketId: mPre.id,
      blocked: true });
  await action("setTicketDependency",
    { ...A1, ticketId: mPost.id, dependsOnTicketId: mSrc.id,
      blocked: true });
  const merged = dataOf(await action("mergeTickets",
    { ...S, sourceId: mSrc.id, targetId: mTgt.id }));
  const tgtDeps = dataOf(await action("listTicketDependencies",
    { ...S, ticketId: mTgt.id }));
  const postDeps = dataOf(await action("listTicketDependencies",
    { ...S, ticketId: mPost.id }));
  const srcDeps = dataOf(await action("listTicketDependencies",
    { ...S, ticketId: mSrc.id }));
  check("合并依赖双向迁入保留单、源单回空",
    merged.movedDependencies === 2
    && tgtDeps.dependencies.some(
      (d) => d.dependsOnTicketId === mPre.id)
    && postDeps.dependencies.some(
      (d) => d.dependsOnTicketId === mTgt.id)
    && srcDeps.total === 0,
    JSON.stringify({ merged, tgtDeps, postDeps }).slice(0, 500));
  const tgtResolve = await action("updateTicketStatus",
    { ...A1, id: mTgt.id, status: "已解决", agentName: "客服甲479" });
  check("迁入后保留单仍被前置阻塞",
    tgtResolve.status >= 400
    && errOf(tgtResolve).includes("前置工单未完成"),
    errOf(tgtResolve));

  // G：删前置解除阻塞 + 通知 + 删单连带
  const dPre = await mkTicket("将被删前置479", A2, "客服乙479");
  const dPost = await mkTicket("等删前置后办479", A1, "客服甲479");
  await action("setTicketDependency",
    { ...A1, ticketId: dPost.id, dependsOnTicketId: dPre.id,
      blocked: true });
  await action("deleteTicket", { ...S, id: dPre.id });
  const afterDelete = dataOf(await action("listTicketDependencies",
    { ...S, ticketId: dPost.id }));
  const depRows = dbAll("SELECT COUNT(*) AS n FROM ticket_dependencies"
    + " WHERE ticket_id = ? OR depends_on_ticket_id = ?",
    dPre.id, dPre.id);
  const resolveDPost = await action("updateTicketStatus",
    { ...A1, id: dPost.id, status: "已解决", agentName: "客服甲479" });
  check("删前置解除阻塞、通知负责人、依赖行清零、后置可办结",
    afterDelete.total === 0 && depRows[0]?.n === 0
    && (await noticesOf(A1)).includes("前置工单已完成")
    && resolveDPost.status === 200,
    JSON.stringify({ afterDelete, depRows }));

  // H：CSV 两列只供核对、整份导回不伪造依赖；开放 API
  const csvPre = await mkTicket("CSV前置479", A2, "客服乙479");
  const csvPost = await mkTicket("CSV后置479", A1, "客服甲479");
  await action("setTicketDependency",
    { ...A1, ticketId: csvPost.id, dependsOnTicketId: csvPre.id,
      blocked: true });
  const exported = dataOf(await action("exportTicketsCsv",
    { ...S, search: "CSV" }));
  const depCountBefore = dbAll(
    "SELECT COUNT(*) AS n FROM ticket_dependencies")[0]?.n;
  const imported = dataOf(await action("importTicketsCsv",
    { ...S, csv: exported.csv }));
  const depCountAfter = dbAll(
    "SELECT COUNT(*) AS n FROM ticket_dependencies")[0]?.n;
  check("工单 CSV 带前置编号/未完成数、导回不伪造依赖",
    exported.csv.includes("前置工单编号,未完成前置数")
    && exported.csv.includes(String(csvPre.id))
    && imported.imported === 0
    && depCountAfter === depCountBefore,
    JSON.stringify({ imported, depCountBefore, depCountAfter }));
  const key = dataOf(await action("createApiKey", { ...S,
    name: "依赖同步479", scopes: ["tickets:read"],
    expiresInDays: 30 }));
  const apiRes = await fetch(`${base}/open-api/v1/tickets?limit=500`,
    { headers: { "x-api-key": key.apiKey } });
  const apiBody = await apiRes.json().catch(() => ({}));
  const apiPost = (apiBody.items ?? []).find((t) => t.id === csvPost.id);
  check("开放 API 工单带 dependencyIds 与计数",
    apiRes.status === 200
    && JSON.stringify(apiPost?.dependencyIds)
      === JSON.stringify([csvPre.id])
    && apiPost?.dependencyCount === 1
    && apiPost?.openDependencyCount === 1,
    JSON.stringify(apiPost).slice(0, 300));

  // I：演示隔离（演示与真实不混挂）+ 清演示连带
  await action("loadDemo", S);
  const withDemo = dataOf(await action("listTickets",
    { ...S, includeDemo: true }));
  const demoTickets = (withDemo.items ?? []).filter((t) => t.isDemo);
  check("演示工单存在", demoTickets.length >= 1,
    JSON.stringify(withDemo.items?.length));
  if (demoTickets.length >= 1) {
    const mix = await action("setTicketDependency",
      { ...S, ticketId: csvPost.id,
        dependsOnTicketId: demoTickets[0].id, blocked: true });
    check("真实工单不能依赖演示工单",
      mix.status >= 400 && errOf(mix).includes("演示"),
      errOf(mix));
    if (demoTickets.length >= 2) {
      const demoSet = dataOf(await action("setTicketDependency",
        { ...S, ticketId: demoTickets[1].id,
          dependsOnTicketId: demoTickets[0].id, blocked: true }));
      check("两张演示可设依赖练习", demoSet.changed === true,
        JSON.stringify(demoSet));
    }
    await action("clearDemo", S);
    const demoRows = dbAll("SELECT COUNT(*) AS n"
      + " FROM ticket_dependencies d"
      + " LEFT JOIN tickets t ON t.id = d.ticket_id"
      + " WHERE t.id IS NULL");
    check("清演示连带删依赖行、无孤儿", demoRows[0]?.n === 0,
      JSON.stringify(demoRows));
  }

  // J：审计只记编号
  const audit = JSON.stringify(dataOf(await action("listAuditLogs",
    { ...S, search: "设置工单依赖" })));
  check("操作审计含设置工单依赖且只记编号",
    audit.includes("设置工单依赖")
    && audit.includes("dependsOnTicketId=#")
    && !audit.includes("先修好设备479"),
    audit.slice(0, 300));
} finally {
  if (proc) proc.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 300));
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
