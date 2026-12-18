/* v3.2.7 审计/UI/售卖回归：排序稳定性与增量分页边界
   （会话事件增量正序连续取页不跳段、消息游标只进不退；
   对话/访客/客户/知识库/未匹配/FAQ/搜索同刻排序补 id
   次序键，窗口边界与展示次序确定）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
check("版本 3.2.7 多处一致", CUR === "3.2.7"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.2<em>.7</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.2.7）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("服务端同刻排序次序键接线", [
  "desc(schema.conversations.updatedAt), desc(schema.conversations.id)).limit(201)",
  "desc(cv.updatedAt), desc(cv.id)]",
  "b.updatedAt.getTime() - a.updatedAt.getTime() || b.id - a.id",
  "asc(schema.visitorSessions.id)]",
  "desc(schema.visitorSessions.id)];",
  "b.latestConversationId - a.latestConversationId",
  "desc(schema.knowledge.updatedAt), desc(schema.knowledge.id)",
  "desc(schema.unmatchedQuestions.id))",
  "desc(schema.faqCandidates.id))",
  "ORDER BY rank, kind, ref_id",
  "asc(schema.conversations.snoozedUntil), asc(schema.conversations.id)",
  "asc(schema.conversations.updatedAt), asc(schema.conversations.id)",
].every((x) => actSrc.includes(x)));
check("事件增量正序连续取页+游标只进不退接线",
  actSrc.includes(".orderBy(asc(schema.conversationEvents.id)).limit(100)).reverse()")
  && actSrc.includes("Math.max(args.sinceMessageId, latest.id)"));
check("前端同刻排序次序键接线",
  appSrc.includes("|| b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id")
  && appSrc.includes("x.agent.name.localeCompare(y.agent.name)")
  && appSrc.includes("a.transfer && b.msg"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v327-"));
const port = 32700 + Math.floor(Math.random() * 90);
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
  if (!first.sessionToken) return { token: "", user: null };
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    const again = dataOf(await action("login",
      { account, password: "AgentPass456!" }));
    return { token: again.sessionToken ?? "", user: again.user ?? first.user };
  }
  return { token: first.sessionToken, user: first.user };
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const { token: admin, user: adminUser } = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const adminName = adminUser?.agentName || adminUser?.name || "";
  check("管理员坐席名可得", Boolean(adminName), JSON.stringify(adminUser));

  const mkAgent = await action("createAccount", { ...S,
    account: "agent327@example.com", name: "客服乙327", role: "agent",
    password: "InitPass456!" });
  check("建第二坐席", dataOf(mkAgent).ok === true, errOf(mkAgent));
  /* 第二坐席登录并上线，否则离线坐席被拒分配新对话 */
  const { token: agentToken } = await loginAs(
    "agent327@example.com", "InitPass456!");
  const presence = await action("setMyPresence",
    { sessionToken: agentToken, presence: "online" });
  check("第二坐席上线", dataOf(presence).presence === "online",
    errOf(presence));

  const conv = dataOf(await action("visitorStart",
    { visitorName: "访客327", contact: "", channel: "网站" }));
  check("访客建会话", Boolean(conv.id && conv.visitorToken),
    JSON.stringify(conv));

  /* 基线游标：全量读一次 */
  const full0 = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  const cursor0 = full0.sync?.lastEventId ?? 0;
  check("基线事件游标", Number.isInteger(cursor0),
    JSON.stringify(full0.sync));

  /* 两坐席间转交 130 次，造 >100 条接入事件 */
  let transferOk = 0, lastErr = "";
  for (let i = 0; i < 130; i++) {
    const target = i % 2 === 0 ? "客服乙327" : adminName;
    const r = await action("updateConversation", { ...S, id: conv.id,
      status: "active", assignee: target, intent: "transfer" });
    if (dataOf(r).ok) transferOk++; else lastErr = errOf(r);
  }
  check("转交 130 次全部成功", transferOk === 130,
    `ok=${transferOk} err=${lastErr}`);

  /* 增量第一页：紧接游标的 100 条、连续无跳段、响应倒序 */
  const page1 = dataOf(await action("getConversation",
    { ...S, id: conv.id, sinceMessageId: 1, sinceEventId: cursor0 }));
  const ids1 = (page1.events ?? []).map((e) => e.id);
  const asc1 = [...ids1].sort((a, b) => a - b);
  check("增量事件第一页 100 条连续无跳段",
    ids1.length === 100
    && asc1.every((id, i) => id === cursor0 + 1 + i),
    `n=${ids1.length} head=${asc1.slice(0, 3)} tail=${asc1.slice(-3)} cursor0=${cursor0}`);
  check("增量事件响应仍倒序下发",
    ids1.every((id, i) => i === 0 || id < ids1[i - 1]));
  check("增量事件游标连续推进到页尾",
    page1.sync?.lastEventId === cursor0 + 100,
    JSON.stringify(page1.sync));

  /* 增量第二页：续取剩余 30 条，与第一页拼齐无重无漏 */
  const page2 = dataOf(await action("getConversation",
    { ...S, id: conv.id, sinceMessageId: 1,
      sinceEventId: page1.sync.lastEventId }));
  const ids2 = (page2.events ?? []).map((e) => e.id);
  const allAsc = [...ids1, ...ids2].sort((a, b) => a - b);
  check("增量事件第二页续取拼齐 130 条无重无漏",
    ids2.length === 30 && allAsc.length === 130
    && new Set(allAsc).size === 130
    && allAsc.every((id, i) => id === cursor0 + 1 + i),
    `n2=${ids2.length} total=${allAsc.length}`);
  check("增量事件游标推进到末尾",
    page2.sync?.lastEventId === cursor0 + 130,
    JSON.stringify(page2.sync));

  /* 全量口径不变：最近 100 条倒序 + 总数明示 */
  const full1 = dataOf(await action("getConversation",
    { ...S, id: conv.id }));
  const fullIds = (full1.events ?? []).map((e) => e.id);
  check("全量事件最近 100 条倒序+总数",
    fullIds.length === 100
    && fullIds[0] === cursor0 + 130
    && full1.sync?.eventsTotal === cursor0 + 130
    && full1.sync?.eventsTruncated === true,
    `head=${fullIds[0]} total=${full1.sync?.eventsTotal}`);

  /* 游标只进不退：超前游标不回退 */
  const ahead = dataOf(await action("getConversation",
    { ...S, id: conv.id, sinceMessageId: 999999, sinceEventId: 999999 }));
  check("超前游标不倒退",
    ahead.sync?.lastMessageId >= 999999
    && ahead.sync?.lastEventId >= 999999,
    JSON.stringify(ahead.sync));

  /* 对话列表两种排序重复调用次序确定 */
  for (let i = 0; i < 6; i++) {
    await action("visitorStart",
      { visitorName: `等待327-${i}`, contact: "", channel: "网站" });
  }
  const listIds = async (sort) => (dataOf(await action("listConversations",
    { ...S, bucket: "all", sort, includeDemo: false }))
    .conversations ?? []).map((c) => c.id);
  const recent1 = await listIds("recent");
  const recent2 = await listIds("recent");
  const wait1 = await listIds("waiting_longest");
  const wait2 = await listIds("waiting_longest");
  check("对话列表 recent 次序可复现",
    recent1.length >= 7 && JSON.stringify(recent1) === JSON.stringify(recent2),
    recent1.join(","));
  check("对话列表 waiting_longest 次序可复现",
    wait1.length >= 7 && JSON.stringify(wait1) === JSON.stringify(wait2),
    wait1.join(","));

  /* 知识库同刻批量写入：updatedAt 倒序、同时刻 id 倒序 */
  for (let i = 0; i < 12; i++) {
    await action("saveKnowledge", { ...S, category: "排序327",
      question: `排序问题327-${i}`, answer: `排序答案327-${i}` });
  }
  const kb = dataOf(await action("listKnowledge",
    { ...S, category: "排序327" }));
  const kbItems = kb.items ?? kb.knowledge ?? [];
  const kbSorted = kbItems.every((it, i) => i === 0
    || kbItems[i - 1].updatedAt > it.updatedAt
    || (kbItems[i - 1].updatedAt === it.updatedAt
      && kbItems[i - 1].id > it.id));
  check("知识库同刻 id 倒序次序键", kbItems.length === 12 && kbSorted,
    kbItems.map((x) => `${x.id}@${x.updatedAt}`).join(","));

  /* 客户列表：lastActiveAt 倒序、同时刻最新会话 id 倒序 */
  const cust = dataOf(await action("listCustomers",
    { ...S, search: "327", limit: 50 }));
  const custItems = cust.items ?? [];
  const custSorted = custItems.every((it, i) => i === 0
    || custItems[i - 1].lastActiveAt > it.lastActiveAt
    || (custItems[i - 1].lastActiveAt === it.lastActiveAt
      && (custItems[i - 1].latestConversationId > it.latestConversationId
        || (custItems[i - 1].latestConversationId === it.latestConversationId
          && custItems[i - 1].customerKey <= it.customerKey))));
  check("客户列表同刻次序键", custItems.length >= 7 && custSorted,
    custItems.map((x) => `${x.name}@${x.lastActiveAt}#${x.latestConversationId}`).join(","));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.2.7 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
