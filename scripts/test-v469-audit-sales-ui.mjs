// v4.6.9 回归：交接班记录（下班交代未完事项，
// 接班人确认已阅留回执）。改前实测（v4.6.8 本地
// 服务）：listShiftHandovers/saveShiftHandover/
// ackShiftHandover/deleteShiftHandover 均 400
// 未知接口。现全员发布/确认回执/编辑重置确认
// 唯一口径。运行前先 build。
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
check("package.json 版本 4.6.9",
  JSON.parse(read("package.json")).version === "4.6.9");
check("update-core CURRENT_VERSION 4.6.9",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.6.9"'));
const site = read("website/index.html");
check("官网 v4.6.9 与 v4.6<em>.9</em> 且无旧版、含交接班记录功能行",
  site.includes("v4.6.9") && site.includes("v4.6<em>.9</em>")
  && !site.includes("4.6.8") && site.includes("交接班记录"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.6.9、迁移至 0083",
  readme.includes("当前版本：**v4.6.9**")
  && readme.includes("## v4.6.9 发布说明")
  && readme.includes("0083_shift_handovers.sql")
  && readme.includes("drizzle/0001–0083"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.6.9",
  actions.indexOf('version: "4.6.9"') > 0
  && actions.indexOf('version: "4.6.9"')
    < actions.indexOf('version: "4.6.8"'));
check("AGENTS.md v4.6.9 口径行",
  read("AGENTS.md").includes("（v4.6.9）：交接班记录唯一口径"));
check("唯一口径接线（发布/确认/清单/删除/通知）",
  actions.includes("listShiftHandovers: defineAction")
  && actions.includes("saveShiftHandover: defineAction")
  && actions.includes("ackShiftHandover: defineAction")
  && actions.includes("deleteShiftHandover: defineAction")
  && actions.includes("async function notifyShiftHandoverTeam"));
check("级联接线（改名/移除成员交接班连带）",
  actions.includes("schema.shiftHandovers)")
  && actions.includes("DELETE FROM shift_handover_acks")
  && actions.includes("db.delete(schema.shiftHandoverAcks)"));
check("迁移 0083 双份一致且建两表",
  existsSync(join(root, "drizzle/0083_shift_handovers.sql"))
  && existsSync(join(root, "migrations/0083_shift_handovers.sql"))
  && read("drizzle/0083_shift_handovers.sql")
    === read("migrations/0083_shift_handovers.sql")
  && read("drizzle/0083_shift_handovers.sql")
    .includes("CREATE TABLE shift_handovers")
  && read("drizzle/0083_shift_handovers.sql")
    .includes("CREATE TABLE shift_handover_acks"));
const runner = read("server/src/runner.ts");
check("runner 审计登记+交接班清单只读",
  runner.includes('saveShiftHandover: "保存交接班记录"')
  && runner.includes('ackShiftHandover: "确认交接班记录"')
  && runner.includes('deleteShiftHandover: "删除交接班记录"')
  && runner.includes('"listShiftHandovers", // v4.6.9'));
const app = read("client/src/App.tsx");
check("前端交接班卡片/确认/只看未确认",
  app.includes("api.listShiftHandovers")
  && app.includes("api.saveShiftHandover")
  && app.includes("api.ackShiftHandover")
  && app.includes("api.deleteShiftHandover")
  && app.includes("交接班记录")
  && app.includes("只看我未确认")
  && app.includes("确认已阅"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v469-"));
const dataDir = join(work, "data");
const port = 46950 + Math.floor(Math.random() * 200);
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
function dbAll(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { return db.query(sql).all(...params); } finally { db.close(); }
}
function dbRun(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { db.query(sql).run(...params); } finally { db.close(); }
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit469!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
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
  check("/health 版本 4.6.9", health?.version === "4.6.9",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit469!",
    "AdminPass469!") };
  for (const [n, label] of [[1, "甲"], [2, "乙"], [3, "丙"]]) {
    await action("createAccount", { ...S,
      account: `agent${n}-469@example.com`, name: `客服${label}469`,
      role: "agent", password: `Agent${n}Init469!` });
  }
  const A1 = { sessionToken: await loginAs("agent1-469@example.com",
    "Agent1Init469!", "Agent1Pass469!") };
  const A2 = { sessionToken: await loginAs("agent2-469@example.com",
    "Agent2Init469!", "Agent2Pass469!") };
  const A3 = { sessionToken: await loginAs("agent3-469@example.com",
    "Agent3Init469!", "Agent3Pass469!") };

  // A：未登录/访客无入口 + 发布与通知
  const anon = await action("listShiftHandovers", {});
  check("未登录清单拒绝", anon.status >= 400, errOf(anon));
  const pub = await action("saveShiftHandover", { ...A1,
    title: "夜班注意469", body: "两张工单等客户补照片469要点",
    priority: "重要", validDays: 3 });
  const h1 = dataOf(pub);
  check("普通客服可发布交接班记录", pub.status < 400 && h1.id > 0,
    errOf(pub));
  const listA2 = dataOf(await action("listShiftHandovers", A2));
  const itemA2 = (listA2.items ?? []).find((x) => x.id === h1.id);
  check("同事清单可见/待我确认/未确认计数 1",
    itemA2?.title === "夜班注意469" && itemA2?.priority === "重要"
    && itemA2?.authorName === "客服甲469" && itemA2?.mine === false
    && itemA2?.ackedByMe === false && listA2.unackedCount === 1,
    JSON.stringify(listA2).slice(0, 300));
  const listA1 = dataOf(await action("listShiftHandovers", A1));
  check("发布人自己未确认计数不算自己",
    listA1.unackedCount === 0
    && (listA1.items ?? []).find((x) => x.id === h1.id)?.mine === true,
    JSON.stringify(listA1).slice(0, 200));
  const notesA2 = dataOf(await action("listNotifications", A2));
  check("同事收发布通知且不带正文",
    (notesA2.items ?? []).some((x) =>
      x.title.includes("交接班记录") && x.body.includes("夜班注意469")
      && !x.body.includes("补照片469要点")),
    JSON.stringify((notesA2.items ?? []).map((x) => x.title)));
  const notesA1 = dataOf(await action("listNotifications", A1));
  check("发布人不收自己发布通知",
    !(notesA1.items ?? []).some((x) =>
      x.title.includes("新的交接班记录")),
    JSON.stringify((notesA1.items ?? []).map((x) => x.title)));

  // B：确认回执/幂等/自己不能确认
  const selfAck = await action("ackShiftHandover", { ...A1, id: h1.id });
  check("发布人确认自己拒绝", selfAck.status >= 400, errOf(selfAck));
  const ack1 = dataOf(await action("ackShiftHandover", { ...A2, id: h1.id }));
  check("接班人确认成功 ackCount=1",
    ack1.ok === true && ack1.alreadyAcked === false && ack1.ackCount === 1,
    JSON.stringify(ack1));
  const ackAgain = dataOf(await action("ackShiftHandover",
    { ...A2, id: h1.id }));
  check("重复确认幂等",
    ackAgain.ok === true && ackAgain.alreadyAcked === true
    && ackAgain.ackCount === 1, JSON.stringify(ackAgain));
  const listA2b = dataOf(await action("listShiftHandovers", A2));
  const itemA2b = (listA2b.items ?? []).find((x) => x.id === h1.id);
  check("确认后我已确认/名单/未确认计数清零",
    itemA2b?.ackedByMe === true && itemA2b?.ackCount === 1
    && (itemA2b?.ackedBy ?? []).includes("客服乙469")
    && listA2b.unackedCount === 0, JSON.stringify(itemA2b));
  const notesA1b = dataOf(await action("listNotifications", A1));
  check("发布人收确认通知",
    (notesA1b.items ?? []).some((x) =>
      x.title.includes("已被确认") && x.body.includes("客服乙469")),
    JSON.stringify((notesA1b.items ?? []).map((x) => x.title)));

  // C：只看未确认 + 搜索下推
  const pub2 = dataOf(await action("saveShiftHandover", { ...A1,
    title: "明早回电469", body: "已承诺明早回电客户469" }));
  const onlyUnacked = dataOf(await action("listShiftHandovers",
    { ...A2, onlyUnacked: true }));
  check("只看我未确认只剩新一条",
    (onlyUnacked.items ?? []).length === 1
    && onlyUnacked.items[0].id === pub2.id
    && onlyUnacked.total === 1, JSON.stringify(onlyUnacked).slice(0, 200));
  const searched = dataOf(await action("listShiftHandovers",
    { ...A2, search: "补照片469" }));
  check("关键词搜索认正文",
    (searched.items ?? []).length === 1
    && searched.items[0].id === h1.id, JSON.stringify(searched).slice(0, 200));

  // D：编辑权限 + 内容变更重置确认/只改优先级不重置
  const editByOther = await action("saveShiftHandover", { ...A3,
    id: h1.id, title: "被同事改469", body: "不该改成" });
  check("同事编辑他人记录拒绝", editByOther.status >= 400,
    errOf(editByOther));
  const prioOnly = dataOf(await action("saveShiftHandover", { ...A1,
    id: h1.id, title: "夜班注意469", body: "两张工单等客户补照片469要点",
    priority: "普通", validDays: 5 }));
  check("只改重要程度/有效期不重置确认", prioOnly.acksReset === 0,
    JSON.stringify(prioOnly));
  const contentEdit = dataOf(await action("saveShiftHandover", { ...A1,
    id: h1.id, title: "夜班注意469改", body: "三张工单等客户补照片469要点",
    priority: "重要", validDays: 3 }));
  check("改标题正文重置确认回执", contentEdit.acksReset === 1,
    JSON.stringify(contentEdit));
  const listA2c = dataOf(await action("listShiftHandovers", A2));
  const itemA2c = (listA2c.items ?? []).find((x) => x.id === h1.id);
  check("重置后待我重新确认/计数回升",
    itemA2c?.ackedByMe === false && itemA2c?.ackCount === 0
    && listA2c.unackedCount === 2, JSON.stringify(itemA2c));

  // E：到期不可确认 + 删除权限
  dbRun("UPDATE shift_handovers SET expires_at = ? WHERE id = ?",
    Date.now() - 1000, pub2.id);
  const expiredAck = await action("ackShiftHandover",
    { ...A2, id: pub2.id });
  check("已到期记录确认拒绝", expiredAck.status >= 400,
    errOf(expiredAck));
  const listExpired = dataOf(await action("listShiftHandovers", A2));
  check("到期记录标 expired 且不计未确认",
    (listExpired.items ?? []).find((x) => x.id === pub2.id)?.expired === true
    && listExpired.unackedCount === 1,
    JSON.stringify(listExpired).slice(0, 300));
  const delByOther = await action("deleteShiftHandover",
    { ...A3, id: h1.id });
  check("同事删除他人记录拒绝", delByOther.status >= 400,
    errOf(delByOther));
  const delByAdmin = await action("deleteShiftHandover",
    { ...S, id: pub2.id });
  check("管理员可删他人记录", delByAdmin.status < 400,
    errOf(delByAdmin));

  // F：校验边界
  const badDays = await action("saveShiftHandover", { ...A1,
    title: "有效期超限469", body: "正文", validDays: 31 });
  check("有效期超 30 天拒绝", badDays.status >= 400, errOf(badDays));
  const emptyBody = await action("saveShiftHandover", { ...A1,
    title: "空正文469", body: "  " });
  check("空正文拒绝", emptyBody.status >= 400, errOf(emptyBody));
  const missing = await action("ackShiftHandover", { ...A2, id: 999999 });
  check("确认不存在记录拒绝", missing.status >= 400, errOf(missing));

  // G：改名/移除成员连带
  await action("ackShiftHandover", { ...A2, id: h1.id });
  const accounts = dataOf(await action("listAccounts", S));
  const acctA2 = (accounts.items ?? [])
    .find((a) => a.agentName === "客服乙469");
  const acctA1 = (accounts.items ?? [])
    .find((a) => a.agentName === "客服甲469");
  if (acctA2?.id && acctA1?.id) {
    await action("updateAccount", { ...S, id: acctA2.id,
      name: "客服乙469新", role: "agent",
      email: "agent2-469@example.com" });
    const ackRow = dbAll(
      "SELECT agent_name, agent_name_key FROM shift_handover_acks WHERE handover_id = ?",
      h1.id);
    check("成员改名连带确认回执",
      ackRow[0]?.agent_name === "客服乙469新",
      JSON.stringify(ackRow));
    await action("updateAccount", { ...S, id: acctA1.id,
      name: "客服甲469新", role: "agent",
      email: "agent1-469@example.com" });
    const authorRow = dbAll(
      "SELECT author_name FROM shift_handovers WHERE id = ?", h1.id);
    check("成员改名连带发布人",
      authorRow[0]?.author_name === "客服甲469新",
      JSON.stringify(authorRow));
    await action("deleteAccount", { ...S, id: acctA2.id });
    const ackAfterRemove = dbAll(
      "SELECT COUNT(*) AS n FROM shift_handover_acks WHERE handover_id = ?",
      h1.id);
    const handoverKept = dbAll(
      "SELECT COUNT(*) AS n FROM shift_handovers WHERE id = ?", h1.id);
    check("移除成员删其确认、发布记录保留",
      ackAfterRemove[0]?.n === 0 && handoverKept[0]?.n === 1,
      JSON.stringify({ ackAfterRemove, handoverKept }));
  }

  // H：审计不带标题正文
  const audit = dataOf(await action("listAuditLogs", S));
  const auditText = JSON.stringify(audit);
  check("保存/确认/删除进操作审计且不带正文",
    auditText.includes("保存交接班记录")
    && auditText.includes("确认交接班记录")
    && auditText.includes("删除交接班记录")
    && !auditText.includes("补照片469要点"),
    auditText.slice(0, 300));
} finally {
  if (proc) proc.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 500));
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
