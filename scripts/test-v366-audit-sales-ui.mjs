/* v3.6.6 审计/UI/售卖回归：全局搜索认别名问法与图片文字
   （改前实测：知识条目带别名「碎屏险怎么赔366」时知识库页
   按别名搜到 1 条、工作台全局搜索同词 0 条；只改 aliases
   列加别名后 search_dirty 无登记、全局搜索仍 0 条；模拟
   OCR 提取落库只写 ocr_text 后 search_dirty 同样无登记、
   全局搜索提取文字 0 条。根源是别名问法（迁移 0030）与
   OCR 文字（迁移 0036）都是全文检索（迁移 0023）之后才加
   的字段，索引分词与更新触发器列都没接上）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。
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
check("版本 3.6.6 多处一致", CUR === "3.6.6"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.6<em>.6</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.6.6）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("迁移 0043 双份一致", read("drizzle/0043_search_alias_ocr.sql")
  === read("migrations/0043_search_alias_ocr.sql")
  && read("drizzle/0043_search_alias_ocr.sql")
    .includes("AFTER UPDATE OF question, answer, category, aliases")
  && read("drizzle/0043_search_alias_ocr.sql")
    .includes("AFTER UPDATE OF body, sender, conversation_id, ocr_text"));
check("别名搜索接线", actSrc.includes("别名问法：${kbAliases.join")
  && appSrc.includes("知识库含别名问法")
  && appSrc.includes("图片提取文字"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v366-"));
const port = 36600 + Math.floor(Math.random() * 80);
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
  const dbExec = (sql, ...params) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    const out = db.query(sql).all(...params);
    db.close();
    return out;
  };
  const search = async (keyword) =>
    dataOf(await action("searchAll", { ...S, keyword }));

  /* ---- A 新建带别名：全局搜索与知识页同口径 ---- */
  const kbA = dataOf(await action("saveKnowledge", { ...S,
    question: "保修政策说明366", answer: "整机保修一年366",
    category: "售后366", aliases: ["碎屏险怎么赔366"], enabled: true }));
  check("带别名知识保存", Boolean(kbA.id), JSON.stringify(kbA));
  const listA = dataOf(await action("listKnowledge",
    { ...S, search: "碎屏险怎么赔366" }));
  check("知识页按别名搜到", listA.total === 1, JSON.stringify(listA).slice(0, 300));
  const hitA = await search("碎屏险怎么赔366");
  check("全局搜索按别名搜到（改前 0 条）", hitA.total === 1
    && hitA.items[0]?.kind === "knowledge"
    && hitA.items[0]?.id === kbA.id, JSON.stringify(hitA));
  check("命中片段明示别名", hitA.items[0]?.snippet.includes("别名问法")
    && hitA.items[0]?.snippet.includes("碎屏险怎么赔366"),
    JSON.stringify(hitA.items[0]));
  check("按问题搜仍命中", (await search("保修政策说明366")).total === 1);
  check("别名+答案多词 AND 命中",
    (await search("碎屏险怎么赔366 整机保修一年366")).total === 1);
  check("无关词不误报", (await search("不存在的词366")).total === 0);

  /* ---- B 只改别名列：触发器登记、删别名不留幽灵 ---- */
  const kbB = dataOf(await action("saveKnowledge", { ...S,
    question: "延保说明366", answer: "延保一年366",
    category: "售后366", aliases: [], enabled: true }));
  check("无别名条目按问题命中（先排空索引）",
    (await search("延保说明366")).total === 1);
  await action("saveKnowledge", { ...S, id: kbB.id,
    question: "延保说明366", answer: "延保一年366",
    category: "售后366", aliases: ["碎屏延保366"], enabled: true });
  const dirtyB = dbExec(
    "SELECT kind, ref_id FROM search_dirty WHERE kind='knowledge' AND ref_id=?",
    kbB.id);
  check("只改别名登记重索引（改前无登记）", dirtyB.length === 1,
    JSON.stringify(dirtyB));
  check("只加别名后全局搜索命中",
    (await search("碎屏延保366")).total === 1);
  await action("saveKnowledge", { ...S, id: kbB.id,
    question: "延保说明366", answer: "延保一年366",
    category: "售后366", aliases: [], enabled: true });
  check("删别名后旧词不再命中", (await search("碎屏延保366")).total === 0);
  check("删别名后按问题仍命中", (await search("延保说明366")).total === 1);

  /* ---- C OCR 文字：落库登记、清空/撤回不留幽灵 ---- */
  const conv = dataOf(await action("visitorStart",
    { visitorName: "搜索访客366", contact: "13800000366" }));
  check("访客建会话", Boolean(conv.id), JSON.stringify(conv).slice(0, 200));
  await action("visitorSend", { conversationId: conv.id,
    visitorToken: conv.visitorToken, body: "图片里写了什么366" });
  const detail = dataOf(await action("getConversation", { ...S, id: conv.id }));
  const msg = (detail.messages ?? []).find((m) => m.body === "图片里写了什么366");
  check("访客消息落库", Boolean(msg?.id), JSON.stringify(detail).slice(0, 300));
  check("消息正文可搜（先排空索引）",
    (await search("图片里写了什么366")).total === 1);
  /* finishOcr 的真实写形状：只写 ocr_status/ocr_text/ocr_at */
  dbExec("UPDATE messages SET ocr_status='done', ocr_text=?, ocr_at=? WHERE id=?",
    "发票抬头独特词366", Date.now(), msg.id);
  const dirtyC = dbExec(
    "SELECT kind, ref_id FROM search_dirty WHERE kind='message' AND ref_id=?",
    msg.id);
  check("OCR 落库登记重索引（改前无登记）", dirtyC.length === 1,
    JSON.stringify(dirtyC));
  const hitC = await search("发票抬头独特词366");
  check("全局搜索 OCR 文字命中（改前 0 条）", hitC.total === 1
    && hitC.items[0]?.kind === "message"
    && hitC.items[0]?.conversationId === conv.id, JSON.stringify(hitC));
  /* extractImageText 未配置清文字的写形状：只清 ocr 字段 */
  dbExec("UPDATE messages SET ocr_status='not_configured', ocr_text='', ocr_at=? WHERE id=?",
    Date.now(), msg.id);
  check("OCR 文字清空后不再命中",
    (await search("发票抬头独特词366")).total === 0);
  dbExec("UPDATE messages SET ocr_status='done', ocr_text=?, ocr_at=? WHERE id=?",
    "发票抬头独特词366", Date.now(), msg.id);
  check("OCR 文字恢复后重新命中",
    (await search("发票抬头独特词366")).total === 1);
  const recall = await action("recallMessage", {
    visitorToken: conv.visitorToken, messageId: msg.id,
    conversationId: conv.id });
  check("访客撤回消息", recall.status === 200, JSON.stringify(recall.body));
  check("撤回后 OCR 旧词不再命中",
    (await search("发票抬头独特词366")).total === 0);
  check("撤回后正文旧词不再命中",
    (await search("图片里写了什么366")).total === 0);

  /* ---- D 存量回填：删索引行+迁移记录重启重跑 0043 ---- */
  const trig = dbExec(
    "SELECT name, sql FROM sqlite_master WHERE type='trigger' AND name IN ('search_knowledge_update','search_msg_update')");
  check("触发器含新列", trig.length === 2
    && trig.some((t) => t.sql.includes("aliases"))
    && trig.some((t) => t.sql.includes("ocr_text")), JSON.stringify(trig));
  await stopServer();
  dbExec("DELETE FROM search_fts WHERE kind='knowledge'");
  dbExec("DELETE FROM __migrations WHERE name='0043_search_alias_ocr.sql'");
  startServer();
  const health2 = await waitHealth();
  check("重跑迁移后服务正常", health2?.ok && health2?.version === CUR,
    JSON.stringify(health2));
  admin = dataOf(await action("login",
    { account: "admin", password: "AgentPass456!" })).sessionToken;
  check("重启后管理员登录", Boolean(admin));
  const S2 = { sessionToken: admin };
  const hitD = dataOf(await action("searchAll",
    { ...S2, keyword: "碎屏险怎么赔366" }));
  check("存量回填后别名仍可搜", hitD.total === 1
    && hitD.items[0]?.id === kbA.id, JSON.stringify(hitD));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.6.6: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
