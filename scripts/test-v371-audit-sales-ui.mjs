/* v3.7.1 审计/UI/售卖回归：演示数据不产生真实拦截/等级
   （改前实测：载入演示后在演示会话「张小明」点拉黑回
   ok=true 按名拦截，同名真实访客 visitorStart 被真实
   拦截，清演示后黑名单记录仍在、仍拦；演示会话资料
   区会员等级可直接改，演示授的等级清演示后残留、同
   名真实访客继承。现演示会话拒绝拉黑、禁用等级选择，
   预授未到访客户口径不变，真实拉黑/授等级不变。）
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
check("版本 3.7.1 多处一致", CUR === "3.7.1"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.7<em>.1</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.7.1）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("演示隔离接线（服务端拒绝+前端明示）",
  actSrc.includes("演示会话不能拉黑访客")
  && appSrc.includes("演示会话不能拉黑访客：演示访客不是真实客户")
  && appSrc.includes("演示会话不能设置会员等级"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v371-"));
const port = 37100 + Math.floor(Math.random() * 80);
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
const errOf = (res) => String(res.body.error ?? "");

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  let login = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass123!", newPassword: "AgentPass456!",
      confirmPassword: "AgentPass456!" });
    login = dataOf(await action("login",
      { account: "admin", password: "AgentPass456!" }));
  }
  const admin = login.sessionToken;
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const memberLevels = async () =>
    dataOf(await action("getSettings", S)).settings?.memberLevels ?? {};
  const blocklist = async () =>
    dataOf(await action("listBlocklist", S)).items ?? [];

  /* ---- A 演示会话拉黑拒绝，同名真实访客可咨询 ---- */
  await action("loadDemo", S);
  const convs = dataOf(await action("listConversations",
    { ...S, bucket: "all" })).conversations ?? [];
  const demo = convs.find((c) => c.isDemo && c.visitorName === "张小明");
  check("演示会话已载入", Boolean(demo), JSON.stringify(convs.map((c) => c.visitorName)));
  const blockDemo = await action("blockVisitor",
    { ...S, conversationId: demo.id, reason: "演示误拉黑371", days: 30 });
  check("演示会话拉黑明确拒绝（改前 ok=true 按名拦截）",
    errOf(blockDemo).includes("演示会话不能拉黑"),
    JSON.stringify(blockDemo.body));
  check("拒绝后黑名单无记录", (await blocklist()).length === 0);
  const realSame = await action("visitorStart",
    { visitorName: "张小明", channel: "网站" });
  check("同名真实访客可发起咨询（改前被演示拉黑真实拦截）",
    Boolean(dataOf(realSame).id), JSON.stringify(realSame.body));

  /* ---- B 预授未到访客户口径不变（演示入口前端禁用） ---- */
  const preGrant = await action("setMemberLevel",
    { ...S, name: "未到访客户371", level: 3 });
  check("预授未到访客户仍成功（既有口径，到访后生效）",
    dataOf(preGrant).ok === true
    && (await memberLevels())["未到访客户371"] === 3,
    JSON.stringify(preGrant.body));
  const clearPre = await action("setMemberLevel",
    { ...S, name: "未到访客户371", level: 0 });
  check("清为普通移除预授键",
    dataOf(clearPre).ok === true
    && Object.keys(await memberLevels()).length === 0,
    JSON.stringify(await memberLevels()));

  /* ---- C 真实客户授等级归一写法，清等级同认异写法 ---- */
  const alice = dataOf(await action("visitorStart",
    { visitorName: "Alice371", channel: "网站" }));
  check("真实访客会话建成", Boolean(alice.id));
  const grant = await action("setMemberLevel",
    { ...S, name: "ALICE371", level: 2 });
  check("真实客户异写法授等级成功且键归一现有写法",
    dataOf(grant).ok === true
    && (await memberLevels())["Alice371"] === 2
    && !("ALICE371" in (await memberLevels())),
    JSON.stringify(await memberLevels()));
  const clearAlice = await action("setMemberLevel",
    { ...S, name: "alice371", level: 0 });
  check("异写法清等级生效",
    dataOf(clearAlice).ok === true
    && Object.keys(await memberLevels()).length === 0,
    JSON.stringify(await memberLevels()));

  /* ---- D 真实会话拉黑不变，解除恢复 ---- */
  const blockReal = await action("blockVisitor",
    { ...S, conversationId: alice.id, reason: "真实拉黑371", days: 30 });
  check("真实会话拉黑仍成功", dataOf(blockReal).ok === true,
    JSON.stringify(blockReal.body));
  const blockedStart = await action("visitorStart",
    { visitorName: "Alice371", channel: "网站" });
  check("被拉黑真实访客发起咨询被拦截",
    Boolean(errOf(blockedStart)), JSON.stringify(blockedStart.body));
  const rows = await blocklist();
  check("黑名单有一条真实记录", rows.length === 1, JSON.stringify(rows));
  await action("unblockVisitor", { ...S, id: rows[0].id });
  const afterUnblock = await action("visitorStart",
    { visitorName: "Alice371", channel: "网站" });
  check("解除后可重新咨询", Boolean(dataOf(afterUnblock).id),
    JSON.stringify(afterUnblock.body));

  /* ---- E 清演示后演示名真实访客不继承等级/拦截 ---- */
  await action("clearDemo", S);
  const lina = await action("visitorStart",
    { visitorName: "李娜", channel: "网站" });
  check("清演示后演示名真实访客可咨询", Boolean(dataOf(lina).id),
    JSON.stringify(lina.body));
  check("清演示后无等级键残留（演示入口已禁用、未授等级）",
    Object.keys(await memberLevels()).length === 0,
    JSON.stringify(await memberLevels()));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.7.1 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
