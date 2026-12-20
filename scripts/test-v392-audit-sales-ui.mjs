/* v3.9.2 审计/UI/售卖回归：演示不派真活给同事
   （改前实测：演示等待会话张小明自动分配真派给真实客服
   小王变接待中；宏「指派给小王」在演示李娜真改派小王；
   演示工单认领后真能转交同事。现演示不能自动分配、宏
   不能指派他人（整宏不半执行）、手动改派不能派给他人、
   演示工单不能转交；自己接入/认领/宏指派自己练习与
   真实会话自动分配/宏/改派/工单转交原路径不变。）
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
check("版本 3.9.2 多处一致", CUR === "3.9.2"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.9<em>.2</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.9.2）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("演示派单服务端守卫齐全",
  actSrc.includes("演示会话不能自动分配")
  && actSrc.includes("演示会话不能用宏指派给")
  && actSrc.includes("演示会话不能改派给其他客服")
  && actSrc.includes("演示工单不能转交"));
check("前端演示派单入口禁用与明示",
  appSrc.includes("演示会话不能自动分配，请自己接入练习")
  && appSrc.includes("演示工单不能转交")
  && appSrc.includes("演示会话宏不能指派给其他客服"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v392-"));
const dataDir = join(work, "data");
const port = 39200 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], {
  cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
    INITIAL_ADMIN_PASSWORD: "TestPass123!",
    RATE_LIMIT_AUTH_PER_MIN: "1000" },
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
const errOf = (res) => String(res.body.error ?? "");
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
const loginAs = async (account, password, newPassword) => {
  const login = dataOf(await action("login", { account, password }));
  if (login.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: login.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
  }
  return login;
};

try {
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = (await loginAs("admin", "TestPass123!", "AdminPass456!"))
    .sessionToken;
  check("管理员登录", Boolean(admin));
  await action("createAccount", { sessionToken: admin,
    account: "xiaowang392@example.com", name: "小王", role: "agent",
    password: "XiaoWang123!" });
  const xw = (await loginAs("xiaowang392@example.com",
    "XiaoWang123!", "XiaoWang456!")).sessionToken;
  check("真实客服小王登录", Boolean(xw));
  const convOf = async (id) => dataOf(await action("getConversation",
    { sessionToken: admin, id }));

  await action("loadDemo", { sessionToken: admin });
  const list1 = dataOf(await action("listConversations",
    { sessionToken: admin, bucket: "all", includeDemo: true }));
  const demos = (list1.conversations ?? []).filter((c) => c.isDemo);
  const zhang = demos.find((c) => c.visitorName === "张小明");
  const lina = demos.find((c) => c.visitorName === "李娜");
  check("载入演示（张小明等待、李娜接待中归我）",
    Boolean(zhang) && zhang.status === "waiting"
    && Boolean(lina) && lina.status === "active" && lina.assignee === "我",
    JSON.stringify(demos.map((c) => [c.visitorName, c.status, c.assignee])));

  /* 演示自动分配明确拒绝：不派单、不改状态 */
  const demoAuto = await action("autoAssign",
    { sessionToken: admin, conversationId: zhang.id });
  const zhangAfter = await convOf(zhang.id);
  check("演示会话自动分配明确拒绝（改前真派小王变接待中）",
    demoAuto.status !== 200
    && errOf(demoAuto).includes("演示会话不能自动分配"),
    JSON.stringify(demoAuto.body));
  check("演示自动分配拒绝后仍等待、无接待人",
    zhangAfter.conversation?.status === "waiting"
    && !zhangAfter.conversation?.assignee,
    JSON.stringify(zhangAfter.conversation));

  /* 自己接入演示练习不受影响 */
  const selfAccept = await action("updateConversation",
    { sessionToken: admin, id: zhang.id, status: "active",
      assignee: "我", intent: "accept" });
  const zhangSelf = await convOf(zhang.id);
  check("自己接入演示会话练习照常",
    selfAccept.status === 200
    && zhangSelf.conversation?.status === "active"
    && zhangSelf.conversation?.assignee === "我",
    JSON.stringify([selfAccept.body, zhangSelf.conversation]));

  /* 手动改派演示给他人拒绝（含 intent=transfer 直调） */
  const demoReassign = await action("updateConversation",
    { sessionToken: admin, id: lina.id, assignee: "小王" });
  const demoTransferIntent = await action("updateConversation",
    { sessionToken: admin, id: lina.id, assignee: "小王",
      intent: "transfer" });
  const linaAfterReassign = await convOf(lina.id);
  check("演示手动改派/转交直调派给他人明确拒绝",
    demoReassign.status !== 200
    && errOf(demoReassign).includes("演示会话不能改派给其他客服")
    && demoTransferIntent.status !== 200
    && errOf(demoTransferIntent).includes("演示会话不能改派给其他客服"),
    JSON.stringify([demoReassign.body, demoTransferIntent.body]));
  check("演示改派拒绝后接待人仍是我",
    linaAfterReassign.conversation?.assignee === "我",
    JSON.stringify(linaAfterReassign.conversation));

  /* 宏指派他人在演示会话整宏拒绝、不半执行（回复不发） */
  const macroOther = dataOf(await action("createMacro",
    { sessionToken: admin, name: "演示派单宏392",
      replyBody: "宏回复392不应发出", addTags: "",
      assignee: "小王", setStatus: "" }));
  const demoMacro = await action("executeMacro",
    { sessionToken: admin, conversationId: lina.id,
      macroId: macroOther.id });
  const linaAfterMacro = await convOf(lina.id);
  check("演示宏指派他人明确拒绝（改前真改派小王）",
    demoMacro.status !== 200
    && errOf(demoMacro).includes("演示会话不能用宏指派给"),
    JSON.stringify(demoMacro.body));
  check("演示宏拒绝不半执行：接待人不变、宏回复未发",
    linaAfterMacro.conversation?.assignee === "我"
    && !(linaAfterMacro.messages ?? []).some((m) =>
      String(m.body).includes("宏回复392不应发出")),
    JSON.stringify(linaAfterMacro.conversation));

  /* 宏指派自己练习照常 */
  const macroSelf = dataOf(await action("createMacro",
    { sessionToken: admin, name: "演示自派宏392",
      replyBody: "", addTags: "演示练习392",
      assignee: "我", setStatus: "" }));
  const demoMacroSelf = await action("executeMacro",
    { sessionToken: admin, conversationId: lina.id,
      macroId: macroSelf.id });
  check("演示宏指派自己/打标签练习照常",
    demoMacroSelf.status === 200,
    JSON.stringify(demoMacroSelf.body));

  /* 演示工单：自己认领练习照常，转交他人拒绝 */
  const tickets = dataOf(await action("listTickets",
    { sessionToken: admin, includeDemo: true }));
  const demoTicket = (tickets.items ?? [])
    .find((t) => t.isDemo && !t.owner && t.status !== "已关闭");
  check("有未认领演示工单", Boolean(demoTicket),
    JSON.stringify(tickets.items?.map((t) => [t.title, t.owner, t.isDemo])));
  const claimDemo = await action("claimTicket",
    { sessionToken: admin, id: demoTicket.id, agentName: "我" });
  check("自己认领演示工单练习照常",
    claimDemo.status === 200 && dataOf(claimDemo).owner === "我",
    JSON.stringify(claimDemo.body));
  const transferDemo = await action("transferTicket",
    { sessionToken: admin, id: demoTicket.id, agentName: "我",
      toAgent: "小王" });
  const ticketsAfter = dataOf(await action("listTickets",
    { sessionToken: admin, includeDemo: true }));
  const demoTicketAfter = (ticketsAfter.items ?? [])
    .find((t) => t.id === demoTicket.id);
  check("演示工单转交明确拒绝（改前真转交同事）",
    transferDemo.status !== 200
    && errOf(transferDemo).includes("演示工单不能转交")
    && demoTicketAfter?.owner === "我",
    JSON.stringify([transferDemo.body, demoTicketAfter]));

  /* 真实会话原路径：自动分配/宏指派/手动改派/工单转交 */
  const real = dataOf(await action("visitorStart",
    { visitorName: "真实访客392" }));
  const realAuto = await action("autoAssign",
    { sessionToken: admin, conversationId: real.id });
  check("真实会话自动分配照常派单",
    realAuto.status === 200 && Boolean(dataOf(realAuto).assigned),
    JSON.stringify(realAuto.body));
  const realMacro = await action("executeMacro",
    { sessionToken: admin, conversationId: real.id,
      macroId: macroOther.id });
  const realAfterMacro = await convOf(real.id);
  check("真实会话宏指派他人照常",
    realMacro.status === 200
    && realAfterMacro.conversation?.assignee === "小王",
    JSON.stringify([realMacro.body, realAfterMacro.conversation]));
  const realReassign = await action("updateConversation",
    { sessionToken: admin, id: real.id, assignee: "我" });
  const realAfterReassign = await convOf(real.id);
  check("真实会话手动改派照常",
    realReassign.status === 200
    && realAfterReassign.conversation?.assignee === "我",
    JSON.stringify([realReassign.body, realAfterReassign.conversation]));

  const realTicket = dataOf(await action("saveTicket",
    { sessionToken: admin, title: "真实工单392",
      description: "真实工单转交回归", contact: "", priority: "普通",
      status: "待处理", conversationId: real.id, agentName: "我" }));
  await action("claimTicket",
    { sessionToken: admin, id: realTicket.id, agentName: "我" });
  const transferReal = await action("transferTicket",
    { sessionToken: admin, id: realTicket.id, agentName: "我",
      toAgent: "小王" });
  check("真实工单转交照常",
    transferReal.status === 200 && dataOf(transferReal).owner === "小王",
    JSON.stringify(transferReal.body));
  void xw;
} finally {
  proc.kill("SIGTERM");
  rmSync(work, { recursive: true, force: true });
}
console.log(`\ntest-v392: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
