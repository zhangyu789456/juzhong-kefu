#!/usr/bin/env bun
/**
 * 聚众客服 v2.3.1 回归：知识库文档导入整批撤销（迁移 0027）。
 * 覆盖：导入快照落库、撤销删新增/还原覆盖、导入后人工改动保留、
 * 已删条目如实计数、旧版本记录不可撤销、重复撤销拒绝、权限
 * （仅管理员）、全跳过批次、覆盖目标已删退化新增后可撤销、重启幂等。
 * 用法：先 bun run build，再 bun scripts/test-v230-kb-undo.mjs
 * 全部在临时数据目录跑，不碰真实 data/。切勿对生产库执行。
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
function check(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v230-"));
const port = 34100 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${port}`;
let proc = null;
function spawnServer() {
  proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
    cwd: ROOT,
    env: { ...process.env, INITIAL_ADMIN_PASSWORD: "admin123456", HEALTH_DETAIL_TOKEN: "test-health-token", PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir },
    stdout: "pipe", stderr: "pipe",
  });
  for (const stream of [proc.stdout, proc.stderr]) {
    void (async () => {
      const reader = stream.getReader();
      for (;;) { const { done } = await reader.read(); if (done) break; }
    })();
  }
}
async function stopServer() {
  if (!proc) return;
  proc.kill("SIGTERM");
  await Promise.race([proc.exited, Bun.sleep(5000)]);
  try { proc.kill("SIGKILL"); } catch { /* 已退出 */ }
  proc = null;
}
async function waitHealth() {
  const deadline = Date.now() + 20000;
  for (;;) {
    try {
      const r = await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } });
      if (r.ok) return await r.json();
    } catch { /* 未起来 */ }
    if (Date.now() > deadline) throw new Error("服务启动超时");
    await Bun.sleep(200);
  }
}
async function action(name, args = {}) {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error || `${name} 失败`);
  return body.data;
}
async function expectFail(name, promise, includes) {
  try {
    await promise;
    check(name, false, "应失败但成功了");
  } catch (e) {
    check(name, !includes || String(e.message).includes(includes), `实际错误: ${e.message}`);
  }
}

