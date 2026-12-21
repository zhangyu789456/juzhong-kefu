// v4.3.3 回归：操作审计日志（敏感操作成功失败都留痕）。
// 改前实测（v4.3.2 本地服务）：管理员导出客户名单并删除
// 一条知识后成员操作记录仍 0 条，listAuditLogs 400 未知
// 接口——改设置/删知识/导出/授权无从追查，越权无记录。
// 现 runner 分发层敏感清单统一落 audit_logs，仅管理员查/导出。
// 运行前先 build。
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.3.3", JSON.parse(read("package.json")).version === "4.3.3");
check("update-core CURRENT_VERSION 4.3.3",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.3.3"'));
const site = read("website/index.html");
check("官网 v4.3.3 与 v4.3<em>.3</em> 且无旧版",
  site.includes("v4.3.3") && site.includes("v4.3<em>.3</em>")
  && !site.includes("v4.3.2"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.3.3、迁移至 0054",
  readme.includes("当前版本：**v4.3.3**")
  && readme.includes("## v4.3.3 发布说明")
  && readme.includes("迁移 0054_audit_logs.sql"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.3.3",
  actions.indexOf('version: "4.3.3"') > 0
  && actions.indexOf('version: "4.3.3"') < actions.indexOf('version: "4.3.2"'));
check("AGENTS.md v4.3.3 口径行",
  read("AGENTS.md").includes("（v4.3.3）：操作审计日志唯一口径"));
check("服务端审计查询/导出动作（仅管理员）",
  actions.includes("listAuditLogs: defineAction")
  && actions.includes("exportAuditLogsCsv: defineAction"));
const runner = read("server/src/runner.ts");
check("runner 敏感清单+统一落库+只读登记+365天清理",
  runner.includes("AUDIT_LABELS")
  && runner.includes("recordAuditLog")
  && runner.includes('"listAuditLogs", "exportAuditLogsCsv"')
  && runner.includes("365 * 86400000"));
check("审计不读正文/密码/密钥字段（白名单编号与计数）",
  runner.includes("AUDIT_TARGET_NUM_FIELDS")
  && runner.includes("AUDIT_DETAIL_NUM_FIELDS")
  && !runner.includes("args?.body") && !runner.includes("args?.password"));
check("sdk-client 审计导出长动作登记",
  read("client/src/sdk-client.ts").includes('"exportAuditLogsCsv"'));
check("迁移 0054 双份一致且含 audit_logs",
  existsSync(join(root, "drizzle/0054_audit_logs.sql"))
  && read("drizzle/0054_audit_logs.sql")
    === read("migrations/0054_audit_logs.sql")
  && read("drizzle/0054_audit_logs.sql").includes("CREATE TABLE IF NOT EXISTS audit_logs"));
check("schema auditLogs",
  read("server/src/schema.ts").includes("export const auditLogs"));
const app = read("client/src/App.tsx");
check("前端操作审计日志面板与导出",
  app.includes("操作审计日志") && app.includes("导出审计 CSV")
  && app.includes("只看失败"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v433-"));
const port = 44133 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => r.body.error ?? "";
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
  }
  return l.sessionToken;
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass433!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.3.3", health?.version === "4.3.3", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass433!", "NewPass433!");
  const S = { sessionToken: admin };

  // A：敏感成功操作留痕（导出客户、保存+删除知识）
  const exp = await action("exportCustomersCsv", S);
  check("管理员导出客户名单成功", exp.status === 200);
  const k = dataOf(await action("saveKnowledge", { ...S,
    question: "审计问题433", answer: "审计答案433" }));
  const del = await action("deleteKnowledge", { ...S, id: k.id });
  check("保存并删除知识成功", k.id > 0 && del.status === 200);

  // B：敏感失败留痕且不回显密钥（迁移包夹带密钥）
  const leak = JSON.stringify({
    format: "juzhong-kefu-settings-bundle", bundleVersion: 1,
    settings: { brandName: "不该生效433", wechatAppSecret: "LEAK433SECRET" },
  });
  const leakR = await action("importSettingsBundle", { ...S, content: leak });
  check("夹带密钥导入被拒", leakR.status !== 200);

  // C：普通动作不进审计（访客建会话/发消息、列表读取）
  const v = dataOf(await action("visitorStart",
    { visitorName: "审计访客433", memberId: "M433" }));
  await action("visitorSend", { conversationId: v.id,
    visitorToken: v.visitorToken, body: "普通消息433不该进审计" });
  await action("listConversations", S);

  // D：普通客服越权导出被拒且留痕；无权看审计
  await action("createAccount", { ...S, account: "agent433@example.com",
    name: "客服433", role: "agent", password: "AgentInit433!" });
  const agent = await loginAs("agent433@example.com", "AgentInit433!",
    "AgentPass433!");
  const A = { sessionToken: agent };
  const steal = await action("exportCustomersCsv", A);
  check("普通客服导出客户名单被拒", steal.status !== 200, errOf(steal));
  const agentAudit = await action("listAuditLogs", A);
  check("普通客服不能看审计日志", agentAudit.status !== 200);
  const anonAudit = await action("listAuditLogs", { sessionToken: "" });
  check("未登录不能看审计日志", anonAudit.status !== 200);
  const badLogin = await action("login",
    { account: "admin", password: "WrongPass433!" });
  check("错误密码登录被拒（ok:false 正常返回）",
    dataOf(badLogin).ok === false && !dataOf(badLogin).sessionToken);

  // E：管理员查询审计（全量/成功/失败/关键词）
  const all = dataOf(await action("listAuditLogs", { ...S, search: "", outcome: "all" }));
  const byAction = (name, outcome) => all.items.filter(
    (i) => i.action === name && (!outcome || i.outcome === outcome));
  check("审计含登录成功（操作人管理员）",
    byAction("login", "success").some((i) => i.actorRole === "admin"),
    JSON.stringify(all.items.slice(0, 3)));
  check("审计含导出客户成功且带 IP 与计数详情",
    byAction("exportCustomersCsv", "success").some(
      (i) => i.ip === "127.0.0.1" && i.detail.includes("count=")),
    JSON.stringify(byAction("exportCustomersCsv")));
  check("审计含删除知识成功且对象编号正确",
    byAction("deleteKnowledge", "success").some(
      (i) => i.target.includes(`id=#${k.id}`) && i.actionLabel === "删除知识条目"));
  check("审计含夹带密钥导入失败且不含密钥明文",
    byAction("importSettingsBundle", "failure").length >= 1
    && !JSON.stringify(all).includes("LEAK433SECRET"));
  check("审计含普通客服越权导出失败",
    byAction("exportCustomersCsv", "failure").some(
      (i) => i.actorName === "客服433" && i.actorRole === "agent"),
    JSON.stringify(byAction("exportCustomersCsv", "failure")));
  check("审计含错误密码登录失败",
    byAction("login", "failure").some((i) => i.target.includes("account=admin")));
  check("普通动作不进审计（visitorSend/listConversations/visitorStart）",
    byAction("visitorSend").length === 0
    && byAction("listConversations").length === 0
    && byAction("visitorStart").length === 0);
  check("审计不含密码/会话令牌/消息正文",
    !JSON.stringify(all).includes("NewPass433!")
    && !JSON.stringify(all).includes("AgentPass433!")
    && !JSON.stringify(all).includes(admin)
    && !JSON.stringify(all).includes("普通消息433不该进审计"));
  const fails = dataOf(await action("listAuditLogs",
    { ...S, search: "", outcome: "failure" }));
  check("失败筛选只回失败",
    fails.items.length >= 3
    && fails.items.every((i) => i.outcome === "failure"));
  const kw = dataOf(await action("listAuditLogs",
    { ...S, search: "删除知识", outcome: "all" }));
  check("关键词筛选命中删除知识",
    kw.items.length >= 1
    && kw.items.every((i) => i.actionLabel.includes("删除知识")));

  // F：导出审计 CSV（本身也留痕，下一次查询可见）
  const csvR = dataOf(await action("exportAuditLogsCsv",
    { ...S, search: "", outcome: "all" }));
  check("导出审计 CSV 含表头与删除知识行、不含密钥",
    csvR.csv.includes("操作人") && csvR.csv.includes("删除知识条目")
    && csvR.count >= 5 && !csvR.csv.includes("LEAK433SECRET")
    && !csvR.csv.includes("NewPass433!"));
  const after = dataOf(await action("listAuditLogs",
    { ...S, search: "导出审计", outcome: "all" }));
  check("导出审计本身留痕",
    after.items.some((i) => i.action === "exportAuditLogsCsv"
      && i.outcome === "success"));
  const agentCsv = await action("exportAuditLogsCsv", A);
  check("普通客服不能导出审计", agentCsv.status !== 200);
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
