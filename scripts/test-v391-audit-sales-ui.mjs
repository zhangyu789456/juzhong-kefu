/* v3.9.1 审计/UI/售卖回归：演示会话不产生真实协作派单/通知
   （改前实测：演示李娜转给真实客服小王真建待接手记录、会话
   打回等待、追加转接系统消息并生成交接摘要，小王接手成功
   变接待中；演示内部备注 @小王 给小王发未读站内通知。现
   演示不能转接、存量演示待接手不能接手只能拒绝结案且拒绝
   不发真实通知、演示备注练习保存但 @ 不通知；真实会话
   转接/接手/拒绝/@通知原路径不变。）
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
check("版本 3.9.1 多处一致", CUR === "3.9.1"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.9<em>.1</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.9.1）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("演示协作服务端守卫齐全",
  actSrc.includes("演示会话不能转接：演示访客不是真实客户")
  && actSrc.includes("演示会话的待接手转接不能接手")
  && actSrc.includes("conv.isDemo === 1 ? [] : parseNoteMentions")
  && actSrc.includes("conv.isDemo !== 1"));
check("前端演示转接/接手禁用与备注明示",
  appSrc.includes("演示会话不能转接")
  && appSrc.includes("演示会话的待接手转接不能接手，请拒绝结案")
  && appSrc.includes("演示会话备注只作练习，@同事不会发送通知")
  && appSrc.includes("demoMode={conv.isDemo}"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v391-"));
const dataDir = join(work, "data");
const port = 39100 + Math.floor(Math.random() * 40);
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
const loginAs = async (account, password, newPassword) => {
  const login = dataOf(await action("login", { account, password }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
  }
  return login;
};

try {
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = (await loginAs("admin", "TestPass123!", "AdminPass456!"))
    .sessionToken;
  check("管理员登录", Boolean(admin));
  await action("createAccount", { sessionToken: admin,
    account: "xiaowang391@example.com", name: "小王", role: "agent",
    password: "XiaoWang123!" });
  const xw = (await loginAs("xiaowang391@example.com",
    "XiaoWang123!", "XiaoWang456!")).sessionToken;
  check("真实客服小王登录", Boolean(xw));
  const convOf = async (id) => dataOf(await action("getConversation",
    { sessionToken: admin, id }));
  const notifsOf = async (tok) => dataOf(await action("listNotifications",
    { sessionToken: tok }));

  const demo = await action("loadDemo", { sessionToken: admin });
  const list1 = dataOf(await action("listConversations",
    { sessionToken: admin, bucket: "all", includeDemo: true }));
  const lina = (list1.conversations ?? [])
    .find((c) => c.isDemo && c.visitorName === "李娜");
  check("载入演示且李娜为演示接待中（接待人我）",
    demo.status === 200 && Boolean(lina)
    && lina.status === "active" && lina.assignee === "我",
    JSON.stringify([demo.body, lina]));

  /* 演示转接明确拒绝：不建记录、不改状态、不发系统消息 */
  const demoTransfer = await action("transferConversation",
    { sessionToken: admin, conversationId: lina.id, toAgent: "小王",
      reason: "演示转接391" });
  const afterTransfer = await convOf(lina.id);
  const demoRecords = dataOf(await action("listTransfers",
    { sessionToken: admin, conversationId: lina.id }));
  check("演示会话转接明确拒绝（改前真建 pending 待接手）",
    demoTransfer.status !== 200
    && errOf(demoTransfer).includes("演示会话不能转接"),
    JSON.stringify(demoTransfer.body));
  check("演示转接拒绝后状态/接待人不变、无记录无转接消息",
    afterTransfer.conversation?.status === "active"
    && afterTransfer.conversation?.assignee === "我"
    && demoRecords.total === 0
    && !(afterTransfer.messages ?? []).some((m) =>
      String(m.body).includes("已为您转接")),
    JSON.stringify([afterTransfer.conversation, demoRecords]));

  /* 演示备注练习保存但 @ 不通知真实同事 */
  const demoNote = await action("addInternalNote",
    { sessionToken: admin, conversationId: lina.id,
      body: "演示备注391 @小王 请协助" });
  const notes = dataOf(await action("listInternalNotes",
    { sessionToken: admin, conversationId: lina.id }));
  const xwNotifs1 = await notifsOf(xw);
  check("演示备注保存练习、mentions 回空（改前真通知小王）",
    demoNote.status === 200
    && (dataOf(demoNote).mentions ?? []).length === 0
    && (notes.items ?? []).some((n) => n.body.includes("演示备注391")),
    JSON.stringify([demoNote.body, notes]));
  check("小王未收到演示备注通知", xwNotifs1.total === 0,
    JSON.stringify(xwNotifs1));

  /* 存量演示待接手（旧版直插）：不能接手，拒绝清理不发通知 */
  const db = new Database(join(dataDir, "juzhong.db"));
  let stockId;
  try {
    db.query("UPDATE conversations SET status = 'waiting', assignee = '' WHERE id = ?")
      .run(lina.id);
    const row = db.query(
      `INSERT INTO transfer_records
       (conversation_id, from_agent, to_group, to_agent, reason, summary,
        todo, status, created_at)
       VALUES (?, '我', '', '小王', '存量演示转接391', '存量摘要', '',
        'pending', ?) RETURNING id`).get(lina.id, Date.now());
    stockId = row.id;
  } finally { db.close(); }
  const acceptDemo = await action("acceptTransfer",
    { sessionToken: xw, recordId: stockId });
  check("存量演示待接手不能接手（改前小王接手成功）",
    acceptDemo.status !== 200
    && errOf(acceptDemo).includes("演示会话的待接手转接不能接手"),
    JSON.stringify(acceptDemo.body));
  const rejectDemo = await action("rejectTransfer",
    { sessionToken: xw, recordId: stockId, reason: "演示清理391" });
  const afterReject = await convOf(lina.id);
  const adminNotifs1 = await notifsOf(admin);
  check("存量演示待接手拒绝结案清理、回落原接待人",
    rejectDemo.status === 200
    && dataOf(rejectDemo).record?.status === "rejected"
    && afterReject.conversation?.status === "active"
    && afterReject.conversation?.assignee === "我",
    JSON.stringify([rejectDemo.body, afterReject.conversation]));
  check("演示拒绝不给原客服发真实通知", adminNotifs1.total === 0,
    JSON.stringify(adminNotifs1));

  /* 真实会话原路径：转接/接手 */
  const real = dataOf(await action("visitorStart",
    { visitorName: "真实访客391" }));
  const realTransfer = await action("transferConversation",
    { sessionToken: admin, conversationId: real.id, toAgent: "小王",
      reason: "真实转接391" });
  const realRecordId = dataOf(realTransfer).record?.id;
  check("真实会话转接照常建待接手",
    realTransfer.status === 200 && Boolean(realRecordId)
    && dataOf(realTransfer).record?.status === "pending",
    JSON.stringify(realTransfer.body));
  const acceptReal = await action("acceptTransfer",
    { sessionToken: xw, recordId: realRecordId });
  const realAfter = await convOf(real.id);
  check("真实待接手接手照常变接待中归属小王",
    acceptReal.status === 200
    && realAfter.conversation?.status === "active"
    && realAfter.conversation?.assignee === "小王",
    JSON.stringify([acceptReal.body, realAfter.conversation]));

  /* 真实备注 @ 照常通知 */
  const realNote = await action("addInternalNote",
    { sessionToken: xw, conversationId: real.id,
      body: "真实备注391 @我 请核对" });
  const adminNotifs2 = await notifsOf(admin);
  check("真实备注 @ 照常解析并通知",
    realNote.status === 200
    && (dataOf(realNote).mentions ?? []).includes("我")
    && (adminNotifs2.items ?? []).some((n) => n.type === "mention"
      && n.conversationId === real.id),
    JSON.stringify([realNote.body, adminNotifs2]));

  /* 真实拒绝照常回落并通知原客服 */
  const real2 = dataOf(await action("visitorStart",
    { visitorName: "真实访客391乙" }));
  await action("updateConversation", { sessionToken: admin, id: real2.id,
    status: "active", assignee: "我", intent: "accept" });
  const real2Transfer = await action("transferConversation",
    { sessionToken: admin, conversationId: real2.id, toAgent: "小王",
      reason: "真实转接391乙" });
  const rejectReal = await action("rejectTransfer",
    { sessionToken: xw, recordId: dataOf(real2Transfer).record?.id,
      reason: "真实拒绝391" });
  const real2After = await convOf(real2.id);
  const adminNotifs3 = await notifsOf(admin);
  check("真实拒绝照常回落原客服并通知",
    rejectReal.status === 200
    && dataOf(rejectReal).fallback === "agent"
    && real2After.conversation?.status === "active"
    && real2After.conversation?.assignee === "我"
    && (adminNotifs3.items ?? []).some((n) => n.type === "released"
      && n.conversationId === real2.id),
    JSON.stringify([rejectReal.body, real2After.conversation,
      adminNotifs3]));
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`\ntest-v391: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
