// v3.9.7 回归：待接手转接定向通知有权接手者。
// 改前实测：指定客服、只转技能组、触发器转组三条路径转接成功后，
// 目标客服 listNotifications total 均为 0；会话回 waiting 且未读 0，
// 待接手期间非指定/组外客服被拦、自动分配不派单、转接无过期，
// 目标客服不看等待列表页访客就无限期卡在等待。
// 现 notifyTransferPending 给有权接手者发未读 system 站内通知。
// 运行前先 bun run build。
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
check("package.json 版本 3.9.7", JSON.parse(read("package.json")).version === "3.9.7");
check("update-core CURRENT_VERSION 3.9.7", read("server/src/update-core.ts").includes('CURRENT_VERSION = "3.9.7"'));
const site = read("website/index.html");
check("官网 v3.9.7 与 v3.9<em>.7</em> 且无旧版", site.includes("v3.9.7") && site.includes("v3.9<em>.7</em>") && !site.includes("v3.9.6"));
const readme = read("README.md");
check("README 当前版本与发布说明 v3.9.7", readme.includes("当前版本：**v3.9.7**") && readme.includes("## v3.9.7 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 3.9.7", actions.indexOf('version: "3.9.7"') > 0
  && actions.indexOf('version: "3.9.7"') < actions.indexOf('version: "3.9.6"'));
check("AGENTS.md v3.9.7 口径行", read("AGENTS.md").includes("（v3.9.7）：待接手转接定向通知唯一口径"));
check("notifyTransferPending 三入口接线", actions.includes("async function notifyTransferPending")
  && (actions.match(/await notifyTransferPending\(ctx/g) ?? []).length === 2);
check("listNotifications 描述含待接手转接", actions.includes("主动邀请被接受、待接手转接"));
const app = read("client/src/App.tsx");
check("转接面板明示通知目标客服", app.includes("转接成功会给指定客服（只选组时给组内成员）发站内通知提醒接手"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动", site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言 ----
const work = mkdtempSync(join(tmpdir(), "juzhong-v397-"));
const port = 39760 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
    INITIAL_ADMIN_PASSWORD: "TestPass123!", RATE_LIMIT_AUTH_PER_MIN: "1000",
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
  check("/health 版本 3.9.7", health?.version === "3.9.7", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  const S = { sessionToken: admin };
  await action("createAccount", { ...S, account: "xiaowang397@example.com",
    name: "小王", role: "agent", password: "InitPass456!" });
  await action("createAccount", { ...S, account: "xiaoli397@example.com",
    name: "小李", role: "agent", password: "InitPass456!" });
  const wang = await loginAs("xiaowang397@example.com", "InitPass456!");
  const li = await loginAs("xiaoli397@example.com", "InitPass456!");
  const W = { sessionToken: wang }, L = { sessionToken: li };
  const noticesOf = async (tok) => dataOf(await action("listNotifications", { sessionToken: tok }));
  const totalOf = async (tok) => (await noticesOf(tok)).total ?? -1;
  const convOf = async (id) => dataOf(await action("getConversation", { ...S, id })).conversation ?? {};
  async function activeConv(visitorName, assignee = "我") {
    const vs = dataOf(await action("visitorStart", { visitorName }));
    await action("visitorSend", { conversationId: vs.id, visitorToken: vs.visitorToken, body: "转人工397" });
    await action("updateConversation", { ...S, id: vs.id, status: "active", assignee, intent: "accept" });
    return vs;
  }

  const grp = dataOf(await action("createSkillGroup", { ...S, name: "转接397组", questionTypes: "售后" }));
  await action("addGroupMember", { ...S, groupId: grp.item?.id, agentName: "小王" });

  /* 1 指定客服转接：只通知本人 */
  const vs1 = await activeConv("访客397甲");
  const tr1 = dataOf(await action("transferConversation",
    { ...S, conversationId: vs1.id, toAgent: "小王", reason: "售后问题397" }));
  const wangN1 = await noticesOf(wang);
  check("指定转接通知目标客服（system/访客名/对话号/原因）",
    wangN1.total === 1 && wangN1.items[0]?.type === "system"
    && wangN1.items[0]?.title.includes("转接给你待接手")
    && wangN1.items[0]?.body.includes("访客397甲")
    && wangN1.items[0]?.body.includes(`对话 #${vs1.id}`)
    && wangN1.items[0]?.body.includes("售后问题397")
    && wangN1.items[0]?.conversationId === vs1.id,
    JSON.stringify(wangN1));
  check("指定转接不通知无关客服与发起人",
    (await totalOf(li)) === 0 && (await totalOf(admin)) === 0);
  const conv1 = await convOf(vs1.id);
  check("转接后会话等待中无接待人（原路径不变）",
    conv1.status === "waiting" && !conv1.assignee, JSON.stringify(conv1.status));
  const liSend = await action("agentSend", { ...L, conversationId: vs1.id, body: "我来接397" });
  check("待接手期间非指定客服仍被拦", Boolean(errOf(liSend)), JSON.stringify(liSend.body));
  const acc1 = dataOf(await action("acceptTransfer", { ...W, recordId: tr1.record?.id }));
  const conv1b = await convOf(vs1.id);
  check("目标客服接手原路径不变",
    acc1.record?.status === "accepted" && conv1b.status === "active" && conv1b.assignee === "小王",
    JSON.stringify([acc1.record?.status, conv1b.status, conv1b.assignee]));
  await action("markNotificationsRead", { ...W, ids: [] });
  check("标已读后通知消失", (await totalOf(wang)) === 0);

  /* 2 只转技能组：通知组内成员，组外不通知 */
  const vs2 = await activeConv("访客397乙");
  const tr2 = dataOf(await action("transferConversation",
    { ...S, conversationId: vs2.id, toGroup: "转接397组", reason: "组内处理397" }));
  const wangN2 = await noticesOf(wang);
  check("只转组通知组内成员",
    wangN2.total === 1 && wangN2.items[0]?.title.includes("转接到技能组「转接397组」待接手")
    && wangN2.items[0]?.body.includes("访客397乙"),
    JSON.stringify(wangN2));
  check("只转组不通知组外客服", (await totalOf(li)) === 0);
  const rej2 = dataOf(await action("rejectTransfer", { ...W, recordId: tr2.record?.id, reason: "忙397" }));
  check("组内拒绝原路径不变", rej2.record?.status === "rejected", JSON.stringify(rej2));
  await action("markNotificationsRead", { ...W, ids: [] });
  await action("markNotificationsRead", { ...S, ids: [] });

  /* 3 触发器转组：组内全体未停用成员都通知 */
  await action("addGroupMember", { ...S, groupId: grp.item?.id, agentName: "小李" });
  await action("createTriggerRule", { ...S, name: "转组397规则", enabled: true,
    matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["转组397"] }],
    actions: [{ type: "transfer_group", group: "转接397组" }] });
  const vs3 = dataOf(await action("visitorStart", { visitorName: "访客397丙" }));
  await action("visitorSend", { conversationId: vs3.id, visitorToken: vs3.visitorToken, body: "请转组397处理" });
  const trigPending = (dataOf(await action("listTransfers", { ...S, conversationId: vs3.id })).items ?? [])
    .find((x) => x.status === "pending");
  check("触发器转组待接手记录成立", Boolean(trigPending), JSON.stringify(trigPending));
  check("触发器转组通知组内两名成员",
    (await totalOf(wang)) === 1 && (await totalOf(li)) === 1,
    JSON.stringify([await totalOf(wang), await totalOf(li)]));
  await action("markNotificationsRead", { ...W, ids: [] });
  await action("markNotificationsRead", { ...L, ids: [] });

  /* 4 同时选组与人：只通知指定客服，不刷全组 */
  const vs4 = await activeConv("访客397丁");
  await action("transferConversation", { ...S, conversationId: vs4.id,
    toGroup: "转接397组", toAgent: "小王", reason: "指定组内397" });
  check("组+人只通知指定客服",
    (await totalOf(wang)) === 1 && (await totalOf(li)) === 0,
    JSON.stringify([await totalOf(wang), await totalOf(li)]));
  await action("markNotificationsRead", { ...W, ids: [] });

  /* 5 空组公共池：无定向收件人，不乱发 */
  await action("createSkillGroup", { ...S, name: "空组397", questionTypes: "其他" });
  const vs5 = await activeConv("访客397戊");
  const tr5 = await action("transferConversation", { ...S, conversationId: vs5.id,
    toGroup: "空组397", reason: "公共池397" });
  check("空组转接成立且不发定向通知",
    dataOf(tr5).record?.status === "pending"
    && (await totalOf(wang)) === 0 && (await totalOf(li)) === 0 && (await totalOf(admin)) === 0,
    JSON.stringify(tr5.body));

  /* 6 管理员转给自己：不通知自己（小王先回复接待，管理员再转给自己） */
  const vs6 = dataOf(await action("visitorStart", { visitorName: "访客397己" }));
  await action("visitorSend", { conversationId: vs6.id, visitorToken: vs6.visitorToken, body: "转人工397" });
  await action("agentSend", { ...W, conversationId: vs6.id, body: "小王接待397" });
  const tr6 = await action("transferConversation", { ...S, conversationId: vs6.id,
    toAgent: "我", reason: "管理员接手397" });
  check("转给自己不自发通知",
    dataOf(tr6).record?.status === "pending" && (await totalOf(admin)) === 0,
    JSON.stringify(tr6.body));

  /* 7 演示转接仍拒绝且不通知 */
  await action("loadDemo", { ...S });
  const convs = dataOf(await action("listConversations",
    { ...S, bucket: "all", includeDemo: true })).conversations ?? [];
  const demo = convs.find((c) => c.isDemo);
  const demoTr = demo ? await action("transferConversation", { ...S,
    conversationId: demo.id, toAgent: "小王", reason: "演示397" }) : null;
  check("演示转接仍拒绝且不通知",
    Boolean(demo) && Boolean(errOf(demoTr)) && (await totalOf(wang)) === 0,
    JSON.stringify([demo?.id, demoTr?.body]));
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`test-v397: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
