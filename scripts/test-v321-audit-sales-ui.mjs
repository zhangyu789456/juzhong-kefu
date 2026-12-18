/* v3.2.1 审计/UI/售卖回归：不可见字符/Unicode 空白身份统一
   （零宽/BOM/双向控制/NBSP：登录/客户/黑名单/成员/技能组/分类/
   标签/敏感词命中打码/资金凭证/授权域名）。登录页未动；
   微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
const ZW = "\u200B", BOM = "\uFEFF", NBSP = "\u00A0", RLO = "\u202E", SHY = "\u00AD";
const appSrc = read("client/src/App.tsx");
const actSrc = read("server/src/actions.ts");
check("版本 3.2.1 多处一致", CUR === "3.2.1"
&& read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
&& read("website/index.html").includes(`v${CUR}`)
&& read("website/index.html").includes("v3.2<em>.1</em>")
&& read("README.md").includes(`## v${CUR} 发布说明`)
&& actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
&& appSrc.includes("max-w-[420px]"));
check("不可见字符归一口径已改",
actSrc.includes("INVISIBLE_RE") && actSrc.includes("UNICODE_SPACE_RE")
&& actSrc.includes("TRIM_CHARS_SQL")
&& appSrc.includes("零宽不敏感"));
check("授权域名零宽/BOM 同一身份、www 不合并",
domainMatches(`kefu${ZW}.example.com`, "kefu.example.com")
&& domainMatches("kefu.example.com", `${BOM}kefu.example.com`)
&& domainMatches(`*.${ZW}example.com`, "kefu.example.com")
&& !domainMatches("example.com", "www.example.com")
&& !domainMatches("kefu.example.com", "other.example.com"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v321-"));
const port = 32100 + Math.floor(Math.random() * 90);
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

/* 带零宽手机号建号 + 纯号码/带 BOM 登录 + 纯号码重复建号被拒 */
const mk1 = await action("createAccount", { ...S,
account: `139${ZW}32100001`, name: "Alice321", role: "agent",
password: "AgentPass123!" });
check("带零宽手机号建号", dataOf(mk1).ok === true, errOf(mk1));
check("纯号码登录带零宽建号账号",
Boolean(await loginAs("13932100001", "AgentPass123!")));
check("带 BOM 手机号登录",
Boolean(dataOf(await action("login",
{ account: `${BOM}13932100001`, password: "AgentPass456!" })).sessionToken));
const dupPhone = await action("createAccount", { ...S,
account: "13932100001", name: "Bob321", role: "agent",
password: "AgentPass123!" });
check("纯号码重复建号被拒", errOf(dupPhone).includes("已存在"),
errOf(dupPhone));
const dupName = await action("createAccount", { ...S,
account: "13932100002", name: `Alice${ZW}321`, role: "agent",
password: "AgentPass123!" });
check("带零宽同名成员建号被拒", errOf(dupName).includes("姓名已被使用"),
errOf(dupName));

/* 带零宽邮箱建号 + 纯邮箱登录 */
const mk2 = await action("createAccount", { ...S,
account: `Bob321${ZW}@Example.com`, name: "Bob321", role: "agent",
password: "AgentPass123!" });
check("带零宽邮箱建号", dataOf(mk2).ok === true, errOf(mk2));
check("纯邮箱登录带零宽建号账号",
Boolean(await loginAs("bob321@example.com", "AgentPass123!")));

/* 资金：付款凭证/订单号插零宽或 NBSP 不能重复 */
const grant1 = dataOf(await action("grantAiQuotaPack",
{ ...S, packCode: "pack99", paymentRef: "WX321ABC" }));
check("额度包首次发放", grant1.quota?.balance === 10000,
JSON.stringify(grant1.quota));
const grantDup = await action("grantAiQuotaPack",
{ ...S, packCode: "pack99", paymentRef: `wx321${ZW}abc` });
check("付款凭证插零宽重复发放被拒", errOf(grantDup).includes("已入账"),
errOf(grantDup));
const tx1 = dataOf(await action("createTransaction", { ...S,
orderNo: "ORD321A", sellerName: "卖家321", buyerName: "买家321",
productName: "商品321", amountCents: 10000 }));
check("订单创建", tx1.transaction?.orderNo === "ORD321A",
JSON.stringify(tx1));
const txDup = await action("createTransaction", { ...S,
orderNo: `ord${NBSP}321a`, sellerName: "卖家321", buyerName: "买家321",
productName: "商品321", amountCents: 10000 });
check("订单号带 NBSP 重复建单被拒", errOf(txDup).includes("已存在"),
errOf(txDup));

/* 客户聚合：会员标识纯/带零宽同一客户，画像按带零宽键可查 */
const v1 = dataOf(await action("visitorStart",
{ visitorName: "Carol321", memberId: "VIP321" }));
const v2 = dataOf(await action("visitorStart",
{ visitorName: "Carol321", memberId: `vip${ZW}321` }));
check("访客会话创建", Boolean(v1.id && v2.id), JSON.stringify([v1, v2]));
const customers = dataOf(await action("listCustomers", { ...S, limit: 100 }));
const vip = (customers.items ?? []).filter(
(c) => c.customerKey === "member:vip321");
check("带零宽/纯会员标识聚合为一位客户且两段会话",
vip.length === 1 && vip[0].conversationCount === 2,
JSON.stringify(customers.items?.map((c) => [c.customerKey, c.conversationCount])));
const profile = dataOf(await action("getCustomerProfile",
{ ...S, customerKey: `member:VIP${RLO}321` }));
check("按带双向控制符会员标识查画像命中两段会话",
profile.customer?.customerKey === "member:vip321"
&& (profile.conversations ?? []).length === 2,
JSON.stringify(profile.customer));

