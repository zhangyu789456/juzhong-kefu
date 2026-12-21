// v4.2.8 回归：标签治理（重命名/合并/删除全引用连带）。
// 改前实测（v4.2.7 本地服务）：2 个会话带「退货中428」且宏/
// 触发器/质检抽检规则同引用，listTagUsage/renameTag/deleteTag
// 均 400 未知接口，错别字标签无处统一修正。
// 现设置「标签管理」一次改名/合并/删除，真实会话、宏、触发器
// 条件与动作、抽检规则四处同批连带；演示与意图: 系统标签隔离。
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
check("package.json 版本 4.2.8", JSON.parse(read("package.json")).version === "4.2.8");
check("update-core CURRENT_VERSION 4.2.8",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.2.8"'));
const site = read("website/index.html");
check("官网 v4.2.8 与 v4.2<em>.8</em> 且无旧版",
  site.includes("v4.2.8") && site.includes("v4.2<em>.8</em>") && !site.includes("4.2.7"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.2.8、无迁移至 0051",
  readme.includes("当前版本：**v4.2.8**") && readme.includes("## v4.2.8 发布说明")
  && readme.includes("无迁移（drizzle/0001–0051 不变）"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.2.8",
  actions.indexOf('version: "4.2.8"') > 0
  && actions.indexOf('version: "4.2.8"') < actions.indexOf('version: "4.2.7"'));
check("AGENTS.md v4.2.8 口径行",
  read("AGENTS.md").includes("（v4.2.8）：标签治理唯一口径"));
check("服务端三动作+governTag 唯一口径",
  actions.includes("listTagUsage: defineAction")
  && actions.includes("renameTag: defineAction")
  && actions.includes("deleteTag: defineAction")
  && actions.includes("async function governTag"));
check("runner 只读登记标签用量",
  read("server/src/runner.ts").includes('"listTagUsage"'));
check("sdk-client 长动作登记标签治理",
  read("client/src/sdk-client.ts").includes('"listTagUsage", "renameTag", "deleteTag"'));
const app = read("client/src/App.tsx");
check("前端标签管理入口",
  app.includes("标签管理") && app.includes("TagSettings")
  && app.includes("renameTag") && app.includes("deleteTag"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v428-"));
const port = 42870 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => r.body.error ?? "";
async function loginAs(account, password) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword: "NewPass428!",
      confirmPassword: "NewPass428!" });
  }
  return l.sessionToken;
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass428!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.2.8", health?.version === "4.2.8", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass428!");
  const S = { sessionToken: admin };
  const mkConv = async (name, tags) => {
    const vs = dataOf(await action("visitorStart", { visitorName: name }));
    await action("updateConversation", { ...S, id: vs.id, tags });
    return vs.id;
  };
  const convTags = async (id) => dataOf(await action("getConversation",
    { ...S, id })).conversation?.tags ?? "";
  const usageOf = async (tag) => (dataOf(await action("listTagUsage", S)).items ?? [])
    .find((x) => x.tag === tag);

  // A：错别字标签散布会话+宏+触发器+抽检规则，用量清单全见
  const c1 = await mkConv("甲428", "退货中428,重点客户");
  const c2 = await mkConv("乙428", "退货中428");
  const c3 = await mkConv("丙428", "退货处理中428,退货中428");
  const macroId = dataOf(await action("createMacro", { ...S,
    name: "退货宏428", replyBody: "已收到退货申请428",
    addTags: "退货中428,已跟进", assignee: "", setStatus: "" })).id;
  const triggerId = dataOf(await action("createTriggerRule", { ...S,
    name: "退货触发428", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "tag", tags: ["退货中428", "重点客户"] }],
    actions: [{ type: "add_tags", tags: ["退货中428"] }] })).id;
  const qaId = dataOf(await action("saveQaSampleRule", { ...S,
    name: "退货抽检428", type: "tag", ratio: 10, agentName: "",
    tag: "退货中428", enabled: true })).id;
  const u0 = await usageOf("退货中428");
  check("用量清单四处引用全见（会话3/宏1/条件1/打标1/抽检1）",
    u0?.conversations === 3 && u0?.macros === 1
    && u0?.triggerConditions === 1 && u0?.triggerActions === 1
    && u0?.qaRules === 1 && u0?.system === false,
    JSON.stringify(u0));

  // B：合并到已有标签，四处连带、会话内去重
  const renamed = await action("renameTag",
    { ...S, fromTag: "退货中428", toTag: "退货处理中428" });
  const rd = dataOf(renamed);
  check("合并改名计数（会话3/宏1/触发器1/抽检1/跳过0）",
    renamed.status === 200 && rd.conversations === 3 && rd.macros === 1
    && rd.triggerRules === 1 && rd.qaRules === 1 && rd.skipped === 0,
    JSON.stringify(renamed.body));
  check("会话标签已合并去重",
    (await convTags(c1)) === "退货处理中428,重点客户"
    && (await convTags(c2)) === "退货处理中428"
    && (await convTags(c3)) === "退货处理中428",
    `${await convTags(c1)} | ${await convTags(c3)}`);
  const macro = (dataOf(await action("listMacros", S)).items ?? [])
    .find((m) => m.id === macroId);
  const trigger = (dataOf(await action("listTriggerRules", S)).items ?? [])
    .find((t) => t.id === triggerId);
  const qa = (dataOf(await action("listQaSampleRules", S)).rules ?? [])
    .find((r) => r.id === qaId);
  check("宏/触发器条件与动作/抽检规则同步新标签（旧标签不被打回来）",
    macro?.addTags === "退货处理中428,已跟进"
    && trigger?.conditions?.[0]?.tags?.join(",") === "退货处理中428,重点客户"
    && trigger?.actions?.[0]?.tags?.join(",") === "退货处理中428"
    && qa?.tag === "退货处理中428",
    JSON.stringify({ macro, trigger, qa }));
  check("旧标签用量消失、新标签会话数 3",
    !(await usageOf("退货中428"))
    && (await usageOf("退货处理中428"))?.conversations === 3);

  // C：大小写异写法一并归一
  const c4 = await mkConv("丁428", "VIP428");
  const c5 = await mkConv("戊428", "vip428");
  const caseRename = dataOf(await action("renameTag",
    { ...S, fromTag: "vip428", toTag: "贵宾428" }));
  check("大小写异写法两会话一并改名",
    caseRename.conversations === 2
    && (await convTags(c4)) === "贵宾428"
    && (await convTags(c5)) === "贵宾428",
    JSON.stringify(caseRename));

  // D：无效改名拒绝（不存在/同名/分隔符/冒充意图前缀）
  const noTag = await action("renameTag",
    { ...S, fromTag: "不存在428", toTag: "新428" });
  const sameTag = await action("renameTag",
    { ...S, fromTag: "贵宾428", toTag: "贵宾428" });
  const sepTag = await action("renameTag",
    { ...S, fromTag: "贵宾428", toTag: "贵宾,重点" });
  const fakeIntent = await action("renameTag",
    { ...S, fromTag: "贵宾428", toTag: "意图:退款" });
  check("不存在/同名/带分隔符/冒充意图: 前缀均拒绝且原标签不动",
    errOf(noTag).includes("不存在") && errOf(sameTag).includes("相同")
    && errOf(sepTag).includes("只能填一个标签")
    && errOf(fakeIntent).includes("保留前缀")
    && (await convTags(c4)) === "贵宾428",
    JSON.stringify([noTag.body, sameTag.body, sepTag.body, fakeIntent.body]));

  // E：意图: 系统标签只展示不可治理
  const c6 = await mkConv("己428", "意图:退款");
  const intentUsage = await usageOf("意图:退款");
  const intentRename = await action("renameTag",
    { ...S, fromTag: "意图:退款", toTag: "退款428" });
  const intentDelete = await action("deleteTag", { ...S, tag: "意图:退款" });
  check("意图: 系统标签标 system、改名删除拒绝并指明关开关",
    intentUsage?.system === true
    && errOf(intentRename).includes("自动打标")
    && errOf(intentDelete).includes("自动打标")
    && (await convTags(c6)) === "意图:退款",
    JSON.stringify([intentUsage, intentRename.body]));

  // F：删除会掏空宏唯一一步时整批拒绝；补上回复步后删除连带
  const c7 = await mkConv("庚428", "待删428,重点客户");
  const onlyMacroId = dataOf(await action("createMacro", { ...S,
    name: "只打标宏428", replyBody: "", addTags: "待删428",
    assignee: "", setStatus: "" })).id;
  const blockedDelete = await action("deleteTag", { ...S, tag: "待删428" });
  check("删除掏空宏唯一一步整批拒绝并点名、会话标签不动",
    errOf(blockedDelete).includes("只打标宏428")
    && errOf(blockedDelete).includes("未执行")
    && (await convTags(c7)) === "待删428,重点客户",
    JSON.stringify(blockedDelete.body));
  await action("updateMacro", { ...S, id: onlyMacroId,
    name: "只打标宏428", replyBody: "好的428", addTags: "待删428",
    assignee: "", setStatus: "" });
  const deleted = dataOf(await action("deleteTag", { ...S, tag: "待删428" }));
  const macroAfter = (dataOf(await action("listMacros", S)).items ?? [])
    .find((m) => m.id === onlyMacroId);
  check("补齐宏步骤后删除连带会话与宏",
    deleted.conversations === 1 && deleted.macros === 1
    && (await convTags(c7)) === "重点客户"
    && macroAfter?.addTags === "",
    JSON.stringify({ deleted, macroAfter }));

  // G：删除会掏空触发器/抽检规则时整批拒绝点名
  const c8 = await mkConv("辛428", "抽检标签428");
  await action("createTriggerRule", { ...S,
    name: "抽检触发428", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "tag", tags: ["抽检标签428"] }],
    actions: [{ type: "add_tags", tags: ["抽检标签428"] }] });
  await action("saveQaSampleRule", { ...S,
    name: "抽检规则428", type: "tag", ratio: 10, agentName: "",
    tag: "抽检标签428", enabled: true });
  const blocked2 = await action("deleteTag", { ...S, tag: "抽检标签428" });
  check("删除掏空触发器与抽检规则整批拒绝并双点名",
    errOf(blocked2).includes("抽检触发428")
    && errOf(blocked2).includes("抽检规则428")
    && (await convTags(c8)) === "抽检标签428",
    JSON.stringify(blocked2.body));

  // H：普通客服无标签治理入口（仅管理员）
  await action("createAccount", { ...S, account: "agent428@example.com",
    name: "客服428", role: "agent", password: "InitPass428!" });
  const agentTok = await loginAs("agent428@example.com", "InitPass428!");
  const agentList = await action("listTagUsage", { sessionToken: agentTok });
  const agentRename = await action("renameTag",
    { sessionToken: agentTok, fromTag: "贵宾428", toTag: "贵宾改428" });
  const agentDelete = await action("deleteTag",
    { sessionToken: agentTok, tag: "贵宾428" });
  check("普通客服查看/改名/删除标签均被拒",
    errOf(agentList).includes("只有管理员")
    && errOf(agentRename).includes("只有管理员")
    && errOf(agentDelete).includes("只有管理员")
    && (await convTags(c4)) === "贵宾428",
    JSON.stringify([agentList.body, agentRename.body, agentDelete.body]));

  // I：演示会话不计入用量、演示独有标签不可治理
  await action("loadDemo", S);
  const usageAfterDemo = await usageOf("退货处理中428");
  const demoConvs = (dataOf(await action("listConversations",
    { ...S, bucket: "all", includeDemo: true })).conversations ?? [])
    .filter((c) => c.isDemo && c.tags);
  const realTagKeys = new Set((dataOf(await action("listTagUsage", S)).items ?? [])
    .map((x) => x.tag.toLowerCase()));
  const demoOnlyTag = demoConvs.flatMap((c) => c.tags.split(/[,，、\s]+/))
    .find((t) => t && !realTagKeys.has(t.toLowerCase())
      && !t.startsWith("意图:"));
  check("载入演示后真实标签用量不被演示污染",
    usageAfterDemo?.conversations === 3, JSON.stringify(usageAfterDemo));
  if (demoOnlyTag) {
    const demoRename = await action("renameTag",
      { ...S, fromTag: demoOnlyTag, toTag: "演示改名428" });
    check("演示独有标签治理拒绝（不计入真实数据）",
      errOf(demoRename).includes("不存在"), JSON.stringify(demoRename.body));
  } else {
    check("演示独有标签治理拒绝（无演示独有标签样本，跳过实测）", true);
  }
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
