/* v3.3.3 审计/UI/售卖回归：工单 SLA 解决时刻与改优先级重算
   到期（此前无「何时解决」字段，列表与统计拿 updated_at 当
   完成时刻：按时解决后加备注/改标题/关单推过解决到期就翻
   逾期、SLA 达成率虚低；改优先级只改字段不到期，紧急单不报
   逾期、低优先误报）。登录页未动；微信/QQ/在线支付未配置
   不变。用 bun 运行。 */
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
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
const mig = read("drizzle/0039_ticket_sla_resolved_at.sql");
check("版本 3.3.3 多处一致", CUR === "3.3.3"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.3<em>.3</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.3.3）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("SLA 解决时刻接线（schema/迁移/三路径/前端）",
  read("server/src/schema.ts").includes("slaResolvedAt")
  && mig.includes("ADD COLUMN sla_resolved_at")
  && mig.includes("变更为「已解决」")
  && mig.includes("COALESCE(NEW.sla_resolved_at, NEW.updated_at)")
  && actSrc.includes("function ticketResolvedAtPatch")
  && (actSrc.match(/ticketResolvedAtPatch\(/g) ?? []).length >= 4
  && appSrc.includes("解决于"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v333-"));
const port = 33300 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = (dir = dataDir, extraEnv = {}) => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!", ...extraEnv },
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
const H = 3600000;
const hoursBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / H;

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const { token: admin, user } = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const agentName = user?.agentName ?? user?.name ?? "管理员";
  const getTicket = async (search) => {
    const r = dataOf(await action("listTickets", { ...S, search }));
    return (r.items ?? [])[0] ?? null;
  };
  const statsAll = async () =>
    dataOf(await action("stats", { ...S, range: "all" }));

  /* 建单：普通档到期 首次响应 8h / 解决 24h（默认 SLA） */
  const t1 = dataOf(await action("saveTicket", { ...S,
    title: "SLA333 主工单", description: "测解决时刻",
    priority: "普通", status: "待处理", agentName }));
  check("建工单成功", t1.id > 0, JSON.stringify(t1));
  let tk = await getTicket("SLA333 主工单");
  check("普通档到期为建单+8h/+24h 且未解决无解决时刻",
    Math.abs(hoursBetween(tk.createdAt, tk.slaFirstResponseDueAt) - 8) < 0.01
    && Math.abs(hoursBetween(tk.createdAt, tk.slaResolveDueAt) - 24) < 0.01
    && tk.slaResolvedAt === null,
    JSON.stringify(tk));

  /* 改优先级：到期按新档从建单时刻重算（此前只改字段） */
  await action("saveTicket", { ...S, id: t1.id, title: tk.title,
    description: tk.description, contact: tk.contact,
    priority: "紧急", status: "待处理", agentName });
  tk = await getTicket("SLA333 主工单");
  check("普通→紧急到期重算为建单+1h/+4h",
    tk.priority === "紧急"
    && Math.abs(hoursBetween(tk.createdAt, tk.slaFirstResponseDueAt) - 1) < 0.01
    && Math.abs(hoursBetween(tk.createdAt, tk.slaResolveDueAt) - 4) < 0.01,
    JSON.stringify(tk));
  await action("saveTicket", { ...S, id: t1.id, title: tk.title,
    description: tk.description, contact: tk.contact,
    priority: "普通", status: "待处理", agentName });
  tk = await getTicket("SLA333 主工单");
  check("紧急→普通到期重算回建单+8h/+24h",
    Math.abs(hoursBetween(tk.createdAt, tk.slaResolveDueAt) - 24) < 0.01,
    JSON.stringify(tk));

  /* 处理中不记解决时刻；已解决记首次解决时刻 */
  await action("updateTicketStatus", { ...S, id: t1.id,
    status: "处理中", agentName });
  tk = await getTicket("SLA333 主工单");
  check("处理中仍无解决时刻", tk.slaResolvedAt === null, JSON.stringify(tk));
  await action("updateTicketStatus", { ...S, id: t1.id,
    status: "已解决", agentName });
  tk = await getTicket("SLA333 主工单");
  const resolvedAt = tk.slaResolvedAt;
  check("已解决记解决时刻且 SLA 正常",
    Boolean(resolvedAt) && tk.sla === "normal", JSON.stringify(tk));
  let st = await statsAll();
  check("统计 SLA 达成率 100%（1/1）",
    st.slaResolvedCount === 1 && st.slaResolveRate === 100,
    JSON.stringify({ c: st.slaResolvedCount, r: st.slaResolveRate }));

  /* 解决后备注+改标题+关单：解决时刻不刷新、不翻逾期 */
  await action("addTicketNote", { ...S, id: t1.id, agentName,
    body: "解决后补充备注333" });
  await action("saveTicket", { ...S, id: t1.id,
    title: "SLA333 主工单（改名）", description: tk.description,
    contact: tk.contact, priority: "普通", status: "已解决", agentName });
  await action("updateTicketStatus", { ...S, id: t1.id,
    status: "已关闭", agentName });
  tk = await getTicket("SLA333 主工单");
  check("备注/改名/关单后解决时刻不变",
    tk.status === "已关闭" && tk.slaResolvedAt === resolvedAt
    && tk.sla === "normal", JSON.stringify(tk));

  /* 把 updated_at 推过解决到期 10 天（模拟解决后长期跟进）：
     此前列表+统计双双翻逾期，现只认解决时刻 */
  const db = new Database(join(dataDir, "juzhong.db"));
  db.query("UPDATE tickets SET updated_at = sla_resolve_due_at + ? WHERE id = ?")
    .run(10 * 24 * H, t1.id);
  tk = await getTicket("SLA333 主工单");
  st = await statsAll();
  check("updated_at 越过到期后列表仍 SLA 正常",
    tk.sla === "normal", JSON.stringify(tk));
  check("updated_at 越过到期后统计达成率仍 100%",
    st.slaResolvedCount === 1 && st.slaResolveRate === 100,
    JSON.stringify({ c: st.slaResolvedCount, r: st.slaResolveRate }));

  /* 出生即已解决（客服补录）同步记解决时刻 */
  const t2 = dataOf(await action("saveTicket", { ...S,
    title: "SLA333 补录已解决", priority: "高", status: "已解决",
    agentName }));
  const tk2 = await getTicket("SLA333 补录已解决");
  check("补录已解决工单有解决时刻且 SLA 正常",
    t2.id > 0 && Boolean(tk2.slaResolvedAt) && tk2.sla === "normal",
    JSON.stringify(tk2));

  /* 存量行：解决时刻在到期前、updated_at 在到期后（迁移回填
     后的形态）统计按时；无解决时刻且 updated_at 越期按旧
     口径逾期（兜底不误判按时） */
  const now = Date.now();
  const ins = db.query(`INSERT INTO tickets
    (title, description, contact, priority, status, owner, source,
     is_demo, sla_first_response_due_at, sla_resolve_due_at,
     sla_resolved_at, created_at, updated_at)
    VALUES (?, '', '', '普通', ?, '', '', 0, ?, ?, ?, ?, ?)`);
  ins.run("SLA333 存量按时", "已关闭", now - 10 * 24 * H,
    now - 9 * 24 * H, now - Math.floor(9.5 * 24 * H),
    now - 10 * 24 * H, now);
  ins.run("SLA333 存量逾期", "已解决", now - 10 * 24 * H,
    now - 9 * 24 * H, null, now - 10 * 24 * H, now - 8 * 24 * H);
  db.close();
  const legacyOk = await getTicket("SLA333 存量按时");
  const legacyLate = await getTicket("SLA333 存量逾期");
  st = await statsAll();
  check("存量按时解决（updated_at 越期）列表正常",
    legacyOk.sla === "normal", JSON.stringify(legacyOk));
  check("存量无解决时刻越期仍判逾期（兜底旧口径）",
    legacyLate.sla === "overdue", JSON.stringify(legacyLate));
  check("统计三处对齐：4 张已解决、3 张按时、达成率 75%",
    st.slaResolvedCount === 4 && st.slaResolveRate === 75,
    JSON.stringify({ c: st.slaResolvedCount, r: st.slaResolveRate }));

  /* 已关闭工单改优先级：到期重算、解决时刻不动 */
  tk = await getTicket("SLA333 主工单");
  await action("saveTicket", { ...S, id: t1.id, title: tk.title,
    description: tk.description, contact: tk.contact,
    priority: "低", status: "已关闭", agentName });
  tk = await getTicket("SLA333 主工单");
  check("已关闭改低优先到期重算建单+72h、解决时刻不变",
    Math.abs(hoursBetween(tk.createdAt, tk.slaResolveDueAt) - 72) < 0.01
    && tk.slaResolvedAt === resolvedAt && tk.sla === "normal",
    JSON.stringify(tk));
  /* 真实升级回填：旧库（迁移到 0038）里按时解决、之后
     updated_at 被推过到期的工单，升级跑 0039 后解决时刻
     按处理记录首次解决事件回填，列表与统计恢复按时 */
  await stopServer();
  const upDir = mkdtempSync(join(tmpdir(), "juzhong-v333-up-"));
  const migDir = mkdtempSync(join(tmpdir(), "juzhong-v333-mig-"));
  try {
    for (const f of readdirSync(join(root, "drizzle"))
      .filter((f) => f.endsWith(".sql") && !f.startsWith("0039"))) {
      copyFileSync(join(root, "drizzle", f), join(migDir, f));
    }
    startServer(upDir, { MIGRATIONS_DIR: migDir });
    await waitHealth();
    const up = await loginAs("admin", "TestPass123!");
    const US = { sessionToken: up.token };
    const upName = up.user?.agentName ?? up.user?.name ?? "管理员";
    void US; void upName;
    /* 旧版程序写下的数据形态直插模拟（新代码在未跑 0039
       的库上本就写不了新列，真实升级是新程序启动先跑迁移
       再对外服务）：按时解决事件在建单后 1 小时，之后
       updated_at 被备注推过解决到期 10 天 */
    const udb = new Database(join(upDir, "juzhong.db"));
    const t0 = Date.now() - 20 * 24 * H;
    const insUp = udb.query(`INSERT INTO tickets
      (title, description, contact, priority, status, owner, source,
       is_demo, sla_first_response_due_at, sla_resolve_due_at,
       created_at, updated_at)
      VALUES ('SLA333 升级回填', '', '', '普通', '已解决', '', '', 0,
        ?, ?, ?, ?) RETURNING id`).get(
      t0 + 8 * H, t0 + 24 * H, t0, t0 + 24 * H + 10 * 24 * H);
    const ev = { at: t0 + H };
    udb.query(`INSERT INTO ticket_events
      (ticket_id, type, operator, detail, created_at)
      VALUES (?, 'status', '客服', '状态由「处理中」变更为「已解决」', ?)`)
      .run(insUp.id, ev.at);
    udb.close();
    await stopServer();
    startServer(upDir);
    const upHealth = await waitHealth();
    const relogin = dataOf(await action("login",
      { account: "admin", password: "AgentPass456!" }));
    const items = dataOf(await action("listTickets",
      { sessionToken: relogin.sessionToken, search: "SLA333 升级回填" })).items;
    const upStats = dataOf(await action("stats",
      { sessionToken: relogin.sessionToken, range: "all" }));
    check("升级后服务版本一致且旧账号可登录",
      upHealth?.version === CUR && Boolean(relogin.sessionToken));
    check("0039 回填解决时刻=首次解决事件时刻、列表恢复按时",
      Boolean(ev) && items[0]?.slaResolvedAt === new Date(Number(ev.at)).toISOString()
      && items[0]?.sla === "normal",
      JSON.stringify({ ev, item: items[0] }));
    check("0039 回填后统计达成率恢复 100%",
      upStats.slaResolvedCount === 1 && upStats.slaResolveRate === 100,
      JSON.stringify({ c: upStats.slaResolvedCount, r: upStats.slaResolveRate }));
  } finally {
    await stopServer();
    rmSync(upDir, { recursive: true, force: true });
    rmSync(migDir, { recursive: true, force: true });
  }
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.3.3 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