/* 会员等级：纯名授等级、带零宽名再授不分裂 */
await action("setMemberLevel", { ...S, name: "Carol321", level: 2 });
await action("setMemberLevel", { ...S, name: `carol${ZW}321`, level: 3 });
const settings = dataOf(await action("getSettings", S)).settings ?? {};
const levelKeys = Object.keys(settings.memberLevels ?? {})
.filter((k) => k.toLowerCase().replaceAll(ZW, "").includes("carol321"));
check("会员等级带零宽/纯只留一键且为最新等级",
levelKeys.length === 1
&& settings.memberLevels[levelKeys[0]] === 3,
JSON.stringify(settings.memberLevels));

/* 标签：纯打标、带零宽筛选命中，chips 不分裂 */
await action("updateConversation",
{ ...S, id: v1.id, tags: "VIP321,普通" });
await action("updateConversation",
{ ...S, id: v2.id, tags: `vip${ZW}321` });
const byZwTag = dataOf(await action("listConversations",
{ ...S, bucket: "all", tag: `VIP${ZW}321`, includeDemo: true }));
const tagIds = (byZwTag.conversations ?? []).map((c) => c.id);
check("带零宽标签筛选命中纯与带零宽打标会话",
tagIds.includes(v1.id) && tagIds.includes(v2.id),
JSON.stringify(tagIds));
const chipKeys = Object.keys(byZwTag.counts?.tags ?? {})
.filter((k) => k.toLowerCase().replaceAll(ZW, "") === "vip321");
check("标签 chips 带零宽/纯合并一枚",
chipKeys.length === 1
&& byZwTag.counts.tags[chipKeys[0]] === 2,
JSON.stringify(byZwTag.counts?.tags));

/* 技能组/分类/敏感词：带零宽异写法不能并存两份 */
const g1 = await action("createSkillGroup",
{ ...S, name: "Sales321", description: "", questionTypes: "" });
check("技能组创建", Boolean(dataOf(g1).item?.id), errOf(g1));
const gDup = await action("createSkillGroup",
{ ...S, name: `sales${ZW}321`, description: "", questionTypes: "" });
check("技能组带零宽重名被拒", errOf(gDup).includes("已存在"), errOf(gDup));
await action("saveKnowledge", { ...S, question: "问题321甲",
answer: "答案321甲", category: "Shipping321" });
await action("saveKnowledge", { ...S, question: "问题321乙",
answer: "答案321乙", category: `shipping${ZW}321` });
const kb = dataOf(await action("listKnowledge",
{ ...S, category: `SHIPPING${ZW}321` }));
check("分类带零宽筛选命中两条且页签合并",
(kb.items ?? []).length === 2
&& (kb.categories ?? []).filter((c) =>
c.toLowerCase().replaceAll(ZW, "") === "shipping321").length === 1,
JSON.stringify([kb.items?.length, kb.categories]));
const w1 = await action("saveSensitiveWord",
{ ...S, word: "Refund321", category: "违规" });
check("敏感词创建", Boolean(dataOf(w1).id), errOf(w1));
const wDup = await action("saveSensitiveWord",
{ ...S, word: `refund${SHY}321`, category: "违规" });
check("敏感词带软连字符重复被拒", errOf(wDup).includes("已存在"), errOf(wDup));

/* 敏感词命中打码：中间插零宽不能绕过，打码位置不错位 */
const cur = dataOf(await action("getSettings", S)).settings;
await action("saveSettings",
{ ...S, settings: { ...cur, sensitiveMode: "mask" } });
const vMask = dataOf(await action("visitorStart",
{ visitorName: "访客321" }));
await action("visitorSend", { conversationId: vMask.id,
visitorToken: vMask.visitorToken,
body: `请私${ZW}下转账给我，谢谢` });
const detail = dataOf(await action("getConversation",
{ id: vMask.id, visitorToken: vMask.visitorToken }));
const bodies = (detail.messages ?? []).map((m) => m.body ?? "");
check("敏感词插零宽仍命中打码且位置不错位",
bodies.some((b) => b === "请***给我，谢谢"),
bodies.join(" | ").slice(0, 300));

/* 黑名单：拉黑纯会员标识后插零宽不能再发起咨询 */
const blocked = dataOf(await action("blockVisitor",
{ ...S, conversationId: v1.id, reason: "测试321", days: 0 }));
check("拉黑成功", blocked.ok === true, JSON.stringify(blocked));
const v3 = await action("visitorStart",
{ visitorName: "Carol321", memberId: `VIP${ZW}321` });
check("插零宽会员标识仍被拦截",
errOf(v3).includes("无法发起咨询"), errOf(v3));

/* 存量带零宽/NBSP 行：订单号/账号存异写法仍防重与可登录 */
const db = new Database(join(dataDir, "juzhong.db"));
db.query("UPDATE transactions SET order_no = ? WHERE id = ?")
.run(`LEGACY${NBSP}321B`, tx1.transaction.id);
db.query("UPDATE accounts SET username = ?, phone = ? WHERE username = ?")
.run(`139${ZW}32100009`, `\t13932100009${NBSP}`, "13932100001");
db.close();
const txLegacyDup = await action("createTransaction", { ...S,
orderNo: "legacy321b", sellerName: "卖家321", buyerName: "买家321",
productName: "商品321", amountCents: 5000 });
check("存量带 NBSP 订单号防重兼容", errOf(txLegacyDup).includes("已存在"),
errOf(txLegacyDup));
check("存量带零宽/制表账号行纯号码可登录",
Boolean(dataOf(await action("login",
{ account: "13932100009", password: "AgentPass456!" })).sessionToken));
} finally {
await stopServer();
rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.2.1 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
