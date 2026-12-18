/* v3.0.6 审计/UI/售卖回归：工作台对话搜索/渠道/演示开关下推
   服务端，分桶/待回复/演示/标签计数精确，增量 removedIds 同口径。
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
const apiSrc = read("client/src/api.ts");
check("版本多处一致", CUR >= "3.0.6"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
    && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("工作台搜索/渠道/演示传参服务端、计数用服务端值",
  appSrc.includes("search: debouncedSearch, channel: channelFilter, includeDemo: showDemo")
  && appSrc.includes("bucketQ.data?.counts?.buckets?.[b]")
  && appSrc.includes("bucketQ.data?.counts?.awaiting")
  && apiSrc.includes("search, channel, includeDemo,"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v306-"));
const port = 30600 + Math.floor(Math.random() * 90);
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
  const me = dataOf(await action("login",
    { account: "admin", password: "AgentPass456!" })).user?.agentName ?? "";
  await stopServer();

  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  let oldId = 0, demoId = 0, wxId = 0;
  db.transaction(() => {
    const insC = db.query(`INSERT INTO conversations
      (visitor_name, contact, channel, status, assignee, tags, member_id,
       is_demo, snoozed_until, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`);
    // 205 条近期已关闭刷满 200 窗口（旧口径下靠后会话前端搜不到）
    for (let i = 0; i < 205; i++) {
      insC.get(`普通访客${i}`, "", "网站", "closed", "", "普通标签", "", 0,
        null, now - 1000 - i, now - 1000 - i);
    }
    oldId = insC.get("独特词旧访客", "unique-contact@example.com", "APP",
      "waiting", me, "独特标签,普通标签", "member-unique-9", 0, null,
      now - 86400000, now - 86400000).id;
    wxId = insC.get("公众号访客", "", "公众号", "snoozed", "", "", "", 0,
      now + 3600000, now - 80000000, now - 80000000).id;
    demoId = insC.get("演示访客甲", "", "网站", "waiting", "", "演示标签",
      "", 1, null, now - 70000000, now - 70000000).id;
    const insM = db.query(`INSERT INTO messages
      (conversation_id, sender, body, created_at) VALUES (?, ?, ?, ?)`);
    insM.run(oldId, "visitor", "我想问独特词消息内容", now - 86400000);
    insM.run(wxId, "visitor", "公众号普通消息", now - 80000000);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin2));
  const list = (args) => action("listConversations",
    { sessionToken: admin2, ...args }).then(dataOf);

  const all = await list({});
  const byMsg = await list({ search: "独特词消息" });
  const byContact = await list({ search: "UNIQUE-CONTACT" });
  const byMember = await list({ search: "MEMBER-UNIQUE" });
  const byChannel = await list({ channel: "APP" });
  const byWx = await list({ channel: "微信" });
  const noDemo = await list({ includeDemo: false });
  const demoSearch = await list({ search: "演示访客", includeDemo: false });
  check("搜索/渠道/演示服务端全量匹配、旧口径兼容、计数精确",
    all.total === 208 && all.conversations?.length === 200
    && all.sync?.truncated === true
    && all.counts?.buckets?.all === 208
    && all.counts?.buckets?.closed === 205
    && all.counts?.buckets?.waiting === 2
    && all.counts?.buckets?.snoozed === 1
    && all.counts?.buckets?.mine === 1
    && all.counts?.awaiting === 1
    && all.counts?.demoTotal === 1
    && all.counts?.tags?.["普通标签"] === 206
    && all.counts?.tags?.["独特标签"] === 1
    && byMsg.total === 1 && byMsg.conversations?.[0]?.id === oldId
    && byMsg.counts?.buckets?.all === 1
    && byMsg.counts?.buckets?.waiting === 1
    && byContact.total === 1 && byMember.total === 1
    && byChannel.total === 1 && byChannel.conversations?.[0]?.id === oldId
    && byWx.total === 1 && byWx.conversations?.[0]?.id === wxId
    && noDemo.total === 207
    && noDemo.conversations?.every((c) => !c.isDemo)
    && noDemo.counts?.demoTotal === 1
    && !("演示标签" in (noDemo.counts?.tags ?? {}))
    && demoSearch.total === 0,
    JSON.stringify({ all: all.total, counts: all.counts,
      msg: byMsg.total, wx: byWx.total, noDemo: noDemo.total, len: all.conversations?.length, trunc: all.sync?.truncated, contact: byContact.total, member: byMember.total, ch: byChannel.total, chId: byChannel.conversations?.[0]?.id, oldId, wxId, demoSearch: demoSearch.total, noDemoTags: noDemo.counts?.tags, everyDemo: noDemo.conversations?.every((c) => !c.isDemo), msgId: byMsg.conversations?.[0]?.id, msgCounts: byMsg.counts?.buckets, wxConvId: byWx.conversations?.[0]?.id }));

  // 增量：变更行移出搜索筛选须回 removedIds，命中行正常回
  const base1 = await list({ search: "独特词" });
  const since = base1.sync?.serverTime ?? 0;
  await new Promise((r) => setTimeout(r, 30));
  const db2 = new Database(join(dataDir, "juzhong.db"));
  db2.query("UPDATE conversations SET visitor_name='已改名访客', updated_at=? WHERE id=?")
    .run(Date.now(), oldId);
  db2.query("UPDATE conversations SET updated_at=? WHERE id=?")
    .run(Date.now(), wxId);
  db2.close();
  const inc = await list({ search: "独特词消息", sinceUpdatedAt: since });
  const incMiss = await list({ search: "不存在词xyz", sinceUpdatedAt: since });
  check("增量搜索命中/移出筛选 removedIds 同口径",
    inc.conversations?.some((c) => c.id === oldId)
    && incMiss.removedIds?.includes(oldId)
    && incMiss.removedIds?.includes(wxId)
    && incMiss.conversations?.length === 0,
    JSON.stringify({ inc: inc.conversations?.map((c) => c.id),
      removed: incMiss.removedIds }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.0.6 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
