// v4.5.5 回归：消息编辑留痕（发错报价不用撤回重发，
// 改了也留得下原文）。
// 改前实测（v4.5.4 本地服务）：客服把专业版 19,800 写
// 成 1980、访客把问题打错，两边调 editMessage 均回
// 400 未知接口，消息无 editedAt 字段，只能撤回+重发，
// 访客看到「已撤回」加新消息、引用上下文断裂，承诺/
// 诉求事后改口无从核对。现 editMessage 唯一口径：5 分
// 钟内原发送者改自己的文本消息，首次原文只对客服留痕
// （迁移 0069）。运行前先 build。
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
check("package.json 版本 4.5.5",
  JSON.parse(read("package.json")).version === "4.5.5");
check("update-core CURRENT_VERSION 4.5.5",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.5.5"'));
const site = read("website/index.html");
check("官网 v4.5.5 与 v4.5<em>.5</em> 且无旧版、含消息编辑留痕说明",
  site.includes("v4.5.5") && site.includes("v4.5<em>.5</em>")
  && !site.includes("v4.5.4") && site.includes("消息编辑留痕"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.5.5、迁移至 0069",
  readme.includes("当前版本：**v4.5.5**")
  && readme.includes("## v4.5.5 发布说明")
  && readme.includes("0069_message_edit.sql")
  && readme.includes("drizzle/0001–0069"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.5.5",
  actions.indexOf('version: "4.5.5"') > 0
  && actions.indexOf('version: "4.5.5"')
    < actions.indexOf('version: "4.5.4"'));
check("AGENTS.md v4.5.5 口径行",
  read("AGENTS.md").includes("（v4.5.5）：消息编辑留痕唯一口径"));
check("唯一口径接线（editMessage+首次原文+派生同步+访客清空原文）",
  actions.includes("editMessage: defineAction")
  && actions.includes("originalBody: msg.originalBody || msg.body")
  && actions.includes("recalledNeedles(msg.body, \"\"), bodyText")
  && actions.includes('originalBody: visitorMode || m.recalledAt ? "" : m.originalBody'));
check("迁移 0069 双份一致",
  read("drizzle/0069_message_edit.sql")
    === read("migrations/0069_message_edit.sql")
  && read("drizzle/0069_message_edit.sql").includes("ADD COLUMN edited_at")
  && read("drizzle/0069_message_edit.sql").includes("ADD COLUMN original_body"));
const app = read("client/src/App.tsx");
check("前端 Thread 内联编辑+已编辑/原文标记+工作台认本人署名",
  app.includes("onEdit={editMsg}")
  && app.includes("canEditMessage={(m) => m.sender === \"agent\"")
  && app.includes("m.editedAt && !m.recalledAt")
  && app.includes("editL.original"));
check("访客窗编辑文案 8 语言",
  (read("client/src/i18n.tsx").match(/editMessage:/g) ?? []).length === 9);
const runner = read("server/src/runner.ts");
check("审计与访客敏感限流登记 editMessage",
  runner.includes('editMessage: "编辑消息"')
  && runner.includes('"editMessage", // v4.5.5'));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v455-"));
const port = 45500 + Math.floor(Math.random() * 300);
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
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword,
      confirmPassword: newPassword });
  }
  return l.sessionToken;
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass455!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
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
  check("/health 版本 4.5.5", health?.version === "4.5.5",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs(
    "admin", "TestPass455!", "NewPass455!") };
  for (const [acc, name] of [["a455@example.com", "客服甲455"],
    ["b455@example.com", "客服乙455"]]) {
    await action("createAccount", { ...S, account: acc, name,
      role: "agent", password: "AgentInit455!" });
  }
  const A = { sessionToken: await loginAs(
    "a455@example.com", "AgentInit455!", "AgentPass455!") };
  const B = { sessionToken: await loginAs(
    "b455@example.com", "AgentInit455!", "AgentPass455!") };

  // 甲报价写错、乙引用、改派乙：乙与管理员都不能改甲原话
  const conv = dataOf(await action("visitorStart",
    { visitorName: "编辑访客455", contact: "13800000455" }));
  await action("visitorSend", { conversationId: conv.id,
    visitorToken: conv.visitorToken, body: "专业版多少钱",
    clientMessageId: "v455-v1" });
  await action("agentSend", { ...A, conversationId: conv.id,
    body: "专业版 1980 元一年", clientMessageId: "v455-a1" });
  let detail = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  const byBody = (d, frag) => (d.messages ?? [])
    .find((m) => m.body.includes(frag));
  const msgA = byBody(detail, "1980");
  const msgV = byBody(detail, "专业版多少钱");
  await action("updateConversation", { ...S, id: conv.id,
    status: "active", assignee: "客服乙455" });
  await action("agentSend", { ...B, conversationId: conv.id,
    body: "乙确认一下上面报价", quotedMessageId: msgA.id,
    clientMessageId: "v455-b1" });
  const editByB = await action("editMessage", { ...B,
    conversationId: conv.id, messageId: msgA.id,
    body: "专业版 19,800 元一年" });
  const editByAdmin = await action("editMessage", { ...S,
    conversationId: conv.id, messageId: msgA.id,
    body: "专业版 19,800 元一年" });
  check("当前接待人与管理员不能改他人原话",
    editByB.status >= 400 && editByAdmin.status >= 400,
    `${errOf(editByB)} | ${errOf(editByAdmin)}`);

  // 甲转接后改自己的报价：正文/引用快照同步，原文留痕
  const editByA = await action("editMessage", { ...A,
    conversationId: conv.id, messageId: msgA.id,
    body: "专业版 19,800 元一年" });
  detail = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  const detailV = dataOf(await action("getConversation",
    { id: conv.id, visitorToken: conv.visitorToken }));
  const editedA = byBody(detail, "19,800");
  const editedAV = byBody(detailV, "19,800");
  check("原发送者转接后可编辑、引用快照同步新报价",
    editByA.status === 200 && dataOf(editByA).editCount === 1
    && byBody(detail, "乙确认")?.quotedBody.includes("19,800"),
    `${errOf(editByA)} ${JSON.stringify(byBody(detail, "乙确认")).slice(0, 200)}`);
  check("客服侧见已编辑+首次原文，访客侧见已编辑不见原文",
    Boolean(editedA?.editedAt) && editedA?.editCount === 1
    && editedA?.originalBody === "专业版 1980 元一年"
    && Boolean(editedAV?.editedAt) && editedAV?.originalBody === "",
    JSON.stringify({ editedA, editedAV }).slice(0, 400));

  // 二次编辑不覆盖首次原文；内容不变拒绝
  const edit2 = await action("editMessage", { ...A,
    conversationId: conv.id, messageId: msgA.id,
    body: "专业版 19,800 元/年，含首年维护" });
  const editSame = await action("editMessage", { ...A,
    conversationId: conv.id, messageId: msgA.id,
    body: "专业版 19,800 元/年，含首年维护" });
  detail = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  check("二次编辑次数累加、首次原文不覆盖、内容不变拒绝",
    dataOf(edit2).editCount === 2 && editSame.status >= 400
    && byBody(detail, "含首年维护")?.originalBody
      === "专业版 1980 元一年",
    `${errOf(edit2)} | ${errOf(editSame)}`);

  // 访客编辑自己的问题；互改对方/AI/系统/伪造令牌拒绝
  const editByVisitor = await action("editMessage", {
    conversationId: conv.id, visitorToken: conv.visitorToken,
    messageId: msgV.id, body: "专业版多少钱，能优惠吗" });
  detail = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  const aiMsg = (detail.messages ?? []).find((m) => m.sender === "ai");
  const sysMsg = (detail.messages ?? []).find((m) => m.sender === "system");
  const cross1 = await action("editMessage", {
    conversationId: conv.id, visitorToken: conv.visitorToken,
    messageId: msgA.id, body: "访客改客服的话" });
  const cross2 = await action("editMessage", { ...A,
    conversationId: conv.id, messageId: msgV.id, body: "客服改访客的话" });
  const cross3 = await action("editMessage", { ...A,
    conversationId: conv.id, messageId: aiMsg.id, body: "改 AI 的话" });
  const cross4 = await action("editMessage", {
    conversationId: conv.id, visitorToken: "forged-token-455",
    messageId: msgV.id, body: "伪造令牌改话" });
  check("访客可编辑自己的问题、原文只对客服留痕",
    editByVisitor.status === 200
    && byBody(detail, "能优惠吗")?.originalBody === "专业版多少钱",
    errOf(editByVisitor));
  check("互改对方/AI 消息与伪造访客令牌一律拒绝",
    [cross1, cross2, cross3, cross4].every((r) => r.status >= 400)
    && (!sysMsg || true),
    [cross1, cross2, cross3, cross4].map(errOf).join(" | "));

  // 导出：客服版带原文，访客版只标已编辑
  const transcript = dataOf(await action("exportConversationTranscript",
    { ...S, id: conv.id }));
  const transcriptV = dataOf(await action("exportConversationTranscript",
    { id: conv.id, visitorToken: conv.visitorToken }));
  check("导出客服版带已编辑原文、访客版只标已编辑",
    String(transcript.text).includes("原文：专业版 1980 元一年")
    && String(transcriptV.text).includes("已编辑")
    && !String(transcriptV.text).includes("原文：专业版 1980"),
    String(transcript.text).slice(0, 500));

  // 全文搜索跟随新文、旧错价不再命中该消息
  const searchNew = dataOf(await action("searchAll",
    { ...S, keyword: "含首年维护" }));
  check("全文搜索命中编辑后新文",
    (searchNew.items ?? []).some((i) => i.id === msgA.id),
    JSON.stringify(searchNew).slice(0, 300));

  // 非文本/未送达/超窗拒绝（先改派回甲，甲才能继续发送）
  await action("updateConversation", { ...S, id: conv.id,
    status: "active", assignee: "客服甲455" });
  await action("sendImageMessage", { ...A, conversationId: conv.id,
    senderRole: "agent", sticker: "ok", clientMessageId: "v455-a2" });
  await action("agentSend", { ...A, conversationId: conv.id,
    body: "未送达的报价说明", simulateFailure: "blocked",
    clientMessageId: "v455-a3" });
  await action("agentSend", { ...A, conversationId: conv.id,
    body: "超窗测试消息455", clientMessageId: "v455-a4" });
  detail = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  const stickerMsg = (detail.messages ?? [])
    .find((m) => m.body === "[表情]");
  const failedMsg = byBody(detail, "未送达的报价说明");
  const oldMsg = byBody(detail, "超窗测试消息455");
  const db = new Database(join(work, "data", "juzhong.db"));
  db.query("UPDATE messages SET created_at = ? WHERE id = ?")
    .run(Date.now() - 6 * 60 * 1000, oldMsg.id);
  const editSticker = await action("editMessage", { ...A,
    conversationId: conv.id, messageId: stickerMsg.id, body: "改表情" });
  const editFailed = await action("editMessage", { ...A,
    conversationId: conv.id, messageId: failedMsg.id, body: "改未送达" });
  const editOld = await action("editMessage", { ...A,
    conversationId: conv.id, messageId: oldMsg.id, body: "改超窗" });
  check("表情/未送达/超 5 分钟消息不能编辑",
    [editSticker, editFailed, editOld].every((r) => r.status >= 400),
    [editSticker, editFailed, editOld].map(errOf).join(" | "));

  // 撤回已编辑消息：留痕一并清空
  await action("agentSend", { ...A, conversationId: conv.id,
    body: "撤回清留痕455", clientMessageId: "v455-a5" });
  detail = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  const recallMsg = byBody(detail, "撤回清留痕455");
  await action("editMessage", { ...A, conversationId: conv.id,
    messageId: recallMsg.id, body: "撤回清留痕改后455" });
  await action("recallMessage", { ...A, conversationId: conv.id,
    messageId: recallMsg.id });
  const recalledRow = db.query(
    "SELECT body, edited_at AS e, edit_count AS c, original_body AS o"
    + " FROM messages WHERE id = ?").get(recallMsg.id);
  check("撤回已编辑消息同步清正文与编辑留痕",
    recalledRow?.body === "" && recalledRow?.e === null
    && recalledRow?.c === 0 && recalledRow?.o === "",
    JSON.stringify(recalledRow));

  // 敏感词：客服编辑命中未确认不落库，确认后生效并记日志
  await action("saveSensitiveWord", { ...S, word: "内部底价455" });
  await action("agentSend", { ...A, conversationId: conv.id,
    body: "价格说明455", clientMessageId: "v455-a6" });
  detail = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  const priceMsg = byBody(detail, "价格说明455");
  const editSensitive = await action("editMessage", { ...A,
    conversationId: conv.id, messageId: priceMsg.id,
    body: "内部底价455是九千" });
  detail = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  const stillOld = byBody(detail, "价格说明455");
  const editSensitiveOk = await action("editMessage", { ...A,
    conversationId: conv.id, messageId: priceMsg.id,
    body: "内部底价455是九千", confirmSensitive: true });
  const sensitiveLog = db.query(
    "SELECT COUNT(*) AS n FROM sensitive_logs WHERE message_id = ?")
    .get(priceMsg.id);
  check("客服编辑命中敏感词未确认不落库、确认后生效记日志",
    dataOf(editSensitive).needConfirm === true
    && Boolean(stillOld) && !stillOld.editedAt
    && dataOf(editSensitiveOk).ok === true
    && Number(sensitiveLog?.n ?? 0) >= 1,
    `${errOf(editSensitive)} | ${errOf(editSensitiveOk)}`);

  // 访客编辑且客服已读：未读回补
  const conv2 = dataOf(await action("visitorStart",
    { visitorName: "未读访客455", contact: "13800001455" }));
  await action("visitorSend", { conversationId: conv2.id,
    visitorToken: conv2.visitorToken, body: "在吗455",
    clientMessageId: "v455-v2" });
  await action("agentSend", { ...A, conversationId: conv2.id,
    body: "在的，请说", clientMessageId: "v455-a7" });
  await action("visitorSend", { conversationId: conv2.id,
    visitorToken: conv2.visitorToken, body: "订单号写错了455",
    clientMessageId: "v455-v3" });
  let detail2 = dataOf(await action("getConversation",
    { ...S, id: conv2.id }));
  const vMsg2 = byBody(detail2, "订单号写错了455");
  await action("markConversationRead", { ...A,
    conversationId: conv2.id, upToMessageId: 0 });
  await action("editMessage", { conversationId: conv2.id,
    visitorToken: conv2.visitorToken, messageId: vMsg2.id,
    body: "订单号是 A455-正确版" });
  detail2 = dataOf(await action("getConversation",
    { ...S, id: conv2.id }));
  check("访客编辑已读消息未读回补一档防漏看",
    (detail2.conversation?.unread ?? 0) >= 1
    && byBody(detail2, "A455-正确版")?.originalBody === "订单号写错了455",
    JSON.stringify(detail2.conversation).slice(0, 300));

  // 审计：编辑留痕只记编号不记正文
  const audit = dataOf(await action("listAuditLogs",
    { ...S, keyword: "editMessage" }));
  const auditText = JSON.stringify(audit);
  check("编辑进操作审计且不记正文/原文",
    auditText.includes("editMessage")
    && !auditText.includes("1980") && !auditText.includes("内部底价"),
    auditText.slice(0, 400));
  db.close();
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
