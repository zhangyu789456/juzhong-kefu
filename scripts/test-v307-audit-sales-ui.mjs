/* v3.0.7 审计/UI/售卖回归：全局来电服务端查询、顶栏状态计数与
   客户累计对话次数精确统计。登录页未动；微信/QQ/在线支付未配置
   不变。用 bun 运行。 */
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
check("版本 3.0.7 多处一致", CUR === "3.0.7"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.0<em>.7</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("前端全局来电/计数走服务端、不再扫前 12 条",
  appSrc.includes("api.listRingingCalls({})")
  && !appSrc.includes(".slice(0, 12)")
  && appSrc.includes("bucketQ.data?.counts?.statuses?.[s")
  && appSrc.includes("c.customerConversationCount > 0")
  && read("server/src/runner.ts").includes('"listRingingCalls"'));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v307-"));
const port = 30700 + Math.floor(Math.random() * 90);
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
  check("服务启动版本一致", health?.ok && health?.version === CUR, JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  await stopServer();

  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  let oldId = 0, custId = 0;
  db.transaction(() => {
    const insC = db.query(`INSERT INTO conversations
      (visitor_name, contact, channel, status, assignee, tags, member_id,
       is_demo, snoozed_until, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`);
    const conv = (name, contact, status, demo = 0, age = 1000) =>
      insC.get(name, contact, "网站", status, "", "", "", demo,
        status === "snoozed" ? now + 3600000 : null,
        now - age, now - age).id;
    // 205 条近期已关闭刷满 200 窗口（旧口径下来电会话在窗口外）
    for (let i = 0; i < 205; i++) conv(`普通访客${i}`, "", "closed", 0, 1000 + i);
    oldId = conv("靠后来电访客", "", "waiting", 0, 86400000);
    const demoId = conv("演示来电", "", "waiting", 1, 80000000);
    const closedCallId = conv("已关闭来电", "", "closed", 0, 79000000);
    const agentCallId = conv("客服发起", "", "active", 0, 78000000);
    const acceptedId = conv("已接通", "", "bot", 0, 77000000);
    conv("机器人会话", "", "bot", 0, 76000000);
    conv("暂停会话", "", "snoozed", 0, 75000000);
    custId = conv("老客户甲", "13800000000", "waiting", 0, 74000000);
    conv("老客户甲", "13800000000", "closed", 0, 73000000);
    conv("老客户甲", "13800000000", "bot", 0, 72000000);
    conv("老客户甲", "13800000000", "waiting", 1, 71000000);
    conv("老客户甲", "13900000000", "waiting", 0, 70000000);
    const insCall = db.query(`INSERT INTO call_sessions
      (conversation_id, type, caller_role, caller_name, callee_name,
       status, created_at) VALUES (?, 'voice', ?, ?, '', ?, ?)`);
    insCall.run(oldId, "visitor", "靠后来电访客", "ringing", now - 60000);
    insCall.run(demoId, "visitor", "演示来电", "ringing", now - 59000);
    insCall.run(closedCallId, "visitor", "已关闭来电", "ringing", now - 58000);
    insCall.run(agentCallId, "agent", "客服", "ringing", now - 57000);
    insCall.run(acceptedId, "visitor", "已接通", "accepted", now - 56000);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));

  const ringing = dataOf(await action("listRingingCalls", { sessionToken: admin2 }));
  const unauth = await action("listRingingCalls", { sessionToken: "" });
  check("全局来电只回非演示未关闭访客响铃、窗口外可达、未登录拒绝",
    ringing.total === 1 && ringing.truncated === false && ringing.limit === 20
    && ringing.items?.length === 1
    && ringing.items[0].conversationId === oldId
    && ringing.items[0].status === "ringing"
    && unauth.status >= 400,
    JSON.stringify({ ringing, unauthStatus: unauth.status, oldId }));

  const list = dataOf(await action("listConversations", { sessionToken: admin2 }));
  check("顶栏各状态全局精确计数（非演示、窗口外不漏）",
    list.conversations?.length === 200
    && list.counts?.statuses?.closed === 207
    && list.counts?.statuses?.waiting === 3
    && list.counts?.statuses?.active === 1
    && list.counts?.statuses?.bot === 3
    && list.counts?.statuses?.snoozed === 1
    && list.counts?.waiting === 3,
    JSON.stringify({ statuses: list.counts?.statuses, len: list.conversations?.length }));

  const detail = dataOf(await action("getConversation",
    { sessionToken: admin2, id: custId }));
  check("客户累计对话次数精确（同名同联系方式、演示与异联系方式不计）",
    detail.conversation?.customerConversationCount === 3,
    JSON.stringify({ n: detail.conversation?.customerConversationCount, custId }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.0.7 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
