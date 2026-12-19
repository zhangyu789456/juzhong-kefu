/* v3.6.1 审计/UI/售卖回归：质检抽检规则引用完整
   （此前 saveQaSampleRule 只验非空：指定不存在的客服、
   同名规则多条、标签填「投诉,退款」/带空格全都保存
   成功——改前实测四条全落库，执行 matched=0 只回
   「没有新会话进入质检队列」，管理员以为在抽检、实际
   规则永远不命中）。登录页未动；微信/QQ/在线支付
   未配置不变。用 bun 运行。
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
check("版本 3.6.1 多处一致", CUR === "3.6.1"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.6<em>.1</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.6.1）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("抽检规则校验接线", actSrc.includes("qaAgentNameByKey")
  && actSrc.includes("qaRuleProblem")
  && appSrc.includes("规则名不可重复；指定客服须为团队成员"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v361-"));
const port = 36100 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000" },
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

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const first = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  let admin = first.sessionToken;
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: admin,
      currentPassword: "TestPass123!", newPassword: "AgentPass456!",
      confirmPassword: "AgentPass456!" });
    admin = dataOf(await action("login",
      { account: "admin", password: "AgentPass456!" })).sessionToken;
  }
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const dbExec = (sql, ...params) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    const out = db.query(sql).all(...params);
    db.close();
    return out;
  };
  const listRules = async () =>
    dataOf(await action("listQaSampleRules", S)).rules ?? [];
  const saveRule = (args) => action("saveQaSampleRule", { ...S, ...args });

  /* ---- A 幽灵客服/同名/分隔符标签保存拒绝 ---- */
  const ghost = await saveRule({ name: "幽灵客服361", type: "agent",
    agentName: "不存在的客服361" });
  check("指定不存在的客服拒绝并指明",
    !dataOf(ghost).id && errOf(ghost).includes("不存在的客服361")
      && errOf(ghost).includes("不存在"),
    JSON.stringify(ghost.body));
  const commaTag = await saveRule({ name: "逗号标签361", type: "tag",
    tag: "投诉,退款361" });
  check("逗号分隔多标签拒绝并指明改法",
    !dataOf(commaTag).id && errOf(commaTag).includes("只能填一个标签"),
    JSON.stringify(commaTag.body));
  const spaceTag = await saveRule({ name: "空格标签361", type: "tag",
    tag: "售后 投诉361" });
  check("带空格标签拒绝", !dataOf(spaceTag).id
    && errOf(spaceTag).includes("只能填一个标签"),
    JSON.stringify(spaceTag.body));
  const dunTag = await saveRule({ name: "顿号标签361", type: "tag",
    tag: "投诉、退款361" });
  check("顿号分隔多标签拒绝", !dataOf(dunTag).id
    && errOf(dunTag).includes("只能填一个标签"),
    JSON.stringify(dunTag.body));
  check("拒绝尝试未落库", (await listRules()).length === 0
    && dbExec("SELECT COUNT(*) AS c FROM qa_sample_rules")[0].c === 0);

  /* ---- B 真实客服归一与规则名唯一 ---- */
  const created = await action("createAccount", { ...S,
    account: "alice361@example.com", name: "Alice361",
    role: "agent", password: "AlicePass123!" });
  check("建客服 Alice361", dataOf(created).ok === true,
    JSON.stringify(created.body));
  const agentRule = dataOf(await saveRule({ name: "指定客服361",
    type: "agent", agentName: "alice361" }));
  check("异写法指定真实客服保存成功", agentRule.id > 0,
    JSON.stringify(agentRule));
  const storedAgent = (await listRules()).find((r) => r.id === agentRule.id);
  check("指定客服归一到现有写法落库",
    storedAgent?.agentName === "Alice361", JSON.stringify(storedAgent));
  const dupName = await saveRule({ name: "指定客服361",
    type: "random", ratio: 10 });
  check("同名规则新建拒绝", !dataOf(dupName).id
    && errOf(dupName).includes("已有名为「指定客服361」"),
    JSON.stringify(dupName.body));
  const dupVariant = await saveRule({ name: "指定客服３６１",
    type: "tag", tag: "投诉361" });
  check("全角异写法同名规则拒绝", !dataOf(dupVariant).id
    && errOf(dupVariant).includes("已有名为"),
    JSON.stringify(dupVariant.body));
  const tagRule = dataOf(await saveRule({ name: "指定标签361",
    type: "tag", tag: "投诉361" }));
  check("单个标签规则保存成功", tagRule.id > 0);
  const editDup = await saveRule({ id: tagRule.id, name: "指定客服361",
    type: "tag", tag: "投诉361" });
  check("编辑改成已有规则名拒绝", errOf(editDup).includes("已有名为"),
    JSON.stringify(editDup.body));
  const editGhost = await saveRule({ id: agentRule.id, name: "指定客服361",
    type: "agent", agentName: "打错字的客服361" });
  check("编辑换成幽灵客服拒绝", errOf(editGhost).includes("不存在"),
    JSON.stringify(editGhost.body));
  const editOk = await saveRule({ id: agentRule.id, name: "指定客服361",
    type: "agent", agentName: "ALICE361", enabled: true });
  check("编辑保持本名与真实客服（异写法）放行",
    dataOf(editOk).id === agentRule.id, JSON.stringify(editOk.body));

  /* ---- C 真实命中不回归 ---- */
  const visitor = dataOf(await action("visitorStart",
    { visitorName: "访客361", channel: "网站" }));
  check("访客建会话", visitor.id > 0, JSON.stringify(visitor));
  const tagged = await action("updateConversation", { ...S, id: visitor.id,
    tags: "投诉361" });
  check("会话打标签", dataOf(tagged).ok === true,
    JSON.stringify(tagged.body));
  /* Alice361 坐席离线不能被转接指派（接待口径），抽检夹具
     直接落接待人验证客服规则命中，不绕产品接待校验。 */
  dbExec("UPDATE conversations SET assignee = 'Alice361', status = 'active' WHERE id = ?",
    visitor.id);
  const runTag = dataOf(await action("runQaSampling",
    { ...S, ruleId: tagRule.id }));
  check("标签规则真实命中入队",
    runTag.matched === 1 && runTag.sampled.includes(visitor.id),
    JSON.stringify(runTag));
  const runAgent = dataOf(await action("runQaSampling",
    { ...S, ruleId: agentRule.id }));
  check("客服规则命中已入队会话计 skipped 不重复",
    runAgent.matched === 1 && runAgent.skipped === 1
      && runAgent.sampled.length === 0,
    JSON.stringify(runAgent));

  /* ---- D 存量无效规则执行明示与停用清理 ---- */
  const now = Date.now();
  dbExec(`INSERT INTO qa_sample_rules
      (name, type, ratio, agent_name, tag, enabled, created_by, created_at)
    VALUES (?, 'agent', 100, ?, '', 1, '存量361', ?)`,
    "存量幽灵361", "已离职客服361", now);
  dbExec(`INSERT INTO qa_sample_rules
      (name, type, ratio, agent_name, tag, enabled, created_by, created_at)
    VALUES (?, 'tag', 100, '', ?, 1, '存量361', ?)`,
    "存量分隔标签361", "投诉,退款361", now);
  const stockGhostId = dbExec(
    "SELECT id FROM qa_sample_rules WHERE name = '存量幽灵361'")[0].id;
  const runStock = await action("runQaSampling",
    { ...S, ruleId: stockGhostId });
  check("指定执行存量幽灵规则明确报错",
    errOf(runStock).includes("存量幽灵361")
      && errOf(runStock).includes("已离职客服361")
      && errOf(runStock).includes("无法执行"),
    JSON.stringify(runStock.body));
  const runAll = dataOf(await action("runQaSampling", S));
  check("全部执行跳过存量无效规则并在结果列明",
    runAll.message.includes("2 条启用规则无法执行已跳过")
      && runAll.message.includes("存量幽灵361")
      && runAll.message.includes("存量分隔标签361"),
    JSON.stringify(runAll));
  const disableStock = await saveRule({ id: stockGhostId,
    name: "存量幽灵361", type: "agent",
    agentName: "已离职客服361", enabled: false });
  check("存量无效规则停用保存不卡死",
    dataOf(disableStock).id === stockGhostId,
    JSON.stringify(disableStock.body));
  const reenableStock = await saveRule({ id: stockGhostId,
    name: "存量幽灵361", type: "agent",
    agentName: "已离职客服361", enabled: true });
  check("存量无效规则重新启用仍拒绝", errOf(reenableStock).includes("不存在"),
    JSON.stringify(reenableStock.body));
  const fixStock = await saveRule({ id: stockGhostId,
    name: "存量幽灵361", type: "agent",
    agentName: "alice361", enabled: true });
  check("存量规则改到真实客服可恢复启用",
    dataOf(fixStock).id === stockGhostId,
    JSON.stringify(fixStock.body));
  const fixedRow = (await listRules()).find((r) => r.id === stockGhostId);
  check("修复后客服归一且启用",
    fixedRow?.agentName === "Alice361" && fixedRow?.enabled === true,
    JSON.stringify(fixedRow));

  console.log(`\n结果：${pass} 通过，${fail} 失败`);
  if (fail) process.exitCode = 1;
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
