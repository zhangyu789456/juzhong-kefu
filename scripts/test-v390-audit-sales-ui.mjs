/* v3.9.0 审计/UI/售卖回归：演示会话不产生真实资金/通话记录
   （改前实测：配置支付渠道后在演示会话李娜发红包 ¥1，真建
   待付款记录+资金账本 pending 并进资金汇总；发起语音通话真建
   ringing 通话记录；随后一键清演示 skippedConversations=1、
   李娜保账残留清不干净。现演示不能发起通话/发送转账红包，
   存量演示转账不能确认收款/领取/打款、只能退回清理；演示
   练习回复不变，真实会话通话/转账/确认/领取原路径不变。）
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行
   （需先 bun run build 生成当前 server.bundle.mjs）。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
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
check("版本 3.9.0 多处一致", CUR === "3.9.0"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.9<em>.0</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.9.0）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("演示资金/通话服务端守卫齐全",
  actSrc.includes("演示会话不产生真实资金/通话记录唯一口径")
  && actSrc.includes("assertConvNotDemoForFundsCall(conv, \"发起通话\")")
  && actSrc.includes("assertConvNotDemoForFundsCall(conv, \"发送转账/红包\")")
  && actSrc.includes("\"领取转账/红包\")")
  && actSrc.includes("\"确认收款\")")
  && actSrc.includes("\"执行打款\")"));
check("前端演示通话/转账入口禁用明示",
  appSrc.includes("演示会话不能发起通话")
  && appSrc.includes("演示会话不能发起通话或发送转账/红包")
  && appSrc.includes("只能由发起人退回或到期自动取消/退回")
  && appSrc.includes("demoMode={conv.isDemo}"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v390-"));
const dataDir = join(work, "data");
const port = 39000 + Math.floor(Math.random() * 40);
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
const errOf = (res) => String(res.body.error ?? "");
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
const insertStockTransfer = (convId, status, senderRole, senderName, receiverName) => {
  const db = new Database(join(dataDir, "juzhong.db"));
  try {
    const now = Date.now();
    const row = db.query(
      `INSERT INTO chat_transfers
       (conversation_id, sender_role, sender_name, receiver_name, kind,
        amount_cents, message, status, provider_ref, failure_reason,
        client_request_id, created_at, claimed_at)
       VALUES (?, ?, ?, ?, 'redpacket', 100, '存量演示红包390', ?, '', '', '', ?, ?)
       RETURNING id`,
    ).get(convId, senderRole, senderName, receiverName, status, now,
      status === "claimed" ? now : null);
    return row.id;
  } finally { db.close(); }
};

try {
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const login = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  await action("changeAccountPassword", { sessionToken: login.sessionToken,
    currentPassword: "TestPass123!", newPassword: "AdminPass456!",
    confirmPassword: "AdminPass456!" });
  const admin = login.sessionToken;
  check("管理员登录", Boolean(admin));

  /* 演示数据 + 配置支付渠道：演示发红包/发起通话必须拒绝 */
  const demo = await action("loadDemo", { sessionToken: admin });
  const list1 = dataOf(await action("listConversations",
    { sessionToken: admin, bucket: "all", includeDemo: true }));
  const lina = (list1.conversations ?? [])
    .find((c) => c.isDemo && c.visitorName === "李娜");
  check("载入演示且李娜为演示接待中（接待人我）",
    demo.status === 200 && Boolean(lina)
    && lina.status === "active" && lina.assignee === "我",
    JSON.stringify([demo.body, lina]));
  const pay = await action("savePayConfig", { sessionToken: admin,
    provider: "alipay", merchantId: "2026000000000000",
    apiKey: "test-private-key-not-real-390" });
  check("配置支付渠道（测试假密钥）", pay.status === 200
    && dataOf(pay).configured === true, JSON.stringify(pay.body));

  const demoTransfer = await action("createChatTransfer",
    { sessionToken: admin, conversationId: lina.id, kind: "redpacket",
      amount: 1, message: "演示红包390", senderRole: "agent",
      clientRequestId: "v390-demo-1" });
  check("演示会话发红包明确拒绝（改前真建待付款+账本）",
    demoTransfer.status !== 200
    && errOf(demoTransfer).includes("演示会话不能发送转账/红包"),
    JSON.stringify(demoTransfer.body));
  const demoCall = await action("startCall",
    { sessionToken: admin, conversationId: lina.id, type: "voice",
      callerRole: "agent" });
  check("演示会话发起通话明确拒绝（改前真建 ringing 记录）",
    demoCall.status !== 200
    && errOf(demoCall).includes("演示会话不能发起通话"),
    JSON.stringify(demoCall.body));
  const demoTransfers = dataOf(await action("listChatTransfers",
    { sessionToken: admin, conversationId: lina.id }));
  const demoCalls = dataOf(await action("listCallHistory",
    { sessionToken: admin, conversationId: lina.id }));
  const summary1 = dataOf(await action("getFundsSummary",
    { sessionToken: admin }));
  check("演示会话无转账/通话记录、资金汇总无演示资金",
    demoTransfers.total === 0 && demoCalls.total === 0
    && (summary1.chatTransfers ?? []).length === 0
    && (summary1.ledger ?? []).length === 0,
    JSON.stringify([demoTransfers, demoCalls, summary1]));

  /* 演示练习回复不变 */
  const demoReply = await action("agentSend", { sessionToken: admin,
    conversationId: lina.id, body: "演示练习回复390",
    clientMessageId: "v390-demo-reply" });
  check("演示会话练习回复照常", demoReply.status === 200,
    JSON.stringify(demoReply.body));

  /* 清演示不再保账跳过 */
  const cleared = dataOf(await action("clearDemo", { sessionToken: admin }));
  const list2 = dataOf(await action("listConversations",
    { sessionToken: admin, bucket: "all", includeDemo: true }));
  check("一键清演示全部清完、无保账跳过（改前 skipped=1 李娜残留）",
    cleared.skippedConversations === 0
    && !(list2.conversations ?? []).some((c) => c.isDemo),
    JSON.stringify([cleared, list2.conversations]));

  /* 存量演示转账：确认收款/领取/打款拒绝，退回清理放行 */
  await action("loadDemo", { sessionToken: admin });
  const list3 = dataOf(await action("listConversations",
    { sessionToken: admin, bucket: "all", includeDemo: true }));
  const lina2 = (list3.conversations ?? [])
    .find((c) => c.isDemo && c.visitorName === "李娜");
  const stockAwaiting = insertStockTransfer(
    lina2.id, "awaiting_payment", "agent", "我", "李娜");
  const confirmDemo = await action("confirmChatTransferCollection",
    { sessionToken: admin, transferId: stockAwaiting,
      collectionRef: "TEST390DEMO" });
  check("存量演示转账不能确认收款",
    confirmDemo.status !== 200
    && errOf(confirmDemo).includes("演示会话不能确认收款"),
    JSON.stringify(confirmDemo.body));
  const returnDemo = await action("returnChatTransfer",
    { sessionToken: admin, transferId: stockAwaiting, role: "agent" });
  check("存量演示转账发起人退回清理照常",
    returnDemo.status === 200
    && dataOf(returnDemo).transfer?.status === "returned",
    JSON.stringify(returnDemo.body));
  const stockPending = insertStockTransfer(
    lina2.id, "pending", "visitor", "李娜", "我");
  const claimDemo = await action("claimChatTransfer",
    { sessionToken: admin, transferId: stockPending, claimerRole: "agent" });
  check("存量演示转账不能领取",
    claimDemo.status !== 200
    && errOf(claimDemo).includes("演示会话不能领取转账/红包"),
    JSON.stringify(claimDemo.body));
  const stockClaimed = insertStockTransfer(
    lina2.id, "claimed", "agent", "我", "李娜");
  const payoutDemo = await action("executeTransferPayout",
    { sessionToken: admin, transferId: stockClaimed,
      payeeAccount: "demo390@example.com" });
  const demoTransfers2 = dataOf(await action("listChatTransfers",
    { sessionToken: admin, conversationId: lina2.id }));
  check("存量演示转账不能打款且状态不变",
    payoutDemo.status !== 200
    && errOf(payoutDemo).includes("演示会话不能执行打款")
    && (demoTransfers2.items ?? []).find((t) => t.id === stockClaimed)
      ?.status === "claimed"
    && (demoTransfers2.items ?? []).find((t) => t.id === stockPending)
      ?.status === "pending",
    JSON.stringify([payoutDemo.body, demoTransfers2.items]));

  /* 真实会话原路径不变：转账/确认收款/访客领取/通话 */
  const real = dataOf(await action("visitorStart",
    { visitorName: "真实访客390" }));
  const realTransfer = await action("createChatTransfer",
    { sessionToken: admin, conversationId: real.id, kind: "redpacket",
      amount: 1, message: "真实红包390", senderRole: "agent",
      clientRequestId: "v390-real-1" });
  const realTransferId = dataOf(realTransfer).transfer?.id;
  check("真实会话发红包照常建待付款",
    realTransfer.status === 200 && Boolean(realTransferId)
    && dataOf(realTransfer).transfer?.status === "awaiting_payment",
    JSON.stringify(realTransfer.body));
  const confirmReal = await action("confirmChatTransferCollection",
    { sessionToken: admin, transferId: realTransferId,
      collectionRef: "TEST390REAL" });
  check("真实转账确认收款照常",
    confirmReal.status === 200
    && dataOf(confirmReal).transfer?.status === "pending",
    JSON.stringify(confirmReal.body));
  const claimReal = await action("claimChatTransfer",
    { visitorToken: real.visitorToken, transferId: realTransferId,
      claimerRole: "visitor" });
  check("真实访客领取红包照常",
    claimReal.status === 200
    && dataOf(claimReal).transfer?.status === "claimed",
    JSON.stringify(claimReal.body));
  const realCall = await action("startCall",
    { sessionToken: admin, conversationId: real.id, type: "voice",
      callerRole: "agent" });
  const realCallId = dataOf(realCall).call?.id;
  check("真实会话发起通话照常响铃",
    realCall.status === 200 && Boolean(realCallId)
    && dataOf(realCall).call?.status === "ringing",
    JSON.stringify(realCall.body));
  const endReal = await action("endCall",
    { sessionToken: admin, sessionId: realCallId });
  check("真实通话挂断清理照常",
    endReal.status === 200
    && dataOf(endReal).call?.status === "missed",
    JSON.stringify(endReal.body));
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`\ntest-v390: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
