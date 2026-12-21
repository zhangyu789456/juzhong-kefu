// v4.5.7 回归：客户组织（公司）管理（同一家公司的多
// 位联系人归到一个组织，按公司聚合与筛选）。改前实测
// （v4.5.6 本地服务）：管理员调 listCustomerOrganizations/
// saveCustomerOrganization/assignCustomerOrganization/
// deleteCustomerOrganization 均回 400 未知接口，客户行
// 无 organization 字段，listCustomers 传 organizationId
// 被静默忽略（total 不变）；同公司联系人只能靠自定义
// 字段填「公司」文本，写法不一就分裂。现组织只经
// saveCustomerOrganization 维护、归属只经
// assignCustomerOrganization 写入（迁移 0071）。
// 运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync } from "node:fs";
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
check("package.json 版本 4.5.7",
  JSON.parse(read("package.json")).version === "4.5.7");
check("update-core CURRENT_VERSION 4.5.7",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.5.7"'));
const site = read("website/index.html");
check("官网 v4.5.7 与 v4.5<em>.7</em> 且无旧版、含客户组织说明",
  site.includes("v4.5.7") && site.includes("v4.5<em>.7</em>")
  && !site.includes("v4.5.6") && site.includes("客户组织（公司）管理"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.5.7、迁移至 0071",
  readme.includes("当前版本：**v4.5.7**")
  && readme.includes("## v4.5.7 发布说明")
  && readme.includes("0071_customer_organizations.sql")
  && readme.includes("drizzle/0001–0071"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.5.7",
  actions.indexOf('version: "4.5.7"') > 0
  && actions.indexOf('version: "4.5.7"')
    < actions.indexOf('version: "4.5.6"'));
check("AGENTS.md v4.5.7 口径行",
  read("AGENTS.md").includes("（v4.5.7）：客户组织管理唯一口径"));
check("唯一口径接线（四动作+归属映射+擦除连带）",
  actions.includes("listCustomerOrganizations: defineAction")
  && actions.includes("saveCustomerOrganization: defineAction")
  && actions.includes("assignCustomerOrganization: defineAction")
  && actions.includes("deleteCustomerOrganization: defineAction")
  && actions.includes("organizationByCustomer")
  && actions.includes("DELETE FROM customer_organization_members"));
check("迁移 0071 双份一致",
  read("drizzle/0071_customer_organizations.sql")
    === read("migrations/0071_customer_organizations.sql")
  && read("drizzle/0071_customer_organizations.sql")
    .includes("CREATE TABLE IF NOT EXISTS customer_organizations")
  && read("drizzle/0071_customer_organizations.sql")
    .includes("customer_org_members_customer_uq"));
const app = read("client/src/App.tsx");
check("前端组织面板+行内归属选择+画像组织行",
  app.includes("CustomerOrganizationsPanel")
  && app.includes("客户组织（公司）")
  && app.includes("api.assignCustomerOrganization")
  && app.includes("c.organization"));
const runner = read("server/src/runner.ts");
check("审计/只读登记客户组织四动作",
  runner.includes('saveCustomerOrganization: "保存客户组织"')
  && runner.includes('assignCustomerOrganization: "客户组织归属"')
  && runner.includes('"listCustomerOrganizations", // v4.5.7'));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v457-"));
const port = 45700 + Math.floor(Math.random() * 300);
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

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass457!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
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
  check("/health 版本 4.5.7", health?.version === "4.5.7",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs(
    "admin", "TestPass457!", "NewPass457!") };
  await action("createAccount", { ...S, account: "a457@example.com",
    name: "客服甲457", role: "agent", password: "AgentInit457!" });
  const A = { sessionToken: await loginAs(
    "a457@example.com", "AgentInit457!", "AgentPass457!") };

  // 三位客户：张三/李四同公司、王五未归属
  const v1 = dataOf(await action("visitorStart",
    { visitorName: "张三457", contact: "zhangsan457@example.com" }));
  const v2 = dataOf(await action("visitorStart",
    { visitorName: "李四457", contact: "lisi457@example.com" }));
  const v3 = dataOf(await action("visitorStart",
    { visitorName: "王五457", contact: "wangwu457@example.com" }));
  check("三位访客建会话成功", [v1, v2, v3].every((v) => v.id > 0),
    JSON.stringify([v1.id, v2.id, v3.id]));
  const cust0 = dataOf(await action("listCustomers", { ...S, limit: 100 }));
  const keyOf = (name) =>
    cust0.items?.find((i) => i.name === name)?.customerKey;
  check("客户行带 organization 字段且初始未归属",
    cust0.total === 3
    && cust0.items.every((i) => "organization" in i
      && i.organization === null),
    JSON.stringify(cust0.items?.map((i) => i.organization)));

  // 权限：普通客服不能维护/归属，访客无入口
  const agentSave = await action("saveCustomerOrganization",
    { ...A, name: "越权公司457" });
  const agentAssign = await action("assignCustomerOrganization",
    { ...A, customerKey: keyOf("张三457"), organizationId: 1 });
  const visitorList = await action("listCustomerOrganizations",
    { sessionToken: "" });
  check("普通客服维护/归属拒绝、未登录清单拒绝",
    agentSave.status >= 400 && agentAssign.status >= 400
    && visitorList.status >= 400,
    [agentSave, agentAssign, visitorList].map(errOf).join(" | "));

  // 建组织 + 同名异写法拒绝 + 改名
  const org1 = dataOf(await action("saveCustomerOrganization",
    { ...S, name: "华东贸易457有限公司", note: "年框客户457" }));
  const dup = await action("saveCustomerOrganization",
    { ...S, name: "华东贸易４５７有限公司" });
  const org2 = dataOf(await action("saveCustomerOrganization",
    { ...S, name: "北方零售457" }));
  check("建组织成功、全角同名异写法拒绝并点名",
    org1.id > 0 && org2.id > 0 && dup.status >= 400
    && JSON.stringify(dup.body).includes("华东贸易457有限公司"),
    errOf(dup));

  // 归属：两人归入、幂等、迁移、解除、非法客户/组织拒绝
  const as1 = dataOf(await action("assignCustomerOrganization",
    { ...S, customerKey: keyOf("张三457"), organizationId: org1.id }));
  const as2 = dataOf(await action("assignCustomerOrganization",
    { ...S, customerKey: keyOf("李四457"), organizationId: org1.id }));
  const asAgain = dataOf(await action("assignCustomerOrganization",
    { ...S, customerKey: keyOf("张三457"), organizationId: org1.id }));
  check("归入组织成功、重复归入幂等 changed=false",
    as1.changed === true && as2.changed === true
    && asAgain.changed === false
    && asAgain.organization?.id === org1.id,
    JSON.stringify([as1, as2, asAgain]));
  const badAssign = [
    await action("assignCustomerOrganization",
      { ...S, customerKey: "contact:nobody457@example.com",
        organizationId: org1.id }),
    await action("assignCustomerOrganization",
      { ...S, customerKey: keyOf("王五457"), organizationId: 999999 }),
    await action("assignCustomerOrganization",
      { ...S, customerKey: "bogus-key", organizationId: org1.id }),
  ];
  check("不存在客户/组织/伪造标识归属一律拒绝",
    badAssign.every((r) => r.status >= 400),
    badAssign.map(errOf).join(" | "));

  // 清单聚合 + 筛选 + 搜索认组织名 + 画像
  const list1 = dataOf(await action("listCustomerOrganizations", S));
  const row1 = list1.items?.find((o) => o.id === org1.id);
  check("组织清单聚合（2 联系人/2 会话/未归属 1/客户总数 3）",
    row1?.memberCount === 2 && row1?.conversationCount === 2
    && list1.unassignedCount === 1 && list1.customerTotal === 3
    && list1.total === 2,
    JSON.stringify(list1));
  const byOrg = dataOf(await action("listCustomers",
    { ...S, organizationId: org1.id, limit: 100 }));
  const unassigned = dataOf(await action("listCustomers",
    { ...S, organizationId: -1, limit: 100 }));
  const bySearch = dataOf(await action("listCustomers",
    { ...S, search: "华东贸易457", limit: 100 }));
  const ghostOrg = dataOf(await action("listCustomers",
    { ...S, organizationId: 999999, limit: 100 }));
  check("按组织/未归属筛选、搜索认组织名、不存在组织为空",
    byOrg.total === 2 && unassigned.total === 1
    && unassigned.items[0]?.name === "王五457"
    && bySearch.total === 2 && ghostOrg.total === 0,
    JSON.stringify([byOrg.total, unassigned.total,
      bySearch.total, ghostOrg.total]));
  const profile = dataOf(await action("getCustomerProfile",
    { ...A, customerKey: keyOf("张三457") }));
  check("普通客服画像可见所属组织",
    profile.customer?.organization?.id === org1.id,
    JSON.stringify(profile.customer?.organization));
  const agentList = dataOf(await action("listCustomerOrganizations", A));
  check("普通客服只读组织清单",
    agentList.total === 2, JSON.stringify(agentList.total));

  // 迁移归属到 org2 再迁回
  const move = dataOf(await action("assignCustomerOrganization",
    { ...S, customerKey: keyOf("李四457"), organizationId: org2.id }));
  const list2 = dataOf(await action("listCustomerOrganizations", S));
  check("再归入其他组织即迁移（每人至多一个组织）",
    move.changed === true
    && list2.items.find((o) => o.id === org1.id)?.memberCount === 1
    && list2.items.find((o) => o.id === org2.id)?.memberCount === 1,
    JSON.stringify(list2.items?.map((o) => [o.name, o.memberCount])));
  await action("assignCustomerOrganization",
    { ...S, customerKey: keyOf("李四457"), organizationId: org1.id });

  // CSV 往返：导出带组织列、原样导回 unchanged、
  // 未知组织整行 invalid、空组织列解除归属、无列不改
  const exp1 = dataOf(await action("exportCustomersCsv", S));
  check("客户 CSV 导出带客户组织列与归属名",
    exp1.csv?.includes("客户组织")
    && exp1.csv.includes("华东贸易457有限公司"),
    (exp1.csv ?? "").slice(0, 200));
  const impSame = dataOf(await action("importCustomersCsv",
    { ...S, csv: exp1.csv }));
  check("整份原样导回全部 unchanged",
    impSame.unchanged === 3 && impSame.updated === 0
    && impSame.invalid === 0, JSON.stringify(impSame));
  const impUnknown = dataOf(await action("importCustomersCsv",
    { ...S, csv: "客户姓名,联系方式,客户组织\r\n"
      + "王五457,wangwu457@example.com,不存在公司457\r\n" }));
  const afterUnknown = dataOf(await action("listCustomers",
    { ...S, organizationId: -1, limit: 100 }));
  check("未知组织整行 invalid 不自动建组织、不改归属",
    impUnknown.invalid === 1 && impUnknown.updated === 0
    && afterUnknown.total === 1, JSON.stringify(impUnknown));
  const impAssign = dataOf(await action("importCustomersCsv",
    { ...S, csv: "客户姓名,联系方式,客户组织\r\n"
      + "王五457,wangwu457@example.com,北方零售457\r\n" }));
  const impUnassign = dataOf(await action("importCustomersCsv",
    { ...S, csv: "客户姓名,联系方式,客户组织\r\n"
      + "王五457,wangwu457@example.com,\r\n" }));
  const impNoCol = dataOf(await action("importCustomersCsv",
    { ...S, csv: "客户姓名,联系方式\r\n张三457,zhangsan457@example.com\r\n" }));
  const byOrgAfterCsv = dataOf(await action("listCustomers",
    { ...S, organizationId: org1.id, limit: 100 }));
  check("CSV 导回归入/空列解除/无组织列不改归属",
    impAssign.updated === 1 && impUnassign.updated === 1
    && impNoCol.unchanged === 1 && byOrgAfterCsv.total === 2,
    JSON.stringify([impAssign, impUnassign, impNoCol]));

  // 改名组织 + 删除组织只解除归属
  const renamed = dataOf(await action("saveCustomerOrganization",
    { ...S, id: org2.id, name: "北方零售457集团", note: "" }));
  const delOrg2 = dataOf(await action("deleteCustomerOrganization",
    { ...S, id: org2.id }));
  const delGhost = await action("deleteCustomerOrganization",
    { ...S, id: 999999 });
  const custAfterDel = dataOf(await action("listCustomers",
    { ...S, limit: 100 }));
  check("组织改名、删除只解除归属不删客户、删不存在拒绝",
    renamed.name === "北方零售457集团" && delOrg2.ok === true
    && delGhost.status >= 400 && custAfterDel.total === 3,
    JSON.stringify([renamed, delOrg2]) + errOf(delGhost));

  // 擦除连带：预览计数 + 执行后归属行消失、组织保留
  const preview = dataOf(await action("previewCustomerErasure",
    { ...S, customerKey: keyOf("李四457") }));
  const erased = dataOf(await action("eraseCustomerData",
    { ...S, customerKey: keyOf("李四457"), confirmName: "李四457" }));
  const listAfterErase = dataOf(await action(
    "listCustomerOrganizations", S));
  check("擦除预览/执行计组织归属、组织保留成员递减",
    preview.organizationMemberships === 1
    && erased.organizationMemberships === 1
    && listAfterErase.items.find((o) => o.id === org1.id)
      ?.memberCount === 1
    && listAfterErase.customerTotal === 2,
    JSON.stringify([preview.organizationMemberships,
      erased.organizationMemberships, listAfterErase]));

  // 审计：只记编号，不记组织名/备注/客户标识
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "客户组织", limit: 200 }));
  const auditText = JSON.stringify(audit.items ?? []);
  check("组织保存/删除/归属进审计且不含备注客户标识",
    (audit.items ?? []).length >= 3
    && auditText.includes("保存客户组织")
    && auditText.includes("客户组织归属")
    && !auditText.includes("年框客户457")
    && !auditText.includes("zhangsan457"),
    auditText.slice(0, 400));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
