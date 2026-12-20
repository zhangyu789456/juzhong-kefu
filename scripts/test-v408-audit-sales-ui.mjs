// v4.0.8 回归：已评价会话重新开启清旧评价、再次结束可重新评价。
// 改前实测（v4.0.7 本地服务）：访客结束对话打 1 分并留言后继续
// 留言重新开启同一会话，详情仍挂 1 分与旧留言；客服第二次解决
// 并结束时访客再评价被「已评价过」拒绝（500），stats 满意度停在
// 1 分 1 次。现全部重开路径统一经 REOPEN_CLEAR_RATING 随重开
// 清除旧评分与留言，再次结束可重新评价；同一轮结束仍只能评
// 一次，客服仍不能代评，只改标签等整理不清评价。运行前先
// bun run build。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.0.8", JSON.parse(read("package.json")).version === "4.0.8");
check("update-core CURRENT_VERSION 4.0.8",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.0.8"'));
const site = read("website/index.html");
check("官网 v4.0.8 与 v4.0<em>.8</em> 且无旧版",
  site.includes("v4.0.8") && site.includes("v4.0<em>.8</em>") && !site.includes("v4.0.7"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.0.8",
  readme.includes("当前版本：**v4.0.8**") && readme.includes("## v4.0.8 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.0.8",
  actions.indexOf('version: "4.0.8"') > 0
  && actions.indexOf('version: "4.0.8"') < actions.indexOf('version: "4.0.7"'));
check("AGENTS.md v4.0.8 口径行",
  read("AGENTS.md").includes("（v4.0.8）：重开清旧评价唯一口径"));
check("REOPEN_CLEAR_RATING 唯一常量且五处重开路径展开",
  actions.includes('const REOPEN_CLEAR_RATING = { satisfaction: null, satisfactionComment: "" } as const;')
  && (actions.match(/REOPEN_CLEAR_RATING/g) ?? []).length >= 6,
  String((actions.match(/REOPEN_CLEAR_RATING/g) ?? []).length));
const app = read("client/src/App.tsx");
check("访客窗本地已评价标记随重开复位（两处）",
  (app.match(/setRated\(false\); setRateScore\(0\); setRateComment\(""\)/g) ?? []).length === 2);
check("评价区明示重开清旧评价口径（两处）",
  (app.match(/旧评价会清除，再次结束时可重新评价/g) ?? []).length === 2);
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v408-"));
const port = 40870 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
    INITIAL_ADMIN_PASSWORD: "TestPass123!" },
  stdio: ["ignore", "pipe", "pipe"] });
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
try {
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.0.8", health?.version === "4.0.8", JSON.stringify(health));
  const login = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  await action("changeAccountPassword", { sessionToken: login.sessionToken,
    currentPassword: "TestPass123!", newPassword: "AdminPass456!",
    confirmPassword: "AdminPass456!" });
  const S = { sessionToken: login.sessionToken };
  const detail = async (id) =>
    dataOf(await action("getConversation", { ...S, id })).conversation;
  const rateAndClose = async (vs, score, comment) =>
    action("updateConversation", { id: vs.id, visitorToken: vs.visitorToken,
      status: "closed", satisfaction: score, satisfactionComment: comment });

  // A：访客文本留言重开清旧评价，再次结束可重新评价
  const a = dataOf(await action("visitorStart", { visitorName: "访客408甲" }));
  await action("visitorSend", { conversationId: a.id,
    visitorToken: a.visitorToken, body: "第一次问题408" });
  check("第一次结束评价 1 分成功", (await rateAndClose(a, 1, "第一次很差408")).status === 200);
  let conv = await detail(a.id);
  check("未重开时评价保留", conv.status === "closed" && conv.satisfaction === 1
    && conv.satisfactionComment === "第一次很差408", JSON.stringify(conv));
  await action("visitorSend", { conversationId: a.id,
    visitorToken: a.visitorToken, body: "第二次新问题408" });
  conv = await detail(a.id);
  check("访客留言重开清旧评分与留言（改前仍挂 1 分）",
    conv.status === "waiting" && conv.satisfaction === null
    && conv.satisfactionComment === "", JSON.stringify(conv));
  let stats = dataOf(await action("stats", { ...S, range: "all" }));
  check("重开后统计旧评价同步撤下", stats.satisfactionCount === 0,
    JSON.stringify({ avg: stats.satisfactionAvg, count: stats.satisfactionCount }));
  await action("updateConversation", { ...S, id: a.id, intent: "accept", status: "active" });
  await action("agentSend", { ...S, conversationId: a.id, body: "第二次已解决408" });
  await action("updateConversation", { ...S, id: a.id, status: "closed" });
  const rate2 = await action("updateConversation",
    { id: a.id, visitorToken: a.visitorToken,
      satisfaction: 5, satisfactionComment: "第二次很好408" });
  conv = await detail(a.id);
  check("再次结束可重新评价 5 分（改前被已评价过拒绝）",
    rate2.status === 200 && conv.satisfaction === 5
    && conv.satisfactionComment === "第二次很好408",
    `${rate2.status} ${JSON.stringify(rate2.body)}`);
  const rateAgain = await action("updateConversation",
    { id: a.id, visitorToken: a.visitorToken, satisfaction: 3 });
  check("同一轮结束仍只能评一次", rateAgain.status !== 200
    && String(rateAgain.body.error ?? "").includes("已评价过"),
    JSON.stringify(rateAgain.body));
  const agentRate = await action("updateConversation",
    { ...S, id: a.id, satisfaction: 5 });
  check("客服仍不能代评", agentRate.status !== 200
    && String(agentRate.body.error ?? "").includes("客服不能代评"),
    JSON.stringify(agentRate.body));

  // B：客服显式改回非关闭重开清旧评价
  const b = dataOf(await action("visitorStart", { visitorName: "访客408乙" }));
  await action("visitorSend", { conversationId: b.id,
    visitorToken: b.visitorToken, body: "问题408乙" });
  await rateAndClose(b, 2, "一般408乙");
  await action("updateConversation", { ...S, id: b.id, status: "waiting" });
  conv = await detail(b.id);
  check("客服改回等待中重开清旧评价",
    conv.status === "waiting" && conv.satisfaction === null
    && conv.satisfactionComment === "", JSON.stringify(conv));
  await action("updateConversation", { ...S, id: b.id, status: "closed" });
  const rateB = await action("updateConversation",
    { id: b.id, visitorToken: b.visitorToken, satisfaction: 4 });
  check("客服重开后再次结束可重新评价",
    rateB.status === 200 && (await detail(b.id)).satisfaction === 4,
    JSON.stringify(rateB.body));

  // C：访客表情重开清旧评价
  const c = dataOf(await action("visitorStart", { visitorName: "访客408丙" }));
  await action("visitorSend", { conversationId: c.id,
    visitorToken: c.visitorToken, body: "问题408丙" });
  await rateAndClose(c, 3, "还行408丙");
  const sticker = await action("sendImageMessage",
    { conversationId: c.id, visitorToken: c.visitorToken,
      senderRole: "visitor", sticker: "hello" });
  conv = await detail(c.id);
  check("访客表情重开清旧评价",
    sticker.status === 200 && conv.status === "waiting"
    && conv.satisfaction === null && conv.satisfactionComment === "",
    `${sticker.status} ${JSON.stringify(conv)}`);

  // D：只改标签整理不清评价，真正重开才清
  const d = dataOf(await action("visitorStart", { visitorName: "访客408丁" }));
  await action("visitorSend", { conversationId: d.id,
    visitorToken: d.visitorToken, body: "问题408丁" });
  await rateAndClose(d, 5, "很好408丁");
  await action("updateConversation", { ...S, id: d.id, tags: "已回访408" });
  conv = await detail(d.id);
  check("已结束只改标签整理不清评价",
    conv.status === "closed" && conv.satisfaction === 5
    && conv.satisfactionComment === "很好408丁", JSON.stringify(conv));
  await action("updateConversation", { ...S, id: d.id, status: "waiting" });
  conv = await detail(d.id);
  check("整理后真正重开才清评价",
    conv.status === "waiting" && conv.satisfaction === null, JSON.stringify(conv));

  stats = dataOf(await action("stats", { ...S, range: "all" }));
  check("统计只认当前评价（A 5 分 + B 4 分）",
    stats.satisfactionCount === 2 && stats.satisfactionAvg === 4.5,
    JSON.stringify({ avg: stats.satisfactionAvg, count: stats.satisfactionCount }));
} finally {
  proc.kill();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
