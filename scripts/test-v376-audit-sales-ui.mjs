/* v3.7.6 审计/UI/售卖回归：技能组成员口径统一
   （改前实测双向出错：自动分配认「成员表∪坐席所属组」、
   转接接手/拒绝与成员名单只认成员表——坐席属售后组的小王
   被自动分配明示「已按技能组在组内分配」派单，售后组转接
   他接手/拒绝却被「只有组内客服可以接手」拒绝，只因成员表
   里只有小李；售前组成员表为空但坐席「我」属售前组时界面
   假报「暂无成员进公共池任意客服可接手」，售后组小王能接手
   售前组转接跨组越界。现成员唯一口径 skillGroupMemberNames
   =成员表∪坐席所属组，名单/接手判定/自动分配/添加查重/
   移除连带（移出清坐席所属组）全部一致，两处都无成员才算
   空组进公共池。）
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
check("版本 3.7.6 多处一致", CUR === "3.7.6"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.7<em>.6</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.7.6）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("成员口径接线（唯一辅助+界面明示）",
  actSrc.includes("v3.7.6 技能组成员唯一口径")
  && actSrc.includes("skillGroupMemberNames")
  && appSrc.includes("成员名单含成员表与坐席所属组为该组的客服")
  && appSrc.includes("成员表与坐席所属组均无"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v376-"));
const port = 37600 + Math.floor(Math.random() * 80);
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
  const groupsOf = async () =>
    dataOf(await action("listSkillGroups", S)).items ?? [];
  const groupByName = async (name) =>
    (await groupsOf()).find((g) => g.name === name);

  /* 默认坐席：我/售前组在线、小王/售后组在线、小李/售后组离线。
     建小王与阿前376 账号，阿前坐席设售前组在线。 */
  await action("createAccount", { ...S,
    account: "xiaowang376@example.com", name: "小王",
    role: "agent", password: "InitPass456!" });
  await action("createAccount", { ...S,
    account: "aqian376@example.com", name: "阿前376",
    role: "agent", password: "InitPass456!" });
  const wang = await loginAs("xiaowang376@example.com", "InitPass456!");
  const qian = await loginAs("aqian376@example.com", "InitPass456!");
  check("小王/阿前登录", Boolean(wang) && Boolean(qian));
  const W = { sessionToken: wang };
  const Q = { sessionToken: qian };
  const cur = dataOf(await action("getSettings", S)).settings;
  cur.agents = cur.agents.map((a) => a.name === "阿前376"
    ? { ...a, group: "售前组", presence: "online", online: true, capacity: 20 }
    : { ...a, capacity: 20 });
  const saved = await action("saveSettings", { ...S, settings: cur });
  check("坐席分组保存", saved.status === 200, errOf(saved));

  const mkGroupTransfer = async (visitorName, toGroup) => {
    const vs = dataOf(await action("visitorStart",
      { visitorName, channel: "网站" }));
    await action("updateConversation",
      { ...S, id: vs.id, status: "active", assignee: "我" });
    const tr = await action("transferConversation",
      { ...S, conversationId: vs.id, toGroup, reason: "成员口径376" });
    return { vs, recordId: dataOf(tr).record?.id, tr };
  };

  /* A 名单并集：售后组成员表只加小李，名单含坐席售后组小王 */
  const gAfter = dataOf(await action("createSkillGroup",
    { ...S, name: "售后组", questionTypes: "退款" })).item;
  await action("addGroupMember",
    { ...S, groupId: gAfter.id, agentName: "小李" });
  const after1 = await groupByName("售后组");
  check("成员名单含坐席所属组（改前只有成员表小李）",
    after1.members.includes("小李") && after1.members.includes("小王"),
    JSON.stringify(after1.members));

  /* B 坐席组内成员接手：改前被「只有组内客服」拒绝 */
  const t1 = await mkGroupTransfer("访客376甲", "售后组");
  const acc1 = await action("acceptTransfer", { ...W, recordId: t1.recordId });
  check("坐席属售后组可接手售后组转接（改前拒绝）",
    dataOf(acc1).record?.status === "accepted"
    && (await convOf(t1.vs.id)).assignee === "小王",
    JSON.stringify(acc1.body));
  await action("updateConversation", { ...S, id: t1.vs.id, status: "closed" });

  /* C 组外仍拦：售前组阿前接手/拒绝售后组转接都被拒 */
  const t2 = await mkGroupTransfer("访客376乙", "售后组");
  const acc2 = await action("acceptTransfer", { ...Q, recordId: t2.recordId });
  const rej2 = await action("rejectTransfer",
    { ...Q, recordId: t2.recordId, reason: "组外376" });
  check("组外客服接手/拒绝仍被拒",
    errOf(acc2).includes("只有组内客服")
    && errOf(rej2).includes("只有组内客服"),
    JSON.stringify([acc2.body, rej2.body]));

  /* D 坐席组内成员拒绝：改前同样被拒，现可拒绝回落原客服 */
  const rej1 = await action("rejectTransfer",
    { ...W, recordId: t2.recordId, reason: "忙不过来376" });
  check("坐席属售后组可拒绝售后组转接（改前拒绝）",
    dataOf(rej1).record?.status === "rejected"
    && (await convOf(t2.vs.id)).assignee === "我",
    JSON.stringify(rej1.body));
  await action("updateConversation", { ...S, id: t2.vs.id, status: "closed" });

  /* E 成员表空但有坐席属组：名单非空、组外不能跨组接手 */
  const gBefore = dataOf(await action("createSkillGroup",
    { ...S, name: "售前组", questionTypes: "售前" })).item;
  const before1 = await groupByName("售前组");
  check("成员表空但坐席属组名单非空（改前假报暂无成员）",
    before1.members.includes("我") && before1.members.includes("阿前376")
    && !before1.members.includes("小王"),
    JSON.stringify(before1.members));
  const t3 = await mkGroupTransfer("访客376丙", "售前组");
  const acc3 = await action("acceptTransfer", { ...W, recordId: t3.recordId });
  check("售后组客服不能接手售前组转接（改前跨组接手成功）",
    errOf(acc3).includes("只有组内客服"), JSON.stringify(acc3.body));
  const acc3b = await action("acceptTransfer", { ...Q, recordId: t3.recordId });
  check("售前组坐席成员可接手售前组转接",
    dataOf(acc3b).record?.status === "accepted"
    && (await convOf(t3.vs.id)).assignee === "阿前376",
    JSON.stringify(acc3b.body));
  await action("updateConversation", { ...S, id: t3.vs.id, status: "closed" });

  /* F 自动分配同口径：指定售后组派坐席售后组小王 */
  const vs4 = dataOf(await action("visitorStart",
    { visitorName: "访客376丁", channel: "网站", routingGroup: "售后组" }));
  const aa = dataOf(await action("autoAssign",
    { ...S, conversationId: vs4.id }));
  check("自动分配指定售后组派组内小王",
    aa.assigned === "小王" && aa.assignDetail.includes("售后组"),
    JSON.stringify(aa));
  await action("updateConversation", { ...S, id: vs4.id, status: "closed" });

  /* G 添加查重：坐席所属组已是该组即已是成员 */
  const dupAdd = await action("addGroupMember",
    { ...S, groupId: gAfter.id, agentName: "小王" });
  check("坐席已属该组重复添加被拒",
    errOf(dupAdd).includes("已在"), JSON.stringify(dupAdd.body));

  /* H 移成员表成员不误伤坐席成员；再加回 */
  const rmLi = dataOf(await action("removeGroupMember",
    { ...S, groupId: gAfter.id, agentName: "小李" }));
  check("移出成员表小李后名单仍含坐席成员小王",
    !rmLi.item.members.includes("小李")
    && rmLi.item.members.includes("小王"),
    JSON.stringify(rmLi.item?.members));
  await action("addGroupMember",
    { ...S, groupId: gAfter.id, agentName: "小李" });

  /* I 真空组进公共池保留：两处都无成员任意客服可接手 */
  const gEmpty = dataOf(await action("createSkillGroup",
    { ...S, name: "空组376", questionTypes: "" })).item;
  check("真空组名单为空", (await groupByName("空组376")).members.length === 0,
    JSON.stringify(gEmpty));
  const t5 = await mkGroupTransfer("访客376戊", "空组376");
  const acc5 = await action("acceptTransfer", { ...Q, recordId: t5.recordId });
  check("真空组转接进公共池可接手",
    dataOf(acc5).record?.status === "accepted", JSON.stringify(acc5.body));
  await action("updateConversation", { ...S, id: t5.vs.id, status: "closed" });

  /* J 移除连带：移出坐席成员小王清所属组，名单/接手同时不认 */
  const rmWang = dataOf(await action("removeGroupMember",
    { ...S, groupId: gAfter.id, agentName: "小王" }));
  const settingsAfter = dataOf(await action("getSettings", S)).settings;
  const wangSeat = settingsAfter.agents.find((a) => a.name === "小王");
  check("移出坐席成员清所属组且名单不再含他（改前移出假成功）",
    !rmWang.item.members.includes("小王")
    && rmWang.item.members.includes("小李")
    && wangSeat.group === "",
    JSON.stringify([rmWang.item?.members, wangSeat]));
  const t6 = await mkGroupTransfer("访客376己", "售后组");
  const acc6 = await action("acceptTransfer", { ...W, recordId: t6.recordId });
  check("移出后小王再接售后组转接被拒",
    errOf(acc6).includes("只有组内客服"), JSON.stringify(acc6.body));

  /* K 重启后口径不变（名单仍并集、移出结果保留） */
  await stopServer();
  startServer();
  const health2 = await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  const S2 = { sessionToken: admin2 };
  const groups2 = dataOf(await action("listSkillGroups", S2)).items ?? [];
  const before2 = groups2.find((g) => g.name === "售前组");
  const after2 = groups2.find((g) => g.name === "售后组");
  check("重启后成员口径与移出结果保留",
    health2?.version === CUR && Boolean(admin2)
    && before2.members.includes("阿前376")
    && !after2.members.includes("小王")
    && after2.members.includes("小李"),
    JSON.stringify([before2?.members, after2?.members]));
} catch (e) {
  fail++;
  console.log("  ✗ 脚本异常", e instanceof Error ? e.stack : String(e));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\ntest-v376: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
