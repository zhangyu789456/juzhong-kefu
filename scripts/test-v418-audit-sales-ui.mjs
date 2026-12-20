// v4.1.8 回归：文件消息。
// 改前实测（v4.1.7 本地服务）：访客与客服 sendFileMessage 均
// 400 未知接口、PDF 冒充图片被魔数校验拒绝、消息无文件字段
// ——发票/合同/日志/表格只能截图或转外部渠道。现双方可发
// PDF/TXT/LOG/CSV/DOC/DOCX/XLS/XLSX/PPT/PPTX/ZIP ≤5MB，
// 白名单+魔数校验，签名地址附件下载，状态机与发图同口径。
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
check("package.json 版本 4.1.8", JSON.parse(read("package.json")).version === "4.1.8");
check("update-core CURRENT_VERSION 4.1.8",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.1.8"'));
const site = read("website/index.html");
check("官网 v4.1.8 与 v4.1<em>.8</em> 且无旧版",
  site.includes("v4.1.8") && site.includes("v4.1<em>.8</em>") && !site.includes("4.1.7"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.1.8、迁移 0047",
  readme.includes("当前版本：**v4.1.8**") && readme.includes("## v4.1.8 发布说明")
  && readme.includes("drizzle/0001–0047"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.1.8",
  actions.indexOf('version: "4.1.8"') > 0
  && actions.indexOf('version: "4.1.8"') < actions.indexOf('version: "4.1.7"'));
check("AGENTS.md v4.1.8 口径行",
  read("AGENTS.md").includes("（v4.1.8）：文件消息唯一口径"));
check("服务端文件白名单+魔数+状态机唯一口径",
  actions.includes("sendFileMessage: defineAction({")
  && actions.includes("function cleanFileMessageName(")
  && actions.includes("function assertFileMessageMagic(")
  && actions.includes("chat-files/")
  && actions.includes("访客发送文件，AI 无法读取文件内容，转人工"));
check("迁移 0047 drizzle/ 与 migrations/ 同步",
  read("drizzle/0047_file_message.sql")
    === read("migrations/0047_file_message.sql")
  && read("drizzle/0047_file_message.sql").includes("file_name"));
check("runner 访客发文件进 visitor-sensitive 限流",
  read("server/src/runner.ts").includes("visitorFileSensitive"));
const app = read("client/src/App.tsx");
check("前端文件入口/文件卡/待发送条/两处访客文案接线",
  app.includes("sendDocFile") && app.includes('label: "文件"')
  && (app.match(/fileLabels=\{\{ download: vt\.fileDownload/g) ?? []).length === 2
  && (app.match(/pendingFiles=\{imageSender\.pendingFiles\}/g) ?? []).length === 3
  && app.includes("文件已不可下载"));
check("访客窗 8 种语言文件下载文案（类型+8 语言包）",
  (read("client/src/i18n.tsx").match(/fileDownload/g) ?? []).length === 9);
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const b64 = (buf) => Buffer.from(buf).toString("base64");
const PDF = b64("%PDF-1.4\n% invoice 418 probe\n%%EOF\n");
const ZIP = b64(Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from("docx-418-body")]));

async function startServer(port, extraEnv = {}) {
  const work = mkdtempSync(join(tmpdir(), "juzhong-v418-"));
  const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass418!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "", ...extraEnv },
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
  return { work, proc, base, health, action,
    stop: async () => { proc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 500));
      rmSync(work, { recursive: true, force: true }); } };
}
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => String(r.body.error ?? "");

