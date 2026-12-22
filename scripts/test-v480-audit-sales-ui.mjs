// v4.8.0 回归：敏感号码自动打码（身份证/银行卡
// 号落库前打码只留前四后四，历史明文一键补打）。
// 改前实测（v4.7.9 本地服务）：访客消息与工单描
// 述中校验位合法身份证号、Luhn 合法银行卡号明文
// 下发客服侧，会话记录导出与工单 CSV 含明文，设
// 置无打码开关。现唯一口径 maskPiiText + 开关
// piiMaskEnabled 默认开 + maskHistoricalPii 补打，
// 无迁移。运行前先 build。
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
check("package.json 版本 4.8.0",
  JSON.parse(read("package.json")).version === "4.8.0");
check("update-core CURRENT_VERSION 4.8.0",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.8.0"'));
const site = read("website/index.html");
check("官网 v4.8.0 与 v4.8<em>.0</em> 且无旧版、含打码功能行",
  site.includes("v4.8.0") && site.includes("v4.8<em>.0</em>")
  && !site.includes("4.7.9") && site.includes("敏感号码自动打码"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.8.0、无迁移口径",
  readme.includes("当前版本：**v4.8.0**")
  && readme.includes("## v4.8.0 发布说明")
  && readme.includes("无迁移（drizzle/0001–0093 不变"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.8.0",
  actions.indexOf('version: "4.8.0"') > 0
  && actions.indexOf('version: "4.8.0"')
    < actions.indexOf('version: "4.7.9"'));
check("AGENTS.md v4.8.0 口径行",
  read("AGENTS.md").includes("（v4.8.0）：敏感号码自动打码唯一口径"));
check("唯一口径接线（maskPiiText/开关/历史补打/迁移包警告）",
  actions.includes("function maskPiiText")
  && actions.includes("piiMaskEnabled: z.boolean().default(true)")
  && actions.includes("maskHistoricalPii: defineAction")
  && actions.includes("迁移包关闭了敏感号码自动打码"));
check("无 0094 迁移、迁移至 0093",
  !existsSync(join(root, "drizzle/0094_ticket_dependencies.sql"))
  && existsSync(join(root, "drizzle/0093_ticket_dependencies.sql")));
const runner = read("server/src/runner.ts");
check("runner 审计登记历史补打",
  runner.includes('maskHistoricalPii: "补打历史敏感号码"'));
const app = read("client/src/App.tsx");
check("前端开关/补打按钮/敏感内容徽标",
  app.includes("敏感号码自动打码")
  && app.includes("api.maskHistoricalPii")
  && app.includes("含敏感内容："));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v480-"));
const dataDir = join(work, "data");
const port = 48060 + Math.floor(Math.random() * 200);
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

const ID = "110101199003077758";      // 校验位合法虚构身份证
const CARD = "6222021234567894";      // Luhn 合法虚构银行卡
const BAD_ID = "110101199003077759";  // 校验位错误
const BAD_CARD = "6222021234567895";  // Luhn 不合法（订单号类）
const PHONE = "13800138000";

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit480!",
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
  check("/health 版本 4.8.0", health?.version === "4.8.0",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit480!",
    "AdminPass480!") };
  await action("createAccount", { ...S,
    account: "agent1-480@example.com", name: "客服甲480",
    role: "agent", password: "Agent1Init480!" });
  const A1 = { sessionToken: await loginAs("agent1-480@example.com",
    "Agent1Init480!", "Agent1Pass480!") };
  const getSettings = async () =>
    dataOf(await action("getSettings", S)).settings;
  const savePatch = async (patch) => {
    const cur = await getSettings();
    return action("saveSettings",
      { ...S, settings: { ...cur, ...patch } });
  };

  check("打码开关默认开启",
    (await getSettings()).piiMaskEnabled === true);

  // A：访客消息打码 + 误伤守卫
  const vis = dataOf(await action("visitorStart",
    { visitorName: "打码访客480", contact: "pii480@example.com" }));
  await action("visitorSend", { conversationId: vis.id,
    visitorToken: vis.visitorToken,
    body: `退款打到卡 ${CARD}，身份证 ${ID}，电话 ${PHONE}` });
  const conv1 = dataOf(await action("getConversation",
    { ...S, id: vis.id }));
  const convText = JSON.stringify(conv1);
  check("访客消息身份证/银行卡打码、电话不打码",
    !convText.includes(ID) && !convText.includes(CARD)
    && convText.includes("6222********7894")
    && convText.includes("1101**********7758")
    && convText.includes(PHONE), convText.slice(0, 400));
  const visitorMsg = (conv1.messages ?? [])
    .find((m) => m.sender === "visitor");
  check("消息带已自动打码标签",
    (visitorMsg?.sensitiveHits ?? "").includes("身份证号已自动打码")
    && (visitorMsg?.sensitiveHits ?? "").includes("银行卡号已自动打码"),
    visitorMsg?.sensitiveHits);
  const logs = dbAll("SELECT word, action FROM sensitive_logs");
  check("敏感日志只记类型标签不记号码原文",
    logs.some((l) => l.word === "身份证号（自动打码）")
    && logs.some((l) => l.word === "银行卡号（自动打码）")
    && !JSON.stringify(logs).includes(ID)
    && !JSON.stringify(logs).includes(CARD),
    JSON.stringify(logs));
  await action("visitorSend", { conversationId: vis.id,
    visitorToken: vis.visitorToken,
    body: `订单号 ${BAD_CARD}，证件 ${BAD_ID}，分组卡 6222 0212 3456 7894` });
  const conv2 = JSON.stringify(dataOf(await action("getConversation",
    { ...S, id: vis.id })));
  check("校验不过长数字不误伤、分组银行卡打码保格式",
    conv2.includes(BAD_CARD) && conv2.includes(BAD_ID)
    && conv2.includes("6222 **** **** 7894")
    && !conv2.includes("6222 0212 3456 7894"), conv2.slice(0, 400));
  const fwId = ID.replace(/[0-9]/g,
    (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));
  await action("visitorSend", { conversationId: vis.id,
    visitorToken: vis.visitorToken, body: `全角证件 ${fwId}` });
  const conv3 = JSON.stringify(dataOf(await action("getConversation",
    { ...S, id: vis.id })));
  check("全角数字身份证同样打码", !conv3.includes(fwId));

  // B：客服消息/编辑/内部备注/定时
  await action("agentSend", { ...A1, conversationId: vis.id,
    body: `已核对尾号，您的卡 ${CARD} 退款处理中` });
  const conv4 = dataOf(await action("getConversation",
    { ...S, id: vis.id }));
  const agentMsg = (conv4.messages ?? [])
    .filter((m) => m.sender === "agent").pop();
  check("客服消息银行卡打码",
    agentMsg && !agentMsg.body.includes(CARD)
    && agentMsg.body.includes("6222********7894"), agentMsg?.body);
  const editR = await action("editMessage", { ...A1,
    conversationId: vis.id, messageId: agentMsg.id,
    body: `更正：身份证 ${ID} 已核对` });
  const conv5 = JSON.stringify(dataOf(await action("getConversation",
    { ...S, id: vis.id })));
  check("编辑消息新文打码", editR.status === 200
    && !conv5.includes(ID), errOf(editR));
  await action("addInternalNote", { ...A1, conversationId: vis.id,
    body: `客户卡号 ${CARD} 待财务核对` });
  const notes = dbAll("SELECT body FROM internal_notes");
  check("内部备注打码",
    notes.length > 0 && !JSON.stringify(notes).includes(CARD),
    JSON.stringify(notes));
  const sched = dataOf(await action("scheduleMessage", { ...A1,
    conversationId: vis.id, body: `明天确认卡 ${CARD} 到账`,
    sendAt: new Date(Date.now() + 3600000).toISOString() }));
  check("定时消息待发正文打码",
    sched.scheduled && !sched.scheduled.body.includes(CARD),
    JSON.stringify(sched).slice(0, 300));

  // C：工单标题/描述/处理记录/催单/评价
  const t = dataOf(await action("saveTicket", { ...S,
    title: `退款到卡 ${CARD}`,
    description: `客户身份证 ${ID} 请核对`,
    contact: "pii480@example.com", priority: "普通",
    status: "处理中", conversationId: vis.id, agentName: "" }));
  const tList = dataOf(await action("listTickets", { ...S }));
  const tItem = (tList.items ?? []).find((x) => x.id === t.id);
  check("工单标题/描述打码",
    tItem && !JSON.stringify(tItem).includes(CARD)
    && !JSON.stringify(tItem).includes(ID),
    JSON.stringify(tItem).slice(0, 300));
  await action("addTicketNote", { ...S, id: t.id,
    agentName: "管理员", body: `已核对卡 ${CARD}` });
  const urge = await action("urgeTicket", { ticketId: t.id,
    visitorToken: vis.visitorToken, note: `卡 ${CARD} 还没到账` });
  const events = dbAll(
    "SELECT detail FROM ticket_events WHERE ticket_id=?", t.id);
  check("处理记录与催单留言打码",
    urge.status === 200
    && !JSON.stringify(events).includes(CARD),
    errOf(urge) + JSON.stringify(events).slice(0, 300));
  await action("updateTicketStatus", { ...S, id: t.id,
    status: "已解决", agentName: "管理员" });
  const rate = await action("rateTicket", { ticketId: t.id,
    visitorToken: vis.visitorToken, score: 5,
    comment: `已到账，卡 ${CARD} 没问题` });
  const tList2 = dataOf(await action("listTickets", { ...S }));
  const tItem2 = (tList2.items ?? []).find((x) => x.id === t.id);
  check("工单评价留言打码",
    rate.status === 200
    && !(tItem2?.satisfactionComment ?? "").includes(CARD),
    errOf(rate) + (tItem2?.satisfactionComment ?? ""));

  // D：预约回访主题打码、联系方式不打
  const vis2 = dataOf(await action("visitorStart",
    { visitorName: "回访访客480", contact: "cb480@example.com" }));
  const cb = await action("requestCallback", {
    conversationId: vis2.id, visitorToken: vis2.visitorToken,
    contact: PHONE, topic: `核对卡 ${CARD} 退款`,
    preferredAt: new Date(Date.now() + 86400000).toISOString() });
  const cbList = JSON.stringify(dataOf(await action(
    "listCallbackRequests", { ...S })));
  check("回访主题打码、联系方式保留",
    cb.status === 200 && !cbList.includes(CARD)
    && cbList.includes(PHONE), errOf(cb) + cbList.slice(0, 300));

  // E：知识库配置文案不打码（对公账号）
  const kb = dataOf(await action("saveKnowledge", { ...S,
    question: "对公打款账号480",
    answer: `请汇入对公账号 ${CARD} 并备注订单号`,
    category: "支付480", enabled: true }));
  const kbList = JSON.stringify(dataOf(await action(
    "listKnowledge", { ...S })));
  check("知识库对公账号文案不打码",
    kb.id > 0 && kbList.includes(CARD), kbList.slice(0, 300));

  // F：开关关闭原文、历史补打守卫与补打
  const off = await savePatch({ piiMaskEnabled: false });
  check("管理员可关闭打码开关", off.status === 200
    && (await getSettings()).piiMaskEnabled === false, errOf(off));
  const vis3 = dataOf(await action("visitorStart",
    { visitorName: "历史访客480", contact: "hist480@example.com" }));
  await action("visitorSend", { conversationId: vis3.id,
    visitorToken: vis3.visitorToken,
    body: `旧消息卡 ${CARD} 身份证 ${ID}` });
  const histBefore = JSON.stringify(dataOf(await action(
    "getConversation", { ...S, id: vis3.id })));
  check("关闭后新消息原文落库（开关真实生效）",
    histBefore.includes(CARD) && histBefore.includes(ID));
  const refusedOff = await action("maskHistoricalPii", { ...S });
  check("开关关闭时历史补打拒绝",
    refusedOff.status >= 400
    && errOf(refusedOff).includes("已关闭"), errOf(refusedOff));
  await savePatch({ piiMaskEnabled: true });
  const refusedAgent = await action("maskHistoricalPii", { ...A1 });
  check("普通客服不能历史补打", refusedAgent.status >= 400,
    errOf(refusedAgent));
  const hist = dataOf(await action("maskHistoricalPii", { ...S }));
  const histAfter = JSON.stringify(dataOf(await action(
    "getConversation", { ...S, id: vis3.id })));
  check("历史补打清掉存量明文并回计数",
    hist.ok === true && hist.maskedRows >= 1
    && hist.idCards >= 1 && hist.bankCards >= 1
    && !histAfter.includes(CARD) && !histAfter.includes(ID),
    JSON.stringify(hist));
  const hist2 = dataOf(await action("maskHistoricalPii", { ...S }));
  check("历史补打幂等（第二遍无新增打码）",
    hist2.maskedRows === 0 && hist2.idCards === 0
    && hist2.bankCards === 0, JSON.stringify(hist2));
  const dbMsgs = dbAll(
    "SELECT body FROM messages WHERE sender IN ('visitor','agent')");
  check("库内消息无身份证/银行卡明文",
    !JSON.stringify(dbMsgs).includes(ID)
    && !JSON.stringify(dbMsgs).includes(CARD));
  const transcript = JSON.stringify(dataOf(await action(
    "exportConversationTranscript", { ...S, id: vis.id })));
  const ticketsCsv = JSON.stringify(dataOf(await action(
    "exportTicketsCsv", { ...S })));
  check("会话记录导出与工单 CSV 无明文",
    !transcript.includes(ID) && !transcript.includes(CARD)
    && !ticketsCsv.includes(ID) && !ticketsCsv.includes(CARD));
  const search = JSON.stringify(dataOf(await action("searchAll",
    { ...S, query: CARD })));
  check("全文搜索号码原文无命中明文", !search.includes(CARD),
    search.slice(0, 300));

  // G：旧客户端保存保留开关 + 迁移包
  const cur = await getSettings();
  const { piiMaskEnabled: _drop, ...legacy } = cur;
  const legacySave = await action("saveSettings",
    { ...S, settings: legacy });
  check("旧客户端不带开关保存保留原值",
    legacySave.status === 200
    && (await getSettings()).piiMaskEnabled === true,
    errOf(legacySave));
  const bundle = dataOf(await action("exportSettingsBundle",
    { ...S }));
  check("设置迁移包含打码开关",
    JSON.stringify(bundle).includes("piiMaskEnabled"),
    JSON.stringify(bundle).slice(0, 200));
  const imp = dataOf(await action("importSettingsBundle", { ...S,
    content: JSON.stringify({
      format: "juzhong-kefu-settings-bundle", bundleVersion: 1,
      settings: { piiMaskEnabled: false } }) }));
  check("导入关闭打码的迁移包警告明示且生效",
    (imp.warnings ?? []).some((w) => w.includes("关闭了敏感号码"))
    && (await getSettings()).piiMaskEnabled === false,
    JSON.stringify(imp).slice(0, 300));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
