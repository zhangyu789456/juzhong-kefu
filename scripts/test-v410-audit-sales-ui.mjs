// v4.1.0 回归：全文检索补内部备注与工单处理备注。
// 改前实测（v4.0.9 本地服务）：内部备注「订单号 ZXQW410NOTE
// 承诺周五回访」、工单备注「批次 KLMN410TICKET」与中文跟进
// 要点 searchAll 三条全 total=0——全局搜索只索引消息/工单/
// 知识库，备注里的跟进记录搜不到。现 note/ticketNote 进全文
// 检索（迁移 0045 触发器+全量回填，工单只认 type=note 事件），
// 删除连带撤下，演示标演示，访客永不可搜。运行前先 bun run build。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.1.0", JSON.parse(read("package.json")).version === "4.1.0");
check("update-core CURRENT_VERSION 4.1.0",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.1.0"'));
const site = read("website/index.html");
check("官网 v4.1.0 与 v4.1<em>.0</em> 且无旧版",
  site.includes("v4.1.0") && site.includes("v4.1<em>.0</em>") && !site.includes("v4.0.9"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.1.0",
  readme.includes("当前版本：**v4.1.0**") && readme.includes("## v4.1.0 发布说明")
  && readme.includes("drizzle/0001–0045"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.1.0",
  actions.indexOf('version: "4.1.0"') > 0
  && actions.indexOf('version: "4.1.0"') < actions.indexOf('version: "4.0.9"'));
check("AGENTS.md v4.1.0 口径行",
  read("AGENTS.md").includes("（v4.1.0）：全文检索备注唯一口径"));
check("迁移 0045 两份同步且含触发器与全量回填",
  read("drizzle/0045_search_notes.sql") === read("migrations/0045_search_notes.sql")
  && read("drizzle/0045_search_notes.sql").includes("search_note_insert")
  && read("drizzle/0045_search_notes.sql").includes("WHEN NEW.type = 'note'")
  && read("drizzle/0045_search_notes.sql").includes("DELETE FROM search_fts"));
check("kind 编码 5 类且 rowid 改 ref_id*8",
  actions.includes("note: 3, ticketNote: 4")
  && actions.includes("id * 8 + code") && !actions.includes("id * 4 + code"));
const app = read("client/src/App.tsx");
check("前端搜索明示内部备注/工单备注并标标签",
  app.includes("内部备注 / 工单备注")
  && app.includes('item.kind === "note" ? "内部备注"')
  && app.includes('item.kind === "ticketNote" ? "工单备注"'));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v410-"));
const port = 41070 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const start = () => {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass123!" },
    stdio: ["ignore", "pipe", "pipe"] });
};
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const waitHealth = async () => {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return await r.json(); } catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
};
try {
  start();
  const health = await waitHealth();
  check("/health 版本 4.1.0", health?.version === "4.1.0", JSON.stringify(health));
  const login = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  await action("changeAccountPassword", { sessionToken: login.sessionToken,
    currentPassword: "TestPass123!", newPassword: "AdminPass456!",
    confirmPassword: "AdminPass456!" });
  const S = { sessionToken: login.sessionToken };
  const search = async (keyword, kinds) =>
    dataOf(await action("searchAll", { ...S, keyword, ...(kinds ? { kinds } : {}) }));

  const v = dataOf(await action("visitorStart", { visitorName: "访客410甲" }));
  const note = dataOf(await action("addInternalNote", { ...S,
    conversationId: v.id,
    body: "跟进要点：客户订单号 ZXQW410NOTE 已核对，承诺周五回访" }));
  const ticket = dataOf(await action("saveTicket", { ...S,
    title: "工单410标题", description: "描述410", contact: "",
    priority: "普通", conversationId: v.id }));
  await action("addTicketNote", { ...S, id: ticket.id, agentName: "admin",
    body: "处理记录：已联系仓库核查批次 KLMN410TICKET" });

  // A：内部备注可搜（改前 total=0），带 kind/会话/作者明示
  const a = await search("ZXQW410NOTE");
  check("内部备注订单号可搜（改前 0 条）",
    a.total === 1 && a.items[0]?.kind === "note"
    && a.items[0]?.conversationId === v.id
    && a.items[0]?.title === "访客410甲"
    && a.items[0]?.meta.includes("内部备注")
    && a.items[0]?.meta.includes("访客不可见")
    && a.items[0]?.snippet.includes("ZXQW410NOTE"),
    JSON.stringify(a));
  const a2 = await search("承诺周五回访");
  check("内部备注中文跟进要点可搜",
    a2.items.some((i) => i.kind === "note" && i.id === note.id),
    JSON.stringify(a2));

  // B：工单处理备注可搜，标题为工单标题
  const b = await search("KLMN410TICKET");
  check("工单备注批次号可搜（改前 0 条）",
    b.total === 1 && b.items[0]?.kind === "ticketNote"
    && b.items[0]?.title === "工单410标题"
    && b.items[0]?.conversationId === v.id
    && b.items[0]?.meta.includes("工单备注"),
    JSON.stringify(b));

  // C：kinds 过滤口径（旧客户端只传三类不回备注、新类可单独查）
  const c1 = await search("ZXQW410NOTE", ["message", "ticket", "knowledge"]);
  const c2 = await search("KLMN410TICKET", ["note"]);
  const c3 = await search("KLMN410TICKET", ["ticketNote"]);
  check("kinds 过滤：旧三类不回备注、单类精确",
    c1.total === 0 && c2.total === 0 && c3.total === 1,
    JSON.stringify({ c1: c1.total, c2: c2.total, c3: c3.total }));

  // D：原三类搜索不回归（消息/知识库）
  await action("visitorSend", { conversationId: v.id,
    visitorToken: v.visitorToken, body: "访客消息标记 MSG410BODY 在这里" });
  await action("saveKnowledge", { ...S, question: "知识标记 KB410Q 怎么处理",
    category: "售后", answer: "KB410Q 的答案" });
  const d1 = await search("MSG410BODY");
  const d2 = await search("KB410Q");
  check("消息/知识库搜索不回归",
    d1.items.some((i) => i.kind === "message")
    && d2.items.some((i) => i.kind === "knowledge"),
    JSON.stringify({ d1: d1.items.map((i) => i.kind), d2: d2.items.map((i) => i.kind) }));

  // E：访客不可搜内部备注（无会话/访客令牌冒充均拒绝）
  const e1 = await action("searchAll", { keyword: "ZXQW410NOTE" });
  const e2 = await action("searchAll",
    { sessionToken: v.visitorToken, keyword: "ZXQW410NOTE" });
  check("访客不可搜内部备注",
    e1.status >= 400 && e2.status >= 400
    && !JSON.stringify(e1.body).includes("ZXQW410NOTE"),
    JSON.stringify({ e1: e1.status, e2: e2.status }));

  // F：演示备注标演示
  await action("loadDemo", { ...S });
  const list = dataOf(await action("listConversations",
    { ...S, includeDemo: true }));
  const demoConv = (list.items ?? list.conversations ?? [])
    .find((c) => c.isDemo);
  check("演示会话可定位", Boolean(demoConv), JSON.stringify(Object.keys(list)));
  if (demoConv) {
    await action("addInternalNote", { ...S, conversationId: demoConv.id,
      body: "演示备注标记 DEMO410NOTE" });
    const f = await search("DEMO410NOTE");
    check("演示内部备注搜索标演示",
      f.items.some((i) => i.kind === "note" && i.isDemo === true),
      JSON.stringify(f.items));
  }

  // G：删内部备注后索引撤下；删工单后工单备注撤下
  await action("deleteInternalNote", { ...S, id: note.id });
  const g1 = await search("ZXQW410NOTE");
  check("删内部备注后搜不到", g1.total === 0, JSON.stringify(g1));
  await action("deleteTicket", { ...S, id: ticket.id });
  const g2 = await search("KLMN410TICKET");
  check("删工单后工单备注搜不到", g2.total === 0, JSON.stringify(g2));

  // H：存量回填——模拟旧库（清索引+撤销 0045 登记）重启，
  // 迁移重跑全量登记，存量备注/消息重新可搜
  const v2 = dataOf(await action("visitorStart", { visitorName: "访客410乙" }));
  await action("addInternalNote", { ...S, conversationId: v2.id,
    body: "存量备注标记 OLD410NOTE 待回填" });
  proc.kill();
  await new Promise((r) => setTimeout(r, 600));
  const db = new Database(join(work, "data", "juzhong.db"));
  db.exec("DELETE FROM search_fts; DELETE FROM search_dirty;"
    + " DELETE FROM __migrations WHERE name = '0045_search_notes.sql';");
  db.close();
  start();
  const health2 = await waitHealth();
  check("模拟旧库重启健康", health2?.version === "4.1.0", JSON.stringify(health2));
  const h1 = await search("OLD410NOTE");
  const h2 = await search("MSG410BODY");
  check("存量备注与消息迁移回填后可搜",
    h1.items.some((i) => i.kind === "note")
    && h2.items.some((i) => i.kind === "message"),
    JSON.stringify({ h1: h1.items.map((i) => i.kind), h2: h2.items.map((i) => i.kind) }));
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
