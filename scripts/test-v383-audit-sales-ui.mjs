/* v3.8.3 审计/UI 回归：接受主动邀请后访客令牌接线
   （改前实测：访客接受客服主动邀请新建会话时，服务端随
   respondInvite 签发 visitorToken 明文只返回这一次，但嵌入
   访客窗与独立访客页两处前端 onSuccess 都丢弃该令牌、只存
   会话 id——随后读会话/发消息/令牌续期全部 401，聊天窗
   打开却进不去、发不了，接受邀请即进入死会话；带签发令牌
   三者全部 200。现两处访客端与 visitorStart 同口径先
   saveVisitorToken 再切会话；复用已有进行中会话时服务端回
   visitorToken: null，前端保留本地原令牌不覆盖。服务端
   鉴权不放宽：无凭证/跨对话令牌仍 401。）
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行
   （需先 bun run build 生成当前 server.bundle.mjs）。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const CUR = JSON.parse(read("package.json")).version;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 900)); }
};
const appSrc = read("client/src/App.tsx");
const actSrc = read("server/src/actions.ts");
check("版本 3.8.3 多处一致", CUR === "3.8.3"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.8<em>.3</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.8.3）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
/* 两处访客端（嵌入窗 + 独立访客页）接受邀请都必须保存签发
   令牌；if 守卫保证复用会话回 null 时保留本地原令牌。 */
check("两处访客端接受邀请都保存 visitorToken",
  (appSrc.match(/if \(r\.visitorToken\) saveVisitorToken\(r\.conversationId, r\.visitorToken\)/g) ?? []).length === 2);
check("visitorStart 保存令牌原路径不变",
  (appSrc.match(/if \(r\.visitorToken\) saveVisitorToken\(r\.id, r\.visitorToken\)/g) ?? []).length === 2);
check("服务端 respondInvite 说明明示令牌保存口径",
  actSrc.includes("访客端须与 visitorStart 同口径保存"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v383-"));
const port = 38300 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], {
  cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
    INITIAL_ADMIN_PASSWORD: "TestPass123!",
    RATE_LIMIT_AUTH_PER_MIN: "1000",
    RATE_LIMIT_VISITOR_PER_MIN: "1000",
    RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000" },
  stdio: ["ignore", "pipe", "pipe"],
});
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (res) => res.body.data ?? {};
const errOf = (res) => String(res.body.error ?? "");
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return first;
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    return dataOf(await action("login",
      { account, password: "AgentPass456!" }));
  }
  return first;
};
const heartbeat = async (visitorId, visitorName) => dataOf(
  await action("visitorHeartbeat", {
    visitorId, visitorName,
    url: "https://example.com/", title: "示例页",
  }));

