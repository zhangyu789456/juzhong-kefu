// v4.2.1 回归：闲置自动结束。
// 改前实测（v4.2.0 本地服务）：客服已回复后回拨消息与
// 会话更新时刻 2 小时，会话仍 active、activeLoads 计 1
// 占接待容量；设置保存 idleAutoCloseMinutes=30 报成功
// 但回读 undefined（静默丢弃），无任何自动结束入口。
// 现设置开启后已回复且超阈值无新消息自动结束，未回复/
// 已暂停/演示/待转接不关，访客再发消息可重开。
// 运行前先 build。回拨时间用 bun:sqlite 直改临时库
// （模拟访客离开），不走任何生产路径。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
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
check("package.json 版本 4.2.1", JSON.parse(read("package.json")).version === "4.2.1");
check("update-core CURRENT_VERSION 4.2.1",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.2.1"'));
const site = read("website/index.html");
check("官网 v4.2.1 与 v4.2<em>.1</em> 且无旧版",
  site.includes("v4.2.1") && site.includes("v4.2<em>.1</em>") && !site.includes("4.2.0"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.2.1、无迁移 0049 不变",
  readme.includes("当前版本：**v4.2.1**") && readme.includes("## v4.2.1 发布说明")
  && readme.includes("drizzle/0001–0049"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.2.1",
  actions.indexOf('version: "4.2.1"') > 0
  && actions.indexOf('version: "4.2.1"') < actions.indexOf('version: "4.2.0"'));
check("AGENTS.md v4.2.1 口径行",
  read("AGENTS.md").includes("（v4.2.1）：闲置自动结束唯一口径"));
check("服务端设置字段/闲置扫描/关闭连带唯一口径",
  actions.includes("idleAutoCloseMinutes: z.number().int().min(0).max(10080).default(0)")
  && actions.includes("async function autoCloseIdleConversations(")
  && actions.includes("await autoCloseIdleConversations(ctx);")
  && actions.includes("await autoCloseIdleConversations(ctx, args.id)")
  && actions.includes("c.status IN ('active', 'bot', 'waiting')")
  && actions.includes("NOT EXISTS (SELECT 1 FROM transfer_records t")
  && actions.includes("NOT EXISTS (SELECT 1 FROM call_sessions cs"));
const app = read("client/src/App.tsx");
check("前端闲置自动结束设置接线（快照/同步/保存/校验/输入）",
  app.includes("idleAutoCloseMinutes: s.idleAutoCloseMinutes")
  && app.includes("next.idleAutoCloseMinutes = settings.idleAutoCloseMinutes")
  && app.includes("payload.idleAutoCloseMinutes = form.idleAutoCloseMinutes")
  && app.includes("闲置自动结束分钟数"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
async function startServer(port) {
  const work = mkdtempSync(join(tmpdir(), "juzhong-v421-"));
  const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass421!",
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const srv = await startServer(42180 + Math.floor(Math.random() * 20));
try {
  check("/health 版本 4.2.1", srv.health?.version === "4.2.1",
    JSON.stringify(srv.health));
  const login = dataOf(await srv.action("login",
    { account: "admin", password: "TestPass421!" }));
  if (login.user?.mustChangePassword) {
    await srv.action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass421!", newPassword: "NewPass421!",
      confirmPassword: "NewPass421!" });
  }
  const S = { sessionToken: login.sessionToken };
  const settingsOf = async () =>
    dataOf(await srv.action("getSettings", S)).settings ?? {};
  const saveSettings = async (patch) => {
    const cur = await settingsOf();
    return srv.action("saveSettings", { ...S, settings: { ...cur, ...patch } });
  };
  const db = new Database(join(srv.work, "data", "juzhong.db"));
  const backdate = (id, hours = 2) => {
    const past = Date.now() - hours * 3600 * 1000;
    db.query("UPDATE messages SET created_at = ? WHERE conversation_id = ?")
      .run(past, id);
    db.query("UPDATE conversations SET updated_at = ?, created_at = ? WHERE id = ?")
      .run(past, past, id);
  };
  const detailOf = async (id) =>
    dataOf(await srv.action("getConversation", { ...S, id }));
  const answeredActive = async (name, contact) => {
    const v = dataOf(await srv.action("visitorStart",
      { visitorName: name, channel: "网站", contact }));
    await srv.action("visitorSend", { conversationId: v.id,
      visitorToken: v.visitorToken, body: `我要投诉退款${name}` });
    await srv.action("updateConversation",
      { ...S, id: v.id, status: "active", intent: "accept" });
    await srv.action("agentSend", { ...S, conversationId: v.id,
      body: `您好，我来帮您处理${name}` });
    return v;
  };

  // A：默认关闭——闲置 2 小时已回复会话不自动结束
  check("默认 idleAutoCloseMinutes=0（关闭）",
    (await settingsOf()).idleAutoCloseMinutes === 0);
  const vA = await answeredActive("闲置甲421", "idle-a421@example.com");
  backdate(vA.id);
  const dA0 = await detailOf(vA.id);
  check("未开启时闲置已回复会话仍接待中",
    dA0.conversation?.status === "active", JSON.stringify(dA0.conversation?.status));

  // B：开启 30 分钟后详情直查自动结束、释放容量、通知接待人
  const save1 = await saveSettings({ idleAutoCloseMinutes: 30 });
  check("保存闲置自动结束 30 分钟并回读",
    save1.status === 200 && (await settingsOf()).idleAutoCloseMinutes === 30,
    JSON.stringify(save1.body));
  const dA = await detailOf(vA.id);
  check("开启后闲置已回复会话自动结束且有系统消息明示重开",
    dA.conversation?.status === "closed"
    && (dA.messages ?? []).some((m) => m.sender === "system"
      && m.body.includes("自动结束") && m.body.includes("重新开启")),
    JSON.stringify({ status: dA.conversation?.status,
      msgs: (dA.messages ?? []).map((m) => m.body) }));
  const listA = dataOf(await srv.action("listConversations", S));
  check("自动结束后接待容量释放（activeLoads 不再计）",
    !(listA.counts?.activeLoads?.["我"] > 0)
    && listA.counts?.statuses?.closed >= 1,
    JSON.stringify(listA.counts));
  const notices = dataOf(await srv.action("listNotifications", S)).items ?? [];
  check("原接待人收到自动结束通知",
    notices.some((n) => n.title === "会话已自动结束（长时间无新消息）"
      && n.conversationId === vA.id),
    JSON.stringify(notices.map((n) => n.title)));

  // C：访客再发消息重开已自动结束会话
  await srv.action("visitorSend", { conversationId: vA.id,
    visitorToken: vA.visitorToken, body: "我回来了，继续投诉421" });
  const dA2 = await detailOf(vA.id);
  check("访客再发消息重开自动结束的会话",
    dA2.conversation?.status !== "closed",
    JSON.stringify(dA2.conversation?.status));

  // D：访客最后留言未回复不关（不埋未答问题）
  const vD = dataOf(await srv.action("visitorStart",
    { visitorName: "未回复421", channel: "网站", contact: "idle-d421@example.com" }));
  await srv.action("visitorSend", { conversationId: vD.id,
    visitorToken: vD.visitorToken, body: "我要投诉退款未回复421" });
  backdate(vD.id);
  const dD = await detailOf(vD.id);
  check("访客未回复问题闲置不自动结束",
    dD.conversation?.status === "waiting", JSON.stringify(dD.conversation?.status));

  // E：已暂停不关；刚回复不久不关
  const vE = await answeredActive("暂停421", "idle-e421@example.com");
  await srv.action("updateConversation", { ...S, id: vE.id,
    snoozeUntil: new Date(Date.now() + 3600 * 1000).toISOString() });
  backdate(vE.id);
  const dE = await detailOf(vE.id);
  check("已暂停会话闲置不自动结束",
    dE.conversation?.status === "snoozed", JSON.stringify(dE.conversation?.status));
  const vF = await answeredActive("刚回复421", "idle-f421@example.com");
  const dF = await detailOf(vF.id);
  check("刚回复未超阈值不自动结束",
    dF.conversation?.status === "active", JSON.stringify(dF.conversation?.status));

  // F：AI 接待已回复闲置——访客详情轮询也能看到自动结束
  await srv.action("saveKnowledge", { ...S, question: "退款多久到账421",
    answer: "退款一般 3 个工作日到账421", category: "售后", enabled: true });
  const vG = dataOf(await srv.action("visitorStart",
    { visitorName: "AI闲置421", channel: "网站" }));
  await srv.action("visitorSend", { conversationId: vG.id,
    visitorToken: vG.visitorToken, body: "退款多久到账421" });
  const dG0 = dataOf(await srv.action("getConversation",
    { id: vG.id, visitorToken: vG.visitorToken }));
  backdate(vG.id);
  const dG = dataOf(await srv.action("getConversation",
    { id: vG.id, visitorToken: vG.visitorToken }));
  check("AI 已回复闲置会话访客详情可见自动结束",
    dG0.conversation?.status === "bot" && dG.conversation?.status === "closed",
    JSON.stringify({ before: dG0.conversation?.status, after: dG.conversation?.status }));

  // G：待接手转接中不关（直插 pending 记录模拟）
  const vH = await answeredActive("待转接421", "idle-h421@example.com");
  db.query(`INSERT INTO transfer_records
    (conversation_id, from_agent, to_group, to_agent, reason, status, created_at)
    VALUES (?, '我', '', '小王', '测试待转接421', 'pending', ?)`)
    .run(vH.id, Date.now());
  backdate(vH.id);
  const dH = await detailOf(vH.id);
  check("待接手转接中闲置不自动结束",
    dH.conversation?.status === "active", JSON.stringify(dH.conversation?.status));

  // H：演示会话不关（直改演示行模拟已回复接待中）
  await srv.action("loadDemo", S);
  const demoRow = db.query(
    "SELECT id FROM conversations WHERE is_demo = 1 ORDER BY id LIMIT 1").get();
  if (demoRow) {
    db.query("UPDATE conversations SET status = 'active', assignee = '我' WHERE id = ?")
      .run(demoRow.id);
    db.query(`UPDATE messages SET sender = 'agent' WHERE id =
      (SELECT MAX(id) FROM messages WHERE conversation_id = ?)`)
      .run(demoRow.id);
    backdate(demoRow.id);
  }
  const dDemo = demoRow ? await detailOf(demoRow.id) : null;
  check("演示会话闲置不自动结束",
    Boolean(demoRow) && dDemo.conversation?.status === "active",
    JSON.stringify(dDemo?.conversation?.status));

  // I：列表懒扫描也能自动结束（等节流窗口过去）
  const vI = await answeredActive("列表扫描421", "idle-i421@example.com");
  backdate(vI.id);
  await sleep(3200);
  const listI = dataOf(await srv.action("listConversations", S));
  const convI = (listI.conversations ?? []).find((c) => c.id === vI.id);
  check("列表读取懒扫描自动结束闲置会话",
    convI?.status === "closed", JSON.stringify(convI?.status));

  // J：旧客户端不带字段保存保留原值；超范围拒绝
  const cur = await settingsOf();
  const { idleAutoCloseMinutes: _omit, ...oldClientSettings } = cur;
  const saveOld = await srv.action("saveSettings",
    { ...S, settings: oldClientSettings });
  check("旧客户端不带闲置字段保存保留原值 30",
    saveOld.status === 200 && (await settingsOf()).idleAutoCloseMinutes === 30,
    JSON.stringify(saveOld.body));
  const saveBad = await saveSettings({ idleAutoCloseMinutes: 10081 });
  check("闲置分钟数超 10080 拒绝保存", saveBad.status !== 200,
    JSON.stringify(saveBad.body));
  db.close();
} finally {
  await srv.stop();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