const srv = await startServer(41880 + Math.floor(Math.random() * 20));
try {
  check("/health 版本 4.1.8", srv.health?.version === "4.1.8",
    JSON.stringify(srv.health));
  const login = dataOf(await srv.action("login",
    { account: "admin", password: "TestPass418!" }));
  if (login.user?.mustChangePassword) {
    await srv.action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass418!", newPassword: "NewPass418!",
      confirmPassword: "NewPass418!" });
  }
  const S = { sessionToken: login.sessionToken };
  const detailOf = async (v) =>
    dataOf(await srv.action("getConversation", { id: v.id, visitorToken: v.visitorToken }));
  const agentDetailOf = async (id) =>
    dataOf(await srv.action("getConversation", { ...S, id }));
  const fileMsgs = (d) => (d.messages ?? []).filter((m) => m.kind === "file");

  // A：AI 接待中访客发 PDF → 转人工等待、计未读、文件字段下发
  const v1 = dataOf(await srv.action("visitorStart",
    { visitorName: "文件访客418", channel: "网站", contact: "file418@example.com" }));
  const send1 = await srv.action("sendFileMessage", { conversationId: v1.id,
    visitorToken: v1.visitorToken, senderRole: "visitor",
    fileName: "发票418.pdf", dataBase64: PDF, clientMessageId: "v418-file-1" });
  check("访客发 PDF 成功回文件名/大小/签名地址",
    send1.status === 200 && dataOf(send1).fileName === "发票418.pdf"
    && dataOf(send1).fileSize > 0
    && dataOf(send1).fileUrl.includes("/blobs/chat-files/"),
    JSON.stringify(send1.body).slice(0, 240));
  const d1 = await agentDetailOf(v1.id);
  const f1 = fileMsgs(d1)[0];
  /* 待回复口径与发图一致：AI 转接提示为末条时 awaitingReply
     为 false，等待状态+未读是客服侧信号。 */
  check("AI 接待发文件转人工等待+未读",
    d1.conversation?.status === "waiting" && d1.conversation?.unread >= 1,
    JSON.stringify(d1.conversation).slice(0, 240));
  check("客服详情文件消息字段（kind/body/文件名/大小/下载地址）",
    f1?.body === "[文件] 发票418.pdf" && f1?.fileName === "发票418.pdf"
    && f1?.fileSize > 0 && f1?.fileUrl.includes("sig="),
    JSON.stringify(f1).slice(0, 240));
  const dv1 = await detailOf(v1);
  check("访客详情同样可见自己的文件消息",
    fileMsgs(dv1)[0]?.fileName === "发票418.pdf"
    && Boolean(fileMsgs(dv1)[0]?.fileUrl));

  // B：签名下载可下、附件下发；无签名不可下
  const dl = await fetch(`${srv.base}${f1.fileUrl}`);
  const dlText = await dl.text();
  check("签名地址下载文件内容且附件下发",
    dl.status === 200 && dlText.includes("invoice 418 probe")
    && (dl.headers.get("content-disposition") ?? "").includes("attachment"),
    `${dl.status} ${dl.headers.get("content-disposition")}`);
  const unsigned = f1.fileUrl.split("?")[0];
  const dl2 = await fetch(`${srv.base}${unsigned}`);
  check("无签名地址不可下载", dl2.status === 404, String(dl2.status));

  // C：幂等重试不重复落消息
  const retry = await srv.action("sendFileMessage", { conversationId: v1.id,
    visitorToken: v1.visitorToken, senderRole: "visitor",
    fileName: "发票418.pdf", dataBase64: PDF, clientMessageId: "v418-file-1" });
  const d1b = await agentDetailOf(v1.id);
  check("同 clientMessageId 重试回原消息不重复",
    dataOf(retry).messageId === dataOf(send1).messageId
    && fileMsgs(d1b).length === 1,
    JSON.stringify(retry.body).slice(0, 200));

  // D：白名单/魔数/大小拒绝
  const badExt = await srv.action("sendFileMessage", { conversationId: v1.id,
    visitorToken: v1.visitorToken, senderRole: "visitor",
    fileName: "evil418.exe", dataBase64: PDF, clientMessageId: "v418-bad-1" });
  check("可执行文件扩展名拒绝", errOf(badExt).includes("仅支持"),
    JSON.stringify(badExt.body).slice(0, 200));
  const badMagic = await srv.action("sendFileMessage", { conversationId: v1.id,
    visitorToken: v1.visitorToken, senderRole: "visitor",
    fileName: "伪装418.pdf", dataBase64: b64("not a pdf at all"),
    clientMessageId: "v418-bad-2" });
  check("扩展名与文件头不一致拒绝", errOf(badMagic).includes("不一致"),
    JSON.stringify(badMagic.body).slice(0, 200));
  const badTxt = await srv.action("sendFileMessage", { conversationId: v1.id,
    visitorToken: v1.visitorToken, senderRole: "visitor",
    fileName: "二进制418.txt",
    dataBase64: b64(Buffer.from([0x61, 0x00, 0x62])),
    clientMessageId: "v418-bad-3" });
  check("二进制伪装文本拒绝", errOf(badTxt).includes("不一致"),
    JSON.stringify(badTxt.body).slice(0, 200));
  const tooBig = await srv.action("sendFileMessage", { conversationId: v1.id,
    visitorToken: v1.visitorToken, senderRole: "visitor",
    fileName: "大文件418.txt",
    dataBase64: b64(Buffer.alloc(5 * 1024 * 1024 + 1, 0x61)),
    clientMessageId: "v418-bad-4" });
  check("超过 5MB 拒绝", errOf(tooBig).includes("5MB"),
    JSON.stringify(tooBig.body).slice(0, 200));
  const noToken = await srv.action("sendFileMessage", { conversationId: v1.id,
    senderRole: "visitor", fileName: "发票418.pdf", dataBase64: PDF,
    clientMessageId: "v418-bad-5" });
  check("访客无令牌发文件拒绝", noToken.status !== 200,
    JSON.stringify(noToken.body).slice(0, 200));

  // E：客服接入后发合同 docx，访客可见；待回复清掉
  await srv.action("updateConversation",
    { ...S, id: v1.id, intent: "accept", status: "active" });
  const sendAgent = await srv.action("sendFileMessage", { ...S,
    conversationId: v1.id, senderRole: "agent",
    fileName: "合同418.docx", dataBase64: ZIP, clientMessageId: "v418-agent-1" });
  check("客服发 docx 成功", sendAgent.status === 200
    && dataOf(sendAgent).fileName === "合同418.docx",
    JSON.stringify(sendAgent.body).slice(0, 200));
  const dv2 = await detailOf(v1);
  check("访客可见客服文件且可下载",
    fileMsgs(dv2).some((m) => m.fileName === "合同418.docx" && m.fileUrl));
  const d2 = await agentDetailOf(v1.id);
  check("客服发文件后待回复清掉", d2.conversation?.awaitingReply === false);

  // F：接待中访客再发 txt → 待回复+未读
  const sendTxt = await srv.action("sendFileMessage", { conversationId: v1.id,
    visitorToken: v1.visitorToken, senderRole: "visitor",
    fileName: "日志418.txt", dataBase64: b64("error log 418 line\n"),
    clientMessageId: "v418-file-2" });
  const d3 = await agentDetailOf(v1.id);
  check("接待中访客发文件计未读+待回复",
    sendTxt.status === 200 && d3.conversation?.unread >= 1
    && d3.conversation?.awaitingReply === true,
    JSON.stringify(d3.conversation).slice(0, 200));

  // G：全局搜索与导出认文件摘要
  const search = dataOf(await srv.action("searchAll",
    { ...S, keyword: "发票418" }));
  check("全局搜索可搜文件名", (search.items ?? [])
    .some((i) => i.kind === "message" && i.conversationId === v1.id),
    JSON.stringify(search).slice(0, 240));
  const exp = dataOf(await srv.action("exportConversationsCsv", { ...S }));
  check("对话导出末条摘要为文件消息",
    String(exp.csv ?? "").includes("[文件] 日志418.txt"),
    String(exp.csv ?? "").slice(0, 300));

  // H：撤回客服文件清字段且旧签名地址打不开
  const agentFile = fileMsgs(await agentDetailOf(v1.id))
    .find((m) => m.fileName === "合同418.docx");
  const recall = await srv.action("recallMessage", { ...S,
    conversationId: v1.id, messageId: agentFile.id });
  const d4 = await agentDetailOf(v1.id);
  const recalled = (d4.messages ?? []).find((m) => m.id === agentFile.id);
  check("撤回文件消息清文件名/大小/地址",
    recall.status === 200 && recalled?.fileName === ""
    && recalled?.fileSize === 0 && recalled?.fileUrl === ""
    && Boolean(recalled?.recalledAt),
    JSON.stringify(recalled).slice(0, 240));
  const dl3 = await fetch(`${srv.base}${agentFile.fileUrl}`);
  check("撤回后旧签名地址不可下载", dl3.status === 404, String(dl3.status));

  // I：已结束客服发文件拒绝、访客发文件重开
  await srv.action("updateConversation", { ...S, id: v1.id, status: "closed" });
  const agentClosed = await srv.action("sendFileMessage", { ...S,
    conversationId: v1.id, senderRole: "agent",
    fileName: "合同418.docx", dataBase64: ZIP, clientMessageId: "v418-agent-2" });
  check("已结束会话客服发文件拒绝", errOf(agentClosed).includes("已结束"),
    JSON.stringify(agentClosed.body).slice(0, 200));
  const reopen = await srv.action("sendFileMessage", { conversationId: v1.id,
    visitorToken: v1.visitorToken, senderRole: "visitor",
    fileName: "补充418.csv", dataBase64: b64("a,b\n1,2\n"),
    clientMessageId: "v418-file-3" });
  const d5 = await agentDetailOf(v1.id);
  check("已结束访客发文件重新开启转等待",
    reopen.status === 200 && d5.conversation?.status === "waiting",
    JSON.stringify(d5.conversation).slice(0, 200));

  // J：拉黑后访客发文件拦截
  await srv.action("blockVisitor",
    { ...S, conversationId: v1.id, reason: "文件刷屏418", days: 1 });
  const blocked = await srv.action("sendFileMessage", { conversationId: v1.id,
    visitorToken: v1.visitorToken, senderRole: "visitor",
    fileName: "发票418.pdf", dataBase64: PDF, clientMessageId: "v418-file-4" });
  check("被拉黑访客发文件拦截", blocked.status !== 200,
    JSON.stringify(blocked.body).slice(0, 200));
} finally {
  await srv.stop();
}

// K：访客发文件进 visitor-sensitive 限流（敏感桶 5/分）
const srv2 = await startServer(41840 + Math.floor(Math.random() * 20),
  { RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "5" });
try {
  const v = dataOf(await srv2.action("visitorStart",
    { visitorName: "限流访客418", channel: "网站" }));
  let okCount = 0, limited = 0;
  for (let i = 0; i < 8; i++) {
    const r = await srv2.action("sendFileMessage", { conversationId: v.id,
      visitorToken: v.visitorToken, senderRole: "visitor",
      fileName: `限流418-${i}.txt`, dataBase64: b64(`line ${i}\n`),
      clientMessageId: `v418-rl-${i}` });
    if (r.status === 200) okCount++;
    if (r.status === 429) limited++;
  }
  check("访客发文件受敏感限流（建会话占 1、5/分内放行、超出 429）",
    okCount <= 4 && limited >= 3, `ok=${okCount} limited=${limited}`);
} finally {
  await srv2.stop();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
