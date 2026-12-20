// v3.9.9 回归：即时指派通知新接待人。
// 改前实测：手动改派/自动分配/宏指派三入口指派小王后其
// listNotifications total 均为 0，会话已 active 且 unread=0，
// 访客看到「客服小王已接入」实际没人被提醒。现四入口
// （含触发器 assign_agent）经 notifyConversationAssigned
// 发未读 system 站内通知。运行前先 bun run build。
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
check("package.json 版本 3.9.9", JSON.parse(read("package.json")).version === "3.9.9");
check("update-core CURRENT_VERSION 3.9.9", read("server/src/update-core.ts").includes('CURRENT_VERSION = "3.9.9"'));
const site = read("website/index.html");
check("官网 v3.9.9 与 v3.9<em>.9</em> 且无旧版", site.includes("v3.9.9") && site.includes("v3.9<em>.9</em>") && !site.includes("v3.9.8"));
const readme = read("README.md");
check("README 当前版本与发布说明 v3.9.9", readme.includes("当前版本：**v3.9.9**") && readme.includes("## v3.9.9 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 3.9.9", actions.indexOf('version: "3.9.9"') > 0
  && actions.indexOf('version: "3.9.9"') < actions.indexOf('version: "3.9.8"'));
check("AGENTS.md v3.9.9 口径行", read("AGENTS.md").includes("（v3.9.9）：即时指派通知新接待人唯一口径"));
check("notifyConversationAssigned 四入口接线", actions.includes("async function notifyConversationAssigned")
  && (actions.match(/await notifyConversationAssigned\(ctx/g) ?? []).length === 4);
check("listNotifications 描述含即时指派", actions.includes("工单转交、即时指派"));
const app = read("client/src/App.tsx");
check("自动分配与宏前端明示通知", app.includes("分配成功会给被分配客服发站内通知提醒接待")
  && app.includes("宏指派他人成功会给新接待人发站内通知提醒接待"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动", site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言 ----
const work = mkdtempSync(join(tmpdir(), "juzhong-v399-"));
const port = 39960 + Math.floor(Math.random() * 40);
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
  check("/health 版本 3.9.9", health?.version === "3.9.9", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  const S = { sessionToken: admin };
  await action("createAccount", { ...S, account: "xiaowang399@example.com",
    name: "小王", role: "agent", password: "InitPass456!" });
  const wang = await loginAs("xiaowang399@example.com", "InitPass456!");
  const W = { sessionToken: wang };
  const noticesOf = async (tok) => dataOf(await action("listNotifications", { sessionToken: tok }));
  const totalOf = async (tok) => (await noticesOf(tok)).total ?? -1;
  const convOf = async (id) =>
    dataOf(await action("getConversation", { ...S, id })).conversation ?? {};
  const newVisitor = async (name, body = "我要人工客服") => {
    const vs = dataOf(await action("visitorStart", { visitorName: name }));
    await action("visitorSend",
      { conversationId: vs.id, visitorToken: vs.visitorToken, body });
    return vs;
  };

  /* 1 手动改派：只通知新接待人 */
  const vs1 = await newVisitor("访客399甲");
  const up1 = await action("updateConversation",
    { ...S, id: vs1.id, status: "active", assignee: "小王", intent: "transfer" });
  const wangN1 = await noticesOf(wang);
  const conv1 = await convOf(vs1.id);
  check("手动改派通知新接待人（system/访客/对话号/来源）",
    !errOf(up1) && conv1.status === "active" && conv1.assignee === "小王"
    && conv1.unread === 0 && wangN1.total === 1
    && wangN1.items[0]?.type === "system"
    && wangN1.items[0]?.title.includes("指派给你接待")
    && wangN1.items[0]?.body.includes("访客399甲")
    && wangN1.items[0]?.body.includes(`对话 #${vs1.id}`)
    && wangN1.items[0]?.conversationId === vs1.id,
    JSON.stringify([up1.body, conv1.status, conv1.assignee, wangN1]));
  check("手动改派不通知操作人", (await totalOf(admin)) === 0);

  /* 2 同人重复指派不重复通知；标已读消失 */
  await action("updateConversation",
    { ...S, id: vs1.id, status: "active", assignee: "小王", intent: "transfer" });
  check("同人重复指派不重复通知", (await totalOf(wang)) === 1);
  await action("markNotificationsRead", { ...W, ids: [] });
  check("标已读后通知消失", (await totalOf(wang)) === 0);

  /* 3 自动分配到他人：通知被分配客服 */
  await action("setMyPresence", { ...S, presence: "busy" });
  const vs2 = await newVisitor("访客399乙", "转人工");
  const aa = dataOf(await action("autoAssign", { ...S, conversationId: vs2.id }));
  const wangN2 = await noticesOf(wang);
  check("自动分配通知被分配客服",
    aa.assigned === "小王" && wangN2.total === 1
    && wangN2.items[0]?.body.includes("自动分配给你接待")
    && wangN2.items[0]?.conversationId === vs2.id
    && (await totalOf(admin)) === 0,
    JSON.stringify([aa, wangN2]));
  await action("markNotificationsRead", { ...W, ids: [] });
  await action("setMyPresence", { ...S, presence: "online" });

  /* 4 宏指派他人：通知新接待人 */
  const macro = dataOf(await action("createMacro", { ...S, name: "派给小王399",
    replyBody: "", addTags: "", assignee: "小王", setStatus: "active" }));
  const vs3 = await newVisitor("访客399丙", "转人工");
  const em = await action("executeMacro",
    { ...S, conversationId: vs3.id, macroId: macro.id });
  const wangN3 = await noticesOf(wang);
  check("宏指派通知新接待人",
    !errOf(em) && wangN3.total === 1
    && wangN3.items[0]?.body.includes("执行宏「派给小王399」指派给你接待")
    && wangN3.items[0]?.conversationId === vs3.id,
    JSON.stringify([em.body, wangN3]));
  await action("markNotificationsRead", { ...W, ids: [] });

  /* 5 触发器指派：通知新接待人 */
  await action("createTriggerRule", { ...S, name: "指派399规则", enabled: true,
    matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["指派399"] }],
    actions: [{ type: "assign_agent", agent: "小王" }] });
  const vs4 = await newVisitor("访客399丁", "请指派399处理");
  const conv4 = await convOf(vs4.id);
  const wangN4 = await noticesOf(wang);
  check("触发器指派通知新接待人",
    conv4.assignee === "小王" && conv4.status === "active"
    && wangN4.total === 1
    && wangN4.items[0]?.body.includes("触发器「指派399规则」自动指派给你接待")
    && wangN4.items[0]?.conversationId === vs4.id,
    JSON.stringify([conv4.assignee, conv4.status, wangN4]));
  await action("markNotificationsRead", { ...W, ids: [] });

  /* 6 自接/自动分配到自己：不通知自己 */
  const vs5 = await newVisitor("访客399戊", "转人工");
  await action("updateConversation",
    { ...S, id: vs5.id, status: "active", assignee: "我", intent: "accept" });
  check("自接不通知自己", (await totalOf(admin)) === 0
    && (await convOf(vs5.id)).assignee === "我");
  await action("setMyPresence", { ...W, presence: "busy" });
  const vs6 = await newVisitor("访客399己", "转人工");
  const aaSelf = dataOf(await action("autoAssign", { ...S, conversationId: vs6.id }));
  check("自动分配到自己不通知自己",
    aaSelf.assigned === "我" && (await totalOf(admin)) === 0
    && (await totalOf(wang)) === 0,
    JSON.stringify(aaSelf));
  await action("setMyPresence", { ...W, presence: "online" });

  /* 7 演示会话自动分配仍拒绝且不通知 */
  await action("loadDemo", { ...S });
  const list = dataOf(await action("listConversations",
    { ...S, bucket: "all", includeDemo: true }));
  const demoConv = (list.conversations ?? [])
    .find((c) => c.isDemo && c.status === "waiting");
  check("有演示等待会话", Boolean(demoConv),
    JSON.stringify((list.conversations ?? []).map((c) => [c.visitorName, c.status, c.isDemo])));
  if (demoConv) {
    const aaDemo = await action("autoAssign", { ...S, conversationId: demoConv.id });
    check("演示自动分配仍拒绝且不通知",
      errOf(aaDemo).includes("演示会话不能自动分配")
      && (await totalOf(wang)) === 0 && (await totalOf(admin)) === 0,
      JSON.stringify(aaDemo.body));
  }
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`test-v399: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
