/* v3.3.4 审计/UI/售卖回归：会员统计计数口径三处对齐
   （此前 byLevel[0] 用「作用域内到访访客数 − 全局会员名单数」：
   普通客服只看自己接待数据、或会员从未到访时算出负数；各等级
   人数是全局名单、会员总数也是全局名单，与普通等级的到访口径
   三处对不上，且访客名大小写/全角/零宽异写法在 DISTINCT 里
   重复计数。现会员总数/各等级人数统一按作用域内到访客户
   身份归一去重后直接计数）。登录页未动；微信/QQ/在线支付
   未配置不变。用 bun 运行。 */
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
check("版本 3.3.4 多处一致", CUR === "3.3.4"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.3<em>.4</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.3.4）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("会员统计口径接线（直接计数/界面明示）",
  actSrc.includes("v3.3.4：会员统计三处同口径")
  && !actSrc.includes("distinctRow")
  && appSrc.includes("未到访的等级名单不计入")
  && appSrc.includes("各等级人数（到访客户）"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v334-"));
const port = 33400 + Math.floor(Math.random() * 90);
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
const levels = (st) => (st.memberStats?.byLevel ?? []).map((x) => x.count);
const sameLevels = (st, want, total) =>
  JSON.stringify(levels(st)) === JSON.stringify(want)
  && st.memberStats?.totalMembers === total
  && levels(st).every((n) => n >= 0)
  && levels(st).slice(1).reduce((a, b) => a + b, 0) === total;

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const { token: admin } = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  const tokens = {};
  for (const [account, name] of [
    ["a334@example.com", "客服甲334"],
    ["b334@example.com", "客服乙334"],
    ["c334@example.com", "客服丙334"],
  ]) {
    const mk = await action("createAccount", { ...S, account, name,
      role: "agent", password: "InitPass456!" });
    check(`建坐席 ${name}`, dataOf(mk).ok === true, errOf(mk));
    tokens[name] = (await loginAs(account, "InitPass456!")).token;
    await action("setMyPresence",
      { sessionToken: tokens[name], presence: "online" });
  }
  check("三客服登录上线", Object.values(tokens).every(Boolean));

  /* 会员名单 4 人：Alice 金卡、Bob 银卡到访；Carol 钻石、
     Dave 银卡从未到访（此前管理员普通等级被这两人扣减） */
  for (const [name, level] of [
    ["Alice334", 2], ["Bob334", 1], ["Carol334", 3], ["Dave334", 1],
  ]) {
    const r = await action("setMemberLevel", { ...S, name, level });
    check(`设会员等级 ${name}=${level}`, dataOf(r).ok === true, errOf(r));
  }

  const visit = async (visitorName, assignee) => {
    const vs = dataOf(await action("visitorStart",
      { visitorName, channel: "网站" }));
    if (!vs.id) return vs;
    const r = await action("updateConversation", { ...S, id: vs.id,
      status: assignee ? "active" : "waiting",
      assignee, ...(assignee ? { intent: "transfer" } : {}) });
    if (!dataOf(r).ok) throw new Error(`指派 ${visitorName} 失败 ${errOf(r)}`);
    return vs;
  };
  /* Alice 三种写法到访（大小写/全角）只算一位金卡客户 */
  await visit("Alice334", "客服甲334");
  await visit("ALICE334", "客服甲334");
  await visit("Ａｌｉｃｅ３３４", "客服甲334");
  await visit("Bob334", "客服乙334");
  /* Erin 零宽异写法只算一位普通客户 */
  await visit("Erin334", "客服甲334");
  await visit("Erin\u200b334", "客服甲334");
  await visit("Frank334", "");
  await visit("Grace334", "客服乙334");

  /* 存量形态：40 天前普通客户 Old334（甲接待）+ 演示客户
     Demo334（甲接待、演示不计入）直插，触发器维护预聚合 */
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const ins = db.query(`INSERT INTO conversations
    (visitor_name, channel, status, assignee, satisfaction, member_id,
     is_demo, handoff_reason, handoff_question, handoff_at,
     created_at, updated_at)
    VALUES (?, '网站', 'closed', '客服甲334', NULL, '', ?, '', '',
     NULL, ?, ?)`);
  ins.run("Old334", 0, now - 40 * 86400000, now - 40 * 86400000);
  ins.run("Demo334", 1, now - 3600000, now - 3600000);
  db.close();

  const stats = async (token, range = "all") =>
    dataOf(await action("stats", { sessionToken: token, range }));

  /* 管理员：到访客户 6 位（Alice金/Bob银/Erin,Frank,Grace,Old
     普通），未到访 Carol/Dave 不计，演示不计 */
  const stAdmin = await stats(admin);
  check("管理员各等级 [4,1,1,0]、会员总数 2（三处对齐）",
    sameLevels(stAdmin, [4, 1, 1, 0], 2),
    JSON.stringify(stAdmin.memberStats));
  check("管理员全部范围对话 9、会员对话 4（Alice 三写法的 3 条+Bob 1 条）",
    stAdmin.total === 9 && stAdmin.memberStats.memberConvs === 4,
    JSON.stringify({ total: stAdmin.total, ms: stAdmin.memberStats }));

  /* 客服甲：只看自己接待的 Alice/Erin/Old，未到访与他人
     会员不扣减、不串入 */
  const stA = await stats(tokens["客服甲334"]);
  check("客服甲各等级 [2,0,1,0]、会员总数 1",
    sameLevels(stA, [2, 0, 1, 0], 1), JSON.stringify(stA.memberStats));
  check("客服甲全部范围对话 6、会员对话 3、占比 50%",
    stA.total === 6 && stA.memberStats.memberConvs === 3
    && stA.memberStats.memberConvRate === 50,
    JSON.stringify({ total: stA.total, ms: stA.memberStats }));

  /* 客服乙：此前 2 位到访 − 4 位全局会员 = 普通等级 −2 */
  const stB = await stats(tokens["客服乙334"]);
  check("客服乙各等级 [1,1,0,0]、会员总数 1（不再负数）",
    sameLevels(stB, [1, 1, 0, 0], 1), JSON.stringify(stB.memberStats));

  /* 客服丙：零接待，此前普通等级 −4 */
  const stC = await stats(tokens["客服丙334"]);
  check("零接待客服各等级全 0、会员总数 0",
    sameLevels(stC, [0, 0, 0, 0], 0), JSON.stringify(stC.memberStats));

  /* 范围口径：会员总数/各等级为全部到访口径（不随 7 天范围
     缩水），会员对话占比随范围（甲 7 天对话 5、会员 3、60%） */
  const stA7 = await stats(tokens["客服甲334"], "7d");
  check("客服甲近7天等级分布不变、会员对话占比随范围 60%",
    sameLevels(stA7, [2, 0, 1, 0], 1)
    && stA7.total === 5 && stA7.memberStats.memberConvs === 3
    && stA7.memberStats.memberConvRate === 60,
    JSON.stringify({ total: stA7.total, ms: stA7.memberStats }));

  /* 到访后改等级即时反映：Erin 升银卡，管理员/甲同步；
     取消等级回普通 */
  await action("setMemberLevel", { ...S, name: "erin334", level: 1 });
  const stAdmin2 = await stats(admin);
  const stA2 = await stats(tokens["客服甲334"]);
  check("Erin 升银卡后管理员 [3,2,1,0]/总数3、甲 [1,1,1,0]/总数2",
    sameLevels(stAdmin2, [3, 2, 1, 0], 3)
    && sameLevels(stA2, [1, 1, 1, 0], 2),
    JSON.stringify({ admin: stAdmin2.memberStats, a: stA2.memberStats }));
  await action("setMemberLevel", { ...S, name: "Erin334", level: 0 });
  const stAdmin3 = await stats(admin);
  check("Erin 取消等级后回普通 [4,1,1,0]/总数2",
    sameLevels(stAdmin3, [4, 1, 1, 0], 2),
    JSON.stringify(stAdmin3.memberStats));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.3.4 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
