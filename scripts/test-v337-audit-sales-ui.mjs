/* v3.3.7 审计/UI/售卖回归：客户名单 CSV 导出与档案导回
   （此前对话/话术/知识库/工单/账本/质检都能导出，唯独客户
   名单没有导出/导入入口，回访名单/迁 CRM/批量改等级字段
   标签只能逐个手抄手改。现管理员按当前搜索/字段筛选导出，
   改完整份导回只更新已有客户档案）。登录页未动；微信/QQ/
   在线支付未配置不变。用 bun 运行。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
check("版本 3.3.7 多处一致", CUR === "3.3.7"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.3<em>.7</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.3.7）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("客户 CSV 接线（动作/只读登记/长动作/客户页入口/共用筛选）",
  actSrc.includes("exportCustomersCsv: defineAction")
  && actSrc.includes("importCustomersCsv: defineAction")
  && actSrc.includes("function parseCustomersCsv")
  && actSrc.includes("async function filteredCustomers")
  && read("server/src/runner.ts").includes('"exportCustomersCsv"')
  && read("client/src/sdk-client.ts").includes('"importCustomersCsv"')
  && appSrc.includes("api.exportCustomersCsv")
  && appSrc.includes("api.importCustomersCsv")
  && appSrc.includes("选择客户导入文件"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v337-"));
const port = 33700 + Math.floor(Math.random() * 90);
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
  if (!first.sessionToken) return { token: "", user: null };
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    const again = dataOf(await action("login",
      { account, password: "AgentPass456!" }));
    return { token: again.sessionToken ?? "", user: again.user ?? first.user };
  }
  return { token: first.sessionToken, user: first.user };
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const { token: admin } = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  const mkAgent = await action("createAccount", { ...S,
    account: "alice337@example.com", name: "Alice337",
    role: "agent", password: "InitPass456!" });
  check("建坐席 Alice337", dataOf(mkAgent).ok === true, errOf(mkAgent));
  const { token: agent } = await loginAs("alice337@example.com", "InitPass456!");
  check("普通客服登录", Boolean(agent));

  /* 种子：字段定义 + 两位客户（会员标识客户/联系方式客户）
     + 同名两位（重名定位）+ 演示数据隔离 */
  const company = dataOf(await action("saveCustomerFieldDef",
    { ...S, name: "公司337", type: "text" }));
  const grade = dataOf(await action("saveCustomerFieldDef",
    { ...S, name: "客户等级337", type: "select", options: ["A级", "B级"] }));
  check("建客户字段定义", Boolean(company.id && grade.id),
    JSON.stringify({ company, grade }));
  const vA = dataOf(await action("visitorStart", {
    visitorName: "客户甲337", contact: "13800000337",
    memberId: "M-337A", channel: "网站" }));
  const vB = dataOf(await action("visitorStart", {
    visitorName: "客户乙337", contact: "+86 139-0000-0337", channel: "网站" }));
  const vC1 = dataOf(await action("visitorStart", {
    visitorName: "重名337", contact: "13700000337", channel: "网站" }));
  const vC2 = dataOf(await action("visitorStart", {
    visitorName: "重名337", contact: "13600000337", channel: "网站" }));
  check("建四位客户会话", Boolean(vA.id && vB.id && vC1.id && vC2.id),
    JSON.stringify({ vA, vB, vC1, vC2 }));
  await action("updateConversation", { ...S, id: vA.id, tags: "VIP337,老客户" });
  await action("setMemberLevel", { ...S, name: "客户甲337", level: 2 });
  const setFields = await action("setCustomerFieldValues", { ...S,
    conversationId: vA.id,
    values: [{ fieldId: company.id, value: "=公式公司337" },
      { fieldId: grade.id, value: "A级" }] });
  check("填写客户甲字段值", dataOf(setFields).ok === true, errOf(setFields));
  await action("loadDemo", S);

  /* 导出：默认不含演示、字段列、等级名称、公式防注入 */
  const exp = dataOf(await action("exportCustomersCsv", S));
  check("导出四位真实客户不含演示", exp.count === 4 && exp.truncated === false,
    JSON.stringify(exp).slice(0, 400));
  check("导出表头含字段列+等级名称+标签",
    exp.csv.includes("字段:公司337") && exp.csv.includes("字段:客户等级337")
    && exp.csv.includes("金卡") && exp.csv.includes("VIP337"),
    exp.csv.slice(0, 600));
  check("导出公式开头字段值防注入",
    exp.csv.includes("\"'=公式公司337\""), exp.csv.slice(0, 600));
  const expSearch = dataOf(await action("exportCustomersCsv",
    { ...S, search: "13900000337" }));
  check("导出搜索与列表同口径（手机号纯号码命中 +86 写法）",
    expSearch.count === 1 && expSearch.csv.includes("客户乙337"),
    expSearch.csv.slice(0, 300));
  const expField = dataOf(await action("exportCustomersCsv",
    { ...S, fieldId: grade.id, fieldValue: "A级" }));
  check("导出按字段筛选", expField.count === 1
    && expField.csv.includes("客户甲337"), expField.csv.slice(0, 300));

  /* 权限：普通客服导出/导入一律拒绝（名单含联系方式） */
  const agentExp = await action("exportCustomersCsv", { sessionToken: agent });
  const agentImp = await action("importCustomersCsv",
    { sessionToken: agent, csv: exp.csv });
  check("普通客服导出/导入被拒", Boolean(errOf(agentExp)) && Boolean(errOf(agentImp)),
    `${errOf(agentExp)} / ${errOf(agentImp)}`);

  /* 整份原样导回：全部 unchanged，不重复生效 */
  const reimport = dataOf(await action("importCustomersCsv",
    { ...S, csv: exp.csv }));
  check("整份原样导回全无变化",
    reimport.total === 4 && reimport.updated === 0
    && reimport.unchanged === 4 && reimport.notFound === 0
    && reimport.invalid === 0, JSON.stringify(reimport));

  /* 改档案导回：等级/标签追加/字段值更新 + 无对话不建档 +
     重名无法定位 + 无效等级/字段值计数 + 重复行不重复生效 */
  const csvIn = "﻿客户姓名,联系方式,会员标识,会员等级,标签,字段:公司337,字段:客户等级337\r\n"
    + "\"客户甲337\",13800000337,M-337A,钻石卡,\"VIP337、回访337\",\"新公司337\",\"B级\"\r\n"
    + "\"客户甲337\",13800000337,M-337A,钻石卡,\"VIP337、回访337\",\"新公司337\",\"B级\"\r\n"
    + "\"客户乙337\",13900000337,,银卡,\"新标签337\",,\r\n"
    + "\"无对话客户337\",13500000337,,金卡,,,\r\n"
    + "\"重名337\",,,金卡,,,\r\n"
    + "\"坏等级337\",13400000337,,至尊卡,,,\r\n"
    + "\"客户乙337\",13900000337,,, ,\"\",\"S级\"\r\n";
  const imp = dataOf(await action("importCustomersCsv", { ...S, csv: csvIn }));
  check("导入计数（更新/重复行无变化/无对话/重名+无效）",
    imp.total === 7 && imp.updated === 2 && imp.unchanged === 1
    && imp.notFound === 1 && imp.invalid === 3, JSON.stringify(imp));
  const list = dataOf(await action("listCustomers", { ...S, limit: 50 }));
  const byName = new Map((list.items ?? []).map((it) => [it.name, it]));
  const custA = byName.get("客户甲337");
  const custB = byName.get("客户乙337");
  check("客户甲等级/标签追加/字段值已更新",
    custA?.memberLevel === 3
    && custA?.tags?.includes("VIP337") && custA?.tags?.includes("回访337")
    && custA?.fieldValues?.[String(company.id)] === "新公司337"
    && custA?.fieldValues?.[String(grade.id)] === "B级",
    JSON.stringify(custA));
  check("客户乙按纯号码定位 +86 客户并更新等级/标签",
    custB?.memberLevel === 1 && custB?.tags?.includes("新标签337"),
    JSON.stringify(custB));
  check("无对话客户未建假客户", !byName.has("无对话客户337")
    && list.total === 4, JSON.stringify(list.total));

  /* 未知字段列/表头不对/超上限整批拒绝，不落半截 */
  const unknownField = await action("importCustomersCsv", { ...S,
    csv: "客户姓名,字段:不存在337\r\n客户甲337,x\r\n" });
  check("未知字段列整批拒绝指明先建字段",
    errOf(unknownField).includes("未知字段列"), errOf(unknownField));
  const badHead = await action("importCustomersCsv",
    { ...S, csv: "名字,内容\r\nx,y\r\n" });
  check("表头不对整批拒绝", errOf(badHead).includes("表头不对"), errOf(badHead));
  const bigCsv = "客户姓名\r\n" + Array.from({ length: 5001 },
    (_, i) => `超限客户${i}`).join("\r\n");
  const big = await action("importCustomersCsv", { ...S, csv: bigCsv });
  check("超 5000 位整批拒绝明示拆分", errOf(big).includes("5000"), errOf(big));
  const after = dataOf(await action("exportCustomersCsv", S));
  check("拒绝后客户数不变且档案未被改动", after.count === 4
    && after.csv.includes("新公司337"), String(after.count));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.3.7 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
