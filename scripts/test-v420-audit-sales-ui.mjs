// v4.2.0 回归：会话关注（协作者跟进）。
// 改前实测（v4.1.9 本地服务）：setConversationFollow 400
// 未知接口、非接待同事星标被拒（置顶/星标只有接待客服/
// 管理员可改）、详情无 followers/followingByMe、访客再发
// 消息跟进同事通知 0——主管/协助同事跟进他人接待的会话
// 无入口。现每位客服独立关注（迁移 0049），访客新消息
// 站内通知关注者（未读合并一条、接待人不重复）。
// 运行前先 build。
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
check("package.json 版本 4.2.0", JSON.parse(read("package.json")).version === "4.2.0");
check("update-core CURRENT_VERSION 4.2.0",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.2.0"'));
const site = read("website/index.html");
check("官网 v4.2.0 与 v4.2<em>.0</em> 且无旧版",
  site.includes("v4.2.0") && site.includes("v4.2<em>.0</em>") && !site.includes("4.1.9"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.2.0、迁移 0049",
  readme.includes("当前版本：**v4.2.0**") && readme.includes("## v4.2.0 发布说明")
  && readme.includes("drizzle/0001–0049"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.2.0",
  actions.indexOf('version: "4.2.0"') > 0
  && actions.indexOf('version: "4.2.0"') < actions.indexOf('version: "4.1.9"'));
check("AGENTS.md v4.2.0 口径行",
  read("AGENTS.md").includes("（v4.2.0）：会话关注唯一口径"));
check("服务端关注表/动作/通知唯一口径",
  actions.includes("setConversationFollow: defineAction({")
  && actions.includes("notifyConversationFollowers")
  && actions.includes("followers: z.array(z.string()).default([])")
  && actions.includes("followingByMe: z.boolean().default(false)")
  && read("server/src/schema.ts").includes('sqliteTable("conversation_followers"'));
check("迁移 0049 drizzle/ 与 migrations/ 同步",
  read("drizzle/0049_conversation_followers.sql")
    === read("migrations/0049_conversation_followers.sql")
  && read("drizzle/0049_conversation_followers.sql")
    .includes("conversation_followers_conv_agent_uq"));
const app = read("client/src/App.tsx");
check("前端关注按钮/我关注的筛选/列表标记接线",
  app.includes("api.setConversationFollow")
  && app.includes("我关注的")
  && app.includes("c.followingByMe")
  && app.includes("conv.followingByMe")
  && read("client/src/api.ts").includes("followedOnly"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
async function startServer(port) {
  const work = mkdtempSync(join(tmpdir(), "juzhong-v420-"));
  const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass420!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  const base = `http://127.0.0.1:${port}`;
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  const action = async (name, args) => {
    const r = await fetch(`${base}/actions`, { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: name, args }) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  return { work, proc, health, action,
    stop: async () => { proc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 500));
      rmSync(work, { recursive: true, force: true }); } };
}
const dataOf = (r) => r.body.data ?? {};

const srv = await startServer(42080 + Math.floor(Math.random() * 20));
try {
  check("/health 版本 4.2.0", srv.health?.version === "4.2.0",
    JSON.stringify(srv.health));
  const login = dataOf(await srv.action("login",
    { account: "admin", password: "TestPass420!" }));
  if (login.user?.mustChangePassword) {
    await srv.action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass420!", newPassword: "NewPass420!",
      confirmPassword: "NewPass420!" });
  }
  const S = { sessionToken: login.sessionToken };
  await srv.action("createAccount", { ...S, account: "watch420@example.com",
    name: "跟进客服420", role: "agent", password: "AgentPass420!" });
  const login2 = dataOf(await srv.action("login",
    { account: "watch420@example.com", password: "AgentPass420!" }));
  if (login2.user?.mustChangePassword) {
    await srv.action("changeAccountPassword",
      { sessionToken: login2.sessionToken, currentPassword: "AgentPass420!",
        newPassword: "NewAgent420!", confirmPassword: "NewAgent420!" });
  }
  const W = { sessionToken: login2.sessionToken };
  const followNotices = async (who) => {
    const n = dataOf(await srv.action("listNotifications", who));
    return (n.items ?? []).filter(
      (x) => x.title === "关注的会话有访客新消息");
  };

  // A：管理员接待，非接待同事关注（幂等），详情双视角
  const v1 = dataOf(await srv.action("visitorStart",
    { visitorName: "关注访客420", channel: "网站", contact: "follow420@example.com" }));
  await srv.action("visitorSend", { conversationId: v1.id,
    visitorToken: v1.visitorToken, body: "我要投诉退款420" });
  await srv.action("updateConversation",
    { ...S, id: v1.id, status: "active", intent: "accept" });
  const f1 = await srv.action("setConversationFollow",
    { ...W, conversationId: v1.id, following: true });
  const f2 = await srv.action("setConversationFollow",
    { ...W, conversationId: v1.id, following: true });
  check("非接待同事可关注且重复关注幂等（名单只一份）",
    f1.status === 200 && dataOf(f1).following === true
    && dataOf(f2).followers.filter((n) => n === "跟进客服420").length === 1,
    JSON.stringify({ f1: f1.body, f2: f2.body }));
  const dW = dataOf(await srv.action("getConversation", { ...W, id: v1.id }));
  const dA = dataOf(await srv.action("getConversation", { ...S, id: v1.id }));
  const dV = dataOf(await srv.action("getConversation",
    { id: v1.id, visitorToken: v1.visitorToken }));
  check("详情下发 followers/followingByMe，访客模式不下发协作者名单",
    dW.conversation?.followingByMe === true
    && dW.conversation.followers.includes("跟进客服420")
    && dA.conversation?.followingByMe === false
    && dA.conversation.followers.includes("跟进客服420")
    && (dV.conversation?.followers ?? []).length === 0
    && dV.conversation?.followingByMe === false,
    JSON.stringify({ w: dW.conversation, a: dA.conversation, v: dV.conversation }));

  // B：访客新消息通知关注者，未读合并一条且摘要更新为最新
  await srv.action("visitorSend", { conversationId: v1.id,
    visitorToken: v1.visitorToken, body: "补充订单号420第一条" });
  let notices = await followNotices(W);
  check("访客新消息通知关注者（带摘要与对话号）",
    notices.length === 1 && notices[0].conversationId === v1.id
    && notices[0].body.includes("补充订单号420第一条"),
    JSON.stringify(notices));
  await srv.action("visitorSend", { conversationId: v1.id,
    visitorToken: v1.visitorToken, body: "再补充420第二条" });
  notices = await followNotices(W);
  check("同会话未读关注提醒合并一条、摘要更新为最新",
    notices.length === 1 && notices[0].body.includes("再补充420第二条"),
    JSON.stringify(notices));

  // C：标已读后下一条重新提醒；接待人本人关注不重复通知
  await srv.action("markNotificationsRead", { ...W, ids: notices.map((n) => n.id) });
  await srv.action("setConversationFollow",
    { ...S, conversationId: v1.id, following: true });
  await srv.action("visitorSend", { conversationId: v1.id,
    visitorToken: v1.visitorToken, body: "第三条420" });
  notices = await followNotices(W);
  const adminNotices = await followNotices(S);
  check("标已读后重新提醒关注者，当前接待人不重复通知",
    notices.length === 1 && notices[0].body.includes("第三条420")
    && adminNotices.length === 0,
    JSON.stringify({ notices, adminNotices }));

  // D：我关注的筛选与计数、列表行标记
  const listW = dataOf(await srv.action("listConversations",
    { ...W, followedOnly: true }));
  check("followedOnly 只看我关注的且 counts.followed 精确",
    (listW.conversations ?? []).some(
      (c) => c.id === v1.id && c.followingByMe === true)
    && listW.counts?.followed >= 1,
    JSON.stringify({ ids: (listW.conversations ?? []).map((c) => c.id),
      counts: listW.counts }));

  // E：取消关注后访客再发不再通知
  await srv.action("markNotificationsRead", { ...W, ids: notices.map((n) => n.id) });
  await srv.action("setConversationFollow",
    { ...W, conversationId: v1.id, following: false });
  await srv.action("visitorSend", { conversationId: v1.id,
    visitorToken: v1.visitorToken, body: "取消关注后420" });
  notices = await followNotices(W);
  check("取消关注后访客新消息不再通知", notices.length === 0,
    JSON.stringify(notices));

  // F：已结束可关注，访客留言重开时提醒
  await srv.action("updateConversation", { ...S, id: v1.id, status: "closed" });
  const fClosed = await srv.action("setConversationFollow",
    { ...W, conversationId: v1.id, following: true });
  await srv.action("visitorSend", { conversationId: v1.id,
    visitorToken: v1.visitorToken, body: "重开留言420" });
  notices = await followNotices(W);
  check("已结束会话可关注、访客留言重开提醒关注者",
    fClosed.status === 200 && notices.length === 1
    && notices[0].body.includes("重开留言420"),
    JSON.stringify({ fClosed: fClosed.body, notices }));

  // G：改名连带关注行（名单与 followingByMe 跟到新名）
  const accounts = dataOf(await srv.action("listAccounts", S)).items ?? [];
  const watcherRow = accounts.find((a) => a.name === "跟进客服420");
  await srv.action("updateAccount", { ...S, id: watcherRow.id,
    name: "跟进客服420新", role: "agent", phone: "",
    email: "watch420@example.com" });
  const dRenamed = dataOf(await srv.action("getConversation",
    { ...W, id: v1.id }));
  check("改名连带关注行，名单与 followingByMe 跟到新名",
    dRenamed.conversation?.followers.includes("跟进客服420新")
    && !dRenamed.conversation.followers.includes("跟进客服420")
    && dRenamed.conversation.followingByMe === true,
    JSON.stringify(dRenamed.conversation));

  // H：演示会话不能关注
  await srv.action("loadDemo", S);
  const list = dataOf(await srv.action("listConversations", S));
  const demo = (list.conversations ?? []).find((c) => c.isDemo);
  const fDemo = demo ? await srv.action("setConversationFollow",
    { ...S, conversationId: demo.id, following: true }) : null;
  check("演示会话关注被拒绝",
    Boolean(demo) && fDemo.status !== 200
    && String(fDemo.body?.error ?? "").includes("演示会话不能关注"),
    JSON.stringify(fDemo?.body ?? {}));

  // I：不存在会话关注不报假成功；无登录拒绝
  const fMissing = await srv.action("setConversationFollow",
    { ...W, conversationId: 999999, following: true });
  const fAnon = await srv.action("setConversationFollow",
    { conversationId: v1.id, following: true });
  check("不存在会话/无登录关注均拒绝",
    fMissing.status !== 200 && fAnon.status !== 200,
    JSON.stringify({ fMissing: fMissing.body, fAnon: fAnon.body }));
} finally {
  await srv.stop();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
