// v4.0.0 回归：会话内部整理字段编辑权限收口。
// 改前实测：非接待客服小李可覆盖接待人小王的标签/跟进备注、
// 把他人会话置顶星标、改写并清空 AI 摘要，三入口全成功，
// 而批量打标签与改指派/状态早已是接待人/管理员口径。现
// 标签/备注/置顶/星标/AI 摘要/宏追加标签经
// assertCanEditConversationInternals 统一判定：接待客服或
// 管理员可改，无接待人公共池可整理，接入/指派给自己按新
// 接待人放行。运行前先 bun run build。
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
check("package.json 版本 4.0.0", JSON.parse(read("package.json")).version === "4.0.0");
check("update-core CURRENT_VERSION 4.0.0", read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.0.0"'));
const site = read("website/index.html");
check("官网 v4.0.0 与 v4.0<em>.0</em> 且无旧版", site.includes("v4.0.0") && site.includes("v4.0<em>.0</em>") && !site.includes("v3.9.9"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.0.0", readme.includes("当前版本：**v4.0.0**") && readme.includes("## v4.0.0 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.0.0", actions.indexOf('version: "4.0.0"') > 0
  && actions.indexOf('version: "4.0.0"') < actions.indexOf('version: "3.9.9"'));
check("AGENTS.md v4.0.0 口径行", read("AGENTS.md").includes("（v4.0.0）：会话内部整理字段编辑权限唯一口径"));
check("assertCanEditConversationInternals 三入口接线", actions.includes("function assertCanEditConversationInternals")
  && (actions.match(/assertCanEditConversationInternals\(authUser/g) ?? []).length === 3);
check("updateAiSummary/updateConversation/executeMacro 描述含 v4.0.0 口径",
  actions.includes("只有接待客服或管理员可编辑，无接待人公共池可补写（v4.0.0")
  && actions.includes("标签/备注/置顶/星标只有接待客服或管理员可改，无接待人公共池可整理（v4.0.0")
  && actions.includes("宏追加标签只有接待客服或管理员可执行（回复接入/指派给自己按新接待人放行，v4.0.0）"));
const app = read("client/src/App.tsx");
check("前端 canEditInternals 与三处禁用明示", app.includes("const canEditInternals")
  && app.includes("标签/备注只有接待客服或管理员可修改")
  && app.includes("置顶/星标只有接待客服或管理员可修改")
  && app.includes("AI 摘要只有接待客服或管理员可编辑"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动", site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言 ----
const work = mkdtempSync(join(tmpdir(), "juzhong-v400-"));
const port = 40060 + Math.floor(Math.random() * 40);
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
  check("/health 版本 4.0.0", health?.version === "4.0.0", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  const S = { sessionToken: admin };
  await action("createAccount", { ...S, account: "wang400@example.com",
    name: "小王", role: "agent", password: "InitPass456!" });
  await action("createAccount", { ...S, account: "li400@example.com",
    name: "小李", role: "agent", password: "InitPass456!" });
  const wang = await loginAs("wang400@example.com", "InitPass456!");
  const li = await loginAs("li400@example.com", "InitPass456!");
  const W = { sessionToken: wang };
  const L = { sessionToken: li };
  const convOf = async (id) =>
    dataOf(await action("getConversation", { ...S, id })).conversation ?? {};
  const newVisitor = async (name, body = "我要人工客服") => {
    const vs = dataOf(await action("visitorStart", { visitorName: name }));
    await action("visitorSend",
      { conversationId: vs.id, visitorToken: vs.visitorToken, body });
    return vs;
  };

  /* 1 接待中他人会话：标签/备注/置顶/星标/AI 摘要非接待人全拒且不落库 */
  const vs1 = await newVisitor("访客400甲");
  await action("updateConversation",
    { ...S, id: vs1.id, status: "active", assignee: "小王", intent: "transfer" });
  const ownSet = await action("updateConversation",
    { ...W, id: vs1.id, tags: "VIP,老客户", note: "小王的跟进备注：周五回访" });
  check("接待人本人改标签/备注成功", !errOf(ownSet), errOf(ownSet));
  await action("updateAiSummary",
    { ...S, conversationId: vs1.id, summary: "要点：客户催发货，已承诺今日发出" });
  const liTags = await action("updateConversation",
    { ...L, id: vs1.id, tags: "被改标签", note: "被小李覆盖" });
  const liPin = await action("updateConversation",
    { ...L, id: vs1.id, pinned: true, starred: true });
  const liSummary = await action("updateAiSummary",
    { ...L, conversationId: vs1.id, summary: "被小李改掉的摘要" });
  const liClear = await action("updateAiSummary",
    { ...L, conversationId: vs1.id, summary: "" });
  const conv1 = await convOf(vs1.id);
  check("非接待人覆盖标签/备注被拒且原值不变",
    errOf(liTags).includes("只有接待客服或管理员可以修改")
    && conv1.tags === "VIP,老客户" && conv1.note === "小王的跟进备注：周五回访",
    `${errOf(liTags)} tags=${conv1.tags} note=${conv1.note}`);
  check("非接待人置顶/星标被拒且不变",
    errOf(liPin).includes("只有接待客服或管理员可以修改")
    && conv1.pinned === false && conv1.starred === false, errOf(liPin));
  check("非接待人改写/清空 AI 摘要被拒且原摘要不变",
    errOf(liSummary).includes("只有接待客服或管理员可以修改")
    && errOf(liClear).includes("只有接待客服或管理员可以修改")
    && conv1.aiSummary === "要点：客户催发货，已承诺今日发出",
    `${errOf(liSummary)} summary=${conv1.aiSummary}`);
  const wangSummary = await action("updateAiSummary",
    { ...W, conversationId: vs1.id, summary: "要点：小王更新的摘要" });
  const adminTags = await action("updateConversation",
    { ...S, id: vs1.id, pinned: true });
  const conv1b = await convOf(vs1.id);
  check("接待人改摘要、管理员置顶原路径成功",
    !errOf(wangSummary) && !errOf(adminTags)
    && conv1b.aiSummary === "要点：小王更新的摘要" && conv1b.pinned === true);
  const batch = dataOf(await action("batchUpdateConversations",
    { ...L, ids: [vs1.id], action: "addTags", tags: "批量标签" }));
  check("批量打标签非接待人仍逐条失败（原口径不变）",
    batch.ok === false && batch.succeeded.length === 0
    && batch.failed[0]?.reason.includes("只能操作自己接待的会话"),
    JSON.stringify(batch));
  const note = await action("addInternalNote",
    { ...L, conversationId: vs1.id, body: "小李协作备注" });
  check("内部备注协作不受影响（有作者归属）", !errOf(note), errOf(note));
  const visitorTags = await action("updateConversation",
    { id: vs1.id, visitorToken: vs1.visitorToken, tags: "访客改标签" });
  check("访客改标签仍被拒（原口径不变）", errOf(visitorTags).includes("访客只能"),
    errOf(visitorTags));

  /* 2 宏追加标签：非接待人整宏拒绝不半执行，接待人成功 */
  const macro = dataOf(await action("createMacro",
    { ...S, name: "400打标签宏", addTags: "宏标签" }));
  const liMacroActive = await action("executeMacro",
    { ...L, conversationId: vs1.id, macroId: macro.id });
  check("接待中他人会话执行宏仍被占用守卫拦（原口径不变）",
    errOf(liMacroActive).includes("已被 小王 接入"), errOf(liMacroActive));
  /* 等待中保留接待人时占用守卫不拦，宏打标签靠新守卫 */
  const vsMacro = await newVisitor("访客400宏");
  await action("updateConversation",
    { ...S, id: vsMacro.id, status: "active", assignee: "小王", intent: "transfer" });
  await action("updateConversation", { ...S, id: vsMacro.id, status: "waiting" });
  const convMacro0 = await convOf(vsMacro.id);
  const liMacro = await action("executeMacro",
    { ...L, conversationId: vsMacro.id, macroId: macro.id });
  const convMacro1 = await convOf(vsMacro.id);
  check("等待中保留接待人时非接待人打标签宏被新守卫拒且标签不变",
    convMacro0.status === "waiting" && convMacro0.assignee === "小王"
    && errOf(liMacro).includes("只有接待客服或管理员可以修改")
    && !convMacro1.tags.includes("宏标签"),
    `${convMacro0.status}/${convMacro0.assignee} ${errOf(liMacro)} tags=${convMacro1.tags}`);
  const wangMacro = await action("executeMacro",
    { ...W, conversationId: vsMacro.id, macroId: macro.id });
  const convMacro2 = await convOf(vsMacro.id);
  check("接待人执行打标签宏成功合并",
    !errOf(wangMacro) && convMacro2.tags.includes("宏标签"), errOf(wangMacro));

  /* 3 无接待人公共池：任意客服可整理/补写摘要 */
  const vs2 = await newVisitor("访客400乙");
  const poolSet = await action("updateConversation",
    { ...L, id: vs2.id, tags: "等待中标签", note: "等待中备注", starred: true });
  const poolSummary = await action("updateAiSummary",
    { ...L, conversationId: vs2.id, summary: "要点：等待中补写" });
  const conv2 = await convOf(vs2.id);
  check("无接待人公共池整理/补写摘要成功",
    !errOf(poolSet) && !errOf(poolSummary)
    && conv2.tags === "等待中标签" && conv2.starred === true
    && conv2.aiSummary === "要点：等待中补写",
    `${errOf(poolSet)} ${errOf(poolSummary)}`);

  /* 4 接入同请求带标签：按新接待人放行 */
  const vs3 = await newVisitor("访客400丙");
  const acceptTags = await action("updateConversation",
    { ...L, id: vs3.id, status: "active", intent: "accept", tags: "接入标签" });
  const conv3 = await convOf(vs3.id);
  check("接入同请求带标签成功且归属接入者",
    !errOf(acceptTags) && conv3.assignee === "小李"
    && conv3.status === "active" && conv3.tags === "接入标签",
    `${errOf(acceptTags)} ${JSON.stringify(conv3.assignee)} ${conv3.tags}`);

  /* 5 已关闭保留接待人：非接待人拒、原接待人可改 */
  await action("updateConversation", { ...W, id: vs1.id, status: "closed" });
  const closedLi = await action("updateConversation",
    { ...L, id: vs1.id, tags: "关闭后改标签" });
  const closedLiSummary = await action("updateAiSummary",
    { ...L, conversationId: vs1.id, summary: "关闭后改摘要" });
  const closedWang = await action("updateAiSummary",
    { ...W, conversationId: vs1.id, summary: "要点：关闭后小王补写" });
  const conv1e = await convOf(vs1.id);
  check("已关闭保留接待人时非接待人拒、原接待人可改摘要",
    errOf(closedLi).includes("只有接待客服或管理员可以修改")
    && errOf(closedLiSummary).includes("只有接待客服或管理员可以修改")
    && !errOf(closedWang)
    && conv1e.aiSummary === "要点：关闭后小王补写"
    && !conv1e.tags.includes("关闭后改标签"),
    `${errOf(closedLi)} ${errOf(closedWang)}`);

  /* 6 演示会话同口径：种子刘洋已关闭接待人小王 */
  await action("loadDemo", S);
  const list = dataOf(await action("listConversations",
    { ...S, bucket: "all", includeDemo: true })).conversations ?? [];
  const demo = list.find((c) => c.isDemo && c.visitorName === "刘洋");
  check("演示种子刘洋存在且接待人小王", Boolean(demo) && demo.assignee === "小王",
    JSON.stringify(demo?.assignee));
  if (demo) {
    const demoLi = await action("updateAiSummary",
      { ...L, conversationId: demo.id, summary: "演示摘要被改" });
    const demoWang = await action("updateAiSummary",
      { ...W, conversationId: demo.id, summary: "要点：演示练习摘要" });
    check("演示会话摘要非接待人拒、接待人可练习",
      errOf(demoLi).includes("只有接待客服或管理员可以修改")
      && !errOf(demoWang), `${errOf(demoLi)} ${errOf(demoWang)}`);
  }
} finally {
  proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
