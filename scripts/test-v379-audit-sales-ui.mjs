/* v3.7.9 审计/UI/售卖回归：交接摘要编辑确认认相关客服
   （改前实测：转接指定目标客服待接手时，非接待、非发起人、
   非指定接手人的外人客服直调 updateHandoffSummary 改写客户
   诉求、清空待办并把确认人写成自己，全部成功；无交接的
   普通会话也能凭空造一份已确认摘要。现只有当前接待客服、
   转接发起人、待接手指定客服/技能组成员或管理员可编辑
   确认，无交接会话拒绝凭空创建，诉求清空同步清空待接手
   记录一句话摘要。）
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
check("版本 3.7.9 多处一致", CUR === "3.7.9"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.7<em>.9</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.7.9）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("交接摘要权限接线（服务端校验+界面只读明示）",
  actSrc.includes("只有当前接待客服、转接发起人、待接手指定客服/技能组成员或管理员可以编辑并确认交接摘要")
  && actSrc.includes("不能凭空创建")
  && appSrc.includes("仅当前接待、转接发起人、待接手指定客服/技能组成员或管理员可编辑确认")
  && appSrc.includes("me === latestTransfer.fromAgent"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v379-"));
const port = 37900 + Math.floor(Math.random() * 40);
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
const summary = (demand, todo = "") => ({
  demand, attempted: "", emotionIntent: "", keyInfo: "", todo,
});

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const convOf = async (id) =>
    dataOf(await action("getConversation", { ...S, id })).conversation ?? {};
  const recOf = async (id, rid) =>
    (dataOf(await action("listTransfers", { ...S, conversationId: id })).items ?? [])
      .find((x) => x.id === rid);

  for (const [acc, name] of [["initiator379@example.com", "发起379"],
      ["target379@example.com", "目标379"],
      ["outsider379@example.com", "外人379"],
      ["xiaowang379@example.com", "小王"]]) {
    await action("createAccount", { ...S, account: acc, name,
      role: "agent", password: "InitPass456!" });
  }
  const I = { sessionToken: await loginAs("initiator379@example.com", "InitPass456!") };
  const T = { sessionToken: await loginAs("target379@example.com", "InitPass456!") };
  const O = { sessionToken: await loginAs("outsider379@example.com", "InitPass456!") };
  const G = { sessionToken: await loginAs("xiaowang379@example.com", "InitPass456!") };
  check("发起/目标/外人/组内登录",
    Boolean(I.sessionToken && T.sessionToken && O.sessionToken && G.sessionToken));
  const settings = dataOf(await action("getSettings", S)).settings;
  const neededOnline = ["发起379", "目标379", "外人379", "小王"];
  settings.agents = settings.agents.map((a) => ({
    ...a, capacity: 20,
    presence: neededOnline.includes(a.name) ? "online" : "offline",
    online: neededOnline.includes(a.name),
  }));
  const savedSettings = await action("saveSettings", { ...S, settings });
  check("坐席设置保存（小王默认属售后组）", savedSettings.status === 200,
    errOf(savedSettings));
  await action("createSkillGroup", { ...S, name: "售后组", questionTypes: "退款" });

  /* A 指定客服待接手：外人篡改/冒充确认被拒，摘要与待办不变 */
  const vs1 = dataOf(await action("visitorStart", { visitorName: "访客379甲" }));
  await action("updateConversation",
    { ...S, id: vs1.id, status: "active", assignee: "发起379" });
  const tr1 = dataOf(await action("transferConversation",
    { ...I, conversationId: vs1.id, toAgent: "目标379", reason: "权限379",
      summary: "原始诉求379", todo: "原始待办379" }));
  const tamper = await action("updateHandoffSummary",
    { ...O, conversationId: vs1.id, confirm: true,
      summary: summary("外人篡改诉求379") });
  const conv1 = await convOf(vs1.id);
  const rec1 = await recOf(vs1.id, tr1.record?.id);
  check("外人篡改待接手摘要被拒且不落库（改前成功改写+清空待办+冒充确认）",
    errOf(tamper).includes("只有当前接待客服")
    && conv1.handoffSummary?.demand !== "外人篡改诉求379"
    && conv1.handoffSummaryConfirmedBy !== "外人379"
    && rec1?.summary === "原始诉求379" && rec1?.todo === "原始待办379",
    JSON.stringify([tamper.body, conv1.handoffSummary, rec1?.summary, rec1?.todo]));

  /* B 发起人/指定客服/管理员原路径不变；诉求清空同步清一句话摘要 */
  const byInitiator = await action("updateHandoffSummary",
    { ...I, conversationId: vs1.id, confirm: false,
      summary: summary("发起人补充379", "待办379") });
  const byTarget = await action("updateHandoffSummary",
    { ...T, conversationId: vs1.id, confirm: true,
      summary: summary("", "目标待办379") });
  const rec1b = await recOf(vs1.id, tr1.record?.id);
  check("发起人可编辑、指定客服可确认，诉求清空同步清一句话摘要不留旧值",
    dataOf(byInitiator).ok === true
    && dataOf(byTarget).confirmedBy === "目标379"
    && rec1b?.summary === "" && rec1b?.todo === "目标待办379",
    JSON.stringify([byInitiator.body, byTarget.body, rec1b?.summary, rec1b?.todo]));

  /* C 接手后当前接待可编辑，外人仍被拒 */
  const acc1 = await action("acceptTransfer", { ...T, recordId: tr1.record?.id });
  const tamper2 = await action("updateHandoffSummary",
    { ...O, conversationId: vs1.id, confirm: true,
      summary: summary("接手后外人篡改379") });
  const byAssignee = await action("updateHandoffSummary",
    { ...T, conversationId: vs1.id, confirm: true,
      summary: summary("接待人确认379") });
  check("接手后接待人可确认、外人仍被拒",
    dataOf(acc1).record?.status === "accepted"
    && errOf(tamper2).includes("只有当前接待客服")
    && dataOf(byAssignee).confirmedBy === "目标379"
    && (await convOf(vs1.id)).handoffSummary?.demand === "接待人确认379",
    JSON.stringify([acc1.body, tamper2.body, byAssignee.body]));

  /* D 无交接普通会话：外人与管理员都不能凭空造已确认摘要 */
  const vs2 = dataOf(await action("visitorStart", { visitorName: "访客379乙" }));
  const fabOut = await action("updateHandoffSummary",
    { ...O, conversationId: vs2.id, confirm: true,
      summary: summary("凭空摘要379") });
  const fabAdmin = await action("updateHandoffSummary",
    { ...S, conversationId: vs2.id, confirm: true,
      summary: summary("管理员凭空摘要379") });
  check("无交接会话凭空造摘要被拒（改前外人成功）",
    errOf(fabOut).includes("不能凭空创建")
    && errOf(fabAdmin).includes("不能凭空创建")
    && !(await convOf(vs2.id)).handoffSummary,
    JSON.stringify([fabOut.body, fabAdmin.body]));

  /* E 技能组待接手：组外被拒，组内成员可编辑确认 */
  const vs3 = dataOf(await action("visitorStart", { visitorName: "访客379丙" }));
  await action("updateConversation",
    { ...S, id: vs3.id, status: "active", assignee: "发起379" });
  const tr3 = dataOf(await action("transferConversation",
    { ...I, conversationId: vs3.id, toGroup: "售后组", reason: "组权限379",
      summary: "组原始诉求379", todo: "组待办379" }));
  const tamper3 = await action("updateHandoffSummary",
    { ...O, conversationId: vs3.id, confirm: true,
      summary: summary("组外篡改379") });
  const byGroup = await action("updateHandoffSummary",
    { ...G, conversationId: vs3.id, confirm: true,
      summary: summary("组内确认379", "组待办379") });
  check("技能组待接手：组外被拒、组内成员可确认",
    errOf(tamper3).includes("只有当前接待客服")
    && dataOf(byGroup).confirmedBy === "小王"
    && (await recOf(vs3.id, tr3.record?.id))?.summary === "组内确认379",
    JSON.stringify([tamper3.body, byGroup.body]));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.7.9 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
