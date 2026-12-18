/* v3.2.3 审计/UI/售卖回归：话术导入导出往返一致性
   （带表头 CSV 记录级解析：多行/竖线/制表/逗号/引号原样保留、
   防公式注入单引号导回还原、解析不封顶 200 条、整份导出分批
   导回且去重认得出）。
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
check("版本 3.2.3 多处一致", CUR === "3.2.3"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.2<em>.3</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("前端分批导入且不再静默截断",
  appSrc.includes("items.slice(i, i + 200)")
  && appSrc.includes("已处理 ${added + skipped} 条后失败")
  && appSrc.includes("file.size > 8 * 1024 * 1024")
  && !appSrc.includes("text.slice(0, 200000)")
  && !appSrc.includes("if (out.length >= 200) break"));

/* 抽前端 parsePhraseImport 原文转译后实跑（测的是交付代码本身，
   不是测试里复刻的解析器）。 */
const fnStart = appSrc.indexOf("function parsePhraseImport");
const fnEnd = appSrc.indexOf("function downloadCsvFile");
const fnJs = new Bun.Transpiler({ loader: "ts" })
  .transformSync(appSrc.slice(fnStart, fnEnd));
const parsePhraseImport = new Function(`${fnJs}; return parsePhraseImport;`)();

const trickyCsv = "\uFEFF标题,分类,范围,内容\r\n"
  + "\"'=多行话术\",\"'@售后\",团队话术,"
  + "\"第一行\n第二行|含竖线\t含制表,含逗号\"\"含引号\"\"\n第三行\"\r\n"
  + "\"'+加急\",\"通用\",个人话术,\"'-减免说明\"\r\n"
  + "\r\n"
  + "\"普通话术\",\"通用\",团队话术,\"'@客服 您好\"\r\n";
const tricky = parsePhraseImport(trickyCsv);
check("CSV 多行/竖线/制表/逗号/引号原样保留且不拆假话术",
  tricky.length === 3
  && tricky[0].body === "第一行\n第二行|含竖线\t含制表,含逗号\"含引号\"\n第三行",
  JSON.stringify(tricky));
check("CSV 防公式注入单引号导回还原（标题/分类/内容）",
  tricky[0].title === "=多行话术" && tricky[0].category === "@售后"
  && tricky[1].title === "+加急" && tricky[1].body === "-减免说明"
  && tricky[2].body === "@客服 您好",
  JSON.stringify(tricky));
const excelCsv = "\"标题\",\"分类\",\"范围\",\"内容\"\n"
  + "\"开场\",\"通用\",\"团队话术\",\"您好\n请问需要什么帮助？\"\n";
check("表头带引号（表格软件另存）同样记录级解析",
  parsePhraseImport(excelCsv).length === 1
  && parsePhraseImport(excelCsv)[0].body === "您好\n请问需要什么帮助？",
  JSON.stringify(parsePhraseImport(excelCsv)));
const manyPipe = Array.from({ length: 205 },
  (_, i) => `标题323-${i}|通用|内容323-${i}`).join("\n");
check("逐行格式解析不封顶（205 条全解析）",
  parsePhraseImport(manyPipe).length === 205,
  parsePhraseImport(manyPipe).length);
const manyCsv = "标题,分类,范围,内容\r\n" + Array.from({ length: 205 },
  (_, i) => `"标题323-${i}","通用",团队话术,"内容323-${i}"`).join("\r\n");
check("CSV 格式解析不封顶（205 条全解析）",
  parsePhraseImport(manyCsv).length === 205,
  parsePhraseImport(manyCsv).length);
check("逐行手写格式不变（竖线/制表/无表头 CSV/省略分类/撇号照留）",
  JSON.stringify(parsePhraseImport("退款|售后|退款 1-3 天|原路退回"))
    === JSON.stringify([{ title: "退款", category: "售后", body: "退款 1-3 天|原路退回" }])
  && parsePhraseImport("物流\t通用\t已发货\t请留意")[0].body === "已发货\t请留意"
  && parsePhraseImport("开场,通用,\"您好,欢迎\"")[0].body === "您好,欢迎"
  && parsePhraseImport("问候|您好")[0].category === "通用"
  && parsePhraseImport("'=手写标题|通用|内容")[0].title === "'=手写标题",
  JSON.stringify(parsePhraseImport("退款|售后|退款 1-3 天|原路退回")));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v323-"));
