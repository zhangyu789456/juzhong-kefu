// v4.5.2 回归：开放 API 密钥（CRM/ERP 只读同步工单/
// 会话/统计）。改前实测（v4.5.1 本地服务）：管理员调
// listApiKeys/createApiKey/revokeApiKey 均回 400 未知
// 接口，GET /open-api/v1/tickets 回落单页 HTML 200。
// 现三动作管理密钥、runner 三只读端点按范围下发。
// 运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.5.2",
  JSON.parse(read("package.json")).version === "4.5.2");
check("update-core CURRENT_VERSION 4.5.2",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.5.2"'));
const site = read("website/index.html");
check("官网 v4.5.2 与 v4.5<em>.2</em> 且无旧版、含开放 API 说明",
  site.includes("v4.5.2") && site.includes("v4.5<em>.2</em>")
  && !site.includes("v4.5.1") && site.includes("开放 API 密钥"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.5.2、迁移至 0066",
  readme.includes("当前版本：**v4.5.2**")
  && readme.includes("## v4.5.2 发布说明")
  && readme.includes("0066_api_keys.sql"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.5.2",
  actions.indexOf('version: "4.5.2"') > 0
  && actions.indexOf('version: "4.5.2"')
    < actions.indexOf('version: "4.5.1"'));
check("AGENTS.md v4.5.2 口径行",
  read("AGENTS.md").includes("（v4.5.2）：开放 API 密钥唯一口径"));
check("唯一口径接线（三动作+哈希落库+改名连带）",
  actions.includes("listApiKeys: defineAction")
  && actions.includes("createApiKey: defineAction")
  && actions.includes("revokeApiKey: defineAction")
  && actions.includes("keyHash: await sha256Hex(plain)")
  && actions.includes("schema.apiKeys).set({ createdBy: newName })"));
check("迁移 0066 双份一致",
  read("drizzle/0066_api_keys.sql") === read("migrations/0066_api_keys.sql")
  && read("drizzle/0066_api_keys.sql")
    .includes("CREATE TABLE IF NOT EXISTS api_keys"));
const runner = read("server/src/runner.ts");
check("runner 审计标签/只读登记/开放 API 路由与限流",
  runner.includes('createApiKey: "创建开放 API 密钥"')
  && runner.includes('revokeApiKey: "吊销开放 API 密钥"')
  && runner.includes('"listApiKeys"')
  && runner.includes('path.startsWith("/open-api/")')
  && runner.includes("RATE_LIMIT_OPEN_API_PER_MIN"));
const app = read("client/src/App.tsx");
check("前端开放 API 区+创建/吊销/明文只显示一次接线",
  app.includes("ApiKeysPanel")
  && app.includes("api.createApiKey")
  && app.includes("api.listApiKeys")
  && app.includes("api.revokeApiKey")
  && app.includes("明文只显示这一次")
  && app.includes('label: "开放 API"'));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v452-"));
const port = 45200 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 240);
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword,
      confirmPassword: newPassword });
  }
  return l.sessionToken;
}
const openApi = async (path, key, opts = {}) => {
  const r = await fetch(`${base}${path}`, {
    method: opts.method ?? "GET",
    headers: key ? { "x-api-key": key } : {},
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass452!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_OPEN_API_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) health = await r.json();
    } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.5.2", health?.version === "4.5.2",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs(
    "admin", "TestPass452!", "NewPass452!") };
  await action("createAccount", { ...S,
    account: "a452@example.com", name: "客服甲452",
    role: "agent", password: "AgentInit452!" });
  const A = { sessionToken: await loginAs(
    "a452@example.com", "AgentInit452!", "AgentPass452!") };

  // 权限：普通客服与访客无入口
  const agentList = await action("listApiKeys", { ...A });
  const agentCreate = await action("createApiKey", { ...A,
    name: "客服自建452", scopes: ["tickets:read"], expiresInDays: 90 });
  const agentRevoke = await action("revokeApiKey", { ...A, id: 1 });
  const visitorList = await action("listApiKeys", {});
  check("普通客服/访客不能查看/创建/吊销密钥",
    [agentList, agentCreate, agentRevoke, visitorList]
      .every((r) => r.status >= 400),
    [agentList, agentCreate, agentRevoke, visitorList].map(errOf).join(" | "));

  // 真实数据：工单 + 会话；演示数据隔离
  const ticketId = dataOf(await action("saveTicket", { ...S,
    title: "CRM同步工单452", description: "外部系统应同步到这张单",
    contact: "13800000452", priority: "高" })).id;
  const conv = dataOf(await action("visitorStart",
    { visitorName: "同步访客452", memberId: "M452",
      contact: "13800000453" }));
  await action("loadDemo", { ...S });

  // 创建全范围密钥：明文一次、哈希落库、列表不回明文/哈希
  const created = dataOf(await action("createApiKey", { ...S,
    name: "CRM同步452",
    scopes: ["tickets:read", "conversations:read", "stats:read"],
    expiresInDays: 90 }));
  const plain = created.apiKey ?? "";
  check("管理员创建密钥回明文一次（jzkf_ 前缀）与前缀/范围/到期",
    created.ok === true && plain.startsWith("jzkf_") && plain.length > 40
    && created.key.keyPrefix === plain.slice(0, 13)
    && created.key.scopes.length === 3
    && created.key.status === "active" && Boolean(created.key.expiresAt),
    JSON.stringify(created).slice(0, 300));
  const db = new Database(join(work, "data", "juzhong.db"), { readonly: true });
  const row = db.query("SELECT key_hash, key_prefix FROM api_keys WHERE id = ?")
    .get(created.key.id);
  check("库里只存 SHA-256 哈希与前缀、不存明文",
    row.key_hash === createHash("sha256").update(plain).digest("hex")
    && row.key_hash !== plain && row.key_prefix === plain.slice(0, 13));
  const list = dataOf(await action("listApiKeys", { ...S }));
  const listText = JSON.stringify(list);
  check("密钥清单不回明文与哈希、有效计数正确",
    list.activeTotal === 1 && list.limit === 20
    && !listText.includes(plain) && !listText.includes(row.key_hash),
    listText.slice(0, 300));
  const dupName = await action("createApiKey", { ...S,
    name: "ｃｒｍ同步452", scopes: ["tickets:read"], expiresInDays: 30 });
  check("同名有效密钥拒绝（全角/大小写归一）",
    dupName.status >= 400 && errOf(dupName).includes("同名"),
    errOf(dupName));
  const noScope = await action("createApiKey", { ...S,
    name: "无范围452", scopes: [], expiresInDays: 30 });
  check("空范围创建拒绝", noScope.status >= 400, errOf(noScope));

  // 开放 API 读取：工单/会话/统计，演示不下发、不带正文备注字段
  const tickets = await openApi("/open-api/v1/tickets?limit=500", plain);
  const ticketItem = (tickets.body.items ?? []).find((t) => t.id === ticketId);
  check("工单端点同步真实工单、演示工单不下发",
    tickets.status === 200 && Boolean(ticketItem)
    && ticketItem.title === "CRM同步工单452"
    && !(tickets.body.items ?? []).some((t) => String(t.title).includes("演示")),
    JSON.stringify(tickets.body).slice(0, 300));
  const convs = await openApi("/open-api/v1/conversations?limit=500", plain);
  const convItem = (convs.body.items ?? []).find((c) => c.id === conv.id);
  check("会话端点同步真实会话且不带消息正文/内部备注字段",
    convs.status === 200 && Boolean(convItem)
    && convItem.visitorName === "同步访客452"
    && !("note" in convItem) && !("handoffSummary" in convItem)
    && !("lastMessage" in convItem),
    JSON.stringify(convs.body).slice(0, 300));
  const stats = await openApi("/open-api/v1/stats", plain);
  check("统计端点回计数且演示不计（工单总数认真实单）",
    stats.status === 200 && stats.body.version === "4.5.2"
    && stats.body.tickets.total >= 1
    && stats.body.tickets.open >= 1
    && stats.body.conversations.total >= 1,
    JSON.stringify(stats.body).slice(0, 300));
  const bearer = await fetch(`${base}/open-api/v1/stats`,
    { headers: { authorization: `Bearer ${plain}` } });
  check("Authorization Bearer 头同样可调用", bearer.status === 200);
  const listAfterUse = dataOf(await action("listApiKeys", { ...S }));
  check("成功调用后清单明示最近调用时刻",
    Boolean(listAfterUse.items.find((k) => k.id === created.key.id)?.lastUsedAt));

  // 筛选与参数边界
  const byStatus = await openApi(
    `/open-api/v1/tickets?status=${encodeURIComponent("待处理")}`, plain);
  const badStatus = await openApi("/open-api/v1/tickets?status=nope", plain);
  const badSince = await openApi(
    "/open-api/v1/tickets?updatedSince=not-a-time", plain);
  const futureSince = await openApi(
    `/open-api/v1/tickets?updatedSince=${Date.now() + 86400000}`, plain);
  check("status 筛选生效、非法 status/updatedSince 400、未来增量为空",
    byStatus.status === 200
    && (byStatus.body.items ?? []).every((t) => t.status === "待处理")
    && badStatus.status === 400 && badSince.status === 400
    && futureSince.status === 200 && futureSince.body.total === 0,
    JSON.stringify([byStatus.status, badStatus, badSince, futureSince.body]).slice(0, 300));
  const post = await openApi("/open-api/v1/tickets", plain, { method: "POST" });
  const unknown = await openApi("/open-api/v1/orders", plain);
  check("写方法 405、未知开放路径 404 JSON（不回落单页）",
    post.status === 405 && unknown.status === 404
    && String(unknown.body.error ?? "").includes("开放 API"),
    JSON.stringify([post, unknown]).slice(0, 300));

  // 鉴权失败同文案：缺失/伪造
  const noKey = await openApi("/open-api/v1/tickets", "");
  const fakeKey = await openApi("/open-api/v1/tickets", "jzkf_fake452");
  check("缺失/伪造密钥同文案 401",
    noKey.status === 401 && fakeKey.status === 401
    && noKey.body.error === fakeKey.body.error,
    JSON.stringify([noKey, fakeKey]).slice(0, 200));

  // 范围不足 403：只读工单的密钥不能读会话/统计
  const ticketOnly = dataOf(await action("createApiKey", { ...S,
    name: "仅工单452", scopes: ["tickets:read"], expiresInDays: 30 }));
  const scopeTickets = await openApi("/open-api/v1/tickets", ticketOnly.apiKey);
  const scopeConvs = await openApi("/open-api/v1/conversations", ticketOnly.apiKey);
  const scopeStats = await openApi("/open-api/v1/stats", ticketOnly.apiKey);
  check("范围不足 403、有范围端点照常 200",
    scopeTickets.status === 200 && scopeConvs.status === 403
    && scopeStats.status === 403
    && String(scopeConvs.body.error ?? "").includes("conversations:read"),
    JSON.stringify([scopeTickets.status, scopeConvs, scopeStats]).slice(0, 300));

  // 过期：直改库到期时刻后同文案 401、清单标已过期且不占有效数
  const expiring = dataOf(await action("createApiKey", { ...S,
    name: "将过期452", scopes: ["stats:read"], expiresInDays: 30 }));
  const dbw = new Database(join(work, "data", "juzhong.db"));
  dbw.query("UPDATE api_keys SET expires_at = ? WHERE id = ?")
    .run(Date.now() - 1000, expiring.key.id);
  dbw.close();
  const expiredCall = await openApi("/open-api/v1/stats", expiring.apiKey);
  const listExpired = dataOf(await action("listApiKeys", { ...S }));
  check("已过期密钥 401 同文案、清单标已过期",
    expiredCall.status === 401 && expiredCall.body.error === noKey.body.error
    && listExpired.items.find((k) => k.id === expiring.key.id)?.status === "expired",
    JSON.stringify(expiredCall).slice(0, 200));

  // 吊销：立即失效、重复吊销如实、不存在报错
  const revoked = dataOf(await action("revokeApiKey",
    { ...S, id: ticketOnly.key.id }));
  const afterRevoke = await openApi("/open-api/v1/tickets", ticketOnly.apiKey);
  const revokeAgain = dataOf(await action("revokeApiKey",
    { ...S, id: ticketOnly.key.id }));
  const revokeMissing = await action("revokeApiKey", { ...S, id: 999999 });
  check("吊销后立即 401、重复吊销回 alreadyRevoked、不存在报错",
    revoked.ok === true && revoked.alreadyRevoked === false
    && revoked.key.status === "revoked"
    && afterRevoke.status === 401
    && revokeAgain.alreadyRevoked === true
    && revokeMissing.status >= 400,
    JSON.stringify([revoked, afterRevoke, revokeAgain]).slice(0, 300));

  // 审计：创建/吊销进审计，不记明文与名称
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "开放 API" }));
  const auditText = JSON.stringify(audit);
  check("创建/吊销进审计且不记明文与密钥名称",
    (audit.items ?? []).some((x) => x.action === "createApiKey")
    && (audit.items ?? []).some((x) => x.action === "revokeApiKey")
    && !auditText.includes(plain)
    && !auditText.includes("CRM同步452"),
    auditText.slice(0, 400));
  db.close();
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
