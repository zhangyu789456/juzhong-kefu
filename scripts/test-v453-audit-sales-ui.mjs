// v4.5.3 回归：语音消息（访客与客服录一段语音直接发）。
// 改前实测（v4.5.2 本地服务）：访客调 sendVoiceMessage
// 回 400 未知接口、录音 webm 走 sendFileMessage 被文件
// 白名单拒绝。现 sendVoiceMessage 与文件消息共用
// sendChatAttachment 状态机，kind=voice 落 chat-voice。
// 运行前先 build。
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
check("package.json 版本 4.5.3",
  JSON.parse(read("package.json")).version === "4.5.3");
check("update-core CURRENT_VERSION 4.5.3",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.5.3"'));
const site = read("website/index.html");
check("官网 v4.5.3 与 v4.5<em>.3</em> 且无旧版、含语音消息说明",
  site.includes("v4.5.3") && site.includes("v4.5<em>.3</em>")
  && !site.includes("v4.5.2") && site.includes("语音消息"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.5.3、迁移至 0067",
  readme.includes("当前版本：**v4.5.3**")
  && readme.includes("## v4.5.3 发布说明")
  && readme.includes("0067_voice_messages.sql")
  && readme.includes("drizzle/0001–0067"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.5.3",
  actions.indexOf('version: "4.5.3"') > 0
  && actions.indexOf('version: "4.5.3"')
    < actions.indexOf('version: "4.5.2"'));
check("AGENTS.md v4.5.3 口径行",
  read("AGENTS.md").includes("（v4.5.3）：语音消息唯一口径"));
check("唯一口径接线（共用状态机+语音动作+魔数+生命周期清理）",
  actions.includes("async function sendChatAttachment(")
  && actions.includes("sendVoiceMessage: defineAction")
  && actions.includes("assertVoiceMessageMagic")
  && actions.includes("BLOB_VOICE_RE")
  && actions.includes("chat-voice/")
  && actions.includes("[语音已按附件保留策略清理]"));
check("迁移 0067 双份一致",
  read("drizzle/0067_voice_messages.sql")
    === read("migrations/0067_voice_messages.sql")
  && read("drizzle/0067_voice_messages.sql")
    .includes("ADD COLUMN voice_duration_sec"));
const runner = read("server/src/runner.ts");
check("runner 音频内联 MIME 与访客语音敏感限流",
  runner.includes('".webm": "audio/webm"')
  && runner.includes("visitorVoiceSensitive"));
const app = read("client/src/App.tsx");
check("前端录音面板+语音气泡+发送接线",
  app.includes("startVoiceRecording")
  && app.includes("api.sendVoiceMessage")
  && app.includes('m.kind === "voice"')
  && app.includes('label: "语音", icon: "mic"')
  && app.includes("当前浏览器不支持录音"));
check("访客窗语音文案 8 语言",
  (read("client/src/i18n.tsx").match(/voiceUnavailable:/g) ?? [])
    .length >= 9);
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v453-"));
const port = 45300 + Math.floor(Math.random() * 300);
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
const b64 = (buf) => Buffer.from(buf).toString("base64");
const webm = b64(Buffer.concat(
  [Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(3000, 7)]));
const ogg = b64(Buffer.concat(
  [Buffer.from("OggS"), Buffer.alloc(2000, 3)]));
const m4a = b64(Buffer.concat(
  [Buffer.from([0, 0, 0, 24]), Buffer.from("ftypM4A "),
    Buffer.alloc(2000, 5)]));
const mp3 = b64(Buffer.concat(
  [Buffer.from("ID3"), Buffer.alloc(2000, 9)]));
const wav = b64(Buffer.concat(
  [Buffer.from("RIFF"), Buffer.from([0, 0, 0, 0]),
    Buffer.from("WAVE"), Buffer.alloc(2000, 1)]));
const pdf = b64(Buffer.concat(
  [Buffer.from("%PDF-1.4\n"), Buffer.alloc(1000, 2)]));

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass453!",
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
  check("/health 版本 4.5.3", health?.version === "4.5.3",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs(
    "admin", "TestPass453!", "NewPass453!") };
  await action("createAccount", { ...S,
    account: "a453@example.com", name: "客服甲453",
    role: "agent", password: "AgentInit453!" });
  const A = { sessionToken: await loginAs(
    "a453@example.com", "AgentInit453!", "AgentPass453!") };

  // 访客 AI 接待中发语音：落库 kind=voice、转人工等待、计未读
  const conv = dataOf(await action("visitorStart",
    { visitorName: "语音访客453", contact: "13800000453" }));
  const sent = await action("sendVoiceMessage", {
    conversationId: conv.id, senderRole: "visitor",
    visitorToken: conv.visitorToken, mimeType: "audio/webm;codecs=opus",
    durationSec: 12, dataBase64: webm, clientMessageId: "v453-1" });
  const sentData = dataOf(sent);
  check("访客发语音成功（时长/文件名/签名地址回齐）",
    sent.status === 200 && sentData.ok === true
    && sentData.voiceDurationSec === 12
    && sentData.fileName === "语音消息.webm"
    && String(sentData.fileUrl).includes("/blobs/chat-voice/"),
    errOf(sent));
  const detailV = dataOf(await action("getConversation",
    { id: conv.id, visitorToken: conv.visitorToken }));
  const voiceMsg = (detailV.messages ?? [])
    .find((m) => m.id === sentData.messageId);
  check("访客详情语音消息 kind/body/时长正确且 AI 转人工提示在",
    voiceMsg?.kind === "voice" && voiceMsg.body === "[语音] 12秒"
    && voiceMsg.voiceDurationSec === 12
    && (detailV.messages ?? []).some((m) =>
      m.sender === "ai" && m.body.includes("语音已收到")),
    JSON.stringify(detailV.messages).slice(0, 300));
  const detailA = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  check("AI 接待中发语音转人工等待并计未读",
    detailA.conversation?.status === "waiting"
    && detailA.conversation?.unread >= 1,
    JSON.stringify(detailA.conversation).slice(0, 200));

  // 签名地址内联播放：200 + audio/webm + 非附件；无签名 404
  const play = await fetch(`${base}${sentData.fileUrl}`);
  check("签名地址内联下发音频（content-type 正确、无附件头）",
    play.status === 200
    && (play.headers.get("content-type") ?? "").includes("audio/webm")
    && !play.headers.get("content-disposition"),
    `${play.status} ${play.headers.get("content-type")}`);
  const unsigned = await fetch(
    `${base}${String(sentData.fileUrl).split("?")[0]}`);
  check("无签名直链 404", unsigned.status === 404);

  // 幂等：同键重试回原消息不重复；同键发文件异类拒绝
  const retry = dataOf(await action("sendVoiceMessage", {
    conversationId: conv.id, senderRole: "visitor",
    visitorToken: conv.visitorToken, mimeType: "audio/webm",
    durationSec: 12, dataBase64: webm, clientMessageId: "v453-1" }));
  const crossKind = await action("sendFileMessage", {
    conversationId: conv.id, senderRole: "visitor",
    visitorToken: conv.visitorToken, fileName: "a.pdf",
    dataBase64: pdf, clientMessageId: "v453-1" });
  check("同键重试幂等回原消息、同键异类拒绝",
    retry.messageId === sentData.messageId
    && crossKind.status >= 400
    && errOf(crossKind).includes("已被其它消息占用"),
    errOf(crossKind));

  // 格式与边界：魔数不一致/不支持 mime/时长越界/空数据拒绝
  const badMagic = await action("sendVoiceMessage", {
    conversationId: conv.id, senderRole: "visitor",
    visitorToken: conv.visitorToken, mimeType: "audio/mpeg",
    durationSec: 3, dataBase64: webm, clientMessageId: "v453-bad1" });
  const badMime = await action("sendVoiceMessage", {
    conversationId: conv.id, senderRole: "visitor",
    visitorToken: conv.visitorToken, mimeType: "audio/flac",
    durationSec: 3, dataBase64: webm, clientMessageId: "v453-bad2" });
  const badDur = await action("sendVoiceMessage", {
    conversationId: conv.id, senderRole: "visitor",
    visitorToken: conv.visitorToken, mimeType: "audio/webm",
    durationSec: 121, dataBase64: webm, clientMessageId: "v453-bad3" });
  const empty = await action("sendVoiceMessage", {
    conversationId: conv.id, senderRole: "visitor",
    visitorToken: conv.visitorToken, mimeType: "audio/webm",
    durationSec: 3, dataBase64: "", clientMessageId: "v453-bad4" });
  check("魔数不一致/不支持格式/时长超120/空数据一律拒绝",
    [badMagic, badMime, badDur, empty].every((r) => r.status >= 400),
    [badMagic, badMime, badDur, empty].map(errOf).join(" | "));

  // 权限：伪造/跨会话访客令牌拒绝，未登录冒充客服拒绝
  const conv2 = dataOf(await action("visitorStart",
    { visitorName: "语音访客乙453", contact: "13800001453" }));
  const fakeToken = await action("sendVoiceMessage", {
    conversationId: conv.id, senderRole: "visitor",
    visitorToken: "fake-token-453", mimeType: "audio/webm",
    durationSec: 3, dataBase64: webm, clientMessageId: "v453-bad5" });
  const crossToken = await action("sendVoiceMessage", {
    conversationId: conv.id, senderRole: "visitor",
    visitorToken: conv2.visitorToken, mimeType: "audio/webm",
    durationSec: 3, dataBase64: webm, clientMessageId: "v453-bad6" });
  const fakeAgent = await action("sendVoiceMessage", {
    conversationId: conv.id, senderRole: "agent",
    mimeType: "audio/webm", durationSec: 3, dataBase64: webm,
    clientMessageId: "v453-bad7" });
  check("伪造/跨会话令牌与未登录冒充客服一律拒绝",
    [fakeToken, crossToken, fakeAgent].every((r) => r.status >= 400),
    [fakeToken, crossToken, fakeAgent].map(errOf).join(" | "));

  // 客服发语音接入会话 + 关联工单 SLA 首响
  const ticketId = dataOf(await action("saveTicket", { ...S,
    title: "语音跟进工单453", description: "客服语音回复记首响",
    contact: "13800000453", priority: "高",
    conversationId: conv.id })).id;
  const agentVoice = await action("sendVoiceMessage", { ...A,
    conversationId: conv.id, senderRole: "agent",
    mimeType: "audio/ogg;codecs=opus", durationSec: 8,
    dataBase64: ogg, clientMessageId: "v453-agent1" });
  const afterAgent = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  const db = new Database(join(work, "data", "juzhong.db"),
    { readonly: true });
  const sla = db.query(
    "SELECT sla_first_response_at AS at FROM tickets WHERE id = ?")
    .get(ticketId);
  check("客服发语音接入会话（active+接待人）并记工单 SLA 首响",
    agentVoice.status === 200
    && afterAgent.conversation?.status === "active"
    && afterAgent.conversation?.assignee === "客服甲453"
    && Boolean(sla?.at),
    errOf(agentVoice));

  // 其余容器格式：m4a/mp3/wav 客服发送均可
  const formats = [];
  for (const [mimeType, data] of [["audio/mp4", m4a],
    ["audio/mpeg", mp3], ["audio/wav", wav]]) {
    formats.push(await action("sendVoiceMessage", { ...A,
      conversationId: conv.id, senderRole: "agent", mimeType,
      durationSec: 5, dataBase64: data,
      clientMessageId: `v453-fmt-${mimeType}` }));
  }
  check("m4a/mp3/wav 三种容器均可发送",
    formats.every((r) => r.status === 200 && dataOf(r).ok === true),
    formats.map(errOf).join(" | "));

  // 文件消息共用状态机回归：访客发 PDF 仍成功
  const fileSent = await action("sendFileMessage", {
    conversationId: conv.id, senderRole: "visitor",
    visitorToken: conv.visitorToken, fileName: "说明.pdf",
    dataBase64: pdf, clientMessageId: "v453-file1" });
  check("文件消息经共用状态机发送不受影响",
    fileSent.status === 200 && dataOf(fileSent).ok === true,
    errOf(fileSent));

  // 搜索与导出认语音摘要
  const search = dataOf(await action("searchAll",
    { ...S, keyword: "语音", kinds: ["message"], limit: 20 }));
  const transcript = dataOf(await action(
    "exportConversationTranscript",
    { id: conv.id, visitorToken: conv.visitorToken }));
  check("全局搜索与聊天记录导出认「[语音] N秒」摘要",
    JSON.stringify(search).includes("语音")
    && String(transcript.text ?? "").includes("[语音] 12秒"),
    JSON.stringify(search).slice(0, 200));

  // 黑名单：拉黑后访客发语音拒绝
  await action("blockVisitor", { ...S, conversationId: conv2.id,
    reason: "语音回归拉黑453", days: 1 });
  const blocked = await action("sendVoiceMessage", {
    conversationId: conv2.id, senderRole: "visitor",
    visitorToken: conv2.visitorToken, mimeType: "audio/webm",
    durationSec: 3, dataBase64: webm, clientMessageId: "v453-blocked" });
  check("被拉黑访客发语音拒绝", blocked.status >= 400, errOf(blocked));

  // 已结束：客服发语音拒绝、访客发语音重开
  await action("updateConversation", { ...S, id: conv.id,
    status: "closed" });
  const agentClosed = await action("sendVoiceMessage", { ...A,
    conversationId: conv.id, senderRole: "agent",
    mimeType: "audio/webm", durationSec: 3, dataBase64: webm,
    clientMessageId: "v453-closed-agent" });
  const visitorReopen = await action("sendVoiceMessage", {
    conversationId: conv.id, senderRole: "visitor",
    visitorToken: conv.visitorToken, mimeType: "audio/webm",
    durationSec: 6, dataBase64: webm, clientMessageId: "v453-reopen" });
  const reopened = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  check("已结束客服发语音拒绝、访客发语音重新开启转等待",
    agentClosed.status >= 400 && visitorReopen.status === 200
    && reopened.conversation?.status === "waiting",
    errOf(agentClosed));

  // 撤回：访客撤回刚发的语音，时长/地址清零、旧签名失效
  const reopenData = dataOf(visitorReopen);
  const recall = await action("recallMessage", {
    conversationId: conv.id, messageId: reopenData.messageId,
    visitorToken: conv.visitorToken });
  const afterRecall = dataOf(await action("getConversation",
    { id: conv.id, visitorToken: conv.visitorToken }));
  const recalledMsg = (afterRecall.messages ?? [])
    .find((m) => m.id === reopenData.messageId);
  const oldPlay = await fetch(`${base}${reopenData.fileUrl}`);
  check("撤回语音清时长与地址、旧签名地址失效",
    recall.status === 200 && Boolean(recalledMsg?.recalledAt)
    && recalledMsg.voiceDurationSec === 0
    && recalledMsg.fileUrl === "" && oldPlay.status === 404,
    errOf(recall));

  // 演示隔离：清演示不删真实语音消息
  await action("loadDemo", { ...S });
  await action("clearDemo", { ...S });
  const row = db.query(
    "SELECT kind, voice_duration_sec AS dur, file_url AS url"
    + " FROM messages WHERE id = ?").get(sentData.messageId);
  check("清演示不影响真实语音消息（kind/时长/chat-voice 路径在）",
    row?.kind === "voice" && row.dur === 12
    && String(row.url).startsWith("/blobs/chat-voice/"),
    JSON.stringify(row));
  db.close();
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
