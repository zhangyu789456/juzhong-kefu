// v4.0.5 回归：访客翻译/发起通话进低频敏感限流。
// 改前实测（v4.0.4 本地服务，RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN=5）：
// 访客 translateMessage 8 次、startCall 8 次全部 200，敏感桶只记
// 建会话——翻译每次真实调用管理员自备 Webhook、发起通话每次建响铃
// 记录+系统消息+全局来电弹窗，却同走 general 3000/分。现访客模式
// 两入口与建会话同进 visitor-sensitive 桶，判定认 visitorToken
// （塞伪造 sessionToken 不绕回 general）；客服翻译/发起通话、访客
// 发消息原路径不变。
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
check("package.json 版本 4.0.5", JSON.parse(read("package.json")).version === "4.0.5");
check("update-core CURRENT_VERSION 4.0.5",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.0.5"'));
const site = read("website/index.html");
check("官网 v4.0.5 与 v4.0<em>.5</em> 且无旧版",
  site.includes("v4.0.5") && site.includes("v4.0<em>.5</em>") && !site.includes("v4.0.4"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.0.5",
  readme.includes("当前版本：**v4.0.5**") && readme.includes("## v4.0.5 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.0.5",
  actions.indexOf('version: "4.0.5"') > 0
  && actions.indexOf('version: "4.0.5"') < actions.indexOf('version: "4.0.4"'));
check("AGENTS.md v4.0.5 口径行",
  read("AGENTS.md").includes("（v4.0.5）：访客低频敏感限流唯一口径"));
const runner = read("server/src/runner.ts");
check("runner 敏感集含翻译/发起通话且判定认 visitorToken",
  runner.includes('"translateMessage", "startCall"')
  && runner.includes("(!args?.sessionToken || Boolean(args?.visitorToken))"));
const app = read("client/src/App.tsx");
check("前端设置页明示访客翻译/通话限流口径",
  app.includes("访客翻译与发起通话按低频敏感动作限流"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（两台本地服务，敏感限流设 5/分）----
async function startServer(tag) {
  const work = mkdtempSync(join(tmpdir(), `juzhong-v405-${tag}-`));
  const port = 40560 + Math.floor(Math.random() * 40);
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

{ // 阶段 A：访客翻译限流 + 伪造会话不绕过 + 访客发消息不收紧
  const { work, proc, action, health } = await startServer("a");
  try {
    check("/health 版本 4.0.5", health?.version === "4.0.5", JSON.stringify(health));
    const vs = dataOf(await action("visitorStart", { visitorName: "限流访客405" }));
    check("访客建会话成功（敏感桶 1/5）", Boolean(vs.id && vs.visitorToken),
      JSON.stringify(vs));
    const detail = dataOf(await action("getConversation",
      { id: vs.id, visitorToken: vs.visitorToken }));
    const msg = detail.messages?.find((m) => m.body?.trim());
    check("取到可翻译消息", Boolean(msg?.id), JSON.stringify(detail.messages?.length));
    const tr = [];
    for (let i = 0; i < 4; i++) {
      tr.push((await action("translateMessage", { conversationId: vs.id,
        messageId: msg.id, visitorToken: vs.visitorToken,
        targetLocale: "en" })).status);
    }
    check("访客翻译前 4 次放行（敏感桶至 5/5）",
      tr.every((s) => s === 200), tr.join(","));
    const trOver = await action("translateMessage", { conversationId: vs.id,
      messageId: msg.id, visitorToken: vs.visitorToken, targetLocale: "en" });
    check("访客翻译第 5 次被敏感限流 429（改前 200）",
      trOver.status === 429, `${trOver.status} ${JSON.stringify(trOver.body)}`);
    const trBogus = await action("translateMessage", { conversationId: vs.id,
      messageId: msg.id, visitorToken: vs.visitorToken,
      sessionToken: "bogus-token", targetLocale: "en" });
    check("塞伪造 sessionToken 仍按访客模式限流 429",
      trBogus.status === 429, `${trBogus.status}`);
    const callOver = await action("startCall", { conversationId: vs.id,
      type: "voice", callerRole: "visitor", visitorToken: vs.visitorToken });
    check("敏感桶满后访客发起通话同桶 429",
      callOver.status === 429, `${callOver.status}`);
    const send = await action("visitorSend", { conversationId: vs.id,
      visitorToken: vs.visitorToken, body: "限流后还能发消息吗" });
    check("访客发消息高频路径不收紧（仍 200）",
      send.status === 200, `${send.status} ${JSON.stringify(send.body)}`);
  } finally {
    proc.kill();
    rmSync(work, { recursive: true, force: true });
  }
}

{ // 阶段 B：访客发起通话独立计数 + 客服翻译/发起通话不受影响
  const { work, proc, action, health } = await startServer("b");
  try {
    check("/health 版本 4.0.5（第二台）", health?.version === "4.0.5",
      JSON.stringify(health));
    const vs = dataOf(await action("visitorStart", { visitorName: "通话访客405" }));
    const detail = dataOf(await action("getConversation",
      { id: vs.id, visitorToken: vs.visitorToken }));
    const msg = detail.messages?.find((m) => m.body?.trim());
    const calls = [];
    for (let i = 0; i < 4; i++) {
      const r = await action("startCall", { conversationId: vs.id,
        type: "voice", callerRole: "visitor", visitorToken: vs.visitorToken });
      calls.push(r.status);
      const callId = dataOf(r).call?.id;
      if (callId) await action("endCall",
        { sessionId: callId, visitorToken: vs.visitorToken });
    }
    check("访客发起通话前 4 次放行（敏感桶至 5/5）",
      calls.every((s) => s === 200), calls.join(","));
    const callOver = await action("startCall", { conversationId: vs.id,
      type: "voice", callerRole: "visitor", visitorToken: vs.visitorToken });
    check("访客发起通话第 5 次被敏感限流 429（改前 200）",
      callOver.status === 429, `${callOver.status}`);

    const login = dataOf(await action("login",
      { account: "admin", password: "TestPass123!" }));
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass123!", newPassword: "AdminPass456!",
      confirmPassword: "AdminPass456!" });
    const S = { sessionToken: login.sessionToken };
    const agentTr = [];
    for (let i = 0; i < 6; i++) {
      agentTr.push((await action("translateMessage", { ...S,
        conversationId: vs.id, messageId: msg.id,
        targetLocale: "en" })).status);
    }
    check("客服翻译 6 次不受访客敏感限流影响",
      agentTr.every((s) => s === 200), agentTr.join(","));
    const agentCalls = [];
    for (let i = 0; i < 6; i++) {
      const r = await action("startCall", { ...S, conversationId: vs.id,
        type: "voice", callerRole: "agent" });
      agentCalls.push(r.status);
      const callId = dataOf(r).call?.id;
      if (callId) await action("endCall", { ...S, sessionId: callId });
    }
    check("客服发起通话 6 次不受访客敏感限流影响",
      agentCalls.every((s) => s === 200), agentCalls.join(","));
  } finally {
    proc.kill();
    rmSync(work, { recursive: true, force: true });
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
