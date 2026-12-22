// v4.8.6 回归：会话消息置顶。改前实测
// （v4.8.5 本地服务）：访客发订单号后调
// setMessagePinned 回 400 未知接口、会话详情无
// pinnedMessages、列表行无置顶消息数。现增删只经
// setMessagePinned，下发只经 pinnedMessagesOf /
// pinnedMessageCountByConversation。迁移 0098。
// 运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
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
check("package.json 版本 4.8.6",
  JSON.parse(read("package.json")).version === "4.8.6");
check("update-core CURRENT_VERSION 4.8.6",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.8.6"'));
const site = read("website/index.html");
check("官网 v4.8.6 与 v4.8<em>.6</em> 且无旧版、含会话消息置顶功能行",
  site.includes("v4.8.6") && site.includes("v4.8<em>.6</em>")
  && !site.includes("4.8.5") && site.includes("会话消息置顶"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.8.6、迁移至 0098",
  readme.includes("当前版本：**v4.8.6**")
  && readme.includes("## v4.8.6 发布说明")
  && readme.includes("0098_pinned_messages.sql")
  && readme.includes("`drizzle/0001–0098`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.8.6",
  actions.indexOf('version: "4.8.6"') > 0
  && actions.indexOf('version: "4.8.6"')
    < actions.indexOf('version: "4.8.5"'));
check("AGENTS.md v4.8.6 口径行",
  read("AGENTS.md").includes("（v4.8.6）：会话消息置顶唯一口径"));
check("唯一口径接线（增删/下发/审计/开放 API）",
  actions.includes("setMessagePinned: defineAction")
  && actions.includes("pinnedMessagesOf")
  && actions.includes("pinnedMessageCountByConversation")
  && read("server/src/runner.ts")
    .includes('setMessagePinned: "置顶/取消置顶消息"')
  && read("server/src/runner.ts").includes("pinnedMessageCount"));
check("迁移 0098 双份同名同内容",
  existsSync(join(root, "drizzle/0098_pinned_messages.sql"))
  && read("drizzle/0098_pinned_messages.sql")
    === read("migrations/0098_pinned_messages.sql")
  && read("drizzle/0098_pinned_messages.sql")
    .includes("pinned_messages"));
const app = read("client/src/App.tsx");
check("前端置顶条/置顶按钮/列表胶囊",
  app.includes("setMessagePinned")
  && app.includes("pinnedMessages")
  && app.includes("置顶消息")
  && app.includes("jumpToMessage"));
check("访客窗 8 语言置顶文案",
  (read("client/src/i18n.tsx").match(/pinnedMsg:/g) ?? []).length >= 9);
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v486-"));
const dataDir = join(work, "data");
const port = 48660 + Math.floor(Math.random() * 200);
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

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit486!",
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
  check("/health 版本 4.8.6", health?.version === "4.8.6",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit486!",
    "AdminPass486!") };
  await action("createAccount", { ...S,
    account: "agent1-486@example.com", name: "客服甲486",
    role: "agent", password: "Agent1Init486!" });
  await action("createAccount", { ...S,
    account: "agent2-486@example.com", name: "客服乙486",
    role: "agent", password: "Agent2Init486!" });
  const A1 = { sessionToken: await loginAs("agent1-486@example.com",
    "Agent1Init486!", "Agent1Pass486!") };
  const A2 = { sessionToken: await loginAs("agent2-486@example.com",
    "Agent2Init486!", "Agent2Pass486!") };
  const detailOf = async (tok, id) =>
    dataOf(await action("getConversation", { ...tok, id }));
  const byBody = (d, frag) => (d.messages ?? [])
    .find((m) => m.body.includes(frag));

  // A：无人接待公共池置顶 + 幂等 + 双方下发口径
  const vis1 = dataOf(await action("visitorStart",
    { visitorName: "置顶访客486甲",
      contact: "pin486a@example.com" }));
  await action("visitorSend", { conversationId: vis1.id,
    visitorToken: vis1.visitorToken,
    body: "我的订单号是 JZ486001，收货地址滨江路 88 号" });
  for (let i = 1; i <= 3; i++) {
    await action("visitorSend", { conversationId: vis1.id,
      visitorToken: vis1.visitorToken, body: `补充说明486第${i}条` });
  }
  let detail = await detailOf(S, vis1.id);
  check("置顶前详情置顶为空、计数 0",
    (detail.conversation.pinnedMessages ?? []).length === 0
    && detail.conversation.pinnedMessageCount === 0,
    JSON.stringify(detail.conversation.pinnedMessages));
  const orderMsg = byBody(detail, "JZ486001");
  const pin1 = dataOf(await action("setMessagePinned",
    { ...A1, conversationId: vis1.id, messageId: orderMsg.id,
      pinned: true }));
  check("无人接待公共池客服可置顶",
    pin1.ok === true && pin1.changed === true
    && pin1.pinnedMessageCount === 1, JSON.stringify(pin1));
  const pinAgain = dataOf(await action("setMessagePinned",
    { ...A1, conversationId: vis1.id, messageId: orderMsg.id,
      pinned: true }));
  check("重复置顶幂等不重复计数",
    pinAgain.changed === false && pinAgain.pinnedMessageCount === 1,
    JSON.stringify(pinAgain));
  detail = await detailOf(A1, vis1.id);
  const pinRow = detail.conversation.pinnedMessages?.[0];
  check("客服详情置顶条含正文与置顶人",
    pinRow?.messageId === orderMsg.id
    && pinRow.body.includes("JZ486001")
    && pinRow.pinnedBy === "客服甲486"
    && detail.conversation.pinnedMessageCount === 1,
    JSON.stringify(pinRow));
  const visDetail = dataOf(await action("getConversation",
    { id: vis1.id, visitorToken: vis1.visitorToken }));
  check("访客详情见置顶内容不见置顶人",
    visDetail.conversation.pinnedMessages?.[0]?.body
      .includes("JZ486001")
    && visDetail.conversation.pinnedMessages[0].pinnedBy === ""
    && visDetail.conversation.pinnedMessageCount === 1,
    JSON.stringify(visDetail.conversation.pinnedMessages));
  const list1 = dataOf(await action("listConversations", S));
  const row1 = (list1.conversations ?? []).find((c) => c.id === vis1.id);
  check("列表行置顶消息数=1 且不逐行带正文",
    row1?.pinnedMessageCount === 1
    && (row1.pinnedMessages ?? []).length === 0,
    JSON.stringify(row1?.pinnedMessageCount));
  const visitorPin = await action("setMessagePinned",
    { conversationId: vis1.id, messageId: orderMsg.id,
      pinned: false, visitorToken: vis1.visitorToken });
  check("访客不能置顶/取消置顶",
    visitorPin.status >= 400, errOf(visitorPin));

  // B：接待归属权限 + 系统/未送达不可置顶
  await action("updateConversation", { ...S, id: vis1.id,
    status: "active", assignee: "客服甲486" });
  detail = await detailOf(S, vis1.id);
  const chatter = byBody(detail, "补充说明486第1条");
  const pinByOther = await action("setMessagePinned",
    { ...A2, conversationId: vis1.id, messageId: chatter.id,
      pinned: true });
  const unpinByOther = await action("setMessagePinned",
    { ...A2, conversationId: vis1.id, messageId: orderMsg.id,
      pinned: false });
  check("非接待客服不能改他人会话置顶",
    pinByOther.status >= 400
    && errOf(pinByOther).includes("只有接待客服或管理员可以修改")
    && unpinByOther.status >= 400,
    `${errOf(pinByOther)} | ${errOf(unpinByOther)}`);
  const sysMsg = (detail.messages ?? [])
    .find((m) => m.sender === "system");
  const pinSys = await action("setMessagePinned",
    { ...A1, conversationId: vis1.id, messageId: sysMsg.id,
      pinned: true });
  check("系统消息不可置顶",
    pinSys.status >= 400 && errOf(pinSys).includes("系统消息不能置顶"),
    errOf(pinSys));
  await action("agentSend", { ...A1, conversationId: vis1.id,
    body: "这条会被拦截486", simulateFailure: "blocked" });
  detail = await detailOf(S, vis1.id);
  const failedMsg = byBody(detail, "会被拦截486");
  const pinFailed = await action("setMessagePinned",
    { ...A1, conversationId: vis1.id, messageId: failedMsg.id,
      pinned: true });
  check("未送达消息不可置顶",
    failedMsg?.deliveryStatus === "failed"
    && pinFailed.status >= 400
    && errOf(pinFailed).includes("未送达"),
    errOf(pinFailed));
  const pinGhost = await action("setMessagePinned",
    { ...A1, conversationId: vis1.id, messageId: 999999,
      pinned: true });
  check("不存在消息置顶明确报错",
    pinGhost.status >= 400 && errOf(pinGhost).includes("消息不存在"),
    errOf(pinGhost));

  // C：编辑同步新文 + 撤回连带取消
  await action("agentSend", { ...A1, conversationId: vis1.id,
    body: "承诺486：明天下午三点前回电" });
  detail = await detailOf(S, vis1.id);
  const promiseMsg = byBody(detail, "承诺486");
  await action("setMessagePinned", { ...A1, conversationId: vis1.id,
    messageId: promiseMsg.id, pinned: true });
  await action("editMessage", { ...A1, conversationId: vis1.id,
    messageId: promiseMsg.id, body: "承诺486：明天下午四点前回电" });
  detail = await detailOf(S, vis1.id);
  check("置顶正文认编辑后新文",
    detail.conversation.pinnedMessages.some((x) =>
      x.messageId === promiseMsg.id && x.body.includes("四点")),
    JSON.stringify(detail.conversation.pinnedMessages));
  await action("visitorSend", { conversationId: vis1.id,
    visitorToken: vis1.visitorToken, body: "临时信息486待撤回" });
  detail = await detailOf(S, vis1.id);
  const tempMsg = byBody(detail, "临时信息486");
  await action("setMessagePinned", { ...A1, conversationId: vis1.id,
    messageId: tempMsg.id, pinned: true });
  const countBeforeRecall = (await detailOf(S, vis1.id))
    .conversation.pinnedMessageCount;
  await action("recallMessage", { conversationId: vis1.id,
    messageId: tempMsg.id, visitorToken: vis1.visitorToken });
  detail = await detailOf(S, vis1.id);
  check("撤回连带取消置顶不留原文",
    countBeforeRecall === 3
    && detail.conversation.pinnedMessageCount === 2
    && !JSON.stringify(detail.conversation.pinnedMessages)
      .includes("临时信息486"),
    JSON.stringify(detail.conversation.pinnedMessages));
  const pinRecalled = await action("setMessagePinned",
    { ...A1, conversationId: vis1.id, messageId: tempMsg.id,
      pinned: true });
  check("已撤回消息不可再置顶",
    pinRecalled.status >= 400
    && errOf(pinRecalled).includes("已经撤回"),
    errOf(pinRecalled));

  // D：上限 5 条 + 取消幂等
  for (let i = 1; i <= 4; i++) {
    await action("visitorSend", { conversationId: vis1.id,
      visitorToken: vis1.visitorToken, body: `上限填充486第${i}条` });
  }
  detail = await detailOf(S, vis1.id);
  for (let i = 1; i <= 3; i++) {
    const m = byBody(detail, `上限填充486第${i}条`);
    await action("setMessagePinned", { ...A1, conversationId: vis1.id,
      messageId: m.id, pinned: true });
  }
  detail = await detailOf(S, vis1.id);
  check("置顶达到上限 5 条",
    detail.conversation.pinnedMessageCount === 5,
    JSON.stringify(detail.conversation.pinnedMessageCount));
  const sixth = byBody(detail, "上限填充486第4条");
  const pinSixth = await action("setMessagePinned",
    { ...A1, conversationId: vis1.id, messageId: sixth.id,
      pinned: true });
  check("第 6 条置顶被上限拒绝并明示先取消",
    pinSixth.status >= 400
    && errOf(pinSixth).includes("请先取消"),
    errOf(pinSixth));
  const unpin1 = dataOf(await action("setMessagePinned",
    { ...A1, conversationId: vis1.id, messageId: sixth.id,
      pinned: false }));
  check("取消未置顶消息幂等",
    unpin1.changed === false && unpin1.pinnedMessageCount === 5,
    JSON.stringify(unpin1));
  const fill1 = byBody(detail, "上限填充486第1条");
  const unpin2 = dataOf(await action("setMessagePinned",
    { ...A1, conversationId: vis1.id, messageId: fill1.id,
      pinned: false }));
  check("取消置顶生效计数递减",
    unpin2.changed === true && unpin2.pinnedMessageCount === 4,
    JSON.stringify(unpin2));

  // E：合并迁入 + 已合并拒绝
  const visSrc = dataOf(await action("visitorStart",
    { visitorName: "置顶访客486乙", contact: "pin486merge@example.com" }));
  await action("visitorSend", { conversationId: visSrc.id,
    visitorToken: visSrc.visitorToken, body: "源会话订单486M" });
  const visTgt = dataOf(await action("visitorStart",
    { visitorName: "置顶访客486乙", contact: "pin486merge@example.com" }));
  await action("visitorSend", { conversationId: visTgt.id,
    visitorToken: visTgt.visitorToken, body: "保留会话问题486M" });
  const srcDetail = await detailOf(S, visSrc.id);
  const srcMsg = byBody(srcDetail, "源会话订单486M");
  await action("setMessagePinned", { ...S, conversationId: visSrc.id,
    messageId: srcMsg.id, pinned: true });
  const merged = await action("mergeConversations",
    { ...S, sourceId: visSrc.id, targetId: visTgt.id });
  const tgtDetail = await detailOf(S, visTgt.id);
  check("合并后置顶迁入保留会话",
    merged.status === 200
    && tgtDetail.conversation.pinnedMessages.some((x) =>
      x.body.includes("源会话订单486M")),
    JSON.stringify(tgtDetail.conversation.pinnedMessages));
  const pinMerged = await action("setMessagePinned",
    { ...S, conversationId: visSrc.id, messageId: srcMsg.id,
      pinned: false });
  check("已合并会话拒绝改置顶并明示去向",
    pinMerged.status >= 400
    && errOf(pinMerged).includes("已合并到会话"),
    errOf(pinMerged));

  // F：改名连带置顶人
  const accounts = dataOf(await action("listAccounts", S)).items ?? [];
  const a1acct = accounts.find((a) => a.name === "客服甲486");
  await action("updateAccount", { ...S, id: a1acct.id,
    name: "客服丁486", role: "agent",
    email: "agent1-486@example.com" });
  detail = await detailOf(S, vis1.id);
  check("成员改名连带置顶人",
    detail.conversation.pinnedMessages
      .every((x) => x.pinnedBy === "客服丁486"),
    JSON.stringify(detail.conversation.pinnedMessages));

  // G：CSV / 开放 API / 擦除预览
  const csvOut = dataOf(await action("exportConversationsCsv", S));
  check("对话 CSV 含置顶消息数列且数值正确",
    (csvOut.csv ?? "").includes("置顶消息数")
    && (csvOut.csv ?? "").split("\r\n")
      .some((l) => l.includes("置顶访客486甲") && l.endsWith(",4")),
    (csvOut.csv ?? "").slice(0, 300));
  const created = dataOf(await action("createApiKey", { ...S,
    name: "置顶同步486", scopes: ["conversations:read"],
    expiresInDays: 90 }));
  const openRes = await fetch(
    `${base}/open-api/v1/conversations?limit=500`,
    { headers: { "x-api-key": created.apiKey ?? "" } });
  const openBody = await openRes.json().catch(() => ({}));
  const open1 = (openBody.items ?? []).find((c) => c.id === vis1.id);
  check("开放 API 同步置顶数不带正文",
    openRes.status === 200
    && open1?.pinnedMessageCount === 4
    && !JSON.stringify(open1).includes("JZ486001"),
    JSON.stringify(open1).slice(0, 240));
  const preview = dataOf(await action("previewCustomerErasure",
    { ...S, customerKey: "contact:pin486a@example.com" }));
  check("客户擦除预览含置顶消息计数",
    preview.pinnedMessages === 4,
    JSON.stringify(preview).slice(0, 240));

  // H：演示隔离 + 审计只记编号
  await action("loadDemo", S);
  const listDemo = dataOf(await action("listConversations",
    { ...S, includeDemo: true }));
  const demoRow = (listDemo.conversations ?? [])
    .find((c) => c.isDemo);
  check("演示会话存在且置顶数为 0 不串真实计数",
    Boolean(demoRow) && demoRow.pinnedMessageCount === 0,
    JSON.stringify(demoRow?.pinnedMessageCount));
  if (demoRow) {
    const demoDetail = await detailOf(S, demoRow.id);
    const demoMsg = (demoDetail.messages ?? [])
      .find((m) => m.sender !== "system" && !m.recalledAt
        && m.deliveryStatus !== "failed");
    if (demoMsg) {
      const demoPin = dataOf(await action("setMessagePinned",
        { ...S, conversationId: demoRow.id, messageId: demoMsg.id,
          pinned: true }));
      check("演示会话可置顶练习",
        demoPin.ok === true && demoPin.pinnedMessageCount === 1,
        JSON.stringify(demoPin));
    }
    await action("clearDemo", S);
    const afterClear = await detailOf(S, vis1.id);
    check("清演示不影响真实会话置顶",
      afterClear.conversation.pinnedMessageCount === 4,
      JSON.stringify(afterClear.conversation.pinnedMessageCount));
  }
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "setMessagePinned", outcome: "success" }));
  check("置顶审计留痕且不带消息正文",
    (audit.items ?? []).length > 0
    && !JSON.stringify(audit.items ?? []).includes("JZ486001"),
    JSON.stringify(audit.items).slice(0, 300));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
