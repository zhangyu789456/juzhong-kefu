/* v3.9.4 审计/UI/售卖回归：未匹配问题不能加为已停用条目的
   问法假报已解决（改前实测：把未匹配问题加为已停用旧政策
   条目的别名回 resolved，访客再问同一问题仍转人工、未匹配
   问题重开 count 1→2。现加问法前判启用状态，已停用明确
   拒绝且不落记录、不自动启用；启用后加问法同问命中，
   新建 FAQ/忽略找回原路径不变。）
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
check("版本 3.9.4 多处一致", CUR === "3.9.4"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.9<em>.4</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.9.4）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("服务端加问法先判启用状态", actSrc.includes("target.enabled !== 1")
  && actSrc.includes("加为问法后 AI 也不会命中，不能标记已解决"));
check("前端下拉停用条目禁用明示",
  appSrc.includes("已停用，启用后才能加问法")
  && appSrc.includes("disabled={!k.enabled}"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v394-"));
const dataDir = join(work, "data");
const port = 39400 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], {
  cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
    INITIAL_ADMIN_PASSWORD: "TestPass123!",
    RATE_LIMIT_AUTH_PER_MIN: "1000",
    LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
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
const errOf = (res) => String(res.body?.error?.message ?? res.body?.error ?? "");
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

try {
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const login = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: "TestPass123!", newPassword: "AdminPass456!",
      confirmPassword: "AdminPass456!" });
  }
  const admin = login.sessionToken;
  check("管理员登录", Boolean(admin));

  const ask = async (name, body) => {
    const v = dataOf(await action("visitorStart", { visitorName: name }));
    const sent = await action("visitorSend",
      { conversationId: v.id, visitorToken: v.visitorToken, body });
    return { convId: v.id, status: dataOf(sent).status, sent };
  };
  const unmatchedItem = async (needle, status = "pending") =>
    (dataOf(await action("listUnmatchedQuestions",
      { sessionToken: admin, status })).items ?? [])
      .find((x) => x.question.includes(needle));
  const kbItem = async (id) =>
    (dataOf(await action("listKnowledge", { sessionToken: admin })).items ?? [])
      .find((k) => k.id === id);

  /* A：已停用条目加问法（改前缺陷路径） */
  const disabledKb = dataOf(await action("saveKnowledge",
    { sessionToken: admin, question: "旧版退货说明394",
      answer: "旧政策答案394", category: "售后", enabled: false }));
  const a1 = await ask("访客甲394", "退货要自己出运费吗394");
  check("停用条目不命中、转人工", a1.status === "waiting",
    JSON.stringify(a1.sent.body));
  const itemA = await unmatchedItem("退货要自己出运费吗394");
  check("未匹配问题已记录待处理", itemA?.status === "pending"
    && itemA?.count === 1, JSON.stringify(itemA));
  const aliasDisabled = await action("resolveUnmatchedQuestion",
    { sessionToken: admin, id: itemA.id, mode: "alias",
      knowledgeId: disabledKb.id });
  check("加为停用条目问法被拒绝（改前回 resolved）",
    aliasDisabled.status !== 200
    && errOf(aliasDisabled).includes("已停用")
    && errOf(aliasDisabled).includes("不会命中"),
    JSON.stringify(aliasDisabled.body));
  const itemAAfter = await unmatchedItem("退货要自己出运费吗394");
  const kbAAfter = await kbItem(disabledKb.id);
  check("拒绝后未匹配仍待处理、别名未落、条目未被自动启用",
    itemAAfter?.status === "pending" && itemAAfter?.count === 1
    && !(kbAAfter?.aliases ?? []).includes("退货要自己出运费吗394")
    && kbAAfter?.enabled === false,
    JSON.stringify([itemAAfter, kbAAfter]));

  /* 启用该条目后再加问法：原路径恢复，同问命中 */
  await action("saveKnowledge", { sessionToken: admin, id: disabledKb.id,
    question: "旧版退货说明394", answer: "退货运费由商家承担394",
    category: "售后", enabled: true });
  const aliasEnabled = await action("resolveUnmatchedQuestion",
    { sessionToken: admin, id: itemA.id, mode: "alias",
      knowledgeId: disabledKb.id });
  check("启用后加问法成功已解决",
    aliasEnabled.status === 200
    && dataOf(aliasEnabled).status === "resolved",
    JSON.stringify(aliasEnabled.body));
  const a2 = await ask("访客乙394", "退货要自己出运费吗394");
  check("启用加问法后同问 AI 命中不转人工", a2.status === "bot",
    JSON.stringify(a2.sent.body));
  check("命中后已解决不重开",
    Boolean(await unmatchedItem("退货要自己出运费吗394", "resolved"))
    && !(await unmatchedItem("退货要自己出运费吗394", "pending")));

  /* B：问法已在停用条目中的存量情形，同样不假报已处理 */
  const disabledWithAlias = dataOf(await action("saveKnowledge",
    { sessionToken: admin, question: "旧版发票说明",
      answer: "旧发票答案", category: "发票", enabled: false,
      aliases: ["发票抬头能改几次"] }));
  const b1 = await ask("访客丙394", "发票抬头能改几次");
  check("存量别名在停用条目仍不命中", b1.status === "waiting",
    JSON.stringify(b1.sent.body));
  const itemB = await unmatchedItem("发票抬头能改几次");
  const aliasAlready = await action("resolveUnmatchedQuestion",
    { sessionToken: admin, id: itemB.id, mode: "alias",
      knowledgeId: disabledWithAlias.id });
  check("问法已在停用条目也拒绝假报已处理",
    aliasAlready.status !== 200 && errOf(aliasAlready).includes("已停用")
    && (await unmatchedItem("发票抬头能改几次"))?.status === "pending",
    JSON.stringify(aliasAlready.body));

  /* C：启用中条目加问法对照（原路径不回退） */
  const c1 = await ask("访客丁394", "会员积分过期规则");
  check("对照问题先转人工", c1.status === "waiting",
    JSON.stringify(c1.sent.body));
  const itemC = await unmatchedItem("会员积分过期规则");
  const enabledKb = dataOf(await action("saveKnowledge",
    { sessionToken: admin, question: "积分说明",
      answer: "积分次年年底过期", category: "会员", enabled: true }));
  const aliasOk = await action("resolveUnmatchedQuestion",
    { sessionToken: admin, id: itemC.id, mode: "alias",
      knowledgeId: enabledKb.id });
  const c2 = await ask("访客戊394", "会员积分过期规则");
  check("启用条目加问法成功且同问命中（对照）",
    aliasOk.status === 200 && dataOf(aliasOk).status === "resolved"
    && c2.status === "bot",
    JSON.stringify([aliasOk.body, c2.sent.body]));

  /* D：新建 FAQ 对照（原路径不回退） */
  const d1 = await ask("访客己394", "门店自提要带什么");
  const itemD = await unmatchedItem("门店自提要带什么");
  const created = await action("resolveUnmatchedQuestion",
    { sessionToken: admin, id: itemD.id, mode: "create",
      answer: "带订单号和身份证", category: "门店" });
  const d2 = await ask("访客庚394", "门店自提要带什么");
  check("新建 FAQ 成功且同问命中（对照）",
    d1.status === "waiting" && created.status === 200
    && dataOf(created).status === "resolved" && d2.status === "bot",
    JSON.stringify([created.body, d2.sent.body]));

  /* E：忽略/找回对照（原路径不回退） */
  await ask("访客辛394", "海外仓发货范围");
  const itemE = await unmatchedItem("海外仓发货范围");
  const ignored = await action("resolveUnmatchedQuestion",
    { sessionToken: admin, id: itemE.id, mode: "ignore" });
  const restored = await action("resolveUnmatchedQuestion",
    { sessionToken: admin, id: itemE.id, mode: "restore" });
  check("忽略与找回待处理不变（对照）",
    dataOf(ignored).status === "ignored"
    && dataOf(restored).status === "pending",
    JSON.stringify([ignored.body, restored.body]));
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`\ntest-v394: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
