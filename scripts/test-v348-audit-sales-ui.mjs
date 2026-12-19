/* v3.4.8 审计/UI/售卖回归：待接手转接关闭连带自动取消
   （此前会话结束时待接手记录永久 pending：交接卡片按钮点
   哪个都被「对话已结束」拦下无从结案；访客留言重开后旧
   转接复活挡自动分配/新转接、还能被过期接手）。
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
check("版本 3.4.8 多处一致", CUR === "3.4.8"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.4<em>.8</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.4.8）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("关闭连带接线", actSrc.includes("cancelPendingTransfers")
  && actSrc.includes("待接手转接已自动取消")
  && appSrc.includes('latestTransfer && conv.status !== "closed"'));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v348-"));
const port = 34800 + Math.floor(Math.random() * 80);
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

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const convOf = async (id) =>
    dataOf(await action("getConversation", { ...S, id })).conversation ?? {};
  const latestOf = async (id) =>
    dataOf(await action("getConversation", { ...S, id })).latestTransfer;
  const transfersOf = async (id) =>
    dataOf(await action("listTransfers", { ...S, conversationId: id })).items ?? [];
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
  const pendingTransfer = async (visitorName, toAgent = "小王") => {
    const vs = dataOf(await action("visitorStart", { visitorName }));
    await action("updateConversation",
      { ...S, id: vs.id, status: "active", assignee: "我" });
    const tr = dataOf(await action("transferConversation",
      { ...S, conversationId: vs.id, toAgent, reason: "关闭连带测试348" }));
    return { vs, recordId: tr.record?.id };
  };

  const mkWang = await action("createAccount", { ...S,
    account: "xiaowang348@example.com", name: "小王",
    role: "agent", password: "InitPass456!" });
  check("建小王账号", dataOf(mkWang).ok === true, errOf(mkWang));
  const wang = await loginAs("xiaowang348@example.com", "InitPass456!");
  check("小王登录", Boolean(wang));
  const W = { sessionToken: wang };

  /* 客服关闭：待接手自动取消+通知目标+卡片消失+不能过期接手 */
  const t1 = await pendingTransfer("访客348客服关闭");
  await action("updateConversation", { ...S, id: t1.vs.id, status: "closed" });
  const rec1 = (await transfersOf(t1.vs.id)).find((x) => x.id === t1.recordId);
  const notes1 = dataOf(await action("listNotifications", W)).items ?? [];
  check("客服关闭后待接手自动取消并通知指定客服",
    (await convOf(t1.vs.id)).status === "closed"
    && rec1?.status === "fallback"
    && rec1.rejectReason.includes("会话已结束")
    && Boolean(rec1.resolvedAt)
    && (await latestOf(t1.vs.id)) == null
    && notes1.some((n) => n.title.includes("待接手转接已取消")
      && n.conversationId === t1.vs.id),
    JSON.stringify([rec1, notes1.map((n) => n.title)]));
  const acc1 = await action("acceptTransfer", { ...W, recordId: t1.recordId });
  check("已取消转接不能过期接手",
    errOf(acc1).includes("已处理")
    && (await convOf(t1.vs.id)).status === "closed",
    JSON.stringify(acc1.body));

  /* 访客留言重开：旧转接不复活，可重新转接并正常接手 */
  const reopen1 = dataOf(await action("visitorSend", {
    conversationId: t1.vs.id, body: "我还有问题348",
    visitorToken: t1.vs.visitorToken }));
  const rec1b = (await transfersOf(t1.vs.id)).find((x) => x.id === t1.recordId);
  check("访客留言重开后旧转接不复活",
    reopen1.status === "waiting"
    && rec1b?.status === "fallback"
    && (await latestOf(t1.vs.id)) == null,
    JSON.stringify([reopen1, rec1b?.status]));
  const tr1b = await action("transferConversation", { ...S,
    conversationId: t1.vs.id, toAgent: "小王", reason: "重开后重新转接348" });
  const acc1b = await action("acceptTransfer",
    { ...W, recordId: dataOf(tr1b).record?.id });
  check("重开后可重新转接并正常接手（不被旧记录挡）",
    dataOf(tr1b).record?.status === "pending"
    && dataOf(acc1b).record?.status === "accepted"
    && (await convOf(t1.vs.id)).assignee === "小王",
    JSON.stringify([tr1b.body, acc1b.body]));

  /* 访客自己结束对话：待接手同步取消 */
  const t2 = await pendingTransfer("访客348访客关闭");
  await action("updateConversation", {
    id: t2.vs.id, status: "closed", visitorToken: t2.vs.visitorToken });
  const rec2 = (await transfersOf(t2.vs.id)).find((x) => x.id === t2.recordId);
  check("访客结束对话后待接手自动取消",
    (await convOf(t2.vs.id)).status === "closed"
    && rec2?.status === "fallback"
    && rec2.rejectReason.includes("访客结束对话"),
    JSON.stringify(rec2));

  /* 批量关闭：待接手同步取消 */
  const t3 = await pendingTransfer("访客348批量关闭");
  const batch = dataOf(await action("batchUpdateConversations",
    { ...S, ids: [t3.vs.id], action: "close" }));
  const rec3 = (await transfersOf(t3.vs.id)).find((x) => x.id === t3.recordId);
  check("批量关闭后待接手自动取消",
    batch.succeeded?.includes(t3.vs.id)
    && rec3?.status === "fallback"
    && rec3.rejectReason.includes("批量关闭"),
    JSON.stringify([batch, rec3]));

  /* 宏关闭：待接手同步取消 */
  const macro = dataOf(await action("createMacro", { ...S,
    name: "关闭会话348", replyBody: "", addTags: "",
    assignee: "", setStatus: "closed" }));
  const t4 = await pendingTransfer("访客348宏关闭");
  const execMacro = await action("executeMacro",
    { ...S, conversationId: t4.vs.id, macroId: macro.id });
  const rec4 = (await transfersOf(t4.vs.id)).find((x) => x.id === t4.recordId);
  check("宏关闭后待接手自动取消",
    dataOf(execMacro).ok === true
    && (await convOf(t4.vs.id)).status === "closed"
    && rec4?.status === "fallback"
    && rec4.rejectReason.includes("执行宏"),
    JSON.stringify([execMacro.body, rec4]));

  /* 存量自愈：直改库造「已结束+pending」旧记录（关闭连带
     上线前数据），访客留言重开时自动取消不复活 */
  const t5 = await pendingTransfer("访客348存量重开");
  await action("updateConversation", { ...S, id: t5.vs.id, status: "closed" });
  const db = new Database(join(dataDir, "juzhong.db"));
  db.query("UPDATE transfer_records SET status='pending', reject_reason='', resolved_at=NULL WHERE id=?")
    .run(t5.recordId);
  db.close();
  check("存量已结束会话不下发交接卡",
    (await latestOf(t5.vs.id)) == null);
  await action("visitorSend", { conversationId: t5.vs.id,
    body: "存量重开348", visitorToken: t5.vs.visitorToken });
  const rec5 = (await transfersOf(t5.vs.id)).find((x) => x.id === t5.recordId);
  const auto5 = dataOf(await action("autoAssign",
    { ...S, conversationId: t5.vs.id }));
  check("存量旧转接重开自愈取消且不挡自动分配",
    rec5?.status === "fallback"
    && Boolean(auto5.assigned)
    && (await convOf(t5.vs.id)).status === "active",
    JSON.stringify([rec5, auto5]));

  /* 存量自愈：已结束+pending 时接手/拒绝报错明示已自动取消 */
  const t6 = await pendingTransfer("访客348存量接手");
  await action("updateConversation", { ...S, id: t6.vs.id, status: "closed" });
  const db2 = new Database(join(dataDir, "juzhong.db"));
  db2.query("UPDATE transfer_records SET status='pending', reject_reason='', resolved_at=NULL WHERE id=?")
    .run(t6.recordId);
  db2.close();
  const acc6 = await action("acceptTransfer", { ...W, recordId: t6.recordId });
  const rec6 = (await transfersOf(t6.vs.id)).find((x) => x.id === t6.recordId);
  check("存量已结束接手报错明示自动取消并结案",
    errOf(acc6).includes("已自动取消")
    && rec6?.status === "fallback"
    && (await convOf(t6.vs.id)).status === "closed",
    JSON.stringify([acc6.body, rec6]));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.4.8 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
