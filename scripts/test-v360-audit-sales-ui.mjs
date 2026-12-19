/* v3.6.0 审计/UI/售卖回归：知识问法全库唯一
   （此前只有未匹配新建 FAQ 与 FAQ 候选审核查问题撞车，
   手动新增/编辑（问题与别名）、未匹配「加为问法」挂到
   另一条、文件导入确认直调、CSV 导入（不去标点判重、
   别名不查）都能建出同一问法多条、答案互相冲突的条目
   ——改前实测同一问法经手动/别名/文件导入建出 4 条；
   AI 检索同分靠命中数/编号决胜，访客可能拿到旧答案，
   导出导回第二条被当重复跳过丢答案）。登录页未动；
   微信/QQ/在线支付未配置不变。用 bun 运行。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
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
check("版本 3.6.0 多处一致", CUR === "3.6.0"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.6<em>.0</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.6.0）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("知识身份唯一辅助接线", actSrc.includes("assertKnowledgeIdentityUnique")
  && actSrc.includes("knowledgeIdentityClash")
  && actSrc.includes("cleanKnowledgeAliases")
  && appSrc.includes("问题与别名问法全库不能与其它条目重复"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v360-"));
const port = 36000 + Math.floor(Math.random() * 80);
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
const errOf = (res) => String(res.body.error ?? "");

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
  const listKb = async (search) => dataOf(await action("listKnowledge",
    { ...S, search })).items ?? [];

  /* ---- A 手动新增/编辑撞车拒绝 ---- */
  const a = dataOf(await action("saveKnowledge", { ...S,
    question: "退款多久到账360？", answer: "旧答案三天360",
    category: "售后360", aliases: ["退钱什么时候到360"] }));
  check("新建知识条目 A", a.id > 0, JSON.stringify(a));
  const dupQ = await action("saveKnowledge", { ...S,
    question: "退款多久到账360", answer: "冲突答案七天360",
    category: "售后360" });
  check("同问法（标点差异）新建拒绝并指明条目",
    !dataOf(dupQ).id && errOf(dupQ).includes("已在知识条目")
      && errOf(dupQ).includes("退款多久到账360"),
    JSON.stringify(dupQ.body));
  const dupAliasQ = await action("saveKnowledge", { ...S,
    question: "退钱什么时候到360？", answer: "冲突答案360",
    category: "售后360" });
  check("问题撞已有别名新建拒绝", !dataOf(dupAliasQ).id
    && errOf(dupAliasQ).includes("已在知识条目"),
    JSON.stringify(dupAliasQ.body));
  const b = dataOf(await action("saveKnowledge", { ...S,
    question: "发票怎么开360？", answer: "发票答案360",
    category: "财务360",
    aliases: ["发票怎么开360", "开票流程360", "开票流程360？"] }));
  check("新建条目 B（别名与本条同问法/重复别名去重）", b.id > 0);
  const bRow = (await listKb("发票怎么开360")).find((x) => x.id === b.id);
  check("别名只存开票流程一条", JSON.stringify(bRow?.aliases)
    === JSON.stringify(["开票流程360"]), JSON.stringify(bRow));
  const editDupQ = await action("saveKnowledge", { ...S, id: b.id,
    question: "退钱什么时候到360", answer: "发票答案360",
    category: "财务360", aliases: ["开票流程360"] });
  check("编辑问题撞其它条目别名拒绝", errOf(editDupQ).includes("已在知识条目"),
    JSON.stringify(editDupQ.body));
  const editDupAlias = await action("saveKnowledge", { ...S, id: b.id,
    question: "发票怎么开360？", answer: "发票答案360",
    category: "财务360", aliases: ["退款多久到账360"] });
  check("编辑别名撞其它条目问题拒绝",
    errOf(editDupAlias).includes("已在知识条目"),
    JSON.stringify(editDupAlias.body));
  const punctQ = await action("saveKnowledge", { ...S,
    question: "？？？", answer: "无意义360", category: "通用" });
  check("纯标点问题拒绝", errOf(punctQ).includes("只有标点符号"),
    JSON.stringify(punctQ.body));
  const punctAlias = await action("saveKnowledge", { ...S,
    question: "保修多久360？", answer: "保修答案360",
    category: "售后360", aliases: ["！！！"] });
  check("纯标点别名拒绝", errOf(punctAlias).includes("只有标点符号"),
    JSON.stringify(punctAlias.body));
  check("撞车尝试未落库（360 售后/财务共两条）",
    (await listKb("360")).filter((x) => [a.id, b.id].includes(x.id)).length === 2
      && dbExec("SELECT COUNT(*) AS c FROM knowledge WHERE question LIKE '%360%'")[0].c === 2);

  /* ---- B 存量已重复祖父放行 ---- */
  const now = Date.now();
  dbExec(`INSERT INTO knowledge (question, answer, category, aliases,
      image_url, enabled, hits, is_demo, created_at, updated_at)
    VALUES (?, ?, ?, '[]', '', 1, 0, 0, ?, ?)`,
    "退款多久到账360", "存量重复答案360", "售后360", now, now);
  const stockId = dbExec(
    "SELECT id FROM knowledge WHERE answer = '存量重复答案360'")[0].id;
  const stockEdit = await action("saveKnowledge", { ...S, id: stockId,
    question: "退款多久到账360", answer: "存量重复改后答案360",
    category: "售后360", enabled: false });
  check("存量已重复条目只改答案/启停不卡死",
    dataOf(stockEdit).id === stockId, JSON.stringify(stockEdit.body));
  const stockRename = await action("saveKnowledge", { ...S, id: stockId,
    question: "开票流程360", answer: "存量重复改后答案360",
    category: "售后360" });
  check("存量条目改出新问法撞车仍拒绝",
    errOf(stockRename).includes("已在知识条目"),
    JSON.stringify(stockRename.body));
  dbExec("DELETE FROM knowledge WHERE id = ?", stockId);

  /* ---- C 文件导入确认直调/批内撞车跳过 ---- */
  const fileImp = dataOf(await action("confirmKnowledgeFileImport", { ...S,
    fileName: "v360.txt",
    items: [
      { question: "退钱什么时候到360", answer: "导入冲突360",
        category: "售后360", action: "import" },
      { question: "保修多久360？", answer: "保修一年360",
        category: "售后360", action: "import" },
      { question: "保修多久360", answer: "保修两年冲突360",
        category: "售后360", action: "import" },
      { question: "开票流程360", answer: "覆盖冲突360",
        category: "财务360", action: "overwrite", duplicateOfId: a.id },
    ] }));
  check("文件导入撞别名/批内重复/覆盖撞第三条计跳过、正常条导入",
    fileImp.imported === 1 && fileImp.skipped === 3
      && fileImp.overwritten === 0, JSON.stringify(fileImp));
  check("文件导入未建冲突条目",
    dbExec("SELECT COUNT(*) AS c FROM knowledge WHERE answer LIKE '%冲突360%'")[0].c === 0);

  /* ---- D CSV 导入规范化判重与别名撞车 ---- */
  const csv = [
    "问题,分类,答案,别名问法1,别名问法2,别名问法3,别名问法4,别名问法5,启用状态",
    "退款多久到账360,售后360,CSV冲突答案360,,,,,,启用",
    "换货怎么弄360？,售后360,换货答案360,开票流程360,,,,,启用",
    "换货怎么弄360,售后360,换货重复360,,,,,,启用",
    "会员积分怎么查360？,会员360,积分答案360,查积分360,,,,,启用",
  ].join("\r\n");
  const csvImp = dataOf(await action("importKnowledgeCsv", { ...S,
    fileName: "v360.csv", csv, mode: "skip" }));
  check("CSV 标点变体/别名撞车/批内重复计跳过、正常条导入",
    csvImp.imported === 1 && csvImp.skipped === 3,
    JSON.stringify(csvImp));
  const csvOverwrite = dataOf(await action("importKnowledgeCsv", { ...S,
    fileName: "v360b.csv", mode: "overwrite",
    csv: ["问题,分类,答案,别名问法1,别名问法2,别名问法3,别名问法4,别名问法5,启用状态",
      "发票怎么开360,财务360,发票新答案360,退款多久到账360,,,,,启用"].join("\r\n") }));
  check("CSV 覆盖时新别名撞其它条目计跳过不覆盖",
    csvOverwrite.overwritten === 0 && csvOverwrite.skipped === 1,
    JSON.stringify(csvOverwrite));
  const bAfter = (await listKb("发票怎么开360")).find((x) => x.id === b.id);
  check("CSV 覆盖被跳过后原条目不变",
    bAfter?.answer === "发票答案360"
      && JSON.stringify(bAfter?.aliases) === JSON.stringify(["开票流程360"]),
    JSON.stringify(bAfter));
  const exported = dataOf(await action("exportKnowledgeCsv", { ...S }));
  const reimport = dataOf(await action("importKnowledgeCsv", { ...S,
    fileName: "roundtrip.csv", csv: exported.csv, mode: "skip" }));
  check("整份导出导回全部跳过不重复建",
    reimport.imported === 0 && reimport.overwritten === 0
      && reimport.skipped === exported.count,
    JSON.stringify({ exported: exported.count, reimport }));

  /* ---- E 未匹配加为问法跨条目撞车 ---- */
  dbExec(`INSERT INTO unmatched_questions (question, normalized, reason,
      status, count, first_at, last_at, related_conversation_ids,
      created_at, updated_at)
    VALUES (?, ?, 'no_match', 'pending', 1, ?, ?, '[]', ?, ?)`,
    "发票怎么开360", "发票怎么开360", now, now, now, now);
  const unmatchedId = dbExec(
    "SELECT id FROM unmatched_questions WHERE normalized = '发票怎么开360'")[0].id;
  const aliasClash = await action("resolveUnmatchedQuestion", { ...S,
    id: unmatchedId, mode: "alias", knowledgeId: a.id,
    question: "发票怎么开360" });
  check("未匹配问法挂到另一条（已是他条问题）拒绝",
    errOf(aliasClash).includes("已在知识条目"),
    JSON.stringify(aliasClash.body));
  check("撞车拒绝后未匹配仍待处理、目标别名不变",
    dbExec("SELECT status FROM unmatched_questions WHERE id = ?",
      unmatchedId)[0].status === "pending"
      && JSON.stringify((await listKb("退款多久到账360"))
        .find((x) => x.id === a.id)?.aliases)
        === JSON.stringify(["退钱什么时候到360"]));
  const aliasOk = dataOf(await action("resolveUnmatchedQuestion", { ...S,
    id: unmatchedId, mode: "alias", knowledgeId: b.id,
    question: "发票怎么开360" }));
  check("问法已在目标条目中可正常标记处理",
    aliasOk.ok && aliasOk.status === "resolved", JSON.stringify(aliasOk));

  /* ---- F 导入撤销还原撞车保留现状 ---- */
  const undoBase = dataOf(await action("saveKnowledge", { ...S,
    question: "撤销测试问题360？", answer: "撤销原答案360",
    category: "测试360", aliases: ["撤销问法丙360"] }));
  const undoCsv = dataOf(await action("importKnowledgeCsv", { ...S,
    fileName: "undo360.csv", mode: "overwrite",
    csv: ["问题,分类,答案,别名问法1,别名问法2,别名问法3,别名问法4,别名问法5,启用状态",
      "撤销测试问题360,测试360,撤销导入答案360,,,,,,启用"].join("\r\n") }));
  check("撤销夹具覆盖导入成功（别名被清）", undoCsv.overwritten === 1,
    JSON.stringify(undoCsv));
  const blocker = dataOf(await action("saveKnowledge", { ...S,
    question: "撤销问法丙360", answer: "占用问法360", category: "测试360" }));
  check("撤销夹具占用问法条目建成", blocker.id > 0);
  const undo = dataOf(await action("undoKnowledgeImport", { ...S,
    importId: undoCsv.importId }));
  check("撤销还原别名撞车保留现状计数",
    undo.restored === 0 && undo.keptEdited === 1, JSON.stringify(undo));
  const undoRow = (await listKb("撤销测试问题360"))
    .find((x) => x.id === undoBase.id);
  check("撤销撞车后条目保持导入后内容不带回重复别名",
    undoRow?.answer === "撤销导入答案360"
      && (undoRow?.aliases ?? []).length === 0, JSON.stringify(undoRow));

  /* ---- G 模板载入同问法跳过 ---- */
  const starterGuard = dataOf(await action("saveKnowledge", { ...S,
    question: "模板守卫360？", answer: "守卫答案360",
    category: "测试360", aliases: ["怎么退款"] }));
  check("模板守卫条目建成（别名占模板问法）", starterGuard.id > 0);
  const starter = dataOf(await action("loadStarter", { ...S }));
  const refundRows = await listKb("怎么退款");
  check("模板载入不叠同问法模板条目",
    starter.knowledgeAdded >= 0
      && !refundRows.some((x) => x.isDemo
        && x.question.replace(/[？?]/g, "") === "怎么退款"),
    JSON.stringify({ starter, refundRows: refundRows.map((x) => x.question) }));

  console.log(`\n结果：${pass} 通过，${fail} 失败`);
  if (fail) process.exitCode = 1;
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
