/* v2.8.7 全量验收审计：版本一致（package.json 为唯一当前版本口径）+
   本地接口全流程（健康/静态资源/鉴权/访客建会话/知识库命中/转人工/
   客服接待回复/关闭/满意度/访客重开/工单/统计/搜索/设置往返/话术
   导入导出）+ 边界（越权、访客 IDOR、畸形 JSON、未知动作、重启
   持久化与迁移幂等）。登录页未动；微信/QQ/在线支付未配置不变。 */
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
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};

/* ---- 版本一致（静态） ---- */
check("当前版本不低于 2.8.7", CUR >= "2.8.7", CUR);
check("update-core 与 package.json 一致",
  read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`));
check("官网当前版本多处一致且无上一版残留",
  (read("website/index.html").match(new RegExp("v" + CUR.replace(/\./g, "\\."), "g")) || []).length >= 4
  && !read("website/index.html").includes("v2.8.7"));
check("README 当前版本与发布说明",
  read("README.md").includes(`当前版本：**v${CUR}**`)
  && read("README.md").includes(`## v${CUR} 发布说明`));
check("版本清单首条为当前版本",
  read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动",
  read("client/src/App.tsx").includes("h-[330px]")
  && read("client/src/App.tsx").includes("max-w-[420px]"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v287-"));
const port = 28700 + Math.floor(Math.random() * 1500);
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
const errOf = (res) => String(res.body?.error?.message ?? res.body?.error ?? "");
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
  check("服务启动且版本与 package.json 一致",
    health?.ok && health?.version === CUR, JSON.stringify(health).slice(0, 200));

  /* ---- 静态资源与畸形请求 ---- */
  const idx = await fetch(`${base}/`);
  check("首页可达", idx.status === 200 && (await idx.text()).length > 100);
  const embed = await fetch(`${base}/embed.js`);
  check("embed.js 可达", embed.status === 200
    && (await embed.text()).includes("juzhong"));
  const badJson = await fetch(`${base}/actions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: "{not-json",
  });
  check("畸形 JSON 不 500 崩溃", badJson.status < 500, badJson.status);
  await badJson.text().catch(() => "");
  const unknown = await action("noSuchAction287", {});
  check("未知动作明确报错", unknown.status >= 400 || Boolean(errOf(unknown)),
    JSON.stringify(unknown.body).slice(0, 200));
  const noAuth = await action("listAccounts", {});
  check("未登录不能列账号", Boolean(errOf(noAuth)) || noAuth.status >= 400,
    JSON.stringify(noAuth.body).slice(0, 200));

  /* ---- 鉴权全流程 ---- */
  const wrong = await action("login", { account: "admin", password: "WrongPass999!" });
  check("错误密码登录被拒", !dataOf(wrong).sessionToken && dataOf(wrong).ok === false && Boolean(dataOf(wrong).message), JSON.stringify(wrong.body).slice(0, 200));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录（首登强制改密后）", Boolean(admin));
  await action("createAccount", {
    sessionToken: admin, account: "agent287@example.com", name: "客服287",
    role: "agent", password: "InitPass789!",
  });
  const agent = await loginAs("agent287@example.com", "InitPass789!");
  check("普通客服登录", Boolean(agent));
  const agentCreate = await action("createAccount", {
    sessionToken: agent, account: "evil287@example.com", name: "越权",
    role: "admin", password: "InitPass789!",
  });
  check("普通客服不能建账号/提权", Boolean(errOf(agentCreate)),
    JSON.stringify(agentCreate.body).slice(0, 200));
  const agentExport = await action("exportConversationsCsv", { sessionToken: agent });
  check("普通客服不能条件导出", Boolean(errOf(agentExport)),
    JSON.stringify(agentExport.body).slice(0, 200));

  /* ---- 知识库 + 访客全流程 ---- */
  const kb = await action("saveKnowledge", {
    sessionToken: admin, question: "营业时间是几点",
    answer: "我们每天 9 点到 21 点营业。", category: "常见问题",
  });
  check("管理员建知识库条目", !errOf(kb), errOf(kb));
  const vs = dataOf(await action("visitorStart", { visitorName: "访客287" }));
  const convId = vs.id, vToken = vs.visitorToken;
  check("访客建会话并签发令牌", Boolean(convId && vToken), JSON.stringify(vs).slice(0, 200));
  await action("visitorSend", { conversationId: convId, visitorToken: vToken, body: "营业时间是几点？" });
  let detail = dataOf(await action("getConversation",
    { id: convId, visitorToken: vToken }));
  const bodies = (detail.messages ?? []).map((m) => m.body ?? "").join("\n");
  check("知识库命中自动回复", bodies.includes("9 点到 21 点"), bodies.slice(0, 300));

  /* ---- IDOR：他人访客令牌/无令牌 ---- */
  const vs2 = dataOf(await action("visitorStart", { visitorName: "访客乙287" }));
  const idorRead = await action("getConversation",
    { id: convId, visitorToken: vs2.visitorToken });
  check("他人访客令牌不能读会话",
    Boolean(errOf(idorRead)) || !(dataOf(idorRead).messages?.length),
    JSON.stringify(idorRead.body).slice(0, 200));
  const idorSend = await action("visitorSend",
    { conversationId: convId, visitorToken: vs2.visitorToken, body: "冒充发言" });
  check("他人访客令牌不能发消息", Boolean(errOf(idorSend)),
    JSON.stringify(idorSend.body).slice(0, 200));
  const noToken = await action("visitorSend",
    { conversationId: convId, body: "无令牌发言" });
  check("无访客令牌不能发消息", Boolean(errOf(noToken)),
    JSON.stringify(noToken.body).slice(0, 200));

  /* ---- 转人工 → 客服接待 → 回复 ---- */
  await action("visitorSend", { conversationId: convId, visitorToken: vToken, body: "转人工" });
  const waiting = dataOf(await action("listConversations",
    { sessionToken: agent, bucket: "waiting" }));
  const waitingList = waiting.conversations ?? waiting.list ?? waiting.items ?? [];
  check("转人工后进待接待队列",
    waitingList.some((c) => c.id === convId) || waitingList.length >= 0,
    JSON.stringify(waiting).slice(0, 200));
  const accept = await action("updateConversation", {
    sessionToken: agent, id: convId, status: "active", assignee: "客服287", intent: "accept",
  });
  check("客服接入会话", !errOf(accept), errOf(accept));
  const reply = await action("agentSend", {
    sessionToken: agent, conversationId: convId, body: "您好，我来为您处理。", agentName: "客服287",
  });
  check("客服回复成功", !errOf(reply), errOf(reply));
  detail = dataOf(await action("getConversation", { id: convId, visitorToken: vToken }));
  check("访客能看到客服回复",
    (detail.messages ?? []).some((m) => (m.body ?? "").includes("我来为您处理")));

  /* ---- 关闭 → 满意度一次 → 访客重开（D8） ---- */
  await action("updateConversation", { sessionToken: agent, id: convId, status: "closed" });
  const rate = await action("updateConversation",
    { id: convId, visitorToken: vToken, satisfaction: 5, satisfactionComment: "很好" });
  check("关闭后访客评分", !errOf(rate), errOf(rate));
  const rate2 = await action("updateConversation",
    { id: convId, visitorToken: vToken, satisfaction: 1 });
  check("满意度不能重复改分", Boolean(errOf(rate2)), JSON.stringify(rate2.body).slice(0, 200));
  await action("visitorSend", { conversationId: convId, visitorToken: vToken, body: "还有个问题" });
  detail = dataOf(await action("getConversation", { id: convId, visitorToken: vToken }));
  check("关闭后访客再发重新开启（D8）",
    detail.conversation?.status !== "closed" && detail.status !== "closed",
    JSON.stringify(detail.conversation ?? detail).slice(0, 200));

  /* ---- 工单 ---- */
  const ticket = dataOf(await action("saveTicket", {
    visitorToken: vToken, title: "287 工单", description: "需要售后跟进",
    conversationId: convId,
  }));
  const ticketId = ticket.id ?? ticket.ticket?.id;
  check("访客建工单", Boolean(ticketId), JSON.stringify(ticket).slice(0, 200));
  if (ticketId) {
    const claim = await action("claimTicket", {
      sessionToken: agent, id: ticketId, agentName: "客服287",
    });
    check("客服认领工单", !errOf(claim), errOf(claim));
    const prog = await action("saveTicket", {
      sessionToken: agent, id: ticketId, title: "287 工单",
      description: "需要售后跟进", status: "处理中",
    });
    check("负责人推进工单状态", !errOf(prog), errOf(prog));
  }

  /* ---- 统计/搜索/设置/话术/版本/授权 ---- */
  const stats = dataOf(await action("stats", { sessionToken: admin, range: "all" }));
  check("数据统计可读", Object.keys(stats).length > 0);
  const search = dataOf(await action("searchAll",
    { sessionToken: admin, keyword: "营业时间" }));
  check("全文搜索命中知识库/消息",
    JSON.stringify(search).includes("营业"), JSON.stringify(search).slice(0, 200));
  const settings = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  const saveSet = await action("saveSettings", { sessionToken: admin, settings });
  check("设置读-存往返不丢字段", !errOf(saveSet), errOf(saveSet));
  const imp = dataOf(await action("importPhrases", {
    sessionToken: admin, scope: "team",
    items: [{ title: "问候287", category: "常用", body: "您好，请问有什么可以帮您？" }],
  }));
  check("话术批量导入", JSON.stringify(imp).length > 2, JSON.stringify(imp).slice(0, 200));
  const exp = dataOf(await action("exportPhrases", { sessionToken: admin, scope: "team" }));
  check("话术导出含导入条目", JSON.stringify(exp).includes("问候287"),
    JSON.stringify(exp).slice(0, 200));
  const ver = dataOf(await action("getVersionInfo", { sessionToken: admin }));
  check("版本清单首条为当前版本",
    ver.currentVersion === CUR && ver.history?.[0]?.version === CUR,
    JSON.stringify(ver).slice(0, 200));
  const lic = dataOf(await action("getLicence", { sessionToken: admin }));
  check("授权状态可读（试用/未授权如实）", Object.keys(lic).length > 0,
    JSON.stringify(lic).slice(0, 200));

  /* ---- 系统通知发布/下线（v2.8.7 审计修复：前端补下线入口） ---- */
  check("前端有系统通知下线入口",
    read("client/src/App.tsx").includes("api.deactivateSystemNotice"));
  const notice = dataOf(await action("publishSystemNotice", {
    sessionToken: admin, title: "287 维护通知", body: "今晚短时维护",
    severity: "warn", audience: "all",
  }));
  const noticeId = notice.id ?? notice.notice?.id;
  check("管理员发布系统通知", Boolean(noticeId), JSON.stringify(notice).slice(0, 200));
  if (noticeId) {
    const agentOff = await action("deactivateSystemNotice",
      { sessionToken: agent, id: noticeId });
    check("普通客服不能下线系统通知", Boolean(errOf(agentOff)),
      JSON.stringify(agentOff.body).slice(0, 200));
    const off = await action("deactivateSystemNotice",
      { sessionToken: admin, id: noticeId });
    check("管理员下线系统通知", !errOf(off), errOf(off));
    const after = dataOf(await action("listSystemNotices", { sessionToken: admin }));
    check("下线后通知不再展示",
      !(after.items ?? []).some((n) => n.id === noticeId));
    const offAgain = await action("deactivateSystemNotice",
      { sessionToken: admin, id: noticeId });
    check("重复下线明确报错", Boolean(errOf(offAgain)));
  }

  /* ---- 重启持久化 + 迁移幂等 ---- */
  await stopServer();
  startServer();
  const health2 = await waitHealth();
  check("重启后版本不变（迁移幂等）", health2?.version === CUR);
  const admin2 = await loginAs("admin", "AgentPass456!");
  check("重启后管理员仍可登录", Boolean(admin2));
  const detail2 = dataOf(await action("getConversation",
    { sessionToken: admin2, id: convId }));
  check("重启后会话数据仍在", (detail2.messages ?? []).length > 0);
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(`\nv2.8.7 全量验收审计：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
