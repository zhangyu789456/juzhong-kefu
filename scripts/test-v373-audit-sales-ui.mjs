/* v3.7.3 审计/UI/售卖回归：首次/老客户判定认会员标识且不认演示
   （改前实测：载入演示后同名真实访客「张小明」第一次来，
   conversation_created 触发器打上「老客户」标签、首次规则
   不触发——演示会话被算成以前来过；同一会员标识 M373/m373
   换访客名与联系方式回访又被打上「首次客户」标签——判定
   只认联系方式、完全不看会员标识。现 sameCustomerCond 强
   标识任一相同即同一客户、更早会话只认非演示，档案栏累计
   对话次数同口径。）
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行
   （需先 bun run build 生成当前 server.bundle.mjs）。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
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
check("版本 3.7.3 多处一致", CUR === "3.7.3"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.7<em>.3</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.7.3）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("首次判定接线（sameCustomerCond+演示排除+编辑器明示）",
  actSrc.includes("function sameCustomerCond(")
  && actSrc.includes("ne(schema.conversations.isDemo, 1),\n  sameCustomerCond(conv,")
  && appSrc.includes("演示会话不算以前来过"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v373-"));
const port = 37300 + Math.floor(Math.random() * 80);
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

  /* 先载入演示（张小明/网站演示会话），再建首次/老客户打标规则 */
  await action("loadDemo", S);
  for (const [name, value, tag] of [
    ["首次373", "first", "首次客户373"],
    ["老客373", "returning", "老客户373"],
  ]) {
    const r = await action("createTriggerRule", { ...S, name,
      enabled: true, matchMode: "all", events: ["conversation_created"],
      conditions: [{ type: "customer_type", value }],
      actions: [{ type: "add_tags", tags: [tag] }] });
    check(`规则「${name}」建成`, Boolean(dataOf(r).id), JSON.stringify(r.body));
  }
  const start = async (args) => {
    const v = dataOf(await action("visitorStart",
      { channel: "网站", ...args }));
    const conv = dataOf(await action("getConversation",
      { ...S, id: v.id })).conversation;
    return { v, conv, tags: conv?.tags ?? "" };
  };
  const isFirst = (r) => r.tags.includes("首次客户373")
    && !r.tags.includes("老客户373");
  const isReturning = (r) => r.tags.includes("老客户373")
    && !r.tags.includes("首次客户373");

  /* ---- A 演示会话不算以前来过 ---- */
  const zhang1 = await start({ visitorName: "张小明" });
  check("与演示同名真实首访判首次（改前判老客户）", isFirst(zhang1),
    JSON.stringify(zhang1.tags));
  const zhang2 = await start({ visitorName: "张小明" });
  check("真实来过后第二次判老客户", isReturning(zhang2),
    JSON.stringify(zhang2.tags));

  /* ---- B 会员标识认人：换名换联系方式仍是老客户 ---- */
  const jia = await start({ visitorName: "甲373",
    contact: "13800138001", memberId: "M373" });
  check("带会员标识首访判首次", isFirst(jia), JSON.stringify(jia.tags));
  const yi = await start({ visitorName: "乙373",
    contact: "13900139002", memberId: "m373" });
  check("同会员异名异联系方式判老客户（改前判首次）", isReturning(yi),
    JSON.stringify(yi.tags));
  check("累计对话次数按会员合并（乙=2，改前按名+联系方式=1）",
    yi.conv?.customerConversationCount === 2,
    JSON.stringify(yi.conv?.customerConversationCount));
  const bing = await start({ visitorName: "丙373",
    contact: "+86 138-0013-8001" });
  check("同联系方式异写法异名判老客户（原口径保留）", isReturning(bing),
    JSON.stringify(bing.tags));
  check("累计对话次数按联系方式合并（丙=甲+丙=2）",
    bing.conv?.customerConversationCount === 2,
    JSON.stringify(bing.conv?.customerConversationCount));

  /* ---- C 只有会员标识/只有联系方式 ---- */
  const wu = await start({ visitorName: "戊373", memberId: "ONLYM373" });
  check("只有会员标识首访判首次", isFirst(wu), JSON.stringify(wu.tags));
  const ji = await start({ visitorName: "己373", memberId: "onlym373" });
  check("只有会员标识异名回访判老客户", isReturning(ji),
    JSON.stringify(ji.tags));
  const geng = await start({ visitorName: "庚373", contact: "13700137003" });
  check("只有联系方式首访判首次", isFirst(geng), JSON.stringify(geng.tags));
  const xin = await start({ visitorName: "辛373", contact: "13700137003" });
  check("只有联系方式异名回访判老客户", isReturning(xin),
    JSON.stringify(xin.tags));

  /* ---- D 弱标识：同名同渠道老客户、异渠道首次 ---- */
  const ding1 = await start({ visitorName: "丁373" });
  check("无标识首访判首次", isFirst(ding1), JSON.stringify(ding1.tags));
  const ding2 = await start({ visitorName: "丁373" });
  check("无标识同名同渠道第二次判老客户", isReturning(ding2),
    JSON.stringify(ding2.tags));
  const ding3 = await start({ visitorName: "丁373", channel: "对话链接" });
  check("无标识同名异渠道判首次（弱标识渠道范围保留）", isFirst(ding3),
    JSON.stringify(ding3.tags));
  check("累计对话次数弱标识跨渠道（丁=3）",
    ding3.conv?.customerConversationCount === 3,
    JSON.stringify(ding3.conv?.customerConversationCount));

  /* ---- E 同名但强标识不同：不按名误合并 ---- */
  const ren1 = await start({ visitorName: "壬373",
    contact: "13600136004", memberId: "A1373" });
  check("同名强标识甲首访判首次", isFirst(ren1), JSON.stringify(ren1.tags));
  const ren2 = await start({ visitorName: "壬373",
    contact: "13500135005", memberId: "A2373" });
  check("同名但会员/联系方式都不同判首次（不按名误合并）",
    isFirst(ren2), JSON.stringify(ren2.tags));
  check("同名不同强标识累计次数不合并（=1）",
    ren2.conv?.customerConversationCount === 1,
    JSON.stringify(ren2.conv?.customerConversationCount));

  /* ---- F 清演示后真实老客户判定不受影响 ---- */
  await action("clearDemo", S);
  const zhang3 = await start({ visitorName: "张小明" });
  check("清演示后张小明仍判老客户（认真实历史）", isReturning(zhang3),
    JSON.stringify(zhang3.tags));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.7.3 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
