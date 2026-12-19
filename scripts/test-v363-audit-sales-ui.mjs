/* v3.6.3 审计/UI/售卖回归：模板转正补漏网
   （改前实测：只加别名问法、只挂 FAQ 图片、真实未匹配问题
   挂为模板条目别名、模板话术转为个人话术，四处保存都报成功
   却仍是演示标记；一键清演示把 8 条模板问答+5 条模板话术
   全删，别名/图片/个人话术丢失，未匹配问题打回待处理，
   与设置页「改过内容的模板会转为自己的数据」承诺不符）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
check("版本 3.6.3 多处一致", CUR === "3.6.3"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.6<em>.3</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.6.3）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("模板转正接线", actSrc.includes("nextAliases.length > 0 || Boolean(nextImageUrl)")
  && actSrc.includes('|| args.scope === "personal"')
  && appSrc.includes("问答加别名问法/挂图片、话术转为个人也算改过；仅启停不算"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v363-"));
const port = 36300 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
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
  const dbExec = (sql, ...params) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    const out = db.query(sql).all(...params);
    db.close();
    return out;
  };
  const kbRow = (id) => dbExec(
    "SELECT id, question, is_demo, aliases, image_url, enabled FROM knowledge WHERE id = ?",
    id)[0];
  const phRow = (id) => dbExec(
    "SELECT id, title, scope, owner, is_demo FROM phrases WHERE id = ?", id)[0];

  const starter = dataOf(await action("loadStarter", S));
  check("载入常用模板", starter.knowledgeAdded === 8
    && starter.phrasesAdded === 5, JSON.stringify(starter));
  const kb = dataOf(await action("listKnowledge", S)).items
    .filter((k) => k.isDemo);
  const byQ = (frag) => kb.find((k) => k.question.includes(frag));
  const phrases = dataOf(await action("listPhrases", S)).items
    .filter((p) => p.isDemo);
  check("模板问答/话术齐全", kb.length === 8 && phrases.length === 5,
    JSON.stringify({ kb: kb.length, phrases: phrases.length }));

  /* ---- A 仅启停不转正 ---- */
  const toggleKb = byQ("营业时间");
  await action("saveKnowledge", { ...S, id: toggleKb.id,
    question: toggleKb.question, answer: toggleKb.answer,
    category: toggleKb.category, enabled: false,
    aliases: [], imageUrl: "" });
  check("仅停用模板不转正", kbRow(toggleKb.id)?.is_demo === 1
    && kbRow(toggleKb.id)?.enabled === 0, JSON.stringify(kbRow(toggleKb.id)));
  await action("saveKnowledge", { ...S, id: toggleKb.id,
    question: toggleKb.question, answer: toggleKb.answer,
    category: toggleKb.category, enabled: true, aliases: [], imageUrl: "" });
  check("仅启用模板不转正", kbRow(toggleKb.id)?.is_demo === 1);

  /* ---- B 只加别名问法转正 ---- */
  const aliasKb = byQ("退款");
  const saveAlias = await action("saveKnowledge", { ...S, id: aliasKb.id,
    question: aliasKb.question, answer: aliasKb.answer,
    category: aliasKb.category, enabled: true,
    aliases: ["退货怎么弄363"], imageUrl: "" });
  check("只加别名保存成功", dataOf(saveAlias).id === aliasKb.id,
    JSON.stringify(saveAlias.body));
  check("只加别名即转正", kbRow(aliasKb.id)?.is_demo === 0
    && kbRow(aliasKb.id)?.aliases.includes("退货怎么弄363"),
    JSON.stringify(kbRow(aliasKb.id)));

  /* ---- C 只挂 FAQ 图片转正 ---- */
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  const up = dataOf(await action("uploadKnowledgeImage",
    { ...S, dataBase64: png, mimeType: "image/png" }));
  check("上传 FAQ 图片", up.imageUrl?.startsWith("/blobs/knowledge-images/"),
    JSON.stringify(up));
  const imageKb = byQ("物流");
  await action("saveKnowledge", { ...S, id: imageKb.id,
    question: imageKb.question, answer: imageKb.answer,
    category: imageKb.category, enabled: true,
    aliases: [], imageUrl: up.imageUrl });
  check("只挂图片即转正", kbRow(imageKb.id)?.is_demo === 0
    && kbRow(imageKb.id)?.image_url === up.imageUrl,
    JSON.stringify(kbRow(imageKb.id)));

  /* ---- D 模板话术转为个人转正 ---- */
  const personalPh = phrases[0];
  await action("savePhrase", { ...S, id: personalPh.id,
    title: personalPh.title, body: personalPh.body,
    category: personalPh.category, scope: "personal" });
  check("话术转个人即转正", phRow(personalPh.id)?.is_demo === 0
    && phRow(personalPh.id)?.scope === "personal",
    JSON.stringify(phRow(personalPh.id)));

  /* ---- E 未匹配问题挂模板别名转正 ---- */
  const now = Date.now();
  dbExec(`INSERT INTO unmatched_questions (question, normalized, reason,
    count, first_at, last_at, status, related_conversation_ids,
    resolved_knowledge_id, created_at, updated_at)
    VALUES (?, ?, 'no_match', 1, ?, ?, 'pending', '[]', NULL, ?, ?)`,
    "发票抬头写错了363", "发票抬头写错了363", now, now, now, now);
  const umId = dbExec("SELECT id FROM unmatched_questions")[0].id;
  const invoiceKb = byQ("发票");
  const resolved = await action("resolveUnmatchedQuestion", { ...S,
    id: umId, mode: "alias", knowledgeId: invoiceKb.id,
    question: "发票抬头写错了363" });
  check("未匹配挂模板别名成功", dataOf(resolved).status === "resolved",
    JSON.stringify(resolved.body));
  check("挂问法的模板条目转正", kbRow(invoiceKb.id)?.is_demo === 0
    && kbRow(invoiceKb.id)?.aliases.includes("发票抬头写错了363"),
    JSON.stringify(kbRow(invoiceKb.id)));

  /* ---- F 存量自愈与摘除回模板 ---- */
  const healKb = byQ("支付方式");
  dbExec("UPDATE knowledge SET aliases = ? WHERE id = ?",
    JSON.stringify(["存量别名363"]), healKb.id);
  await action("saveKnowledge", { ...S, id: healKb.id,
    question: healKb.question, answer: healKb.answer,
    category: healKb.category, enabled: true,
    aliases: ["存量别名363"], imageUrl: "" });
  check("存量带别名模板保存自愈转正", kbRow(healKb.id)?.is_demo === 0,
    JSON.stringify(kbRow(healKb.id)));

  const stripKb = byQ("收货地址");
  dbExec("UPDATE knowledge SET aliases = ? WHERE id = ?",
    JSON.stringify(["待摘别名363"]), stripKb.id);
  await action("saveKnowledge", { ...S, id: stripKb.id,
    question: stripKb.question, answer: stripKb.answer,
    category: stripKb.category, enabled: true, aliases: [], imageUrl: "" });
  check("摘掉全部别名回模板不转正", kbRow(stripKb.id)?.is_demo === 1,
    JSON.stringify(kbRow(stripKb.id)));

  const backPh = phrases[1];
  dbExec("UPDATE phrases SET scope = 'personal', owner = '我' WHERE id = ?",
    backPh.id);
  await action("savePhrase", { ...S, id: backPh.id, title: backPh.title,
    body: backPh.body, category: backPh.category, scope: "team" });
  check("个人话术转回团队未改内容不转正", phRow(backPh.id)?.is_demo === 1,
    JSON.stringify(phRow(backPh.id)));

  const healPh = phrases[2];
  dbExec("UPDATE phrases SET scope = 'personal', owner = '我' WHERE id = ?",
    healPh.id);
  await action("savePhrase", { ...S, id: healPh.id, title: healPh.title,
    body: healPh.body, category: healPh.category, scope: "personal" });
  check("存量个人演示话术保存自愈转正", phRow(healPh.id)?.is_demo === 0,
    JSON.stringify(phRow(healPh.id)));

  /* ---- G 清演示只删未转正模板 ---- */
  const summary = dataOf(await action("demoSummary", S));
  check("清演示前计数只含未转正模板",
    summary.knowledge === 4 && summary.phrases === 3,
    JSON.stringify(summary));
  const cleared = dataOf(await action("clearDemo", S));
  check("清演示只删未转正模板", cleared.ok === true
    && cleared.knowledge === 4 && cleared.phrases === 3,
    JSON.stringify(cleared));
  check("别名转正条目保留", kbRow(aliasKb.id)?.aliases.includes("退货怎么弄363"));
  check("图片转正条目与文件保留", kbRow(imageKb.id)?.image_url === up.imageUrl
    && existsSync(join(dataDir, "blobs",
      up.imageUrl.replace("/blobs/", ""))));
  check("个人话术保留", phRow(personalPh.id)?.scope === "personal"
    && phRow(healPh.id)?.scope === "personal");
  const umAfter = dbExec(
    "SELECT status, resolved_knowledge_id FROM unmatched_questions WHERE id = ?",
    umId)[0];
  check("未匹配问题保持已解决", umAfter?.status === "resolved"
    && umAfter?.resolved_knowledge_id === invoiceKb.id,
    JSON.stringify(umAfter));
  check("未转正模板已清", !kbRow(toggleKb.id) && !kbRow(stripKb.id)
    && !phRow(backPh.id));

  console.log(`\n结果：${pass} 通过，${fail} 失败`);
  if (fail) process.exitCode = 1;
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
