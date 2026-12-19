/* v3.7.5 审计/UI/售卖回归：回头客优先分配认客户身份
   （改前实测五例全错：同一会员标识换访客名与联系方式回访、
   同一手机号换 +86 写法换名回访、访客名全角异写法回访，
   都不认回头客、按优先策略派给名单第一位「我」；同名但
   会员标识/联系方式不同的陌生人反被当回头客派给上次接待
   同名者的「小王」，分配详情假报 returning_customer；载入
   演示后与演示同名「刘洋」的真实首访也被演示会话误导派给
   演示接待人小王——判定只认 visitorName 精确相等且不排除
   演示。现与首次/老客户判定共用 sameCustomerCond：强标识
   任一相同即同一客户、弱标识访客名身份归一跨渠道、上次
   接待只认非演示；接待量/候选匹配按客服身份归一。）
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行
   （需先 bun run build 生成当前 server.bundle.mjs）。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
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
check("版本 3.7.5 多处一致", CUR === "3.7.5"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.7<em>.5</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.7.5）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("回头客判定接线（sameCustomerCond+演示排除+设置页明示）",
  actSrc.includes("v3.7.5 回头客判定与客户身份唯一口径 sameCustomerCond")
  && actSrc.includes("演示会话不算上次接待")
  && appSrc.includes("同名但会员标识/联系方式不同不算，演示会话不算上次接待"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v375-"));
const port = 37500 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_VISITOR_PER_MIN: "1000",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000" },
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

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  let login = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass123!", newPassword: "AgentPass456!",
      confirmPassword: "AgentPass456!" });
    login = dataOf(await action("login",
      { account: "admin", password: "AgentPass456!" }));
  }
  const admin = login.sessionToken;
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  const saveSettings = async (patch) => {
    const cur = dataOf(await action("getSettings", S)).settings;
    const next = typeof patch === "function" ? patch(cur) : { ...cur, ...patch };
    return action("saveSettings", { ...S, settings: next });
  };
  /* 优先策略下非回头客恒派名单第一位「我」，回头客派上次客服，
     两条路径可明确区分；先载入演示（刘洋/小王演示会话）。 */
  const save0 = await saveSettings(
    { returningCustomerFirst: true, assignStrategy: "priority" });
  check("开启回头客优先+优先策略", save0.status === 200,
    JSON.stringify(save0.body));
  await action("loadDemo", S);

  const start = async (args) =>
    dataOf(await action("visitorStart", { channel: "网站", ...args }));
  const assignAndClose = async (id, agent = "小王") => {
    await action("updateConversation",
      { ...S, id, status: "active", assignee: agent });
    await action("updateConversation", { ...S, id, status: "closed" });
  };
  const auto = async (id) =>
    dataOf(await action("autoAssign", { ...S, conversationId: id }));

  /* A 同会员换名换联系方式：改前派「我」，现派上次客服小王 */
  const a1 = await start({ visitorName: "甲375",
    contact: "13800138001", memberId: "M375" });
  await assignAndClose(a1.id);
  const a2 = await start({ visitorName: "乙375",
    contact: "13900139002", memberId: "m375" });
  const ra = await auto(a2.id);
  check("同会员换名换联系方式派上次客服（改前派名单第一位）",
    ra.assigned === "小王" && ra.assignReason === "returning_customer"
    && ra.assignDetail.includes("回头客优先"), JSON.stringify(ra));

  /* B 同名不同会员/联系方式：改前误派小王假报回头客，现按策略派我 */
  const b1 = await start({ visitorName: "张三375",
    contact: "13700137003", memberId: "A375" });
  await assignAndClose(b1.id);
  const b2 = await start({ visitorName: "张三375",
    contact: "13600136004", memberId: "B375" });
  const rb = await auto(b2.id);
  check("同名不同会员不算回头客（改前误派并假报）",
    rb.assigned === "我" && rb.assignReason === "priority",
    JSON.stringify(rb));

  /* C 与演示同名真实首访：改前被演示会话误导派小王，现按策略派我 */
  const c1 = await start({ visitorName: "刘洋" });
  const rc = await auto(c1.id);
  check("演示会话不算上次接待（改前误派演示接待人）",
    rc.assigned === "我" && rc.assignReason === "priority",
    JSON.stringify(rc));

  /* D 弱标识全角异写法+跨渠道：改前精确名不认，现认回头客 */
  const d1 = await start({ visitorName: "Alice375" });
  await assignAndClose(d1.id);
  const d2 = await start({ visitorName: "ａｌｉｃｅ３７５", channel: "公众号" });
  const rd = await auto(d2.id);
  check("弱标识全角异写法跨渠道认回头客（改前不认）",
    rd.assigned === "小王" && rd.assignReason === "returning_customer",
    JSON.stringify(rd));

  /* E 同手机号 +86 异写法换名：改前不认，现认回头客 */
  const e1 = await start({ visitorName: "丙375", contact: "13500135005" });
  await assignAndClose(e1.id);
  const e2 = await start({ visitorName: "丁375",
    contact: "+86 135-0013-5005" });
  const re = await auto(e2.id);
  check("同手机号异写法换名认回头客（改前不认）",
    re.assigned === "小王" && re.assignReason === "returning_customer",
    JSON.stringify(re));

  /* F 上次取最近一次接待：先小王后我，第三次回访派我且记回头客 */
  const f1 = await start({ visitorName: "戊375", memberId: "I375" });
  await assignAndClose(f1.id, "小王");
  const f2 = await start({ visitorName: "己375", memberId: "i375" });
  await assignAndClose(f2.id, "我");
  const f3 = await start({ visitorName: "庚375", memberId: "I375" });
  const rf = await auto(f3.id);
  check("回头客派最近一次接待客服",
    rf.assigned === "我" && rf.assignReason === "returning_customer",
    JSON.stringify(rf));

  /* G 开关关闭：同会员回访也不走回头客，按策略派名单第一位 */
  await saveSettings({ returningCustomerFirst: false });
  const g1 = await start({ visitorName: "辛375", memberId: "M375" });
  const rg = await auto(g1.id);
  check("回头客开关关闭时按策略派单",
    rg.assigned === "我" && rg.assignReason === "priority",
    JSON.stringify(rg));
  await saveSettings({ returningCustomerFirst: true });

  /* H 上次客服离线：回头客不卡死，照常按策略派其他在线客服 */
  const h0 = await start({ visitorName: "壬375", memberId: "J375" });
  await assignAndClose(h0.id, "小王");
  await saveSettings((cur) => ({ ...cur, agents: cur.agents.map((a) =>
    a.name === "小王" ? { ...a, presence: "offline", online: false } : a) }));
  const h1 = await start({ visitorName: "癸375", memberId: "j375" });
  const rh = await auto(h1.id);
  check("上次客服离线时回头客按策略派单不卡死",
    rh.assigned === "我" && rh.assignReason === "priority",
    JSON.stringify(rh));
  await saveSettings((cur) => ({ ...cur, agents: cur.agents.map((a) =>
    a.name === "小王" ? { ...a, presence: "online", online: true } : a) }));

  /* I 存量接待人异写法：上次接待人存 agentb375，认本人 AgentB375；
     其接待中会话异写法 AGENTB375 计入容量，接满后回头客回退派单 */
  await saveSettings((cur) => ({ ...cur, agents: [...cur.agents,
    { name: "AgentB375", group: "售后组", online: true,
      account: "agentb375", presence: "online", enabled: true, capacity: 5 }] }));
  const i1 = await start({ visitorName: "子375", memberId: "H375" });
  await assignAndClose(i1.id, "AgentB375");
  const db1 = new Database(join(dataDir, "juzhong.db"));
  db1.query("UPDATE conversations SET assignee = 'agentb375' WHERE id = ?")
    .run(i1.id);
  db1.close();
  const i2 = await start({ visitorName: "丑375", memberId: "h375" });
  const ri = await auto(i2.id);
  check("存量接待人异写法认本人派回头客",
    ri.assigned === "AgentB375" && ri.assignReason === "returning_customer",
    JSON.stringify(ri));
  await action("updateConversation", { ...S, id: i2.id, status: "closed" });
  await saveSettings((cur) => ({ ...cur, agents: cur.agents.map((a) =>
    a.name === "AgentB375" ? { ...a, capacity: 1 } : a) }));
  const i3 = await start({ visitorName: "占位375" });
  await action("updateConversation",
    { ...S, id: i3.id, status: "active", assignee: "AgentB375" });
  const db2 = new Database(join(dataDir, "juzhong.db"));
  db2.query("UPDATE conversations SET assignee = 'AGENTB375' WHERE id = ?")
    .run(i3.id);
  db2.close();
  /* 先关掉前面派给「我」的接待中会话，免得「我」接满干扰回退断言 */
  for (const id of [b2.id, c1.id, f3.id, g1.id, h1.id]) {
    await action("updateConversation", { ...S, id, status: "closed" });
  }
  const i4 = await start({ visitorName: "寅375", memberId: "H375" });
  const ri2 = await auto(i4.id);
  check("异写法接待中会话计入容量、接满回退策略派单",
    ri2.assigned === "我" && ri2.assignReason === "priority"
    && ri2.assignDetail.includes("AgentB375接待已满"),
    JSON.stringify(ri2));
} catch (e) {
  fail++;
  console.log("  ✗ 脚本异常", e instanceof Error ? e.stack : String(e));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\ntest-v375: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
