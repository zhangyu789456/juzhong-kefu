/* v2.8.9：APP SDK 文档与离线推送回调接口先行（未配置诚实标注）+
   图片文字提取规则先行（无 OCR 诚实标注）。登录页未动。
   真实推送/OCR 成功路径需管理员自备公网 https 服务，本地只验
   未启用/未配置/内网拒绝如实回报 + 纯规则层签名/状态机。 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildPushPayload, cleanOcrText, integrationStatus, isHttpsWebhookUrl,
  ocrInitialStatus, signPushPayload, verifyPushSignature,
} from "../server/src/app-integration.ts";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const CUR = JSON.parse(read("package.json")).version;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};

check("当前版本为 2.8.9", CUR === "2.8.9", CUR);
check("update-core 与 package.json 一致",
  read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`));
check("官网当前版本一致且无上一版残留",
  (read("website/index.html").match(/v2\.8\.9/g) || []).length >= 3
  && !read("website/index.html").includes("v2.8.8")
  && read("website/index.html").includes("离线推送回调"));
check("README 当前版本与发布说明",
  read("README.md").includes(`当前版本：**v${CUR}**`)
  && read("README.md").includes(`## v${CUR} 发布说明`));
check("登录页尺寸定版未动",
  read("client/src/App.tsx").includes("h-[330px]")
  && read("client/src/App.tsx").includes("max-w-[420px]"));
check("迁移 0036 存在", existsSync(join(root, "drizzle/0036_app_push_ocr.sql")));
check("APP SDK 文档诚实标注未发布/不直连",
  read("docs/APP-SDK与离线推送.md").includes("原生 SDK 包尚未发布")
  && read("docs/APP-SDK与离线推送.md").includes("不直连 APNs"));
check("OCR 文档诚实标注无内置引擎",
  read("docs/图片文字提取规则.md").includes("不内置 OCR 引擎"));

/* ---- 纯规则层 ---- */
check("状态判定 disabled/not_configured/configured",
  integrationStatus(false, "https://x.example.com") === "disabled"
  && integrationStatus(true, "") === "not_configured"
  && integrationStatus(true, "https://x.example.com") === "configured");
check("Webhook 地址只认公网 https 格式",
  isHttpsWebhookUrl("https://push.example.com/cb")
  && !isHttpsWebhookUrl("http://push.example.com/cb")
  && !isHttpsWebhookUrl("https://user:pw@push.example.com/cb")
  && !isHttpsWebhookUrl("not-a-url"));
const payload = buildPushPayload({
  conversationId: 7, messageId: 42, sender: "agent", kind: "text",
  body: "x".repeat(200), channel: "APP", memberId: "u1",
  visitorName: "访客", createdAt: new Date("2026-12-17T00:00:00Z"),
});
check("推送载荷 eventId 幂等键+预览截断 120",
  payload.eventId === "msg-42" && payload.preview.length === 120
  && payload.memberId === "u1");
const body = JSON.stringify(payload);
const sig = signPushPayload("tok", 1700000000, body);
check("推送签名可验、篡改/错 token 拒绝",
  verifyPushSignature("tok", 1700000000, body, sig)
  && !verifyPushSignature("tok", 1700000000, body + " ", sig)
  && !verifyPushSignature("wrong", 1700000000, body, sig));
check("OCR 初始状态机",
  ocrInitialStatus({ sender: "agent", isSticker: false, enabled: true, url: "https://x" }) === "skipped"
  && ocrInitialStatus({ sender: "visitor", isSticker: true, enabled: true, url: "https://x" }) === "skipped"
  && ocrInitialStatus({ sender: "visitor", isSticker: false, enabled: false, url: "" }) === "disabled"
  && ocrInitialStatus({ sender: "visitor", isSticker: false, enabled: true, url: "" }) === "not_configured"
  && ocrInitialStatus({ sender: "visitor", isSticker: false, enabled: true, url: "https://x" }) === "pending");
