/* v3.5.5 审计/UI/售卖回归：成员改名/移除连带未结聊天转账
   收发人与幽灵收款人自愈（此前改名同步接待会话/工单/转接
   等当前归属，唯独未结转账收发人停在旧名：改名后本人领取
   被「指定由旧名领取」拒、本人退回被「只有发起人旧名」拒；
   移除成员后待领取指定已删客服、队列其他客服领不了；存量
   幽灵收款人普通客服永远领不了、打款收款人还是幽灵名）。
   登录页未动；微信/QQ/在线支付未配置不变（临时库配假渠道
   只为走到建记录，不调渠道、不伪造到账）。用 bun 运行。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知问题，
   本脚本只钉当前版本。 */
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
check("版本 3.5.5 多处一致", CUR === "3.5.5"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.5<em>.5</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.5.5）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("转账身份连带接线", actSrc.includes("v3.5.5 改名连带补聊天转账/红包")
  && actSrc.includes("v3.5.5 删成员连带补待领取转账/红包")
  && actSrc.includes("v3.5.5 指定收款人身份口径")
  && appSrc.includes("未结转账/红包收发人"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v355-"));
const port = 35500 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000" },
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
  const transfersOf = async (id) =>
    dataOf(await action("listChatTransfers", { ...S, conversationId: id })).items ?? [];
  const dbExec = (sql, ...params) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    db.query(sql).run(...params);
    db.close();
  };
  let refSeq = 0;
  const confirmOf = async (transferId) => action("confirmChatTransferCollection",
    { ...S, transferId, collectionRef: `ref-355-${++refSeq}` });

  /* 未配置支付仍直接报错不建记录（诚实标注不假装） */
  const vs0 = dataOf(await action("visitorStart", { visitorName: "访客355未配置" }));
  const noPay = await action("createChatTransfer", {
    conversationId: vs0.id, visitorToken: vs0.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 10,
    clientRequestId: "pay-355-nopay" });
  check("未配置支付发送报错且不建记录",
    errOf(noPay).includes("未配置支付渠道")
    && (await transfersOf(vs0.id)).length === 0,
    JSON.stringify(noPay.body));

  const pay = await action("savePayConfig", { ...S, provider: "alipay",
    merchantId: "test-app-355", apiKey: "test-key-355" });
  check("临时库支付配置保存（仅测试状态机路径）",
    dataOf(pay).configured === true, errOf(pay));

  const people = [["Alice355", "alice355@example.com"],
    ["Bob355", "bob355@example.com"], ["Carol355", "carol355@example.com"],
    ["Dave355", "dave355@example.com"]];
  for (const [name, email] of people) {
    await action("createAccount", { ...S, account: email, name,
      role: "agent", password: "InitPass456!" });
  }
  /* 夹具：试用坐席上限由授权推导（5），默认坐席先下线腾位，
     全员接待容量放宽，避免多会话夹具互相占满 */
  const settings = dataOf(await action("getSettings", S)).settings;
  settings.agents = settings.agents.map((a) => ({
    ...a, capacity: 20,
    ...(a.name === "小王" || a.name === "小李"
      ? { presence: "offline", online: false } : {}),
  }));
  const saveFixture = await action("saveSettings", { ...S, settings });
  check("夹具设置保存", !errOf(saveFixture), errOf(saveFixture));
  const alice = await loginAs("alice355@example.com", "InitPass456!");
  const bob = await loginAs("bob355@example.com", "InitPass456!");
  const carol = await loginAs("carol355@example.com", "InitPass456!");
  const dave = await loginAs("dave355@example.com", "InitPass456!");
  check("四位客服登录", Boolean(alice && bob && carol && dave));
  const A = { sessionToken: alice }, C = { sessionToken: carol };
  const accounts = dataOf(await action("listAccounts", S)).items ?? [];
  const idOf = (name) => accounts.find((a) => a.name === name)?.id;
  const rename = (id, name, email) => action("updateAccount",
    { ...S, id, name, role: "agent", phone: "", email });
  const aliceId = idOf("Alice355"), bobId = idOf("Bob355"),
    daveId = idOf("Dave355");
  check("成员账号齐全", Boolean(aliceId && bobId && daveId),
    JSON.stringify(accounts.map((a) => a.name)));

  /* 1 改名收款人：访客转账给接待中 Alice，确认后改名 Alicia，本人领取 */
  const vs1 = dataOf(await action("visitorStart", { visitorName: "访客355改名领" }));
  await action("updateConversation",
    { ...S, id: vs1.id, status: "active", assignee: "Alice355" });
  const tx1 = dataOf(await action("createChatTransfer", {
    conversationId: vs1.id, visitorToken: vs1.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 10,
    clientRequestId: "pay-355-rename-claim" })).transfer;
  await confirmOf(tx1.id);
  await rename(aliceId, "Alicia355", "alice355@example.com");
  const tx1Renamed = (await transfersOf(vs1.id))[0];
  check("改名后待领取收款人同步新名",
    tx1Renamed?.receiverName === "Alicia355"
    && tx1Renamed?.status === "pending",
    JSON.stringify(tx1Renamed));
  const claim1 = dataOf(await action("claimChatTransfer",
    { ...A, transferId: tx1.id, claimerRole: "agent" })).transfer;
  check("改名后本人领取自己的转账",
    claim1?.status === "claimed" && claim1?.receiverName === "Alicia355",
    JSON.stringify(claim1));

  /* 2 改名发起人：Alicia 发红包，改名回 Alice 后本人退回；
        已领取 tx1 收款人随改名同步（待打款收款人对得上） */
  const vs2 = dataOf(await action("visitorStart", { visitorName: "访客355改名退" }));
  await action("updateConversation",
    { ...S, id: vs2.id, status: "active", assignee: "Alicia355" });
  const tx2 = dataOf(await action("createChatTransfer", {
    ...A, conversationId: vs2.id, senderRole: "agent",
    kind: "redpacket", amount: 5, clientRequestId: "pay-355-rename-return" })).transfer;
  await confirmOf(tx2.id);
  await rename(aliceId, "Alice355", "alice355@example.com");
  const tx2Renamed = (await transfersOf(vs2.id))[0];
  const tx1ClaimedRenamed = (await transfersOf(vs1.id))[0];
  check("改名后待领取发起人同步新名且已领取收款人同步新名",
    tx2Renamed?.senderName === "Alice355"
    && tx1ClaimedRenamed?.receiverName === "Alice355"
    && tx1ClaimedRenamed?.status === "claimed",
    JSON.stringify([tx2Renamed, tx1ClaimedRenamed]));
  const ret2 = dataOf(await action("returnChatTransfer",
    { ...A, transferId: tx2.id, role: "agent" })).transfer;
  check("改名后本人退回自己的红包", ret2?.status === "returned",
    JSON.stringify(ret2));

  /* 3 历史保留+访客同名不误改：访客与客服同名 Alice355，
        客服发红包后改名 Alicia，发送人改新名、访客收款人不动，
        已退回 tx2 发起人保留历史原名 */
  const vs3 = dataOf(await action("visitorStart", { visitorName: "Alice355" }));
  await action("updateConversation",
    { ...S, id: vs3.id, status: "active", assignee: "Alice355" });
  const tx3 = dataOf(await action("createChatTransfer", {
    ...A, conversationId: vs3.id, senderRole: "agent",
    kind: "redpacket", amount: 6, clientRequestId: "pay-355-same-name" })).transfer;
  await rename(aliceId, "Alicia355", "alice355@example.com");
  const tx3Renamed = (await transfersOf(vs3.id))[0];
  const tx2History = (await transfersOf(vs2.id))[0];
  check("访客同名收款人不误改且已退回历史保留原名",
    tx3Renamed?.senderName === "Alicia355"
    && tx3Renamed?.receiverName === "Alice355"
    && tx2History?.senderName === "Alice355"
    && tx2History?.status === "returned",
    JSON.stringify([tx3Renamed, tx2History]));
  await confirmOf(tx3.id);
  await action("returnChatTransfer", { ...A, transferId: tx3.id, role: "agent" });

  /* 4 待付款改名：访客转账给接待中 Alicia（待付款）后改名 Alice，
        收款人同步，确认收款后本人领取 */
  const vs4 = dataOf(await action("visitorStart", { visitorName: "访客355待付款改名" }));
  await action("updateConversation",
    { ...S, id: vs4.id, status: "active", assignee: "Alicia355" });
  const tx4 = dataOf(await action("createChatTransfer", {
    conversationId: vs4.id, visitorToken: vs4.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 12,
    clientRequestId: "pay-355-awaiting-rename" })).transfer;
  await rename(aliceId, "Alice355", "alice355@example.com");
  const tx4Renamed = (await transfersOf(vs4.id))[0];
  await confirmOf(tx4.id);
  const claim4 = dataOf(await action("claimChatTransfer",
    { ...A, transferId: tx4.id, claimerRole: "agent" })).transfer;
  check("待付款改名收款人同步且确认后本人可领",
    tx4Renamed?.receiverName === "Alice355"
    && tx4Renamed?.status === "awaiting_payment"
    && claim4?.status === "claimed",
    JSON.stringify([tx4Renamed, claim4]));

  /* 5 删成员待领取转公共队列：访客转账给 Bob，确认后删 Bob，
        收款人转「客服」，Carol 领取即接入 */
  const vs5 = dataOf(await action("visitorStart", { visitorName: "访客355删人领" }));
  await action("updateConversation",
    { ...S, id: vs5.id, status: "active", assignee: "Bob355" });
  const tx5 = dataOf(await action("createChatTransfer", {
    conversationId: vs5.id, visitorToken: vs5.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 20,
    clientRequestId: "pay-355-delete-claim" })).transfer;
  await confirmOf(tx5.id);
  await action("deleteAccount", { ...S, id: bobId });
  const tx5AfterDelete = (await transfersOf(vs5.id))[0];
  const conv5 = await convOf(vs5.id);
  check("删成员后待领取收款人转公共队列且会话回等待",
    tx5AfterDelete?.receiverName === "客服"
    && tx5AfterDelete?.status === "pending"
    && conv5.status === "waiting" && !conv5.assignee,
    JSON.stringify([tx5AfterDelete, conv5.status, conv5.assignee]));
  const claim5 = dataOf(await action("claimChatTransfer",
    { ...C, transferId: tx5.id, claimerRole: "agent" })).transfer;
  const conv5After = await convOf(vs5.id);
  check("删成员后队列客服领取并接入会话",
    claim5?.status === "claimed"
    && conv5After.status === "active" && conv5After.assignee === "Carol355",
    JSON.stringify([claim5, conv5After.status, conv5After.assignee]));

  /* 6 删成员待付款转公共队列：访客转账给 Dave（待付款）后删 Dave，
        确认收款后 Carol 可领 */
  const vs6 = dataOf(await action("visitorStart", { visitorName: "访客355删人待付款" }));
  await action("updateConversation",
    { ...S, id: vs6.id, status: "active", assignee: "Dave355" });
  const tx6 = dataOf(await action("createChatTransfer", {
    conversationId: vs6.id, visitorToken: vs6.visitorToken,
    senderRole: "visitor", kind: "redpacket", amount: 9,
    clientRequestId: "pay-355-delete-awaiting" })).transfer;
  await action("deleteAccount", { ...S, id: daveId });
  const tx6AfterDelete = (await transfersOf(vs6.id))[0];
  await confirmOf(tx6.id);
  const claim6 = dataOf(await action("claimChatTransfer",
    { ...C, transferId: tx6.id, claimerRole: "agent" })).transfer;
  check("删成员后待付款收款人转公共队列且确认后可领",
    tx6AfterDelete?.receiverName === "客服"
    && tx6AfterDelete?.status === "awaiting_payment"
    && claim6?.status === "claimed",
    JSON.stringify([tx6AfterDelete, claim6]));

  /* 7 存量幽灵收款人自愈：直写库造旧版遗留（收款人不存在），
        Carol 领取放行且收款人改记领取者 */
  const vs7 = dataOf(await action("visitorStart", { visitorName: "访客355幽灵" }));
  await action("updateConversation", { ...S, id: vs7.id, status: "waiting" });
  const tx7 = dataOf(await action("createChatTransfer", {
    conversationId: vs7.id, visitorToken: vs7.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 15,
    clientRequestId: "pay-355-ghost" })).transfer;
  await confirmOf(tx7.id);
  dbExec("UPDATE chat_transfers SET receiver_name = ? WHERE id = ?",
    "Ghost355", tx7.id);
  const claim7 = dataOf(await action("claimChatTransfer",
    { ...C, transferId: tx7.id, claimerRole: "agent" })).transfer;
  check("幽灵收款人按公共队列放行且收款人改记领取者",
    claim7?.status === "claimed" && claim7?.receiverName === "Carol355",
    JSON.stringify(claim7));

  /* 8 指定收款人真实存在仍只认本人：访客转账给 Carol，
        Alice 领取被拒且状态不变，Carol 本人可领 */
  const vs8 = dataOf(await action("visitorStart", { visitorName: "访客355指定" }));
  await action("updateConversation",
    { ...S, id: vs8.id, status: "active", assignee: "Carol355" });
  const tx8 = dataOf(await action("createChatTransfer", {
    conversationId: vs8.id, visitorToken: vs8.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 18,
    clientRequestId: "pay-355-designated" })).transfer;
  await confirmOf(tx8.id);
  const claim8Wrong = await action("claimChatTransfer",
    { ...A, transferId: tx8.id, claimerRole: "agent" });
  const claim8 = dataOf(await action("claimChatTransfer",
    { ...C, transferId: tx8.id, claimerRole: "agent" })).transfer;
  check("指定收款人真实存在时他人领取被拒本人可领",
    errOf(claim8Wrong).includes("指定由 Carol355 领取")
    && claim8?.status === "claimed" && claim8?.receiverName === "Carol355",
    JSON.stringify([claim8Wrong.body, claim8]));

  /* 9 异写法同认：收款人存量小写写法本人领取归一；
        发起人存量大写写法本人退回 */
  const vs9 = dataOf(await action("visitorStart", { visitorName: "访客355异写领" }));
  await action("updateConversation",
    { ...S, id: vs9.id, status: "active", assignee: "Carol355" });
  const tx9 = dataOf(await action("createChatTransfer", {
    conversationId: vs9.id, visitorToken: vs9.visitorToken,
    senderRole: "visitor", kind: "transfer", amount: 11,
    clientRequestId: "pay-355-variant-claim" })).transfer;
  await confirmOf(tx9.id);
  dbExec("UPDATE chat_transfers SET receiver_name = ? WHERE id = ?",
    "carol355", tx9.id);
  const claim9 = dataOf(await action("claimChatTransfer",
    { ...C, transferId: tx9.id, claimerRole: "agent" })).transfer;
  check("收款人异写法本人领取并归一改记",
    claim9?.status === "claimed" && claim9?.receiverName === "Carol355",
    JSON.stringify(claim9));
  const vs10 = dataOf(await action("visitorStart", { visitorName: "访客355异写退" }));
  await action("updateConversation",
    { ...S, id: vs10.id, status: "active", assignee: "Carol355" });
  const tx10 = dataOf(await action("createChatTransfer", {
    ...C, conversationId: vs10.id, senderRole: "agent",
    kind: "redpacket", amount: 7, clientRequestId: "pay-355-variant-return" })).transfer;
  await confirmOf(tx10.id);
  dbExec("UPDATE chat_transfers SET sender_name = ? WHERE id = ?",
    "CAROL355", tx10.id);
  const ret10 = dataOf(await action("returnChatTransfer",
    { ...C, transferId: tx10.id, role: "agent" })).transfer;
  check("发起人异写法本人退回", ret10?.status === "returned",
    JSON.stringify(ret10));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.5.5 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
