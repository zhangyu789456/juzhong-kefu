/* v2.9.2 审计/UI/售卖回归：专业版功能降档/试用到期后执行入口拦截
   （触发器/AI 质检/技能组路由）、功能截断修复、列表口径明示。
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
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};
const actionsSrc = read("server/src/actions.ts");
check("版本多处一致", CUR === CUR
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actionsSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", read("client/src/App.tsx").includes("h-[330px]")
  && read("client/src/App.tsx").includes("max-w-[420px]"));
check("功能路径无旧截断（字段定义/引导流程/技能组/抽检）",
  !actionsSrc.includes("customerFieldDefs.id))\n    .limit(100)")
  && !actionsSrc.includes("aiFlows.id)).limit(100)")
  && !actionsSrc.includes("groupMembers.id)).limit(200)")
  && !actionsSrc.includes("qaSampleRules.id)).limit(100)")
  && !actionsSrc.includes("aiQuality).limit(2000)"));
check("列表截断界面明示（黑名单/敏感词/抽检规则）",
  read("client/src/App.tsx").includes("请搜索缩小范围定位解除")
  && read("client/src/App.tsx").includes("请搜索缩小范围定位停用/删除")
  && read("client/src/App.tsx").includes("靠后的规则在此不可见"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v292-"));
const port = 29200 + Math.floor(Math.random() * 800);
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
const bodiesOf = async (admin, id) => {
  const d = dataOf(await action("getConversation", { sessionToken: admin, id }));
  return (d.messages ?? []).map((m) => m.body ?? "").join("\n");
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR, JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录（试用期专业版可用）", Boolean(admin));

  /* 试用期内建触发器 + 技能组，验证专业版正常执行 */
  const rule = await action("createTriggerRule", {
    sessionToken: admin, name: "降档测试规则", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["紫水晶触发词"] }],
    actions: [{ type: "auto_reply", body: "触发器自动回复唯一文案", bodiesByLocale: {} }],
  });
  check("试用期可建触发器", rule.status < 400, JSON.stringify(rule.body).slice(0, 200));
  const conv1 = dataOf(await action("visitorStart", { visitorName: "试用访客" }));
  await action("visitorSend", {
    conversationId: conv1.id, visitorToken: conv1.visitorToken, body: "紫水晶触发词咨询",
  });
  check("试用期触发器正常自动回复",
    (await bodiesOf(admin, conv1.id)).includes("触发器自动回复唯一文案"));

  const words = dataOf(await action("listSensitiveWords", { sessionToken: admin }));
  const block = dataOf(await action("listBlocklist", { sessionToken: admin }));
  const qaRules = dataOf(await action("listQaSampleRules", { sessionToken: admin }));
  check("黑名单/敏感词/抽检规则列表回 total/truncated 口径",
    typeof words.total === "number" && words.truncated === false && words.limit === 1000
    && typeof block.total === "number" && block.truncated === false && block.limit === 500
    && typeof qaRules.total === "number" && qaRules.truncated === false && qaRules.limit === 200,
    JSON.stringify({ w: words.total, b: block.total, q: qaRules.total }));

  /* 模拟试用到期：停服改 settings.trialStartedAt 为 30 天前再重启 */
  await stopServer();
  const db = new Database(join(dataDir, "juzhong.db"));
  const row = db.query("SELECT data FROM settings WHERE id = 1").get();
  const settings = JSON.parse(row.data);
  settings.trialStartedAt = new Date(Date.now() - 30 * 86400000).toISOString();
  db.query("UPDATE settings SET data = ? WHERE id = 1").run(JSON.stringify(settings));
  db.close();
  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("试用到期后管理员仍可登录", Boolean(admin2));

  const conv2 = dataOf(await action("visitorStart", {
    visitorName: "降档访客", routingGroup: "售后组",
  }));
  await action("visitorSend", {
    conversationId: conv2.id, visitorToken: conv2.visitorToken, body: "紫水晶触发词咨询",
  });
  check("降档后存量触发器不再执行（不白用专业版）",
    !(await bodiesOf(admin2, conv2.id)).includes("触发器自动回复唯一文案"));
  const list = dataOf(await action("listConversations", { sessionToken: admin2 }));
  const row2 = (list.items ?? list.conversations ?? []).find((c) => c.id === conv2.id);
  check("降档后技能组路由不生效", !row2 || !row2.routingGroup,
    JSON.stringify(row2 ?? {}).slice(0, 200));

  await action("updateConversation", {
    sessionToken: admin2, id: conv2.id, status: "closed",
  });
  const db2 = new Database(join(dataDir, "juzhong.db"), { readonly: true });
  const qa = db2.query(
    "SELECT COUNT(*) AS c FROM ai_quality WHERE conversation_id = ?").get(conv2.id);
  db2.close();
  check("降档后关闭会话不写入 AI 质检队列", Number(qa?.c ?? -1) === 0,
    JSON.stringify(qa));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.9.2 审计售卖UI回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
