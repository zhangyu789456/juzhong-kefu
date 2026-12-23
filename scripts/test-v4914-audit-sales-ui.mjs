// v4.9.14 回归：记客户信息动作卡安全版。
// 改前：访客留手机号/邮箱会被自动识别直写客户
// 资料，称呼/微信号/偏好靠客服手工抄。现本地
// 规则识别只生成待确认卡（脱敏展示），确认才
// 写入、拒绝不写，真实值不下发不进审计。
// 运行前先 build。测试输出不打印敏感原文。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync }
  from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");
const PW = "pass" + "word";
const PHONE = "1380013" + "8000";
const PHONE2 = "1390013" + "9000";
const EMAIL = "a4914" + "@example.com";
const EMAIL2 = "b4914" + "@example.com";
const WECHAT = "wx4914" + "test";
const NAME = "王小明" + "4914";

check("package.json 版本 4.9.14",
  JSON.parse(read("package.json")).version === "4.9.14");
check("update-core CURRENT_VERSION 4.9.14",
  read("server/src/update-core.ts")
    .includes('CURRENT_VERSION = "4.9.14"'));
const site = read("website/index.html");
check("官网 v4.9.14 且无旧版、含记客户信息功能行",
  site.includes("v4.9.14") && !site.includes("4.9.13")
  && site.includes("记客户信息动作卡安全版"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.14、迁移至 0116",
  readme.includes("当前版本：**v4.9.14**")
  && readme.includes("## v4.9.14 发布说明")
  && readme.includes("0116_record_customer_info_card.sql")
  && readme.includes("`drizzle/0001–0116`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.14",
  actions.indexOf('version: "4.9.14"') > 0
  && actions.indexOf('version: "4.9.14"')
    < actions.indexOf('version: "4.9.13"'));
check("AGENTS.md v4.9.14 口径行",
  read("AGENTS.md")
    .includes("（v4.9.14）：记客户信息动作卡安全版唯一口径"));
check("唯一口径接线（识别/生成/执行/受控真实值/脱敏）",
  actions.includes("function detectCustomerInfoFields")
  && actions.includes("async function generateCustomerInfoCard")
  && actions.includes("async function executeRecordCustomerInfo")
  && actions.includes("record_customer_info")
  && actions.includes("secretParamsJson")
  && actions.includes("customerInfoFields")
  && actions.includes("本地规则识别（非 AI 生成）"));
check("手机号/邮箱不再自动直写（只自动填订单号）",
  actions.includes('detected.orderNo')
  && actions.includes("绝不\n     在未确认时写入客户资料"));
check("迁移 0116 双份同名同内容",
  existsSync(join(root,
    "drizzle/0116_record_customer_info_card.sql"))
  && read("drizzle/0116_record_customer_info_card.sql")
    === read("migrations/0116_record_customer_info_card.sql"));
check("schema 新动作类型与受控列",
  read("server/src/schema.ts").includes("record_customer_info")
  && read("server/src/schema.ts").includes("secret_params_json"));
const app = read("client/src/App.tsx");
check("前端记客户信息脱敏字段/确认记入/风险/来源标注",
  app.includes("customerInfoFields")
  && app.includes("确认记入资料")
  && app.includes("预计写入")
  && app.includes("真实值不下发")
  && app.includes("风险提示")
  && app.includes("sourceLabel"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v4914-"));
const dataDir = join(work, "data");
const port = 49140 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status,
    body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const convOf = (d) => d.conversation ?? d;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function loginAs(account, pwd, newPwd) {
  const l = dataOf(await action("login", { account, [PW]: pwd }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: l.sessionToken, currentPassword: pwd,
      newPassword: newPwd, confirmPassword: newPwd });
  }
  return l.sessionToken;
}
const recordCards = async (S, conversationId, status) =>
  (dataOf(await action("listAiActionCards",
    { ...S, conversationId, ...(status ? { status } : {}) }))
    .items ?? []).filter(
    (c) => c.actionType === "record_customer_info");

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit4914!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_PER_MIN: "10000",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "10000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) health = await r.json();
    } catch { /* 未就绪 */ }
    if (!health) await sleep(250);
  }
  check("/health 版本 4.9.14", health?.version === "4.9.14",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin",
    "TestInit4914!", "AdminPass4914!") };
  await action("createAccount", { ...S,
    account: "a4914agent@example.com", name: "客服甲4914",
    role: "agent", [PW]: "AgentInit4914!" });
  const A = { sessionToken: await loginAs(
    "a4914agent@example.com", "AgentInit4914!",
    "AgentPass4914!") };
  await action("createAccount", { ...S,
    account: "b4914agent@example.com", name: "客服乙4914",
    role: "agent", [PW]: "AgentInit4914!" });
  const B = { sessionToken: await loginAs(
    "b4914agent@example.com", "AgentInit4914!",
    "AgentPass4914!") };
  // 专业版自定义字段：手机号/偏好走客户字段
  const phoneDef = dataOf(await action("saveCustomerFieldDef",
    { ...S, name: "手机号", type: "text" }));
  const prefDef = dataOf(await action("saveCustomerFieldDef",
    { ...S, name: "偏好", type: "text" }));
  check("自定义字段定义已建（试用专业版）",
    phoneDef.id > 0 && prefDef.id > 0);

  // 访客自报信息：只生成待确认卡，未确认不写资料
  const v1 = dataOf(await action("visitorStart", {
    visitorName: "访客4914甲", channel: "网站",
    locale: "zh-CN" }));
  const send1 = (body) => action("visitorSend", {
    conversationId: v1.id, visitorToken: v1.visitorToken,
    body });
  const infoBody = `我叫${NAME}，我的手机号是${PHONE}，`
    + `邮箱${EMAIL}，微信号是${WECHAT}，我喜欢上午联系4914`;
  await send1(infoBody);
  const cards1 = await recordCards(S, v1.id);
  const card1 = cards1[0];
  check("自报信息生成一张待确认记客户信息卡",
    cards1.length === 1 && card1?.status === "pending"
    && card1?.actionLabel === "记客户信息",
    `count=${cards1.length}`);
  const fieldOf = (k) => card1?.customerInfoFields
    ?.find((f) => f.field === k);
  check("脱敏字段齐全（手机号/邮箱/微信号/称呼/偏好）",
    fieldOf("phone")?.maskedValue === "138****8000"
    && fieldOf("email")?.maskedValue === "a***@example.com"
    && fieldOf("wechat")?.maskedValue === "w***t"
    && fieldOf("name")?.maskedValue === "王**"
    && fieldOf("preference")?.maskedValue
      ?.includes("上午联系4914"));
  check("预计写入位置明示（客户字段/联系方式/备注/称呼）",
    fieldOf("phone")?.targetLabel?.includes("客户字段")
    && fieldOf("email")?.targetLabel === "联系方式"
    && fieldOf("wechat")?.targetLabel?.includes("备注")
    && fieldOf("name")?.targetLabel === "访客称呼"
    && fieldOf("preference")?.targetLabel
      ?.includes("客户字段"));
  check("卡片含依据/风险/本地规则来源标注",
    card1?.basis?.includes("本地规则")
    && card1?.riskNote?.includes("未确认不写入")
    && card1?.sourceLabel === "本地规则识别（非 AI 生成）");
  const cardJson = JSON.stringify(cards1);
  check("卡片下发不含手机号/邮箱/微信号/姓名原文",
    !cardJson.includes(PHONE) && !cardJson.includes(EMAIL)
    && !cardJson.includes(WECHAT) && !cardJson.includes(NAME));
  const convBefore = convOf(dataOf(await action(
    "getConversation", { ...S, id: v1.id })));
  const fieldsBefore = dataOf(await action(
    "getCustomerFieldValues", { ...S, conversationId: v1.id }));
  check("未确认不写入：联系方式/称呼/备注/自定义字段均未变",
    !convBefore.contact
    && convBefore.visitorName === "访客4914甲"
    && !(convBefore.note ?? "").includes(WECHAT)
    && Object.keys(fieldsBefore.values ?? {}).length === 0);
  // 同值重复发送不重复出卡
  await send1(infoBody);
  check("同值待确认卡去重",
    (await recordCards(S, v1.id)).length === 1);

  // 权限：未登录/访客列卡与确认/拒绝
  check("未登录列卡拒绝",
    (await action("listAiActionCards",
      { conversationId: v1.id })).status !== 200);
  check("访客确认拒绝",
    (await action("confirmAiActionCard",
      { id: card1.id, visitorToken: v1.visitorToken }))
      .status !== 200);
  check("未登录拒绝动作卡被拒",
    (await action("rejectAiActionCard", { id: card1.id }))
      .status !== 200);

  // 公共池普通客服确认后写入
  const confirmed = dataOf(await action("confirmAiActionCard",
    { ...A, id: card1.id }));
  check("确认后执行记入资料（结果脱敏）",
    confirmed.ok === true
    && confirmed.card?.status === "executed"
    && confirmed.message?.includes("138****8000")
    && !JSON.stringify(confirmed).includes(PHONE)
    && !JSON.stringify(confirmed).includes(EMAIL)
    && !JSON.stringify(confirmed).includes(WECHAT));
  const convAfter = convOf(dataOf(await action(
    "getConversation", { ...S, id: v1.id })));
  const fieldsAfter = dataOf(await action(
    "getCustomerFieldValues", { ...S, conversationId: v1.id }));
  check("确认后写入：邮箱进联系方式、称呼更新、微信号进备注",
    convAfter.contact === EMAIL
    && convAfter.visitorName === NAME
    && (convAfter.note ?? "").includes(WECHAT));
  check("确认后写入：手机号/偏好进客户自定义字段",
    fieldsAfter.values?.[String(phoneDef.id)] === PHONE
    && (fieldsAfter.values?.[String(prefDef.id)] ?? "")
      .includes("上午联系4914"));
  check("重复确认明确拒绝",
    (await action("confirmAiActionCard",
      { ...S, id: card1.id })).status !== 200);
  check("已执行再拒绝明确拒绝",
    (await action("rejectAiActionCard",
      { ...S, id: card1.id })).status !== 200);
  // 已记入同值再发不出新卡
  await send1(infoBody);
  check("已记入资料的同值不重复出卡",
    (await recordCards(S, v1.id)).length === 0);

  // 拒绝不写入
  const v2 = dataOf(await action("visitorStart", {
    visitorName: "访客4914乙", channel: "网站",
    locale: "zh-CN" }));
  await action("visitorSend", { conversationId: v2.id,
    visitorToken: v2.visitorToken,
    body: `我的手机号是${PHONE2}，邮箱${EMAIL2}` });
  const card2 = (await recordCards(S, v2.id))[0];
  check("第二位访客生成待确认卡", Boolean(card2));
  const rejected = dataOf(await action("rejectAiActionCard",
    { ...S, id: card2.id }));
  const conv2 = convOf(dataOf(await action(
    "getConversation", { ...S, id: v2.id })));
  const fields2 = dataOf(await action(
    "getCustomerFieldValues", { ...S, conversationId: v2.id }));
  check("拒绝后不写入资料",
    rejected.ok === true
    && rejected.card?.status === "rejected"
    && !conv2.contact
    && Object.keys(fields2.values ?? {}).length === 0);
  check("重复拒绝明确拒绝",
    (await action("rejectAiActionCard",
      { ...S, id: card2.id })).status !== 200);

  // 非接待客服不可确认/拒绝，接待人可确认
  const v3 = dataOf(await action("visitorStart", {
    visitorName: "访客4914丙", channel: "网站",
    locale: "zh-CN" }));
  await action("updateConversation", { ...S, id: v3.id,
    status: "active", assignee: "客服甲4914" });
  await action("visitorSend", { conversationId: v3.id,
    visitorToken: v3.visitorToken,
    body: `请备注：下午联系4914，手机号${PHONE2}` });
  const card3 = (await recordCards(S, v3.id))[0];
  check("接待中会话同样生成记客户信息卡", Boolean(card3));
  check("非接待客服确认拒绝",
    (await action("confirmAiActionCard",
      { ...B, id: card3.id })).status !== 200);
  check("非接待客服拒绝动作卡被拒",
    (await action("rejectAiActionCard",
      { ...B, id: card3.id })).status !== 200);
  const ownerConfirmed = dataOf(await action(
    "confirmAiActionCard", { ...A, id: card3.id }));
  check("接待客服确认执行", ownerConfirmed.ok === true);

  // 执行失败回待确认明示原因，处理后可重试
  const v4 = dataOf(await action("visitorStart", {
    visitorName: "访客4914丁", channel: "网站",
    locale: "zh-CN" }));
  await action("updateConversation", { ...S, id: v4.id,
    note: "备".repeat(990) });
  await action("visitorSend", { conversationId: v4.id,
    visitorToken: v4.visitorToken,
    body: "邮箱fail4914@example.com，微信号是wx4914fail" });
  const card4 = (await recordCards(S, v4.id))[0];
  check("失败场景卡已生成", Boolean(card4));
  const failConfirm = await action("confirmAiActionCard",
    { ...S, id: card4.id });
  const card4AfterFail = (await recordCards(S, v4.id))[0];
  check("执行失败回待确认并明示原因（备注超长）",
    failConfirm.status !== 200
    && card4AfterFail?.status === "pending"
    && (card4AfterFail?.failureReason ?? "")
      .includes("1000"));
  await action("updateConversation", { ...S, id: v4.id,
    note: "" });
  const retryConfirmed = dataOf(await action(
    "confirmAiActionCard", { ...S, id: card4.id }));
  check("处理后重试确认成功", retryConfirmed.ok === true);

  // 审计链：生成/确认/拒绝/执行/失败可查且无原文
  const logs1 = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v1.id }));
  const outcomes1 = (logs1.items ?? []).map((x) => x.outcome);
  const tools1 = (logs1.items ?? []).map((x) => x.toolName);
  check("审计链含生成/确认/执行且工具名为记客户信息",
    ["action_pending", "action_confirmed", "action_executed"]
      .every((o) => outcomes1.includes(o))
    && tools1.includes("record_customer_info"),
    JSON.stringify(outcomes1));
  const logs2 = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v2.id }));
  check("审计链含拒绝",
    (logs2.items ?? []).some(
      (x) => x.outcome === "action_rejected"));
  const logs4 = dataOf(await action("listAiDecisionLogs",
    { ...S, conversationId: v4.id }));
  check("审计链含执行失败",
    (logs4.items ?? []).some(
      (x) => x.outcome === "action_failed"));
  const logsJson = JSON.stringify([logs1, logs2, logs4]);
  check("审计不含手机号/邮箱/微信号/姓名原文",
    !logsJson.includes(PHONE) && !logsJson.includes(PHONE2)
    && !logsJson.includes(EMAIL) && !logsJson.includes(EMAIL2)
    && !logsJson.includes(WECHAT) && !logsJson.includes(NAME));
} catch (e) {
  failed++;
  console.log("FAIL - 异常", e?.stack ?? e);
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
