// v4.2.6 回归：单会话完整聊天记录导出。
// 改前实测（v4.2.5 本地服务）：建会话发 3 条消息调
// exportConversationTranscript 客服/访客均 400 未知接口，
// 对话 CSV 只有最后一条（前两条不在 CSV 里）。现工作台与
// 访客两处统一导出 txt，访客版隔离内部字段/未送达，撤回
// 只留占位，演示拒绝。运行前先 build。
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
check("package.json 版本 4.2.6", JSON.parse(read("package.json")).version === "4.2.6");
check("update-core CURRENT_VERSION 4.2.6",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.2.6"'));
const site = read("website/index.html");
check("官网 v4.2.6 与 v4.2<em>.6</em> 且无旧版",
  site.includes("v4.2.6") && site.includes("v4.2<em>.6</em>") && !site.includes("4.2.5"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.2.6、无迁移至 0050",
  readme.includes("当前版本：**v4.2.6**") && readme.includes("## v4.2.6 发布说明")
  && readme.includes("无迁移（drizzle/0001–0050 不变）"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.2.6",
  actions.indexOf('version: "4.2.6"') > 0
  && actions.indexOf('version: "4.2.6"') < actions.indexOf('version: "4.2.5"'));
check("AGENTS.md v4.2.6 口径行",
  read("AGENTS.md").includes("（v4.2.6）：单会话聊天记录导出唯一口径"));
check("无新迁移（0051 不存在）",
  !existsSync(join(root, "drizzle/0051_transcript.sql"))
  && existsSync(join(root, "drizzle/0050_knowledge_expiry.sql")));
check("服务端 exportConversationTranscript 访客模式+演示拒绝+上限",
  actions.includes("exportConversationTranscript: defineAction")
  && actions.includes("演示会话不能导出聊天记录")
  && actions.includes("const LIMIT = 5000"));
const runner = read("server/src/runner.ts");
check("runner 只读登记+访客敏感限流登记",
  (runner.match(/"exportConversationTranscript"/g) ?? []).length >= 2);
const app = read("client/src/App.tsx");
check("前端工作台导出+访客两处下载入口",
  app.includes("导出聊天记录") && app.includes("downloadTextFile")
  && (app.match(/vt\.downloadTranscript/g) ?? []).length >= 2);
const i18n = read("client/src/i18n.tsx");
check("访客 8 语言 downloadTranscript 齐全",
  (i18n.match(/downloadTranscript:/g) ?? []).length >= 9);
check("sdk-client 长动作登记 exportConversationTranscript",
  read("client/src/sdk-client.ts").includes('"exportConversationTranscript"'));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v426-"));
const port = 42670 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => r.body.error ?? "";
async function loginAs(account, password) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword: "NewPass426!",
      confirmPassword: "NewPass426!" });
  }
  return l.sessionToken;
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass426!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.2.6", health?.version === "4.2.6", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass426!");
  const S = { sessionToken: admin };

  const vs = dataOf(await action("visitorStart",
    { visitorName: "访客426", contact: "13800000426", memberId: "M426" }));
  check("访客建会话拿到令牌", Boolean(vs.id && vs.visitorToken), JSON.stringify(vs));
  await action("visitorSend", { conversationId: vs.id, visitorToken: vs.visitorToken,
    body: "第一条：订单还没发货426" });
  await action("agentSend", { ...S, conversationId: vs.id,
    body: "第二条：已帮您催仓库426" });
  await action("visitorSend", { conversationId: vs.id, visitorToken: vs.visitorToken,
    body: "第三条：请把完整记录发我426" });
  // 内部备注/标签/优先级：两版都不应带备注，访客版不带标签优先级
  await action("addInternalNote", { ...S, conversationId: vs.id,
    body: "内部备注秘密426" });
  await action("updateConversation", { ...S, id: vs.id, tags: "重点客户426" });

  // A：客服版完整逐条（改前 400、CSV 只有最后一条）
  const agentExp = dataOf(await action("exportConversationTranscript", { ...S, id: vs.id }));
  const at = agentExp.text ?? "";
  check("客服导出完整记录三条齐全且正序（改前 400 未知接口）",
    at.includes("第一条：订单还没发货426") && at.includes("第二条：已帮您催仓库426")
    && at.includes("第三条：请把完整记录发我426")
    && at.indexOf("第一条") < at.indexOf("第二条")
    && at.indexOf("第二条") < at.indexOf("第三条"), at.slice(0, 400));
  check("客服版含联系方式/会员/标签/优先级、不含内部备注",
    at.includes("13800000426") && at.includes("M426")
    && at.includes("重点客户426") && at.includes("优先级：")
    && !at.includes("内部备注秘密426"), at.slice(0, 500));
  check("客服版文件名/count/total/truncated 口径",
    agentExp.filename === `juzhong-conversation-${vs.id}-${new Date().toISOString().slice(0, 10)}.txt`
    && agentExp.count >= 3 && agentExp.count === agentExp.total
    && agentExp.truncated === false && at.startsWith("\uFEFF"),
    JSON.stringify({ f: agentExp.filename, c: agentExp.count, t: agentExp.total }));

  // B：访客版只含自己的记录面，不带内部字段
  const visExp = dataOf(await action("exportConversationTranscript",
    { id: vs.id, visitorToken: vs.visitorToken }));
  const vt2 = visExp.text ?? "";
  check("访客导出自己的完整记录三条齐全",
    vt2.includes("第一条") && vt2.includes("第二条") && vt2.includes("第三条")
    && vt2.includes("导出方：访客本人"), vt2.slice(0, 400));
  check("访客版不带联系方式/会员/标签/优先级/内部备注",
    !vt2.includes("13800000426") && !vt2.includes("M426")
    && !vt2.includes("重点客户426") && !vt2.includes("优先级")
    && !vt2.includes("内部备注秘密426"), vt2.slice(0, 500));

  // C：带访客令牌+客服会话一律访客模式（同浏览器不串身份）
  const mixed = dataOf(await action("exportConversationTranscript",
    { ...S, id: vs.id, visitorToken: vs.visitorToken }));
  check("令牌+客服会话混合调用仍访客版隔离",
    !(mixed.text ?? "").includes("13800000426")
    && (mixed.text ?? "").includes("导出方：访客本人"));

  // D：未送达消息客服版标记、访客版整条不进
  await action("agentSend", { ...S, conversationId: vs.id,
    body: "未送达秘密426", simulateFailure: "blocked" });
  const agentExp2 = dataOf(await action("exportConversationTranscript", { ...S, id: vs.id }));
  const visExp2 = dataOf(await action("exportConversationTranscript",
    { id: vs.id, visitorToken: vs.visitorToken }));
  check("未送达客服版可见并标记、访客版整条不进且 total 不计",
    (agentExp2.text ?? "").includes("未送达秘密426")
    && (agentExp2.text ?? "").includes("未送达")
    && !(visExp2.text ?? "").includes("未送达秘密426")
    && visExp2.total === agentExp2.total - 1,
    JSON.stringify({ a: agentExp2.total, v: visExp2.total }));

  // E：撤回只留占位不回原文（两版）
  const detail = dataOf(await action("getConversation", { ...S, id: vs.id }));
  const third = (detail.messages ?? []).find((m) => (m.body ?? "").includes("第三条"));
  await action("recallMessage", { conversationId: vs.id,
    messageId: third.id, visitorToken: vs.visitorToken });
  const agentExp3 = dataOf(await action("exportConversationTranscript", { ...S, id: vs.id }));
  const visExp3 = dataOf(await action("exportConversationTranscript",
    { id: vs.id, visitorToken: vs.visitorToken }));
  check("撤回后两版只留占位、原文不回",
    (agentExp3.text ?? "").includes("[已撤回]")
    && !(agentExp3.text ?? "").includes("第三条：请把完整记录发我426")
    && !(visExp3.text ?? "").includes("第三条：请把完整记录发我426"));

  // F：文件消息只记文件名不带签名地址
  const PDF = Buffer.from("%PDF-1.4\n% invoice 426 probe\n%%EOF\n").toString("base64");
  await action("sendFileMessage", { conversationId: vs.id,
    visitorToken: vs.visitorToken, senderRole: "visitor",
    fileName: "发票426.pdf", dataBase64: PDF, clientMessageId: "v426-file-1" });
  const visExp4 = dataOf(await action("exportConversationTranscript",
    { id: vs.id, visitorToken: vs.visitorToken }));
  check("文件消息记文件名、不带 blobs 签名地址",
    (visExp4.text ?? "").includes("[文件] 发票426.pdf")
    && !(visExp4.text ?? "").includes("/blobs/"), (visExp4.text ?? "").slice(-400));

  // G：鉴权——无令牌无会话、错令牌、跨会话令牌、不存在会话
  const noAuth = await action("exportConversationTranscript", { id: vs.id });
  check("无会话无令牌拒绝", noAuth.status !== 200 && errOf(noAuth).length > 0,
    JSON.stringify(noAuth.body));
  const badTok = await action("exportConversationTranscript",
    { id: vs.id, visitorToken: "wrong-token-426" });
  check("错访客令牌拒绝", badTok.status === 401, JSON.stringify(badTok.body));
  const vs2 = dataOf(await action("visitorStart", { visitorName: "访客426乙" }));
  const cross = await action("exportConversationTranscript",
    { id: vs.id, visitorToken: vs2.visitorToken });
  check("跨会话令牌拒绝", cross.status === 401, JSON.stringify(cross.body));
  const missing = await action("exportConversationTranscript", { ...S, id: 999999 });
  check("不存在会话明示", errOf(missing).includes("对话不存在"),
    JSON.stringify(missing.body));

  // H：演示会话拒绝导出
  await action("loadDemo", S);
  const list = dataOf(await action("listConversations",
    { ...S, includeDemo: true, bucket: "all" }));
  const demoConv = (list.conversations ?? []).find((c) => c.isDemo);
  check("演示会话样本存在", Boolean(demoConv), JSON.stringify(list).slice(0, 200));
  if (demoConv) {
    const demoExp = await action("exportConversationTranscript",
      { ...S, id: demoConv.id });
    check("演示会话导出被拒绝",
      errOf(demoExp).includes("演示会话不能导出聊天记录"),
      JSON.stringify(demoExp.body));
  }
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
