/* v3.4.9 审计/UI/售卖回归：访客发图/表情与文本留言同口径
   （此前图片入口是状态机漏网：已结束发表情/图片重开不取消
   存量待接手转接、非工作时间发图不转工单、AI 接待中发真实
   图片不转人工石沉大海；文本夜间重开排序漏网一并补）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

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
check("版本 3.4.9 多处一致", CUR === "3.4.9"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.4<em>.9</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.4.9）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("发图同口径接线", actSrc.includes("访客发图/表情与文本留言同口径")
  && actSrc.includes("AI 无法查看图片内容，转人工")
  && actSrc.includes("访客在非工作时间发送了图片"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v349-"));
const port = 34900 + Math.floor(Math.random() * 80);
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
const errOf = (res) => String(res.body.error ?? "");
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return "";
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    const again = dataOf(await action("login",
      { account, password: "AgentPass456!" }));
    return again.sessionToken ?? "";
  }
  return first.sessionToken;
};
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6360000000020001e221bc330000000049454e44ae426082",
  "hex").toString("base64");

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const detailOf = async (id) => dataOf(await action("getConversation", { ...S, id }));
  const convOf = async (id) => (await detailOf(id)).conversation ?? {};
  const transfersOf = async (id) =>
    dataOf(await action("listTransfers", { ...S, conversationId: id })).items ?? [];
  const ticketsOf = async (id) =>
    (dataOf(await action("listTickets", S)).items ?? [])
      .filter((t) => t.conversationId === id);
  const patchSettings = async (fn) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    fn(settings);
    return action("saveSettings", { ...S, settings });
  };
  await patchSettings((s) => {
    s.agents = s.agents.map((a) => a.name === "我"
      ? { ...a, capacity: 20 }
      : a.name === "小李" ? { ...a, presence: "online", online: true } : a);
  });
  const mkWang = await action("createAccount", { ...S,
    account: "xiaowang349@example.com", name: "小王",
    role: "agent", password: "InitPass456!" });
  check("建小王账号", dataOf(mkWang).ok === true, errOf(mkWang));

  /* 存量已结束+pending：发表情重开取消旧转接、不挡自动分配 */
  const stockClosedPending = async (visitorName) => {
    const vs = dataOf(await action("visitorStart", { visitorName }));
    await action("updateConversation",
      { ...S, id: vs.id, status: "active", assignee: "我" });
    const tr = dataOf(await action("transferConversation",
      { ...S, conversationId: vs.id, toAgent: "小王", reason: "存量349" }));
    await action("updateConversation", { ...S, id: vs.id, status: "closed" });
    const db = new Database(join(dataDir, "juzhong.db"));
    db.query("UPDATE transfer_records SET status='pending', reject_reason='', resolved_at=NULL WHERE id=?")
      .run(tr.record.id);
    db.close();
    return { vs, recordId: tr.record.id };
  };
  const t1 = await stockClosedPending("访客349表情重开");
  const sticker = await action("sendImageMessage", {
    conversationId: t1.vs.id, visitorToken: t1.vs.visitorToken,
    senderRole: "visitor", sticker: "hello" });
  const rec1 = (await transfersOf(t1.vs.id)).find((x) => x.id === t1.recordId);
  const auto1 = dataOf(await action("autoAssign",
    { ...S, conversationId: t1.vs.id }));
  check("存量旧转接发表情重开自愈取消且不挡自动分配",
    dataOf(sticker).ok === true
    && rec1?.status === "fallback"
    && rec1.rejectReason.includes("会话已结束")
    && Boolean(auto1.assigned)
    && (await convOf(t1.vs.id)).status === "active",
    JSON.stringify([sticker.body, rec1, auto1]));

  const t2 = await stockClosedPending("访客349图片重开");
  await action("sendImageMessage", {
    conversationId: t2.vs.id, visitorToken: t2.vs.visitorToken,
    senderRole: "visitor", dataBase64: PNG, mimeType: "image/png" });
  const rec2 = (await transfersOf(t2.vs.id)).find((x) => x.id === t2.recordId);
  check("存量旧转接发图片重开自愈取消进等待队列",
    rec2?.status === "fallback"
    && (await convOf(t2.vs.id)).status === "waiting"
    && (await detailOf(t2.vs.id)).latestTransfer == null,
    JSON.stringify(rec2));

  /* AI 接待中发真实图片转人工；发表情不转 */
  const vs3 = dataOf(await action("visitorStart", { visitorName: "访客349AI图" }));
  check("新会话 AI 接待中", (await convOf(vs3.id)).status === "bot");
  await action("sendImageMessage", {
    conversationId: vs3.id, visitorToken: vs3.visitorToken,
    senderRole: "visitor", dataBase64: PNG, mimeType: "image/png" });
  const d3 = await detailOf(vs3.id);
  check("AI 中发真实图片转人工等待并落交接",
    d3.conversation?.status === "waiting"
    && d3.conversation.handoffReason.includes("图片")
    && d3.conversation.unread >= 1
    && d3.messages.some((m) => m.sender === "system" && m.body.includes("已转人工"))
    && d3.messages.some((m) => m.sender === "ai" && m.body.includes("转接人工")),
    JSON.stringify([d3.conversation?.status, d3.conversation?.handoffReason,
      d3.messages.map((m) => `${m.sender}:${m.body}`)]));
  const vs4 = dataOf(await action("visitorStart", { visitorName: "访客349AI表情" }));
  await action("sendImageMessage", {
    conversationId: vs4.id, visitorToken: vs4.visitorToken,
    senderRole: "visitor", sticker: "thanks" });
  check("AI 中发表情不单独转人工",
    (await convOf(vs4.id)).status === "bot",
    JSON.stringify(await convOf(vs4.id)));

  /* 等待中发图触发器 message_received 同跑 */
  const rule = dataOf(await action("createTriggerRule", { ...S,
    name: "图片打标349", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["[图片]"] }],
    actions: [{ type: "add_tags", tags: ["图片349"] }],
  }));
  check("建图片触发器", Boolean(rule.id), JSON.stringify(rule));
  await action("sendImageMessage", {
    conversationId: vs3.id, visitorToken: vs3.visitorToken,
    senderRole: "visitor", dataBase64: PNG, mimeType: "image/png" });
  check("等待中发图触发器同跑打标",
    (await convOf(vs3.id)).tags.includes("图片349"),
    JSON.stringify((await convOf(vs3.id)).tags));
  await action("deleteTriggerRule", { ...S, id: rule.id });

  /* 非工作时间：发图转工单、接待中豁免、夜间文本重开取消旧转接 */
  const t5 = await stockClosedPending("访客349夜间重开");
  const vs6 = dataOf(await action("visitorStart", { visitorName: "访客349接待中" }));
  await action("updateConversation",
    { ...S, id: vs6.id, status: "active", assignee: "我" });
  const todayUtc = new Date().getUTCDay();
  const saveWh = await patchSettings((s) => {
    s.workHours = { ...s.workHours, enabled: true, timezone: "UTC",
      days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday, enabled: weekday !== todayUtc,
        start: "00:00", end: "23:59" })) };
  });
  check("设非工作时间", !errOf(saveWh), errOf(saveWh));
  const vs7 = dataOf(await action("visitorStart", { visitorName: "访客349夜间图" }));
  await action("sendImageMessage", {
    conversationId: vs7.id, visitorToken: vs7.visitorToken,
    senderRole: "visitor", dataBase64: PNG, mimeType: "image/png" });
  const d7 = await detailOf(vs7.id);
  const tk7 = await ticketsOf(vs7.id);
  check("非工作时间发图自动转工单并明示工单号",
    d7.conversation?.status === "waiting"
    && tk7.length === 1 && tk7[0].source === "off_hours"
    && tk7[0].description.includes("[图片]")
    && d7.messages.some((m) => m.sender === "system"
      && m.body.includes(`工单 #${tk7[0].id}`)),
    JSON.stringify([d7.conversation?.status, tk7,
      d7.messages.map((m) => m.body)]));
  await action("sendImageMessage", {
    conversationId: vs7.id, visitorToken: vs7.visitorToken,
    senderRole: "visitor", sticker: "hello" });
  const tk7b = await ticketsOf(vs7.id);
  check("非工作时间后续表情追加同一工单不重复建单",
    tk7b.length === 1 && tk7b[0].description.includes("[表情]"),
    JSON.stringify(tk7b));
  await action("sendImageMessage", {
    conversationId: vs6.id, visitorToken: vs6.visitorToken,
    senderRole: "visitor", dataBase64: PNG, mimeType: "image/png" });
  check("接待中非工作时间发图豁免不转工单",
    (await convOf(vs6.id)).status === "active"
    && (await ticketsOf(vs6.id)).length === 0,
    JSON.stringify(await convOf(vs6.id)));
  const nightSend = dataOf(await action("visitorSend", {
    conversationId: t5.vs.id, body: "夜间还有问题349",
    visitorToken: t5.vs.visitorToken }));
  const rec5 = (await transfersOf(t5.vs.id)).find((x) => x.id === t5.recordId);
  check("存量旧转接夜间文本重开自愈取消并转工单",
    nightSend.offHours === true && nightSend.ticketId > 0
    && rec5?.status === "fallback"
    && (await convOf(t5.vs.id)).status === "waiting",
    JSON.stringify([nightSend, rec5]));
  await patchSettings((s) => {
    s.workHours = { ...s.workHours, enabled: false };
  });
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.4.9 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
