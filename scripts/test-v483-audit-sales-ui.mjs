// v4.8.3 回归：系统通知已读回执与未读催读。改前
// 实测（v4.8.2 本地服务）：管理员发布通知、客服甲
// 标记已读后，管理员列表无回执字段，调
// getSystemNoticeReceipts/remindSystemNoticeUnread
// 均回 400 未知接口，未读客服乙站内通知为 0。
// 现回执只经 systemNoticeReceipts 聚合（应读认当前
// 启用成员、发布人本人不计入），催读 4 小时冷却
// 条件更新认领。迁移 0095。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.8.3",
  JSON.parse(read("package.json")).version === "4.8.3");
check("update-core CURRENT_VERSION 4.8.3",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.8.3"'));
const site = read("website/index.html");
check("官网 v4.8.3 与 v4.8<em>.3</em> 且无旧版、含回执催读功能行",
  site.includes("v4.8.3") && site.includes("v4.8<em>.3</em>")
  && !site.includes("4.8.2") && site.includes("系统通知已读回执与未读催读"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.8.3、迁移至 0095",
  readme.includes("当前版本：**v4.8.3**")
  && readme.includes("## v4.8.3 发布说明")
  && readme.includes("0095_system_notice_receipts.sql")
  && readme.includes("`drizzle/0001–0095`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.8.3",
  actions.indexOf('version: "4.8.3"') > 0
  && actions.indexOf('version: "4.8.3"')
    < actions.indexOf('version: "4.8.2"'));
check("AGENTS.md v4.8.3 口径行",
  read("AGENTS.md").includes("（v4.8.3）：系统通知已读回执与未读催读唯一口径"));
check("唯一口径接线（回执聚合/催读冷却/发布人改名/已读时刻保留）",
  actions.includes("async function systemNoticeReceipts")
  && actions.includes("SYSTEM_NOTICE_REMIND_COOLDOWN_MS = 4 * 3600_000")
  && actions.includes("getSystemNoticeReceipts: defineAction")
  && actions.includes("remindSystemNoticeUnread: defineAction")
  && read("server/src/runner.ts").includes('"getSystemNoticeReceipts"')
  && read("server/src/runner.ts").includes("remindSystemNoticeUnread: \"催读系统通知\""));
check("迁移 0095 双份同名同内容",
  existsSync(join(root, "drizzle/0095_system_notice_receipts.sql"))
  && read("drizzle/0095_system_notice_receipts.sql")
    === read("migrations/0095_system_notice_receipts.sql")
  && read("drizzle/0095_system_notice_receipts.sql")
    .includes("last_reminded_at"));
const app = read("client/src/App.tsx");
check("前端回执展开/催读按钮/口径明示",
  app.includes("已读回执") && app.includes("催读未读成员")
  && app.includes("应读认当前启用成员（发布人本人不计入）")
  && app.includes("getSystemNoticeReceipts")
  && app.includes("remindSystemNoticeUnread"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v483-"));
const dataDir = join(work, "data");
const port = 48360 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 300);
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword,
      confirmPassword: newPassword });
  }
  return l.sessionToken;
}
function dbRun(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { db.query(sql).run(...params); } finally { db.close(); }
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit483!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_PER_MIN: "10000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) health = await r.json();
    } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.8.3", health?.version === "4.8.3",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit483!",
    "AdminPass483!") };
  const mkMember = async (account, name, role = "agent") => {
    const r = await action("createAccount", { ...S, account, name, role,
      password: "MemberInit483!" });
    check(`建成员 ${name}`, r.status === 200, errOf(r));
    const token = await loginAs(account, "MemberInit483!",
      "MemberPass483!");
    check(`成员 ${name} 登录拿到会话`, Boolean(token));
    return { sessionToken: token };
  };
  const A = await mkMember("agent483a@example.com", "客服甲483");
  const B = await mkMember("agent483b@example.com", "客服乙483");
  const M2 = await mkMember("admin483b@example.com", "管理员乙483", "admin");
  // 试用坐席上限 5：建后续成员前把坐席置离线腾登录位
  // （回执应读认启用账号、不认在线状态，腾位不影响口径）
  const freeSeats = async () => {
    const cur = dataOf(await action("getSettings", S)).settings;
    await action("saveSettings", { ...S, settings: { ...cur,
      agents: cur.agents.map((a) => ({ ...a, presence: "offline",
        online: false })) } });
  };
  const receipts = async (id, who = S) =>
    dataOf(await action("getSystemNoticeReceipts", { ...who, id }));
  const publish = async (title, audience = "all", who = S) => {
    const r = await action("publishSystemNotice",
      { ...who, title, body: `正文密483-${title}`, severity: "warn",
        audience });
    check(`发布通知 ${title}`, r.status === 200, errOf(r));
    return dataOf(r).id;
  };

  // A：全体通知回执（发布人不计入、已读带时刻）
  const idA = await publish("退款口径变更483");
  await action("markSystemNoticesRead", { ...A, ids: [idA] });
  const recA = await receipts(idA);
  check("应读 3 人（甲乙+管理员乙，发布人不计入）",
    recA.eligibleCount === 3, JSON.stringify(recA));
  check("已读 1 未读 2 已读率 33.3",
    recA.readCount === 1 && recA.unreadCount === 2
    && recA.readRate === 33.3, JSON.stringify(recA));
  check("已读名单为客服甲483且带已读时刻",
    recA.readers?.length === 1 && recA.readers[0].name === "客服甲483"
    && Boolean(recA.readers[0].readAt), JSON.stringify(recA.readers));
  check("未读名单含客服乙483与管理员乙483、不含发布人",
    recA.unread?.some((u) => u.name === "客服乙483")
    && recA.unread?.some((u) => u.name === "管理员乙483")
    && !recA.unread?.some((u) => u.name === recA.createdBy),
    JSON.stringify(recA.unread));

  // B：普通客服无回执/催读入口
  const agentRec = await action("getSystemNoticeReceipts", { ...A, id: idA });
  check("普通客服查回执被拒绝", agentRec.status >= 400, errOf(agentRec));
  const agentRemind = await action("remindSystemNoticeUnread",
    { ...A, id: idA });
  check("普通客服催读被拒绝", agentRemind.status >= 400,
    errOf(agentRemind));

  // C：催读只催未读、只带标题、冷却防重复
  const remind1 = await action("remindSystemNoticeUnread", { ...S, id: idA });
  check("催读成功催 2 人", remind1.status === 200
    && dataOf(remind1).remindedCount === 2
    && dataOf(remind1).remindCount === 1, errOf(remind1));
  const bNotifs = dataOf(await action("listNotifications", B)).items ?? [];
  const bRemind = bNotifs.find((n) => n.title.includes("系统通知待确认"));
  check("未读客服乙收到催读站内通知且不带正文",
    Boolean(bRemind) && bRemind.title.includes("退款口径变更483")
    && !JSON.stringify(bRemind).includes("正文密483"),
    JSON.stringify(bNotifs));
  const aNotifs = dataOf(await action("listNotifications", A)).items ?? [];
  check("已读客服甲不收催读",
    !aNotifs.some((n) => n.title.includes("系统通知待确认")),
    JSON.stringify(aNotifs));
  const remind2 = await action("remindSystemNoticeUnread", { ...S, id: idA });
  check("4 小时冷却内重复催读拒绝",
    remind2.status >= 400 && errOf(remind2).includes("4 小时"),
    errOf(remind2));
  const recA2 = await receipts(idA);
  check("回执带催读次数与冷却结束时刻",
    recA2.remindCount === 1 && Boolean(recA2.lastRemindedAt)
    && Boolean(recA2.remindCooldownUntil), JSON.stringify(recA2));
  await action("markSystemNoticesRead", { ...B, ids: [idA] });
  const recA3 = await receipts(idA);
  check("催读后标记已读回执更新（已读 2 未读 1）",
    recA3.readCount === 2 && recA3.unreadCount === 1,
    JSON.stringify(recA3));

  // D：仅管理员通知应读只认管理员
  const idD = await publish("仅管理员口径483", "admin");
  const recD = await receipts(idD);
  check("仅管理员通知应读只有管理员乙483",
    recD.eligibleCount === 1 && recD.unread?.[0]?.name === "管理员乙483",
    JSON.stringify(recD));
  const remindD = await action("remindSystemNoticeUnread", { ...S, id: idD });
  check("仅管理员通知催读 1 人", dataOf(remindD).remindedCount === 1,
    errOf(remindD));
  const bList = dataOf(await action("listSystemNotices",
    { ...B, kind: "manual" })).items ?? [];
  check("普通客服列表不见仅管理员通知",
    !bList.some((n) => n.id === idD), JSON.stringify(bList.map((n) => n.id)));

  // E：派生通知不做回执不催读
  dbRun("INSERT INTO system_notices (kind, severity, title, body,"
    + " audience, dedupe_key, is_active, created_by, created_at)"
    + " VALUES ('derived','warn','派生通知483','','admin',"
    + " 'test483:derived',1,'系统',?)", Date.now());
  const derivedId = Number(new Database(join(dataDir, "juzhong.db"))
    .query("SELECT id FROM system_notices WHERE dedupe_key='test483:derived'")
    .get().id);
  const recDerived = await action("getSystemNoticeReceipts",
    { ...S, id: derivedId });
  check("派生通知查回执拒绝并明示",
    recDerived.status >= 400 && errOf(recDerived).includes("派生"),
    errOf(recDerived));
  const remindDerived = await action("remindSystemNoticeUnread",
    { ...S, id: derivedId });
  check("派生通知催读拒绝", remindDerived.status >= 400,
    errOf(remindDerived));
  const recMissing = await action("getSystemNoticeReceipts",
    { ...S, id: 999999 });
  check("不存在通知查回执拒绝", recMissing.status >= 400,
    errOf(recMissing));

  // F：已过期/已下线可查回执不可催
  const idF = await publish("过期通知483");
  dbRun("UPDATE system_notices SET expires_at = ? WHERE id = ?",
    Date.now() - 1000, idF);
  const recF = await receipts(idF);
  check("已过期通知回执仍可查", recF.id === idF
    && recF.eligibleCount === 3, JSON.stringify(recF));
  const remindF = await action("remindSystemNoticeUnread", { ...S, id: idF });
  check("已过期通知催读拒绝", remindF.status >= 400
    && errOf(remindF).includes("过期"), errOf(remindF));
  const idF2 = await publish("下线通知483");
  await action("deactivateSystemNotice", { ...S, id: idF2 });
  const recF2 = await receipts(idF2);
  check("已下线通知回执仍可查且 isActive=false",
    recF2.id === idF2 && recF2.isActive === false, JSON.stringify(recF2));
  const remindF2 = await action("remindSystemNoticeUnread",
    { ...S, id: idF2 });
  check("已下线通知催读拒绝", remindF2.status >= 400
    && errOf(remindF2).includes("下线"), errOf(remindF2));

  // G：全员已读拒绝催读、已读率 100
  const idG = await publish("全员已读483");
  for (const who of [A, B, M2]) {
    await action("markSystemNoticesRead", { ...who, ids: [idG] });
  }
  const recG = await receipts(idG);
  check("全员已读率 100 未读 0",
    recG.readRate === 100 && recG.unreadCount === 0,
    JSON.stringify(recG));
  const remindG = await action("remindSystemNoticeUnread", { ...S, id: idG });
  check("全员已读催读拒绝", remindG.status >= 400
    && errOf(remindG).includes("全部已读"), errOf(remindG));

  // H：停用不计入、重新启用原已读仍认；新加入计入
  await freeSeats();
  const D = await mkMember("agent483d@example.com", "客服丁483");
  const idH = await publish("停用口径483");
  const markD = await action("markSystemNoticesRead", { ...D, ids: [idH] });
  check("客服丁483 标记已读成功", markD.status === 200
    && dataOf(markD).readCount === 1, errOf(markD));
  const recH1 = await receipts(idH);
  check("新加入成员计入应读（4 人）且已读认丁",
    recH1.eligibleCount === 4
    && recH1.readers?.some((r) => r.name === "客服丁483"),
    JSON.stringify(recH1));
  const accounts1 = dataOf(await action("listAccounts", S)).items ?? [];
  const ding = accounts1.find((a) => a.name === "客服丁483");
  await action("setAccountEnabled", { ...S, id: ding.id, enabled: false });
  const recH2 = await receipts(idH);
  check("停用成员不计入应读与已读（回 3 人）",
    recH2.eligibleCount === 3
    && !recH2.readers?.some((r) => r.name === "客服丁483"),
    JSON.stringify(recH2));
  await action("setAccountEnabled", { ...S, id: ding.id, enabled: true });
  const recH3 = await receipts(idH);
  const dingReadAt = recH3.readers?.find(
    (r) => r.name === "客服丁483")?.readAt;
  check("重新启用后原已读仍认",
    recH3.eligibleCount === 4 && Boolean(dingReadAt),
    JSON.stringify(recH3));

  // I：成员改名保留已读时刻；发布人改名回执仍认本人
  await action("updateAccount", { ...S, id: ding.id, name: "客服戊483",
    role: "agent", email: "agent483d@example.com" });
  const recI = await receipts(idH);
  check("改名后已读名单认新名且已读时刻不变",
    recI.readers?.some((r) => r.name === "客服戊483"
      && r.readAt === dingReadAt), JSON.stringify(recI.readers));
  await freeSeats();
  const M2b = { sessionToken: await loginAs("admin483b@example.com",
    "MemberPass483!", "MemberPass483!") };
  const idI = await publish("管理员乙发布483", "all", M2b);
  const accounts2 = dataOf(await action("listAccounts", S)).items ?? [];
  const m2 = accounts2.find((a) => a.name === "管理员乙483");
  await action("updateAccount", { ...S, id: m2.id, name: "管理员丙483",
    role: "admin", email: "admin483b@example.com" });
  const recI2 = await receipts(idI);
  check("发布人改名连带回执 createdBy 且本人不计入应读",
    recI2.createdBy === "管理员丙483"
    && !recI2.unread?.some((u) => u.name === "管理员丙483")
    && recI2.eligibleCount === 4, JSON.stringify(recI2));

  // J：移除成员删已读行、同名新账号不继承
  await freeSeats();
  const E = await mkMember("agent483e@example.com", "客服己483");
  const idJ = await publish("移除口径483");
  await action("markSystemNoticesRead", { ...E, ids: [idJ] });
  const recJ1 = await receipts(idJ);
  check("移除前应读含己且已读认己",
    recJ1.readers?.some((r) => r.name === "客服己483"),
    JSON.stringify(recJ1));
  const accounts3 = dataOf(await action("listAccounts", S)).items ?? [];
  const ji = accounts3.find((a) => a.name === "客服己483");
  await action("deleteAccount", { ...S, id: ji.id });
  const recJ2 = await receipts(idJ);
  check("移除成员后应读与已读均不含己",
    !recJ2.readers?.some((r) => r.name === "客服己483")
    && !recJ2.unread?.some((u) => u.name === "客服己483"),
    JSON.stringify(recJ2));

  // K：催读进审计只记编号人数不记正文名单
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "remindSystemNoticeUnread", outcome: "success" }));
  const auditItem = (audit.items ?? []).find(
    (i) => i.target.includes(`id=#${idA}`));
  check("催读审计留痕（动作/编号/人数）",
    Boolean(auditItem) && auditItem.actionLabel === "催读系统通知"
    && auditItem.target.includes(`id=#${idA}`)
    && auditItem.detail.includes("remindedCount=2"),
    JSON.stringify(auditItem));
  check("催读审计不带通知正文",
    !JSON.stringify(audit.items ?? []).includes("正文密483"),
    JSON.stringify(audit.items).slice(0, 300));
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
