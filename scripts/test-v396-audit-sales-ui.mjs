// v3.9.6 回归：详情增量同步带旧消息变更，撤回不再残留。
// 改前实测：客服撤回误发消息后，客服/访客两端 getConversation
// 增量（sinceMessageId=游标）都回 messages=[]，客户端缓存旧正文
// 残留到 30 秒全量校准；未送达重发成功增量同样回 []。
// 现 messages.updated_at（迁移 0044）记变更时刻，全部改旧消息
// 路径统一更新，增量另带近 2 分钟内变更的旧消息按 id 覆盖。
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
check("package.json 版本 3.9.6", JSON.parse(read("package.json")).version === "3.9.6");
check("update-core CURRENT_VERSION 3.9.6", read("server/src/update-core.ts").includes('CURRENT_VERSION = "3.9.6"'));
const site = read("website/index.html");
check("官网 v3.9.6 与 v3.9<em>.6</em>", site.includes("v3.9.6") && site.includes("v3.9<em>.6</em>") && !site.includes("v3.9.5"));
const readme = read("README.md");
check("README 当前版本与发布说明 v3.9.6", readme.includes("当前版本：**v3.9.6**") && readme.includes("## v3.9.6 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 3.9.6", actions.indexOf('version: "3.9.6"') > 0
  && actions.indexOf('version: "3.9.6"') < actions.indexOf('version: "3.9.5"'));
check("AGENTS.md v3.9.6 口径行", read("AGENTS.md").includes("（v3.9.6）：详情增量同步带旧消息变更唯一口径"));
const migDrizzle = read("drizzle/0044_message_updated_at.sql");
const migCopy = read("migrations/0044_message_updated_at.sql");
check("迁移 0044 两份一致且回填+索引", migDrizzle === migCopy
  && migDrizzle.includes("ADD COLUMN updated_at")
  && migDrizzle.includes("SET updated_at = created_at")
  && migDrizzle.includes("messages_conversation_updated_idx"));
check("schema messages.updatedAt", read("server/src/schema.ts").includes('updatedAt: integer("updated_at"'));
check("增量查询带近期变更旧消息", actions.includes("mutatedMsgs")
  && actions.includes("lte(schema.messages.id, args.sinceMessageId)")
  && actions.includes("gt(schema.messages.updatedAt, new Date(Date.now() - 120_000))"));
check("改旧消息路径统一更新 updatedAt", (actions.match(/updatedAt: new Date\(\)/g) ?? []).length >= 8,
  String((actions.match(/updatedAt: new Date\(\)/g) ?? []).length));
check("客户端增量合并注释同步", read("client/src/api.ts").includes("v3.9.6 起详情增量另带近 2 分钟内变更的旧消息"));
const app = read("client/src/App.tsx");
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动", site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言 ----
const work = mkdtempSync(join(tmpdir(), "juzhong-v396-"));
const port = 39660 + Math.floor(Math.random() * 40);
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
  check("/health 版本 3.9.6", health?.version === "3.9.6", JSON.stringify(health));
  const login = dataOf(await action("login", { account: "admin", password: "TestPass123!" }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass123!", newPassword: "AdminPass456!", confirmPassword: "AdminPass456!" });
  }
  const admin = login.sessionToken;
  const agentName = login.user.agentName;
  const started = dataOf(await action("visitorStart", { visitorName: "访客396" }));
  const convId = started.id;
  check("访客开对话", convId > 0 && typeof started.visitorToken === "string", JSON.stringify(started).slice(0, 200));
  const full = async () => dataOf(await action("getConversation", { sessionToken: admin, id: convId }));
  const inc = async (cursor, visitor = false) => dataOf(await action("getConversation",
    visitor
      ? { id: convId, visitorToken: started.visitorToken, sinceMessageId: cursor }
      : { sessionToken: admin, id: convId, sinceMessageId: cursor }));

  // 撤回：增量必须带回已撤回的旧消息（改前回 []）
  await action("agentSend", { sessionToken: admin, conversationId: convId,
    body: "误发内容-撤回测试", agentName });
  let view = await full();
  const target = view.messages.find((m) => m.body.includes("误发内容"));
  const cursor1 = view.sync.lastMessageId;
  check("全量读到待撤回消息", !!target && cursor1 === target.id, JSON.stringify(view.sync));
  const rec = dataOf(await action("recallMessage",
    { sessionToken: admin, messageId: target.id, conversationId: convId }));
  check("撤回成功", rec.ok === true, JSON.stringify(rec));
  const incAgent = await inc(cursor1);
  const recalledInc = incAgent.messages.find((m) => m.id === target.id);
  check("客服增量带回撤回变更（正文清空）", !!recalledInc && recalledInc.body === ""
    && !!recalledInc.recalledAt, JSON.stringify(incAgent.messages));
  check("增量游标不被旧变更带偏", incAgent.sync.lastMessageId === cursor1,
    JSON.stringify(incAgent.sync));
  check("增量预览认已撤回", incAgent.conversation.lastMessage === "[已撤回]",
    incAgent.conversation.lastMessage);
  const incVisitor = await inc(cursor1, true);
  const recalledVisitor = incVisitor.messages.find((m) => m.id === target.id);
  check("访客增量带回撤回变更", !!recalledVisitor && recalledVisitor.body === ""
    && !!recalledVisitor.recalledAt, JSON.stringify(incVisitor.messages));

  // 引用快照：引用消息的快照清空也进增量
  await action("agentSend", { sessionToken: admin, conversationId: convId,
    body: "被引用原文396", agentName });
  view = await full();
  const quotedSrc = view.messages.find((m) => m.body === "被引用原文396");
  await action("agentSend", { sessionToken: admin, conversationId: convId,
    body: "引用回复396", agentName, quotedMessageId: quotedSrc.id });
  view = await full();
  const quoting = view.messages.find((m) => m.body === "引用回复396");
  check("引用快照已落库", quoting?.quotedBody === "被引用原文396", JSON.stringify(quoting));
  const cursor2 = view.sync.lastMessageId;
  await action("recallMessage", { sessionToken: admin, messageId: quotedSrc.id, conversationId: convId });
  const incQuote = await inc(cursor2);
  const quotingInc = incQuote.messages.find((m) => m.id === quoting.id);
  check("增量带回引用快照清空", quotingInc?.quotedBody === "[已撤回]",
    JSON.stringify(incQuote.messages));

  // 重发成功：送达状态变更进增量（改前回 []）
  await action("agentSend", { sessionToken: admin, conversationId: convId,
    body: "未送达测试396", agentName, simulateFailure: "platform" });
  view = await full();
  const failMsg = view.messages.find((m) => m.body === "未送达测试396");
  check("未送达消息落库", failMsg?.deliveryStatus === "failed", JSON.stringify(failMsg));
  const cursor3 = view.sync.lastMessageId;
  const retry = dataOf(await action("retryMessage",
    { sessionToken: admin, messageId: failMsg.id, simulateFailure: "none" }));
  check("重发成功", retry.ok === true && retry.delivered === true, JSON.stringify(retry));
  const incRetry = await inc(cursor3);
  const retryInc = incRetry.messages.find((m) => m.id === failMsg.id);
  check("增量带回送达状态变更", retryInc?.deliveryStatus === "sent",
    JSON.stringify(incRetry.messages));

  // OCR 状态落库：访客发图后手动提取（未配置如实回状态）进增量
  const png1x1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  const img = dataOf(await action("sendImageMessage", { visitorToken: started.visitorToken,
    conversationId: convId, senderRole: "visitor", dataBase64: png1x1, mimeType: "image/png" }));
  check("访客发图成功", img.ok === true && img.messageId > 0, JSON.stringify(img));
  view = await full();
  const cursor4 = view.sync.lastMessageId;
  const ocr = dataOf(await action("extractImageText",
    { sessionToken: admin, conversationId: convId, messageId: img.messageId }));
  check("OCR 未配置如实回状态不编造", ["disabled", "not_configured"].includes(ocr.status)
    && ocr.ocrText === "", JSON.stringify(ocr));
  const incOcr = await inc(cursor4);
  const ocrInc = incOcr.messages.find((m) => m.id === img.messageId);
  check("增量带回 OCR 状态变更", ocrInc?.ocrStatus === ocr.status,
    JSON.stringify(incOcr.messages));

  // 原路径不回退：新消息增量、游标推进、全量
  await action("visitorSend", { conversationId: convId,
    visitorToken: started.visitorToken, body: "新消息396" });
  const incNew = await inc(cursor4);
  const newMsg = incNew.messages.find((m) => m.body === "新消息396");
  check("新消息照常进增量且游标推进", !!newMsg && incNew.sync.lastMessageId >= newMsg.id,
    JSON.stringify(incNew.sync));
  const fullAfter = await full();
  check("全量协议不变", fullAfter.sync.full === true && fullAfter.messages.length >= 6
    && fullAfter.messages.find((m) => m.id === target.id)?.body === "",
    JSON.stringify(fullAfter.sync));
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`test-v396: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
