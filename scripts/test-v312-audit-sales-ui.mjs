/* v3.1.2 审计/UI/售卖回归：日期筛选纯日期含结束日全天 +
   工作台搜索补接待客服/技能组/来源页面 + 触发器标签条件
   大小写不敏感。登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.1.2 多处一致", CUR === "3.1.2"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.1<em>.2</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("服务端日期/搜索/标签口径已改",
  actSrc.includes("86400000 - 1")
  && actSrc.includes("instr(lower(${cv.assignee}), ${searchNeedle})")
  && actSrc.includes("tags.includes(t.trim().toLowerCase())")
  && appSrc.includes("c.assignee, c.routingGroup, c.sourcePage"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v312-"));
const port = 31200 + Math.floor(Math.random() * 90);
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

  // 本地日界：固定日正午与当晚 23 点各一条，次日一条
  const day = new Date(2026, 11, 10);
  const noon = day.getTime() + 12 * 3600000;
  const late = day.getTime() + 23 * 3600000;
  const nextDay = day.getTime() + 86400000 + 3600000;
  const db = new Database(join(dataDir, "juzhong.db"));
  db.transaction(() => {
    const ins = db.query(`INSERT INTO conversations
      (visitor_name, contact, channel, status, assignee, routing_group,
       source_page, is_demo, created_at, updated_at)
      VALUES (?, '', '网站', 'closed', ?, ?, ?, 0, ?, ?)`);
    ins.run("正午访客312", "AliceAgent", "SalesGroup", "https://x.example/Pricing", noon, noon);
    ins.run("深夜访客312", "BobAgent", "SupportGroup", "https://x.example/help", late, late);
    ins.run("次日访客312", "AliceAgent", "SalesGroup", "https://x.example/pricing", nextDay, nextDay);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin));
  const S = { sessionToken: admin };

  const sameDay = dataOf(await action("exportConversationsCsv",
    { ...S, from: "2026-12-10", to: "2026-12-10" }));
  check("纯日期起止同日含正午与深夜、不含次日",
    sameDay.count === 2 && sameDay.csv.includes("正午访客312")
    && sameDay.csv.includes("深夜访客312")
    && !sameDay.csv.includes("次日访客312"), JSON.stringify(sameDay.count));
  const badDay = await action("exportConversationsCsv",
    { ...S, from: "2026-02-30", to: "" });
  check("非法纯日期明确报错", badDay.status >= 400
    || JSON.stringify(badDay.body).includes("格式不正确"),
    JSON.stringify(badDay).slice(0, 300));

  const byAgent = dataOf(await action("listConversations",
    { ...S, search: "aliceagent", includeDemo: false }));
  check("工作台搜接待客服名命中其会话",
    byAgent.total === 2
    && byAgent.conversations.every((c) => c.assignee === "AliceAgent"),
    JSON.stringify([byAgent.total,
      byAgent.conversations?.map((c) => c.visitorName)]));
  const byGroup = dataOf(await action("listConversations",
    { ...S, search: "supportgroup", includeDemo: false }));
  const byPage = dataOf(await action("listConversations",
    { ...S, search: "/PRICING", includeDemo: false }));
  check("工作台搜技能组/来源页面大小写不敏感",
    byGroup.total === 1 && byPage.total === 2,
    JSON.stringify([byGroup.total, byPage.total]));

  const rule = dataOf(await action("createTriggerRule", { ...S,
    name: "标签大小写312", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "tag", tags: ["vip"] }],
    actions: [{ type: "add_tags", tags: ["已命中312"] }],
  }));
  check("触发器规则创建（试用专业版）", rule.id > 0, JSON.stringify(rule));
  const started = dataOf(await action("visitorStart", {
    visitorName: "标签访客312", channel: "网站",
  }));
  await action("updateConversation", { ...S, id: started.id, tags: "VIP" });
  await action("visitorSend", {
    conversationId: started.id, visitorToken: started.visitorToken,
    body: "你好312",
  });
  const detail = dataOf(await action("getConversation",
    { ...S, id: started.id }));
  const tags = detail.conversation?.tags ?? detail.tags ?? "";
  check("规则 vip 命中会话 VIP 标签并打标",
    String(tags).includes("已命中312"),
    JSON.stringify([started.id, tags]).slice(0, 300));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.1.2 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
