// v4.6.0 回归：邮件转工单（邮箱渠道入站）。
// 改前实测（v4.5.9 本地服务）：POST /inbound/email
// 落 SPA 首页回 200（服务商误以为送达、工单静默
// 丢失），getInboundEmailConfig 回 400 未知接口。
// 现管理员启用+设密钥后邮件自动建工单、回信归并
// 原工单、messageId 幂等。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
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
check("package.json 版本 4.6.0",
  JSON.parse(read("package.json")).version === "4.6.0");
check("update-core CURRENT_VERSION 4.6.0",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.6.0"'));
const site = read("website/index.html");
check("官网 v4.6.0 与 v4.6<em>.0</em> 且无旧版、含邮件转工单说明",
  site.includes("v4.6.0") && site.includes("v4.6<em>.0</em>")
  && !site.includes("v4.5.9") && site.includes("邮件转工单"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.6.0、迁移至 0074",
  readme.includes("当前版本：**v4.6.0**")
  && readme.includes("## v4.6.0 发布说明")
  && readme.includes("0074_inbound_email.sql")
  && readme.includes("drizzle/0001–0074"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.6.0",
  actions.indexOf('version: "4.6.0"') > 0
  && actions.indexOf('version: "4.6.0"')
    < actions.indexOf('version: "4.5.9"'));
check("AGENTS.md v4.6.0 口径行",
  read("AGENTS.md").includes("（v4.6.0）：邮件转工单唯一口径"));
check("唯一口径接线（handleInboundEmail+配置动作+擦除/删单级联）",
  actions.includes("export async function handleInboundEmail")
  && actions.includes("getInboundEmailConfig: defineAction")
  && actions.includes("saveInboundEmailConfig: defineAction")
  && actions.includes("DELETE FROM inbound_emails")
  && actions.includes("inboundEmailIds: inboundEmailRows"));
const runner = read("server/src/runner.ts");
check("runner 路由/只读登记/审计标签/限流桶",
  runner.includes('path === "/inbound/email"')
  && runner.includes('"getInboundEmailConfig"')
  && runner.includes('saveInboundEmailConfig: "保存邮件转工单配置"')
  && runner.includes('"inboundEmail",'));
check("迁移 0074 双份一致",
  read("drizzle/0074_inbound_email.sql")
    === read("migrations/0074_inbound_email.sql")
  && read("drizzle/0074_inbound_email.sql")
    .includes("CREATE TABLE IF NOT EXISTS inbound_email_config")
  && read("drizzle/0074_inbound_email.sql")
    .includes("CREATE TABLE IF NOT EXISTS inbound_emails"));
const app = read("client/src/App.tsx");
check("前端设置面板+工单邮件徽标+诚实边界文案",
  app.includes("function InboundEmailPanel")
  && app.includes('label: "邮件转工单"')
  && (app.match(/source === "email"/g) ?? []).length >= 2
  && app.includes("不会代发回复邮件"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v460-"));
const dataDir = join(work, "data");
const port = 46050 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 240);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inbound = async (secret, payload) => {
  const r = await fetch(`${base}/inbound/email`, { method: "POST",
    headers: { "Content-Type": "application/json",
      "x-juzhong-inbound-secret": secret },
    body: JSON.stringify(payload) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
async function startServer() {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "InitPass460!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) return await r.json();
    } catch { /* 未就绪 */ }
    await sleep(500);
  }
  throw new Error("服务未启动");
}
async function stopServer() {
  if (!proc) return;
  const p = proc; proc = null;
  p.kill("SIGTERM");
  await Promise.race([
    new Promise((r) => p.once("exit", r)), sleep(5000)]);
  try { p.kill("SIGKILL"); } catch { /* 已退出 */ }
}
const login = async (account, password) =>
  dataOf(await action("login", { account, password }));
const dbRead = (sql, ...params) => {
  const db = new Database(join(dataDir, "juzhong.db"), { readonly: true });
  try { return db.query(sql).all(...params); } finally { db.close(); }
};

try {
  const health = await startServer();
  check("health 版本 4.6.0", health.version === "4.6.0",
    JSON.stringify(health));

  // 未开通：503 如实未开通，不落 SPA 首页假装送达
  const preConfig = await inbound("whatever-secret-123456", {
    from: "customer@example.com", subject: "订单没收到",
    text: "你好", messageId: "pre-1@example.com" });
  check("未开通入站回 503 未开通（改前回 SPA 200 静默丢单）",
    preConfig.status === 503
    && String(preConfig.body.error ?? "").includes("未开通"),
    JSON.stringify(preConfig));

  const adminLogin = await login("admin", "InitPass460!");
  const adminTok = adminLogin.sessionToken;
  await action("changeAccountPassword", {
    sessionToken: adminTok, currentPassword: "InitPass460!",
    newPassword: "AdminPass460!", confirmPassword: "AdminPass460!" });
  const created = dataOf(await action("createAccount", {
    sessionToken: adminTok, account: "13800138460",
    name: "成员甲", role: "agent", password: "MemberInit460!" }));
  check("建普通客服成员甲", Boolean(created.user?.id),
    JSON.stringify(created));
  const aLogin = await login("13800138460", "MemberInit460!");
  const aTok = aLogin.sessionToken;
  await action("changeAccountPassword", {
    sessionToken: aTok, currentPassword: "MemberInit460!",
    newPassword: "MemberPass460!", confirmPassword: "MemberPass460!" });

  // 权限：普通客服/无令牌不能看/改配置
  const agentGet = await action("getInboundEmailConfig",
    { sessionToken: aTok });
  check("普通客服查看邮件配置拒绝",
    agentGet.status >= 400 && errOf(agentGet).includes("管理员"),
    errOf(agentGet));
  const agentSave = await action("saveInboundEmailConfig", {
    sessionToken: aTok, enabled: true, secret: "agent-secret-1234567",
    defaultOwner: "", defaultPriority: "普通" });
  check("普通客服保存邮件配置拒绝", agentSave.status >= 400,
    errOf(agentSave));
  const anonGet = await action("getInboundEmailConfig",
    { sessionToken: "" });
  check("无令牌查看邮件配置拒绝", anonGet.status >= 400,
    errOf(anonGet));

  // 配置校验：无密钥启用/短密钥/不存在负责人拒绝
  const noSecret = await action("saveInboundEmailConfig", {
    sessionToken: adminTok, enabled: true, secret: "",
    defaultOwner: "", defaultPriority: "普通" });
  check("无密钥启用拒绝并明示先设密钥",
    noSecret.status >= 400 && errOf(noSecret).includes("入站密钥"),
    errOf(noSecret));
  const shortSecret = await action("saveInboundEmailConfig", {
    sessionToken: adminTok, enabled: true, secret: "short123",
    defaultOwner: "", defaultPriority: "普通" });
  check("短密钥（<16 位）拒绝",
    shortSecret.status >= 400 && errOf(shortSecret).includes("16"),
    errOf(shortSecret));
  const badOwner = await action("saveInboundEmailConfig", {
    sessionToken: adminTok, enabled: true,
    secret: "inbound-secret-460-test",
    defaultOwner: "不存在的人", defaultPriority: "普通" });
  check("默认负责人不存在拒绝",
    badOwner.status >= 400 && errOf(badOwner).includes("默认负责人"),
    errOf(badOwner));

  const saved = dataOf(await action("saveInboundEmailConfig", {
    sessionToken: adminTok, enabled: true,
    secret: "inbound-secret-460-test",
    defaultOwner: "成员甲", defaultPriority: "高" }));
  check("保存启用配置（默认负责人成员甲/优先级高）",
    saved.ok === true && saved.config?.enabled === true
    && saved.config?.hasSecret === true
    && saved.config?.defaultOwner === "成员甲"
    && saved.config?.defaultPriority === "高",
    JSON.stringify(saved));
  const cfg = dataOf(await action("getInboundEmailConfig",
    { sessionToken: adminTok }));
  check("配置回读不含密钥原文",
    cfg.hasSecret === true
    && !JSON.stringify(cfg).includes("inbound-secret-460-test"));

  // 入站鉴权与参数校验
  const wrongSecret = await inbound("wrong-secret-12345678", {
    from: "customer@example.com", subject: "x", text: "y",
    messageId: "m-wrong@example.com" });
  check("错密钥 401", wrongSecret.status === 401,
    JSON.stringify(wrongSecret));
  const noMsgId = await inbound("inbound-secret-460-test", {
    from: "customer@example.com", subject: "x", text: "y" });
  check("缺 messageId 400", noMsgId.status === 400,
    JSON.stringify(noMsgId));
  const badFrom = await inbound("inbound-secret-460-test", {
    from: "不是邮箱", subject: "x", text: "y",
    messageId: "m-badfrom@example.com" });
  check("发件人非邮箱 400", badFrom.status === 400,
    JSON.stringify(badFrom));
  check("拒绝的入站不建工单",
    dbRead("SELECT count(*) AS n FROM tickets")[0].n === 0);

  // 正常入站建单：引用历史截断、来源/负责人/优先级/SLA
  const first = await inbound("inbound-secret-460-test", {
    from: "Customer@Example.com", fromName: "客户小王",
    subject: "订单三天没到",
    text: "你好，我的订单三天了还没到，请帮忙查一下。\n> 之前客服的回复引用\n> 第二行引用",
    messageId: "<m1@example.com>" });
  const ticketId = first.body.ticketId;
  check("入站建单回工单号", first.status === 200 && ticketId > 0,
    JSON.stringify(first));
  const t1 = dbRead("SELECT * FROM tickets WHERE id = ?", ticketId)[0];
  check("工单来源 email/联系方式小写/负责人/优先级/待处理/SLA 到期",
    t1.source === "email" && t1.contact === "customer@example.com"
    && t1.owner === "成员甲" && t1.priority === "高"
    && t1.status === "待处理" && t1.sla_resolve_due_at > Date.now(),
    JSON.stringify(t1));
  check("正文存入且引用历史截断、发件人署名",
    t1.description.includes("订单三天了还没到")
    && t1.description.includes("客户小王")
    && !t1.description.includes("之前客服的回复引用"),
    t1.description);
  const list = dataOf(await action("listTickets",
    { sessionToken: adminTok }));
  check("工单列表可见邮件工单",
    (list.tickets ?? list.items ?? []).some(
      (t) => t.id === ticketId && t.source === "email"),
    JSON.stringify(list).slice(0, 200));

  // 幂等：同 messageId 重试不重复建单
  const dup = await inbound("inbound-secret-460-test", {
    from: "customer@example.com", subject: "订单三天没到",
    text: "重试同一封", messageId: "m1@example.com" });
  check("同 messageId 重试回 duplicate+原工单号不重复建单",
    dup.body.duplicate === true && dup.body.ticketId === ticketId
    && dbRead("SELECT count(*) AS n FROM tickets")[0].n === 1,
    JSON.stringify(dup));

  // 线程归并：回信追加处理记录
  const reply = await inbound("inbound-secret-460-test", {
    from: "customer@example.com", subject: "Re: 订单三天没到",
    text: "补充一下，订单号是 ORD460001",
    messageId: "m2@example.com", inReplyTo: "<m1@example.com>" });
  check("回信归并原工单 appended",
    reply.body.appended === true && reply.body.ticketId === ticketId,
    JSON.stringify(reply));
  const events = dbRead(
    "SELECT type, operator, detail FROM ticket_events WHERE ticket_id = ? ORDER BY id",
    ticketId);
  check("回信内容进处理记录（邮件署名）",
    events.some((e) => e.detail.includes("ORD460001")
      && e.operator.includes("customer@example.com")),
    JSON.stringify(events));

  // 已解决后回信重新打开
  await action("updateTicketStatus", {
    sessionToken: aTok, id: ticketId, status: "处理中",
    agentName: "成员甲" });
  await action("updateTicketStatus", {
    sessionToken: aTok, id: ticketId, status: "已解决",
    agentName: "成员甲" });
  const reopen = await inbound("inbound-secret-460-test", {
    from: "customer@example.com", subject: "Re: 订单三天没到",
    text: "还是没收到，麻烦再查", messageId: "m3@example.com",
    references: ["m1@example.com", "m2@example.com"] });
  const t2 = dbRead("SELECT status FROM tickets WHERE id = ?",
    ticketId)[0];
  check("已解决工单客户回信重新打开回待处理",
    reopen.body.appended === true && reopen.body.reopened === true
    && t2.status === "待处理",
    JSON.stringify({ reopen, t2 }));

  // html 正文剥标签、script 整段删除
  const htmlMail = await inbound("inbound-secret-460-test", {
    from: "html@example.com", subject: "发票咨询",
    html: "<p>请问<b>发票</b>怎么开？</p><script>alert(1)</script>",
    messageId: "m-html@example.com" });
  const tHtml = dbRead("SELECT description FROM tickets WHERE id = ?",
    htmlMail.body.ticketId)[0];
  check("html 邮件剥标签存纯文本、script 不落库",
    tHtml.description.includes("发票") && tHtml.description.includes("怎么开")
    && !tHtml.description.includes("alert")
    && !tHtml.description.includes("<p>"),
    tHtml.description);

  // 黑名单发件人拦截不建单
  const dbw = new Database(join(dataDir, "juzhong.db"));
  dbw.query(`INSERT INTO visitor_blocklist
    (key_type, block_key, display_name, reason, created_by, created_at)
    VALUES ('contact', 'spam@example.com', '垃圾发件人', '刷单', '管理员', ?)`)
    .run(Date.now());
  dbw.close();
  const beforeBlocked = dbRead("SELECT count(*) AS n FROM tickets")[0].n;
  const blocked = await inbound("inbound-secret-460-test", {
    from: "spam@example.com", subject: "刷单返利",
    text: "加我刷单", messageId: "m-spam@example.com" });
  check("黑名单发件人回 ignored 不建单",
    blocked.status === 200 && blocked.body.ignored === "blocked"
    && dbRead("SELECT count(*) AS n FROM tickets")[0].n === beforeBlocked,
    JSON.stringify(blocked));
  const cfg2 = dataOf(await action("getInboundEmailConfig",
    { sessionToken: adminTok }));
  check("最近记录含 blocked/appended/created 且计数准确",
    cfg2.recent.some((r) => r.status === "blocked")
    && cfg2.recent.some((r) => r.status === "appended")
    && cfg2.recent.some((r) => r.status === "created")
    && cfg2.total >= 5,
    JSON.stringify(cfg2.recent));

  // 敏感词打码模式同访客留言口径
  const settings = dataOf(await action("getSettings",
    { sessionToken: adminTok })).settings;
  settings.sensitiveMode = "mask";
  await action("saveSettings", { sessionToken: adminTok, settings });
  const masked = await inbound("inbound-secret-460-test", {
    from: "mask@example.com", subject: "投诉",
    text: "你们这个傻逼服务太差了", messageId: "m-mask@example.com" });
  const tMask = dbRead("SELECT description FROM tickets WHERE id = ?",
    masked.body.ticketId)[0];
  check("打码模式邮件敏感词落库前打码",
    tMask.description.includes("***")
    && !tMask.description.includes("傻逼"),
    tMask.description);

  // 生成新密钥：只回一次、旧密钥立即失效
  const gen = dataOf(await action("saveInboundEmailConfig", {
    sessionToken: adminTok, enabled: true, secret: "",
    generateSecret: true, defaultOwner: "成员甲",
    defaultPriority: "高" }));
  check("生成新密钥只在响应回一次",
    typeof gen.generatedSecret === "string"
    && gen.generatedSecret.length >= 20,
    JSON.stringify(gen).slice(0, 160));
  const oldKey = await inbound("inbound-secret-460-test", {
    from: "customer@example.com", subject: "x", text: "y",
    messageId: "m-oldkey@example.com" });
  check("旧密钥生成新密钥后立即 401", oldKey.status === 401);
  const newKey = await inbound(gen.generatedSecret, {
    from: "customer@example.com", subject: "新密钥测试",
    text: "用新密钥发的", messageId: "m-newkey@example.com" });
  check("新密钥入站成功", newKey.status === 200 && newKey.body.ticketId > 0,
    JSON.stringify(newKey));
  const cfg3 = dataOf(await action("getInboundEmailConfig",
    { sessionToken: adminTok }));
  check("回读配置不含生成密钥",
    !JSON.stringify(cfg3).includes(gen.generatedSecret));

  // 审计：保存配置留痕且不记密钥
  const audit = dataOf(await action("listAuditLogs", {
    sessionToken: adminTok, search: "邮件转工单", outcome: "all" }));
  check("保存配置进审计且不含密钥原文",
    (audit.items ?? []).some(
      (i) => i.action === "saveInboundEmailConfig")
    && !JSON.stringify(audit).includes("inbound-secret-460-test")
    && !JSON.stringify(audit).includes(gen.generatedSecret),
    JSON.stringify(audit).slice(0, 240));

  // 删工单连带删入站记录，同 messageId 可再建新单
  await action("deleteTicket", { sessionToken: adminTok, id: ticketId });
  check("删工单连带删入站记录",
    dbRead("SELECT count(*) AS n FROM inbound_emails WHERE ticket_id = ?",
      ticketId)[0].n === 0);
  const rebuilt = await inbound(gen.generatedSecret, {
    from: "customer@example.com", subject: "订单三天没到",
    text: "删单后重发", messageId: "m1@example.com" });
  check("删单后同 messageId 重新建单",
    rebuilt.status === 200 && rebuilt.body.ticketId > 0
    && rebuilt.body.ticketId !== ticketId,
    JSON.stringify(rebuilt));

  // 清除密钥同时停用
  const cleared = dataOf(await action("saveInboundEmailConfig", {
    sessionToken: adminTok, enabled: false, secret: "",
    clearSecret: true, defaultOwner: "", defaultPriority: "普通" }));
  check("清除密钥后未启用且无密钥",
    cleared.config?.enabled === false
    && cleared.config?.hasSecret === false,
    JSON.stringify(cleared.config));
  const afterClear = await inbound(gen.generatedSecret, {
    from: "customer@example.com", subject: "x", text: "y",
    messageId: "m-afterclear@example.com" });
  check("清除密钥后入站回 503", afterClear.status === 503);

  // 重启持久化：重新启用后重启，配置与幂等仍在
  await action("saveInboundEmailConfig", {
    sessionToken: adminTok, enabled: true,
    secret: "inbound-secret-460-final",
    defaultOwner: "", defaultPriority: "普通" });
  await stopServer();
  const health2 = await startServer();
  check("重启后版本仍 4.6.0", health2.version === "4.6.0");
  const dupAfterRestart = await inbound("inbound-secret-460-final", {
    from: "customer@example.com", subject: "新密钥测试",
    text: "重启后重试", messageId: "m-newkey@example.com" });
  check("重启后配置生效且幂等仍认原邮件",
    dupAfterRestart.body.duplicate === true,
    JSON.stringify(dupAfterRestart));
} finally {
  await stopServer();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
