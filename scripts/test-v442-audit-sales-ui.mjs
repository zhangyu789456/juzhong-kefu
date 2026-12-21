// v4.4.2 回归：保存筛选视图（个人+团队共享，跨设备
// 一键分诊）。改前实测（v4.4.1 本地服务）：管理员调
// listSavedViews/saveSavedView/deleteSavedView 均 400
// 未知接口，工作台筛选只有本机 localStorage 记上次
// 一组、标签/星标/我关注刷新即丢。现筛选组合存服务端，
// 个人只本人可见、共享全员可用仅管理员维护，应用仍走
// listConversations 同一服务端筛选。
// 运行前先 build。
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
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
check("package.json 版本 4.4.2", JSON.parse(read("package.json")).version === "4.4.2");
check("update-core CURRENT_VERSION 4.4.2",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.4.2"'));
const site = read("website/index.html");
check("官网 v4.4.2 与 v4.4<em>.2</em> 且无旧版、含保存筛选视图说明",
  site.includes("v4.4.2") && site.includes("v4.4<em>.2</em>")
  && !site.includes("v4.4.1") && site.includes("保存筛选视图"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.4.2、迁移至 0059",
  readme.includes("当前版本：**v4.4.2**")
  && readme.includes("## v4.4.2 发布说明")
  && readme.includes("drizzle/0001–0059"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.4.2",
  actions.indexOf('version: "4.4.2"') > 0
  && actions.indexOf('version: "4.4.2"') < actions.indexOf('version: "4.4.1"'));
check("AGENTS.md v4.4.2 口径行",
  read("AGENTS.md").includes("（v4.4.2）：保存筛选视图唯一口径"));
check("迁移 0059 双份同步",
  existsSync(join(root, "drizzle/0059_saved_views.sql"))
  && existsSync(join(root, "migrations/0059_saved_views.sql"))
  && read("drizzle/0059_saved_views.sql")
    === read("migrations/0059_saved_views.sql"));
check("服务端保存筛选视图三动作接线",
  actions.includes("listSavedViews: defineAction")
  && actions.includes("saveSavedView: defineAction")
  && actions.includes("deleteSavedView: defineAction")
  && actions.includes("schema.savedViews"));
const app = read("client/src/App.tsx");
check("前端保存筛选视图区+应用+保存当前筛选",
  app.includes('aria-label="保存筛选视图"')
  && app.includes("保存当前筛选")
  && app.includes("applySavedView")
  && app.includes("团队共享"));
const runner = read("server/src/runner.ts");
check("runner 只读登记与审计登记保存筛选视图",
  runner.includes('"listSavedViews"')
  && runner.includes('saveSavedView: "保存筛选视图"')
  && runner.includes('deleteSavedView: "删除筛选视图"'));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v442-"));
const port = 44442 + Math.floor(Math.random() * 400);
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
      INITIAL_ADMIN_PASSWORD: "TestPass442!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.4.2", health?.version === "4.4.2", JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestPass442!", "NewPass442!") };
  await action("createAccount", { ...S, account: "a442@example.com",
    name: "客服甲442", role: "agent", password: "AgentInit442!" });
  await action("createAccount", { ...S, account: "b442@example.com",
    name: "客服乙442", role: "agent", password: "AgentInit442!" });
  const A = { sessionToken: await loginAs("a442@example.com", "AgentInit442!", "AgentPass442!") };
  const B = { sessionToken: await loginAs("b442@example.com", "AgentInit442!", "AgentPass442!") };
  const viewsOf = async (tok) =>
    dataOf(await action("listSavedViews", tok)).items ?? [];

  // 会话样本：退款标签一条、物流一条
  const vRefund = dataOf(await action("visitorStart", {
    visitorName: "退款访客442", contact: "refund442@example.com",
    channel: "网站", message: "我的退款什么时候到账442" }));
  await action("updateConversation", { ...S, id: vRefund.id, tags: "退款442" });
  const vShip = dataOf(await action("visitorStart", {
    visitorName: "物流访客442", contact: "ship442@example.com",
    channel: "网站", message: "包裹到哪里了442" }));

  // 个人视图：创建与隔离（管理员也看不到他人个人视图）
  const mine = dataOf(await action("saveSavedView", { ...A, id: 0,
    name: "我的分诊442", scope: "personal", bucket: "waiting",
    channel: "all", search: "秘钥词442", tag: "退款442",
    awaitingOnly: true, starredOnly: false, followedOnly: false,
    sort: "waiting_longest" })).view ?? {};
  check("个人视图创建成功且参数整组落存",
    mine.id > 0 && mine.scope === "personal" && mine.bucket === "waiting"
    && mine.tag === "退款442" && mine.awaitingOnly === true
    && mine.sort === "waiting_longest" && mine.canEdit === true,
    JSON.stringify(mine));
  check("个人视图隔离：本人可见、他人与管理员不可见",
    (await viewsOf(A)).some((v) => v.id === mine.id)
    && !(await viewsOf(B)).some((v) => v.id === mine.id)
    && !(await viewsOf(S)).some((v) => v.id === mine.id));

  // 共享视图：普通客服不能建，管理员建后全员可用仅管理员可改
  const bShared = await action("saveSavedView", { ...B, id: 0,
    name: "乙的共享442", scope: "shared", bucket: "all", channel: "all",
    search: "", tag: "", awaitingOnly: false, starredOnly: false,
    followedOnly: false, sort: "recent" });
  check("普通客服不能建团队共享视图", bShared.status >= 400
    && errOf(bShared).includes("管理员"), JSON.stringify(bShared.body));
  const shared = dataOf(await action("saveSavedView", { ...S, id: 0,
    name: "退款分诊442", scope: "shared", bucket: "all", channel: "all",
    search: "", tag: "退款442", awaitingOnly: false, starredOnly: false,
    followedOnly: false, sort: "waiting_longest" })).view ?? {};
  const aViews = await viewsOf(A);
  check("共享视图全员可见、共享在前、普通客服 canEdit=false",
    aViews[0]?.id === shared.id
    && aViews.find((v) => v.id === shared.id)?.canEdit === false
    && (await viewsOf(S)).find((v) => v.id === shared.id)?.canEdit === true,
    JSON.stringify(aViews.map((v) => [v.id, v.scope, v.canEdit])));
  const aEditShared = await action("saveSavedView", { ...A, id: shared.id,
    name: "退款分诊442", scope: "shared", bucket: "all", channel: "all",
    search: "", tag: "物流442", awaitingOnly: false, starredOnly: false,
    followedOnly: false, sort: "recent" });
  const aDelShared = await action("deleteSavedView", { ...A, id: shared.id });
  check("普通客服不能改/删共享视图",
    aEditShared.status >= 400 && aDelShared.status >= 400,
    JSON.stringify({ aEditShared: aEditShared.body, aDelShared: aDelShared.body }));
  const bEditMine = await action("saveSavedView", { ...B, id: mine.id,
    name: "我的分诊442", scope: "personal", bucket: "all", channel: "all",
    search: "", tag: "", awaitingOnly: false, starredOnly: false,
    followedOnly: false, sort: "recent" });
  const bDelMine = await action("deleteSavedView", { ...B, id: mine.id });
  check("他人不能改/删我的个人视图",
    bEditMine.status >= 400 && bDelMine.status >= 400,
    JSON.stringify({ bEditMine: bEditMine.body, bDelMine: bDelMine.body }));

  // 同名归一、范围不可改、参数校验
  const dupMine = await action("saveSavedView", { ...A, id: 0,
    name: "我的分诊４４２", scope: "personal", bucket: "all", channel: "all",
    search: "", tag: "", awaitingOnly: false, starredOnly: false,
    followedOnly: false, sort: "recent" });
  check("个人视图同名全角异写法拒绝", dupMine.status >= 400
    && errOf(dupMine).includes("同名"), JSON.stringify(dupMine.body));
  const adminMine = dataOf(await action("saveSavedView", { ...S, id: 0,
    name: "管理员个人442", scope: "personal", bucket: "all", channel: "all",
    search: "", tag: "", awaitingOnly: false, starredOnly: false,
    followedOnly: false, sort: "recent" })).view ?? {};
  const scopeChange = await action("saveSavedView", { ...S, id: adminMine.id,
    name: "管理员个人442", scope: "shared", bucket: "all", channel: "all",
    search: "", tag: "", awaitingOnly: false, starredOnly: false,
    followedOnly: false, sort: "recent" });
  check("更新不许改范围（个人转共享须另存防误公开）",
    scopeChange.status >= 400 && errOf(scopeChange).includes("另存"),
    JSON.stringify(scopeChange.body));
  const badTag = await action("saveSavedView", { ...A, id: 0,
    name: "坏标签442", scope: "personal", bucket: "all", channel: "all",
    search: "", tag: "退款442,物流442", awaitingOnly: false,
    starredOnly: false, followedOnly: false, sort: "recent" });
  const badChannel = await action("saveSavedView", { ...A, id: 0,
    name: "坏渠道442", scope: "personal", bucket: "all", channel: "电话",
    search: "", tag: "", awaitingOnly: false, starredOnly: false,
    followedOnly: false, sort: "recent" });
  check("多标签与未知渠道拒绝",
    badTag.status >= 400 && badChannel.status >= 400,
    JSON.stringify({ badTag: badTag.body, badChannel: badChannel.body }));

  // 更新本人视图 + 应用口径（listConversations 同参数）
  const updated = dataOf(await action("saveSavedView", { ...A, id: mine.id,
    name: "我的分诊442", scope: "personal", bucket: "all", channel: "网站",
    search: "", tag: "退款442", awaitingOnly: false, starredOnly: false,
    followedOnly: false, sort: "recent" })).view ?? {};
  check("更新本人个人视图参数生效",
    updated.bucket === "all" && updated.channel === "网站"
    && updated.search === "" && updated.awaitingOnly === false,
    JSON.stringify(updated));
  const applied = dataOf(await action("listConversations", { ...A,
    bucket: shared.bucket, channel: shared.channel, search: shared.search,
    tag: shared.tag, awaitingOnly: shared.awaitingOnly,
    starredOnly: shared.starredOnly, followedOnly: shared.followedOnly,
    sort: shared.sort, includeDemo: false })).conversations ?? [];
  check("应用共享视图参数只筛出退款标签会话",
    applied.some((c) => c.id === vRefund.id)
    && !applied.some((c) => c.id === vShip.id),
    JSON.stringify(applied.map((c) => c.id)));
  // mine 按应用者本人算：甲接入退款会话后，同一共享 mine 视图甲见乙不见
  await action("agentSend", { ...A, conversationId: vRefund.id,
    body: "您好，我来帮您查退款进度442" });
  const sharedMine = dataOf(await action("saveSavedView", { ...S, id: 0,
    name: "我负责的442", scope: "shared", bucket: "mine", channel: "all",
    search: "", tag: "", awaitingOnly: false, starredOnly: false,
    followedOnly: false, sort: "recent" })).view ?? {};
  const mineParams = { bucket: sharedMine.bucket, channel: sharedMine.channel,
    search: sharedMine.search, tag: sharedMine.tag,
    awaitingOnly: sharedMine.awaitingOnly,
    starredOnly: sharedMine.starredOnly,
    followedOnly: sharedMine.followedOnly, sort: sharedMine.sort,
    includeDemo: false };
  const asA = dataOf(await action("listConversations",
    { ...A, ...mineParams })).conversations ?? [];
  const asB = dataOf(await action("listConversations",
    { ...B, ...mineParams })).conversations ?? [];
  check("共享 mine 视图按应用者本人算（甲见自己接待、乙不见）",
    asA.some((c) => c.id === vRefund.id)
    && !asB.some((c) => c.id === vRefund.id),
    JSON.stringify({ asA: asA.map((c) => c.id), asB: asB.map((c) => c.id) }));

  // 上限：乙建满 20 个个人视图，第 21 个拒绝；删一个后可再建、重复删拒绝
  let lastB = null;
  for (let i = 1; i <= 20; i++) {
    lastB = dataOf(await action("saveSavedView", { ...B, id: 0,
      name: `乙视图442-${i}`, scope: "personal", bucket: "all",
      channel: "all", search: "", tag: "", awaitingOnly: false,
      starredOnly: false, followedOnly: false, sort: "recent" })).view;
  }
  const overCap = await action("saveSavedView", { ...B, id: 0,
    name: "乙视图442-21", scope: "personal", bucket: "all", channel: "all",
    search: "", tag: "", awaitingOnly: false, starredOnly: false,
    followedOnly: false, sort: "recent" });
  check("个人视图 20 个上限、第 21 个拒绝",
    lastB?.id > 0 && overCap.status >= 400
    && errOf(overCap).includes("20"), JSON.stringify(overCap.body));
  const delB = await action("deleteSavedView", { ...B, id: lastB.id });
  const delBAgain = await action("deleteSavedView", { ...B, id: lastB.id });
  check("本人删除个人视图成功、重复删除拒绝",
    delB.status === 200 && delBAgain.status >= 400,
    JSON.stringify({ delB: delB.body, delBAgain: delBAgain.body }));

  // 访客无入口
  const visitorList = await action("listSavedViews",
    { visitorToken: vRefund.visitorToken });
  check("访客不能列筛选视图", visitorList.status >= 400,
    JSON.stringify(visitorList.body).slice(0, 200));

  // 改名连带：甲改名后个人视图不丢、归属同步新名
  const accounts = dataOf(await action("listAccounts", S)).items ?? [];
  const aRow = accounts.find((a) => a.name === "客服甲442");
  await action("updateAccount", { ...S, id: aRow.id,
    name: "客服甲442新名", role: "agent" });
  const aAfterRename = (await viewsOf(A)).find((v) => v.id === mine.id);
  check("改名后本人个人视图不丢且归属同步新名",
    aAfterRename?.ownerName === "客服甲442新名",
    JSON.stringify(aAfterRename));

  // 移除成员：个人视图删、同名新账号不继承；共享视图保留
  await action("createAccount", { ...S, account: "c442@example.com",
    name: "客服丙442", role: "agent", password: "AgentInit442!" });
  const C = { sessionToken: await loginAs("c442@example.com", "AgentInit442!", "AgentPass442!") };
  await action("saveSavedView", { ...C, id: 0, name: "丙的视图442",
    scope: "personal", bucket: "all", channel: "all", search: "丙秘钥442",
    tag: "", awaitingOnly: false, starredOnly: false, followedOnly: false,
    sort: "recent" });
  const cRow = (dataOf(await action("listAccounts", S)).items ?? [])
    .find((a) => a.name === "客服丙442");
  await action("deleteAccount", { ...S, id: cRow.id });
  await action("createAccount", { ...S, account: "c442b@example.com",
    name: "客服丙442", role: "agent", password: "AgentInit442!" });
  const C2 = { sessionToken: await loginAs("c442b@example.com", "AgentInit442!", "AgentPass442!") };
  const c2Views = await viewsOf(C2);
  check("移除成员删个人视图、同名新账号不继承、共享视图仍在",
    !c2Views.some((v) => v.name === "丙的视图442")
    && c2Views.some((v) => v.id === shared.id),
    JSON.stringify(c2Views.map((v) => v.name)));

  // 共享视图创建管理员被移除后视图保留作团队资产
  await action("createAccount", { ...S, account: "admin2-442@example.com",
    name: "管理员乙442", role: "admin", password: "AdminInit442!" });
  const S2 = { sessionToken: await loginAs("admin2-442@example.com", "AdminInit442!", "AdminPass442!") };
  const shared2 = dataOf(await action("saveSavedView", { ...S2, id: 0,
    name: "乙主管视图442", scope: "shared", bucket: "waiting",
    channel: "all", search: "", tag: "", awaitingOnly: true,
    starredOnly: false, followedOnly: false, sort: "waiting_longest" })).view ?? {};
  const s2Row = (dataOf(await action("listAccounts", S)).items ?? [])
    .find((a) => a.name === "管理员乙442");
  await action("deleteAccount", { ...S, id: s2Row.id });
  check("创建共享视图的管理员被移除后共享视图保留",
    (await viewsOf(A)).some((v) => v.id === shared2.id),
    JSON.stringify((await viewsOf(A)).map((v) => v.name)));

  // 审计：保存/删除留痕且不记名称与关键词
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "筛选视图" }));
  check("保存/删除筛选视图进操作审计且不含名称与关键词",
    (audit.items ?? []).some((i) => i.actionLabel === "保存筛选视图")
    && (audit.items ?? []).some((i) => i.actionLabel === "删除筛选视图")
    && !(audit.items ?? []).some((i) =>
      JSON.stringify(i).includes("秘钥词442")
      || JSON.stringify(i).includes("丙秘钥442")
      || JSON.stringify(i).includes("我的分诊442")),
    JSON.stringify(audit.items?.slice(0, 3)).slice(0, 300));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
