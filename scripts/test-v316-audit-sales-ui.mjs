/* v3.1.6 审计/UI/售卖回归：客户身份（会员标识/访客名）大小写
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
check("版本 3.1.6 多处一致", CUR === "3.1.6"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.1<em>.6</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("客户身份口径已改",
  actSrc.includes("function canonicalCustomerKey")
  && actSrc.includes("function memberLevelOf")
  && appSrc.includes("function memberLevelOf")
  && !appSrc.includes("settings.memberLevels["));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v316-"));
const port = 31600 + Math.floor(Math.random() * 90);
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

  /* 会员标识异写法：同一客户聚合为一条 */
  const vsA = dataOf(await action("visitorStart", {
    visitorName: "Alice316", contact: "Alice316@Example.com",
    channel: "网站", memberId: "VIP316",
  }));
  const vsB = dataOf(await action("visitorStart", {
    visitorName: "alice316", contact: "alice316@example.com",
    channel: "网站", memberId: "vip316",
  }));
  check("两条异写法会话已建", vsA.id > 0 && vsB.id > 0 && vsA.id !== vsB.id,
    JSON.stringify({ vsA, vsB }).slice(0, 300));
  const customers = dataOf(await action("listCustomers",
    { ...S, search: "vip316" }));
  const vip = (customers.items ?? [])
    .filter((i) => i.customerKey === "member:vip316");
  check("会员标识异写法聚合为同一客户（2 会话）",
    vip.length === 1 && vip[0].conversationCount === 2,
    JSON.stringify(customers.items).slice(0, 400));

  /* 访客名异写法（无联系方式/会员标识）：同一客户 */
  await action("visitorStart", { visitorName: "Bob316", channel: "网站" });
  await action("visitorStart", { visitorName: "bob316", channel: "网站" });
  const bobs = dataOf(await action("listCustomers",
    { ...S, search: "bob316" }));
  const bob = (bobs.items ?? [])
    .filter((i) => i.customerKey === "name:bob316");
  check("访客名异写法聚合为同一客户（2 会话）",
    bob.length === 1 && bob[0].conversationCount === 2,
    JSON.stringify(bobs.items).slice(0, 400));

  /* 画像：旧写法 customerKey 可定位 */
  const profile = dataOf(await action("getCustomerProfile",
    { ...S, customerKey: "member:VIP316" }));
  check("画像旧写法标识命中同一客户",
    profile.customer?.conversationCount === 2
    && profile.conversations?.length === 2,
    JSON.stringify(profile.customer).slice(0, 300));

  /* 累计对话次数：同名+同联系方式异写法合并计 */
  const convB = dataOf(await action("getConversation",
    { ...S, id: vsB.id }));
  check("累计对话次数异写法合并为 2",
    convB.conversation?.customerConversationCount === 2,
    JSON.stringify(convB.conversation?.customerConversationCount));

  /* 时间线：会员标识/联系方式任一写法查全 */
  const tl1 = dataOf(await action("getCustomerTimeline",
    { ...S, customerKey: "vip316" }));
  const tl2 = dataOf(await action("getCustomerTimeline",
    { ...S, customerKey: "ALICE316@EXAMPLE.COM" }));
  const created = (tl) => (tl.events ?? [])
    .filter((e) => e.type === "conversation_created").length;
  check("时间线异写法查全两条会话",
    created(tl1) === 2 && created(tl2) === 2,
    JSON.stringify({ a: created(tl1), b: created(tl2) }));

  /* 自定义字段：旧写法标识保存、异写法会话读到同一值 */
  const def = dataOf(await action("saveCustomerFieldDef", { ...S,
    name: "公司316", type: "text", options: [], enabled: true,
    sortOrder: 0 }));
  check("建客户字段（试用专业版）", def.id > 0, JSON.stringify(def));
  const saved = dataOf(await action("setCustomerFieldValues", { ...S,
    customerKey: "member:VIP316",
    values: [{ fieldId: def.id, value: "聚众316" }] }));
  check("字段保存归一规范键", saved.customerKey === "member:vip316",
    JSON.stringify(saved));
  const readBack = dataOf(await action("getCustomerFieldValues",
    { ...S, conversationId: vsB.id }));
  check("异写法会话读到同一字段值",
    readBack.values?.[String(def.id)] === "聚众316",
    JSON.stringify(readBack.values));

  /* 存量异写法字段值行：兼容读取（最近更新为准）、清空删全部写法 */
  const db = new Database(join(dataDir, "juzhong.db"));
  db.query(`INSERT INTO customer_field_values
    (customer_key, field_id, value, updated_by, updated_at)
    VALUES ('member:VIP316', ?, '旧值316', '存量', ?)`)
    .run(def.id, Date.now() + 60000);
  const legacy = dataOf(await action("getCustomerFieldValues",
    { ...S, conversationId: vsA.id }));
  check("存量异写法字段值兼容读取",
    legacy.values?.[String(def.id)] === "旧值316",
    JSON.stringify(legacy.values));
  await action("setCustomerFieldValues", { ...S,
    customerKey: "member:vip316",
    values: [{ fieldId: def.id, value: "" }] });
  const left = db.query(`SELECT COUNT(*) AS c FROM customer_field_values
    WHERE lower(customer_key) = 'member:vip316' AND field_id = ?`)
    .get(def.id);
  const cleared = dataOf(await action("getCustomerFieldValues",
    { ...S, conversationId: vsA.id }));
  check("清空删全部写法不复活",
    Number(left?.c ?? -1) === 0 && !cleared.values?.[String(def.id)],
    JSON.stringify({ left, values: cleared.values }));

  /* 会员等级：异写法授级/读级/清级 */
  await action("setMemberLevel", { ...S, name: "Alice316", level: 2 });
  const lv1 = dataOf(await action("listCustomers",
    { ...S, search: "vip316" }));
  check("会员等级异写法回访仍生效",
    lv1.items?.find((i) => i.customerKey === "member:vip316")
      ?.memberLevel === 2,
    JSON.stringify(lv1.items).slice(0, 300));
  await action("setMemberLevel", { ...S, name: "ALICE316", level: 0 });
  const lv2 = dataOf(await action("listCustomers",
    { ...S, search: "vip316" }));
  check("会员等级异写法可清除",
    lv2.items?.find((i) => i.customerKey === "member:vip316")
      ?.memberLevel === 0,
    JSON.stringify(lv2.items).slice(0, 300));

  /* 黑名单按名：拉黑 Carol316 后 carol316 不能绕过 */
  const vsC = dataOf(await action("visitorStart",
    { visitorName: "Carol316", channel: "网站" }));
  const blocked = dataOf(await action("blockVisitor",
    { ...S, conversationId: vsC.id, reason: "回归316", days: 0 }));
  check("按名拉黑 Carol316", blocked.nameOnly === true,
    JSON.stringify(blocked));
  const bypass = await action("visitorStart",
    { visitorName: "carol316", channel: "网站" });
  check("改名异写法不能绕过黑名单",
    errOf(bypass).includes("无法发起咨询"), errOf(bypass));

  /* 存量按名黑名单原始写法：异写法仍命中 */
  db.query(`INSERT INTO visitor_blocklist
    (key_type, block_key, display_name, reason, created_by, created_at)
    VALUES ('name', 'Dave316', 'Dave316', '存量', 'admin', ?)`)
    .run(Date.now());
  db.close();
  const legacyBlock = await action("visitorStart",
    { visitorName: "dave316", channel: "网站" });
  check("存量黑名单异写法命中",
    errOf(legacyBlock).includes("无法发起咨询"), errOf(legacyBlock));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.1.6 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