const port = 32300 + Math.floor(Math.random() * 90);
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

  /* 205 条团队话术（含多行/公式开头样本）：分两批导入（200+5） */
  const seed = [
    { title: "=多行话术", category: "@售后",
      body: "第一行\n第二行|含竖线\t含制表,含逗号\"含引号\"\n第三行" },
    { title: "+加急", category: "通用", body: "-减免说明" },
    { title: "普通话术", category: "通用", body: "@客服 您好" },
    { title: "'=撇号标题", category: "通用", body: "'=撇号内容" },
    ...Array.from({ length: 201 }, (_, i) => ({
      title: `标题323-${i}`, category: "通用", body: `内容323-${i}`,
    })),
  ];
  let added = 0;
  for (let i = 0; i < seed.length; i += 200) {
    const r = dataOf(await action("importPhrases",
      { ...S, scope: "team", items: seed.slice(i, i + 200) }));
    added += r.added ?? 0;
  }
  check("种子话术分批导入 205 条", added === 205, added);

  const exp = dataOf(await action("exportPhrases", { ...S, scope: "team" }));
  check("导出 205 条且防注入单引号在文件里（表格软件打开安全）",
    exp.count === 205 && exp.csv.includes("\"'=多行话术\"")
    && exp.csv.includes("\"'@客服 您好\""),
    `count=${exp.count}`);
  const parsed = parsePhraseImport(exp.csv);
  const key = (x) => `${x.title}\u0000${x.category}\u0000${x.body}`;
  check("导出 CSV 解析回 205 条与原文逐条一致",
    parsed.length === 205
    && JSON.stringify(parsed.map(key).sort())
      === JSON.stringify(seed.map(key).sort()),
    `parsed=${parsed.length}`);

  /* 删光后整份导回（模拟迁移到新部署）：分批提交全新增 */
  const listed = dataOf(await action("listPhrases", { ...S }));
  const teamIds = (listed.items ?? [])
    .filter((x) => x.scope === "team").map((x) => x.id);
  for (const id of teamIds) await action("deletePhrase", { ...S, id });
  let reAdded = 0, reSkipped = 0;
  for (let i = 0; i < parsed.length; i += 200) {
    const r = dataOf(await action("importPhrases",
      { ...S, scope: "team", items: parsed.slice(i, i + 200) }));
    reAdded += r.added ?? 0; reSkipped += r.skipped ?? 0;
  }
  check("删光后整份导回 205 条全新增、无一拆坏",
    reAdded === 205 && reSkipped === 0, `${reAdded}/${reSkipped}`);
  const relisted = dataOf(await action("listPhrases", { ...S }));
  const multi = (relisted.items ?? []).find((x) => x.title === "=多行话术");
  check("导回后多行话术原文完整（标题无撇号、内容三行）",
    multi?.category === "@售后"
    && multi?.body === "第一行\n第二行|含竖线\t含制表,含逗号\"含引号\"\n第三行",
    JSON.stringify(multi));

  /* 再导回一遍：去重须认出全部（含公式/多行样本），不建重复 */
  let dupAdded = 0, dupSkipped = 0;
  for (let i = 0; i < parsed.length; i += 200) {
    const r = dataOf(await action("importPhrases",
      { ...S, scope: "team", items: parsed.slice(i, i + 200) }));
    dupAdded += r.added ?? 0; dupSkipped += r.skipped ?? 0;
  }
  check("重复导回全部去重跳过（205 跳过、0 新增）",
    dupAdded === 0 && dupSkipped === 205, `${dupAdded}/${dupSkipped}`);
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.2.3 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
