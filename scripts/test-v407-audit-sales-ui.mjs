// v4.0.7 回归：访客侧内部字段下发收口。
// 改前实测（v4.0.6 本地服务）：访客凭本对话令牌直调
// getConversation 读到触发器设的「紧急」优先级、渠道指定
// 技能组「售后组407」、客服未读 1、暂停回流时刻与接待时刻，
// AI 知识库回复后预览来源 lastMessageSourceRef 还漏出
// 「知识库：退货地址407在哪里」（逐条消息 sourceRef 已清）；
// 未登录 getVisitorConfig 下发每渠道 aiMode 与嵌入域名
// 白名单全表。现访客模式内部字段一律归一默认值，公开配置
// aiMode 归一 inherit、白名单回空数组，服务端判定仍读原
// 设置，客服模式不变。运行前先 bun run build。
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
check("package.json 版本 4.0.7", JSON.parse(read("package.json")).version === "4.0.7");
check("update-core CURRENT_VERSION 4.0.7",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.0.7"'));
const site = read("website/index.html");
check("官网 v4.0.7 与 v4.0<em>.7</em> 且无旧版",
  site.includes("v4.0.7") && site.includes("v4.0<em>.7</em>") && !site.includes("v4.0.6"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.0.7",
  readme.includes("当前版本：**v4.0.7**") && readme.includes("## v4.0.7 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.0.7",
  actions.indexOf('version: "4.0.7"') > 0
  && actions.indexOf('version: "4.0.7"') < actions.indexOf('version: "4.0.6"'));
check("AGENTS.md v4.0.7 口径行",
  read("AGENTS.md").includes("（v4.0.7）：访客侧内部字段下发唯一口径"));
check("访客模式清优先级/技能组/未读/暂停接待时刻/预览来源",
  actions.includes('conv.priority = "普通"; conv.routingGroup = "";')
  && actions.includes("conv.unread = 0; conv.snoozedUntil = null;")
  && actions.includes("conv.handledAt = null; conv.lastMessageSourceRef = \"\";"));
check("公开配置 aiMode 归一 inherit、白名单回空数组",
  actions.includes('assignGroup: "", aiMode: "inherit" as const')
  && actions.includes("embed: { ...s.embed, allowedOrigins: [] }"));
const app = read("client/src/App.tsx");
check("前端设置页渠道区明示内部字段不下发访客",
  app.includes("访客读自己的对话也不下发优先级、指定技能组、客服未读数、暂停/接待时刻等内部字段"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v407-"));
const port = 40770 + Math.floor(Math.random() * 30);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
    INITIAL_ADMIN_PASSWORD: "TestPass123!" },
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
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.0.7", health?.version === "4.0.7", JSON.stringify(health));
  const login = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  await action("changeAccountPassword", { sessionToken: login.sessionToken,
    currentPassword: "TestPass123!", newPassword: "AdminPass456!",
    confirmPassword: "AdminPass456!" });
  const S = { sessionToken: login.sessionToken };
  await action("createSkillGroup",
    { ...S, name: "售后组407", description: "", questionTypes: "" });
  const settings = dataOf(await action("getSettings", S)).settings;
  settings.channels = settings.channels.map((c) => c.name === "网站"
    ? { ...c, assignGroup: "售后组407", aiMode: "always" } : c);
  settings.embed = { ...settings.embed,
    allowedOrigins: ["https://shop.example.com"] };
  check("保存渠道分配组/AI模式/嵌入白名单",
    (await action("saveSettings", { ...S, settings })).status === 200);
  await action("saveKnowledge", { ...S, question: "退货地址407在哪里",
    answer: "退货地址是仓库407号", category: "售后", enabled: true });
  await action("createTriggerRule", { ...S, name: "紧急407", enabled: true,
    matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["退货地址407"] }],
    actions: [{ type: "set_priority", priority: "紧急" }] });

  // 公开配置：内部路由/安全配置不下发，展示字段保留
  const pub = dataOf(await action("getVisitorConfig", {}));
  const web = (pub.channels ?? []).find((c) => c.name === "网站") ?? {};
  check("公开配置不下发渠道 aiMode/分配组（改前 always/售后组）",
    web.aiMode === "inherit" && web.assignGroup === "" && web.enabled === true,
    JSON.stringify(web));
  check("公开配置不下发嵌入域名白名单（改前全表）",
    Array.isArray(pub.embed?.allowedOrigins)
    && pub.embed.allowedOrigins.length === 0 && Boolean(pub.brandName),
    JSON.stringify(pub.embed));
  const adminSettings = dataOf(await action("getSettings", S)).settings;
  check("管理员设置仍读原 aiMode/白名单（服务端判定不受归一影响）",
    adminSettings.channels.find((c) => c.name === "网站")?.aiMode === "always"
    && adminSettings.embed.allowedOrigins.includes("https://shop.example.com"));
  const embedRes = await fetch(`${base}/?juzhong-embed=1`);
  check("嵌入窗 frame-ancestors 仍按原白名单放行",
    (embedRes.headers.get("content-security-policy") ?? "")
      .includes("https://shop.example.com"),
    embedRes.headers.get("content-security-policy") ?? "");

  const vs = dataOf(await action("visitorStart", { visitorName: "访客407" }));
  check("访客建会话成功", Boolean(vs.id && vs.visitorToken), JSON.stringify(vs));
  await action("visitorSend", { conversationId: vs.id,
    visitorToken: vs.visitorToken, body: "退货地址407在哪里" });

  const agent1 = dataOf(await action("getConversation", { ...S, id: vs.id }));
  check("客服视图保留紧急优先级/技能组/预览来源",
    agent1.conversation.priority === "紧急"
    && agent1.conversation.routingGroup === "售后组407"
    && agent1.conversation.lastMessageSourceRef === "知识库：退货地址407在哪里",
    JSON.stringify(agent1.conversation));
  const visitor1 = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken }));
  check("访客视图清优先级/技能组/预览来源（改前全漏）",
    visitor1.conversation.priority === "普通"
    && visitor1.conversation.routingGroup === ""
    && visitor1.conversation.lastMessageSourceRef === ""
    && visitor1.conversation.unread === 0
    && visitor1.conversation.handledAt === null
    && visitor1.conversation.snoozedUntil === null,
    JSON.stringify(visitor1.conversation));
  check("访客仍看到状态与 AI 回复正文、逐条来源为空",
    visitor1.conversation.status === "bot"
    && visitor1.messages.some((m) => m.body.includes("仓库407号")
      && m.sourceRef === ""),
    JSON.stringify(visitor1.messages));

  await action("updateConversation",
    { ...S, id: vs.id, intent: "accept", status: "active" });
  await action("visitorSend", { conversationId: vs.id,
    visitorToken: vs.visitorToken, body: "还在吗407" });
  const agent2 = dataOf(await action("getConversation", { ...S, id: vs.id }));
  check("客服视图保留未读/接待时刻/优先级/技能组",
    agent2.conversation.unread === 1
    && Boolean(agent2.conversation.handledAt)
    && agent2.conversation.priority === "紧急"
    && agent2.conversation.routingGroup === "售后组407",
    JSON.stringify(agent2.conversation));
  const visitor2 = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken }));
  check("访客视图清未读/接待时刻，保留接待客服与状态",
    visitor2.conversation.unread === 0
    && visitor2.conversation.handledAt === null
    && visitor2.conversation.priority === "普通"
    && visitor2.conversation.routingGroup === ""
    && visitor2.conversation.assignee === "我"
    && visitor2.conversation.status === "active",
    JSON.stringify(visitor2.conversation));

  const until = new Date(Date.now() + 3600000).toISOString();
  await action("updateConversation", { ...S, id: vs.id, snoozeUntil: until });
  const agent3 = dataOf(await action("getConversation", { ...S, id: vs.id }));
  const visitor3 = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken }));
  check("暂停时刻只给客服、访客只看到已暂停状态",
    Boolean(agent3.conversation.snoozedUntil)
    && visitor3.conversation.snoozedUntil === null
    && visitor3.conversation.status === "snoozed",
    JSON.stringify(visitor3.conversation));

  const rated = await action("updateConversation",
    { id: vs.id, visitorToken: vs.visitorToken,
      status: "closed", satisfaction: 5 });
  const visitor4 = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken }));
  check("访客结束+评价原路径不变且本人满意度保留",
    rated.status === 200 && visitor4.conversation.status === "closed"
    && visitor4.conversation.satisfaction === 5,
    `${rated.status} ${JSON.stringify(visitor4.conversation)}`);
} finally {
  proc.kill();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
