/* v3.1.5 审计/UI/售卖回归：成员/坐席姓名与技能组引用大小写
   身份统一。登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.1.5 多处一致", CUR === "3.1.5"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.1<em>.5</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("命名身份口径已改",
  actSrc.includes("async function accountNameTaken")
  && actSrc.includes("async function canonicalSkillGroup")
  && actSrc.includes("async function canonicalAgentName")
  && actSrc.includes("seatNameVariant"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v315-"));
const port = 31500 + Math.floor(Math.random() * 90);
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

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  /* 成员姓名：大小写变体不可重复建，纯改自身写法放行 */
  const created = await action("createAccount", { ...S,
    account: "13800000315", name: "Alice315", role: "agent",
    password: "AgentPass315!" });
  check("建成员 Alice315", !errOf(created), errOf(created));
  const dup = await action("createAccount", { ...S,
    account: "13800000316", name: "alice315", role: "agent",
    password: "AgentPass315!" });
  check("成员姓名大小写变体重复建被拒",
    errOf(dup).includes("姓名已被使用"), errOf(dup));
  const accs = dataOf(await action("listAccounts",
    { ...S, search: "alice315" }));
  const alice = (accs.items ?? accs.accounts ?? [])
    .find((a) => a.name === "Alice315");
  check("成员列表可定位 Alice315", Boolean(alice?.id),
    JSON.stringify(accs).slice(0, 300));
  const renamed = await action("updateAccount", { ...S, id: alice?.id,
    name: "ALICE315", role: "agent", phone: "13800000315", email: "" });
  check("纯改自身姓名大小写放行", !errOf(renamed), errOf(renamed));

  /* 技能组成员：异写法添加归一已有写法，重复添加被拒 */
  const g = dataOf(await action("createSkillGroup",
    { ...S, name: "Sales315", description: "", questionTypes: "" }));
  check("建技能组 Sales315", g.item?.id > 0, JSON.stringify(g));
  const added = dataOf(await action("addGroupMember",
    { ...S, groupId: g.item?.id, agentName: "alice315" }));
  check("组成员异写法归一为 ALICE315",
    (added.item?.members ?? []).includes("ALICE315"),
    JSON.stringify(added.item?.members));
  const dupMember = await action("addGroupMember",
    { ...S, groupId: g.item?.id, agentName: "ALICE315" });
  check("组成员重复添加被拒", errOf(dupMember).includes("已在"),
    errOf(dupMember));

  /* 转接引用组名异写法：命中并归一落库 */
  const vs = dataOf(await action("visitorStart",
    { visitorName: "访客315", channel: "网站" }));
  const transfer = await action("transferConversation", { ...S,
    conversationId: vs.id, toGroup: "sales315", toAgent: "",
    reason: "大小写引用315" });
  check("转接 sales315 命中 Sales315 并归一",
    dataOf(transfer).record?.toGroup === "Sales315",
    JSON.stringify(transfer.body).slice(0, 300));

  /* 触发器保存校验：组/客服异写法不误报不存在 */
  const rule = await action("createTriggerRule", { ...S,
    name: "引用大小写315", enabled: false, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["315"] }],
    actions: [{ type: "assign_group", group: "SALES315" },
      { type: "assign_agent", agent: "alice315" }],
  });
  check("触发器异写法引用保存放行", dataOf(rule).id > 0,
    JSON.stringify(rule.body).slice(0, 300));

  /* 设置页坐席名单重名（大小写不敏感）保存被拦 */
  const settings = dataOf(await action("getSettings", S)).settings;
  const dupSeat = await action("saveSettings", { ...S, settings: {
    ...settings,
    agents: [...settings.agents, { name: "alice315", group: "",
      online: false, account: "", presence: "offline",
      enabled: true, capacity: 5 }],
  } });
  check("坐席名单重名保存被拦", errOf(dupSeat).includes("重复"),
    errOf(dupSeat));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.1.5 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
