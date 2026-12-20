/* v3.8.9 审计/UI/售卖回归：演示会话不进占用管理
   （改前实测：载入演示后占用一览把演示接待中会话李娜报成
   真实占用「已处理 180 分钟」无演示标记；管理员离线再刷新
   对话列表，演示会话被占用释放打回等待队列、追加释放系统
   消息、给真实客服发未读通知；其他客服还能抢接演示会话。
   现 listOccupancy/释放扫描排除演示、释放入口守卫、抢接
   明确拒绝；真实会话占用一览/离线释放/抢接原路径不变。）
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
check("版本 3.8.9 多处一致", CUR === "3.8.9"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.8<em>.9</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.8.9）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("占用释放/一览/抢接演示守卫齐全",
  actSrc.includes("演示会话不进占用释放唯一口径")
  && actSrc.includes("if (conv.isDemo === 1) return false;")
  && actSrc.includes("演示不进占用释放，扫描不占轮转页")
  && actSrc.includes("演示不计入真实占用一览")
  && actSrc.includes("演示会话不能抢接"));
check("前端占用一览与抢接明示演示口径",
  appSrc.includes("演示会话不计入占用")
  && appSrc.includes("演示会话不能抢接"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v389-"));
const dataDir = join(work, "data");
const port = 38900 + Math.floor(Math.random() * 40);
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
  const convOf = async (id) => dataOf(await action("getConversation",
    { sessionToken: admin, id })).conversation ?? {};
  const msgsOf = async (id) => dataOf(await action("getConversation",
    { sessionToken: admin, id })).messages ?? [];
  const occOf = async () => dataOf(await action("listOccupancy",
    { sessionToken: admin })).items ?? [];
  const notifsOf = async (tok) => dataOf(await action("listNotifications",
    { sessionToken: tok })).items ?? [];

  /* 演示数据：占用一览不报演示接待中会话 */
  const demo = await action("loadDemo", { sessionToken: admin });
  const list1 = dataOf(await action("listConversations",
    { sessionToken: admin, bucket: "all", includeDemo: true }));
  const lina = (list1.conversations ?? [])
    .find((c) => c.isDemo && c.visitorName === "李娜");
  check("载入演示且李娜为演示接待中（接待人我）",
    demo.status === 200 && Boolean(lina)
    && lina.status === "active" && lina.assignee === "我",
    JSON.stringify([demo.body, lina]));
  check("占用一览不含演示会话（改前报真实占用 180 分钟）",
    !(await occOf()).some((it) => it.conversationId === lina.id),
    JSON.stringify(await occOf()));

  /* 其他客服抢接演示会话明确拒绝，不产生通知/系统消息 */
  await action("createAccount", { sessionToken: admin,
    account: "b389@example.com", name: "客服乙389", role: "agent",
    password: "AgentPass123!" });
  const bTok = (await loginAs("b389@example.com", "AgentPass123!",
    "AgentPass456!")).sessionToken;
  const preview = await action("takeoverConversation",
    { sessionToken: bTok, conversationId: lina.id, confirmed: false });
  const confirm = await action("takeoverConversation",
    { sessionToken: bTok, conversationId: lina.id, confirmed: true,
      reason: "抢接演示389" });
  const linaAfterTakeover = await convOf(lina.id);
  check("抢接演示会话预览与确认均拒绝且演示不变（改前可抢）",
    errOf(preview).includes("演示会话不能抢接")
    && errOf(confirm).includes("演示会话不能抢接")
    && linaAfterTakeover.status === "active"
    && linaAfterTakeover.assignee === "我"
    && !(await msgsOf(lina.id)).some((m) =>
      String(m.body).includes("已为您转接")),
    JSON.stringify([preview.body, confirm.body, linaAfterTakeover]));

  /* 真实会话占用一览原路径 */
  const real = dataOf(await action("visitorStart",
    { visitorName: "真实访客389" }));
  await action("agentSend", { sessionToken: admin,
    conversationId: real.id, body: "您好，我来处理389",
    clientMessageId: "v389-real-1" });
  const occReal = await occOf();
  check("占用一览含真实接待中会话、不含演示会话",
    occReal.some((it) => it.conversationId === real.id
      && it.assignee === "我")
    && !occReal.some((it) => it.conversationId === lina.id),
    JSON.stringify(occReal));

  /* 管理员离线刷新列表：真实会话释放，演示会话不动 */
  await action("setMyPresence", { sessionToken: admin, presence: "offline" });
  await new Promise((r) => setTimeout(r, 3300));
  await action("listConversations",
    { sessionToken: admin, bucket: "all", includeDemo: true });
  const realAfter = await convOf(real.id);
  const linaAfter = await convOf(lina.id);
  const adminNotifs = await notifsOf(admin);
  check("离线释放真实会话回等待+释放消息+通知（原路径不变）",
    realAfter.status === "waiting" && !realAfter.assignee
    && (await msgsOf(real.id)).some((m) =>
      String(m.body).includes("占用自动释放"))
    && adminNotifs.some((n) => n.conversationId === real.id
      && n.type === "released"),
    JSON.stringify([realAfter, adminNotifs]));
  check("演示会话不被离线释放/无释放消息/无演示通知（改前全中）",
    linaAfter.status === "active" && linaAfter.assignee === "我"
    && !(await msgsOf(lina.id)).some((m) =>
      String(m.body).includes("占用自动释放"))
    && !adminNotifs.some((n) => n.conversationId === lina.id),
    JSON.stringify([linaAfter, adminNotifs]));
  check("释放后占用一览仍不含演示会话",
    !(await occOf()).some((it) => it.conversationId === lina.id),
    JSON.stringify(await occOf()));

  /* 真实会话抢接原路径不变 */
  await action("setMyPresence", { sessionToken: admin, presence: "online" });
  const real2 = dataOf(await action("visitorStart",
    { visitorName: "真实访客二389" }));
  await action("agentSend", { sessionToken: admin,
    conversationId: real2.id, body: "您好，我来处理二389",
    clientMessageId: "v389-real-2" });
  const takePreview = dataOf(await action("takeoverConversation",
    { sessionToken: bTok, conversationId: real2.id, confirmed: false }));
  const takeConfirm = dataOf(await action("takeoverConversation",
    { sessionToken: bTok, conversationId: real2.id, confirmed: true,
      reason: "原客服临时离开389" }));
  const real2After = await convOf(real2.id);
  check("真实会话抢接预览与确认照常、接待人变更",
    takePreview.needsConfirm === true
    && takeConfirm.currentAssignee === "客服乙389"
    && real2After.status === "active"
    && real2After.assignee === "客服乙389",
    JSON.stringify([takePreview, takeConfirm, real2After]));
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`\ntest-v389: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