try {
  let health = null;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) { health = await r.json(); break; }
    } catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = (await loginAs("admin", "TestPass123!")).sessionToken;
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  /* A 接受邀请新建会话：签发令牌可读会话/发消息/续期
        （改前前端丢弃令牌，三者全 401 死会话） */
  const hbA = await heartbeat("visitor-383-a", "访客383甲");
  const invA = dataOf(await action("inviteVisitor",
    { ...S, visitorId: "visitor-383-a" }));
  check("客服主动邀请发出", Boolean(invA.inviteId),
    JSON.stringify(invA));
  const hbA2 = dataOf(await action("visitorHeartbeat", {
    visitorId: "visitor-383-a", heartbeatToken: hbA.heartbeatToken,
    visitorName: "访客383甲", url: "https://example.com/", title: "示例页",
  }));
  check("访客心跳收到待回应邀请",
    hbA2.pendingInvite?.id === invA.inviteId, JSON.stringify(hbA2));
  const respA = await action("respondInvite", {
    inviteId: invA.inviteId, visitorId: "visitor-383-a",
    heartbeatToken: hbA.heartbeatToken, response: "accepted",
    locale: "zh-CN",
  });
  const accA = dataOf(respA);
  check("接受邀请新建会话并签发令牌",
    respA.status === 200 && accA.conversationId > 0
    && typeof accA.visitorToken === "string" && accA.visitorToken.length > 0,
    JSON.stringify([respA.status, errOf(respA), accA.conversationId,
      Boolean(accA.visitorToken)]));
  const detailA = await action("getConversation",
    { id: accA.conversationId, visitorToken: accA.visitorToken });
  check("凭签发令牌读会话成功",
    detailA.status === 200
    && dataOf(detailA).conversation?.id === accA.conversationId,
    JSON.stringify([detailA.status, errOf(detailA)]));
  const sendA = await action("visitorSend", {
    conversationId: accA.conversationId, body: "你好，我接受了邀请",
    visitorToken: accA.visitorToken,
  });
  check("凭签发令牌发消息成功", sendA.status === 200,
    JSON.stringify([sendA.status, errOf(sendA)]));
  const detailA2 = dataOf(await action("getConversation",
    { id: accA.conversationId, visitorToken: accA.visitorToken }));
  check("访客消息已落会话",
    (detailA2.messages ?? []).some(
      (m) => m.sender === "visitor" && m.body.includes("接受了邀请")),
    JSON.stringify((detailA2.messages ?? []).map((m) => m.body)));
  const renewA = await action("getVisitorToken", {
    conversationId: accA.conversationId, visitorToken: accA.visitorToken,
  });
  const renewed = dataOf(renewA).visitorToken ?? "";
  check("凭签发令牌续期轮换成功",
    renewA.status === 200 && renewed && renewed !== accA.visitorToken,
    JSON.stringify([renewA.status, errOf(renewA), Boolean(renewed)]));

  /* B 鉴权不放宽：无令牌/跨对话令牌仍 401 */
  const noTok = await action("getConversation",
    { id: accA.conversationId, visitorToken: "" });
  const noTokSend = await action("visitorSend", {
    conversationId: accA.conversationId, body: "无凭证", visitorToken: "",
  });
  const noTokRenew = await action("getVisitorToken",
    { conversationId: accA.conversationId, visitorToken: "" });
  check("无令牌读/发/续期仍 401",
    noTok.status === 401 && noTokSend.status === 401
    && noTokRenew.status === 401,
    JSON.stringify([noTok.status, noTokSend.status, noTokRenew.status]));

  /* C 复用已有进行中会话：邀请发出后访客自己先开聊，
        再接受邀请复用同一会话、visitorToken 回 null，
        原令牌继续可用（前端保留本地原令牌不覆盖） */
  const hbB = await heartbeat("visitor-383-b", "访客383乙");
  const invB = dataOf(await action("inviteVisitor",
    { ...S, visitorId: "visitor-383-b" }));
  const startB = dataOf(await action("visitorStart", {
    visitorName: "访客383乙", channel: "网站", locale: "zh-CN",
    monitorVisitorId: "visitor-383-b",
    monitorHeartbeatToken: hbB.heartbeatToken,
  }));
  check("访客自己开聊建会话并签发令牌",
    startB.id > 0 && Boolean(startB.visitorToken),
    JSON.stringify([startB.id, Boolean(startB.visitorToken)]));
  const respB = await action("respondInvite", {
    inviteId: invB.inviteId, visitorId: "visitor-383-b",
    heartbeatToken: hbB.heartbeatToken, response: "accepted",
    locale: "zh-CN",
  });
  const accB = dataOf(respB);
  check("接受邀请复用已有会话且令牌回 null",
    respB.status === 200 && accB.conversationId === startB.id
    && accB.visitorToken === null,
    JSON.stringify([respB.status, errOf(respB), accB.conversationId,
      startB.id, accB.visitorToken]));
  const detailB = await action("getConversation",
    { id: startB.id, visitorToken: startB.visitorToken });
  check("复用会话原令牌继续可读", detailB.status === 200,
    JSON.stringify([detailB.status, errOf(detailB)]));
  const crossTok = await action("getConversation",
    { id: accA.conversationId, visitorToken: startB.visitorToken });
  check("跨对话令牌仍 401", crossTok.status === 401,
    JSON.stringify([crossTok.status, errOf(crossTok)]));

  /* D 拒绝邀请原路径不变：不建会话、不发令牌 */
  const hbC = await heartbeat("visitor-383-c", "访客383丙");
  const invC = dataOf(await action("inviteVisitor",
    { ...S, visitorId: "visitor-383-c" }));
  const respC = await action("respondInvite", {
    inviteId: invC.inviteId, visitorId: "visitor-383-c",
    heartbeatToken: hbC.heartbeatToken, response: "declined",
    locale: "zh-CN",
  });
  const decC = dataOf(respC);
  check("拒绝邀请不建会话不发令牌",
    respC.status === 200 && decC.conversationId === null
    && decC.visitorToken === null,
    JSON.stringify([respC.status, errOf(respC), decC]));
} finally {
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r)).catch(() => {});
  rmSync(work, { recursive: true, force: true });
}
console.log(`\nv3.8.3 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
