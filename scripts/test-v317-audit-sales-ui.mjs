/* v3.1.7 审计/UI/售卖回归：联系方式手机号写法统一（+86/0086/
   分隔符视为同一客户）。登录页未动；微信/QQ/在线支付未配置不变。
   用 bun 运行。 */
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
check("版本 3.1.7 多处一致", CUR === "3.1.7"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.1<em>.7</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("手机号身份口径已改",
  actSrc.includes("function normalizeContactKey")
  && actSrc.includes("function contactKeySql")
  && actSrc.includes("function canonicalCustomerKeySql")
  && appSrc.includes("手机号 +86 与分隔写法视为同一号码"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v317-"));
const port = 31700 + Math.floor(Math.random() * 90);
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

  /* 同一手机号两种写法：聚合为同一客户 */
  const vsA = dataOf(await action("visitorStart", {
    visitorName: "Phone317", contact: "+86 138-0013-1700", channel: "网站",
  }));
  const vsB = dataOf(await action("visitorStart", {
    visitorName: "phone317", contact: "13800131700", channel: "网站",
  }));
  check("两条异写法会话已建", vsA.id > 0 && vsB.id > 0 && vsA.id !== vsB.id,
    JSON.stringify({ vsA, vsB }).slice(0, 300));
  for (const q of ["13800131700", "+86 138-0013-1700", "138-0013-1700"]) {
    const customers = dataOf(await action("listCustomers", { ...S, search: q }));
    const hit = (customers.items ?? [])
      .filter((i) => i.customerKey === "contact:13800131700");
    check(`按写法「${q}」搜到同一客户（2 会话）`,
      hit.length === 1 && hit[0].conversationCount === 2,
      JSON.stringify(customers.items).slice(0, 400));
  }

  /* 画像：旧写法 customerKey + 异写法工单联系方式关联 */
  const ticket = dataOf(await action("saveTicket", { ...S,
    title: "工单317", contact: "138 0013 1700" }));
  const profile = dataOf(await action("getCustomerProfile",
    { ...S, customerKey: "contact:+86 138-0013-1700" }));
  check("画像异写法命中同一客户且关联工单",
    profile.customer?.conversationCount === 2
    && profile.conversations?.length === 2
    && profile.ticketCount >= 1
    && (profile.tickets ?? []).some((t) => t.id === ticket.id),
    JSON.stringify({ c: profile.customer, tc: profile.ticketCount }).slice(0, 400));

  /* 累计对话次数异写法合并 */
  const convB = dataOf(await action("getConversation", { ...S, id: vsB.id }));
  check("累计对话次数异写法合并为 2",
    convB.conversation?.customerConversationCount === 2,
    JSON.stringify(convB.conversation?.customerConversationCount));

  /* 时间线任一写法查全 */
  for (const q of ["+8613800131700", "138-0013-1700", "008613800131700"]) {
    const tl = dataOf(await action("getCustomerTimeline",
      { ...S, customerKey: q }));
    const created = (tl.events ?? [])
      .filter((e) => e.type === "conversation_created").length;
    check(`时间线写法「${q}」查全两条会话`, created === 2,
      JSON.stringify(tl.events).slice(0, 300));
  }

  /* 自定义字段：旧写法标识保存、异写法会话读到同一值 */
  const def = dataOf(await action("saveCustomerFieldDef", { ...S,
    name: "公司317", type: "text", options: [], enabled: true, sortOrder: 0 }));
  check("建客户字段（试用专业版）", def.id > 0, JSON.stringify(def));
  const saved = dataOf(await action("setCustomerFieldValues", { ...S,
    customerKey: "contact:+86 138-0013-1700",
    values: [{ fieldId: def.id, value: "聚众317" }] }));
  check("字段保存归一规范键", saved.customerKey === "contact:13800131700",
    JSON.stringify(saved));
  const readBack = dataOf(await action("getCustomerFieldValues",
    { ...S, conversationId: vsB.id }));
  check("异写法会话读到同一字段值",
    readBack.values?.[String(def.id)] === "聚众317",
    JSON.stringify(readBack.values));

  /* 存量异写法字段值行：兼容读取（最近更新为准）、清空删全部写法 */
  const db = new Database(join(dataDir, "juzhong.db"));
  db.query(`INSERT INTO customer_field_values
    (customer_key, field_id, value, updated_by, updated_at)
    VALUES ('contact:0086 138-0013-1700', ?, '旧值317', '存量', ?)`)
    .run(def.id, Date.now() + 60000);
  const legacy = dataOf(await action("getCustomerFieldValues",
    { ...S, conversationId: vsA.id }));
  check("存量异写法字段值兼容读取",
    legacy.values?.[String(def.id)] === "旧值317",
    JSON.stringify(legacy.values));
  await action("setCustomerFieldValues", { ...S,
    customerKey: "contact:13800131700",
    values: [{ fieldId: def.id, value: "" }] });
  const left = db.query(`SELECT COUNT(*) AS c FROM customer_field_values
    WHERE field_id = ?`).get(def.id);
  const cleared = dataOf(await action("getCustomerFieldValues",
    { ...S, conversationId: vsA.id }));
  check("清空删全部写法不复活",
    Number(left?.c ?? -1) === 0 && !cleared.values?.[String(def.id)],
    JSON.stringify({ left, values: cleared.values }));

  /* 非手机号联系方式不误合并：邮箱连字符、座机分隔仍是不同客户 */
  await action("visitorStart", { visitorName: "Mail317A",
    contact: "a-b317@example.com", channel: "网站" });
  await action("visitorStart", { visitorName: "Mail317B",
    contact: "ab317@example.com", channel: "网站" });
  await action("visitorStart", { visitorName: "Tel317A",
    contact: "010-12343170", channel: "网站" });
  await action("visitorStart", { visitorName: "Tel317B",
    contact: "01012343170", channel: "网站" });
  const mails = dataOf(await action("listCustomers",
    { ...S, search: "example.com" }));
  const tels = dataOf(await action("listCustomers",
    { ...S, search: "010" }));
  check("邮箱/座机异写法不误合并",
    (mails.items ?? []).filter((i) => i.customerKey.includes("317@example")).length === 2
    && (tels.items ?? []).filter((i) => i.customerKey.startsWith("contact:010")).length === 2,
    JSON.stringify({ m: mails.items?.map((i) => i.customerKey),
      t: tels.items?.map((i) => i.customerKey) }));

  /* 按重点字段导出：会员标识大写客户的字段值不再漏（v3.1.7 同修） */
  const orderDef = dataOf(await action("saveCustomerFieldDef", { ...S,
    name: "订单号317", type: "text", options: [], enabled: true, sortOrder: 1 }));
  const vsVip = dataOf(await action("visitorStart", {
    visitorName: "Vip317", contact: "vip317@example.com",
    channel: "网站", memberId: "VIP317",
  }));
  await action("setCustomerFieldValues", { ...S,
    customerKey: "member:VIP317",
    values: [{ fieldId: orderDef.id, value: "ORD317" }] });
  const exported = dataOf(await action("exportConversationsCsv", { ...S,
    keyField: "orderNo", keyword: "VIP317" }));
  check("重点字段导出命中会员标识大写客户",
    exported.count >= 1 && String(exported.csv ?? "").includes("ORD317")
    && String(exported.csv ?? "").includes(String(vsVip.id)),
    JSON.stringify({ count: exported.count }).slice(0, 300));

  /* 黑名单按联系方式：拉黑纯号码后 +86 写法不能绕过 */
  const vsC = dataOf(await action("visitorStart", {
    visitorName: "Block317", contact: "13900131700", channel: "网站",
  }));
  const blocked = dataOf(await action("blockVisitor",
    { ...S, conversationId: vsC.id, reason: "回归317", days: 0 }));
  check("按联系方式拉黑", blocked.ok === true
    && (blocked.keys ?? []).includes("contact:13900131700"),
    JSON.stringify(blocked));
  const bypass = await action("visitorStart", {
    visitorName: "Other317", contact: "+86 139-0013-1700", channel: "网站",
  });
  check("换手机号写法不能绕过黑名单",
    errOf(bypass).includes("无法发起咨询"), errOf(bypass));

  /* 存量黑名单 +86 写法：纯号码仍命中 */
  db.query(`INSERT INTO visitor_blocklist
    (key_type, block_key, display_name, reason, created_by, created_at)
    VALUES ('contact', '+86 137-0013-1700', 'Legacy317', '存量', 'admin', ?)`)
    .run(Date.now());
  db.close();
  const legacyBlock = await action("visitorStart", {
    visitorName: "Legacy317", contact: "13700131700", channel: "网站",
  });
  check("存量黑名单异写法命中",
    errOf(legacyBlock).includes("无法发起咨询"), errOf(legacyBlock));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.1.7 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
