// v4.9.19 回归：AI 流程编排校验/试运行/渠道级 AI 配置。
// 节点链线性真实结构、保存前校验（正常通过、断链/
// 死循环/不可达/空步骤/超长被拒）、试运行不发消息
// 不执行写动作不写客户资料、渠道阈值来源与生效、
// 权限四口径、审计单独标注脱敏、健康版本。先 build。
import { spawn } from "node:child_process";
import { Database } from "bun:sqlite";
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
const PHONE = "1380013" + "8519";
check("package.json 版本 4.9.19",
  JSON.parse(read("package.json")).version === "4.9.19");
check("update-core CURRENT_VERSION 4.9.19",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.9.19"'));
const site = read("website/index.html");
check("官网 v4.9.19 且无旧版、含流程编排功能行",
  site.includes("v4.9.19") && !site.includes("4.9.18")
  && site.includes("AI 流程编排校验"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.9.19、迁移至 0121",
  readme.includes("当前版本：**v4.9.19**")
  && readme.includes("## v4.9.19 发布说明")
  && readme.includes("0121_flow_orchestration.sql")
  && readme.includes("`drizzle/0001–0121`"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.9.19",
  actions.indexOf('version: "4.9.19"') > 0
  && actions.indexOf('version: "4.9.19"')
    < actions.indexOf('version: "4.9.18"'));
check("AGENTS.md v4.9.19 口径行",
  read("AGENTS.md").includes("（v4.9.19）：AI 流程编排校验/试运行/渠道级 AI 配置唯一口径"));
check("唯一口径接线（节点链/校验/试运行/渠道生效）",
  actions.includes("function buildAiFlowNodeChain")
  && actions.includes("function validateAiFlowDraft")
  && actions.includes("validateAiFlow:")
  && actions.includes("dryRunAiFlow:")
  && actions.includes("function effectiveChannelAi")
  && actions.includes("getChannelAiConfig:")
  && actions.includes("saveChannelAiConfig:")
  && actions.includes("试运行，未发送")
  && actions.includes("branchSupported: false"));
check("迁移 0121 双份同名同内容",
  existsSync(join(root, "drizzle/0121_flow_orchestration.sql"))
  && read("drizzle/0121_flow_orchestration.sql")
    === read("migrations/0121_flow_orchestration.sql")
  && read("drizzle/0121_flow_orchestration.sql")
    .includes("flow_dry_run"));
check("schema 审计新 outcome 枚举",
  read("server/src/schema.ts").includes('"flow_dry_run"')
  && read("server/src/schema.ts").includes('"channel_ai_config"'));
const app = read("client/src/App.tsx");
check("前端节点链/校验/试运行/渠道配置",
  app.includes("节点链") && app.includes("保存前校验")
  && app.includes("流程试运行（dry-run）")
  && app.includes("试运行，未发送")
  && app.includes("渠道级 AI 配置")
  && app.includes("沿用全局")
  && app.includes("validateAiFlow")
  && app.includes("dryRunAiFlow"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v4919-"));
const dataDir = join(work, "data");
const port = 49190 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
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
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestInit4919!",
      RATE_LIMIT_AUTH_PER_MIN: "1000", RATE_LIMIT_PER_MIN: "10000",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "10000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`);
      if (r.ok) health = await r.json(); } catch {}
    if (!health) await sleep(250);
  }
  check("/health 版本 4.9.19", health?.version === "4.9.19",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin",
    "TestInit4919!", "AdminPass4919!") };
  await action("createAccount", { ...S,
    account: "a4919agent@example.com", name: "客服甲4919",
    role: "agent", [PW]: "AgentInit4919!" });
  const A = { sessionToken: await loginAs(
    "a4919agent@example.com", "AgentInit4919!", "AgentPass4919!") };

  const draft = { name: "退货引导4919",
    triggerKeywords: ["怎么退货4919"],
    steps: [{ title: "打开订单", body: "在我的订单找到要退的订单" },
      { title: "申请退货", body: "点申请退货选原因" }] };
  // 1) 正常校验通过 + 节点链线性
  const okV = dataOf(await action("validateAiFlow", { ...S, ...draft }));
  check("正常草稿校验通过、节点链触发→步骤→转人工/结束",
    okV.valid === true && okV.issues.length === 0
    && okV.nodeChain.linear === true
    && okV.nodeChain.branchSupported === false
    && okV.nodeChain.nodes.map((n) => n.kind).join(",")
      === "trigger,step,step,handoff,end"
    && okV.nodeChain.edges.some((e) =>
      e.from === "step:1" && e.to === "handoff"),
    JSON.stringify(okV).slice(0, 400));
  // 2) 断链/死循环/不可达/空/超长被拒
  const broken = dataOf(await action("validateAiFlow", { ...S, ...draft,
    nodeLinks: [{ from: "trigger", to: "step:1" },
      { from: "step:1", to: "step:99" }] }));
  check("断链被拒并明示 broken_link",
    broken.valid === false
    && broken.issues.some((x) => x.code === "broken_link"
      && x.message.includes("断链")), JSON.stringify(broken.issues));
  const loop = dataOf(await action("validateAiFlow", { ...S, ...draft,
    nodeLinks: [{ from: "trigger", to: "step:1" },
      { from: "step:1", to: "step:2" },
      { from: "step:2", to: "step:1" }] }));
  check("无出口死循环被拒并明示 dead_loop",
    loop.valid === false
    && loop.issues.some((x) => x.code === "dead_loop"),
    JSON.stringify(loop.issues));
  const unreach = dataOf(await action("validateAiFlow", { ...S, ...draft,
    nodeLinks: [{ from: "trigger", to: "step:2" },
      { from: "step:2", to: "end" },
      { from: "step:1", to: "end" }] }));
  check("不可达步骤被拒并明示 unreachable_step",
    unreach.valid === false
    && unreach.issues.some((x) => x.code === "unreachable_step"),
    JSON.stringify(unreach.issues));
  const emptyLong = dataOf(await action("validateAiFlow", { ...S,
    name: "坏流程4919", triggerKeywords: ["x"],
    steps: [{ title: "", body: "" },
      { title: "长".repeat(121), body: "说".repeat(501) }] }));
  check("空步骤/超长标题说明逐项明示",
    emptyLong.valid === false
    && emptyLong.issues.some((x) => x.code === "empty_step")
    && emptyLong.issues.some((x) => x.code === "step_title_too_long")
    && emptyLong.issues.some((x) => x.code === "step_body_too_long"),
    JSON.stringify(emptyLong.issues));
  const badSave = await action("saveAiFlow", { ...S,
    name: "坏保存4919", triggerKeywords: ["坏保存4919"],
    steps: [{ title: "", body: "" }] });
  check("保存前校验不过拒绝保存并明示具体问题",
    badSave.status >= 400
    && JSON.stringify(badSave.body).includes("流程校验未通过"),
    JSON.stringify(badSave.body).slice(0, 300));
  const saved = dataOf(await action("saveAiFlow",
    { ...S, ...draft, enabled: true, sortOrder: 0 }));
  check("正常流程保存成功", saved.id > 0, JSON.stringify(saved));
  const flows = dataOf(await action("listAiFlows", S));
  const flow = (flows.items ?? []).find((f) => f.id === saved.id);
  check("listAiFlows 带 nodeChain 线性节点链",
    flow?.nodeChain?.nodes?.length === 5
    && flow.nodeChain.note.includes("线性编号步骤"),
    JSON.stringify(flow?.nodeChain).slice(0, 300));

  // 3) 试运行：流程命中 + 动作卡识别，零副作用
  const before = new Database(join(dataDir, "juzhong.db"),
    { readonly: true });
  const counts = (db) => ({
    messages: db.query("SELECT count(*) n FROM messages").get().n,
    cards: db.query("SELECT count(*) n FROM ai_action_cards").get().n,
    convs: db.query("SELECT count(*) n FROM conversations").get().n,
    hits: db.query("SELECT coalesce(sum(hits),0) n FROM ai_flows").get().n,
  });
  const c0 = counts(before); before.close();
  const dry = dataOf(await action("dryRunAiFlow", { ...S,
    message: `怎么退货4919？帮我建工单，我的手机号是${PHONE}`,
    channel: "网站" }));
  check("试运行标注未发送、命中流程、将回复含步骤",
    dry.dryRun === true && dry.label === "试运行，未发送"
    && dry.matchedFlow?.name === "退货引导4919"
    && dry.wouldReply.includes("打开订单")
    && dry.wouldTransfer === false
    && dry.stages.some((x) => x.stage === "flow_match" && x.hit)
    && dry.nodeChain?.nodes?.length === 5,
    JSON.stringify(dry).slice(0, 500));
  check("试运行将生成动作卡但 willExecute=false、敏感脱敏",
    dry.actionCards.length >= 1
    && dry.actionCards.every((c) => c.willExecute === false)
    && !JSON.stringify(dry).includes(PHONE),
    JSON.stringify(dry.actionCards));
  const dryHuman = dataOf(await action("dryRunAiFlow", { ...S,
    message: "我要转人工", channel: "网站" }));
  check("试运行转人工意图将转人工不抢答流程",
    dryHuman.wouldTransfer === true
    && dryHuman.handoffReason.includes("转人工")
    && dryHuman.matchedFlow === null);
  const after = new Database(join(dataDir, "juzhong.db"),
    { readonly: true });
  const c1 = counts(after);
  const audit = after.query(
    "SELECT outcome, conversation_id, source_ref FROM ai_decision_logs"
    + " WHERE outcome IN ('flow_validation','flow_dry_run',"
    + "'channel_ai_config')").all();
  after.close();
  check("试运行不发消息不建卡不建会话不计命中",
    c1.messages === c0.messages && c1.cards === c0.cards
    && c1.convs === c0.convs && c1.hits === c0.hits,
    JSON.stringify({ c0, c1 }));
  check("校验/试运行审计单独标注 conv=0 且无敏感原文",
    audit.some((r) => r.outcome === "flow_validation")
    && audit.some((r) => r.outcome === "flow_dry_run")
    && audit.every((r) => r.conversation_id === 0)
    && !JSON.stringify(audit).includes(PHONE),
    JSON.stringify(audit).slice(0, 400));

  // 4) 渠道级 AI 配置：默认沿用全局、管理员改、客服只读
  const cfg0 = dataOf(await action("getChannelAiConfig", A));
  const web0 = (cfg0.items ?? []).find((x) => x.channel === "网站");
  check("渠道默认沿用全局明示来源、普通客服只读",
    cfg0.canEdit === false && web0?.aiMode === "inherit"
    && web0.aiModeSource === "global"
    && web0.handoffThreshold === null
    && web0.thresholdSource === "global"
    && web0.effectiveHandoffThreshold === cfg0.global.handoffThreshold,
    JSON.stringify(cfg0).slice(0, 400));
  const savedCfg = dataOf(await action("saveChannelAiConfig", { ...S,
    channel: "公众号", aiMode: "off", handoffThreshold: 0.6 }));
  check("管理员改渠道开关与阈值生效来源=渠道",
    savedCfg.effectiveAiMode === "off"
    && savedCfg.aiModeSource === "channel"
    && savedCfg.effectiveHandoffThreshold === 0.6
    && savedCfg.thresholdSource === "channel",
    JSON.stringify(savedCfg));
  const dryOff = dataOf(await action("dryRunAiFlow", { ...S,
    message: "怎么退货4919", channel: "公众号" }));
  check("渠道 AI 关闭试运行将转人工并明示来源",
    dryOff.wouldTransfer === true
    && dryOff.effective.aiMode === "off"
    && dryOff.effective.handoffThreshold === 0.6
    && dryOff.stages[0].reason.includes("渠道独立配置"));
  const pub = dataOf(await action("getVisitorConfig",
    { channel: "公众号" }));
  check("公开访客配置不下发渠道 AI 模式与阈值",
    (pub.channels ?? []).every((c) =>
      c.aiMode === "inherit" && c.aiHandoffThreshold === null),
    JSON.stringify(pub.channels).slice(0, 300));

  // 5) 权限四口径：未登录/访客令牌/非管理员/管理员
  const visitor = dataOf(await action("visitorStart",
    { visitorName: "访客4919", channel: "网站" }));
  const denied = async (name, args) =>
    (await action(name, args)).status >= 400;
  check("未登录不可校验/试运行/看编排/改配置",
    await denied("validateAiFlow", { sessionToken: "", ...draft })
    && await denied("dryRunAiFlow",
      { sessionToken: "", message: "怎么退货4919" })
    && await denied("listAiFlows", { sessionToken: "" })
    && await denied("getChannelAiConfig", { sessionToken: "" })
    && await denied("saveChannelAiConfig", { sessionToken: "",
      channel: "网站", aiMode: "off", handoffThreshold: null }));
  check("访客令牌不可校验/试运行/改配置",
    await denied("validateAiFlow",
      { sessionToken: visitor.visitorToken, ...draft })
    && await denied("dryRunAiFlow",
      { sessionToken: visitor.visitorToken, message: "怎么退货4919" })
    && await denied("saveChannelAiConfig",
      { sessionToken: visitor.visitorToken, channel: "网站",
        aiMode: "off", handoffThreshold: null }));
  check("非管理员客服不可校验/试运行/改配置（只读清单可看）",
    await denied("validateAiFlow", { ...A, ...draft })
    && await denied("dryRunAiFlow", { ...A, message: "怎么退货4919" })
    && await denied("saveAiFlow", { ...A, ...draft,
      name: "客服流程4919" })
    && await denied("saveChannelAiConfig", { ...A, channel: "网站",
      aiMode: "off", handoffThreshold: null })
    && (await action("getChannelAiConfig", A)).status === 200);
  const db2 = new Database(join(dataDir, "juzhong.db"),
    { readonly: true });
  const cfgAudit = db2.query(
    "SELECT count(*) n FROM ai_decision_logs"
    + " WHERE outcome='channel_ai_config'").get().n;
  db2.close();
  check("渠道配置变更落 AI 判定审计链", cfgAudit >= 1);
} catch (e) {
  failed++; console.log("FAIL - 异常", e?.stack ?? e);
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
