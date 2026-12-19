/* v3.5.4 审计/UI/售卖回归：消息撤回连带派生副本与未读回退
   （此前撤回只清正文/引用快照/图片文件，交接原问题与交接
   摘要、未匹配问题、非工作时间工单仍明文留被撤回原文且可
   全文搜索，敏感词标记残留，访客撤回后未读角标永久残留）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知问题，
   本脚本只钉当前版本。 */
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
check("版本 3.5.4 多处一致", CUR === "3.5.4"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.5<em>.4</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.5.4）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("撤回连带接线", actSrc.includes("v3.5.4 撤回连带")
  && actSrc.includes("scrubRecalledDerived")
  && actSrc.includes("v3.5.4 未读回退"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v354-"));
const port = 35400 + Math.floor(Math.random() * 80);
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
  const detailOf = async (id) => dataOf(await action("getConversation", { ...S, id }));
  const convOf = async (id) => (await detailOf(id)).conversation ?? {};
  const patchSettings = async (fn) => {
    const settings = dataOf(await action("getSettings", S)).settings;
    fn(settings);
    return action("saveSettings", { ...S, settings });
  };
  const visitorMsgOf = async (id, needle) => {
    const d = await detailOf(id);
    return d.messages.find((m) => m.sender === "visitor"
      && m.body.includes(needle));
  };
  const recallVisitor = (vs, messageId) => action("recallMessage",
    { conversationId: vs.id, visitorToken: vs.visitorToken, messageId });

  /* 1 转人工后撤回：交接原问题/摘要/敏感标记/未读/搜索全撤下 */
  const secret1 = "撤回秘密354甲乙丙丁戊己庚辛";
  const vs1 = dataOf(await action("visitorStart", { visitorName: "访客354交接" }));
  await action("visitorSend", { conversationId: vs1.id,
    visitorToken: vs1.visitorToken, body: `${secret1}傻逼，请转人工` });
  const before1 = await convOf(vs1.id);
  const vm1 = await visitorMsgOf(vs1.id, secret1);
  check("改前口径：等待中未读1且交接留原文",
    before1.status === "waiting" && before1.unread === 1
    && before1.handoffQuestion.includes(secret1)
    && before1.handoffSummary?.demand.includes(secret1)
    && Boolean(vm1?.sensitiveHits),
    JSON.stringify([before1.status, before1.unread,
      before1.handoffQuestion, vm1?.sensitiveHits]));
  const rec1 = await recallVisitor(vs1, vm1.id);
  const after1 = await detailOf(vs1.id);
  const c1 = after1.conversation;
  const rm1 = after1.messages.find((m) => m.id === vm1.id);
  const list1 = dataOf(await action("listConversations", S));
  const search1 = dataOf(await action("searchAll",
    { ...S, keyword: secret1 }));
  check("撤回后交接/摘要/敏感标记/未读/搜索全撤下",
    !errOf(rec1) && c1.unread === 0
    && !JSON.stringify(c1).includes(secret1)
    && c1.handoffQuestion.includes("[已撤回]")
    && c1.handoffSummary?.demand.includes("[已撤回]")
    && rm1.body === "" && rm1.sensitiveHits === ""
    && list1.counts.unread === 0
    && search1.total === 0,
    JSON.stringify([rec1.body, c1.unread, c1.handoffQuestion,
      c1.handoffSummary, rm1, list1.counts, search1.total]));

  /* 2 AI 未命中未匹配问题：撤回整行删除 */
  const secret2 = "未匹配秘密354子丑寅卯辰巳午未";
  const vs2 = dataOf(await action("visitorStart", { visitorName: "访客354未匹配" }));
  await action("visitorSend", { conversationId: vs2.id,
    visitorToken: vs2.visitorToken, body: secret2 });
  const unmatchedBefore = dataOf(await action("listUnmatchedQuestions", S));
  const vm2 = await visitorMsgOf(vs2.id, secret2);
  await recallVisitor(vs2, vm2.id);
  const unmatchedAfter = dataOf(await action("listUnmatchedQuestions", S));
  const c2 = await convOf(vs2.id);
  check("未匹配问题随撤回删除且未读回退",
    (unmatchedBefore.items ?? []).some((x) => x.question.includes(secret2))
    && !(unmatchedAfter.items ?? []).some((x) => x.question.includes(secret2))
    && c2.unread === 0 && !JSON.stringify(c2).includes(secret2),
    JSON.stringify([unmatchedBefore.items, unmatchedAfter.items,
      c2.unread, c2.handoffQuestion]));

  /* 3 非工作时间工单：描述与追加记录原文撤下 */
  const todayUtc = new Date().getUTCDay();
  const saveWh = await patchSettings((s) => {
    s.workHours = { ...s.workHours, enabled: true, timezone: "UTC",
      days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday, enabled: weekday !== todayUtc,
        start: "00:00", end: "23:59" })) };
  });
  check("设非工作时间", !errOf(saveWh), errOf(saveWh));
  const secret3 = "夜间留言秘密354申酉戌亥乾坤坎离";
  const vs3 = dataOf(await action("visitorStart", { visitorName: "访客354夜间" }));
  const sent3 = dataOf(await action("visitorSend", { conversationId: vs3.id,
    visitorToken: vs3.visitorToken, body: secret3 }));
  const vm3 = await visitorMsgOf(vs3.id, secret3);
  await recallVisitor(vs3, vm3.id);
  const tickets3 = (dataOf(await action("listTickets", S)).items ?? [])
    .filter((t) => t.conversationId === vs3.id);
  const c3 = await convOf(vs3.id);
  const search3 = dataOf(await action("searchAll",
    { ...S, keyword: secret3 }));
  check("夜间工单原文随撤回撤下且搜索无命中",
    sent3.offHours === true && tickets3.length === 1
    && !JSON.stringify(tickets3).includes(secret3)
    && tickets3[0].description.includes("[已撤回]")
    && c3.unread === 0 && search3.total === 0,
    JSON.stringify([sent3, tickets3, c3.unread, search3.total]));
  await patchSettings((s) => { s.workHours = { ...s.workHours, enabled: false }; });

  /* 4 未读不误扣：客服已回复清过未读，撤回旧消息不扣新消息未读 */
  const vs4 = dataOf(await action("visitorStart", { visitorName: "访客354误扣" }));
  await action("visitorSend", { conversationId: vs4.id,
    visitorToken: vs4.visitorToken, body: "旧问题354请转人工" });
  const vm4a = await visitorMsgOf(vs4.id, "旧问题354");
  await action("agentSend", { ...S, conversationId: vs4.id, body: "我来处理354" });
  await action("visitorSend", { conversationId: vs4.id,
    visitorToken: vs4.visitorToken, body: "新问题354补充" });
  const mid4 = await convOf(vs4.id);
  await recallVisitor(vs4, vm4a.id);
  const afterOld4 = await convOf(vs4.id);
  const vm4b = await visitorMsgOf(vs4.id, "新问题354");
  await recallVisitor(vs4, vm4b.id);
  const afterNew4 = await convOf(vs4.id);
  check("撤回旧消息不误扣新未读、撤回新消息正常回退",
    mid4.unread === 1 && afterOld4.unread === 1 && afterNew4.unread === 0,
    JSON.stringify([mid4.unread, afterOld4.unread, afterNew4.unread]));

  /* 5 待接手转接快照：摘要原文随撤回撤下 */
  const mkWang = await action("createAccount", { ...S,
    account: "xiaowang354@example.com", name: "小王354",
    role: "agent", password: "InitPass456!" });
  check("建接手客服账号", dataOf(mkWang).ok === true, errOf(mkWang));
  const wang = await loginAs("xiaowang354@example.com", "InitPass456!");
  check("接手客服上线", Boolean(wang));
  const secret5 = "转接秘密354震巽艮兑离坎乾坤";
  const vs5 = dataOf(await action("visitorStart", { visitorName: "访客354转接" }));
  await action("visitorSend", { conversationId: vs5.id,
    visitorToken: vs5.visitorToken, body: "先咨询354请转人工" });
  await action("agentSend", { ...S, conversationId: vs5.id, body: "我先看看354" });
  await action("visitorSend", { conversationId: vs5.id,
    visitorToken: vs5.visitorToken, body: secret5 });
  const tr5 = await action("transferConversation", { ...S,
    conversationId: vs5.id, toAgent: "小王354", reason: "转接测试354" });
  const vm5 = await visitorMsgOf(vs5.id, secret5);
  await recallVisitor(vs5, vm5.id);
  const d5 = await detailOf(vs5.id);
  check("待接手转接快照原文随撤回撤下",
    !errOf(tr5) && Boolean(d5.latestTransfer)
    && !JSON.stringify(d5.latestTransfer).includes(secret5)
    && JSON.stringify(d5.latestTransfer).includes("[已撤回]"),
    JSON.stringify([tr5.body, d5.latestTransfer]));

  /* 6 客服撤回：AI 摘要里的客服原文同步撤下 */
  const secret6 = "客服秘密354天地玄黄宇宙洪荒";
  const vs6 = dataOf(await action("visitorStart", { visitorName: "访客354客服撤" }));
  await action("visitorSend", { conversationId: vs6.id,
    visitorToken: vs6.visitorToken, body: "咨询354请转人工" });
  await action("agentSend", { ...S, conversationId: vs6.id, body: secret6 });
  await action("updateAiSummary", { ...S, conversationId: vs6.id,
    summary: `客服已答复：${secret6}` });
  const d6before = await detailOf(vs6.id);
  const am6 = d6before.messages.find((m) => m.sender === "agent"
    && m.body.includes(secret6));
  const rec6 = await action("recallMessage",
    { ...S, conversationId: vs6.id, messageId: am6.id });
  const c6 = await convOf(vs6.id);
  check("客服撤回后 AI 摘要原文撤下",
    !errOf(rec6) && !c6.aiSummary.includes(secret6)
    && c6.aiSummary.includes("[已撤回]"),
    JSON.stringify([rec6.body, c6.aiSummary]));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.5.4 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
