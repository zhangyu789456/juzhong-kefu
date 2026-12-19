/* v3.5.6 审计/UI/售卖回归：内部备注删除连带 @提及通知与
   提及识别口径（此前删备注只删备注行，@提及通知正文摘录与
   未读角标永久残留、已删内容同事通知里仍明文可见；提及子串
   匹配使 @Ann3562 误通知 Ann356、@不存在长名误通知前缀同名，
   异写法反而不通知本人）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知问题，
   本脚本只钉当前版本。 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
check("版本 3.5.6 多处一致", CUR === "3.5.6"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.5<em>.6</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.5.6）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("提及识别与删除连带接线", actSrc.includes("v3.5.6 内部备注 @提及识别")
  && actSrc.includes("v3.5.6 删除连带派生通知")
  && actSrc.includes("parseNoteMentions")
  && appSrc.includes("@提及通知已同步撤下")
  && existsSync(join(root, "drizzle/0041_agent_notification_note.sql"))
  && read("drizzle/0041_agent_notification_note.sql")
    .includes("ADD COLUMN note_id"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v356-"));
const port = 35600 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000" },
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
  const dbExec = (sql, ...params) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    const out = db.query(sql).all(...params);
    db.close();
    return out;
  };
  const notifRows = (bodyLike) => dbExec(
    "SELECT id, agent_name, note_id, is_read, body FROM agent_notifications WHERE body LIKE ? ORDER BY id",
    `%${bodyLike}%`);
  const unreadOf = async (token) =>
    dataOf(await action("listNotifications", { sessionToken: token }));

  const cols = dbExec("PRAGMA table_info(agent_notifications)")
    .map((r) => r.name);
  check("迁移 0041 note_id 列已落库", cols.includes("note_id"),
    JSON.stringify(cols));

  for (const [name, email] of [["Ann356", "ann356@example.com"],
    ["Ann3562", "ann3562@example.com"], ["Bob356", "bob356@example.com"]]) {
    await action("createAccount", { ...S, account: email, name,
      role: "agent", password: "InitPass456!" });
  }
  const settings = dataOf(await action("getSettings", S)).settings;
  settings.agents = settings.agents.map((a) => ({
    ...a, capacity: 20,
    ...(a.name === "小王" || a.name === "小李"
      ? { presence: "offline", online: false } : {}),
  }));
  const saveFixture = await action("saveSettings", { ...S, settings });
  check("夹具设置保存", !errOf(saveFixture), errOf(saveFixture));
  const ann = await loginAs("ann356@example.com", "InitPass456!");
  const ann2 = await loginAs("ann3562@example.com", "InitPass456!");
  const bob = await loginAs("bob356@example.com", "InitPass456!");
  check("三位客服登录", Boolean(ann && ann2 && bob));
  const A = { sessionToken: ann }, A2 = { sessionToken: ann2 },
    B = { sessionToken: bob };

  const vs = dataOf(await action("visitorStart", { visitorName: "访客356" }));
  const convId = vs.id;
  const addNote = async (who, body) =>
    dataOf(await action("addInternalNote", { ...who, conversationId: convId, body }));

  /* 前缀同名：@Ann3562 只通知 Ann3562，不误通知 Ann356 */
  const n1 = await addNote(S, "@Ann3562 请核对退款甲，客户尾号 8899");
  check("@Ann3562 只提及 Ann3562",
    JSON.stringify(n1.mentions) === JSON.stringify(["Ann3562"]),
    JSON.stringify(n1.mentions));
  check("Ann356 未被误通知", (await unreadOf(ann)).total === 0);
  const ann2Unread = await unreadOf(ann2);
  check("Ann3562 收到一条未读提及通知", ann2Unread.total === 1
    && ann2Unread.items[0].body.includes("退款甲"),
    JSON.stringify(ann2Unread));
  check("提及通知已关联源备注 note_id",
    notifRows("退款甲")[0]?.note_id === n1.id,
    JSON.stringify(notifRows("退款甲")));

  /* 不存在的长名不误通知前缀同名；邮箱 @ 不算提及 */
  const nGhost = await addNote(S, "@Ann35699 这人不存在乙");
  const nMail = await addNote(S, "客户邮箱 foo@Ann356.com 已核对丙");
  check("@不存在长名与邮箱 @ 均不提及",
    nGhost.mentions.length === 0 && nMail.mentions.length === 0,
    JSON.stringify([nGhost.mentions, nMail.mentions]));
  check("误通知未产生新未读",
    (await unreadOf(ann)).total === 0 && (await unreadOf(ann2)).total === 1);

  /* 异写法同认：小写/全角 @ 到本人 */
  const n2 = await addNote(S, "@ann3562 小写异写法丁");
  const n3 = await addNote(S, "@Ａｎｎ356 全角异写法戊");
  check("异写法提及归一到坐席写法",
    JSON.stringify(n2.mentions) === JSON.stringify(["Ann3562"])
    && JSON.stringify(n3.mentions) === JSON.stringify(["Ann356"]),
    JSON.stringify([n2.mentions, n3.mentions]));

  /* 中文姓名后接中文动词仍命中；@自己不通知 */
  const n4 = await addNote(S, "@小王请看这个会话己");
  const nSelf = await addNote(A, "@Ann356 我自己记一下庚");
  check("中文姓名接动词命中、@自己不通知",
    JSON.stringify(n4.mentions) === JSON.stringify(["小王"])
    && nSelf.mentions.length === 0,
    JSON.stringify([n4.mentions, nSelf.mentions]));

  /* 删备注撤下未读派生通知，其它备注通知不受影响 */
  const ann2Before = (await unreadOf(ann2)).total;
  const del1 = dataOf(await action("deleteInternalNote", { ...S, id: n1.id }));
  check("删备注返回撤下通知数 1", del1.ok && del1.removedNotifications === 1,
    JSON.stringify(del1));
  const ann2After = await unreadOf(ann2);
  check("删备注后未读角标回退且摘录消失",
    ann2After.total === ann2Before - 1
    && !ann2After.items.some((i) => i.body.includes("退款甲"))
    && notifRows("退款甲").length === 0,
    JSON.stringify(ann2After));
  check("其它备注通知仍在（异写法丁）",
    ann2After.items.some((i) => i.body.includes("异写法丁")));

  /* 已读通知摘录同样清除（库里不留已删内容） */
  const annUnread = await unreadOf(ann);
  await action("markNotificationsRead",
    { ...A, ids: annUnread.items.map((i) => i.id) });
  check("Ann356 通知已标已读", (await unreadOf(ann)).total === 0
    && notifRows("异写法戊").length === 1);
  const del3 = dataOf(await action("deleteInternalNote", { ...S, id: n3.id }));
  check("删备注清除已读派生通知摘录",
    del3.removedNotifications === 1 && notifRows("异写法戊").length === 0,
    JSON.stringify(del3));

  /* 存量无关联通知自愈：手工把 note_id 抹掉模拟旧数据 */
  const n5 = await addNote(S, "@Bob356 存量无关联辛");
  dbExec("UPDATE agent_notifications SET note_id = NULL WHERE note_id = ?", n5.id);
  check("存量夹具已抹关联", notifRows("存量无关联辛")[0]?.note_id === null);
  const del5 = dataOf(await action("deleteInternalNote", { ...S, id: n5.id }));
  check("存量无关联通知删备注时自愈撤下",
    del5.removedNotifications === 1
    && notifRows("存量无关联辛").length === 0
    && (await unreadOf(bob)).total === 0,
    JSON.stringify(del5));

  /* 同文备注两条（存量无关联）：删一条只撤一条，不误删另一条 */
  const twinBody = "@Bob356 同文备注壬";
  const t1 = await addNote(S, twinBody);
  const t2 = await addNote(S, twinBody);
  dbExec("UPDATE agent_notifications SET note_id = NULL WHERE body = ?", twinBody);
  check("同文存量通知两条", notifRows("同文备注壬").length === 2);
  const delT1 = dataOf(await action("deleteInternalNote", { ...S, id: t1.id }));
  check("同文删一条只撤一条通知",
    delT1.removedNotifications === 1
    && notifRows("同文备注壬").length === 1
    && (await unreadOf(bob)).total === 1,
    JSON.stringify(delT1));
  const delT2 = dataOf(await action("deleteInternalNote", { ...S, id: t2.id }));
  check("同文删第二条撤下最后一条",
    delT2.removedNotifications === 1
    && notifRows("同文备注壬").length === 0
    && (await unreadOf(bob)).total === 0,
    JSON.stringify(delT2));

  /* 同文一条关联一条存量：删关联备注不误删存量通知 */
  const mixBody = "@Bob356 混合关联癸";
  const m1 = await addNote(S, mixBody);
  const m2 = await addNote(S, mixBody);
  const mixRows = notifRows("混合关联癸");
  dbExec("UPDATE agent_notifications SET note_id = NULL WHERE id = ?",
    mixRows[0].id);
  const delM2 = dataOf(await action("deleteInternalNote", { ...S, id: m2.id }));
  check("删关联备注不误删同文存量通知",
    delM2.removedNotifications === 1
    && notifRows("混合关联癸").length === 1,
    JSON.stringify(delM2));
  const delM1 = dataOf(await action("deleteInternalNote", { ...S, id: m1.id }));
  check("再删存量备注撤下其通知",
    delM1.removedNotifications === 1
    && notifRows("混合关联癸").length === 0,
    JSON.stringify(delM1));

  /* 作者权限：异写法作者本人可删，他人不可删 */
  const n6 = await addNote(A, "@Bob356 作者权限子");
  const delByOther = await action("deleteInternalNote", { ...B, id: n6.id });
  check("普通客服不能删他人备注",
    errOf(delByOther).includes("只能删除自己"), errOf(delByOther));
  dbExec("UPDATE internal_notes SET author = 'ann356' WHERE id = ?", n6.id);
  const delByAuthor = dataOf(await action("deleteInternalNote",
    { ...A, id: n6.id }));
  check("异写法作者本人可删自己备注并连带撤通知",
    delByAuthor.ok && delByAuthor.removedNotifications === 1
    && notifRows("作者权限子").length === 0,
    JSON.stringify(delByAuthor));

  /* 无提及备注删除不误撤他人通知 */
  const n7 = await addNote(S, "纯记录无提及丑");
  const bobBefore = (await unreadOf(bob)).total;
  const del7 = dataOf(await action("deleteInternalNote", { ...S, id: n7.id }));
  check("无提及备注删除撤下 0 条",
    del7.ok && del7.removedNotifications === 0
    && (await unreadOf(bob)).total === bobBefore,
    JSON.stringify(del7));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.5.6 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
