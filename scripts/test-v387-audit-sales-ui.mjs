/* v3.8.7 审计/UI/售卖回归：新派单认活跃超时
   （改前实测：客服乙 30 分钟无操作、presence 仍 online，
   客服甲正在岗接待中，autoAssign 仍派给乙并报「已分配给
   客服乙387，候选 2 人」，会话随即被占用释放打回 waiting，
   访客先看到「客服乙已接入」再看到「超过 10 分钟无操作，
   占用自动释放，会话回到等待队列」；直调指派给乙同样成功。
   现与占用释放同一阈值：自动分配排除、直调/宏即时指派拒绝，
   无活跃记录不误判、本人自接不拦、待接手转接可指定等待
   回来接手。）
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
check("版本 3.8.7 多处一致", CUR === "3.8.7"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.8<em>.7</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.8.7）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("活跃超时唯一判定 staleAgentKeys",
  actSrc.includes("function staleAgentKeys(")
  && actSrc.includes("settings.occupancyTimeoutMinutes")
  && actSrc.includes("!staleKeys.has(identityKey(a.name))"));
check("即时指派认活跃、待接手放行",
  actSrc.includes("assertAgentRecentlyActive(ctx, s, agent.name)")
  && actSrc.includes("{ allowStale: true }"));
check("前端设置页明示新口径",
  appSrc.includes("自动分配与即时指派也不再派新对话给超时无操作的客服")
  && appSrc.includes("超过占用超时无操作的坐席不再被分配新对话"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v387-"));
const dataDir = join(work, "data");
const port = 38700 + Math.floor(Math.random() * 40);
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
const loginAs = async (account, password, newPassword) => {
  const login = dataOf(await action("login", { account, password }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
  }
  return login;
};
const backdateActivity = (name, minutes) => {
  const db = new Database(join(dataDir, "juzhong.db"));
  try {
    const past = Date.now() - minutes * 60000;
    db.query("UPDATE agent_activity SET last_active_at=?, updated_at=? WHERE agent_name=?")
      .run(past, past, name);
  } finally { db.close(); }
};

try {
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = (await loginAs("admin", "TestPass123!", "AdminPass456!"))
    .sessionToken;
  check("管理员登录", Boolean(admin));
  for (const [acc, name] of [["a387@example.com", "客服甲387"],
      ["b387@example.com", "客服乙387"]]) {
    await action("createAccount", { sessionToken: admin, account: acc,
      name, role: "agent", password: "AgentPass123!" });
  }
  const settings = dataOf(await action("getSettings",
    { sessionToken: admin })).settings;
  settings.agents = settings.agents.map((a) => ({
    ...a, capacity: 20,
    presence: ["客服甲387", "客服乙387"].includes(a.name) ? "online"
      : a.name === "我" ? "busy" : "offline",
    online: ["客服甲387", "客服乙387"].includes(a.name),
  }));
  const saved = await action("saveSettings", { sessionToken: admin, settings });
  check("坐席设置保存（甲乙在线、管理员忙碌、种子离线）",
    saved.status === 200, errOf(saved));
  const aTok = (await loginAs("a387@example.com", "AgentPass123!",
    "AgentPass456!")).sessionToken;
  const bTok = (await loginAs("b387@example.com", "AgentPass123!",
    "AgentPass456!")).sessionToken;
  check("甲乙登录在线", Boolean(aTok && bTok));
  const convOf = async (id) => dataOf(await action("getConversation",
    { sessionToken: admin, id })).conversation ?? {};
  const msgsOf = async (id) => dataOf(await action("getConversation",
    { sessionToken: admin, id })).messages ?? [];

  /* 甲在岗接待中（接待量 1/20），乙关浏览器未退出 30 分钟无操作 */
  const conv0 = dataOf(await action("visitorStart",
    { visitorName: "访客零387" }));
  await action("agentSend", { sessionToken: aTok, conversationId: conv0.id,
    body: "您好，我来处理", clientMessageId: "v387-0" });
  backdateActivity("客服乙387", 30);

  const conv1 = dataOf(await action("visitorStart",
    { visitorName: "访客一387" }));
  const assign = dataOf(await action("autoAssign",
    { sessionToken: admin, conversationId: conv1.id }));
  check("自动分配跳过无操作乙、派给在岗甲（改前派乙假接入）",
    assign.assigned === "客服甲387"
    && String(assign.assignDetail).includes("客服乙387长时间无操作"),
    JSON.stringify(assign));
  const c1 = await convOf(conv1.id);
  check("派单后会话真接待中且访客不见假接入/释放消息",
    c1.status === "active" && c1.assignee === "客服甲387"
    && !(await msgsOf(conv1.id)).some((m) =>
      String(m.body).includes("客服乙387 已接入")
      || String(m.body).includes("占用自动释放")),
    JSON.stringify(c1));

  /* 直调/宏即时指派给无操作乙拒绝且不落归属 */
  const conv2 = dataOf(await action("visitorStart",
    { visitorName: "访客二387" }));
  const direct = await action("updateConversation",
    { sessionToken: admin, id: conv2.id, intent: "transfer",
      assignee: "客服乙387" });
  const macro = dataOf(await action("createMacro",
    { sessionToken: admin, name: "指派乙宏387", assignee: "客服乙387" }));
  const macroRes = await action("executeMacro",
    { sessionToken: admin, conversationId: conv2.id, macroId: macro.id });
  const c2 = await convOf(conv2.id);
  check("直调/宏指派无操作乙拒绝且会话无归属（改前直调成功）",
    errOf(direct).includes("分钟无操作")
    && errOf(macroRes).includes("分钟无操作")
    && !c2.assignee,
    JSON.stringify([direct.body, macroRes.body, c2.assignee]));

  /* 待接手转接可指定无操作乙，乙回来操作后正常接手 */
  const conv3 = dataOf(await action("visitorStart",
    { visitorName: "访客三387" }));
  const transfer = await action("transferConversation",
    { sessionToken: admin, conversationId: conv3.id, toAgent: "客服乙387",
      reason: "指定乙跟进387" });
  const recordId = dataOf(transfer).record?.id;
  check("待接手转接指定无操作乙放行等待接手",
    transfer.status === 200 && Boolean(recordId)
    && dataOf(transfer).record?.status === "pending",
    JSON.stringify(transfer.body));
  await action("markActivity", { sessionToken: bTok });
  const accept = await action("acceptTransfer",
    { sessionToken: bTok, recordId });
  const c3 = await convOf(conv3.id);
  check("乙回来后接手成功",
    dataOf(accept).record?.status === "accepted"
    && c3.status === "active" && c3.assignee === "客服乙387",
    JSON.stringify([accept.body, c3.status, c3.assignee]));

  /* 本人自接不拦：乙再次无操作后亲自回复新会话照常接入 */
  backdateActivity("客服乙387", 30);
  const conv4 = dataOf(await action("visitorStart",
    { visitorName: "访客四387" }));
  const selfSend = await action("agentSend",
    { sessionToken: bTok, conversationId: conv4.id, body: "我回来了387",
      clientMessageId: "v387-4" });
  const c4 = await convOf(conv4.id);
  check("无操作客服本人回复自接不拦",
    selfSend.status === 200 && c4.assignee === "客服乙387",
    JSON.stringify([selfSend.body, c4.assignee]));

  /* 全员无可派时明示长时间无操作，不假报已分配 */
  backdateActivity("客服乙387", 30);
  await action("setMyPresence", { sessionToken: aTok, presence: "busy" });
  const conv5 = dataOf(await action("visitorStart",
    { visitorName: "访客五387" }));
  const none = dataOf(await action("autoAssign",
    { sessionToken: admin, conversationId: conv5.id }));
  check("无可派坐席明示长时间无操作",
    none.assigned === "" && String(none.message).includes("长时间无操作"),
    JSON.stringify(none));

  /* 无活跃记录不误判：种子坐席小王在线、无活跃行照常可派 */
  const s2 = dataOf(await action("getSettings",
    { sessionToken: admin })).settings;
  s2.agents = s2.agents.map((a) => ({
    ...a,
    presence: a.name === "小王" ? "online" : "offline",
    online: a.name === "小王",
  }));
  const saved2 = await action("saveSettings",
    { sessionToken: admin, settings: s2 });
  const conv6 = dataOf(await action("visitorStart",
    { visitorName: "访客六387" }));
  const seedAssign = dataOf(await action("autoAssign",
    { sessionToken: admin, conversationId: conv6.id }));
  check("无活跃记录坐席不误判、照常派单",
    saved2.status === 200 && seedAssign.assigned === "小王",
    JSON.stringify([errOf(saved2), seedAssign]));
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`\ntest-v387: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
