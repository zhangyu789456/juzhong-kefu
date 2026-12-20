/* v3.8.8 审计/UI/售卖回归：演示会话不进触发器自动化
   （改前实测：载入演示数据后配「等待超过 1 分钟自动回复+
   打标签」规则，刷新对话列表，演示等待会话张小明（种子
   时间 1 小时前）真执行——自动回复「久等了388」落进演示
   会话、标签加「超时已提醒388」、执行日志记 success；
   规则带指派/转组/建工单还会把假客户派给真客服、建待
   接手转接。现 runTriggerRules 入口统一拦截演示会话全部
   事件，等待超时扫描查询排除演示行；真实会话等待超时与
   关键词触发原路径不变。）
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行
   （需先 bun run build 生成当前 server.bundle.mjs）。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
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
check("版本 3.8.8 多处一致", CUR === "3.8.8"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.8<em>.8</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.8.8）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("触发器入口演示守卫+等待扫描排除演示",
  actSrc.includes("演示会话不进触发器唯一口径")
  && actSrc.includes("if (conv.isDemo === 1) {\n  return { fired: false, didAutoReply: false, firedRules: [] };")
  && actSrc.includes("ne(schema.conversations.isDemo, 1), /* v3.8.8"));
check("前端触发器说明明示演示不触发",
  appSrc.includes("演示会话不触发任何规则"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v388-"));
const dataDir = join(work, "data");
const port = 38800 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], {
  cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
    INITIAL_ADMIN_PASSWORD: "TestPass123!",
    RATE_LIMIT_AUTH_PER_MIN: "1000" },
  stdio: ["ignore", "pipe", "pipe"],
});
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (res) => res.body.data ?? {};
const errOf = (res) => String(res.body.error ?? "");
const waitHealth = async () => {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) return r.json();
    } catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
};
const backdateWaiting = (convId, minutes) => {
  const db = new Database(join(dataDir, "juzhong.db"));
  try {
    const past = Date.now() - minutes * 60000;
    db.query("UPDATE messages SET created_at=? WHERE conversation_id=? AND sender='visitor'")
      .run(past, convId);
    db.query("UPDATE conversations SET updated_at=? WHERE id=?")
      .run(past, convId);
  } finally { db.close(); }
};

try {
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const login = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  await action("changeAccountPassword", { sessionToken: login.sessionToken,
    currentPassword: "TestPass123!", newPassword: "AdminPass456!",
    confirmPassword: "AdminPass456!" });
  const admin = login.sessionToken;
  check("管理员登录", Boolean(admin));
  const convOf = async (id) => dataOf(await action("getConversation",
    { sessionToken: admin, id })).conversation ?? {};
  const msgsOf = async (id) => dataOf(await action("getConversation",
    { sessionToken: admin, id })).messages ?? [];
  const logsOf = async (id) => dataOf(await action("listTriggerLogs",
    { sessionToken: admin, conversationId: id })).items ?? [];

  /* 演示数据 + 等待超时规则：刷新列表不得对演示会话执行 */
  const demo = await action("loadDemo", { sessionToken: admin });
  const rule = await action("createTriggerRule", { sessionToken: admin,
    name: "等待超时自动回复388", enabled: true, matchMode: "all",
    events: ["wait_timeout"],
    conditions: [{ type: "wait_minutes", minutes: 1 }],
    actions: [
      { type: "auto_reply", body: "久等了388，客服马上就来" },
      { type: "add_tags", tags: ["超时已提醒388"] },
      { type: "internal_note", text: "超时提醒388" },
    ] });
  check("载入演示+建等待超时规则", demo.status === 200
    && rule.status === 200, JSON.stringify([demo.body, rule.body]));
  const list1 = dataOf(await action("listConversations",
    { sessionToken: admin, bucket: "all", includeDemo: true }));
  const demoWaiting = (list1.conversations ?? [])
    .find((c) => c.isDemo && c.visitorName === "张小明");
  check("演示等待会话存在且仍等待中无接待人",
    Boolean(demoWaiting) && demoWaiting.status === "waiting"
    && !demoWaiting.assignee, JSON.stringify(demoWaiting));
  const demoMsgs = await msgsOf(demoWaiting.id);
  const demoConv = await convOf(demoWaiting.id);
  check("演示会话未被自动回复/打标签/记备注（改前全中）",
    !demoMsgs.some((m) => String(m.body).includes("久等了388"))
    && !String(demoConv.tags).includes("超时已提醒388")
    && !String(demoConv.note ?? "").includes("超时提醒388"),
    JSON.stringify([demoMsgs.map((m) => m.body), demoConv.tags,
      demoConv.note]));
  check("演示会话无触发器执行日志（改前记 success）",
    (await logsOf(demoWaiting.id)).length === 0,
    JSON.stringify(await logsOf(demoWaiting.id)));

  /* 真实会话等待超时原路径：转人工进等待队列，回拨 2 小时后
     刷新列表（等懒扫描节流 3 秒）规则照常执行 */
  const real = dataOf(await action("visitorStart",
    { visitorName: "真实访客388" }));
  const sent = await action("visitorSend", { conversationId: real.id,
    visitorToken: real.visitorToken, body: "转人工客服388",
    clientMessageId: "v388-real-1" });
  const realBefore = await convOf(real.id);
  check("真实访客转人工进等待队列", sent.status === 200
    && realBefore.status === "waiting",
    JSON.stringify([sent.body, realBefore.status]));
  backdateWaiting(real.id, 120);
  await new Promise((r) => setTimeout(r, 3300));
  await action("listConversations",
    { sessionToken: admin, bucket: "all", includeDemo: true });
  const realMsgs = await msgsOf(real.id);
  const realConv = await convOf(real.id);
  const realLogs = await logsOf(real.id);
  check("真实会话等待超时照常自动回复+打标签+记日志",
    realMsgs.some((m) => String(m.body).includes("久等了388"))
    && String(realConv.tags).includes("超时已提醒388")
    && realLogs.some((l) => l.event === "wait_timeout"
      && l.status === "success"),
    JSON.stringify([realMsgs.map((m) => m.body), realConv.tags,
      realLogs]));
  check("同轮扫描演示会话仍未被触发",
    (await logsOf(demoWaiting.id)).length === 0
    && !(await msgsOf(demoWaiting.id))
      .some((m) => String(m.body).includes("久等了388")));

  /* 真实会话关键词触发原路径不变 */
  const kwRule = await action("createTriggerRule", { sessionToken: admin,
    name: "退款关键词388", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["退款388"] }],
    actions: [{ type: "auto_reply", body: "退款入口在订单详情388" }] });
  const real2 = dataOf(await action("visitorStart",
    { visitorName: "真实访客二388" }));
  const sent2 = await action("visitorSend", { conversationId: real2.id,
    visitorToken: real2.visitorToken, body: "我要退款388",
    clientMessageId: "v388-real-2" });
  check("真实会话关键词触发照常自动回复",
    kwRule.status === 200 && sent2.status === 200
    && (await msgsOf(real2.id))
      .some((m) => String(m.body).includes("退款入口在订单详情388")),
    JSON.stringify([kwRule.body, sent2.body,
      (await msgsOf(real2.id)).map((m) => m.body)]));

  /* 清演示不影响真实会话与已执行日志 */
  const cleared = await action("clearDemo", { sessionToken: admin });
  const realAfter = await convOf(real.id);
  check("清演示成功且真实会话保留",
    cleared.status === 200 && realAfter.id === real.id
    && String(realAfter.tags).includes("超时已提醒388"),
    JSON.stringify([cleared.body, realAfter.id, realAfter.tags]));
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`\ntest-v388: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
