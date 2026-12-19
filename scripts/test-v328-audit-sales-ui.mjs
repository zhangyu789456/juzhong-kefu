/* v3.2.8 审计/UI/售卖回归：知识库 CSV 导出与整份导回
   （此前知识库无导出入口、文档导入封顶 50 条不带别名/启停；
   现导出默认不含演示、带图明示，导回记录级解析原样还原
   换行/逗号/竖线/引号/公式开头/别名/启停，同题归一去重、
   默认不覆盖、无效行计数、整批撤销快照含别名/图片）。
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
check("版本 3.2.8 多处一致", CUR === "3.2.8"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.2<em>.8</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.2.8）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("知识库 CSV 往返接线", [
  "exportKnowledgeCsv: defineAction",
  "importKnowledgeCsv: defineAction",
  "function parseKnowledgeCsv",
  "问题,分类,答案,别名问法1,别名问法2,别名问法3,别名问法4,别名问法5,启用状态",
  "imageCount",
].every((x) => actSrc.includes(x))
  && appSrc.includes("api.exportKnowledgeCsv")
  && appSrc.includes("api.importKnowledgeCsv")
  && appSrc.includes("q.data?.grandTotal")
  && read("server/src/runner.ts").includes('"exportKnowledgeCsv"')
  && read("client/src/sdk-client.ts").includes('"importKnowledgeCsv"'));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v328-"));
const port = 32800 + Math.floor(Math.random() * 90);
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
    account: "agent328@example.com", name: "客服乙328", role: "agent",
    password: "InitPass456!" });
  check("建普通坐席", dataOf(mkAgent).ok === true, errOf(mkAgent));
  const { token: agentToken } = await loginAs(
    "agent328@example.com", "InitPass456!");
  const agentExport = await action("exportKnowledgeCsv",
    { sessionToken: agentToken });
  const agentImport = await action("importKnowledgeCsv",
    { sessionToken: agentToken, csv: "问题,分类,答案\n甲,通用,乙" });
  check("普通客服不能导出/导入知识库（仅管理员）",
    Boolean(errOf(agentExport)) && Boolean(errOf(agentImport)),
    `${errOf(agentExport)} / ${errOf(agentImport)}`);

  const answerA = "第一行：1-3 个工作日,原路退回|请留意\n第二行\t含制表与\"引号\"";
  const saveA = dataOf(await action("saveKnowledge", { ...S,
    question: "=退款多久到账？", answer: answerA, category: "Shipping",
    enabled: true, aliases: ["怎么退款", "退款时效"] }));
  const saveB = dataOf(await action("saveKnowledge", { ...S,
    question: "发票怎么开", answer: "在订单页申请电子发票",
    category: "通用", enabled: false, aliases: [] }));
  /* v3.4.0 起附件须为真实上传文件（不存在路径保存拒绝），
     本夹具改走 uploadKnowledgeImage 真上传再挂条目。 */
  const up328 = dataOf(await action("uploadKnowledgeImage", { ...S,
    dataBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
    mimeType: "image/png" }));
  const saveC = dataOf(await action("saveKnowledge", { ...S,
    question: "带图条目328", answer: "看图操作", category: "通用",
    enabled: true, aliases: [],
    imageUrl: up328.imageUrl }));
  check("建三条知识（含公式开头/多行/停用/带图）",
    Boolean(saveA.id && saveB.id && saveC.id),
    JSON.stringify({ saveA, saveB, saveC }));

  const exp = dataOf(await action("exportKnowledgeCsv", { ...S }));
  check("导出整库：3 条、不截断、带图 1 条明示",
    exp.count === 3 && exp.truncated === false && exp.imageCount === 1
    && exp.csv.includes("问题,分类,答案,别名问法1")
    && exp.csv.includes("'=退款多久到账？"),
    JSON.stringify({ count: exp.count, truncated: exp.truncated,
      imageCount: exp.imageCount, head: String(exp.csv).slice(0, 200) }));

  for (const id of [saveA.id, saveB.id, saveC.id]) {
    await action("deleteKnowledge", { ...S, id });
  }
  const empty = dataOf(await action("listKnowledge", { ...S }));
  check("删空后全库为 0", empty.grandTotal === 0, JSON.stringify(empty.grandTotal));

  const imp1 = dataOf(await action("importKnowledgeCsv", { ...S,
    fileName: "juzhong-knowledge.csv", csv: exp.csv, mode: "skip" }));
  check("整份导回：新增 3、跳过 0、无效 0",
    imp1.imported === 3 && imp1.skipped === 0 && imp1.invalid === 0
    && imp1.total === 3, JSON.stringify(imp1));
  const list1 = dataOf(await action("listKnowledge", { ...S }));
  const a1 = list1.items.find((x) => x.question === "=退款多久到账？");
  const b1 = list1.items.find((x) => x.question === "发票怎么开");
  const c1 = list1.items.find((x) => x.question === "带图条目328");
  check("导回原样：多行答案/别名/分类/启停",
    a1?.answer === answerA && a1?.category === "Shipping"
    && JSON.stringify(a1?.aliases) === JSON.stringify(["怎么退款", "退款时效"])
    && a1?.enabled === true && b1?.enabled === false,
    JSON.stringify({ a1, b1 }));
  check("图片附件不进 CSV、导回为空（明示口径）",
    c1?.imageUrl === "", JSON.stringify(c1));
  const filtered = dataOf(await action("listKnowledge",
    { ...S, search: "发票怎么开" }));
  check("计数口径：筛选 total=1、全库 grandTotal=3",
    filtered.total === 1 && filtered.grandTotal === 3,
    JSON.stringify({ total: filtered.total, grandTotal: filtered.grandTotal }));

  const imp2 = dataOf(await action("importKnowledgeCsv", { ...S,
    fileName: "juzhong-knowledge.csv", csv: exp.csv, mode: "skip" }));
  check("整份重试不重复入库存量（相同全跳过）",
    imp2.imported === 0 && imp2.skipped === 3 && imp2.overwritten === 0,
    JSON.stringify(imp2));

  const csv2 = "﻿问题,分类,答案,别名问法1,启用状态\r\n"
    + "\"发票怎么开\",\"通用\",\"改后的开票答案\",\"开票\",\"启用\"\r\n"
    + "\"发票怎么开\",\"通用\",\"文件内第二条不应生效\",\"\",\"启用\"\r\n"
    + "\"无效行328\",\"通用\",\"\",\"\",\"启用\"\r\n"
    + "\"全角同题328\",\"通用\",\"新条目答案\",\"\",\"停用\"\r\n";
  const impSkip = dataOf(await action("importKnowledgeCsv", { ...S,
    fileName: "改.csv", csv: csv2, mode: "skip" }));
  check("默认跳过：重复不覆盖、文件内同题跳过、无效行计数、新条目停用导入",
    impSkip.imported === 1 && impSkip.skipped === 2
    && impSkip.overwritten === 0 && impSkip.invalid === 1,
    JSON.stringify(impSkip));
  const bSkip = dataOf(await action("listKnowledge",
    { ...S, search: "发票怎么开" })).items[0];
  check("跳过模式现有内容不变", bSkip?.answer === "在订单页申请电子发票"
    && bSkip?.enabled === false, JSON.stringify(bSkip));

  const impOver = dataOf(await action("importKnowledgeCsv", { ...S,
    fileName: "改.csv", csv: csv2, mode: "overwrite" }));
  check("覆盖模式：覆盖 1、文件内同题与相同条目跳过、无效 1",
    impOver.overwritten === 1 && impOver.imported === 0
    && impOver.skipped === 2 && impOver.invalid === 1,
    JSON.stringify(impOver));
  const bOver = dataOf(await action("listKnowledge",
    { ...S, search: "发票怎么开" })).items[0];
  check("覆盖生效且取文件首条（别名/启停同步）",
    bOver?.answer === "改后的开票答案" && bOver?.enabled === true
    && JSON.stringify(bOver?.aliases) === JSON.stringify(["开票"]),
    JSON.stringify(bOver));

  const undoOver = dataOf(await action("undoKnowledgeImport",
    { ...S, importId: impOver.importId }));
  const bUndo = dataOf(await action("listKnowledge",
    { ...S, search: "发票怎么开" })).items[0];
  check("整批撤销还原覆盖前内容/别名/启停",
    undoOver.restored === 1 && bUndo?.answer === "在订单页申请电子发票"
    && bUndo?.enabled === false
    && JSON.stringify(bUndo?.aliases) === JSON.stringify([]),
    JSON.stringify({ undoOver, bUndo }));

  const csv3 = "问题,分类,答案,启用状态\n\"撤销别名328\",\"通用\",\"撤销测试答案\",\"启用\"\n";
  const imp3 = dataOf(await action("importKnowledgeCsv", { ...S,
    fileName: "撤销.csv", csv: csv3, mode: "skip" }));
  const d1 = dataOf(await action("listKnowledge",
    { ...S, search: "撤销别名328" })).items[0];
  await action("saveKnowledge", { ...S, id: d1.id,
    question: d1.question, answer: d1.answer, category: d1.category,
    enabled: true, aliases: ["人工加的别名"] });
  const undo3 = dataOf(await action("undoKnowledgeImport",
    { ...S, importId: imp3.importId }));
  const dAfter = dataOf(await action("listKnowledge",
    { ...S, search: "撤销别名328" })).items[0];
  check("导入后人工加别名：整批撤销保留不连带删",
    imp3.imported === 1 && undo3.removed === 0 && undo3.keptEdited === 1
    && JSON.stringify(dAfter?.aliases) === JSON.stringify(["人工加的别名"]),
    JSON.stringify({ imp3, undo3, dAfter }));

  const badHead = await action("importKnowledgeCsv", { ...S,
    csv: "标题,内容\n甲,乙", mode: "skip" });
  check("表头不对整批拒绝", /表头不对/.test(errOf(badHead)), errOf(badHead));
  const many = "问题,分类,答案\n" + Array.from({ length: 5001 },
    (_, i) => `"问题${i}","通用","答案${i}"`).join("\n");
  const beforeMany = dataOf(await action("listKnowledge", { ...S })).grandTotal;
  const tooMany = await action("importKnowledgeCsv", { ...S,
    csv: many, mode: "skip" });
  const afterMany = dataOf(await action("listKnowledge", { ...S })).grandTotal;
  check("超 5000 条整批拒绝明示拆分、不部分导入",
    /上限 5000/.test(errOf(tooMany)) && afterMany === beforeMany,
    `${errOf(tooMany)} before=${beforeMany} after=${afterMany}`);
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.2.8 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
