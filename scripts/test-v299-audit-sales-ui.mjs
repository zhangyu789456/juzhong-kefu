/* v2.9.9 审计/UI/售卖回归：客户画像未关闭工单/进行中会话优先、
   宏/敏感词/抽检规则去截断。登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};
const appSrc = read("client/src/App.tsx");
check("版本 2.9.9 多处一致", CUR === "2.9.9"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v2.9<em>.9</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("画像优先口径界面明示",
  appSrc.includes("等待/接待中优先显示 50 次")
  && appSrc.includes("未关闭优先显示 50 个"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v299-"));
const port = 29900 + Math.floor(Math.random() * 90);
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

let waitingConvId = 0, openTicketId = 0;
let lastMacroId = 0, lastWordId = 0, lastRuleId = 0;
try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR, JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  await stopServer();

  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  db.transaction(() => {
    /* 同一客户：1 条更早等待中会话 + 55 条近期已关闭 */
    const insConv = db.query(`INSERT INTO conversations
      (visitor_name, contact, status, is_demo, created_at, updated_at)
      VALUES ('画像客户', 'profile@example.com', ?, 0, ?, ?) RETURNING id`);
    waitingConvId = insConv.get("waiting", now - 9000000, now - 9000000).id;
    for (let i = 0; i < 55; i++) insConv.get("closed", now + i, now + i);
    /* 同一客户：1 张更早待处理工单 + 55 张近期已解决 */
    const insTk = db.query(`INSERT INTO tickets
      (title, contact, status, is_demo, created_at, updated_at)
      VALUES (?, 'profile@example.com', ?, 0, ?, ?) RETURNING id`);
    openTicketId = insTk.get("更早未关闭工单", "待处理", now - 9000000, now - 9000000).id;
    for (let i = 0; i < 55; i++) insTk.get(`已解决工单${i}`, "已解决", now + i, now + i);
    /* 宏 205 / 敏感词 1005 / 抽检规则 205：靠后条目此前不可见 */
    const insMacro = db.query(`INSERT INTO macros (name, created_at)
      VALUES (?, ?) RETURNING id`);
    for (let i = 0; i < 205; i++) lastMacroId = insMacro.get(`宏${i}`, now + i).id;
    const insWord = db.query(`INSERT INTO sensitive_words
      (word, created_at) VALUES (?, ?) RETURNING id`);
    for (let i = 0; i < 1005; i++) lastWordId = insWord.get(`敏感词${i}`, now + i).id;
    const insRule = db.query(`INSERT INTO qa_sample_rules
      (name, created_at) VALUES (?, ?) RETURNING id`);
    for (let i = 0; i < 205; i++) lastRuleId = insRule.get(`抽检规则${i}`, now + i).id;
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const profile = dataOf(await action("getCustomerProfile",
    { sessionToken: admin2, customerKey: "contact:profile@example.com" }));
  check("画像进行中会话优先入窗",
    profile.conversations?.[0]?.id === waitingConvId
    && profile.conversations?.length === 50
    && profile.conversationsTruncated === true,
    JSON.stringify({ first: profile.conversations?.[0]?.id, n: profile.conversations?.length }));
  check("画像未关闭工单优先入窗",
    profile.tickets?.[0]?.id === openTicketId
    && profile.tickets?.length === 50
    && profile.ticketsTruncated === true && profile.openTicketCount === 1,
    JSON.stringify({ first: profile.tickets?.[0]?.id, open: profile.openTicketCount }));

  const macros = dataOf(await action("listMacros", { sessionToken: admin2 }));
  check("宏去截断靠后可见",
    macros.items?.some((m) => m.id === lastMacroId)
    && macros.total === macros.items?.length && macros.truncated === false,
    JSON.stringify({ total: macros.total, n: macros.items?.length }));
  const words = dataOf(await action("listSensitiveWords", { sessionToken: admin2 }));
  check("敏感词去截断靠后可见",
    words.words?.some((w) => w.id === lastWordId)
    && words.total === words.words?.length && words.truncated === false,
    JSON.stringify({ total: words.total, n: words.words?.length }));
  const rules = dataOf(await action("listQaSampleRules", { sessionToken: admin2 }));
  check("抽检规则去截断靠后可见",
    rules.rules?.some((r) => r.id === lastRuleId)
    && rules.total === rules.rules?.length && rules.truncated === false,
    JSON.stringify({ total: rules.total, n: rules.rules?.length }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.9.9 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
