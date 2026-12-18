/* v3.2.5 审计/UI/售卖回归：重复提交幂等补齐
   （图片/表情 clientMessageId、转账/红包 clientRequestId：
   同一次发送重试/并发双发只落一条、未读只 +1、账本不翻倍；
   不同键照常新建、旧客户端不带键行为不变；已关闭会话重试
   回原记录不误拒；客服回车发送中守卫）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.2.5 多处一致", CUR === "3.2.5"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.2<em>.5</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("前端幂等键接线（图片重发复用/表情带键/转账确认键/回车守卫）",
  appSrc.includes("const clientMessageId = newClientMessageId();")
  && appSrc.includes("clientRequestId: payRequestId")
  && appSrc.includes("setPayRequestId(newClientMessageId())")
  && appSrc.includes("draft.trim() && !send.isPending"));
check("服务端幂等查重与迁移 0037",
  actSrc.includes("clientRequestId: z.string().trim().max(64)")
  && read("drizzle/0037_transfer_idempotency.sql")
    .includes("idx_chat_transfers_client_request"));

const PNG_1PX = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgAB4iG8MwAAAABJRU5ErkJggg==";
const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v325-"));
const port = 32500 + Math.floor(Math.random() * 90);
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
    return dataOf(await action("login",
      { account, password: "AgentPass456!" })).sessionToken ?? "";
  }
  return first.sessionToken;
};
const imageMsgs = async (S, convId) => {
  const d = dataOf(await action("getConversation", { ...S, id: convId }));
  return (d.messages ?? []).filter((m) => m.kind === "image");
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  const conv = dataOf(await action("visitorStart",
    { visitorName: "访客325", contact: "", channel: "网站" }));
  check("访客建会话", Boolean(conv.id && conv.visitorToken),
    JSON.stringify(conv));

  /* 访客图片：同键重试+并发双发只落一条、未读只 +1 */
  const imgArgs = { visitorToken: conv.visitorToken, conversationId: conv.id,
    senderRole: "visitor", dataBase64: PNG_1PX, mimeType: "image/png",
    clientMessageId: "img-325-a" };
  const [img1, img2] = await Promise.all([
    action("sendImageMessage", imgArgs), action("sendImageMessage", imgArgs)]);
  const img3 = await action("sendImageMessage", imgArgs);
  check("访客图片同键并发+重试回同一消息",
    dataOf(img1).messageId > 0
    && dataOf(img1).messageId === dataOf(img2).messageId
    && dataOf(img1).messageId === dataOf(img3).messageId,
    [errOf(img1), errOf(img2), errOf(img3)].join("/"));
  check("图片重试回现签地址", String(dataOf(img3).imageUrl).includes("/blobs/"),
    dataOf(img3).imageUrl);
  let imgs = await imageMsgs(S, conv.id);
  check("图片只落一条", imgs.length === 1, `count=${imgs.length}`);
  const list1 = dataOf(await action("listConversations",
    { ...S, bucket: "all", includeDemo: true }));
  const row1 = (list1.conversations ?? []).find((c) => c.id === conv.id);
  check("未读只 +1（重试不重复计）", row1?.unread === 1,
    `unread=${row1?.unread}`);

  /* 不同键照常新建；旧客户端不带键行为不变（两次两条） */
  const imgB = await action("sendImageMessage",
    { ...imgArgs, clientMessageId: "img-325-b" });
  check("不同幂等键图片照常新建",
    dataOf(imgB).messageId > 0
    && dataOf(imgB).messageId !== dataOf(img1).messageId, errOf(imgB));
  const noKey = { visitorToken: conv.visitorToken, conversationId: conv.id,
    senderRole: "visitor", sticker: "hello" };
  const nk1 = await action("sendImageMessage", noKey);
  const nk2 = await action("sendImageMessage", noKey);
  check("旧客户端不带键表情两次两条（行为不变）",
    dataOf(nk1).messageId > 0
    && dataOf(nk2).messageId !== dataOf(nk1).messageId,
    [errOf(nk1), errOf(nk2)].join("/"));

  /* 客服表情：同键重试只落一条 */
  const stickerArgs = { ...S, conversationId: conv.id, senderRole: "agent",
    sticker: "thanks", clientMessageId: "stk-325-a" };
  const stk1 = await action("sendImageMessage", stickerArgs);
  const stk2 = await action("sendImageMessage", stickerArgs);
  check("客服表情同键重试回同一消息",
    dataOf(stk1).messageId > 0
    && dataOf(stk1).messageId === dataOf(stk2).messageId
    && dataOf(stk2).imageUrl === "sticker:thanks",
    [errOf(stk1), errOf(stk2)].join("/"));
  imgs = await imageMsgs(S, conv.id);
  check("图片/表情总数对齐（1 图+1 图+2 表情+1 表情）",
    imgs.length === 5, `count=${imgs.length}`);

  /* 转账：临时库配置支付只为走到建记录（不调渠道、不伪造到账） */
  const pay = await action("savePayConfig", { ...S, provider: "alipay",
    merchantId: "test-app-325", apiKey: "test-key-325" });
  check("临时库支付配置保存（仅测试幂等路径）",
    dataOf(pay).configured === true, errOf(pay));
  const txArgs = { ...S, conversationId: conv.id, kind: "redpacket",
    amount: 5.20, message: "红包325", senderRole: "agent",
    clientRequestId: "pay-325-a" };
  const [tx1, tx2] = await Promise.all([
    action("createChatTransfer", txArgs), action("createChatTransfer", txArgs)]);
  const tx3 = await action("createChatTransfer", txArgs);
  check("红包同键并发+重试回同一笔",
    dataOf(tx1).transfer?.id > 0
    && dataOf(tx1).transfer.id === dataOf(tx2).transfer?.id
    && dataOf(tx1).transfer.id === dataOf(tx3).transfer?.id,
    [errOf(tx1), errOf(tx2), errOf(tx3)].join("/"));
  const txList = dataOf(await action("listChatTransfers",
    { ...S, conversationId: conv.id }));
  check("红包只建一笔待付款", (txList.items ?? []).length === 1
    && txList.items[0].status === "awaiting_payment",
    JSON.stringify(txList.items ?? []));
  const detail = dataOf(await action("getConversation", { ...S, id: conv.id }));
  const txMsgs = (detail.messages ?? [])
    .filter((m) => String(m.body).includes("红包325"));
  check("红包聊天消息只一条", txMsgs.length === 1, `count=${txMsgs.length}`);
  const ledger = dataOf(await action("exportLedgerCsv", { ...S }));
  const ledgerHits = String(ledger.csv ?? "").split("红包325").length - 1;
  const ledgerRows = String(ledger.csv ?? "").split("\r\n")
    .filter((l) => l.includes(",5.20,")).length;
  check("账本只记一笔 5.20（不翻倍）", ledgerRows === 1,
    `rows=${ledgerRows} hits=${ledgerHits}`);

  const txB = await action("createChatTransfer",
    { ...txArgs, clientRequestId: "pay-325-b" });
  check("不同幂等键红包照常新建",
    dataOf(txB).transfer?.id > 0
    && dataOf(txB).transfer.id !== dataOf(tx1).transfer.id, errOf(txB));

  /* 会话关闭后同键重试回原记录，不误拒、不新建 */
  await action("updateConversation", { ...S, id: conv.id, status: "closed" });
  const txRetryClosed = await action("createChatTransfer", txArgs);
  check("已关闭会话红包同键重试回原笔",
    dataOf(txRetryClosed).transfer?.id === dataOf(tx1).transfer.id,
    errOf(txRetryClosed));
  const imgRetryClosed = await action("sendImageMessage", imgArgs);
  check("已关闭会话图片同键重试回原消息",
    dataOf(imgRetryClosed).messageId === dataOf(img1).messageId,
    errOf(imgRetryClosed));
  const txList2 = dataOf(await action("listChatTransfers",
    { ...S, conversationId: conv.id }));
  check("关闭后重试不新建转账", (txList2.items ?? []).length === 2,
    `count=${(txList2.items ?? []).length}`);
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.2.5 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
