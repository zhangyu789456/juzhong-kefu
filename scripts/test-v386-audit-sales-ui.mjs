/* v3.8.6 审计/UI/权限回归：普通客服看得见客户会员等级
   （改前实测：管理员授金卡 level=2 后，普通客服 getSettings
   的 memberLevels 脱敏为空表，工作台徽标/档案等级选择/客户页
   选择全按空表算出「普通」；listCustomers 服务端其实已回
   memberLevel=2 前端没用，listConversations/getConversation
   会话行根本无等级字段。客服选银卡以为升级实为降级。
   现只下发当前客户一档：会话行新增 memberLevel（访客模式
   恒 0），前端徽标/档案/客户页认随行等级；普通客服仍拿不到
   全表，管理员原路径不变。）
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
check("版本 3.8.6 多处一致", CUR === "3.8.6"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.8<em>.6</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.8.6）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("会话行下发 memberLevel 字段",
  actSrc.includes("memberLevel: z.number().int().min(0).max(3).default(0)"));
check("访客模式会员等级恒 0 不下发",
  actSrc.includes("visitorMode ? 0 : memberLevelOf(s.memberLevels, row.visitorName)")
  && actSrc.includes("conv.memberLevel = 0;"));
check("普通客服 getSettings 仍不下发等级全表",
  actSrc.includes("memberLevels: {}, avatarOverrides: {},"));
check("前端徽标认随行等级",
  appSrc.includes("level={conv.memberLevel}")
  && appSrc.includes("level={c.memberLevel}")
  && appSrc.includes("level={r.memberLevel}"));
check("前端等级选择认随行等级",
  appSrc.includes("value={conv.memberLevel ?? memberLevelOf(settings, conv.visitorName)}")
  && appSrc.includes("value={r.memberLevel}"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v386-"));
const dataDir = join(work, "data");
const port = 38600 + Math.floor(Math.random() * 40);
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
  const adminLogin = await loginAs("admin", "TestPass123!", "AdminPass456!");
  const admin = adminLogin.sessionToken;
  check("管理员登录", Boolean(admin));
  await action("createAccount", { sessionToken: admin,
    account: "agent386@example.com", name: "客服甲386", role: "agent",
    password: "AgentPass123!" });
  const gold = dataOf(await action("visitorStart",
    { visitorName: "金卡客户386", contact: "13800000386", memberId: "M386" }));
  const plain = dataOf(await action("visitorStart",
    { visitorName: "普通客户386", contact: "13800000387" }));
  check("访客会话建立", Boolean(gold.id && plain.id),
    JSON.stringify({ gold, plain }));
  await action("setMemberLevel",
    { sessionToken: admin, name: "金卡客户386", level: 2 });

  const agentLogin = await loginAs(
    "agent386@example.com", "AgentPass123!", "AgentPass456!");
  const agent = agentLogin.sessionToken;
  check("普通客服登录", Boolean(agent) && agentLogin.user?.role === "agent",
    JSON.stringify(agentLogin.user));
  const agentSettings = dataOf(await action("getSettings",
    { sessionToken: agent })).settings ?? {};
  check("普通客服仍拿不到等级全表",
    Object.keys(agentSettings.memberLevels ?? {}).length === 0,
    JSON.stringify(agentSettings.memberLevels));
  const customers = dataOf(await action("listCustomers",
    { sessionToken: agent, search: "金卡客户386" }));
  check("客户列表服务端等级为金卡",
    customers.items?.[0]?.memberLevel === 2, JSON.stringify(customers.items));
  const convs = dataOf(await action("listConversations",
    { sessionToken: agent }));
  const goldRow = (convs.conversations ?? []).find((c) => c.id === gold.id);
  const plainRow = (convs.conversations ?? []).find((c) => c.id === plain.id);
  check("普通客服会话列表行等级为金卡", goldRow?.memberLevel === 2,
    JSON.stringify(goldRow));
  check("无等级客户会话行等级为普通", plainRow?.memberLevel === 0,
    JSON.stringify(plainRow));
  const detail = dataOf(await action("getConversation",
    { sessionToken: agent, id: gold.id }));
  check("普通客服会话详情等级为金卡",
    detail.conversation?.memberLevel === 2,
    JSON.stringify(detail.conversation));
  const visitorDetail = dataOf(await action("getConversation",
    { id: gold.id, visitorToken: gold.visitorToken }));
  check("访客模式不下发内部等级",
    visitorDetail.conversation?.memberLevel === 0,
    JSON.stringify(visitorDetail.conversation));

  /* 原路径不回退：管理员全表照常、改等级后随行等级同步 */
  const adminSettings = dataOf(await action("getSettings",
    { sessionToken: admin })).settings ?? {};
  check("管理员仍拿等级全表",
    adminSettings.memberLevels?.["金卡客户386"] === 2,
    JSON.stringify(adminSettings.memberLevels));
  await action("setMemberLevel",
    { sessionToken: agent, name: "金卡客户386", level: 3 });
  const convs2 = dataOf(await action("listConversations",
    { sessionToken: agent }));
  check("改等级后会话行同步新等级",
    (convs2.conversations ?? []).find((c) => c.id === gold.id)
      ?.memberLevel === 3,
    JSON.stringify(convs2.conversations));
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`\ntest-v386: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
