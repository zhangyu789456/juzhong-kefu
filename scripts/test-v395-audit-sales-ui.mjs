// v3.9.5 回归：主动邀请被接受后通知邀请客服。
// 改前实测：AI 先接待口径下访客接受邀请只建会话（status=bot、
// 无接待人、未读 0、等待队列 0），邀请客服 listNotifications
// total=0，无任何持久站内通知。现接受成功（新建/复用进行中
// 会话）给邀请客服发一条未读 system 通知；只通知不自动指派；
// 拒绝/忽略不通知。运行前先 bun run build。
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
check("package.json 版本 3.9.5", JSON.parse(read("package.json")).version === "3.9.5");
check("update-core CURRENT_VERSION 3.9.5", read("server/src/update-core.ts").includes('CURRENT_VERSION = "3.9.5"'));
const site = read("website/index.html");
check("官网 v3.9.5 与 v3.9<em>.5</em>", site.includes("v3.9.5") && site.includes("v3.9<em>.5</em>") && !site.includes("v3.9.4"));
const readme = read("README.md");
check("README 当前版本与发布说明 v3.9.5", readme.includes("当前版本：**v3.9.5**") && readme.includes("## v3.9.5 发布说明"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 3.9.5", actions.indexOf('version: "3.9.5"') > 0
  && actions.indexOf('version: "3.9.5"') < actions.indexOf('version: "3.9.4"'));
check("AGENTS.md v3.9.5 口径行", read("AGENTS.md").includes("（v3.9.5）：主动邀请接受通知邀请客服"));
check("服务端 notifyInviteAccepted 接线", actions.includes("async function notifyInviteAccepted")
  && actions.includes('"访客已接受主动邀请"'));
const app = read("client/src/App.tsx");
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("system 通知按重要横幅展示", app.includes('n.type === "takeover" || n.type === "system"'));
const i18n = read("client/src/i18n.tsx");
check("监控页明示接受后通知（中英文）", i18n.includes("访客接受主动邀请后会给你发站内通知")
  && i18n.includes("you will get an in-app notification when a visitor accepts your invite"));
check("定价口径未动", site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言 ----
const work = mkdtempSync(join(tmpdir(), "juzhong-v395-"));
const port = 39560 + Math.floor(Math.random() * 40);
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
try {
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch {}
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 3.9.5", health?.version === "3.9.5", JSON.stringify(health));
  const login = dataOf(await action("login", { account: "admin", password: "TestPass123!" }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass123!", newPassword: "AdminPass456!", confirmPassword: "AdminPass456!" });
  }
  const admin = login.sessionToken;
  const agentName = login.user.agentName;
  const notifs = async () => dataOf(await action("listNotifications", { sessionToken: admin }));
  check("邀请前通知为空", (await notifs()).total === 0);

  // 新建路径：心跳 -> 邀请 -> 接受
  const hb = dataOf(await action("visitorHeartbeat",
    { visitorId: "visitor395a", visitorName: "访客395甲", url: "https://example.com/pricing", title: "价格页" }));
  const inv = dataOf(await action("inviteVisitor", { sessionToken: admin, visitorId: "visitor395a" }));
  check("邀请发出", inv.inviteId > 0 && inv.alreadyInvited === false, JSON.stringify(inv));
  const resp = dataOf(await action("respondInvite",
    { inviteId: inv.inviteId, visitorId: "visitor395a",
      heartbeatToken: hb.heartbeatToken, response: "accepted" }));
  check("接受返回会话与访客令牌", resp.ok === true && resp.conversationId > 0
    && typeof resp.visitorToken === "string" && resp.visitorToken.length > 0, JSON.stringify(resp));
  const n1 = await notifs();
  check("邀请客服收到恰一条未读通知", n1.total === 1 && n1.items.length === 1, JSON.stringify(n1));
  const item = n1.items[0] ?? {};
  check("通知收件人/类型/对话号正确", item.agentName === agentName && item.type === "system"
    && item.conversationId === resp.conversationId && item.isRead === false, JSON.stringify(item));
  check("通知标题正文含访客名与对话号", item.title === "访客已接受主动邀请"
    && item.body.includes("访客395甲") && item.body.includes(`对话 #${resp.conversationId}`), item.body);
  const conv = dataOf(await action("getConversation", { sessionToken: admin, id: resp.conversationId })).conversation ?? {};
  check("只通知不自动指派（AI 接待/无接待人/未读不变）",
    conv.status === "bot" && !conv.assignee && conv.unread === 0, JSON.stringify(conv));
  const visitorView = await action("getConversation",
    { id: resp.conversationId, visitorToken: resp.visitorToken });
  check("访客凭令牌可读会话（v3.8.3 不回退）", visitorView.status === 200, JSON.stringify(visitorView.body).slice(0, 200));

  // 拒绝/忽略不通知
  for (const [vid, name, response] of [["visitor395b", "访客395乙", "declined"],
                                        ["visitor395c", "访客395丙", "ignored"]]) {
    const h = dataOf(await action("visitorHeartbeat",
      { visitorId: vid, visitorName: name, url: "https://example.com/", title: "首页" }));
    const iv = dataOf(await action("inviteVisitor", { sessionToken: admin, visitorId: vid }));
    const rr = dataOf(await action("respondInvite",
      { inviteId: iv.inviteId, visitorId: vid, heartbeatToken: h.heartbeatToken, response }));
    check(`${response} 不建会话`, rr.ok === true && rr.conversationId == null, JSON.stringify(rr));
  }
  check("拒绝/忽略不产生接受通知", (await notifs()).total === 1);

  // 复用路径：邀请后访客自己先开对话，再接受邀请复用同一会话
  const hb2 = dataOf(await action("visitorHeartbeat",
    { visitorId: "visitor395d", visitorName: "访客395丁", url: "https://example.com/", title: "首页" }));
  const inv2 = dataOf(await action("inviteVisitor", { sessionToken: admin, visitorId: "visitor395d" }));
  const started = dataOf(await action("visitorStart",
    { visitorName: "访客395丁", monitorVisitorId: "visitor395d",
      monitorHeartbeatToken: hb2.heartbeatToken }));
  const resp2 = dataOf(await action("respondInvite",
    { inviteId: inv2.inviteId, visitorId: "visitor395d",
      heartbeatToken: hb2.heartbeatToken, response: "accepted" }));
  check("复用已有进行中会话不重复建", resp2.conversationId === started.id
    && resp2.visitorToken === null, JSON.stringify({ started, resp2 }));
  const n2 = await notifs();
  const reuseItem = n2.items.find((n) => n.conversationId === started.id);
  check("复用路径同样通知邀请客服", n2.total === 2 && !!reuseItem
    && reuseItem.body.includes("已进入进行中的对话"), JSON.stringify(n2));

  // 标已读后消失
  const marked = dataOf(await action("markNotificationsRead",
    { sessionToken: admin, ids: n2.items.map((n) => n.id) }));
  check("标已读成功", marked.ok === true && marked.readCount === 2, JSON.stringify(marked));
  check("标已读后未读清零", (await notifs()).total === 0);
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`test-v395: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
