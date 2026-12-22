// v4.8.2 回归：坐席接待语言优先分配（英文访客优先
// 派给标注了英语的客服）。改前实测（v4.8.1 本地服务）：
// 设置保存 agents[].languages 被静默丢弃回读无此字段，
// locale=en 英文访客转人工后按优先分配派给名单靠前、
// 只会中文的小王，会英文的小李在线空闲未被派，分配
// 详情不提语言。现唯一口径 agentSpeaksLocale（未标注
// 默认只认简体中文），无迁移（标注存 settings JSON）。
// 运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.8.2",
  JSON.parse(read("package.json")).version === "4.8.2");
check("update-core CURRENT_VERSION 4.8.2",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.8.2"'));
const site = read("website/index.html");
check("官网 v4.8.2 与 v4.8<em>.2</em> 且无旧版、含接待语言功能行",
  site.includes("v4.8.2") && site.includes("v4.8<em>.2</em>")
  && !site.includes("4.8.1") && site.includes("坐席接待语言优先分配"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.8.2、无迁移至 0094",
  readme.includes("当前版本：**v4.8.2**")
  && readme.includes("## v4.8.2 发布说明")
  && readme.includes("无迁移（drizzle/0001–0094 不变")
  && readme.includes("`drizzle/0001–0094`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.8.2",
  actions.indexOf('version: "4.8.2"') > 0
  && actions.indexOf('version: "4.8.2"')
    < actions.indexOf('version: "4.8.1"'));
check("AGENTS.md v4.8.2 口径行",
  read("AGENTS.md").includes("（v4.8.2）：坐席接待语言优先分配唯一口径"));
check("唯一口径接线（agentSpeaksLocale 前后端/languages 枚举/旧客户端保留）",
  actions.includes("function agentSpeaksLocale")
  && actions.includes("languages: z.array(visitorLocaleEnum).max(8).default([])")
  && actions.includes("languages: z.array(visitorLocaleEnum).max(8).optional()")
  && actions.includes("normalizeAgentLanguages(")
  && read("client/src/App.tsx").includes("function agentSpeaksLocale")
  && read("client/src/App.tsx").includes("接待语言"));
check("无新迁移（0095 不存在、0094 双份仍在）",
  !existsSync(join(root, "drizzle/0095_agent_languages.sql"))
  && existsSync(join(root, "drizzle/0094_unanswered_alert.sql"))
  && read("drizzle/0094_unanswered_alert.sql")
    === read("migrations/0094_unanswered_alert.sql"));
const app = read("client/src/App.tsx");
check("前端坐席语言勾选/转接标注/访客语言行",
  app.includes("可接待${l.label}")
  && app.includes("未标注（默认简体中文）")
  && app.includes("访客语言"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v482-"));
const dataDir = join(work, "data");
const port = 48260 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 300);
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword,
      confirmPassword: newPassword });
  }
  return l.sessionToken;
}
function dbRun(sql, ...params) {
  const db = new Database(join(dataDir, "juzhong.db"));
  try { db.query(sql).run(...params); } finally { db.close(); }
}

