/* v3.8.0 审计/UI/售卖回归：转接目标组与人一致、不能转回当前接待客服
   （改前实测：直调 transferConversation 同时指定售后组与
   组外客服照样建待接手记录，会话 routingGroup 写售后组、
   组外客服接手成功，组内成员反因已指定他人接不了；
   甲接待中转回甲、管理员把甲的会话转回甲也全部成功，
   接待中会话被清回等待挂 pending 空转。现组+人须组内
   成员（成员表∪坐席所属组），目标是当前接待客服一律
   拒绝且不建记录不改会话；只转组进公共池、只指定
   客服、管理员把他人会话转给自己接手原路径不变。）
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
check("版本 3.8.0 多处一致", CUR === "3.8.0"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.8<em>.0</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.8.0）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("转接目标校验接线（服务端组内成员+转回原接待拒绝、面板候选过滤明示）",
  actSrc.includes("不在技能组")
  && actSrc.includes("不能再转接给同一位客服")
  && appSrc.includes("同时选组与客服时只能选组内客服；不能转回当前接待客服")
  && appSrc.includes("identityKey(a.name) !== identityKey(conv.assignee)"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v380-"));
const port = 38000 + Math.floor(Math.random() * 40);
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
  const transfersOf = async (id) =>
    dataOf(await action("listTransfers", { ...S, conversationId: id })).items ?? [];

  for (const [acc, name] of [["a380@example.com", "甲380"],
      ["b380@example.com", "乙380"],
      ["c380@example.com", "丙380"],
      ["d380@example.com", "丁380"]]) {
    await action("createAccount", { ...S, account: acc, name,
      role: "agent", password: "InitPass456!" });
  }
  /* 先把默认坐席置离线再登录四位客服，避免在线坐席满 5
     人时丁登录被坐席上限拦下（与本轮口径无关）。 */
  const settings = dataOf(await action("getSettings", S)).settings;
  const online = ["甲380", "乙380", "丙380", "丁380"];
  settings.agents = settings.agents.map((a) => ({
    ...a, capacity: 20,
    presence: online.includes(a.name) ? "online"
      : a.name === "我" ? "busy" : "offline",
    online: online.includes(a.name),
    group: a.name === "丙380" ? "售后组380" : a.group,
  }));
  const savedSettings = await action("saveSettings", { ...S, settings });
  check("坐席设置保存（丙属售后组380）", savedSettings.status === 200,
    errOf(savedSettings));
  const A = { sessionToken: await loginAs("a380@example.com", "InitPass456!") };
  const B = { sessionToken: await loginAs("b380@example.com", "InitPass456!") };
  const C = { sessionToken: await loginAs("c380@example.com", "InitPass456!") };
  const D = { sessionToken: await loginAs("d380@example.com", "InitPass456!") };
  check("甲/乙/丙/丁登录",
    Boolean(A.sessionToken && B.sessionToken && C.sessionToken && D.sessionToken));
  const group = dataOf(await action("createSkillGroup",
    { ...S, name: "售后组380", questionTypes: "退款" })).item;
  const added = await action("addGroupMember",
    { ...S, groupId: group?.id, agentName: "丁380" });
  check("售后组380建成（丙坐席所属组+丁成员表）",
    Boolean(group?.id) && added.status === 200,
    JSON.stringify([group, added.body]));

  const startActive = async (visitorName) => {
    const vs = dataOf(await action("visitorStart", { visitorName }));
    await action("updateConversation",
      { ...S, id: vs.id, status: "active", assignee: "甲380" });
    return vs.id;
  };
  const transfer = (who, conversationId, extra) => action("transferConversation",
    { ...who, conversationId, reason: "转接380", summary: "诉求380", ...extra });

  /* A 组+组外客服：拒绝，不建记录、会话仍甲接待、routingGroup 不变 */
  const id1 = await startActive("访客380甲");
  const badGroupAgent = await transfer(A, id1,
    { toGroup: "售后组380", toAgent: "乙380" });
  const conv1 = await convOf(id1);
  check("组+组外客服被拒且不落库（改前建 pending 且组外可接手）",
    errOf(badGroupAgent).includes("不在技能组「售后组380」内")
    && conv1.status === "active" && conv1.assignee === "甲380"
    && conv1.routingGroup !== "售后组380"
    && (await transfersOf(id1)).length === 0,
    JSON.stringify([badGroupAgent.body, conv1.status, conv1.assignee, conv1.routingGroup]));

  /* B 组+组内客服（丙坐席所属组）：原路径不变，可接手 */
  const okSeatMember = await transfer(A, id1,
    { toGroup: "售后组380", toAgent: "丙380" });
  const accSeat = await action("acceptTransfer",
    { ...C, recordId: dataOf(okSeatMember).record?.id });
  check("组+坐席所属组成员可转接接手",
    dataOf(okSeatMember).record?.toAgent === "丙380"
    && dataOf(accSeat).record?.status === "accepted"
    && (await convOf(id1)).assignee === "丙380",
    JSON.stringify([okSeatMember.body, accSeat.body]));

  /* C 组+成员表成员（丁）：原路径不变 */
  const id2 = await startActive("访客380乙");
  const okTableMember = await transfer(A, id2,
    { toGroup: "售后组380", toAgent: "丁380" });
  const accTable = await action("acceptTransfer",
    { ...D, recordId: dataOf(okTableMember).record?.id });
  check("组+成员表成员可转接接手",
    dataOf(okTableMember).record?.toAgent === "丁380"
    && dataOf(accTable).record?.status === "accepted",
    JSON.stringify([okTableMember.body, accTable.body]));

  /* D 只指定客服（不带组，组外也行）与只转组进公共池：原路径不变 */
  const id3 = await startActive("访客380丙");
  const onlyAgent = await transfer(A, id3, { toAgent: "乙380" });
  const accOnly = await action("acceptTransfer",
    { ...B, recordId: dataOf(onlyAgent).record?.id });
  const id4 = await startActive("访客380丁");
  const onlyGroup = await transfer(A, id4, { toGroup: "售后组380" });
  const accGroup = await action("acceptTransfer",
    { ...C, recordId: dataOf(onlyGroup).record?.id });
  check("只指定客服/只转组公共池原路径不变",
    dataOf(accOnly).record?.status === "accepted"
    && dataOf(onlyGroup).record?.toAgent === ""
    && dataOf(accGroup).record?.status === "accepted",
    JSON.stringify([onlyAgent.body, onlyGroup.body, accGroup.body]));

  /* E 转回当前接待：本人转回自己、管理员转回原接待均被拒 */
  const id5 = await startActive("访客380戊");
  const selfActive = await transfer(A, id5, { toAgent: "甲380" });
  const conv5 = await convOf(id5);
  const adminBack = await transfer(S, id5, { toAgent: "甲380" });
  check("转回当前接待被拒且会话不变（改前建 pending 空转）",
    errOf(selfActive).includes("不能再转接给同一位客服")
    && errOf(adminBack).includes("不能再转接给同一位客服")
    && conv5.status === "active" && conv5.assignee === "甲380"
    && (await transfersOf(id5)).length === 0,
    JSON.stringify([selfActive.body, adminBack.body, conv5.status, conv5.assignee]));

  /* F 异写法同认：全角写法转回原接待仍被拒；管理员把
     他人会话转给自己（我）接手是原路径，不受本口径影响 */
  const selfVariant = await transfer(A, id5, { toAgent: "甲３８０" });
  const adminToSelf = await transfer(S, id5, { toAgent: "我" });
  const accAdmin = await action("acceptTransfer",
    { ...S, recordId: dataOf(adminToSelf).record?.id });
  check("全角异写法转回原接待同认被拒、管理员转给自己接手不变",
    errOf(selfVariant).includes("不能再转接给同一位客服")
    && dataOf(adminToSelf).record?.toAgent === "我"
    && dataOf(accAdmin).record?.status === "accepted"
    && (await convOf(id5)).assignee === "我",
    JSON.stringify([selfVariant.body, adminToSelf.body, accAdmin.body]));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.8.0 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
