/* v3.6.9 审计/UI/售卖回归：触发器排序存量自愈
   （改前实测：三条规则 sortOrder 同为 5 模拟旧版本/备份
   恢复/手工迁入的存量脏数据，丙上移、甲下移均回 ok:true，
   列表顺序纹丝不动——只交换相邻两行 sortOrder，重复值
   交换等值假成功，管理员永远卡住。现移动时按当前展示
   顺序全量重排 0..n-1 再交换相邻位。）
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
check("版本 3.6.9 多处一致", CUR === "3.6.9"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.6<em>.9</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.6.9）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("移动全量重排接线（不再只交换相邻 sortOrder）",
  actSrc.includes("存量 sortOrder 重复/跳号时按当前展示顺序全量重排自愈")
  && actSrc.includes("const reordered = [...rows]")
  && !actSrc.includes("sortOrder: other.sortOrder"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v369-"));
const port = 36900 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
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
const loginAs = async (account, password, newPassword) => {
  let r = dataOf(await action("login", { account, password }));
  if (r.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: r.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
    r = dataOf(await action("login", { account, password: newPassword }));
  }
  return r.sessionToken;
};
const dirtySortOrders = async (sql) => {
  await stopServer();
  const db = new Database(join(dataDir, "juzhong.db"));
  db.exec(sql);
  db.close();
  startServer();
  await waitHealth();
  return loginAs("admin", "AgentPass456!", "AgentPass456!");
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  let admin = await loginAs("admin", "TestPass123!", "AgentPass456!");
  check("管理员登录", Boolean(admin));
  let S = { sessionToken: admin };
  const ids = {};
  const mkRule = async (name) => {
    const r = dataOf(await action("createTriggerRule", { ...S, name,
      enabled: true, matchMode: "all", events: ["message_received"],
      conditions: [{ type: "keyword", keywords: [name] }],
      actions: [{ type: "set_priority", priority: "高" }] }));
    ids[name] = r.id;
    return r.id;
  };
  const orderOf = async () => {
    const items = dataOf(await action("listTriggerRules", S)).items ?? [];
    return items.map((x) => `${x.name}:${x.sortOrder}`).join(" ");
  };
  const move = async (name, direction) =>
    action("moveTriggerRule", { ...S, id: ids[name], direction });

  /* ---- A 正常新建与移动不变 ---- */
  await mkRule("规则甲369"); await mkRule("规则乙369"); await mkRule("规则丙369");
  check("新建三条顺序 0/1/2",
    await orderOf() === "规则甲369:0 规则乙369:1 规则丙369:2",
    await orderOf());
  await move("规则乙369", "down");
  check("正常下移交换相邻", await orderOf() === "规则甲369:0 规则丙369:1 规则乙369:2",
    await orderOf());
  await move("规则乙369", "up");
  check("正常上移交换相邻", await orderOf() === "规则甲369:0 规则乙369:1 规则丙369:2",
    await orderOf());

  /* ---- B 存量重复 sortOrder：改前假成功卡住，现自愈 ---- */
  admin = await dirtySortOrders("UPDATE trigger_rules SET sort_order=5");
  S = { sessionToken: admin };
  check("脏数据三条同为 5 按 id 展示",
    await orderOf() === "规则甲369:5 规则乙369:5 规则丙369:5",
    await orderOf());
  const mv1 = await move("规则丙369", "up");
  check("重复值丙上移真生效并重排（改前回 ok 顺序不变）",
    dataOf(mv1).ok === true
    && await orderOf() === "规则甲369:0 规则丙369:1 规则乙369:2",
    `${JSON.stringify(mv1.body)} ${await orderOf()}`);
  await move("规则甲369", "down");
  check("自愈后甲下移继续生效",
    await orderOf() === "规则丙369:0 规则甲369:1 规则乙369:2",
    await orderOf());
  await move("规则丙369", "up");
  check("首位上移顺序不变不报错",
    await orderOf() === "规则丙369:0 规则甲369:1 规则乙369:2",
    await orderOf());

  /* ---- C 混合重复/跳号/负数：按展示顺序重排再交换 ---- */
  admin = await dirtySortOrders(
    "UPDATE trigger_rules SET sort_order=CASE name "
    + "WHEN '规则乙369' THEN -2 ELSE 7 END");
  S = { sessionToken: admin };
  check("混合脏数据按 sortOrder,id 展示（乙,甲,丙）",
    await orderOf() === "规则乙369:-2 规则甲369:7 规则丙369:7",
    await orderOf());
  await move("规则甲369", "down");
  check("混合脏数据甲下移真生效并归一 0/1/2",
    await orderOf() === "规则乙369:0 规则丙369:1 规则甲369:2",
    await orderOf());

  /* ---- D 新建追加与删除留洞 ---- */
  await mkRule("规则丁369");
  check("自愈后新建追加末尾 max+1",
    await orderOf() === "规则乙369:0 规则丙369:1 规则甲369:2 规则丁369:3",
    await orderOf());
  await action("deleteTriggerRule", { ...S, id: ids["规则丙369"] });
  await move("规则丁369", "up");
  check("删除留洞后移动归一连续序号",
    await orderOf() === "规则乙369:0 规则丁369:1 规则甲369:2",
    await orderOf());

  /* ---- E 权限与不存在拒绝、顺序不变 ---- */
  await action("createAccount", { ...S, account: "agent369@example.com",
    name: "客服369", role: "agent", password: "AgentPass789!" });
  const agent = await loginAs("agent369@example.com",
    "AgentPass789!", "AgentPass000!");
  const denied = await action("moveTriggerRule",
    { sessionToken: agent, id: ids["规则甲369"], direction: "up" });
  check("普通客服移动拒绝且顺序不变",
    errOf(denied).length > 0
    && await orderOf() === "规则乙369:0 规则丁369:1 规则甲369:2",
    JSON.stringify(denied.body));
  const missing = await action("moveTriggerRule",
    { ...S, id: 999999, direction: "up" });
  check("不存在规则移动明确报错",
    errOf(missing).includes("不存在"), JSON.stringify(missing.body));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.6.9: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
