// v4.0.6 回归：访客发真实图片进低频敏感限流。
// 改前实测（v4.0.5 本地服务，RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN=5）：
// 访客连发 8 张真实图片全部 200、落盘 8 份 blobs，敏感桶只记建
// 会话——每张 ≤5MB 落盘（附件保留默认永久），配 OCR 时还自动
// 调用管理员自备 OCR Webhook，却整入口同走 visitor 3000/分高频
// 桶。现访客真实图片（非表情）与建会话同进 visitor-sensitive
// 桶，判定认 senderRole="visitor" 与 visitorToken（塞伪造
// sessionToken 不绕回高频桶）；表情、客服发图、访客发消息不变。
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
check("package.json 版本 4.0.6", JSON.parse(read("package.json")).version === "4.0.6");
check("update-core CURRENT_VERSION 4.0.6",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.0.6"'));
const site = read("website/index.html");
check("官网 v4.0.6 与 v4.0<em>.6</em> 且无旧版",
  site.includes("v4.0.6") && site.includes("v4.0<em>.6</em>") && !site.includes("v4.0.5"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.0.6",
  readme.includes("当前版本：**v4.0.6**") && readme.includes("## v4.0.6 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.0.6",
  actions.indexOf('version: "4.0.6"') > 0
  && actions.indexOf('version: "4.0.6"') < actions.indexOf('version: "4.0.5"'));
check("AGENTS.md v4.0.6 口径行",
  read("AGENTS.md").includes("（v4.0.6）：访客低频敏感限流唯一口径续"));
const runner = read("server/src/runner.ts");
check("runner 访客真实图片进敏感桶且判定认 senderRole/visitorToken",
  runner.includes("visitorImageSensitive")
  && runner.includes('args?.senderRole === "visitor"')
  && runner.includes("!args?.sticker"));
const app = read("client/src/App.tsx");
check("前端设置页 OCR 区明示访客发图限流口径",
  app.includes("访客发真实图片按低频敏感动作限流"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（两台本地服务，敏感限流设 5/分）----
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
async function startServer(tag) {
  const work = mkdtempSync(join(tmpdir(), `juzhong-v406-${tag}-`));
  const port = 40660 + Math.floor(Math.random() * 40);
  const base = `http://127.0.0.1:${port}`;
  const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "5" },
    stdio: ["ignore", "pipe", "pipe"] });
  const action = async (name, args) => {
    const r = await fetch(`${base}/actions`, { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: name, args }) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  return { work, proc, action, health };
}
const dataOf = (r) => r.body.data ?? {};

{ // 阶段 A：访客真实图片限流 + 伪造会话不绕过 + 表情/发消息不收紧
  const { work, proc, action, health } = await startServer("a");
  try {
    check("/health 版本 4.0.6", health?.version === "4.0.6", JSON.stringify(health));
    const vs = dataOf(await action("visitorStart", { visitorName: "刷图访客406" }));
    check("访客建会话成功（敏感桶 1/5）", Boolean(vs.id && vs.visitorToken),
      JSON.stringify(vs));
    const img = (extra = {}) => action("sendImageMessage", {
      conversationId: vs.id, visitorToken: vs.visitorToken,
      senderRole: "visitor", dataBase64: PNG, mimeType: "image/png", ...extra });
    const first = [];
    for (let i = 0; i < 4; i++) first.push((await img()).status);
    check("访客真实图片前 4 张放行（敏感桶至 5/5）",
      first.every((s) => s === 200), first.join(","));
    const over = await img();
    check("访客真实图片第 5 张被敏感限流 429（改前 200）",
      over.status === 429, `${over.status} ${JSON.stringify(over.body)}`);
    const bogus = await img({ sessionToken: "bogus-token" });
    check("塞伪造 sessionToken 仍按访客模式限流 429",
      bogus.status === 429, `${bogus.status}`);
    const noRole = await action("sendImageMessage", {
      conversationId: vs.id, visitorToken: vs.visitorToken,
      sessionToken: "bogus-token", dataBase64: PNG, mimeType: "image/png" });
    check("不带 senderRole、带 visitorToken+伪造会话仍 429",
      noRole.status === 429, `${noRole.status}`);
    const stickers = [];
    for (let i = 0; i < 3; i++) {
      stickers.push((await action("sendImageMessage", {
        conversationId: vs.id, visitorToken: vs.visitorToken,
        senderRole: "visitor", sticker: "ok" })).status);
    }
    check("访客表情不落盘不收紧（敏感桶满仍 200）",
      stickers.every((s) => s === 200), stickers.join(","));
    const send = await action("visitorSend", { conversationId: vs.id,
      visitorToken: vs.visitorToken, body: "限流后还能发消息吗" });
    check("访客发消息高频路径不收紧（仍 200）",
      send.status === 200, `${send.status} ${JSON.stringify(send.body)}`);
  } finally {
    proc.kill();
    rmSync(work, { recursive: true, force: true });
  }
}

{ // 阶段 B：客服发图不受影响且不占访客敏感桶
  const { work, proc, action, health } = await startServer("b");
  try {
    check("/health 版本 4.0.6（第二台）", health?.version === "4.0.6",
      JSON.stringify(health));
    const vs = dataOf(await action("visitorStart", { visitorName: "发图访客406" }));
    const login = dataOf(await action("login",
      { account: "admin", password: "TestPass123!" }));
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass123!", newPassword: "AdminPass456!",
      confirmPassword: "AdminPass456!" });
    const S = { sessionToken: login.sessionToken };
    const agentImgs = [];
    for (let i = 0; i < 6; i++) {
      agentImgs.push((await action("sendImageMessage", { ...S,
        conversationId: vs.id, senderRole: "agent",
        dataBase64: PNG, mimeType: "image/png" })).status);
    }
    check("客服发真实图片 6 张不受访客敏感限流影响",
      agentImgs.every((s) => s === 200), agentImgs.join(","));
    const visitorImgs = [];
    for (let i = 0; i < 4; i++) {
      visitorImgs.push((await action("sendImageMessage", {
        conversationId: vs.id, visitorToken: vs.visitorToken,
        senderRole: "visitor", dataBase64: PNG, mimeType: "image/png" })).status);
    }
    check("客服发图不占敏感桶：访客随后 4 张仍放行（桶至 5/5）",
      visitorImgs.every((s) => s === 200), visitorImgs.join(","));
    const over = await action("sendImageMessage", {
      conversationId: vs.id, visitorToken: vs.visitorToken,
      senderRole: "visitor", dataBase64: PNG, mimeType: "image/png" });
    check("访客第 5 张仍被敏感限流 429",
      over.status === 429, `${over.status}`);
  } finally {
    proc.kill();
    rmSync(work, { recursive: true, force: true });
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
