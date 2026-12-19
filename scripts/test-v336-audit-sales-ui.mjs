/* v3.3.6 审计/UI/售卖回归：工单 CSV 导出与整份导回
   （此前对话/话术/知识库/账本/质检都能导出，唯独工单没有
   导出/导入入口，换服务器/备份/迁入旧工单只能拷库或手抄。
   现管理员工单页按当前筛选导出、整份导回记录级解析，
   全字段相同自动跳过、幽灵负责人改未认领、无效行计数）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.3.6 多处一致", CUR === "3.3.6"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.3<em>.6</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.3.6）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("工单 CSV 接线（动作/只读登记/长动作/工单页入口）",
  actSrc.includes("exportTicketsCsv: defineAction")
  && actSrc.includes("importTicketsCsv: defineAction")
  && actSrc.includes("function parseTicketsCsv")
  && read("server/src/runner.ts").includes('"exportTicketsCsv"')
  && read("client/src/sdk-client.ts").includes('"importTicketsCsv"')
  && appSrc.includes("api.exportTicketsCsv")
  && appSrc.includes("api.importTicketsCsv")
  && appSrc.includes("选择工单导入文件"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v336-"));
const port = 33600 + Math.floor(Math.random() * 90);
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
    account: "alice336@example.com", name: "Alice336",
    role: "agent", password: "InitPass456!" });
  check("建坐席 Alice336", dataOf(mkAgent).ok === true, errOf(mkAgent));
  const { token: agent } = await loginAs("alice336@example.com", "InitPass456!");
  check("普通客服登录", Boolean(agent));

  /* 两张真实工单：公式开头标题+多行描述（往返还原）/已解决单 */
  const descA = "第一行,带逗号|竖线\n第二行\"引号\"与\t制表";
  const tA = dataOf(await action("saveTicket", { ...S,
    title: "=公式开头336", description: descA, contact: "13800000336",
    priority: "紧急", status: "处理中" }));
  const tB = dataOf(await action("saveTicket", { ...S,
    title: "已解决单336", description: "处理完毕", contact: "a336@example.com",
    priority: "普通", status: "已解决" }));
  check("建两张工单", Boolean(tA.id && tB.id), JSON.stringify({ tA, tB }));
  const claim = await action("claimTicket",
    { sessionToken: agent, id: tA.id, agentName: "Alice336" });
  check("客服认领工单 A", dataOf(claim).ok === true, errOf(claim));
  await action("loadDemo", S);

  /* 导出：默认不含演示、公式防注入、筛选/搜索同列表口径 */
  const exp = dataOf(await action("exportTicketsCsv", S));
  check("导出默认不含演示工单", exp.count === 2 && exp.truncated === false
    && !exp.csv.includes("演示：客户反馈发货延迟"), JSON.stringify(exp).slice(0, 400));
  check("导出公式开头防注入+多行描述原样",
    exp.csv.includes("\"'=公式开头336\"") && exp.csv.includes("第一行,带逗号|竖线\n第二行"),
    exp.csv.slice(0, 500));
  const expDemo = dataOf(await action("exportTicketsCsv",
    { ...S, includeDemo: true }));
  check("导出含演示开关生效", expDemo.count === 4
    && expDemo.csv.includes("演示：客户反馈发货延迟"), String(expDemo.count));
  const expFilter = dataOf(await action("exportTicketsCsv",
    { ...S, status: "已解决" }));
  check("导出按状态筛选", expFilter.count === 1
    && expFilter.csv.includes("已解决单336")
    && !expFilter.csv.includes("公式开头"), expFilter.csv.slice(0, 300));
  const expSearch = dataOf(await action("exportTicketsCsv",
    { ...S, search: "13800000336" }));
  check("导出按关键词搜索", expSearch.count === 1
    && expSearch.csv.includes("公式开头"), expSearch.csv.slice(0, 300));

  /* 权限：普通客服导出/导入一律拒绝（工单含客户联系方式） */
  const agentExp = await action("exportTicketsCsv", { sessionToken: agent });
  const agentImp = await action("importTicketsCsv",
    { sessionToken: agent, csv: exp.csv });
  check("普通客服导出/导入被拒", Boolean(errOf(agentExp)) && Boolean(errOf(agentImp)),
    `${errOf(agentExp)} / ${errOf(agentImp)}`);

  /* 整份导回同机：全字段相同自动跳过，不重复建单 */
  const reimport = dataOf(await action("importTicketsCsv",
    { ...S, csv: exp.csv }));
  check("整份导回重试全跳过", reimport.imported === 0
    && reimport.skipped === 2 && reimport.invalid === 0,
    JSON.stringify(reimport));

  /* 迁入新单：幽灵负责人改未认领、全角负责人归一、文件内重复
     跳过、无效行计数、已解决记解决时刻、留导入处理记录 */
  const csvIn = "﻿标题,描述,联系方式,优先级,状态,负责人,来源\r\n"
    + "\"迁入单336\",\"=开头描述\n第二行\",13900000336,高,待处理,离职同事336,普通\r\n"
    + "\"迁入单336\",\"=开头描述\n第二行\",13900000336,高,待处理,离职同事336,普通\r\n"
    + "\"全角负责人单336\",\"\",,普通,已解决,ＡＬＩＣＥ３３６,非工作时间留言\r\n"
    + "\"\",\"无标题\",,普通,待处理,,\r\n"
    + "\"坏优先级336\",\"\",,特急,待处理,,\r\n"
    + "\"坏状态336\",\"\",,普通,处理完毕,,\r\n";
  const imp = dataOf(await action("importTicketsCsv", { ...S, csv: csvIn }));
  check("导入计数（新增/重复跳过/无效/幽灵负责人）",
    imp.total === 6 && imp.imported === 2 && imp.skipped === 1
    && imp.invalid === 3 && imp.ownerCleared === 1, JSON.stringify(imp));
  const list = dataOf(await action("listTickets",
    { ...S, search: "336", includeDemo: false }));
  const byTitle = new Map((list.items ?? []).map((t) => [t.title, t]));
  const moved = byTitle.get("迁入单336");
  const fullWidth = byTitle.get("全角负责人单336");
  check("幽灵负责人导入为未认领+描述公式开头还原",
    moved?.owner === "" && moved?.description === "=开头描述\n第二行",
    JSON.stringify(moved));
  check("全角负责人归一到成员写法+来源还原",
    fullWidth?.owner === "Alice336" && fullWidth?.source === "off_hours",
    JSON.stringify(fullWidth));
  check("导入已解决单记解决时刻+导入处理记录",
    Boolean(fullWidth?.slaResolvedAt)
    && (fullWidth?.events ?? []).some((e) => e.detail.includes("CSV 导入")),
    JSON.stringify(fullWidth));

  /* 表头不对/超上限整批拒绝，不落半截 */
  const badHead = await action("importTicketsCsv",
    { ...S, csv: "名字,内容\r\nx,y\r\n" });
  check("表头不对整批拒绝", errOf(badHead).includes("表头不对"), errOf(badHead));
  const bigCsv = "标题\r\n" + Array.from({ length: 5001 },
    (_, i) => `超限单${i}`).join("\r\n");
  const big = await action("importTicketsCsv", { ...S, csv: bigCsv });
  check("超 5000 张整批拒绝明示拆分", errOf(big).includes("5000"), errOf(big));
  const after = dataOf(await action("exportTicketsCsv", S));
  check("拒绝后工单数不变", after.count === 4, String(after.count));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.3.6 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
