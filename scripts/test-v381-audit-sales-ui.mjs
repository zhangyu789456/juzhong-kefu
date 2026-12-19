/* v3.8.1 审计/UI/售卖回归：停用成员释放当前工作、不能再被指派
   （改前实测：停用甲后，指定甲接手的待接手转接乙接手被
   「已指定由甲381接手」拒绝、甲负责的未完工单丙改状态与
   认领双双被拒，只有管理员能救；乙把工单转交给已停用的甲
   照样成功；管理员把甲坐席改回在线保存成功后，转接派单给
   登不进来的甲照样建待接手记录。现停用即释放接待会话/
   待接手转接/未完工单回公共队列，身份配置保留、重新启用
   不恢复已释放归属；会话分配/自动分配/工单转交/工单导回
   负责人/设置页坐席在线统一拒绝账号停用，组内全停用按
   公共池放行。）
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
check("版本 3.8.1 多处一致", CUR === "3.8.1"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.8<em>.1</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.8.1）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("停用口径接线（释放连带+分配/工单/设置拒绝+成员页明示）",
  actSrc.includes("disabledAccountNameKeys")
  && actSrc.includes("释放接待会话")
  && actSrc.includes("账号已停用，不能分配新对话")
  && actSrc.includes("账号已停用，不能把工单转交给他")
  && actSrc.includes("坐席不能设为在线/忙碌")
  && appSrc.includes("当前接待/待接手转接/未完工单已释放回公共队列"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v381-"));
const port = 38100 + Math.floor(Math.random() * 40);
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
  const ticketOf = async (id) =>
    (dataOf(await action("listTickets", S)).items ?? []).find((t) => t.id === id) ?? {};

  for (const [acc, name] of [["a381@example.com", "甲381"],
      ["b381@example.com", "乙381"],
      ["c381@example.com", "丙381"]]) {
    await action("createAccount", { ...S, account: acc, name,
      role: "agent", password: "InitPass456!" });
  }
  const settings = dataOf(await action("getSettings", S)).settings;
  const online = ["甲381", "乙381", "丙381"];
  settings.agents = settings.agents.map((a) => ({
    ...a, capacity: 20,
    presence: online.includes(a.name) ? "online"
      : a.name === "我" ? "busy" : "offline",
    online: online.includes(a.name),
  }));
  const savedSettings = await action("saveSettings", { ...S, settings });
  check("坐席设置保存", savedSettings.status === 200, errOf(savedSettings));
  const A = { sessionToken: await loginAs("a381@example.com", "InitPass456!") };
  const B = { sessionToken: await loginAs("b381@example.com", "InitPass456!") };
  const C = { sessionToken: await loginAs("c381@example.com", "InitPass456!") };
  check("甲/乙/丙登录",
    Boolean(A.sessionToken && B.sessionToken && C.sessionToken));
  const aId = (dataOf(await action("listAccounts", S)).items ?? [])
    .find((x) => x.name === "甲381")?.id;

  const startActive = async (visitorName, assignee) => {
    const vs = dataOf(await action("visitorStart", { visitorName }));
    await action("updateConversation",
      { ...S, id: vs.id, status: "active", assignee });
    return vs.id;
  };
  const transfer = (who, conversationId, extra) => action("transferConversation",
    { ...who, conversationId, reason: "转接381", summary: "诉求381", ...extra });

  /* 停用前给甲安排：接待中会话、暂停中会话、待接手转接
     （指定甲）、甲转出待接手（发起人甲）、未完工单负责人 */
  const id1 = await startActive("访客381甲", "甲381");
  const idSnooze = await startActive("访客381暂停", "甲381");
  await action("updateConversation", { ...S, id: idSnooze,
    snoozeUntil: new Date(Date.now() + 3600000).toISOString() });
  const id2 = await startActive("访客381乙", "乙381");
  const toA = await transfer(B, id2, { toAgent: "甲381" });
  const id6 = await startActive("访客381己", "甲381");
  const fromA = await transfer(A, id6, { toAgent: "乙381" });
  const tk1 = dataOf(await action("saveTicket", { ...S, title: "工单381甲",
    description: "x", contact: "", priority: "普通", status: "待处理",
    conversationId: null, agentName: "我" })).id;
  await action("claimTicket", { ...A, id: tk1, agentName: "甲381" });
  check("停用前归属安排就绪",
    dataOf(toA).record?.toAgent === "甲381"
    && dataOf(fromA).record?.fromAgent === "甲381"
    && (await ticketOf(tk1)).owner === "甲381",
    JSON.stringify([toA.body, fromA.body]));

  const disabled = await action("setAccountEnabled",
    { ...S, id: aId, enabled: false });
  check("停用甲成功", disabled.status === 200, errOf(disabled));

  /* A 接待/暂停会话释放：接待中回等待无接待人，暂停保留状态清接待人 */
  const conv1 = await convOf(id1);
  const convSnooze = await convOf(idSnooze);
  check("停用释放接待会话（接待回等待、暂停保留清接待人）",
    conv1.status === "waiting" && conv1.assignee === ""
    && convSnooze.status === "snoozed" && convSnooze.assignee === ""
    && Boolean(convSnooze.snoozedUntil),
    JSON.stringify([conv1.status, conv1.assignee,
      convSnooze.status, convSnooze.assignee]));

  /* B 指定甲的待接手转接进公共池，丙可接手（改前乙/丙都被拒） */
  const rec2 = (await transfersOf(id2))[0] ?? {};
  const acc2 = await action("acceptTransfer",
    { ...C, recordId: dataOf(toA).record?.id });
  check("指定停用客服的转接进公共池可接手",
    rec2.toAgent === "" && rec2.status === "pending"
    && dataOf(acc2).record?.status === "accepted"
    && (await convOf(id2)).assignee === "丙381",
    JSON.stringify([rec2, acc2.body]));

  /* C 甲转出的待接手拒绝回落等待，不派回停用人 */
  const rec6 = (await transfersOf(id6))[0] ?? {};
  const rej6 = await action("rejectTransfer",
    { ...B, recordId: dataOf(fromA).record?.id, reason: "处理不了381" });
  const conv6 = await convOf(id6);
  check("停用发起人的转接拒绝回落等待队列",
    rec6.fromAgent === "" && dataOf(rej6).fallback === "waiting"
    && conv6.status === "waiting" && conv6.assignee === "",
    JSON.stringify([rec6.fromAgent, rej6.body, conv6.status, conv6.assignee]));

  /* D 未完工单负责人清空，丙可认领（改前改状态/认领双双被拒） */
  const ownerAfter = (await ticketOf(tk1)).owner;
  const claim1 = await action("claimTicket",
    { ...C, id: tk1, agentName: "丙381" });
  check("停用释放未完工单可重新认领",
    ownerAfter === "" && dataOf(claim1).owner === "丙381",
    JSON.stringify([ownerAfter, claim1.body]));

  /* E 工单不能转交停用客服，转交正常客服原路径不变 */
  const tk2 = dataOf(await action("saveTicket", { ...S, title: "工单381乙",
    description: "y", contact: "", priority: "普通", status: "待处理",
    conversationId: null, agentName: "我" })).id;
  await action("claimTicket", { ...B, id: tk2, agentName: "乙381" });
  const badTicketTransfer = await action("transferTicket",
    { ...B, id: tk2, agentName: "乙381", toAgent: "甲381" });
  const okTicketTransfer = await action("transferTicket",
    { ...B, id: tk2, agentName: "乙381", toAgent: "丙381" });
  check("工单转交停用客服被拒、转交正常客服不变",
    errOf(badTicketTransfer).includes("账号已停用")
    && dataOf(okTicketTransfer).owner === "丙381",
    JSON.stringify([badTicketTransfer.body, okTicketTransfer.body]));

  /* F 设置页不能把停用成员坐席改回在线（改前保存成功） */
  const s2 = dataOf(await action("getSettings", S)).settings;
  s2.agents = s2.agents.map((a) => a.name === "甲381"
    ? { ...a, presence: "online", online: true } : a);
  const badSave = await action("saveSettings", { ...S, settings: s2 });
  const s3 = dataOf(await action("getSettings", S)).settings;
  check("停用成员坐席改回在线保存被拒且仍离线",
    errOf(badSave).includes("账号已停用")
    && s3.agents.find((a) => a.name === "甲381")?.presence === "offline",
    JSON.stringify(badSave.body));

  /* G 会话转接派单给停用客服被拒且不建记录（改前坐席在线时成功） */
  const id3 = await startActive("访客381丙", "乙381");
  const badTransfer = await transfer(B, id3, { toAgent: "甲381" });
  const conv3 = await convOf(id3);
  check("转接派单给停用客服被拒且会话不变",
    errOf(badTransfer).includes("账号已停用")
    && conv3.status === "active" && conv3.assignee === "乙381"
    && (await transfersOf(id3)).length === 0,
    JSON.stringify([badTransfer.body, conv3.status, conv3.assignee]));

  /* H 组内成员全部停用时转接按公共池放行，组外丙可接手 */
  const group = dataOf(await action("createSkillGroup",
    { ...S, name: "停用组381", questionTypes: "退款" })).item;
  await action("addGroupMember",
    { ...S, groupId: group?.id, agentName: "甲381" });
  const id5 = await startActive("访客381戊", "乙381");
  const groupTransfer = await transfer(B, id5, { toGroup: "停用组381" });
  const acc5 = await action("acceptTransfer",
    { ...C, recordId: dataOf(groupTransfer).record?.id });
  check("组内全停用转接进公共池可接手",
    dataOf(acc5).record?.status === "accepted"
    && (await convOf(id5)).assignee === "丙381",
    JSON.stringify([groupTransfer.body, acc5.body]));

  /* I 工单 CSV 导回负责人停用改未认领并计数 */
  const csv = "工单ID,标题,描述,联系方式,优先级,状态,负责人,来源,关联对话ID,创建时间,更新时间\n"
    + ",导入工单381,描述381,,普通,待处理,甲381,,,,\n";
  const imported = await action("importTicketsCsv", { ...S, csv });
  const importedTicket = (dataOf(await action("listTickets", S)).items ?? [])
    .find((t) => t.title === "导入工单381") ?? {};
  check("工单导回负责人停用改未认领",
    dataOf(imported).imported === 1 && dataOf(imported).ownerCleared === 1
    && importedTicket.owner === "",
    JSON.stringify([imported.body, importedTicket.owner]));

  /* J 重新启用：可登录可被派单，已释放归属不自动恢复 */
  await action("setAccountEnabled", { ...S, id: aId, enabled: true });
  const A2 = { sessionToken: await loginAs("a381@example.com", "AgentPass456!") };
  const id7 = await startActive("访客381庚", "乙381");
  const okTransfer = await transfer(B, id7, { toAgent: "甲381" });
  check("重新启用可登录被派单、已释放工单不恢复",
    Boolean(A2.sessionToken)
    && dataOf(okTransfer).record?.toAgent === "甲381"
    && (await ticketOf(tk1)).owner === "丙381",
    JSON.stringify([Boolean(A2.sessionToken), okTransfer.body]));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.8.1 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
