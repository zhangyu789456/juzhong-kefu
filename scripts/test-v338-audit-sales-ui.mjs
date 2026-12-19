/* v3.3.8 审计/UI/售卖回归：已关闭会话未读残留与角标口径
   （此前结束对话不清未读，访客自结束/客服未回复关闭/批量
   关闭/宏关闭后未读永久残留，列表角标与客户未读降不下来，
   重开留言旧未读还叠加。现未读只属于未结束会话：四条关闭
   路径落库清零、迁移 0040 清存量、计数排除已关闭）。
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
check("版本 3.3.8 多处一致", CUR === "3.3.8"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.3<em>.8</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.3.8）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("未读口径接线（四关闭路径/计数排除/迁移/前端兜底）",
  actSrc.includes('if (patch.status === "closed") patch.unread = 0;')
  && actSrc.includes("批量关闭同口径清未读")
  && actSrc.includes("宏关闭同口径清未读")
  && actSrc.includes("status <> 'closed' THEN unread")
  && actSrc.includes('c.status === "closed" ? 0 : c.unread')
  && read("drizzle/0040_closed_unread.sql")
    .includes("WHERE status = 'closed' AND unread <> 0")
  && appSrc.includes('c.status !== "closed"'));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v338-"));
const port = 33800 + Math.floor(Math.random() * 90);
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
const errOf = (res) => String(res.body.error ?? "");
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return "";
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    const again = dataOf(await action("login",
      { account, password: "AgentPass456!" }));
    return again.sessionToken ?? "";
  }
  return first.sessionToken;
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  const convRow = async (id) => {
    const list = dataOf(await action("listConversations",
      { ...S, bucket: "all" }));
    return { list, row: (list.conversations ?? []).find((c) => c.id === id) };
  };
  const handoffConv = async (name, contact) => {
    const v = dataOf(await action("visitorStart",
      { visitorName: name, contact, channel: "网站" }));
    await action("visitorSend", { conversationId: v.id,
      visitorToken: v.visitorToken, body: "转人工客服" });
    return v;
  };

  /* 访客自结束：转人工产生未读，访客自己结束对话后清零 */
  const vA = await handoffConv("访客甲338", "13800000338");
  const beforeA = await convRow(vA.id);
  check("转人工后未读计入角标", beforeA.row?.unread >= 1
    && beforeA.list.counts?.unread >= beforeA.row.unread,
    JSON.stringify({ row: beforeA.row?.unread,
      counts: beforeA.list.counts }));
  const closeA = await action("updateConversation",
    { id: vA.id, visitorToken: vA.visitorToken, status: "closed" });
  const afterA = await convRow(vA.id);
  check("访客自结束清零未读且角标回落", dataOf(closeA).ok === true
    && afterA.row?.status === "closed" && afterA.row?.unread === 0
    && afterA.list.counts?.unread
      === beforeA.list.counts.unread - beforeA.row.unread,
    JSON.stringify({ err: errOf(closeA), row: afterA.row,
      counts: afterA.list.counts }));

  /* 重开留言：旧未读不叠加，只计新消息 1 条；客服关闭清零 */
  await action("visitorSend", { conversationId: vA.id,
    visitorToken: vA.visitorToken, body: "我又回来了338" });
  const reopened = await convRow(vA.id);
  check("已结束会话重开留言未读只计新消息", reopened.row?.status === "waiting"
    && reopened.row?.unread === 1,
    JSON.stringify(reopened.row));
  await action("updateConversation", { ...S, id: vA.id, status: "closed" });
  const adminClosed = await convRow(vA.id);
  check("客服关闭清零未读", adminClosed.row?.status === "closed"
    && adminClosed.row?.unread === 0
    && adminClosed.list.counts?.unread === 0,
    JSON.stringify({ row: adminClosed.row,
      counts: adminClosed.list.counts }));

  /* 批量关闭 + 宏关闭同口径 */
  const vB = await handoffConv("访客乙338", "13900000338");
  const vC = await handoffConv("访客丙338", "13700000338");
  const batch = dataOf(await action("batchUpdateConversations",
    { ...S, ids: [vB.id, vC.id], action: "close" }));
  const afterBatchB = await convRow(vB.id);
  const afterBatchC = await convRow(vC.id);
  check("批量关闭清零未读", batch.succeeded?.length === 2
    && afterBatchB.row?.unread === 0 && afterBatchC.row?.unread === 0
    && afterBatchC.list.counts?.unread === 0,
    JSON.stringify({ batch, b: afterBatchB.row, c: afterBatchC.row }));

  const macro = dataOf(await action("createMacro",
    { ...S, name: "关闭会话338", setStatus: "closed" }));
  const vD = await handoffConv("访客丁338", "13600000338");
  const execMacro = await action("executeMacro",
    { ...S, conversationId: vD.id, macroId: macro.id });
  const afterMacro = await convRow(vD.id);
  check("宏关闭清零未读", dataOf(execMacro).ok === true
    && afterMacro.row?.status === "closed"
    && afterMacro.row?.unread === 0
    && afterMacro.list.counts?.unread === 0,
    JSON.stringify({ err: errOf(execMacro), row: afterMacro.row }));

  /* 客户未读同口径：已关闭客户未读为 0（列表/画像/导出共用） */
  const customers = dataOf(await action("listCustomers",
    { ...S, limit: 50 }));
  const custA = (customers.items ?? []).find((it) => it.name === "访客甲338");
  check("客户列表未读不含已关闭会话", custA?.unread === 0
    && custA?.openCount === 0, JSON.stringify(custA));
  const exp = dataOf(await action("exportCustomersCsv", S));
  const expLineA = (exp.csv ?? "").split("\r\n")
    .find((l) => l.includes("访客甲338")) ?? "";
  check("客户名单导出未读数为 0", expLineA.includes(",0,0,"),
    expLineA);

  /* 存量遗留：停服直写已关闭未读 5 + 等待未读 2，并删迁移
     记录模拟旧部署升级，重启后迁移 0040 清存量、计数只算
     未结束的 2。 */
  await stopServer();
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const ins = db.query(`INSERT INTO conversations
    (visitor_name, contact, channel, status, assignee, unread,
     routing_group, created_at, updated_at)
    VALUES (?, ?, '网站', ?, '', ?, '', ?, ?) RETURNING id`);
  const legacyClosed = ins.get("遗留客户338", "13500000338",
    "closed", 5, now, now).id;
  ins.get("等待客户338", "13400000338", "waiting", 2, now, now);
  db.query("DELETE FROM __migrations WHERE name = ?")
    .run("0040_closed_unread.sql");
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("升级重启后登录", Boolean(admin2));
  const list2 = dataOf(await action("listConversations",
    { sessionToken: admin2, bucket: "all" }));
  const legacyRow = (list2.conversations ?? [])
    .find((c) => c.id === legacyClosed);
  check("迁移清存量已关闭未读且角标只算未结束",
    legacyRow?.unread === 0 && list2.counts?.unread === 2,
    JSON.stringify({ legacyRow, counts: list2.counts }));
  const customers2 = dataOf(await action("listCustomers",
    { sessionToken: admin2, limit: 50 }));
  const legacyCust = (customers2.items ?? [])
    .find((it) => it.name === "遗留客户338");
  const waitingCust = (customers2.items ?? [])
    .find((it) => it.name === "等待客户338");
  check("客户未读存量口径（已关闭 0/等待 2）",
    legacyCust?.unread === 0 && waitingCust?.unread === 2,
    JSON.stringify({ legacyCust, waitingCust }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.3.8 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
