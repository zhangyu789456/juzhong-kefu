/* v3.5.3 审计/UI/售卖回归：满意度评价与快捷按钮入口同口径
   （此前被拉黑访客换评价留言骚扰、打码模式评价留言原样落
   库不记日志、只交留言不交评分先展示不计评价数还能覆写；
   快捷按钮/回车绕过发送中守卫连点重复发同一句）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 900)); }
};
const appSrc = read("client/src/App.tsx");
const actSrc = read("server/src/actions.ts");
check("版本 3.5.3 多处一致", CUR === "3.5.3"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.5<em>.3</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.5.3）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("评价/快捷按钮同口径接线",
  actSrc.includes("v3.5.3 评价入口同口径")
  && (appSrc.match(/v3\.5\.3 快捷按钮防连点/g) ?? []).length === 2
  && (appSrc.match(/disabled=\{send\.isPending\}/g) ?? []).length >= 3);

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v353-"));
const port = 35300 + Math.floor(Math.random() * 80);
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
  const convOf = async (id) =>
    (dataOf(await action("getConversation", { ...S, id })).conversation ?? {});
  const patchSettings = async (fn) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    fn(settings);
    return action("saveSettings", { ...S, settings });
  };
  const rate = (vs, extra) => action("updateConversation",
    { id: vs.id, visitorToken: vs.visitorToken, ...extra });
  const closeByVisitor = async (vs) => rate(vs, { status: "closed" });

  /* 正常评价：结束+评分+留言同交，重复评价拒绝 */
  const vs1 = dataOf(await action("visitorStart", { visitorName: "访客353正常" }));
  const r1 = await rate(vs1, { status: "closed", satisfaction: 5,
    satisfactionComment: "服务很好353" });
  const c1 = await convOf(vs1.id);
  const r1again = await rate(vs1, { satisfaction: 1,
    satisfactionComment: "改分353" });
  check("正常评价落库且重复评价拒绝",
    !errOf(r1) && c1.status === "closed" && c1.satisfaction === 5
    && c1.satisfactionComment === "服务很好353"
    && errOf(r1again).includes("不能重复评价"),
    JSON.stringify([r1.body, c1.satisfaction, c1.satisfactionComment,
      r1again.body]));

  /* 只交留言不交评分拒绝且不落库，之后评分+留言仍可交 */
  const vs2 = dataOf(await action("visitorStart", { visitorName: "访客353只留言" }));
  await closeByVisitor(vs2);
  const commentOnly = await rate(vs2, { satisfactionComment: "只留言353" });
  const c2a = await convOf(vs2.id);
  const r2 = await rate(vs2, { satisfaction: 4,
    satisfactionComment: "带评分留言353" });
  const c2 = await convOf(vs2.id);
  check("只交留言拒绝不落库且不消耗评价机会",
    errOf(commentOnly).includes("请先选择评分")
    && c2a.satisfaction == null && !c2a.satisfactionComment
    && !errOf(r2) && c2.satisfaction === 4
    && c2.satisfactionComment === "带评分留言353",
    JSON.stringify([commentOnly.body, c2a.satisfaction,
      c2a.satisfactionComment, r2.body, c2.satisfaction]));

  /* 敏感词：打码模式评价留言打码落库+记日志；确认模式记日志 */
  const sw = dataOf(await action("saveSensitiveWord",
    { ...S, word: "禁词353", category: "违规" }));
  check("建敏感词", sw.id > 0, JSON.stringify(sw));
  await patchSettings((s) => { s.sensitiveMode = "mask"; });
  const vs3 = dataOf(await action("visitorStart", { visitorName: "访客353打码" }));
  await closeByVisitor(vs3);
  await rate(vs3, { satisfaction: 2, satisfactionComment: "禁词353评价" });
  const c3 = await convOf(vs3.id);
  const logs3 = dataOf(await action("listSensitiveLogs",
    { ...S, search: "禁词353", conversationId: vs3.id })).logs ?? [];
  check("打码模式评价留言打码落库记日志",
    c3.satisfaction === 2
    && !c3.satisfactionComment.includes("禁词353")
    && c3.satisfactionComment.includes("***")
    && logs3.some((l) => l.action === "masked" && l.messageId === 0),
    JSON.stringify([c3.satisfactionComment, logs3]));
  await patchSettings((s) => { s.sensitiveMode = "confirm"; });
  const vs4 = dataOf(await action("visitorStart", { visitorName: "访客353确认" }));
  await closeByVisitor(vs4);
  await rate(vs4, { satisfaction: 3, satisfactionComment: "禁词353确认评价" });
  const logs4 = dataOf(await action("listSensitiveLogs",
    { ...S, search: "禁词353", conversationId: vs4.id })).logs ?? [];
  check("确认模式评价留言命中记日志",
    logs4.some((l) => l.action === "flagged" && l.messageId === 0),
    JSON.stringify(logs4));
  await action("deleteSensitiveWord", { ...S, id: sw.id });

  /* 被拉黑：结束+评价同交拒绝且不关闭，只结束照常，结束后评价仍拒绝 */
  const vs5 = dataOf(await action("visitorStart", { visitorName: "访客353拉黑" }));
  await action("blockVisitor", { ...S, conversationId: vs5.id, reason: "测试353" });
  const blockedRateClose = await rate(vs5, { status: "closed",
    satisfaction: 1, satisfactionComment: "拉黑后骚扰353" });
  const c5a = await convOf(vs5.id);
  const closeOnly = await closeByVisitor(vs5);
  const c5b = await convOf(vs5.id);
  const blockedRate = await rate(vs5, { satisfaction: 1,
    satisfactionComment: "拉黑后骚扰353" });
  const c5 = await convOf(vs5.id);
  check("被拉黑评价拒绝只结束照常",
    errOf(blockedRateClose).includes("当前无法发起咨询")
    && c5a.status !== "closed" && c5a.satisfaction == null
    && !errOf(closeOnly) && c5b.status === "closed"
    && errOf(blockedRate).includes("当前无法发起咨询")
    && c5.satisfaction == null && !c5.satisfactionComment,
    JSON.stringify([blockedRateClose.body, c5a.status, closeOnly.body,
      blockedRate.body, c5.satisfaction, c5.satisfactionComment]));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.5.3 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
