#!/usr/bin/env bun
/** v2.7.12 AI 知识闭环回归：未匹配问题记录（去重计数/防刷屏/
    忽略找回/新建 FAQ/加为别名问法/问法上限）、历史对话提炼候选
    （未配置模型时本地规则如实标注、审核通过才入知识库、驳回不
    复活）、手动备份撞车排队等待（并行两次都成功）、官网统计块
    版本不过期。临时目录起服务，不碰生产数据。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VERSION = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
let pass = 0, fail = 0;
const check = (n, c, x = "") => { c ? (pass++, console.log(`  ✓ ${n}`)) : (fail++, console.log(`  ✗ ${n} ${x}`)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 官网统计块版本与 package.json 同步（验收漏检项：拆开的 .9） */
const site = readFileSync(join(ROOT, "website/index.html"), "utf8");
const [majMin, patch] = [VERSION.split(".").slice(0, 2).join("."), VERSION.split(".")[2]];
check("官网统计块当前版本同步",
  site.includes(`v${majMin}<em>.${patch}</em>`) && !site.includes("v2.7<em>.9</em>"));
check("官网含知识闭环说明", site.includes("知识闭环"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v2712kb-"));
const port = 26000 + Math.floor(Math.random() * 2000);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir,
    INITIAL_ADMIN_PASSWORD: "TestPass123!", LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
  stdio: ["ignore", "pipe", "pipe"],
});
proc.stdout.resume(); proc.stderr.resume();
const action = async (name, args = {}) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const errOf = (res) => String(res.body?.error?.message ?? res.body?.error ?? "");
const visitorAsk = async (name, body) => {
  const vs = await action("visitorStart", { visitorName: name });
  const convId = vs.body.data?.id;
  const visitorToken = vs.body.data?.visitorToken;
  const sent = await action("visitorSend", { conversationId: convId, visitorToken, body });
  return { convId, visitorToken, sent };
};
try {
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch {}
    if (!health) await sleep(250);
  }
  check(`health version ${VERSION}`, health?.version === VERSION, JSON.stringify(health));
  const login = await action("login", { account: "admin", password: "TestPass123!" });
  const t0 = login.body.data?.sessionToken;
  await action("changeAccountPassword", { sessionToken: t0,
    currentPassword: "TestPass123!", newPassword: "TestPass456!", confirmPassword: "TestPass456!" });
  const admin = (await action("login", { account: "admin", password: "TestPass456!" }))
    .body.data?.sessionToken;
  check("管理员登录", Boolean(admin));
  const unmatched = async (status = "pending") =>
    (await action("listUnmatchedQuestions", { sessionToken: admin, status })).body.data;

  /* 知识库为空时提问 -> kb_empty 记录；同会话重复问不刷计数 */
  const a = await visitorAsk("访客甲", "你们支持货到付款吗");
  check("知识库为空转人工", a.sent.body.data?.status === "waiting", JSON.stringify(a.sent.body).slice(0, 200));
  await action("visitorSend", { conversationId: a.convId, visitorToken: a.visitorToken, body: "你们支持货到付款吗" });
  let list = await unmatched();
  let item = list?.items.find((x) => x.question.includes("货到付款"));
  check("未匹配问题已记录（kb_empty）", item?.reason === "kb_empty" && item?.count === 1,
    JSON.stringify(list).slice(0, 300));
  check("相关对话已记录", item?.relatedConversationIds?.includes(a.convId));
  /* 另一访客问同一问题（标点不同）-> 去重计数 +1 */
  await visitorAsk("访客乙", "你们支持货到付款吗？");
  list = await unmatched();
  item = list?.items.find((x) => x.question.includes("货到付款"));
  check("同问题去重计数为 2", item?.count === 2, JSON.stringify(item));

  /* 新建 FAQ -> 已解决且入知识库；之后同问能命中不再重开 */
  const created = await action("resolveUnmatchedQuestion", {
    sessionToken: admin, id: item.id, mode: "create",
    answer: "支持货到付款，下单时选择到付即可。", category: "支付",
  });
  check("新建 FAQ 成功", created.body.data?.status === "resolved" && created.body.data?.knowledgeId > 0,
    JSON.stringify(created.body).slice(0, 200));
  const kb1 = (await action("listKnowledge", { sessionToken: admin })).body.data?.items ?? [];
  check("FAQ 已入知识库", kb1.some((k) => k.question.includes("货到付款")));
  const c = await visitorAsk("访客丙", "你们支持货到付款吗");
  check("补 FAQ 后同问 AI 命中不转人工", c.sent.body.data?.status === "bot",
    JSON.stringify(c.sent.body).slice(0, 200));
  const resolvedList = await unmatched("resolved");
  check("已解决未因命中重开",
    resolvedList?.items.some((x) => x.question.includes("货到付款")));

  /* 无关问题 -> no_match；忽略后仍计数但保持忽略；找回 */
  const d = await visitorAsk("访客丁", "能寄到国外吗");
  check("未命中转人工", d.sent.body.data?.status === "waiting");
  list = await unmatched();
  item = list?.items.find((x) => x.question.includes("国外"));
  check("no_match 已记录", item?.reason === "no_match" && item?.count === 1, JSON.stringify(item));
  const ignored = await action("resolveUnmatchedQuestion",
    { sessionToken: admin, id: item.id, mode: "ignore" });
  check("忽略成功", ignored.body.data?.status === "ignored");
  await visitorAsk("访客戊", "能寄到国外吗");
  const ignoredList = await unmatched("ignored");
  const ignoredItem = ignoredList?.items.find((x) => x.question.includes("国外"));
  check("忽略后再次出现保持忽略且计数", ignoredItem?.count === 2, JSON.stringify(ignoredItem));
  const restored = await action("resolveUnmatchedQuestion",
    { sessionToken: admin, id: item.id, mode: "restore" });
  check("找回待处理", restored.body.data?.status === "pending");

  /* 加为别名问法 -> 条目 aliases 有记录，之后同问命中 */
  const ship = await action("saveKnowledge", { sessionToken: admin,
    question: "发货时效说明", answer: "国内订单下单后 48 小时内发出，暂不支持寄送国外。",
    category: "物流", enabled: true });
  const shipId = ship.body.data?.id;
  const aliased = await action("resolveUnmatchedQuestion", {
    sessionToken: admin, id: item.id, mode: "alias", knowledgeId: shipId });
  check("加为问法成功", aliased.body.data?.status === "resolved", JSON.stringify(aliased.body).slice(0, 200));
  const kb2 = (await action("listKnowledge", { sessionToken: admin })).body.data?.items ?? [];
  check("别名问法已落库", kb2.find((k) => k.id === shipId)?.aliases?.includes("能寄到国外吗"),
    JSON.stringify(kb2.find((k) => k.id === shipId)));
  const f = await visitorAsk("访客己", "能寄到国外吗");
  check("加问法后同问命中", f.sent.body.data?.status === "bot", JSON.stringify(f.sent.body).slice(0, 200));

  /* 问法上限 5 条 */
  const full = await action("saveKnowledge", { sessionToken: admin,
    question: "退货政策", answer: "签收后七天内可申请退货。", category: "售后", enabled: true,
    aliases: ["怎么退货", "退货流程", "能退吗", "退货要多久", "退货地址在哪"] });
  await visitorAsk("访客庚", "保修期是多久");
  list = await unmatched();
  const warranty = list?.items.find((x) => x.question.includes("保修"));
  const overCap = await action("resolveUnmatchedQuestion", {
    sessionToken: admin, id: warranty.id, mode: "alias", knowledgeId: full.body.data?.id });
  check("问法满 5 条拒绝再加", errOf(overCap).includes("5"), JSON.stringify(overCap.body).slice(0, 200));

  /* 历史对话提炼：两段真实问答 -> 本地规则候选，审核前不入知识库 */
  for (const name of ["访客辛", "访客壬"]) {
    const v = await visitorAsk(name, "发票抬头写错了怎么改");
    await action("agentSend", { sessionToken: admin, conversationId: v.convId,
      body: "订单完成后 30 天内可在订单详情页修改发票抬头，提交后一个工作日内生效。" });
  }
  const extract = await action("extractFaqCandidates", { sessionToken: admin, days: 30 });
  const ex = extract.body.data;
  check("未配置模型用本地规则提炼并如实标注",
    ex?.sourceType === "local_rule" && ex?.notice?.includes("未配置大模型")
    && ex?.notice?.includes("本地规则"), JSON.stringify(ex).slice(0, 300));
  check("提炼生成候选", (ex?.created ?? 0) >= 1, JSON.stringify(ex));
  const candidates = (await action("listFaqCandidates",
    { sessionToken: admin, status: "pending" })).body.data;
  const cand = candidates?.items.find((x) => x.question.includes("发票抬头"));
  check("候选待审核且来源标注 local_rule",
    cand?.sourceType === "local_rule" && cand?.occurrences >= 2
    && cand?.sourceConversationIds?.length >= 2, JSON.stringify(cand));
  const kb3 = (await action("listKnowledge", { sessionToken: admin })).body.data?.items ?? [];
  check("审核前候选未入知识库", !kb3.some((k) => k.question.includes("发票抬头")));
  const approved = await action("reviewFaqCandidate",
    { sessionToken: admin, id: cand.id, decision: "approve" });
  check("审核通过入知识库", approved.body.data?.status === "approved"
    && approved.body.data?.knowledgeId > 0, JSON.stringify(approved.body).slice(0, 200));
  const kb4 = (await action("listKnowledge", { sessionToken: admin })).body.data?.items ?? [];
  check("通过后知识库有该 FAQ", kb4.some((k) => k.question.includes("发票抬头")));
  const reReview = await action("reviewFaqCandidate",
    { sessionToken: admin, id: cand.id, decision: "approve" });
  check("重复审核被拒绝", errOf(reReview).includes("已审核通过"), JSON.stringify(reReview.body).slice(0, 200));

  /* 驳回后不复活 */
  const v2 = await visitorAsk("访客癸", "会员积分怎么兑换");
  await action("agentSend", { sessionToken: admin, conversationId: v2.convId,
    body: "在我的页面点积分兑换，100 积分可抵 1 元，下单时自动抵扣。" });
  await action("extractFaqCandidates", { sessionToken: admin, days: 30 });
  const cand2 = ((await action("listFaqCandidates",
    { sessionToken: admin, status: "pending" })).body.data?.items ?? [])
    .find((x) => x.question.includes("积分"));
  check("第二条候选生成", Boolean(cand2), JSON.stringify(cand2));
  await action("reviewFaqCandidate", { sessionToken: admin, id: cand2.id, decision: "reject" });
  const extract2 = await action("extractFaqCandidates", { sessionToken: admin, days: 30 });
  const pendingAfter = (await action("listFaqCandidates",
    { sessionToken: admin, status: "pending" })).body.data?.items ?? [];
  check("驳回候选不复活", !pendingAfter.some((x) => x.question.includes("积分"))
    && (extract2.body.data?.created ?? 1) === 0, JSON.stringify(extract2.body.data));

  /* 手动备份撞车：并行两次都排队成功，不再 409 */
  const backup = () => fetch(`${base}/admin/backup`, {
    method: "POST", headers: { "x-session-token": admin } });
  const [b1, b2] = await Promise.all([backup(), backup()]);
  const [bb1, bb2] = await Promise.all([b1.json().catch(() => ({})), b2.json().catch(() => ({}))]);
  check("并行手动备份都成功（排队等待）",
    b1.status === 200 && b2.status === 200 && bb1.ok && bb2.ok,
    `${b1.status}/${b2.status} ${JSON.stringify(bb1).slice(0, 120)} ${JSON.stringify(bb2).slice(0, 120)}`);
  check("两次备份时间戳不同", bb1.stamp && bb2.stamp && bb1.stamp !== bb2.stamp,
    `${bb1.stamp} vs ${bb2.stamp}`);
} finally {
  proc.kill("SIGTERM");
  await Promise.race([new Promise((r) => proc.once("exit", r)), sleep(5000)]);
  try { proc.kill("SIGKILL"); } catch {}
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.7.12 知识闭环回归: ${pass} 通过, ${fail} 失败`);
process.exit(fail ? 1 : 0);
