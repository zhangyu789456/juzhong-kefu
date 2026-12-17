/* v2.7.13 工作台效率包回归：
   分配详情（自动分配/回头客/转交/主动接入）、待回复筛选、等待时长
   排序、免打扰（设置/保存保留/取消/非法时间）、账号授权横幅数据
   口径、未送达原因分类、listTickets 300 截断明示、searchAll
   total 精确/下限口径。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, extra); }
};
const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v2713-"));
const port = 26000 + Math.floor(Math.random() * 2000);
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
const errOf = (res) => String(res.body?.error?.message ?? res.body?.error ?? "");
const dataOf = (res) => res.body.data ?? {};

try {
  startServer();
  const health = await waitHealth();
  const pkgVersion = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  check("服务启动且版本与 package.json 一致", health?.ok && health?.version === pkgVersion,
    JSON.stringify(health));
  const login = await action("login", { account: "admin", password: "TestPass123!" });
  const t0 = dataOf(login).sessionToken;
  await action("changeAccountPassword", {
    sessionToken: t0, currentPassword: "TestPass123!", newPassword: "TestPass456!",
    confirmPassword: "TestPass456!",
  });
  const login2 = await action("login", { account: "admin", password: "TestPass456!" });
  const admin = dataOf(login2).sessionToken;
  const adminName = dataOf(login2).user?.agentName || "";
  check("管理员登录", Boolean(admin && adminName), JSON.stringify(dataOf(login2).user));

  const settings0 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("横幅数据源：授权试用状态+剩余天数+坐席上限齐全",
    settings0?.licence?.status === "trial"
    && typeof settings0.licence.trialDaysLeft === "number"
    && settings0.seatLimit >= 1 && "accountStatus" in settings0,
    JSON.stringify(settings0?.licence));
  const agentNames = (settings0?.agents ?? []).map((a) => a.name);
  const otherAgent = agentNames.find((n) => n !== adminName
    && settings0.agents.find((a) => a.name === n)?.presence === "online") || "小王";

  /* ---- 分配详情：自动分配（轮流） ---- */
  const vs1 = await action("visitorStart", { visitorName: "效率访客甲" });
  const conv1 = dataOf(vs1).id, vt1 = dataOf(vs1).visitorToken;
  await action("visitorSend", { conversationId: conv1, visitorToken: vt1, body: "你好，想问退款" });
  const assign1 = dataOf(await action("autoAssign", { sessionToken: admin, conversationId: conv1 }));
  check("自动分配返回原因与详情", assign1.assigned
    && assign1.assignReason === "round_robin"
    && assign1.assignDetail.includes("轮流分配")
    && assign1.assignDetail.includes("候选")
    && assign1.message.includes(assign1.assignDetail),
    JSON.stringify(assign1));
  const detail1 = dataOf(await action("getConversation", { sessionToken: admin, id: conv1 }));
  check("会话详情带分配详情（原因/说明/时间）",
    detail1.conversation?.assignReason === "round_robin"
    && detail1.conversation?.assignDetail === assign1.assignDetail
    && Boolean(detail1.conversation?.assignedAt),
    JSON.stringify(detail1.conversation).slice(0, 300));
  const visitorView = dataOf(await action("getConversation",
    { id: conv1, visitorToken: vt1 }));
  check("访客侧不下发分配详情",
    visitorView.conversation?.assignDetail === ""
    && visitorView.conversation?.assignedAt === null,
    JSON.stringify(visitorView.conversation).slice(0, 200));

  /* ---- 待回复：接待中访客新消息 -> 待回复；客服回复后消失 ---- */
  await action("visitorSend", { conversationId: conv1, visitorToken: vt1, body: "还在吗？急" });
  let list = dataOf(await action("listConversations",
    { sessionToken: admin, awaitingOnly: true }));
  const row1 = (list.conversations ?? []).find((c) => c.id === conv1);
  check("待回复筛选命中接待中未回复会话且带等待时长",
    Boolean(row1?.awaitingReply && row1.waitingSince && row1.waitingSeconds >= 0),
    JSON.stringify(row1).slice(0, 300));
  // 接待人可能不是管理员本人：用管理员回复（占用口径：管理员可介入？agentSend 无 allowAdmin，
  // 若被他人占用则先转交回管理员再回复）
  if (row1 && row1.assignee !== adminName) {
    await action("updateConversation", { sessionToken: admin, id: conv1,
      assignee: adminName, intent: "transfer" });
    const d = dataOf(await action("getConversation", { sessionToken: admin, id: conv1 }));
    check("转交写分配详情", d.conversation?.assignReason === "transfer"
      && d.conversation?.assignDetail.includes("转交"),
      JSON.stringify(d.conversation).slice(0, 200));
  }
  await action("agentSend", { sessionToken: admin, conversationId: conv1, body: "在的，马上帮您看" });
  list = dataOf(await action("listConversations", { sessionToken: admin, awaitingOnly: true }));
  check("客服回复后不再待回复",
    !(list.conversations ?? []).some((c) => c.id === conv1),
    JSON.stringify((list.conversations ?? []).map((c) => c.id)));

  /* ---- 主动接入分配详情 ---- */
  const vs2 = await action("visitorStart", { visitorName: "效率访客乙" });
  const conv2 = dataOf(vs2).id, vt2 = dataOf(vs2).visitorToken;
  await action("visitorSend", { conversationId: conv2, visitorToken: vt2, body: "转人工" });
  await action("updateConversation", { sessionToken: admin, id: conv2,
    status: "active", assignee: adminName, intent: "accept" });
  const detail2 = dataOf(await action("getConversation", { sessionToken: admin, id: conv2 }));
  check("主动接入写分配详情", detail2.conversation?.assignReason === "self_accept"
    && detail2.conversation?.assignDetail.includes("主动接入"),
    JSON.stringify(detail2.conversation).slice(0, 200));

  /* ---- 回头客优先分配详情 ---- */
  const cur = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  await action("saveSettings", { sessionToken: admin,
    settings: { ...cur, returningCustomerFirst: true } });
  const vs3 = await action("visitorStart", { visitorName: "效率访客甲" });
  const conv3 = dataOf(vs3).id;
  const assign3 = dataOf(await action("autoAssign", { sessionToken: admin, conversationId: conv3 }));
  check("回头客优先派给上次客服并写明依据",
    assign3.assignReason === "returning_customer"
    && assign3.assignDetail.includes("回头客优先"),
    JSON.stringify(assign3));

  /* ---- 等待时长排序：直插两个等待会话（等待 50 分钟 vs 5 分钟） ---- */
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const mkWaiting = (name, waitMin) => {
    const at = now - waitMin * 60000;
    const r = db.query(`INSERT INTO conversations
      (visitor_name, status, assignee, handoff_at, created_at, updated_at)
      VALUES (?, 'waiting', '', ?, ?, ?)`).run(name, at, at, now);
    const id = Number(r.lastInsertRowid);
    db.query(`INSERT INTO messages (conversation_id, sender, body, created_at)
      VALUES (?, 'visitor', '等了好久', ?)`).run(id, at);
    return id;
  };
  const waitOld = mkWaiting("等待久访客", 50);
  const waitNew = mkWaiting("等待新访客", 5);
  const sorted = dataOf(await action("listConversations",
    { sessionToken: admin, awaitingOnly: true, sort: "waiting_longest" }));
  const ids = (sorted.conversations ?? []).map((c) => c.id);
  const oldRow = (sorted.conversations ?? []).find((c) => c.id === waitOld);
  check("等待最久排序：50 分钟在 5 分钟之前",
    ids.indexOf(waitOld) >= 0 && ids.indexOf(waitOld) < ids.indexOf(waitNew),
    ids.join(","));
  check("等待秒数口径正确（约 50 分钟）",
    oldRow && oldRow.waitingSeconds >= 2900 && oldRow.waitingSeconds <= 3200,
    JSON.stringify(oldRow).slice(0, 200));
  const recent = dataOf(await action("listConversations",
    { sessionToken: admin, awaitingOnly: true, sort: "recent" }));
  check("最近更新排序仍可用", Array.isArray(recent.conversations));

  /* ---- 免打扰 ---- */
  const past = await action("setDoNotDisturb", { sessionToken: admin,
    until: new Date(Date.now() - 60000).toISOString() });
  check("免打扰过去时间被拒", errOf(past).includes("未来"), errOf(past));
  const tooLong = await action("setDoNotDisturb", { sessionToken: admin,
    until: new Date(Date.now() + 8 * 86400000).toISOString() });
  check("免打扰超 7 天被拒", errOf(tooLong).includes("7 天"), errOf(tooLong));
  const until = new Date(Date.now() + 3600000).toISOString();
  const dndOn = dataOf(await action("setDoNotDisturb", { sessionToken: admin, until }));
  check("开启免打扰", dndOn.ok && dndOn.dndUntil === until, JSON.stringify(dndOn));
  let st = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("getSettings 带本人免打扰截止", st.dndByAgent?.[adminName] === until,
    JSON.stringify(st.dndByAgent));
  await action("saveSettings", { sessionToken: admin, settings: { ...st, brandName: st.brandName } });
  st = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("saveSettings 不冲掉免打扰", st.dndByAgent?.[adminName] === until,
    JSON.stringify(st.dndByAgent));
  const dndOff = dataOf(await action("setDoNotDisturb", { sessionToken: admin, until: null }));
  st = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("关闭免打扰", dndOff.ok && dndOff.dndUntil === null && !st.dndByAgent?.[adminName],
    JSON.stringify(st.dndByAgent));

  /* ---- 未送达原因分类 ---- */
  const blocked = dataOf(await action("agentSend", { sessionToken: admin,
    conversationId: conv2, body: "这条会被拦截", simulateFailure: "blocked" }));
  check("内容被拦截分类+建议", blocked.delivered === false
    && blocked.failureCategory === "blocked_content"
    && blocked.failureLabel === "内容被拦截"
    && blocked.failureHint.includes("修改内容"),
    JSON.stringify(blocked));
  let d2 = dataOf(await action("getConversation", { sessionToken: admin, id: conv2 }));
  const failedMsg = (d2.messages ?? []).find((m) => m.body === "这条会被拦截");
  check("消息详情带未送达分类字段", failedMsg?.failureCategory === "blocked_content"
    && failedMsg?.failureRetryable === false && Boolean(failedMsg?.failureHint),
    JSON.stringify(failedMsg).slice(0, 300));
  const retryPlatform = dataOf(await action("retryMessage", { sessionToken: admin,
    messageId: failedMsg?.id, simulateFailure: "platform" }));
  check("重发失败更新为平台不可用分类", retryPlatform.delivered === false
    && retryPlatform.failureCategory === "platform_unavailable"
    && retryPlatform.failureHint.includes("重发"),
    JSON.stringify(retryPlatform));
  // 旧数据（无分类列值）按文案推导
  db.query("UPDATE messages SET failure_category = '' WHERE id = ?").run(failedMsg.id);
  d2 = dataOf(await action("getConversation", { sessionToken: admin, id: conv2 }));
  const legacy = (d2.messages ?? []).find((m) => m.id === failedMsg.id);
  check("旧失败记录按文案推导分类", legacy?.failureCategory === "platform_unavailable",
    JSON.stringify(legacy).slice(0, 200));
  const retryOk = dataOf(await action("retryMessage", { sessionToken: admin,
    messageId: failedMsg?.id, simulateFailure: "none" }));
  check("重发成功分类清零", retryOk.delivered === true
    && retryOk.failureCategory === "none", JSON.stringify(retryOk));

  /* ---- listTickets 截断明示 ---- */
  const insTicket = db.query(`INSERT INTO tickets
    (title, description, contact, priority, status, created_at, updated_at)
    VALUES (?, '', '', '普通', '待处理', ?, ?)`);
  for (let i = 0; i < 305; i++) insTicket.run(`截断测试工单${i}`, now + i, now + i);
  const tickets = dataOf(await action("listTickets", { sessionToken: admin }));
  check("工单超 300 明示 total/truncated/limit",
    tickets.total >= 305 && tickets.truncated === true
    && tickets.limit === 300 && tickets.items.length === 300
    && typeof tickets.eventsTruncated === "boolean",
    JSON.stringify({ total: tickets.total, truncated: tickets.truncated,
      limit: tickets.limit, n: tickets.items?.length }));

  /* ---- searchAll total 口径 ---- */
  const insKb = db.query(`INSERT INTO knowledge
    (question, answer, category, enabled, is_demo, created_at, updated_at)
    VALUES (?, '效率包检索答案', '测试', 1, 0, ?, ?)`);
  for (let i = 0; i < 3; i++) insKb.run(`效率包检索词问题${i}`, now, now);
  let search = dataOf(await action("searchAll", { sessionToken: admin,
    keyword: "效率包检索词", kinds: ["knowledge"], limit: 2 }));
  check("搜索 total 精确口径（共 3 显示 2）",
    search.total === 3 && search.totalIsExact === true
    && search.returned === 2 && search.truncated === false,
    JSON.stringify({ total: search.total, exact: search.totalIsExact,
      returned: search.returned, truncated: search.truncated }));
  for (let i = 3; i < 330; i++) insKb.run(`效率包检索词问题${i}`, now, now);
  search = dataOf(await action("searchAll", { sessionToken: admin,
    keyword: "效率包检索词", kinds: ["knowledge"], limit: 20 }));
  check("搜索候选超 300 时 total 为下限口径",
    search.truncated === true && search.totalIsExact === false
    && search.total <= 300 && search.returned === 20,
    JSON.stringify({ total: search.total, exact: search.totalIsExact,
      returned: search.returned, truncated: search.truncated }));
  db.close();

  /* ---- 前端静态口径（横幅/控件/文案在包内） ---- */
  const appSrc = readFileSync(join(root, "client/src/App.tsx"), "utf8");
  check("前端含待回复/等待最久/免打扰/分配详情/横幅文案",
    ["待回复", "等待最久", "免打扰", "分配详情 · 为什么派给他",
      "账号/授权状态横幅", "未送达 ·", "仅显示最近更新的"]
      .every((x) => appSrc.includes(x)));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.7.13 工作台效率包回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
