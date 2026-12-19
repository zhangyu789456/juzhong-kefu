/* v3.6.7 审计/UI/售卖回归：话术整份导出导回不丢分类变体
   （改前实测：手动新建两条同标题同内容、分类分别为
   「售后367」「销售367」的团队话术可并存，导出 CSV 2 条
   逐条带分类；删光后整份导回只新增 1 条、跳过 1 条——
   批量导入去重只认标题+内容，第二条分类变体被当重复
   无声吞掉，与导出「整份导出 CSV 可导回」承诺对不上，
   换机/迁移时话术分类结构被悄悄压平。现去重认
   标题+分类+内容+范围）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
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
check("版本 3.6.7 多处一致", CUR === "3.6.7"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.6<em>.7</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.6.7）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("导入去重含分类接线",
  actSrc.includes("标题+分类+内容+范围相同自动跳过")
  && actSrc.includes("`${r.title}\\u0000${r.category}\\u0000${r.body}`")
  && actSrc.includes("`${item.title}\\u0000${item.category}\\u0000${item.body}`")
  && appSrc.includes("标题+分类+内容去重"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v367-"));
const port = 36700 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_AUTH_PER_MIN: "1000" },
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

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const first = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  let admin = first.sessionToken;
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: admin,
      currentPassword: "TestPass123!", newPassword: "AgentPass456!",
      confirmPassword: "AgentPass456!" });
    admin = dataOf(await action("login",
      { account: "admin", password: "AgentPass456!" })).sessionToken;
  }
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const TITLE = "同文话术367";
  const BODY = "您好，这条话术售后与销售共用367";
  const mine = async () => (dataOf(await action("listPhrases", { ...S }))
    .items ?? []).filter((x) => x.title === TITLE);

  /* ---- A 同标题同内容不同分类手动新建可并存 ---- */
  const a = dataOf(await action("savePhrase", { ...S, title: TITLE,
    body: BODY, category: "售后367", scope: "team" }));
  const b = dataOf(await action("savePhrase", { ...S, title: TITLE,
    body: BODY, category: "销售367", scope: "team" }));
  check("两条分类变体话术新建成功", Boolean(a.id) && Boolean(b.id)
    && a.id !== b.id, JSON.stringify({ a, b }));
  const listedA = await mine();
  check("列表两条并存且分类各异", listedA.length === 2
    && listedA.map((x) => x.category).sort().join(",") === "售后367,销售367",
    JSON.stringify(listedA));

  /* ---- B 导出带分类，删光整份导回两条都在（改前只回 1 条） ---- */
  const exp = dataOf(await action("exportPhrases", { ...S, scope: "team" }));
  check("导出 CSV 含两条分类变体", exp.csv.includes("售后367")
    && exp.csv.includes("销售367") && exp.csv.includes(TITLE),
    `count=${exp.count}`);
  for (const x of listedA) await action("deletePhrase", { ...S, id: x.id });
  check("删光后列表无此话术", (await mine()).length === 0);
  const items = [
    { title: TITLE, body: BODY, category: "售后367" },
    { title: TITLE, body: BODY, category: "销售367" },
  ];
  const imp1 = dataOf(await action("importPhrases",
    { ...S, scope: "team", items }));
  check("整份导回两条全新增（改前新增1跳过1）",
    imp1.added === 2 && imp1.skipped === 0, JSON.stringify(imp1));
  const listedB = await mine();
  check("导回后两条分类变体齐全", listedB.length === 2
    && listedB.map((x) => x.category).sort().join(",") === "售后367,销售367",
    JSON.stringify(listedB));

  /* ---- C 同一份文件重复导回仍全部去重，不建重复 ---- */
  const imp2 = dataOf(await action("importPhrases",
    { ...S, scope: "team", items }));
  check("重复导回全部跳过", imp2.added === 0 && imp2.skipped === 2,
    JSON.stringify(imp2));
  check("重复导回后仍是两条", (await mine()).length === 2);

  /* ---- D 批内完全相同只入一条，批内分类变体不互吞 ---- */
  const imp3 = dataOf(await action("importPhrases", { ...S, scope: "team",
    items: [
      { title: "批内话术367", body: "批内内容367", category: "甲367" },
      { title: "批内话术367", body: "批内内容367", category: "甲367" },
      { title: "批内话术367", body: "批内内容367", category: "乙367" },
    ] }));
  check("批内同条跳过、分类变体新增", imp3.added === 2 && imp3.skipped === 1,
    JSON.stringify(imp3));

  /* ---- E 范围隔离：团队已有同条不挡个人导入，个人重复仍去重 ---- */
  const imp4 = dataOf(await action("importPhrases",
    { ...S, scope: "personal", items: [items[0]] }));
  check("个人范围导入不受团队同条影响", imp4.added === 1
    && imp4.skipped === 0, JSON.stringify(imp4));
  const imp5 = dataOf(await action("importPhrases",
    { ...S, scope: "personal", items: [items[0]] }));
  check("个人范围重复导入去重", imp5.added === 0 && imp5.skipped === 1,
    JSON.stringify(imp5));
  const listedE = await mine();
  check("团队两条+个人一条共三条", listedE.length === 3
    && listedE.filter((x) => x.scope === "team").length === 2
    && listedE.filter((x) => x.scope === "personal").length === 1,
    JSON.stringify(listedE));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.6.7: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
