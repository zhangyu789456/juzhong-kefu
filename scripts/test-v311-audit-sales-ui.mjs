/* v3.1.1 审计/UI/售卖回归：对话导出渠道「微信」涵盖公众号/小程序
   + 关键词补渠道/接待客服大小写不敏感 + 导出接待客服筛选接通 +
   触发器来源页面条件大小写不敏感 + 占用一览/客户字段搜索。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.1.1 多处一致", CUR === "3.1.1"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.1<em>.1</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("占用/字段搜索 + 导出接待客服/微信渠道接通前端",
  appSrc.includes('aria-label="搜索会话占用"')
  && appSrc.includes('aria-label="搜索客户字段"')
  && appSrc.includes('aria-label="导出接待客服"')
  && appSrc.includes("assignee: exportForm.assignee")
  && appSrc.includes('<option value="微信">微信（公众号/小程序）</option>'));
check("服务端来源页面/导出渠道口径已改",
  actSrc.includes("conv.sourcePage.toLowerCase().includes(c.contains.trim().toLowerCase())")
  && actSrc.includes("channel IN ('微信', '公众号', '小程序')"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v311-"));
const port = 31100 + Math.floor(Math.random() * 90);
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
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin0 = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin0));
  await stopServer();

  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  db.transaction(() => {
    const ins = db.query(`INSERT INTO conversations
      (visitor_name, contact, channel, status, assignee, is_demo,
       created_at, updated_at) VALUES (?, '', ?, 'closed', ?, 0, ?, ?)`);
    ins.run("公众号访客甲", "公众号", "AliceAgent", now, now);
    ins.run("小程序访客乙", "小程序", "BobAgent", now, now);
    ins.run("微信访客丙", "微信", "AliceAgent", now, now);
    ins.run("网站访客丁", "网站", "AliceAgent", now, now);
  })();
  db.close();

  startServer();
  await waitHealth();
  const admin = await loginAs("admin", "AgentPass456!");
  check("重启后登录", Boolean(admin));
  const S = { sessionToken: admin };

  const wx = dataOf(await action("exportConversationsCsv",
    { ...S, channel: "微信" }));
  check("导出渠道微信涵盖公众号/小程序/微信且不含网站",
    wx.count === 3 && wx.csv.includes("公众号访客甲")
    && wx.csv.includes("小程序访客乙") && wx.csv.includes("微信访客丙")
    && !wx.csv.includes("网站访客丁"), JSON.stringify(wx.count));
  const byAssignee = dataOf(await action("exportConversationsCsv",
    { ...S, assignee: "AliceAgent" }));
  check("导出按接待客服筛选", byAssignee.count === 3
    && !byAssignee.csv.includes("小程序访客乙"),
    JSON.stringify(byAssignee.count));
  const kwAgent = dataOf(await action("exportConversationsCsv",
    { ...S, keyword: "aliceagent" }));
  const kwChannel = dataOf(await action("exportConversationsCsv",
    { ...S, keyword: "公众号" }));
  check("导出关键词大小写不敏感且匹配接待客服/渠道",
    kwAgent.count === 3 && kwChannel.count === 1
    && kwChannel.csv.includes("公众号访客甲"),
    JSON.stringify([kwAgent.count, kwChannel.count]));
  const none = dataOf(await action("exportConversationsCsv",
    { ...S, channel: "微信", keyword: "不存在词xyz" }));
  check("无匹配导出仍为 0（不误报）", none.count === 0,
    JSON.stringify(none.count));

  const rule = dataOf(await action("createTriggerRule", { ...S,
    name: "价格页打标311", enabled: true, matchMode: "all",
    events: ["conversation_created"],
    conditions: [{ type: "source_page", contains: "/Pricing" }],
    actions: [{ type: "add_tags", tags: ["价格页访客"] }],
  }));
  check("触发器规则创建（试用专业版）", rule.id > 0, JSON.stringify(rule));
  const started = dataOf(await action("visitorStart", {
    visitorName: "价格页访客311", channel: "网站",
    sourcePage: "https://example.com/pricing?from=ad",
  }));
  const detail = dataOf(await action("getConversation",
    { ...S, id: started.id }));
  const tags = detail.conversation?.tags ?? detail.tags ?? "";
  check("来源页面 /Pricing 命中 /pricing 并打标",
    String(tags).includes("价格页访客"),
    JSON.stringify([started.id, tags]).slice(0, 300));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.1.1 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
