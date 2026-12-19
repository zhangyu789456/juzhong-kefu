/* v3.5.7 审计/UI/售卖回归：删除连带三漏网与访客监控失效
   关联自愈（此前保留清理删会话不摘访客监控关联与未匹配/
   FAQ 对话 id 列表：监控页已对话指向不存在会话、再邀约被
   永久拒绝、待回应邀请接受进不存在会话且无令牌；清演示删
   模板知识与导入撤销删新增条目不回退未匹配问题，仍显示
   已解决指向已删条目、FAQ 候选留悬空引用）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知问题，
   本脚本只钉当前版本。 */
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
check("版本 3.5.7 多处一致", CUR === "3.5.7"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.5<em>.7</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.5.7）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("删除连带唯一辅助接线", actSrc.includes("scrubDeletedConversationRefs")
  && actSrc.includes("cascadeKnowledgeRemoved")
  && actSrc.includes("v3.5.7 失效关联自愈")
  && appSrc.includes('v.conversationStatus === "closed"')
  && appSrc.includes('selected.conversationStatus === "closed"'));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v357-"));
const port = 35700 + Math.floor(Math.random() * 80);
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
  const dbExec = (sql, ...params) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    const out = db.query(sql).all(...params);
    db.close();
    return out;
  };
  const now = Date.now();

  /* ---- A 保留清理删会话连带 ---- */
  const hb = dataOf(await action("visitorHeartbeat", {
    visitorId: "v357-visitor-a", visitorName: "访客357甲",
    url: "https://example.com/a",
  }));
  const inv = dataOf(await action("inviteVisitor",
    { ...S, visitorId: "v357-visitor-a" }));
  check("邀约发出", Boolean(inv.inviteId), JSON.stringify(inv));
  const vs = dataOf(await action("visitorStart", {
    visitorName: "访客357甲", monitorVisitorId: "v357-visitor-a",
    monitorHeartbeatToken: hb.heartbeatToken,
  }));
  check("访客建会话并关联监控行", Boolean(vs.id), JSON.stringify(vs));
  dbExec(`INSERT INTO unmatched_questions
    (question,normalized,status,count,first_at,last_at,last_conversation_id,
     related_conversation_ids,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`,
    "未匹配357甲", "未匹配357甲", "pending", 1, now, now, vs.id,
    JSON.stringify([vs.id, 999001]), now, now);
  dbExec(`INSERT INTO faq_candidates
    (question,normalized,answer,source_conversation_ids,status,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?)`,
    "候选357甲", "候选357甲", "答357", JSON.stringify([vs.id, 999002]),
    "pending", now, now);
  dbExec("UPDATE conversations SET status='closed', updated_at=? WHERE id=?",
    now - 40 * 86400000, vs.id);
  const cur = dataOf(await action("getSettings", S)).settings;
  await action("saveSettings",
    { ...S, settings: { ...cur, conversationRetentionDays: 30 } });
  const cleaned = dataOf(await action("cleanupExpiredData", S));
  check("保留清理删掉超期会话", cleaned.conversationsRemoved === 1,
    JSON.stringify(cleaned));
  check("会话行已删", dbExec("SELECT id FROM conversations WHERE id=?",
    vs.id).length === 0);
  check("访客监控关联已摘",
    dbExec("SELECT conversation_id FROM visitor_sessions WHERE visitor_id=?",
      "v357-visitor-a")[0]?.conversation_id === null);
  const umA = dbExec(`SELECT last_conversation_id, related_conversation_ids
    FROM unmatched_questions WHERE normalized='未匹配357甲'`)[0];
  check("未匹配最近会话摘除且 id 列表只摘已删",
    umA.last_conversation_id === null
    && umA.related_conversation_ids === "[999001]", JSON.stringify(umA));
  const faqA = dbExec(`SELECT source_conversation_ids FROM faq_candidates
    WHERE normalized='候选357甲'`)[0];
  check("FAQ 来源 id 列表只摘已删",
    faqA.source_conversation_ids === "[999002]", JSON.stringify(faqA));
  const lvA = dataOf(await action("listVisitors", S));
  const rowA = lvA.visitors?.find((v) => v.visitorId === "v357-visitor-a");
  check("监控页按未对话展示失效关联访客",
    rowA && rowA.hasConversation === false && rowA.conversationId === null
    && rowA.conversationStatus === null, JSON.stringify(rowA));
  /* 待回应邀请接受：新建会话+签发令牌，不进已删会话 */
  const resp = await action("respondInvite", {
    inviteId: inv.inviteId, visitorId: "v357-visitor-a",
    heartbeatToken: hb.heartbeatToken, response: "accepted",
  });
  const respData = dataOf(resp);
  check("接受邀请新建会话并签发令牌",
    !errOf(resp) && respData.conversationId > 0
    && respData.conversationId !== vs.id && Boolean(respData.visitorToken),
    errOf(resp) + JSON.stringify(respData));
  check("新会话真实存在",
    dbExec("SELECT id FROM conversations WHERE id=?",
      respData.conversationId).length === 1);

  /* ---- B 已结束可再邀约 / 进行中仍拒绝 ---- */
  const hbB = dataOf(await action("visitorHeartbeat", {
    visitorId: "v357-visitor-b", visitorName: "访客357乙",
    url: "https://example.com/b",
  }));
  const vsB = dataOf(await action("visitorStart", {
    visitorName: "访客357乙", monitorVisitorId: "v357-visitor-b",
    monitorHeartbeatToken: hbB.heartbeatToken,
  }));
  const invActive = await action("inviteVisitor",
    { ...S, visitorId: "v357-visitor-b" });
  check("进行中对话邀约仍拒绝", errOf(invActive).includes("已发起对话"),
    errOf(invActive));
  await action("updateConversation", { ...S, id: vsB.id, status: "closed" });
  const lvB = dataOf(await action("listVisitors", S));
  const rowB = lvB.visitors?.find((v) => v.visitorId === "v357-visitor-b");
  check("已结束关联保留且状态明示 closed",
    rowB?.hasConversation === true && rowB?.conversationId === vsB.id
    && rowB?.conversationStatus === "closed", JSON.stringify(rowB));
  const invB = dataOf(await action("inviteVisitor",
    { ...S, visitorId: "v357-visitor-b" }));
  check("已结束可再邀约", Boolean(invB.inviteId) && !invB.alreadyInvited,
    JSON.stringify(invB));
  const respB = dataOf(await action("respondInvite", {
    inviteId: invB.inviteId, visitorId: "v357-visitor-b",
    heartbeatToken: hbB.heartbeatToken, response: "accepted",
  }));
  check("接受再邀约新建会话不复用已结束",
    respB.conversationId > 0 && respB.conversationId !== vsB.id
    && Boolean(respB.visitorToken), JSON.stringify(respB));

  /* ---- C 存量失效关联自愈（手工挂已删 id） ---- */
  const hbC = dataOf(await action("visitorHeartbeat", {
    visitorId: "v357-visitor-c", visitorName: "访客357丙",
    url: "https://example.com/c",
  }));
  check("访客丙心跳", Boolean(hbC.heartbeatToken));
  dbExec("UPDATE visitor_sessions SET conversation_id=987654 WHERE visitor_id=?",
    "v357-visitor-c");
  const lvC = dataOf(await action("listVisitors", S));
  const rowC = lvC.visitors?.find((v) => v.visitorId === "v357-visitor-c");
  check("存量失效关联列表自愈为未对话",
    rowC?.hasConversation === false && rowC?.conversationId === null,
    JSON.stringify(rowC));
  check("存量失效关联已清库",
    dbExec("SELECT conversation_id FROM visitor_sessions WHERE visitor_id=?",
      "v357-visitor-c")[0]?.conversation_id === null);
  const invC = dataOf(await action("inviteVisitor",
    { ...S, visitorId: "v357-visitor-c" }));
  check("失效关联访客可邀约", Boolean(invC.inviteId), JSON.stringify(invC));

  /* ---- D 清演示删模板知识连带 ---- */
  const starter = dataOf(await action("loadStarter", S));
  check("载入模板知识", starter.knowledgeAdded > 0, JSON.stringify(starter));
  const demoKb = dbExec(
    "SELECT id FROM knowledge WHERE is_demo=1 ORDER BY id LIMIT 1")[0];
  dbExec(`INSERT INTO unmatched_questions
    (question,normalized,status,count,first_at,last_at,resolved_knowledge_id,
     created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    "已解决357丁", "已解决357丁", "resolved", 1, now, now, demoKb.id, now, now);
  dbExec(`INSERT INTO faq_candidates
    (question,normalized,answer,status,knowledge_id,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?)`,
    "候选357丁", "候选357丁", "答", "approved", demoKb.id, now, now);
  const cleared = dataOf(await action("clearDemo", S));
  check("清演示删模板知识", cleared.knowledge > 0, JSON.stringify(cleared));
  const umD = dbExec(`SELECT status, resolved_knowledge_id
    FROM unmatched_questions WHERE normalized='已解决357丁'`)[0];
  check("清演示后未匹配回退待处理",
    umD.status === "pending" && umD.resolved_knowledge_id === null,
    JSON.stringify(umD));
  const faqD = dbExec(`SELECT status, knowledge_id FROM faq_candidates
    WHERE normalized='候选357丁'`)[0];
  check("清演示后 FAQ 候选引用解除且审核历史保留",
    faqD.status === "approved" && faqD.knowledge_id === null,
    JSON.stringify(faqD));

  /* ---- E 导入撤销删新增条目连带 ---- */
  const csv = "问题,分类,答案,启用状态\r\n"
    + "\"导入问357戊\",\"通用\",\"导入答357戊\",\"启用\"";
  const imp = dataOf(await action("importKnowledgeCsv", { ...S, csv }));
  check("知识 CSV 导入", imp.imported === 1, JSON.stringify(imp));
  const kb = dbExec("SELECT id FROM knowledge WHERE question='导入问357戊'")[0];
  dbExec(`INSERT INTO unmatched_questions
    (question,normalized,status,count,first_at,last_at,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?)`,
    "导入问357戊", "导入问357戊", "pending", 1, now, now, now, now);
  const umE = dbExec(
    "SELECT id FROM unmatched_questions WHERE normalized='导入问357戊'")[0];
  const resolved = await action("resolveUnmatchedQuestion",
    { ...S, id: umE.id, mode: "alias", knowledgeId: kb.id });
  check("未匹配标记已解决（问法已在条目中）",
    dataOf(resolved).status === "resolved", errOf(resolved));
  dbExec(`INSERT INTO faq_candidates
    (question,normalized,answer,status,knowledge_id,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?)`,
    "候选357戊", "候选357戊", "答", "approved", kb.id, now, now);
  const undo = dataOf(await action("undoKnowledgeImport",
    { ...S, importId: imp.importId }));
  check("撤销导入删新增条目", undo.removed === 1, JSON.stringify(undo));
  const umE2 = dbExec(`SELECT status, resolved_knowledge_id
    FROM unmatched_questions WHERE id=?`, umE.id)[0];
  check("撤销后未匹配回退待处理",
    umE2.status === "pending" && umE2.resolved_knowledge_id === null,
    JSON.stringify(umE2));
  const faqE = dbExec(`SELECT knowledge_id FROM faq_candidates
    WHERE normalized='候选357戊'`)[0];
  check("撤销后 FAQ 候选引用解除", faqE.knowledge_id === null,
    JSON.stringify(faqE));
  /* 无关已解决记录不误回退 */
  const keepKb = dataOf(await action("saveKnowledge", {
    ...S, question: "保留问357己", answer: "保留答357己", category: "通用",
  }));
  const keepId = keepKb.id ?? keepKb.item?.id
    ?? dbExec("SELECT id FROM knowledge WHERE question='保留问357己'")[0]?.id;
  dbExec(`INSERT INTO unmatched_questions
    (question,normalized,status,count,first_at,last_at,resolved_knowledge_id,
     created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    "已解决357己", "已解决357己", "resolved", 1, now, now, keepId, now, now);
  const umF = dbExec(`SELECT status, resolved_knowledge_id
    FROM unmatched_questions WHERE normalized='已解决357己'`)[0];
  check("无关已解决记录不受影响",
    umF.status === "resolved" && umF.resolved_knowledge_id === keepId,
    JSON.stringify(umF));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.5.7 回归：${pass} 过 / ${fail} 败`);
process.exit(fail ? 1 : 0);