try {
  spawnServer();
  const health = await waitHealth();
  check("health 版本为（当前版本）", health.version === CUR, JSON.stringify(health));

  const login = await action("login", { account: "admin", password: "admin123456" });
  await action("changeAccountPassword", {
    sessionToken: login.sessionToken, currentPassword: "admin123456",
    newPassword: "admin-pass-230", confirmPassword: "admin-pass-230",
  });
  const admin = login.sessionToken;
  await action("createAccount", {
    sessionToken: admin, account: "13800008888", name: "小李",
    role: "agent", password: "agent-pass-230",
  });
  const agentLogin = await action("login", { account: "13800008888", password: "agent-pass-230" });
  await action("changeAccountPassword", {
    sessionToken: agentLogin.sessionToken, currentPassword: "agent-pass-230",
    newPassword: "agent-pass-231", confirmPassword: "agent-pass-231",
  });
  const agent = agentLogin.sessionToken;

  const kb = async () => (await action("listKnowledge", { sessionToken: admin })).items;
  const byQ = async (q) => (await kb()).find((k) => k.question === q);

  // 既有条目 A（将被覆盖）、B（无关，不应受影响）
  const a = await action("saveKnowledge", {
    sessionToken: admin, question: "退货运费谁承担？", answer: "原答案：买家承担。",
    category: "售后", enabled: false,
  });
  await action("saveKnowledge", {
    sessionToken: admin, question: "营业时间？", answer: "每天 9 点到 18 点。",
    category: "通用", enabled: true,
  });

  // 旧版本导入记录（detail_saved=0，无快照）：直接写库模拟升级前数据
  {
    const db = new Database(join(dataDir, "juzhong.db"));
    db.run(
      "INSERT INTO knowledge_imports (file_name,total_entries,imported_count,skipped_count,overwritten_count,operator,created_at) VALUES (?,?,?,?,?,?,?)",
      ["旧版导入.txt", 2, 2, 0, 0, "管理员", Date.now() - 86400000],
    );
    db.close();
  }
  let history = (await action("listKnowledgeImports", { sessionToken: admin })).items;
  const legacy = history.find((h) => h.fileName === "旧版导入.txt");
  check("旧记录标记不可撤销（无快照）",
    !!legacy && legacy.canUndo === false && legacy.legacyNoSnapshot === true && legacy.undoneAt === null,
    JSON.stringify(legacy));
  await expectFail("旧记录整批撤销被拒并说明原因",
    action("undoKnowledgeImport", { sessionToken: admin, importId: legacy.id }), "未保存条目快照");

  // 批次一：新增 X + 覆盖 A + 跳过 Y
  const batch1 = await action("confirmKnowledgeFileImport", {
    sessionToken: admin, fileName: "faq-v230.txt",
    items: [
      { question: "发票怎么开？", answer: "订单页自助开票。", category: "财务", action: "import", duplicateOfId: null },
      { question: "退货运费谁承担？", answer: "新答案：商家承担。", category: "售后政策", action: "overwrite", duplicateOfId: a.id },
      { question: "跳过的问题？", answer: "不应落库。", category: "通用", action: "skip", duplicateOfId: null },
    ],
  });
  check("批次一导入计数（新增1/跳过1/覆盖1）",
    batch1.imported === 1 && batch1.skipped === 1 && batch1.overwritten === 1, JSON.stringify(batch1));
  check("覆盖生效且跳过未落库",
    (await byQ("退货运费谁承担？"))?.answer === "新答案：商家承担。"
    && !(await byQ("跳过的问题？")));
  history = (await action("listKnowledgeImports", { sessionToken: admin })).items;
  const h1 = history.find((h) => h.id === batch1.importId);
  check("新批次可撤销", !!h1 && h1.canUndo === true && h1.legacyNoSnapshot === false, JSON.stringify(h1));

  await expectFail("普通客服不能整批撤销",
    action("undoKnowledgeImport", { sessionToken: agent, importId: batch1.importId }), "管理员");
  await expectFail("未登录不能整批撤销",
    action("undoKnowledgeImport", { sessionToken: "", importId: batch1.importId }));
  await expectFail("不存在的导入记录撤销被拒",
    action("undoKnowledgeImport", { sessionToken: admin, importId: 999999 }), "找不到这条导入记录");

  // 导入后人工改 X，再撤销：X 保留、A 还原（含启用状态与分类）
  const x = await byQ("发票怎么开？");
  await action("saveKnowledge", {
    sessionToken: admin, id: x.id, question: "发票怎么开？",
    answer: "人工改后：联系客服开票。", category: "财务", enabled: true,
  });
  const undo1 = await action("undoKnowledgeImport", { sessionToken: admin, importId: batch1.importId });
  check("撤销计数（删除0/还原1/保留人工改动1/已删0）",
    undo1.removed === 0 && undo1.restored === 1 && undo1.keptEdited === 1 && undo1.alreadyGone === 0,
    JSON.stringify(undo1));
  const aAfter = await byQ("退货运费谁承担？");
  check("被覆盖条目还原为导入前内容/分类/启用状态",
    aAfter?.answer === "原答案：买家承担。" && aAfter?.category === "售后" && aAfter?.enabled === false,
    JSON.stringify(aAfter));
  check("人工改过的条目保留不回滚",
    (await byQ("发票怎么开？"))?.answer === "人工改后：联系客服开票。");
  check("无关条目不受撤销影响", (await byQ("营业时间？"))?.answer === "每天 9 点到 18 点。");
  await expectFail("已撤销批次不能重复撤销",
    action("undoKnowledgeImport", { sessionToken: admin, importId: batch1.importId }), "已经撤销过");
  history = (await action("listKnowledgeImports", { sessionToken: admin })).items;
  const h1After = history.find((h) => h.id === batch1.importId);
  check("导入记录带撤销结果（操作人/计数）",
    !!h1After && h1After.canUndo === false && !!h1After.undoneAt
    && h1After.undoRestored === 1 && h1After.undoKept === 1, JSON.stringify(h1After));

  // 批次二：新增 P、Q + 再覆盖 A；撤销前手动删 Q
  const batch2 = await action("confirmKnowledgeFileImport", {
    sessionToken: admin, fileName: "faq2-v230.txt",
    items: [
      { question: "保修多久？", answer: "整机保修一年。", category: "售后", action: "import", duplicateOfId: null },
      { question: "配送范围？", answer: "全国配送。", category: "物流", action: "import", duplicateOfId: null },
      { question: "退货运费谁承担？", answer: "二版答案：满额包邮。", category: "售后", action: "overwrite", duplicateOfId: a.id },
    ],
  });
  const qEntry = await byQ("配送范围？");
  await action("deleteKnowledge", { sessionToken: admin, id: qEntry.id });
  const undo2 = await action("undoKnowledgeImport", { sessionToken: admin, importId: batch2.importId });
  check("撤销计数（删除1/还原1/保留0/已删1）",
    undo2.removed === 1 && undo2.restored === 1 && undo2.keptEdited === 0 && undo2.alreadyGone === 1,
    JSON.stringify(undo2));
  check("本批新增被删除、覆盖再次还原",
    !(await byQ("保修多久？")) && (await byQ("退货运费谁承担？"))?.answer === "原答案：买家承担。");

  // 全跳过批次：无可撤销内容，界面不可撤销；服务端撤销为零计数不报错
  const batch3 = await action("confirmKnowledgeFileImport", {
    sessionToken: admin, fileName: "all-skip.txt",
    items: [
      { question: "营业时间？", answer: "每天 9 点到 18 点。", category: "通用", action: "skip", duplicateOfId: null },
    ],
  });
  history = (await action("listKnowledgeImports", { sessionToken: admin })).items;
  const h3 = history.find((h) => h.id === batch3.importId);
  check("全跳过批次不可撤销（无落库条目）", !!h3 && h3.canUndo === false && h3.legacyNoSnapshot === false);
  const undo3 = await action("undoKnowledgeImport", { sessionToken: admin, importId: batch3.importId });
  check("全跳过批次撤销零计数", undo3.removed === 0 && undo3.restored === 0 && undo3.keptEdited === 0);

  // 覆盖目标已删退化为新增：撤销应删掉这条新增
  const batch4 = await action("confirmKnowledgeFileImport", {
    sessionToken: admin, fileName: "fallback.txt",
    items: [
      { question: "会员积分规则？", answer: "消费 1 元积 1 分。", category: "会员", action: "overwrite", duplicateOfId: 999998 },
    ],
  });
  check("覆盖目标不存在退化新增", batch4.imported === 1 && batch4.overwritten === 0, JSON.stringify(batch4));
  const undo4 = await action("undoKnowledgeImport", { sessionToken: admin, importId: batch4.importId });
  check("退化新增撤销被删除", undo4.removed === 1 && !(await byQ("会员积分规则？")));

  // 重启：迁移幂等、撤销记录持久
  await stopServer();
  spawnServer();
  const health2 = await waitHealth();
  check("重启后版本仍为（当前版本）（迁移幂等）", health2.version === CUR);
  const login2 = await action("login", { account: "admin", password: "admin-pass-230" });
  history = (await action("listKnowledgeImports", { sessionToken: login2.sessionToken })).items;
  check("重启后导入/撤销记录持久",
    history.length >= 5 && history.some((h) => h.id === batch1.importId && !!h.undoneAt),
    `共 ${history.length} 条`);

  console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
  if (failed > 0) process.exitCode = 1;
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
