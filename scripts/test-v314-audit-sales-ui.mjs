/* v3.1.4 审计/UI/售卖回归：知识库分类/敏感词/技能组名大小写
   身份统一。登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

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
check("版本 3.1.4 多处一致", CUR === "3.1.4"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.1<em>.4</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("命名身份口径已改",
  actSrc.includes("async function canonicalKnowledgeCategory")
  && actSrc.includes("lower(${schema.knowledge.category})")
  && actSrc.includes("lower(${schema.sensitiveWords.word})")
  && actSrc.includes("lower(${schema.skillGroups.name})"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v314-"));
const port = 31400 + Math.floor(Math.random() * 90);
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

  /* 知识库分类：新建归一 + 筛选/页签合并 */
  await action("saveKnowledge", { ...S, question: "运费怎么算314",
    answer: "按重量计费", category: "Shipping" });
  await action("saveKnowledge", { ...S, question: "多久发货314",
    answer: "48 小时内", category: "shipping" });
  const kbAll = dataOf(await action("listKnowledge", { ...S }));
  const shipCats = (kbAll.categories ?? [])
    .filter((c) => c.toLowerCase() === "shipping");
  const shipItems = (kbAll.items ?? [])
    .filter((k) => k.question.includes("314"));
  check("新建分类归一先出现写法、页签合并一枚",
    shipCats.length === 1 && shipCats[0] === "Shipping"
    && shipItems.length === 2
    && shipItems.every((k) => k.category === "Shipping"),
    JSON.stringify([kbAll.categories, shipItems.map((k) => k.category)]));
  const kbFilter = dataOf(await action("listKnowledge",
    { ...S, category: "SHIPPING" }));
  check("分类筛选大小写不敏感",
    kbFilter.total === 2
    && kbFilter.items.every((k) => k.question.includes("314")),
    JSON.stringify(kbFilter.total));

  /* 存量分裂兜底：直插另一写法条目，筛选全命中、页签仍一枚 */
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  db.query(`INSERT INTO knowledge (question, answer, category, aliases,
    image_url, enabled, hits, is_demo, created_at, updated_at)
    VALUES (?, ?, ?, '[]', '', 1, 0, 0, ?, ?)`)
    .run("存量分裂条目314", "旧写法", "sHiPpInG", now, now);
  db.close();
  const kbLegacy = dataOf(await action("listKnowledge",
    { ...S, category: "shipping" }));
  const legacyCats = (kbLegacy.categories ?? [])
    .filter((c) => c.toLowerCase() === "shipping");
  check("存量分类分裂筛选全命中且页签合并",
    kbLegacy.total === 3 && legacyCats.length === 1,
    JSON.stringify([kbLegacy.total, kbLegacy.categories]));

  /* 敏感词：大小写变体不可重复建，纯改自身写法放行 */
  const sw = dataOf(await action("saveSensitiveWord",
    { ...S, word: "Refund314", category: "违规" }));
  const swDup = await action("saveSensitiveWord",
    { ...S, word: "refund314", category: "违规" });
  check("敏感词大小写变体重复建被拒",
    sw.id > 0 && errOf(swDup).includes("已存在"),
    JSON.stringify(swDup.body).slice(0, 300));
  const swRename = await action("saveSensitiveWord",
    { ...S, id: sw.id, word: "REFUND314", category: "违规" });
  check("敏感词纯改自身大小写放行",
    dataOf(swRename).id === sw.id && !errOf(swRename),
    JSON.stringify(swRename.body).slice(0, 300));

  /* 技能组：大小写变体不可重复建/改名，纯改自身写法放行 */
  const g1 = dataOf(await action("createSkillGroup",
    { ...S, name: "Sales314", description: "", questionTypes: "" }));
  const gDup = await action("createSkillGroup",
    { ...S, name: "sales314", description: "", questionTypes: "" });
  check("技能组大小写变体重复建被拒",
    g1.item?.id > 0 && errOf(gDup).includes("已存在"),
    JSON.stringify(gDup.body).slice(0, 300));
  const g2 = dataOf(await action("createSkillGroup",
    { ...S, name: "Support314", description: "", questionTypes: "" }));
  const gRenameDup = await action("updateSkillGroup",
    { ...S, id: g2.item?.id, name: "SALES314",
      description: "", questionTypes: "" });
  check("技能组改名成他组大小写变体被拒",
    g2.item?.id > 0 && errOf(gRenameDup).includes("已存在"),
    JSON.stringify(gRenameDup.body).slice(0, 300));
  const gRenameSelf = await action("updateSkillGroup",
    { ...S, id: g1.item?.id, name: "sales314",
      description: "", questionTypes: "" });
  check("技能组纯改自身大小写放行",
    dataOf(gRenameSelf).item?.name === "sales314" && !errOf(gRenameSelf),
    JSON.stringify(gRenameSelf.body).slice(0, 300));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.1.4 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
