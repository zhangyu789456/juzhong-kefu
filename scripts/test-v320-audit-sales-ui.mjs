/* v3.2.0 审计/UI/售卖回归：全角/半角身份统一（登录标识/客户/
   黑名单/成员坐席/技能组/分类/标签/敏感词/资金凭证/授权域名）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { domainMatches } from "../server/src/licence-core.ts";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const CUR = JSON.parse(read("package.json")).version;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 900)); }
};
/* ASCII 转全角（模拟中文输入法打出全角写法） */
const fw = (s) => s.replace(/[!-~]/g,
  (ch) => String.fromCharCode(ch.charCodeAt(0) + 0xFEE0)).replace(/ /g, "　");
const appSrc = read("client/src/App.tsx");
const actSrc = read("server/src/actions.ts");
check("版本 3.2.0 多处一致", CUR === "3.2.0"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.2<em>.0</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("全角归一口径已改",
  actSrc.includes("function identityKey")
  && actSrc.includes("function foldWidthSql")
  && actSrc.includes("function identityKeySql")
  && appSrc.includes("全角半角不敏感"));
check("授权域名全角/尾点同一身份、www 不合并",
  domainMatches(fw("kefu.example.com"), "kefu.example.com")
  && domainMatches("kefu.example.com", "kefu.example.com.")
  && domainMatches(fw("*.example.com"), "kefu.example.com")
  && !domainMatches("example.com", "www.example.com")
  && !domainMatches("kefu.example.com", "other.example.com"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v320-"));
const port = 32000 + Math.floor(Math.random() * 90);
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

  /* 全角手机号建号 + 半角/全角登录 + 半角重复建号被拒 */
  const mk1 = await action("createAccount", { ...S,
    account: fw("13932000001"), name: "Alice320", role: "agent",
    password: "AgentPass123!" });
  check("全角手机号建号", dataOf(mk1).ok === true, errOf(mk1));
  check("半角手机号登录全角建号账号",
    Boolean(await loginAs("13932000001", "AgentPass123!")));
  check("全角手机号登录",
    Boolean(dataOf(await action("login",
      { account: fw("13932000001"), password: "AgentPass456!" })).sessionToken));
  const dupPhone = await action("createAccount", { ...S,
    account: "13932000001", name: "Bob320", role: "agent",
    password: "AgentPass123!" });
  check("半角重复手机号建号被拒", errOf(dupPhone).includes("已存在"),
    errOf(dupPhone));
  const dupName = await action("createAccount", { ...S,
    account: "13932000002", name: fw("alice320"), role: "agent",
    password: "AgentPass123!" });
  check("全角同名成员建号被拒", errOf(dupName).includes("姓名已被使用"),
    errOf(dupName));

  /* 全角邮箱建号 + 半角邮箱登录 */
  const mk2 = await action("createAccount", { ...S,
    account: fw("Bob320@Example.com"), name: "Bob320", role: "agent",
    password: "AgentPass123!" });
  check("全角邮箱建号", dataOf(mk2).ok === true, errOf(mk2));
  check("半角邮箱登录全角建号账号",
    Boolean(await loginAs("bob320@example.com", "AgentPass123!")));

  /* 资金：付款凭证/订单号换全角不能重复 */
  const grant1 = dataOf(await action("grantAiQuotaPack",
    { ...S, packCode: "pack99", paymentRef: "WX320ABC" }));
  check("额度包首次发放", grant1.quota?.balance === 10000,
    JSON.stringify(grant1.quota));
  const grantDup = await action("grantAiQuotaPack",
    { ...S, packCode: "pack99", paymentRef: fw("wx320abc") });
  check("付款凭证全角重复发放被拒", errOf(grantDup).includes("已入账"),
    errOf(grantDup));
  const tx1 = dataOf(await action("createTransaction", { ...S,
    orderNo: "ORD320A", sellerName: "卖家320", buyerName: "买家320",
    productName: "商品320", amountCents: 10000 }));
  check("订单创建", tx1.transaction?.orderNo === "ORD320A",
    JSON.stringify(tx1));
  const txDup = await action("createTransaction", { ...S,
    orderNo: fw("ord320a"), sellerName: "卖家320", buyerName: "买家320",
    productName: "商品320", amountCents: 10000 });
  check("订单号全角重复建单被拒", errOf(txDup).includes("已存在"),
    errOf(txDup));

  /* 客户聚合：会员标识半角/全角同一客户，画像按全角键可查 */
  const v1 = dataOf(await action("visitorStart",
    { visitorName: "Carol320", memberId: "VIP320" }));
  const v2 = dataOf(await action("visitorStart",
    { visitorName: "Carol320", memberId: fw("vip320") }));
  check("访客会话创建", Boolean(v1.id && v2.id), JSON.stringify([v1, v2]));
  const customers = dataOf(await action("listCustomers", { ...S, limit: 100 }));
  const vip = (customers.items ?? []).filter(
    (c) => c.customerKey === "member:vip320");
  check("全角/半角会员标识聚合为一位客户且两段会话",
    vip.length === 1 && vip[0].conversationCount === 2,
    JSON.stringify(customers.items?.map((c) => [c.customerKey, c.conversationCount])));
  const profile = dataOf(await action("getCustomerProfile",
    { ...S, customerKey: `member:${fw("VIP320")}` }));
  check("按全角会员标识查画像命中两段会话",
    profile.customer?.customerKey === "member:vip320"
    && (profile.conversations ?? []).length === 2,
    JSON.stringify(profile.customer));

  /* 会员等级：半角授等级、全角访客名读同一等级键不分裂 */
  await action("setMemberLevel", { ...S, name: "Carol320", level: 2 });
  await action("setMemberLevel", { ...S, name: fw("carol320"), level: 3 });
  const settings = dataOf(await action("getSettings", S)).settings ?? {};
  const levelKeys = Object.keys(settings.memberLevels ?? {})
    .filter((k) => k.toLowerCase().includes("carol320")
      || k.includes(fw("carol320")));
  check("会员等级全角/半角只留一键且为最新等级",
    levelKeys.length === 1
    && settings.memberLevels[levelKeys[0]] === 3,
    JSON.stringify(settings.memberLevels));

  /* 标签：半角打标、全角筛选命中，chips 不分裂 */
  await action("updateConversation",
    { ...S, id: v1.id, tags: "VIP320,普通" });
  await action("updateConversation",
    { ...S, id: v2.id, tags: fw("vip320") });
  const byFwTag = dataOf(await action("listConversations",
    { ...S, bucket: "all", tag: fw("VIP320"), includeDemo: true }));
  const tagIds = (byFwTag.conversations ?? []).map((c) => c.id);
  check("全角标签筛选命中半角与全角打标会话",
    tagIds.includes(v1.id) && tagIds.includes(v2.id),
    JSON.stringify(tagIds));
  const chipKeys = Object.keys(byFwTag.counts?.tags ?? {})
    .filter((k) => k.toLowerCase() === "vip320" || k === fw("vip320"));
  check("标签 chips 全角/半角合并一枚",
    chipKeys.length === 1
    && byFwTag.counts.tags[chipKeys[0]] === 2,
    JSON.stringify(byFwTag.counts?.tags));

  /* 技能组/分类/敏感词：全角异写法不能并存两份 */
  const g1 = await action("createSkillGroup",
    { ...S, name: "Sales320", description: "", questionTypes: "" });
  check("技能组创建", Boolean(dataOf(g1).item?.id), errOf(g1));
  const gDup = await action("createSkillGroup",
    { ...S, name: fw("sales320"), description: "", questionTypes: "" });
  check("技能组全角重名被拒", errOf(gDup).includes("已存在"), errOf(gDup));
  await action("saveKnowledge", { ...S, question: "问题320甲",
    answer: "答案320甲", category: "Shipping320" });
  await action("saveKnowledge", { ...S, question: "问题320乙",
    answer: "答案320乙", category: fw("shipping320") });
  const kb = dataOf(await action("listKnowledge",
    { ...S, category: fw("SHIPPING320") }));
  check("分类全角筛选命中两条且页签合并",
    (kb.items ?? []).length === 2
    && (kb.categories ?? []).filter((c) =>
      c.toLowerCase() === "shipping320" || c === fw("shipping320")).length === 1,
    JSON.stringify([kb.items?.length, kb.categories]));
  const w1 = await action("saveSensitiveWord",
    { ...S, word: "Refund320", category: "违规" });
  check("敏感词创建", Boolean(dataOf(w1).id), errOf(w1));
  const wDup = await action("saveSensitiveWord",
    { ...S, word: fw("refund320"), category: "违规" });
  check("敏感词全角重复被拒", errOf(wDup).includes("已存在"), errOf(wDup));

  /* 黑名单：拉黑半角会员标识后换全角不能再发起咨询 */
  const blocked = dataOf(await action("blockVisitor",
    { ...S, conversationId: v1.id, reason: "测试320", days: 0 }));
  check("拉黑成功", blocked.ok === true, JSON.stringify(blocked));
  const v3 = await action("visitorStart",
    { visitorName: "Carol320", memberId: fw("VIP320") });
  check("换全角会员标识仍被拦截",
    errOf(v3).includes("无法发起咨询"), errOf(v3));

  /* 存量全角行：订单号/账号存全角仍防重与可登录 */
  const db = new Database(join(dataDir, "juzhong.db"));
  db.query(`UPDATE transactions SET order_no = ? WHERE id = ?`)
    .run(fw("LEGACY320B"), tx1.transaction.id);
  db.query(`UPDATE accounts SET username = ?, phone = ? WHERE username = ?`)
    .run(fw("13932000009"), fw("13932000009"), "13932000001");
  db.close();
  const txLegacyDup = await action("createTransaction", { ...S,
    orderNo: "legacy320b", sellerName: "卖家320", buyerName: "买家320",
    productName: "商品320", amountCents: 5000 });
  check("存量全角订单号防重兼容", errOf(txLegacyDup).includes("已存在"),
    errOf(txLegacyDup));
  check("存量全角账号行半角手机号可登录",
    Boolean(dataOf(await action("login",
      { account: "13932000009", password: "AgentPass456!" })).sessionToken));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.2.0 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
