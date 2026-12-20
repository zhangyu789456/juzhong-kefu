// v4.1.6 回归：低分评价服务补救闭环。
// 改前实测（v4.1.5 本地服务）：人工接待后访客 1 分带留言
// 「问题还没解决」、AI 接待无人 2 分，评价只落 satisfaction
// 进统计——会话已关闭、未读 0，工单 total=0、管理员通知
// total=0，差评无人跟进。现 1–2 分自动生成跟进工单
// （source=low_rating）并通知负责人与启用管理员。
// 运行前先 build。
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
check("package.json 版本 4.1.6", JSON.parse(read("package.json")).version === "4.1.6");
check("update-core CURRENT_VERSION 4.1.6",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.1.6"'));
const site = read("website/index.html");
check("官网 v4.1.6 与 v4.1<em>.6</em> 且无旧版",
  site.includes("v4.1.6") && site.includes("v4.1<em>.6</em>") && !site.includes("v4.1.5"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.1.6、无新迁移",
  readme.includes("当前版本：**v4.1.6**") && readme.includes("## v4.1.6 发布说明")
  && readme.includes("drizzle/0001–0045"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.1.6",
  actions.indexOf('version: "4.1.6"') > 0
  && actions.indexOf('version: "4.1.6"') < actions.indexOf('version: "4.1.5"'));
check("AGENTS.md v4.1.6 口径行",
  read("AGENTS.md").includes("（v4.1.6）：低分评价补救唯一口径"));
check("服务端 lowRatingFollowUp 唯一口径（演示/3-5分不建单）",
  actions.includes("async function lowRatingFollowUp(")
  && actions.includes('source: "low_rating"')
  && actions.includes("if (score > 2 || conv.isDemo === 1) return;")
  && actions.includes("await lowRatingFollowUp(ctx, prevRow, args.satisfaction,"));
const app = read("client/src/App.tsx");
check("访客评价区两处明示低分自动跟进",
  (app.match(/1–2 分低分评价会自动生成跟进工单并通知客服回访处理/g) ?? []).length === 2);
check("工单列表/客户画像标低分评价跟进来源",
  (app.match(/low_rating" && <Pill tone="red">低分评价跟进/g) ?? []).length === 2);
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v416-"));
const port = 41680 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass416!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.1.6", health?.version === "4.1.6", JSON.stringify(health));
  const login = dataOf(await action("login", { account: "admin", password: "TestPass416!" }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass416!", newPassword: "NewPass416!",
      confirmPassword: "NewPass416!" });
  }
  const S = { sessionToken: login.sessionToken };
  const adminName = login.user?.agentName ?? "";
  const ticketsOf = async () =>
    dataOf(await action("listTickets", { ...S, includeDemo: false })).items ?? [];
  const lowOf = async (convId) =>
    (await ticketsOf()).filter((t) => t.source === "low_rating"
      && t.conversationId === convId);
  const notifOf = async () => dataOf(await action("listNotifications", S));

  // A：人工接待后 1 分带留言 → 高优先级工单归接待人、通知去重只 1 条
  const v1 = dataOf(await action("visitorStart",
    { visitorName: "低分访客416", channel: "网站", contact: "13800000416" }));
  await action("updateConversation", { ...S, id: v1.id, intent: "accept", status: "active" });
  await action("agentSend", { ...S, conversationId: v1.id, body: "您好，已为您处理" });
  await action("updateConversation", { ...S, id: v1.id, status: "closed" });
  await action("updateConversation", { visitorToken: v1.visitorToken, id: v1.id,
    satisfaction: 1, satisfactionComment: "等了很久问题还没解决416" });
  const low1 = await lowOf(v1.id);
  check("1 分生成高优先级跟进工单归原接待人、带联系方式与留言",
    low1.length === 1 && low1[0].priority === "高" && low1[0].owner === adminName
    && low1[0].status === "待处理" && low1[0].contact === "13800000416"
    && low1[0].description.includes("1/5 分")
    && low1[0].description.includes("等了很久问题还没解决416")
    && Boolean(low1[0].slaResolveDueAt),
    JSON.stringify(low1).slice(0, 400));
  const n1 = await notifOf();
  check("负责人兼管理员通知去重只 1 条且带工单号",
    n1.total === 1 && n1.items[0].title === "有低分评价待跟进"
    && n1.items[0].body.includes(`工单 #${low1[0]?.id}`),
    JSON.stringify(n1).slice(0, 300));

  // B：AI 接待无人、结束+2 分同交 → 普通工单未认领、管理员再收通知
  const v2 = dataOf(await action("visitorStart", { visitorName: "无人低分416", channel: "网站" }));
  await action("updateConversation", { visitorToken: v2.visitorToken, id: v2.id,
    status: "closed", satisfaction: 2, satisfactionComment: "没人理我416" });
  const low2 = await lowOf(v2.id);
  check("无人接待 2 分生成普通工单未认领进公共池",
    low2.length === 1 && low2[0].priority === "普通" && low2[0].owner === ""
    && low2[0].description.includes("无人接待"),
    JSON.stringify(low2).slice(0, 300));
  check("无人低分管理员收到第 2 条通知", (await notifOf()).total === 2);

  // C：5 分与 3 分不建单不通知
  for (const [name, score] of [["好评访客416", 5], ["中评访客416", 3]]) {
    const v = dataOf(await action("visitorStart", { visitorName: name, channel: "网站" }));
    await action("updateConversation", { visitorToken: v.visitorToken, id: v.id,
      status: "closed", satisfaction: score, satisfactionComment: "评价416" });
    check(`${score} 分不生成跟进工单`, (await lowOf(v.id)).length === 0);
  }
  check("3-5 分不发低分通知", (await notifOf()).total === 2);

  // D：重开再评 1 分 → 追加同一张未关闭工单不重复建单、再通知
  await action("visitorSend", { conversationId: v1.id, visitorToken: v1.visitorToken,
    body: "问题还是没解决416" });
  await action("updateConversation", { ...S, id: v1.id, status: "closed" });
  await action("updateConversation", { visitorToken: v1.visitorToken, id: v1.id,
    satisfaction: 1, satisfactionComment: "第二次还是没解决416" });
  const low1b = await lowOf(v1.id);
  check("重开再评低分追加同一工单不重复建单",
    low1b.length === 1 && low1b[0].id === low1[0].id
    && low1b[0].description.includes("再次低分评价")
    && low1b[0].description.includes("第二次还是没解决416"),
    JSON.stringify(low1b).slice(0, 400));
  check("再次低分再发通知", (await notifOf()).total === 3);

  // E：工单已解决后再低分 → 新建一张
  await action("updateTicketStatus", { ...S, id: low1[0].id, status: "处理中", agentName: adminName });
  await action("updateTicketStatus", { ...S, id: low1[0].id, status: "已解决", agentName: adminName });
  await action("visitorSend", { conversationId: v1.id, visitorToken: v1.visitorToken,
    body: "又出问题了416" });
  await action("updateConversation", { ...S, id: v1.id, status: "closed" });
  await action("updateConversation", { visitorToken: v1.visitorToken, id: v1.id,
    satisfaction: 2, satisfactionComment: "第三次失望416" });
  const low1c = await lowOf(v1.id);
  check("旧跟进工单已解决后再低分新建一张",
    low1c.length === 2
    && low1c.some((t) => t.id !== low1[0].id && t.status === "待处理"
      && t.description.includes("第三次失望416")),
    JSON.stringify(low1c.map((t) => [t.id, t.status])).slice(0, 300));

  // F：工单 CSV 来源往返（导出标低分评价跟进、导回不判无效不重复）
  const exp = dataOf(await action("exportTicketsCsv", { ...S, includeDemo: false }));
  check("工单 CSV 导出来源标低分评价跟进",
    String(exp.csv).includes("低分评价跟进"), String(exp.csv).slice(0, 200));
  const imp = dataOf(await action("importTicketsCsv", { ...S, csv: exp.csv }));
  check("工单 CSV 导回低分来源不判无效、整份跳过不重复",
    imp.invalid === 0 && imp.imported === 0 && imp.skipped === exp.count,
    JSON.stringify(imp));

  // G：版本清单首条 4.1.6
  const ver = dataOf(await action("getVersionInfo", S));
  const history = ver.history ?? ver.versions ?? [];
  check("getVersionInfo 首条 4.1.6",
    (ver.currentVersion ?? ver.version) === "4.1.6"
    || history[0]?.version === "4.1.6",
    JSON.stringify(ver).slice(0, 200));
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
