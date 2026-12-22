// v4.8.8 回归：开放 API 调用审计台账。改前实测
// （v4.8.7 本地服务）：建 tickets:read 密钥后成功
// 同步工单、越权调会话回 403、伪造密钥回 401、吊
// 销后再调回 401，listApiKeys 始终只有 lastUsedAt，
// listApiKeyUsage/exportApiKeyUsageCsv 均回 400 未
// 知接口。现落账只经 runner logOpenApiUsage、台账
// 只经 listApiKeyUsage/exportApiKeyUsageCsv。迁移
// 0100。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.8.8",
  JSON.parse(read("package.json")).version === "4.8.8");
check("update-core CURRENT_VERSION 4.8.8",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.8.8"'));
const site = read("website/index.html");
check("官网 v4.8.8 与 v4.8<em>.8</em> 且无旧版、含调用台账功能行",
  site.includes("v4.8.8") && site.includes("v4.8<em>.8</em>")
  && !site.includes("4.8.7") && site.includes("开放 API 调用审计台账"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.8.8、迁移至 0100",
  readme.includes("当前版本：**v4.8.8**")
  && readme.includes("## v4.8.8 发布说明")
  && readme.includes("0100_api_key_usage_logs.sql")
  && readme.includes("`drizzle/0001–0100`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.8.8",
  actions.indexOf('version: "4.8.8"') > 0
  && actions.indexOf('version: "4.8.8"')
    < actions.indexOf('version: "4.8.7"'));
check("AGENTS.md v4.8.8 口径行",
  read("AGENTS.md").includes("（v4.8.8）：开放 API 调用审计台账唯一口径"));
const runner = read("server/src/runner.ts");
check("唯一口径接线（落账/台账/导出/审计/只读登记）",
  runner.includes("logOpenApiUsage")
  && runner.includes("api_key_usage_logs")
  && actions.includes("listApiKeyUsage: defineAction")
  && actions.includes("exportApiKeyUsageCsv: defineAction")
  && runner.includes('exportApiKeyUsageCsv: "导出开放 API 调用台账"')
  && runner.includes('"listApiKeyUsage", "exportApiKeyUsageCsv"'));
check("九类结果与保留口径接线",
  ["success", "invalid_key", "revoked", "expired",
    "scope_denied", "rate_limited", "bad_request",
    "not_found", "method_not_allowed"]
    .every((o) => runner.includes(`"${o}"`)
      && actions.includes(`"${o}"`))
  && runner.includes("180 * 86400000")
  && runner.includes("LIMIT 20000"));
check("迁移 0100 双份同名同内容",
  existsSync(join(root, "drizzle/0100_api_key_usage_logs.sql"))
  && read("drizzle/0100_api_key_usage_logs.sql")
    === read("migrations/0100_api_key_usage_logs.sql")
  && read("drizzle/0100_api_key_usage_logs.sql")
    .includes("api_key_usage_logs"));
const app = read("client/src/App.tsx");
check("前端台账面板/聚合/全部记录入口",
  app.includes("ApiKeyUsageLedger")
  && app.includes("api.listApiKeyUsage")
  && app.includes("api.exportApiKeyUsageCsv")
  && app.includes("usageTotal")
  && app.includes("查看全部调用记录"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v488-"));
const dataDir = join(work, "data");
const port = 48860 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 300);
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword,
      confirmPassword: newPassword });
  }
  return l.sessionToken;
}
const callApi = async (path, key, opts = {}) => {
  const r = await fetch(`${base}${path}`, {
    method: opts.method ?? "GET",
    headers: {
      ...(key ? { "x-api-key": key } : {}),
      "user-agent": opts.ua ?? "repro488-crm/1.0",
    } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit488!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_PER_MIN: "10000",
      RATE_LIMIT_OPEN_API_PER_MIN: "50",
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
  check("/health 版本 4.8.8", health?.version === "4.8.8",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit488!",
    "AdminPass488!") };
  await action("createAccount", { ...S,
    account: "agent488@example.com", name: "客服甲488",
    role: "agent", password: "AgentInit488!" });
  const A1 = { sessionToken: await loginAs("agent488@example.com",
    "AgentInit488!", "AgentPass488!") };

  // 备两张真实工单，下发条数可断言
  for (const title of ["工单甲488", "工单乙488"]) {
    await action("saveTicket", { ...S, title,
      description: "请处理", contact: "c488@example.com",
      priority: "普通", status: "待处理",
      conversationId: null, agentName: "" });
  }
  const k1 = dataOf(await action("createApiKey", { ...S,
    name: "CRM同步488", scopes: ["tickets:read"], expiresInDays: 90 }));
  const k2 = dataOf(await action("createApiKey", { ...S,
    name: "=公式488", scopes: ["stats:read"], expiresInDays: 90 }));
  const k3 = dataOf(await action("createApiKey", { ...S,
    name: "过期密钥488", scopes: ["tickets:read"], expiresInDays: 90 }));
  check("建密钥响应聚合回 0 不冒充历史",
    k1.key?.usageTotal === 0 && k1.key?.usageDenied === 0
    && k1.key?.lastUsageAt === null,
    JSON.stringify(k1.key));

  // A：九类结果逐类真实触发（限流在最后单独刷）
  const okCall = await callApi("/open-api/v1/tickets?limit=1",
    k1.apiKey, { ua: "crm488-sync/2.0" });
  check("工单同步成功下发 1 条",
    okCall.status === 200 && okCall.body.items?.length === 1
    && okCall.body.total === 2, JSON.stringify(okCall).slice(0, 200));
  const badCall = await callApi(
    "/open-api/v1/tickets?status=不存在488", k1.apiKey);
  const scopeCall = await callApi("/open-api/v1/conversations",
    k1.apiKey);
  const bogus = "jzkf_bogus488bogus488bogus488bogus";
  const bogusCall = await callApi("/open-api/v1/tickets", bogus);
  const notFoundCall = await callApi("/open-api/v1/unknown488",
    k1.apiKey);
  const methodCall = await callApi("/open-api/v1/tickets",
    k1.apiKey, { method: "POST" });
  const statsCall = await callApi("/open-api/v1/stats", k2.apiKey);
  // 过期密钥：直改本地测试库到期时刻后真实调用
  const db = new Database(join(dataDir, "juzhong.db"));
  db.query("UPDATE api_keys SET expires_at = ? WHERE id = ?")
    .run(Date.now() - 60000, k3.key.id);
  db.close();
  const expiredCall = await callApi("/open-api/v1/tickets", k3.apiKey);
  check("越权/伪造/路径/方法/过期对外状态不变",
    badCall.status === 400 && scopeCall.status === 403
    && bogusCall.status === 401 && notFoundCall.status === 404
    && methodCall.status === 405 && statsCall.status === 200
    && expiredCall.status === 401
    && expiredCall.body.error === bogusCall.body.error,
    JSON.stringify({ badCall, scopeCall, bogusCall, notFoundCall,
      methodCall, expiredCall }).slice(0, 400));
  check("开放 API 本身不下发台账",
    !JSON.stringify(statsCall.body).includes("apiKeyUsage")
    && !JSON.stringify(okCall.body).includes("usageTotal"));

  // B：清单聚合与台账汇总同口径
  const keys = dataOf(await action("listApiKeys", S));
  const key1Row = (keys.items ?? []).find((k) => k.id === k1.key.id);
  check("密钥清单聚合调用 5/被拒 1/最近尝试",
    key1Row?.usageTotal === 5 && key1Row?.usageDenied === 1
    && Boolean(key1Row?.lastUsageAt)
    && Boolean(key1Row?.lastUsedAt),
    JSON.stringify(key1Row));
  const ledger = dataOf(await action("listApiKeyUsage",
    { ...S, limit: 100 }));
  const outcomes = new Set((ledger.items ?? []).map((i) => i.outcome));
  check("台账 total/汇总/结果集",
    ledger.total === 8 && ledger.summary?.total === 8
    && ledger.summary?.success === 2
    && ledger.summary?.denied === 3
    && ledger.summary?.last24h === 8
    && ["success", "bad_request", "scope_denied", "invalid_key",
      "not_found", "method_not_allowed", "expired"]
      .every((o) => outcomes.has(o)),
    JSON.stringify(ledger.summary) + [...outcomes].join(","));
  const successRow = (ledger.items ?? []).find(
    (i) => i.outcome === "success" && i.apiKeyId === k1.key.id);
  const statsRow = (ledger.items ?? []).find(
    (i) => i.outcome === "success" && i.apiKeyId === k2.key.id);
  const unknownRow = (ledger.items ?? []).find(
    (i) => i.outcome === "invalid_key");
  check("下发条数/IP/客户端/未知密钥不存片段",
    successRow?.itemCount === 1
    && successRow?.userAgent === "crm488-sync/2.0"
    && Boolean(successRow?.ip)
    && statsRow?.itemCount === null
    && unknownRow?.apiKeyId === null
    && unknownRow?.keyName === "" && unknownRow?.keyPrefix === ""
    && !JSON.stringify(ledger).includes(bogus)
    && !JSON.stringify(ledger).includes(k1.apiKey),
    JSON.stringify({ successRow, statsRow, unknownRow }).slice(0, 400));

  // C：筛选与搜索
  const deniedOfK1 = dataOf(await action("listApiKeyUsage",
    { ...S, apiKeyId: k1.key.id, outcome: "denied" }));
  const successOfK1 = dataOf(await action("listApiKeyUsage",
    { ...S, apiKeyId: k1.key.id, outcome: "success" }));
  const byUa = dataOf(await action("listApiKeyUsage",
    { ...S, search: "crm488-sync" }));
  const byName = dataOf(await action("listApiKeyUsage",
    { ...S, search: "CRM同步488" }));
  check("按密钥+结果筛选、汇总不认结果筛选",
    deniedOfK1.total === 1
    && deniedOfK1.items?.[0]?.outcome === "scope_denied"
    && deniedOfK1.summary?.total === 5
    && successOfK1.total === 1
    && byUa.total === 1 && byName.total === 5,
    JSON.stringify({ d: deniedOfK1.total, s: successOfK1.total,
      ua: byUa.total, name: byName.total }));

  // D：权限（普通客服/无令牌无入口）
  const agentList = await action("listApiKeyUsage", A1);
  const agentExport = await action("exportApiKeyUsageCsv", A1);
  const anonList = await action("listApiKeyUsage", {});
  check("普通客服与未登录不能看台账",
    agentList.status !== 200 && agentExport.status !== 200
    && anonList.status !== 200,
    errOf(agentList) + errOf(anonList));

  // E：导出 CSV（公式注入防护/不带明文）+ 审计
  const exp = dataOf(await action("exportApiKeyUsageCsv", S));
  check("台账 CSV 导出条数/表头/公式防护/无明文",
    exp.count === 8 && exp.truncated === false
    && exp.csv.includes("调用编号,密钥名称,密钥前缀")
    && exp.csv.includes("'=公式488")
    && exp.csv.includes("范围不足被拒")
    && exp.csv.includes("已过期密钥仍被调用")
    && !exp.csv.includes(k1.apiKey) && !exp.csv.includes(bogus),
    JSON.stringify(exp).slice(0, 300));
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "exportApiKeyUsageCsv", outcome: "success" }));
  check("台账导出审计留痕且不带密钥明文",
    (audit.items ?? []).length > 0
    && !JSON.stringify(audit.items ?? []).includes(k1.apiKey),
    JSON.stringify(audit.items).slice(0, 300));

  // F：吊销后仍被调用落账、历史保留
  await action("revokeApiKey", { ...S, id: k1.key.id });
  const revokedCall = await callApi("/open-api/v1/tickets", k1.apiKey);
  const revokedLedger = dataOf(await action("listApiKeyUsage",
    { ...S, apiKeyId: k1.key.id, outcome: "revoked" }));
  const keysAfter = dataOf(await action("listApiKeys", S));
  const key1After = (keysAfter.items ?? []).find(
    (k) => k.id === k1.key.id);
  check("吊销后调用对外同 401、台账记 revoked、历史保留",
    revokedCall.status === 401
    && revokedCall.body.error === bogusCall.body.error
    && revokedLedger.total === 1
    && revokedLedger.items?.[0]?.outcomeLabel
      === "已吊销密钥仍被调用"
    && key1After?.usageTotal === 6
    && key1After?.usageDenied === 2
    && key1After?.status === "revoked",
    JSON.stringify(key1After));

  // G：限流被拒同样落账（伪造密钥刷过 IP 桶上限）
  let saw429 = false;
  for (let i = 0; i < 55; i++) {
    const r = await callApi("/open-api/v1/tickets", bogus);
    if (r.status === 429) saw429 = true;
  }
  const rateLedger = dataOf(await action("listApiKeyUsage",
    { ...S, outcome: "rate_limited", limit: 5 }));
  check("限流 429 且台账记 rate_limited",
    saw429 && rateLedger.total > 0
    && rateLedger.items?.[0]?.statusCode === 429,
    JSON.stringify(rateLedger.summary));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
