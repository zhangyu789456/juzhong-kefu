/* v3.4.0 审计/UI/售卖回归：知识图片附件引用完整性与删除连带
   （此前 saveKnowledge 只验任意 /blobs/ 路径：聊天图/头像可挂
   FAQ 被 AI 发给访客、不存在路径假成功发破图；删条目留附件
   孤儿文件、未匹配问题假已解决、FAQ 候选悬空引用；知识/工单
   删除失败前端静默。现新挂只认 knowledge-images/ 真实文件，
   无引用附件同步删、未匹配回待处理、删除失败弹错刷新）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
check("版本 3.4.0 多处一致", CUR === "3.4.0"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.4<em>.0</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.4.0）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("附件完整性/连带/前端弹错接线",
  actSrc.includes("assertKnowledgeImageUsable")
  && actSrc.includes("deleteKnowledgeImageIfUnreferenced")
  && appSrc.includes("删除知识条目失败，请重试")
  && appSrc.includes("删除工单失败，请重试"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v340-"));
const port = 34000 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!" },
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


  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  const blobFile = (imageUrl) => join(dataDir, "blobs",
    imageUrl.replace("/blobs/", ""));

  /* 不存在/异目录路径挂附件拒绝，不假成功 */
  const ghost = await action("saveKnowledge", { ...S,
    question: "幽灵附件340", answer: "答", category: "通用", enabled: true,
    imageUrl: "/blobs/knowledge-images/nope340.png" });
  check("不存在附件路径保存拒绝", errOf(ghost).includes("重新上传"),
    JSON.stringify(ghost.body));
  const chatImg = await action("saveKnowledge", { ...S,
    question: "聊天图附件340", answer: "答", category: "通用", enabled: true,
    imageUrl: "/blobs/chat-images/1/secret340.png" });
  check("聊天图片路径挂 FAQ 拒绝（防 AI 发私聊图给访客）",
    errOf(chatImg).includes("重新上传"), JSON.stringify(chatImg.body));
  const avatarImg = await action("saveKnowledge", { ...S,
    question: "头像附件340", answer: "答", category: "通用", enabled: true,
    imageUrl: "/blobs/avatars/x340.png" });
  check("头像路径挂 FAQ 拒绝", errOf(avatarImg).includes("重新上传"),
    JSON.stringify(avatarImg.body));

  /* 真上传挂载 + 多条共用保留 + 删一条不删文件、删最后一条删文件 */
  const up1 = dataOf(await action("uploadKnowledgeImage",
    { ...S, dataBase64: PNG, mimeType: "image/png" }));
  check("真上传返回 knowledge-images 路径且文件落盘",
    up1.imageUrl?.startsWith("/blobs/knowledge-images/")
    && existsSync(blobFile(up1.imageUrl)), JSON.stringify(up1));
  const kbA = dataOf(await action("saveKnowledge", { ...S,
    question: "带图条目340甲", answer: "看图甲", category: "通用",
    enabled: true, imageUrl: up1.imageUrl }));
  const kbB = dataOf(await action("saveKnowledge", { ...S,
    question: "带图条目340乙", answer: "看图乙", category: "通用",
    enabled: true, imageUrl: up1.imageUrl }));
  check("两条共用同一附件保存成功", kbA.id > 0 && kbB.id > 0,
    JSON.stringify({ kbA, kbB }));
  await action("deleteKnowledge", { ...S, id: kbA.id });
  check("删共用条目之一附件文件保留", existsSync(blobFile(up1.imageUrl)));
  await action("deleteKnowledge", { ...S, id: kbB.id });
  check("删最后引用条目附件文件同步删除",
    !existsSync(blobFile(up1.imageUrl)));

  /* 换图删旧文件、移除附件删文件、旧客户端不带 imageUrl 保留 */
  const up2 = dataOf(await action("uploadKnowledgeImage",
    { ...S, dataBase64: PNG, mimeType: "image/png" }));
  const up3 = dataOf(await action("uploadKnowledgeImage",
    { ...S, dataBase64: PNG, mimeType: "image/png" }));
  const kbC = dataOf(await action("saveKnowledge", { ...S,
    question: "换图条目340", answer: "答", category: "通用",
    enabled: true, imageUrl: up2.imageUrl }));
  await action("saveKnowledge", { ...S, id: kbC.id,
    question: "换图条目340", answer: "答改", category: "通用",
    enabled: true });
  const listC = dataOf(await action("listKnowledge", { ...S, search: "换图条目340" }));
  check("旧客户端不带 imageUrl 保存保留附件",
    listC.items?.[0]?.imageUrl === up2.imageUrl
    && existsSync(blobFile(up2.imageUrl)), JSON.stringify(listC.items));
  await action("saveKnowledge", { ...S, id: kbC.id,
    question: "换图条目340", answer: "答改", category: "通用",
    enabled: true, imageUrl: up3.imageUrl });
  check("换图后旧附件文件删除、新文件保留",
    !existsSync(blobFile(up2.imageUrl)) && existsSync(blobFile(up3.imageUrl)));
  await action("saveKnowledge", { ...S, id: kbC.id,
    question: "换图条目340", answer: "答改", category: "通用",
    enabled: true, imageUrl: "" });
  check("移除附件后文件删除", !existsSync(blobFile(up3.imageUrl)));

  /* 未匹配问题由此条目解决后删条目：回待处理不假已解决 */
  await stopServer();
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const umId = db.query(`INSERT INTO unmatched_questions
    (question, normalized, reason, status, count, first_at, last_at,
     related_conversation_ids, created_at, updated_at)
    VALUES ('未匹配340', '未匹配340', 'no_match', 'pending', 2, ?, ?, '[]', ?, ?)
    RETURNING id`).get(now, now, now, now).id;
  const faqId = db.query(`INSERT INTO faq_candidates
    (question, normalized, answer, category, source_type,
     source_conversation_ids, occurrences, status, knowledge_id, created_at, updated_at)
    VALUES ('候选340', '候选340', '答', '通用', 'local_rule', '[]', 1,
     'approved', ?, ?, ?) RETURNING id`).get(kbC.id, now, now).id;
  db.close();
  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  const S2 = { sessionToken: admin2 };
  const resolved = dataOf(await action("resolveUnmatchedQuestion",
    { ...S2, id: umId, mode: "alias", knowledgeId: kbC.id }));
  check("未匹配问题加为条目问法已解决",
    resolved.status === "resolved" && resolved.knowledgeId === kbC.id,
    JSON.stringify(resolved));
  await action("deleteKnowledge", { ...S2, id: kbC.id });
  const umAfter = dataOf(await action("listUnmatchedQuestions",
    { ...S2, status: "all", search: "未匹配340" }));
  const umRow = (umAfter.items ?? []).find((x) => x.id === umId);
  check("删解决条目后未匹配回待处理、引用清空",
    umRow?.status === "pending" && umRow?.resolvedKnowledgeId == null
    && umAfter.counts?.pending >= 1, JSON.stringify(umAfter));
  await stopServer();
  const db2 = new Database(join(dataDir, "juzhong.db"), { readonly: true });
  const faqRow = db2.query(
    "SELECT status, knowledge_id FROM faq_candidates WHERE id = ?").get(faqId);
  db2.close();
  check("FAQ 候选悬空引用解除、审核历史保留",
    faqRow?.status === "approved" && faqRow?.knowledge_id == null,
    JSON.stringify(faqRow));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.4.0 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
