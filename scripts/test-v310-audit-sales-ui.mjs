/* v3.1.0 审计/UI/售卖回归：知识库/未匹配/FAQ 候选/操作记录/
   敏感词日志搜索大小写不敏感 + 客户文本字段筛选同口径 +
   配置列表（宏/触发器/流程/技能组/抽检规则）搜索。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.1.0 多处一致", CUR === "3.1.0"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.1<em>.0</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("五处配置列表搜索 + 过期截断提示已清",
  ["搜索宏", "搜索触发器规则", "搜索引导流程", "搜索技能组", "搜索抽检规则"]
    .every((x) => appSrc.includes(`aria-label="${x}"`))
  && appSrc.includes("function configSearchHit")
  && !appSrc.includes("列表仅显示团队/个人各最新 300 条")
  && !appSrc.includes("上方搜索与分类只在已显示范围内"));
check("服务端无裸 instr 大小写敏感搜索残留",
  !/instr\(\$\{schema\.(knowledge|unmatchedQuestions|faqCandidates|accountEvents|sensitiveLogs)\./.test(actSrc));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v310-"));
const port = 31000 + Math.floor(Math.random() * 90);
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
  const admin0 = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin0));
  await stopServer();

  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  let fieldId = 0;
  db.transaction(() => {
    db.query(`INSERT INTO knowledge (question, answer, category, aliases,
      created_at, updated_at) VALUES (?, ?, 'Support', '[]', ?, ?)`)
      .run("How to Reset PASSWORD?", "Open Settings page", now, now);
    db.query(`INSERT INTO unmatched_questions (question, normalized, reason,
      status, count, first_at, last_at, created_at, updated_at)
      VALUES (?, ?, 'no_match', 'pending', 3, ?, ?, ?, ?)`)
      .run("Where is my INVOICE copy?", "where is my invoice copy",
        now, now, now, now);
    db.query(`INSERT INTO faq_candidates (question, normalized, answer,
      category, source_type, status, created_at, updated_at)
      VALUES (?, ?, ?, 'Billing', 'local_rule', 'pending', ?, ?)`)
      .run("REFUND timeline?", "refund timeline", "3-5 business days", now, now);
    db.query(`INSERT INTO account_events (actor, target, action, detail, created_at)
      VALUES ('AliceAdmin', 'BobAgent', 'RESET_PASSWORD', 'via console', ?)`)
      .run(now);
    db.query(`INSERT INTO sensitive_logs (conversation_id, message_id, sender,
      word, action, operator, created_at)
      VALUES (1, 0, 'visitor', 'BadWordXYZ', 'flagged', 'CarolAgent', ?)`)
      .run(now);
    db.query(`INSERT INTO conversations (visitor_name, contact, channel, status,
      is_demo, created_at, updated_at)
      VALUES ('客户甲', 'CaseUser@Example.com', '网站', 'closed', 0, ?, ?)`)
      .run(now, now);
    fieldId = Number(db.query(`INSERT INTO customer_field_defs
      (name, type, created_at, updated_at) VALUES ('Company', 'text', ?, ?)
      RETURNING id`).get(now, now).id);
    db.query(`INSERT INTO customer_field_values
      (customer_key, field_id, value, updated_by, updated_at)
      VALUES ('contact:caseuser@example.com', ?, 'AcmeCorp Ltd', 'test', ?)`)
      .run(fieldId, now);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin));
  const S = { sessionToken: admin };

  const kbLow = dataOf(await action("listKnowledge", { ...S, search: "password" }));
  const kbUp = dataOf(await action("listKnowledge", { ...S, search: "SETTINGS" }));
  check("知识库搜索大小写不敏感（小写搜大写/大写搜小写）",
    kbLow.total >= 1 && kbUp.total >= 1,
    JSON.stringify([kbLow.total, kbUp.total]));
  const um = dataOf(await action("listUnmatchedQuestions",
    { ...S, status: "all", search: "invoice" }));
  check("未匹配问题小写搜大写 INVOICE", um.total >= 1, JSON.stringify(um.total));
  const faq = dataOf(await action("listFaqCandidates",
    { ...S, status: "all", search: "refund" }));
  check("FAQ 候选小写搜大写 REFUND", faq.total >= 1, JSON.stringify(faq.total));
  const ev = dataOf(await action("listAccountEvents", { ...S, search: "aliceadmin" }));
  const ev2 = dataOf(await action("listAccountEvents", { ...S, search: "reset_password" }));
  check("操作记录搜索大小写不敏感", ev.total >= 1 && ev2.total >= 1,
    JSON.stringify([ev.total, ev2.total]));
  const sl = dataOf(await action("listSensitiveLogs", { ...S, search: "badwordxyz" }));
  const sl2 = dataOf(await action("listSensitiveLogs", { ...S, search: "CAROLAGENT" }));
  check("敏感词日志搜索大小写不敏感", sl.total >= 1 && sl2.total >= 1,
    JSON.stringify([sl.total, sl2.total]));
  const cust = dataOf(await action("listCustomers",
    { ...S, fieldId, fieldValue: "acmecorp" }));
  check("客户文本字段筛选小写搜 AcmeCorp", cust.total >= 1,
    JSON.stringify(cust));
  const kbNone = dataOf(await action("listKnowledge", { ...S, search: "不存在词xyz" }));
  check("无匹配仍为 0（不误报）", kbNone.total === 0 && kbNone.grandTotal >= 1,
    JSON.stringify([kbNone.total, kbNone.grandTotal]));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.1.0 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
