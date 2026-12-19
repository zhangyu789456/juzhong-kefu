/* v2.9.0 全面审计+售卖闭环回归：无坐席行账号不绕坐席上限、
   AI 额度退回认扣费口径（调用期间切模式不白得/不丢）、通话只有
   被叫方能接听/拒绝、无坐席上线明示拒绝、只读登记恢复。
   登录页未动；微信/QQ/在线支付未配置状态不变。 */
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const CUR = JSON.parse(read("package.json")).version;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};
check("版本三处一致", CUR >= "2.9.0"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("README.md").includes(`## v${CUR} 发布说明`));
check("登录页尺寸定版未动", read("client/src/App.tsx").includes("h-[330px]")
  && read("client/src/App.tsx").includes("max-w-[420px]"));
check("只读登记含支付状态三动作（未被注释吞）",
  /"getPayStatus", "getPayConfig", "listChatTransfers",/.test(read("server/src/runner.ts")));
check("授权 seats=0 仅企业版不限（纵深）",
  read("server/src/licence-core.ts").includes('p.tier === "enterprise"')
  && read("server/src/licence-core.ts").includes("effectiveSeats"));
check("接待量/首次客户不再拉 2000 条内存过滤",
  !read("server/src/actions.ts").includes("from(schema.conversations).limit(2000)"));

/* 假模型：延迟后失败，供额度模式切换竞态 */
let llmDelayMs = 0;
const llm = createServer((req, res) => {
  req.on("data", () => {});
  req.on("end", () => setTimeout(() => {
    res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "fake llm down" }));
  }, llmDelayMs));
});
await new Promise((r) => llm.listen(0, "127.0.0.1", r));
const llmPort = llm.address().port;

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v290-"));
const port = 29000 + Math.floor(Math.random() * 900);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      LLM_BASE_URL: `http://127.0.0.1:${llmPort}/v1`,
      LLM_API_KEY: "fake-key", LLM_MODEL: "fake-model" },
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
const errOf = (res) => res.body.error ?? res.body.message ?? "";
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR, JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));

  const conv = dataOf(await action("visitorStart", { visitorName: "审计访客" }));
  check("访客建会话", Boolean(conv.id && conv.visitorToken), JSON.stringify(conv));

  /* ---- 通话：发起方不能接听/拒绝自己的通话 ---- */
  const call = dataOf(await action("startCall", {
    visitorToken: conv.visitorToken, conversationId: conv.id,
    type: "voice", callerRole: "visitor",
  })).call;
  check("访客发起通话 ringing", call?.status === "ringing", JSON.stringify(call));
  const selfAccept = await action("acceptCall", {
    visitorToken: conv.visitorToken, sessionId: call.id,
  });
  check("发起方接听自己通话被拒", selfAccept.status >= 400
    && errOf(selfAccept).includes("发起方不能接听"), JSON.stringify(selfAccept.body));
  const selfReject = await action("rejectCall", {
    visitorToken: conv.visitorToken, sessionId: call.id,
  });
  check("发起方拒绝自己通话被拒", selfReject.status >= 400
    && errOf(selfReject).includes("发起方不能拒绝"), JSON.stringify(selfReject.body));
  const accepted = dataOf(await action("acceptCall", {
    sessionToken: admin, sessionId: call.id,
  })).call;
  check("被叫客服接听成功", accepted?.status === "accepted", JSON.stringify(accepted));
  const ended = dataOf(await action("endCall", {
    sessionToken: admin, sessionId: call.id,
  })).call;
  check("结束通话 ended", ended?.status === "ended", JSON.stringify(ended));

  /* ---- AI 额度：调用期间切模式，退回认扣费口径 ---- */
  llmDelayMs = 700;
  const suggest1 = action("suggestReply", { sessionToken: admin, conversationId: conv.id });
  await sleep(200);
  const granted = dataOf(await action("grantAiQuotaPack", {
    sessionToken: admin, packCode: "pack99", paymentRef: "v290-ref-1",
  })).quota;
  check("调用期间发放额度包切 pack", granted?.mode === "pack" && granted?.balance === 10000,
    JSON.stringify(granted));
  await suggest1;
  const q1 = dataOf(await action("getAiQuota", { sessionToken: admin })).quota;
  check("自备扣费失败后切 pack 不白得额度", q1?.balance === 10000, JSON.stringify(q1));

  const suggest2 = action("suggestReply", { sessionToken: admin, conversationId: conv.id });
  await sleep(200);
  await action("setAiQuotaMode", { sessionToken: admin, mode: "own_model" });
  await suggest2;
  const q2 = dataOf(await action("getAiQuota", { sessionToken: admin })).quota;
  check("pack 扣费失败后切自备仍退回余额", q2?.balance === 10000, JSON.stringify(q2));
  llmDelayMs = 0;

  /* ---- 无坐席行账号：上线明示拒绝 + 坐席满时指派被拒 ---- */
  const created = dataOf(await action("createAccount", {
    sessionToken: admin, account: "13800002900", name: "无席客服",
    role: "agent", password: "AgentPass123!",
  }));
  check("建无席测试账号", created?.ok === true, JSON.stringify(created));
  const fiveOnline = ["我", "小王", "坐席三", "坐席四", "坐席五"].map((name) => ({
    name, group: "", online: true, account: "", presence: "online",
    enabled: true, capacity: 5,
  }));
  /* v3.8.3 造数方式更新：v3.5.8 起 saveSettings 禁止直接移除
     仍有登录账号的坐席行（守卫口径不变），无坐席行账号只能是
     存量数据。停服后直改临时库 settings 模拟存量无席账号，
     再起服验证上线/指派守卫，不经设置接口绕守卫。 */
  await stopServer();
  const { Database } = await import("bun:sqlite");
  const sqlite = new Database(join(dataDir, "juzhong.db"));
  const row = sqlite.query("SELECT data FROM settings WHERE id = 1").get();
  const stored = JSON.parse(row.data);
  stored.agents = fiveOnline;
  sqlite.query("UPDATE settings SET data = ? WHERE id = 1")
    .run(JSON.stringify(stored));
  sqlite.close();
  startServer();
  await waitHealth();
  const after = dataOf(await action("getSettings",
    { sessionToken: admin })).settings;
  check("坐席名单置 5 人在线（试用上限）且无无席客服行",
    after.agents.length === 5
    && after.agents.every((a) => a.enabled && a.presence !== "offline")
    && !after.agents.some((a) => a.name === "无席客服"),
    JSON.stringify(after.agents.map((a) => a.name)));
  const agentToken = await loginAs("13800002900", "AgentPass123!");
  check("无席账号可登录", Boolean(agentToken));
  const presence = await action("setMyPresence", {
    sessionToken: agentToken, presence: "online",
  });
  check("无坐席上线明示拒绝不假报成功", presence.status >= 400
    && errOf(presence).includes("坐席名单"), JSON.stringify(presence.body));
  const assign = await action("updateConversation", {
    sessionToken: admin, id: conv.id, assignee: "无席客服", intent: "transfer",
  });
  check("坐席满时指派无席账号被拒（不绕授权）", assign.status >= 400
    && errOf(assign).includes("坐席已满"), JSON.stringify(assign.body));
} finally {
  await stopServer();
  llm.close();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.9.0 审计售卖回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
