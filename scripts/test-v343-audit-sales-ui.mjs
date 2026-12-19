/* v3.4.3 审计/UI/售卖回归：触发器接待绕过与自动化引用完整
   （此前账号到期/坐席已满触发器指派仍变接待中、打标合并超
   200 字落库；技能组可加幽灵成员挡真客服接手、渠道分配组
   填幽灵组保存假成功回退全员、访客指定组异写法/幽灵组原样
   写进会话；触发器规则/AI 流程同名并存、指派异写法落库、
   流程触发词大小写重复）。登录页未动；微信/QQ/在线支付
   未配置不变。用 bun 运行。 */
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
check("版本 3.4.3 多处一致", CUR === "3.4.3"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.4<em>.3</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.4.3）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("触发器拦截/引用校验接线",
  actSrc.includes("validateTriggerRuleInput")
  && actSrc.includes("canonicalRoutingGroup")
  && actSrc.includes("触发器追加后标签总长度超过 200 字")
  && appSrc.includes("分配技能组（须已建组"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v343-"));
const port = 34300 + Math.floor(Math.random() * 90);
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
const convOf = async (S, id) =>
  dataOf(await action("getConversation", { ...S, id })).conversation ?? {};
const logsOf = async (S, conversationId) =>
  dataOf(await action("listTriggerLogs", { ...S, conversationId })).items ?? [];

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  const mk = await action("createAccount", { ...S,
    account: "alice343@example.com", name: "Alice343",
    role: "agent", password: "InitPass456!" });
  check("建成员 Alice343", dataOf(mk).ok === true, errOf(mk));
  const aliceToken = await loginAs("alice343@example.com", "InitPass456!");
  check("Alice 登录上线", Boolean(aliceToken));

  /* 技能组幽灵成员拒绝、异写法归一 */
  const grp = dataOf(await action("createSkillGroup",
    { ...S, name: "Sales343", questionTypes: "售前" }));
  const groupId = grp.item?.id;
  check("建技能组 Sales343", groupId > 0, JSON.stringify(grp));
  const ghostMember = await action("addGroupMember",
    { ...S, groupId, agentName: "幽灵客服343" });
  const groups1 = dataOf(await action("listSkillGroups", S)).items ?? [];
  check("幽灵成员加入技能组拒绝且未入组",
    errOf(ghostMember).includes("不存在")
    && !(groups1.find((g) => g.id === groupId)?.members ?? [])
      .includes("幽灵客服343"),
    JSON.stringify(ghostMember.body));
  const addAlice = dataOf(await action("addGroupMember",
    { ...S, groupId, agentName: "alice343" }));
  check("异写法成员归一现有写法入组",
    (addAlice.item?.members ?? []).includes("Alice343"),
    JSON.stringify(addAlice));
  const dupMember = await action("addGroupMember",
    { ...S, groupId, agentName: "ＡＬＩＣＥ343" });
  check("全角异写法重复入组拒绝", errOf(dupMember).includes("已在"),
    JSON.stringify(dupMember.body));

  /* 触发器规则：指派归一落库、同名拒绝、改自身放行 */
  const rule = dataOf(await action("createTriggerRule", { ...S,
    name: "派单343", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["派单343"] }],
    actions: [
      { type: "assign_agent", agent: "alice343" },
      { type: "assign_group", group: "sales343" },
    ],
  }));
  const rules1 = dataOf(await action("listTriggerRules", S)).items ?? [];
  const ruleRow = rules1.find((r) => r.id === rule.id);
  check("触发器指派客服/技能组归一落库",
    rule.id > 0
    && ruleRow?.actions?.[0]?.agent === "Alice343"
    && ruleRow?.actions?.[1]?.group === "Sales343",
    JSON.stringify(ruleRow));
  const dupRule = await action("createTriggerRule", { ...S,
    name: "派单343", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["别的343"] }],
    actions: [{ type: "set_priority", priority: "高" }],
  });
  check("同名触发器规则保存拒绝", errOf(dupRule).includes("已有名为"),
    JSON.stringify(dupRule.body));
  const rule2 = dataOf(await action("createTriggerRule", { ...S,
    name: "长标签343规则", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["长标签343"] }],
    actions: [{ type: "add_tags", tags: ["b".repeat(20), "B".repeat(20)] }],
  }));
  const rules2 = dataOf(await action("listTriggerRules", S)).items ?? [];
  check("触发器标签保存身份去重",
    (rules2.find((r) => r.id === rule2.id)?.actions?.[0]?.tags ?? []).length === 1,
    JSON.stringify(rules2.find((r) => r.id === rule2.id)));
  const renameDup = await action("updateTriggerRule", { ...S,
    id: rule2.id, name: "派单343", enabled: true, matchMode: "all",
    events: ["message_received"],
    conditions: [{ type: "keyword", keywords: ["长标签343"] }],
    actions: [{ type: "add_tags", tags: ["b".repeat(20)] }],
  });
  check("规则改成他规则同名拒绝", errOf(renameDup).includes("已有名为"),
    JSON.stringify(renameDup.body));

  /* AI 引导流程：同名拒绝、触发词身份去重、改自身放行 */
  const flow = dataOf(await action("saveAiFlow", { ...S,
    name: "Flow343",
    triggerKeywords: ["退货343", "退货343", "ＴＵＩＨＵＯ343", "tuihuo343"],
    steps: [{ title: "第一步", body: "打开订单" }], enabled: true,
  }));
  const flows1 = dataOf(await action("listAiFlows", S)).items ?? [];
  check("流程触发词身份去重落库",
    flow.id > 0
    && (flows1.find((f) => f.id === flow.id)?.triggerKeywords ?? []).length === 2,
    JSON.stringify(flows1));
  const dupFlow = await action("saveAiFlow", { ...S,
    name: "flow343", triggerKeywords: ["别的343"],
    steps: [{ title: "步", body: "说明" }], enabled: true,
  });
  check("同名 AI 引导流程保存拒绝", errOf(dupFlow).includes("已有名为"),
    JSON.stringify(dupFlow.body));
  const flowSelf = await action("saveAiFlow", { ...S, id: flow.id,
    name: "Flow343", triggerKeywords: ["退货343"],
    steps: [{ title: "第一步", body: "打开订单" }], enabled: true,
  });
  check("流程改自身同名放行", dataOf(flowSelf).id === flow.id,
    JSON.stringify(flowSelf.body));

  /* 渠道分配组：幽灵拒绝不变、异写法归一 */
  const settings0 = dataOf(await action("getSettings", S)).settings;
  const origStatus = settings0.accountStatus;
  const ghostChannel = await action("saveSettings", { ...S, settings: {
    ...settings0,
    channels: settings0.channels.map((c) => c.name === "网站"
      ? { ...c, assignGroup: "幽灵组343" } : c),
  } });
  const settingsAfterGhost = dataOf(await action("getSettings", S)).settings;
  check("渠道分配幽灵组保存拒绝且设置不变",
    errOf(ghostChannel).includes("不存在")
    && settingsAfterGhost.channels.find((c) => c.name === "网站")
      ?.assignGroup === "",
    JSON.stringify(ghostChannel.body));
  const okChannel = await action("saveSettings", { ...S, settings: {
    ...settingsAfterGhost,
    channels: settingsAfterGhost.channels.map((c) => c.name === "网站"
      ? { ...c, assignGroup: "sales343" } : c),
  } });
  const settings1 = dataOf(await action("getSettings", S)).settings;
  check("渠道分配组异写法归一保存",
    dataOf(okChannel).ok === true
    && settings1.channels.find((c) => c.name === "网站")
      ?.assignGroup === "Sales343",
    JSON.stringify([okChannel.body, settings1.channels]));

  /* 访客指定组：渠道组生效、幽灵组不写、异写法归一、坐席组标签认 */
  const vsChannel = dataOf(await action("visitorStart",
    { visitorName: "访客343渠道" }));
  check("渠道分配组写进新会话（归一写法）",
    (await convOf(S, vsChannel.id)).routingGroup === "Sales343",
    JSON.stringify(await convOf(S, vsChannel.id)));
  const vsGhost = dataOf(await action("visitorStart",
    { visitorName: "访客343幽灵", routingGroup: "幽灵组343" }));
  check("访客指定幽灵组不写进会话不假装指定",
    Boolean(vsGhost.id)
    && (await convOf(S, vsGhost.id)).routingGroup === "",
    JSON.stringify(await convOf(S, vsGhost.id)));
  const vsSeatLabel = dataOf(await action("visitorStart",
    { visitorName: "访客343坐席组", routingGroup: "售后组" }));
  check("访客指定坐席所属组标签照常生效",
    (await convOf(S, vsSeatLabel.id)).routingGroup === "售后组",
    JSON.stringify(await convOf(S, vsSeatLabel.id)));

  /* 触发器正常指派 */
  const vs1 = dataOf(await action("visitorStart", { visitorName: "访客343甲" }));
  await action("visitorSend", { conversationId: vs1.id,
    visitorToken: vs1.visitorToken, body: "请派单343处理" });
  const conv1 = await convOf(S, vs1.id);
  check("触发器正常指派变接待中",
    conv1.status === "active" && conv1.assignee === "Alice343",
    JSON.stringify(conv1));

  /* 账号到期：触发器新接待被拦、已接待同人续聊不拦 */
  const settings2 = dataOf(await action("getSettings", S)).settings;
  settings2.accountStatus = "expired";
  await action("saveSettings", { ...S, settings: settings2 });
  const vs2 = dataOf(await action("visitorStart", { visitorName: "访客343乙" }));
  await action("visitorSend", { conversationId: vs2.id,
    visitorToken: vs2.visitorToken, body: "请派单343处理" });
  const conv2 = await convOf(S, vs2.id);
  const logs2 = await logsOf(S, vs2.id);
  check("到期后触发器指派被拦且会话未变接待中",
    conv2.status !== "active" && !conv2.assignee
    && logs2.some((l) => JSON.stringify(l.actions).includes("账号已到期")),
    JSON.stringify([conv2.status, conv2.assignee, logs2]));
  await action("visitorSend", { conversationId: vs1.id,
    visitorToken: vs1.visitorToken, body: "再派单343确认" });
  const conv1b = await convOf(S, vs1.id);
  check("到期后已接待同人触发器续聊不拦",
    conv1b.status === "active" && conv1b.assignee === "Alice343",
    JSON.stringify(conv1b));

  /* 坐席已满同口径 */
  const settings3 = dataOf(await action("getSettings", S)).settings;
  settings3.accountStatus = "seatsFull";
  await action("saveSettings", { ...S, settings: settings3 });
  const vs3 = dataOf(await action("visitorStart", { visitorName: "访客343丙" }));
  await action("visitorSend", { conversationId: vs3.id,
    visitorToken: vs3.visitorToken, body: "请派单343处理" });
  const conv3 = await convOf(S, vs3.id);
  check("坐席已满触发器指派被拦",
    conv3.status !== "active" && !conv3.assignee,
    JSON.stringify([conv3.status, conv3.assignee]));

  /* 恢复状态后打标超限拒绝不落库 */
  const settings4 = dataOf(await action("getSettings", S)).settings;
  settings4.accountStatus = origStatus;
  await action("saveSettings", { ...S, settings: settings4 });
  const vs4 = dataOf(await action("visitorStart", { visitorName: "访客343丁" }));
  await action("updateConversation", { ...S, id: vs4.id,
    tags: "a".repeat(190) });
  await action("visitorSend", { conversationId: vs4.id,
    visitorToken: vs4.visitorToken, body: "长标签343测试" });
  const conv4 = await convOf(S, vs4.id);
  const logs4 = await logsOf(S, vs4.id);
  check("触发器打标合并超限拒绝且标签不变",
    (conv4.tags ?? "").length === 190
    && logs4.some((l) => JSON.stringify(l.actions).includes("超过 200 字")),
    JSON.stringify([conv4.tags?.length, logs4]));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.4.3 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
