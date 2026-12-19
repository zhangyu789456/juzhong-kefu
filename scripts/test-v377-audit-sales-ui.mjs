/* v3.7.7 审计/UI/售卖回归：状态派生通知随状态恢复自动下线
   （改前实测：账号改回正常、AI 额度从 0 补回 10000 条后，
   账号状态总览已正常且无提示，未读系统通知却仍 3 条——
   「账号已到期」「AI 额度余额不足」「AI 额度已用完」只生成
   不下线、长期生效计未读；低余额转耗尽两条并存，跨天同
   状态逐日累积。现列表/总览读取前按真实状态同步：恢复的
   派生通知自动撤下并同步未读，再次发生重新生成计未读，
   仍生效的刷新动态文案，人工通知永不自动清理，手动下线
   的派生通知同状态持续期间不复活。）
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
check("版本 3.7.7 多处一致", CUR === "3.7.7"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.7<em>.7</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.7.7）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("派生通知同步接线（服务端同步+界面明示）",
  actSrc.includes("状态已恢复的生效派生通知自动撤下")
  && actSrc.includes("ensureAccountDerivedNotices")
  && appSrc.includes("状态恢复后自动下线、不再计未读"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v377-"));
const port = 37700 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_VISITOR_PER_MIN: "1000",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000" },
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
  let admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  let S = { sessionToken: admin };
  const notices = async () => dataOf(await action("listSystemNotices", S));
  const titles = (n) => (n.items ?? []).map((x) => x.title);
  const byTitle = (n, t) => (n.items ?? []).find((x) => x.title === t);
  const setAccountStatus = async (status) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    settings.accountStatus = status;
    return action("saveSettings", { ...S, settings });
  };

  let n = await notices();
  check("基线无派生通知未读 0", n.unreadCount === 0 && n.total === 0,
    JSON.stringify(n));

  /* 人工通知：全程不被自动清理。 */
  const pub = await action("publishSystemNotice", { ...S,
    title: "今晚短时维护377", body: "人工通知不应被自动清理",
    severity: "info", audience: "all", expiresDays: 0 });
  check("发布人工通知", pub.status === 200 && dataOf(pub).id > 0,
    JSON.stringify(pub.body));

  /* 账号到期生成派生通知，恢复后自动下线。 */
  check("保存账号到期", (await setAccountStatus("expired")).status === 200);
  n = await notices();
  const expired1 = byTitle(n, "账号已到期");
  check("账号到期派生通知生成", Boolean(expired1)
    && expired1.kind === "derived" && n.unreadCount === 2 && n.total === 2,
    JSON.stringify(n));
  await action("markSystemNoticesRead", { ...S, ids: [] });
  n = await notices();
  check("全部已读后未读 0", n.unreadCount === 0 && n.total === 2,
    JSON.stringify(n));
  check("保存账号恢复", (await setAccountStatus("trial")).status === 200);
  n = await notices();
  check("账号恢复派生通知自动下线、人工通知保留",
    !byTitle(n, "账号已到期") && Boolean(byTitle(n, "今晚短时维护377"))
    && n.unreadCount === 0 && n.total === 1, JSON.stringify(n));

  /* 再次到期重新生成并重新计未读（新行）。 */
  await setAccountStatus("expired");
  n = await notices();
  const expired2 = byTitle(n, "账号已到期");
  check("再次到期重新生成重新计未读", Boolean(expired2)
    && expired2.id !== expired1.id && expired2.isRead === false
    && n.unreadCount === 1, JSON.stringify(n));

  /* 手动下线：同状态持续期间不复活；恢复后再到期仍认手动下线。 */
  const deact = await action("deactivateSystemNotice",
    { ...S, id: expired2.id });
  check("手动下线派生通知", deact.status === 200, JSON.stringify(deact.body));
  n = await notices();
  check("手动下线后同状态不复活", !byTitle(n, "账号已到期")
    && n.unreadCount === 0 && n.total === 1, JSON.stringify(n));
  await setAccountStatus("trial");
  await notices();
  await setAccountStatus("expired");
  n = await notices();
  check("恢复后再到期仍认手动下线（同日）", !byTitle(n, "账号已到期")
    && n.unreadCount === 0, JSON.stringify(n));
  await setAccountStatus("trial");

  /* 即将到期 → 坐席已满 → 恢复：旧状态通知不残留。 */
  await setAccountStatus("expiring");
  n = await notices();
  check("账号即将到期派生通知", Boolean(byTitle(n, "账号即将到期"))
    && n.unreadCount === 1, JSON.stringify(n));
  await setAccountStatus("seatsFull");
  n = await notices();
  check("转坐席已满旧通知撤下不并存", Boolean(byTitle(n, "坐席已满"))
    && !byTitle(n, "账号即将到期") && n.unreadCount === 1,
    JSON.stringify(n));
  await setAccountStatus("trial");
  n = await notices();
  check("坐席恢复派生通知下线", !byTitle(n, "坐席已满")
    && n.unreadCount === 0 && n.total === 1, JSON.stringify(n));

  /* AI 额度：低余额文案刷新、低↔耗尽转换、补足下线、再耗尽重生。 */
  const grant = await action("grantAiQuotaPack", { ...S,
    packCode: "pack99", paymentRef: "V377-TEST" });
  check("发放 AI 额度包", grant.status === 200
    && dataOf(grant).quota?.balance === 10000, JSON.stringify(grant.body));
  await action("adjustAiQuota", { ...S, delta: -9600, note: "v377 low" });
  n = await notices();
  const low1 = byTitle(n, "AI 额度余额不足");
  check("低额度派生通知正文含余额 400", Boolean(low1)
    && low1.body.includes("400") && n.unreadCount === 1, JSON.stringify(n));
  await action("adjustAiQuota", { ...S, delta: -300, note: "v377 lower" });
  n = await notices();
  const low2 = byTitle(n, "AI 额度余额不足");
  check("低额度余额文案刷新不过期", Boolean(low2) && low2.id === low1.id
    && low2.body.includes("100") && !low2.body.includes("400")
    && n.unreadCount === 1, JSON.stringify(n));
  await action("adjustAiQuota", { ...S, delta: -100, note: "v377 empty" });
  n = await notices();
  check("低余额转耗尽只剩已用完", Boolean(byTitle(n, "AI 额度已用完"))
    && !byTitle(n, "AI 额度余额不足") && n.unreadCount === 1
    && n.total === 2, JSON.stringify(n));
  await action("adjustAiQuota", { ...S, delta: 400, note: "v377 back low" });
  n = await notices();
  check("耗尽补回低余额只剩余额不足", Boolean(byTitle(n, "AI 额度余额不足"))
    && !byTitle(n, "AI 额度已用完") && n.unreadCount === 1,
    JSON.stringify(n));
  await action("adjustAiQuota", { ...S, delta: 9600, note: "v377 restore" });
  n = await notices();
  check("额度补足派生通知下线未读归零、人工保留",
    !byTitle(n, "AI 额度余额不足") && !byTitle(n, "AI 额度已用完")
    && Boolean(byTitle(n, "今晚短时维护377"))
    && n.unreadCount === 0 && n.total === 1, JSON.stringify(n));
  await action("adjustAiQuota", { ...S, delta: -10000, note: "v377 empty2" });
  n = await notices();
  check("再次耗尽重新生成计未读", Boolean(byTitle(n, "AI 额度已用完"))
    && n.unreadCount === 1, JSON.stringify(n));

  /* 重启后口径保留：耗尽通知仍在，补足后总览与未读一致归零。 */
  await stopServer();
  startServer();
  const health2 = await waitHealth();
  check("重启后版本一致", health2?.ok && health2?.version === CUR,
    JSON.stringify(health2));
  admin = await loginAs("admin", "AgentPass456!");
  S = { sessionToken: admin };
  n = await notices();
  check("重启后耗尽通知与人工通知保留", Boolean(byTitle(n, "AI 额度已用完"))
    && Boolean(byTitle(n, "今晚短时维护377")) && n.unreadCount === 1,
    JSON.stringify(n));
  await action("adjustAiQuota", { ...S, delta: 10000, note: "v377 final" });
  const ov = dataOf(await action("getAccountStatusOverview", S));
  n = await notices();
  check("补足后总览正常且未读一致归零", ov.severity === "ok"
    && (ov.hints ?? []).length === 0 && ov.unreadNotices === 0
    && n.unreadCount === 0 && n.total === 1,
    JSON.stringify({ ov, n }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv377 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