try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit482!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_PER_MIN: "10000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) health = await r.json();
    } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.8.2", health?.version === "4.8.2",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestInit482!",
    "AdminPass482!") };
  const getSettings = async (who = S) =>
    dataOf(await action("getSettings", who)).settings;
  // 按姓名设定坐席在线状态与语言，其余坐席离线
  const setSeats = async (spec, patch = {}) => {
    const cur = await getSettings();
    const agents = cur.agents.map((a) => {
      const s = spec[a.name];
      return s
        ? { ...a, presence: "online", online: true, enabled: true,
            languages: s }
        : { ...a, presence: "offline", online: false };
    });
    return action("saveSettings",
      { ...S, settings: { ...cur, agents, ...patch } });
  };
  const seatOf = async (name, who = S) =>
    (await getSettings(who)).agents.find((a) => a.name === name);
  let seq = 0;
  const makeWaiting = async (locale, contact) => {
    seq++;
    const vis = dataOf(await action("visitorStart", {
      visitorName: `访客482-${seq}`,
      contact: contact ?? `v482-${seq}@example.com`, locale }));
    await action("visitorSend", { conversationId: vis.id,
      visitorToken: vis.visitorToken, body: "转人工客服" });
    return vis;
  };
  const assignAndClose = async (convId) => {
    const r = await action("autoAssign", { ...S, conversationId: convId });
    await action("updateConversation",
      { ...S, id: convId, status: "closed" });
    return r;
  };

  // A：英文访客优先派给标注英语者（名单靠前者只会中文）
  const saveA = await setSeats(
    { "小王": ["zh-CN"], "小李": ["en", "zh-CN", "en"] },
    { assignStrategy: "priority", returningCustomerFirst: false });
  check("语言标注保存成功", saveA.status === 200, errOf(saveA));
  check("标注去重归一语序（en,zh-CN,en → zh-CN,en）",
    JSON.stringify((await seatOf("小李"))?.languages)
      === JSON.stringify(["zh-CN", "en"]),
    JSON.stringify((await seatOf("小李"))?.languages));
  const visA = await makeWaiting("en");
  const asgA = await assignAndClose(visA.id);
  check("英文访客派给标注英语的小李（非名单靠前的小王）",
    dataOf(asgA).assigned === "小李", errOf(asgA));
  check("分配详情明示语言优先与未参与原因",
    (dataOf(asgA).assignDetail ?? "").includes("访客语言为英语")
    && (dataOf(asgA).assignDetail ?? "").includes("已优先派给标注可接待英语")
    && (dataOf(asgA).assignDetail ?? "").includes("小王未标注可接待英语"),
    dataOf(asgA).assignDetail);

  // B：简体中文访客不派给只标注外语者
  await setSeats({ "小王": ["zh-CN"], "小李": ["en"] },
    { assignStrategy: "priority" });
  const visB = await makeWaiting("zh-CN");
  const asgB = await assignAndClose(visB.id);
  check("简体中文访客派给标注简体中文的小王",
    dataOf(asgB).assigned === "小王", errOf(asgB));
  check("详情明示小李未标注可接待简体中文",
    (dataOf(asgB).assignDetail ?? "")
      .includes("小李未标注可接待简体中文"),
    dataOf(asgB).assignDetail);

  // C：无人标注该语言照常派单不卡队列
  const visC = await makeWaiting("ja");
  const asgC = await assignAndClose(visC.id);
  check("日语访客无人标注时按原策略派给小王不卡队列",
    dataOf(asgC).assigned === "小王", errOf(asgC));
  check("详情明示暂无标注可接待日语、已按原策略派单",
    (dataOf(asgC).assignDetail ?? "")
      .includes("暂无标注可接待日语的在线客服，已按原分配策略派单"),
    dataOf(asgC).assignDetail);

  // D：全员未标注时简体中文分配与旧版一致（无语言注记）
  await setSeats({ "小王": [], "小李": [] },
    { assignStrategy: "priority" });
  const visD = await makeWaiting("zh-CN");
  const asgD = await assignAndClose(visD.id);
  check("未标注默认简体中文、按名单顺序派小王",
    dataOf(asgD).assigned === "小王", errOf(asgD));
  check("存量未标注详情无语言注记（旧行为不变）",
    !(dataOf(asgD).assignDetail ?? "").includes("访客语言"),
    dataOf(asgD).assignDetail);

  // E：旧客户端不带 languages 保留标注，显式空数组才清空
  await setSeats({ "小王": ["zh-CN"], "小李": ["en"] });
  const curE = await getSettings();
  const stripped = curE.agents.map(
    ({ languages, ...rest }) => rest);
  const saveOld = await action("saveSettings",
    { ...S, settings: { ...curE, agents: stripped } });
  check("旧客户端保存坐席成功", saveOld.status === 200, errOf(saveOld));
  check("旧客户端不带 languages 保留原标注",
    JSON.stringify((await seatOf("小李"))?.languages)
      === JSON.stringify(["en"]),
    JSON.stringify((await seatOf("小李"))?.languages));
  await setSeats({ "小王": ["zh-CN"], "小李": [] });
  check("显式空数组清空标注回未标注",
    JSON.stringify((await seatOf("小李"))?.languages) === "[]",
    JSON.stringify((await seatOf("小李"))?.languages));

  // F：非法语言枚举拒绝
  const curF = await getSettings();
  const badAgents = curF.agents.map((a) => a.name === "小李"
    ? { ...a, languages: ["xx"] } : a);
  const badSave = await action("saveSettings",
    { ...S, settings: { ...curF, agents: badAgents } });
  check("非法语言标注保存拒绝", badSave.status >= 400, errOf(badSave));

  // G：轮流分配在语言池内按接待比例选人
  await setSeats({ "小王": ["en"] },
    { assignStrategy: "round_robin" });
  const visG1 = await makeWaiting("en");
  const asgG1 = dataOf(await action("autoAssign",
    { ...S, conversationId: visG1.id }));
  check("轮流池内先派唯一英语客服小王",
    asgG1.assigned === "小王", JSON.stringify(asgG1));
  await setSeats({ "小王": ["en"], "小李": ["en"] },
    { assignStrategy: "round_robin" });
  const visG2 = await makeWaiting("en");
  const asgG2 = await assignAndClose(visG2.id);
  check("轮流分配在英语池内派接待量低的小李",
    dataOf(asgG2).assigned === "小李", errOf(asgG2));
  await action("updateConversation",
    { ...S, id: visG1.id, status: "closed" });

  // H：回头客上次客服不懂访客语言时语言优先
  await setSeats({ "小王": ["zh-CN"] },
    { assignStrategy: "priority", returningCustomerFirst: true });
  const visH1 = await makeWaiting("zh-CN", "return482@example.com");
  const asgH1 = await assignAndClose(visH1.id);
  check("回头客首访派给小王", dataOf(asgH1).assigned === "小王",
    errOf(asgH1));
  await setSeats({ "小王": ["zh-CN"], "小李": ["en"] },
    { assignStrategy: "priority", returningCustomerFirst: true });
  const visH2 = await makeWaiting("en", "return482@example.com");
  const asgH2 = await assignAndClose(visH2.id);
  check("回头客英文来访优先语言派小李（不回不懂英语的小王）",
    dataOf(asgH2).assigned === "小李", errOf(asgH2));

  // I：技能组硬路由先于语言（组内无人标注该语言回退组内派单）
  // 小王在售后组只会中文、小李改到售前组会英语
  const curI = await getSettings();
  await action("saveSettings", { ...S, settings: { ...curI,
    assignStrategy: "priority", returningCustomerFirst: false,
    agents: curI.agents.map((a) => a.name === "小王"
      ? { ...a, group: "售后组", presence: "online", online: true,
          languages: ["zh-CN"] }
      : a.name === "小李"
        ? { ...a, group: "售前组", presence: "online", online: true,
            languages: ["en"] }
        : { ...a, presence: "offline", online: false }) } });
  const visI = await makeWaiting("en");
  dbRun("UPDATE conversations SET routing_group = '售后组'"
    + " WHERE id = ?", visI.id);
  const asgI = await assignAndClose(visI.id);
  check("指定售后组时组内派单不被语言带到组外小李",
    dataOf(asgI).assigned === "小王", errOf(asgI));
  check("组内无英语标注详情明示回退派单",
    (dataOf(asgI).assignDetail ?? "")
      .includes("暂无标注可接待英语的在线客服"),
    dataOf(asgI).assignDetail);

  // J：普通客服只读标注、他人账号不下发、不能改设置
  await action("createAccount", { ...S,
    account: "agent482@example.com", name: "客服甲482",
    role: "agent", password: "AgentInit482!" });
  const A = { sessionToken: await loginAs("agent482@example.com",
    "AgentInit482!", "AgentPass482!") };
  const agentSettings = await getSettings(A);
  const wangForAgent = agentSettings.agents
    .find((a) => a.name === "小王");
  check("普通客服可见语言标注供转接判断",
    JSON.stringify(wangForAgent?.languages)
      === JSON.stringify(["zh-CN"]),
    JSON.stringify(wangForAgent));
  check("普通客服仍不见他人坐席账号",
    wangForAgent?.account === "", JSON.stringify(wangForAgent));
  const agentSave = await action("saveSettings",
    { ...A, settings: agentSettings });
  check("普通客服保存设置被拒绝", agentSave.status >= 400,
    errOf(agentSave));

  // K：成员改名连带坐席行语言标注，移除成员删行
  const curK = await getSettings();
  await action("saveSettings", { ...S, settings: { ...curK,
    agents: curK.agents.map((a) => a.name === "客服甲482"
      ? { ...a, languages: ["ja", "zh-CN"] } : a) } });
  check("新成员坐席标注日语保存",
    JSON.stringify((await seatOf("客服甲482"))?.languages)
      === JSON.stringify(["zh-CN", "ja"]),
    JSON.stringify((await seatOf("客服甲482"))?.languages));
  const accounts = dataOf(await action("listAccounts", S)).items ?? [];
  const member = accounts.find((a) => a.name === "客服甲482");
  check("成员清单找到客服甲482", Boolean(member),
    JSON.stringify(accounts.map((a) => a.name)));
  if (member) {
    await action("updateAccount", { ...S, id: member.id,
      name: "客服乙482", role: "agent",
      email: "agent482@example.com" });
    check("改名后坐席行语言标注不丢",
      JSON.stringify((await seatOf("客服乙482"))?.languages)
        === JSON.stringify(["zh-CN", "ja"]),
      JSON.stringify(await seatOf("客服乙482")));
    await action("deleteAccount", { ...S, id: member.id });
    check("移除成员后坐席行与标注一并删除",
      !(await seatOf("客服乙482")),
      JSON.stringify((await getSettings()).agents.map((a) => a.name)));
  }

  // L：演示会话仍不能自动分配（演示隔离不变）
  await action("loadDemo", S);
  const list = dataOf(await action("listConversations",
    { ...S, includeDemo: true }));
  const demoConv = (list.conversations ?? [])
    .find((c) => c.isDemo && c.status !== "closed");
  if (demoConv) {
    const demoAssign = await action("autoAssign",
      { ...S, conversationId: demoConv.id });
    check("演示会话自动分配被拒绝",
      demoAssign.status >= 400 && errOf(demoAssign).includes("演示"),
      errOf(demoAssign));
  } else {
    check("演示会话自动分配被拒绝", false, "未找到演示会话");
  }
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