check("OCR 文本清洗与非法响应",
  cleanOcrText(" 订单号：A123 \r\n\r\n\r\n电话 138 ") === "订单号：A123\n\n电话 138"
  && cleanOcrText(123) === null && cleanOcrText("") === "");

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v289-"));
const port = 28900 + Math.floor(Math.random() * 900);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!" },
    stdio: ["ignore", "pipe", "pipe"],
  });
};
const stopServer = async () => {
  if (!proc) return;
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  proc = null;
};
const waitHealth = async () => {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return await r.json(); }
    catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
};
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (res) => res.body.data ?? {};
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return "";
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    return dataOf(await action("login",
      { account, password: "AgentPass456!" })).sessionToken ?? "";
  }
  return first.sessionToken;
};
const saveSettingsPatch = async (admin, patch) => {
  const cur = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  return action("saveSettings", {
    sessionToken: admin, settings: { ...cur, ...patch },
  });
};
const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

try {
  startServer();
  const health = await waitHealth();
  check("服务启动且版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health).slice(0, 200));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));

  const s0 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("默认推送/OCR 未启用未配置",
    s0.pushCallbackEnabled === false && s0.pushCallbackConfigured === false
    && s0.ocrEnabled === false && s0.ocrConfigured === false);
  const st0 = dataOf(await action("getAppIntegrationStatus", { sessionToken: admin }));
  check("状态接口如实 disabled",
    st0.push?.status === "disabled" && st0.ocr?.status === "disabled"
    && st0.push.message.includes("不直连"), JSON.stringify(st0));
  const test0 = dataOf(await action("testPushCallback", { sessionToken: admin }));
  check("未启用测试回调不发请求如实回报",
    test0.ok === false && test0.status === "disabled", JSON.stringify(test0));

  /* APP 访客建会话 + 客服回复（推送未配置不影响消息） */
  const started = dataOf(await action("visitorStart", {
    visitorName: "APP访客289", channel: "APP", memberId: "user-289",
  }));
  check("APP 渠道建会话带 memberId", Boolean(started.id && started.visitorToken),
    JSON.stringify(started).slice(0, 200));
  await action("visitorSend", {
    conversationId: started.id, visitorToken: started.visitorToken,
    body: "你好，我的订单到哪了",
  });
  const agentReply = dataOf(await action("agentSend", {
    sessionToken: admin, conversationId: started.id, body: "您好，正在为您查询",
  }));
  check("推送未配置客服回复照常送达", agentReply.delivered === true,
    JSON.stringify(agentReply));

  /* 访客发图：OCR 未启用如实 disabled */
  const img1 = dataOf(await action("sendImageMessage", {
    conversationId: started.id, visitorToken: started.visitorToken,
    senderRole: "visitor", dataBase64: PNG_1PX, mimeType: "image/png",
  }));
  check("访客发图 ocrStatus=disabled", img1.ok && img1.ocrStatus === "disabled",
    JSON.stringify(img1));
  const conv1 = dataOf(await action("getConversation", {
    sessionToken: admin, id: started.id,
  }));
  const m1 = (conv1.messages ?? []).find((m) => m.id === img1.messageId);
  check("客服侧看到未提取状态、无编造文字",
    m1?.ocrStatus === "disabled" && m1?.ocrText === "", JSON.stringify(m1));
  const convVisitor = dataOf(await action("getConversation", {
    id: started.id, visitorToken: started.visitorToken,
  }));
  const mv = (convVisitor.messages ?? []).find((m) => m.id === img1.messageId);
  check("访客侧不下发提取状态", mv?.ocrStatus === "" && mv?.ocrText === "");
  const extract0 = dataOf(await action("extractImageText", {
    sessionToken: admin, conversationId: started.id, messageId: img1.messageId,
  }));
  check("未启用手动提取如实 disabled",
    extract0.status === "disabled" && extract0.ocrText === "",
    JSON.stringify(extract0));

  /* 客服发图/表情 skipped */
  const imgAgent = dataOf(await action("sendImageMessage", {
    sessionToken: admin, conversationId: started.id, senderRole: "agent",
    dataBase64: PNG_1PX, mimeType: "image/png",
  }));
  check("客服发图 ocrStatus=skipped", imgAgent.ocrStatus === "skipped",
    JSON.stringify(imgAgent));
  const sticker = dataOf(await action("sendImageMessage", {
    conversationId: started.id, visitorToken: started.visitorToken,
    senderRole: "visitor", sticker: "hello",
  }));
  check("访客表情 ocrStatus=skipped", sticker.ocrStatus === "skipped",
    JSON.stringify(sticker));

  /* 启用但未填地址：not_configured */
  const save1 = await saveSettingsPatch(admin, {
    pushCallbackEnabled: true, pushCallbackUrl: "",
    ocrEnabled: true, ocrWebhookUrl: "",
  });
  check("保存启用未填地址", save1.status === 200, JSON.stringify(save1.body));
  const st1 = dataOf(await action("getAppIntegrationStatus", { sessionToken: admin }));
  check("状态接口如实 not_configured",
    st1.push?.status === "not_configured" && st1.ocr?.status === "not_configured",
    JSON.stringify(st1));
  const img2 = dataOf(await action("sendImageMessage", {
    conversationId: started.id, visitorToken: started.visitorToken,
    senderRole: "visitor", dataBase64: PNG_1PX, mimeType: "image/png",
  }));
  check("启用未配置发图 ocrStatus=not_configured",
    img2.ocrStatus === "not_configured", JSON.stringify(img2));

  /* 配置内网地址：保存通过、调用被 SSRF 拒绝如实 failed */
  const save2 = await saveSettingsPatch(admin, {
    pushCallbackUrl: "https://127.0.0.1:9/callback",
    pushCallbackToken: "push-secret-289",
    ocrWebhookUrl: "https://127.0.0.1:9/ocr",
    ocrWebhookToken: "ocr-secret-289",
  });
  check("保存推送/OCR 配置", save2.status === 200, JSON.stringify(save2.body));
  const s2 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("token 不回读、has/configured 正确",
    s2.pushCallbackToken === "" && s2.hasPushCallbackToken === true
    && s2.pushCallbackConfigured === true
    && s2.ocrWebhookToken === "" && s2.hasOcrWebhookToken === true
    && s2.ocrConfigured === true, JSON.stringify({
      hp: s2.hasPushCallbackToken, pc: s2.pushCallbackConfigured,
      ho: s2.hasOcrWebhookToken, oc: s2.ocrConfigured }));
  const test2 = dataOf(await action("testPushCallback", { sessionToken: admin }));
  check("内网回调被拒如实失败不假装送达",
    test2.ok === false && test2.status === "configured"
    && test2.message.includes("失败"), JSON.stringify(test2));
  const extract2 = dataOf(await action("extractImageText", {
    sessionToken: admin, conversationId: started.id, messageId: img2.messageId,
  }));
  check("内网 OCR 被拒如实 failed 无编造文字",
    extract2.status === "failed" && extract2.ocrText === "",
    JSON.stringify(extract2));

  /* http 地址保存拒绝 */
  const saveHttp = await saveSettingsPatch(admin, {
    pushCallbackUrl: "http://push.example.com/cb",
  });
  check("http 回调地址保存拒绝", saveHttp.status !== 200,
    JSON.stringify(saveHttp.body).slice(0, 200));

  /* 旧客户端保存不带新字段保留原值 */
  const cur = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  const legacy = { ...cur };
  for (const k of ["pushCallbackEnabled", "pushCallbackUrl", "pushCallbackToken",
    "ocrEnabled", "ocrWebhookUrl", "ocrWebhookToken"]) delete legacy[k];
  const saveLegacy = await action("saveSettings",
    { sessionToken: admin, settings: legacy });
  const s3 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("旧客户端保存保留推送/OCR 配置",
    saveLegacy.status === 200 && s3.pushCallbackConfigured === true
    && s3.hasPushCallbackToken === true && s3.ocrConfigured === true
    && s3.hasOcrWebhookToken === true,
    JSON.stringify({ pc: s3.pushCallbackConfigured, oc: s3.ocrConfigured }));

  /* 普通客服不下发回调/OCR 地址 */
  await action("createAccount", {
    sessionToken: admin, account: "agent289@example.com", name: "客服甲289",
    role: "agent", password: "InitPass789!",
  });
  const agent = await loginAs("agent289@example.com", "InitPass789!");
  const sAgent = dataOf(await action("getSettings",
    { sessionToken: agent })).settings;
  check("普通客服不下发 Webhook 地址",
    sAgent.pushCallbackUrl === "" && sAgent.ocrWebhookUrl === ""
    && sAgent.pushCallbackToken === "" && sAgent.ocrWebhookToken === "");
  const testAgent = await action("testPushCallback", { sessionToken: agent });
  check("普通客服不能测试回调", testAgent.status !== 200,
    JSON.stringify(testAgent.body).slice(0, 200));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(`\ntest-v289-app-push-ocr: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
