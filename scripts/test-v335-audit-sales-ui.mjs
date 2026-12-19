/* v3.3.5 审计/UI/售卖回归：待处理工单计数口径三处对齐
   （此前 listTickets.openTotal / stats.ticketOpen / 客户画像
   openTicketCount 只算待处理+处理中，唯独 mySummary 按未关闭
   算、已解决混入，「我的」比列表/统计多报；访客留言上限 5 张
   也按未关闭算，已解决占满上限后访客留言被拒。现全站待处理
   =待处理+处理中，已解决/已关闭/演示不计）。登录页未动；
   微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
const i18nSrc = read("client/src/i18n.tsx");
check("版本 3.3.5 多处一致", CUR === "3.3.5"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.3<em>.5</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.3.5）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("待处理口径接线（mySummary/访客上限/界面文案）",
  actSrc.includes("v3.3.5 待处理工单三处同口径")
  && actSrc.includes("status IN ('待处理', '处理中')")
  && !actSrc.includes("WHERE is_demo = 0 AND status <> '已关闭'")
  && i18nSrc.includes("待处理/处理中的工单数，已解决/已关闭不计")
  && !i18nSrc.includes("含已解决（不含演示工单）")
  && appSrc.includes("待处理/处理中共 {q.data.openTotal} 张"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v335-"));
const port = 33500 + Math.floor(Math.random() * 90);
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
  const { token: admin } = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  const tokens = {};
  for (const [account, name] of [
    ["a335@example.com", "客服甲335"],
    ["b335@example.com", "客服乙335"],
  ]) {
    const mk = await action("createAccount", { ...S, account, name,
      role: "agent", password: "InitPass456!" });
    check(`建坐席 ${name}`, dataOf(mk).ok === true, errOf(mk));
    tokens[name] = (await loginAs(account, "InitPass456!")).token;
    await action("setMyPresence",
      { sessionToken: tokens[name], presence: "online" });
  }
  check("两客服登录上线", Object.values(tokens).every(Boolean));

  const vs = dataOf(await action("visitorStart",
    { visitorName: "客户335", contact: "13800000335", channel: "网站" }));
  check("访客建会话", Boolean(vs.id), JSON.stringify(vs));

  /* 7 张真实工单（全关联同一客户会话）：
     待处理甲/处理中甲/已解决甲/待处理乙/已解决未认领/
     待处理未认领/已关闭未认领；待处理口径=4 */
  const mkTicket = async (title, status, claimBy) => {
    const r = await action("saveTicket", { ...S, title, status,
      contact: "13800000335", conversationId: vs.id });
    const id = dataOf(r).id;
    if (!id) throw new Error(`建工单 ${title} 失败 ${errOf(r)}`);
    if (claimBy) {
      const c = await action("claimTicket",
        { sessionToken: tokens[claimBy], id, agentName: claimBy });
      if (!dataOf(c).ok) throw new Error(`认领 ${title} 失败 ${errOf(c)}`);
    }
    return id;
  };
  await mkTicket("待处理甲335", "待处理", "客服甲335");
  await mkTicket("处理中甲335", "处理中", "客服甲335");
  const resolvedMine = await mkTicket("已解决甲335", "已解决", "客服甲335");
  await mkTicket("待处理乙335", "待处理", "客服乙335");
  await mkTicket("已解决未认领335", "已解决", "");
  await mkTicket("待处理未认领335", "待处理", "");
  await mkTicket("已关闭335", "已关闭", "");

  /* 演示待处理工单直插（触发器维护预聚合），三处都不计 */
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  db.query(`INSERT INTO tickets
    (title, description, contact, priority, status, conversation_id,
     owner, source, is_demo, created_at, updated_at)
    VALUES ('演示待处理335', '', '', '普通', '待处理', ?, '客服甲335',
     '', 1, ?, ?)`).run(vs.id, now, now);
  db.close();

  const my = async (token) =>
    dataOf(await action("mySummary", { sessionToken: token }));
  const list = dataOf(await action("listTickets", { ...S }));
  const stAdmin = dataOf(await action("stats", { ...S, range: "all" }));
  const stA = dataOf(await action("stats",
    { sessionToken: tokens["客服甲335"], range: "all" }));

  /* 管理员三处对齐：我的=列表角标=统计未结=4（此前我的=6，
     多出 2 张已解决） */
  const myAdmin = await my(admin);
  check("管理员我的待处理=4（已解决/已关闭/演示不计）",
    myAdmin.openTickets === 4, JSON.stringify(myAdmin));
  check("工单列表 openTotal=4 与我的对齐",
    list.openTotal === 4, JSON.stringify({ openTotal: list.openTotal }));
  check("统计未结工单 ticketOpen=4 与我的/列表对齐",
    stAdmin.ticketOpen === 4, JSON.stringify({ ticketOpen: stAdmin.ticketOpen }));

  /* 普通客服作用域不变：甲=自己 2+未认领待处理 1=3（此前含
     自己已解决+未认领已解决=5）；乙=自己 1+未认领 1=2；
     统计甲只算自己负责=2 */
  const myA = await my(tokens["客服甲335"]);
  const myB = await my(tokens["客服乙335"]);
  check("客服甲我的待处理=3、客服乙=2（作用域不变、已解决不计）",
    myA.openTickets === 3 && myB.openTickets === 2,
    JSON.stringify({ myA, myB }));
  check("统计客服甲未结=2（只算自己负责）",
    stA.ticketOpen === 2, JSON.stringify({ ticketOpen: stA.ticketOpen }));

  /* 客户画像：待处理 4 / 全部真实工单 7（演示不计） */
  const customers = dataOf(await action("listCustomers",
    { ...S, search: "客户335" }));
  const key = customers.items?.[0]?.customerKey ?? "";
  const profile = dataOf(await action("getCustomerProfile",
    { ...S, customerKey: key }));
  check("客户画像待处理=4、工单总数=7 与三处对齐",
    Boolean(key) && profile.openTicketCount === 4
    && profile.ticketCount === 7,
    JSON.stringify({ key, open: profile.openTicketCount,
      total: profile.ticketCount }));

  /* 已解决→已关闭后四处数字不变（关单不回退/不重复扣减） */
  const close = await action("updateTicketStatus", { ...S,
    id: resolvedMine, status: "已关闭", agentName: "admin" });
  check("已解决工单关单成功", dataOf(close).ok === true, errOf(close));
  const myAdmin2 = await my(admin);
  const list2 = dataOf(await action("listTickets", { ...S }));
  check("关单后我的/列表仍为 4",
    myAdmin2.openTickets === 4 && list2.openTotal === 4,
    JSON.stringify({ myAdmin2, openTotal: list2.openTotal }));

  /* 访客留言上限：5 张已解决不占上限，访客仍可留言；
     待处理/处理中满 5 张才拒绝 */
  const vs2 = dataOf(await action("visitorStart",
    { visitorName: "访客335", channel: "网站" }));
  for (let i = 0; i < 5; i++) {
    const r = await action("saveTicket", { ...S,
      title: `已解决访客335-${i}`, status: "已解决",
      conversationId: vs2.id });
    if (!dataOf(r).id) throw new Error(`建已解决工单失败 ${errOf(r)}`);
  }
  const visitorTicket = () => action("saveTicket", {
    title: "访客留言335", description: "还有问题",
    conversationId: vs2.id, visitorToken: vs2.visitorToken });
  const v1 = await visitorTicket();
  check("5 张已解决不占上限，访客留言建单成功",
    Boolean(dataOf(v1).id), errOf(v1));
  for (let i = 0; i < 4; i++) {
    await action("saveTicket", { ...S, title: `待处理访客335-${i}`,
      status: "待处理", conversationId: vs2.id });
  }
  const v2 = await visitorTicket();
  check("待处理满 5 张后访客留言被拒并明示",
    !dataOf(v2).id && errOf(v2).includes("5 张未处理工单"),
    JSON.stringify(v2.body).slice(0, 300));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.3.5 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
