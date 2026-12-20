/* v3.9.3 审计/UI/售卖回归：客服图片/表情首回复记工单 SLA 首次响应
   （改前实测：关联工单下客服先发表情，slaFirstResponseAt=null、
   工单显示「尚未响应」；同口径文本首回复已标记。现文本/宏/
   图片表情三条人工回复路径共用 markLinkedTicketsFirstResponse
   统一补记，只记第一次；访客发图、认领/备注等内部动作不记。）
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
check("版本 3.9.3 多处一致", CUR === "3.9.3"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.9<em>.3</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.9.3）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("三条人工回复路径共用首次响应助手",
  (actSrc.match(/markLinkedTicketsFirstResponse\(ctx, conv\.id\)/g) ?? [])
    .length === 3
  && actSrc.includes("客服发送图片/表情与文本/宏回复同口径记关联工单 SLA 首次响应"));
check("前端工单 SLA 口径明示",
  appSrc.includes("首次响应以客服在关联对话的首次人工回复为准（文本、图片、表情与宏回复均算）"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v393-"));
const dataDir = join(work, "data");
const port = 39300 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], {
  cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
    INITIAL_ADMIN_PASSWORD: "TestPass123!",
    RATE_LIMIT_AUTH_PER_MIN: "1000" },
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
const waitHealth = async () => {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) return r.json();
    } catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
};
const PNG_1PX =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

try {
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const login = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass123!", newPassword: "AdminPass456!",
      confirmPassword: "AdminPass456!" });
  }
  const admin = login.sessionToken;
  check("管理员登录", Boolean(admin));

  const ticketOf = async (id) => (dataOf(await action("listTickets",
    { sessionToken: admin })).items ?? []).find((t) => t.id === id);
  const mkCase = async (tag) => {
    const v = dataOf(await action("visitorStart",
      { visitorName: `访客${tag}`, contact: `v393-${tag}@example.com` }));
    const t = dataOf(await action("saveTicket",
      { sessionToken: admin, title: `工单${tag}`, description: "SLA 回归",
        contact: `v393-${tag}@example.com`, priority: "普通",
        status: "待处理", conversationId: v.id, agentName: "我" }));
    return { convId: v.id, visitorToken: v.visitorToken, ticketId: t.id };
  };

  /* A：客服先发表情（改前缺陷路径） */
  const a = await mkCase("甲393");
  check("建单后尚未响应", (await ticketOf(a.ticketId))?.slaFirstResponseAt == null);
  const sticker = await action("sendImageMessage",
    { sessionToken: admin, conversationId: a.convId, senderRole: "agent",
      sticker: "hello", clientMessageId: "v393-sticker-a" });
  const aAfter = await ticketOf(a.ticketId);
  check("客服表情首回复记 SLA 首次响应（改前为 null）",
    sticker.status === 200 && Boolean(aAfter?.slaFirstResponseAt),
    JSON.stringify([sticker.body, aAfter?.slaFirstResponseAt]));

  /* 同键重试不重复落消息、不推后首次响应 */
  const retry = await action("sendImageMessage",
    { sessionToken: admin, conversationId: a.convId, senderRole: "agent",
      sticker: "hello", clientMessageId: "v393-sticker-a" });
  const aRetry = await ticketOf(a.ticketId);
  check("表情同键重试幂等且首次响应不推后",
    retry.status === 200
    && dataOf(retry).messageId === dataOf(sticker).messageId
    && aRetry?.slaFirstResponseAt === aAfter?.slaFirstResponseAt,
    JSON.stringify([retry.body, aRetry?.slaFirstResponseAt]));

  /* 之后再发文本，首次响应仍是表情那一刻（只记第一次） */
  await new Promise((r) => setTimeout(r, 1100));
  await action("agentSend", { sessionToken: admin, conversationId: a.convId,
    body: "您好，继续为您处理", clientMessageId: "v393-text-a2" });
  check("后续文本不覆盖首次响应时刻",
    (await ticketOf(a.ticketId))?.slaFirstResponseAt
      === aAfter?.slaFirstResponseAt);

  /* B：客服先发真实图片 */
  const b = await mkCase("乙393");
  const img = await action("sendImageMessage",
    { sessionToken: admin, conversationId: b.convId, senderRole: "agent",
      dataBase64: PNG_1PX, mimeType: "image/png",
      clientMessageId: "v393-img-b" });
  check("客服图片首回复记 SLA 首次响应",
    img.status === 200
    && Boolean((await ticketOf(b.ticketId))?.slaFirstResponseAt),
    JSON.stringify(img.body));

  /* C：文本首回复对照（原路径不回退） */
  const c = await mkCase("丙393");
  await action("agentSend", { sessionToken: admin, conversationId: c.convId,
    body: "您好，正在为您处理", clientMessageId: "v393-text-c" });
  check("客服文本首回复记 SLA 首次响应（对照）",
    Boolean((await ticketOf(c.ticketId))?.slaFirstResponseAt));

  /* D：访客发图 + 认领 + 备注都不算首次响应，客服表情才算 */
  const d = await mkCase("丁393");
  const vImg = await action("sendImageMessage",
    { visitorToken: d.visitorToken, conversationId: d.convId,
      senderRole: "visitor", sticker: "hello",
      clientMessageId: "v393-visitor-d" });
  check("访客发表情不记首次响应",
    vImg.status === 200
    && (await ticketOf(d.ticketId))?.slaFirstResponseAt == null,
    JSON.stringify(vImg.body));
  await action("claimTicket",
    { sessionToken: admin, id: d.ticketId, agentName: "我" });
  await action("addTicketNote",
    { sessionToken: admin, id: d.ticketId, agentName: "我",
      body: "内部备注393" });
  check("认领与工单备注不记首次响应",
    (await ticketOf(d.ticketId))?.slaFirstResponseAt == null);
  await action("sendImageMessage",
    { sessionToken: admin, conversationId: d.convId, senderRole: "agent",
      sticker: "ok", clientMessageId: "v393-sticker-d" });
  check("内部动作后客服表情首回复记首次响应",
    Boolean((await ticketOf(d.ticketId))?.slaFirstResponseAt));

  /* E：宏回复首回复（原路径不回退） */
  const e = await mkCase("戊393");
  const macro = dataOf(await action("createMacro",
    { sessionToken: admin, name: "SLA宏393", replyBody: "宏回复393",
      addTags: "", assignee: "", setStatus: "" }));
  const execMacro = await action("executeMacro",
    { sessionToken: admin, conversationId: e.convId, macroId: macro.id });
  check("宏回复首回复记 SLA 首次响应（对照）",
    execMacro.status === 200
    && Boolean((await ticketOf(e.ticketId))?.slaFirstResponseAt),
    JSON.stringify(execMacro.body));

  /* F：无关联工单的会话发图照常，不报错（先关 A 腾接待位，
     本脚本已占满管理员默认最大接待数 5） */
  await action("updateConversation",
    { sessionToken: admin, id: a.convId, status: "closed" });
  const f = dataOf(await action("visitorStart",
    { visitorName: "访客己393", contact: "v393-f@example.com" }));
  const fImg = await action("sendImageMessage",
    { sessionToken: admin, conversationId: f.id, senderRole: "agent",
      sticker: "thanks", clientMessageId: "v393-sticker-f" });
  check("无关联工单发图照常成功", fImg.status === 200 && dataOf(fImg).ok,
    JSON.stringify(fImg.body));
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`\ntest-v393: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
