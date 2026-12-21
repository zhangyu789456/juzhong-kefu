// v4.5.1 回归：工单附件（售后发票/破损照片/检测报告挂
// 工单跟进）。改前实测（v4.5.0 本地服务）：建售后工单后
// 调 uploadTicketAttachment/listTicketAttachments/
// deleteTicketAttachment 均回 400 未知接口、工单页无附件
// 入口，证据散在会话文件消息里。现三动作增删查、合并迁
// 入保留单、删单/清演示/擦除连带清理。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync, mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.5.1",
  JSON.parse(read("package.json")).version === "4.5.1");
check("update-core CURRENT_VERSION 4.5.1",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.5.1"'));
const site = read("website/index.html");
check("官网 v4.5.1 与 v4.5<em>.1</em> 且无旧版、含工单附件说明",
  site.includes("v4.5.1") && site.includes("v4.5<em>.1</em>")
  && !site.includes("v4.5.0") && site.includes("工单附件"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.5.1、迁移至 0065",
  readme.includes("当前版本：**v4.5.1**")
  && readme.includes("## v4.5.1 发布说明")
  && readme.includes("0065_ticket_attachments.sql"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.5.1",
  actions.indexOf('version: "4.5.1"') > 0
  && actions.indexOf('version: "4.5.1"')
    < actions.indexOf('version: "4.5.0"'));
check("AGENTS.md v4.5.1 口径行",
  read("AGENTS.md").includes("（v4.5.1）：工单附件唯一口径"));
check("唯一口径接线（三动作+附件表+合并迁入+列表计数）",
  actions.includes("uploadTicketAttachment: defineAction")
  && actions.includes("listTicketAttachments: defineAction")
  && actions.includes("deleteTicketAttachment: defineAction")
  && actions.includes("movedAttachments")
  && actions.includes("attachmentCount"));
check("迁移 0065 双份一致",
  read("drizzle/0065_ticket_attachments.sql")
    === read("migrations/0065_ticket_attachments.sql")
  && read("drizzle/0065_ticket_attachments.sql")
    .includes("CREATE TABLE IF NOT EXISTS ticket_attachments"));
const runner = read("server/src/runner.ts");
check("runner 审计标签与只读登记",
  runner.includes('uploadTicketAttachment: "上传工单附件"')
  && runner.includes('deleteTicketAttachment: "删除工单附件"')
  && runner.includes('"listTicketAttachments"'));
const app = read("client/src/App.tsx");
check("前端附件区+上传入口+附件徽标接线",
  app.includes("TicketAttachments")
  && app.includes("api.uploadTicketAttachment")
  && app.includes("api.listTicketAttachments")
  && app.includes("上传附件")
  && app.includes("附件 {t.attachmentCount}"));
check("登录页尺寸未动",
  app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800")
  && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v451-"));
const port = 45100 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 240);
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword,
      confirmPassword: newPassword });
  }
  return l.sessionToken;
}
const b64 = (buf) => Buffer.from(buf).toString("base64");
const PDF = b64("%PDF-1.4 invoice-451");
const PNG = b64(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]));
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port),
      DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass451!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) health = await r.json();
    } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.5.1", health?.version === "4.5.1",
    JSON.stringify(health));
  const S = { sessionToken: await loginAs(
    "admin", "TestPass451!", "NewPass451!") };
  await action("createAccount", { ...S,
    account: "a451@example.com", name: "客服甲451",
    role: "agent", password: "AgentInit451!" });
  await action("createAccount", { ...S,
    account: "b451@example.com", name: "客服乙451",
    role: "agent", password: "AgentInit451!" });
  const A = { sessionToken: await loginAs(
    "a451@example.com", "AgentInit451!", "AgentPass451!") };
  const B = { sessionToken: await loginAs(
    "b451@example.com", "AgentInit451!", "AgentPass451!") };
  const list = async (who = S, extra = {}) =>
    dataOf(await action("listTickets",
      { ...who, includeDemo: true, ...extra })).items ?? [];
  const byId = async (id, who = S) =>
    (await list(who)).find((t) => t.id === id);
  const mk = async (who, args) =>
    dataOf(await action("saveTicket", { ...who, ...args })).id;
  const up = (who, ticketId, fileName, dataBase64) =>
    action("uploadTicketAttachment", { ...who, ticketId, fileName, dataBase64 });
  const atts = async (who, ticketId) =>
    dataOf(await action("listTicketAttachments", { ...who, ticketId }));

  // 主场景：甲认领售后单，乙不能传、访客无入口，甲传发票+照片
  const t1 = await mk(A, { title: "破损换货451",
    description: "客户寄回破损照片与发票", contact: "13800000451",
    priority: "高" });
  await action("claimTicket", { ...A, id: t1, agentName: "客服甲451" });
  const byOtherUp = await up(B, t1, "发票451.pdf", PDF);
  check("普通客服不能给他人名下工单传附件",
    byOtherUp.status >= 400 && errOf(byOtherUp).includes("认领"),
    errOf(byOtherUp));
  const visitorUp = await up({}, t1, "发票451.pdf", PDF);
  const visitorList = await action("listTicketAttachments", { ticketId: t1 });
  const visitorDel = await action("deleteTicketAttachment", { id: 1 });
  check("访客无附件上传/列表/删除入口",
    [visitorUp, visitorList, visitorDel].every((r) => r.status >= 400),
    [visitorUp, visitorList, visitorDel].map(errOf).join(" | "));
  const upPdf = dataOf(await up(A, t1, "发票451.pdf", PDF));
  const upPng = dataOf(await up(A, t1, "破损照片451.png", PNG));
  check("负责人上传 PDF 发票与 PNG 照片成功",
    upPdf.ok === true && upPdf.total === 1
    && upPng.ok === true && upPng.total === 2
    && upPdf.attachment.fileName === "发票451.pdf"
    && upPdf.attachment.uploadedBy === "客服甲451"
    && upPdf.attachment.fileUrl.includes("/blobs/ticket-files/"),
    JSON.stringify([upPdf, upPng]).slice(0, 300));
  const dl = await fetch(`${base}${upPdf.attachment.fileUrl}`);
  const dlText = await dl.text();
  const unsigned = await fetch(
    `${base}${upPdf.attachment.fileUrl.split("?")[0]}`);
  check("签名地址可下载原文、无签名拒绝",
    dl.status === 200 && dlText.includes("invoice-451")
    && unsigned.status !== 200,
    `${dl.status}/${unsigned.status}`);
  const listByB = await atts(B, t1);
  check("登录客服可见附件列表（文件名/大小/上传者）",
    listByB.total === 2 && listByB.limit === 20
    && listByB.items.some((a) => a.fileName === "破损照片451.png"),
    JSON.stringify(listByB).slice(0, 300));
  check("列表附件数徽标数据与搜索认附件文件名",
    (await byId(t1))?.attachmentCount === 2
    && (await list(S, { search: "破损照片451" }))
      .some((t) => t.id === t1));
  check("上传记处理记录",
    (await byId(t1))?.events.some(
      (e) => e.detail.includes("上传了附件「发票451.pdf」")));

  // 类型/魔数/大小边界
  const exe = await up(A, t1, "工具451.exe", b64("MZxxxx"));
  const html = await up(A, t1, "页面451.html", b64("<html>x</html>"));
  const disguised = await up(A, t1, "假发票451.pdf", PNG);
  const empty = await up(A, t1, "空451.pdf", "");
  const big = await up(A, t1, "大451.pdf",
    b64(Buffer.concat([Buffer.from("%PDF-"),
      Buffer.alloc(5 * 1024 * 1024)])));
  check("可执行/网页/伪装扩展名/空文件/超 5MB 全拒绝且不落行",
    [exe, html, disguised, empty, big].every((r) => r.status >= 400)
    && (await atts(A, t1)).total === 2,
    [exe, html, disguised, empty, big].map(errOf).join(" | "));

  // 删除权限：乙删甲的被拒，甲删自己的成功且文件消失
  const pdfId = upPdf.attachment.id;
  const delByOther = await action("deleteTicketAttachment",
    { ...B, id: pdfId });
  check("非上传者非负责人不能删附件",
    delByOther.status >= 400 && errOf(delByOther).includes("上传者"),
    errOf(delByOther));
  const delOwn = dataOf(await action("deleteTicketAttachment",
    { ...A, id: pdfId }));
  const dlAfterDel = await fetch(`${base}${upPdf.attachment.fileUrl}`);
  check("上传者删自己的附件成功、文件同步删除、记处理记录",
    delOwn.deleted === true && dlAfterDel.status !== 200
    && (await atts(A, t1)).total === 1
    && (await byId(t1))?.events.some(
      (e) => e.detail.includes("删除了附件「发票451.pdf」")),
    JSON.stringify(delOwn));
  const delAgain = dataOf(await action("deleteTicketAttachment",
    { ...A, id: pdfId }));
  check("重复删除回 deleted:false 不报错",
    delAgain.ok === true && delAgain.deleted === false);

  // 未认领工单：乙可传，甲（非上传者非负责人）不能删，管理员可删
  const t2 = await mk(S, { title: "未认领451" });
  const upByB = dataOf(await up(B, t2, "检测报告451.pdf", PDF));
  const delByA = await action("deleteTicketAttachment",
    { ...A, id: upByB.attachment.id });
  const delByAdmin = dataOf(await action("deleteTicketAttachment",
    { ...S, id: upByB.attachment.id }));
  check("未认领单可上传、他人附件不可删、管理员可删",
    upByB.ok === true && delByA.status >= 400
    && delByAdmin.deleted === true,
    errOf(delByA));

  // 单工单上限 20
  const t3 = await mk(S, { title: "上限451" });
  let filled = 0;
  for (let i = 0; i < 20; i++) {
    const r = dataOf(await up(S, t3, `附件451-${i}.txt`, b64(`note ${i}`)));
    if (r.ok) filled++;
  }
  const overLimit = await up(S, t3, "附件451-20.txt", b64("note 20"));
  check("单工单 20 个上限、第 21 个拒绝",
    filled === 20 && overLimit.status >= 400
    && errOf(overLimit).includes("上限")
    && (await atts(S, t3)).total === 20,
    errOf(overLimit));

  // 合并迁入：源单 2 个附件并入保留单，源单清空且不可再传
  const src = await mk(S, { title: "重复售后451（源）" });
  await up(S, src, "源发票451.pdf", PDF);
  await up(S, src, "源照片451.png", PNG);
  const tgt = await mk(S, { title: "重复售后451（保留）" });
  await up(S, tgt, "保留单附件451.pdf", PDF);
  const merged = dataOf(await action("mergeTickets",
    { ...S, sourceId: src, targetId: tgt }));
  const tgtAtts = await atts(S, tgt);
  const srcAtts = await atts(S, src);
  const upMerged = await up(S, src, "补传451.pdf", PDF);
  check("合并附件迁入保留单计数、源单清空、已合并不可再传",
    merged.movedAttachments === 2 && tgtAtts.total === 3
    && tgtAtts.items.some((a) => a.fileName === "源发票451.pdf")
    && srcAtts.total === 0
    && upMerged.status >= 400 && errOf(upMerged).includes("已合并")
    && (await byId(tgt))?.attachmentCount === 3,
    JSON.stringify(merged));

  // CSV 附件数列 + 整份导回不重复（附件列不认）
  const csv = dataOf(await action("exportTicketsCsv", { ...S }));
  check("工单 CSV 含附件数列与值",
    csv.csv?.includes("附件数") && csv.csv?.includes(",3,"),
    (csv.csv ?? "").slice(0, 300));
  const reimport = dataOf(await action("importTicketsCsv",
    { ...S, csv: csv.csv }));
  check("CSV 整份导回跳过已有工单（附件数列不影响往返）",
    reimport.imported === 0 && reimport.skipped >= 1,
    JSON.stringify(reimport));

  // 删工单连带删附件行与文件
  const db = new Database(join(work, "data", "juzhong.db"));
  const tgtKeys = db.query(
    "SELECT blob_key FROM ticket_attachments WHERE ticket_id = ?")
    .all(tgt).map((r) => r.blob_key);
  check("删单前附件文件在磁盘",
    tgtKeys.length === 3 && tgtKeys.every((k) =>
      existsSync(join(work, "data", "blobs", k))));
  await action("deleteTicket", { ...S, id: tgt });
  const rowsAfterDel = db.query(
    "SELECT COUNT(*) AS c FROM ticket_attachments WHERE ticket_id = ?")
    .get(tgt).c;
  check("删工单连带删附件行与文件",
    rowsAfterDel === 0 && tgtKeys.every((k) =>
      !existsSync(join(work, "data", "blobs", k))));

  // 演示隔离：演示工单附件随清演示删除，真实附件保留
  const nowMs = Date.now();
  const demoTicket = Number(db.query(
    "INSERT INTO tickets (title, is_demo, created_at, updated_at) VALUES ('演示工单451', 1, ?, ?) RETURNING id")
    .get(nowMs, nowMs).id);
  const demoUp = dataOf(await up(S, demoTicket, "演示附件451.pdf", PDF));
  const demoKey = db.query(
    "SELECT blob_key FROM ticket_attachments WHERE ticket_id = ?")
    .get(demoTicket)?.blob_key;
  await action("clearDemo", S);
  const demoRows = db.query(
    "SELECT COUNT(*) AS c FROM ticket_attachments WHERE ticket_id = ?")
    .get(demoTicket).c;
  check("清演示删演示附件行与文件、真实附件保留",
    demoUp.ok === true && demoRows === 0
    && demoKey && !existsSync(join(work, "data", "blobs", demoKey))
    && (await atts(A, t1)).total === 1);

  // 客户擦除：关联工单附件预览计数并连带删除
  const conv = dataOf(await action("visitorStart",
    { visitorName: "擦除客户451", memberId: "M451",
      contact: "13800000452" }));
  const eraseTicket = await mk(S, { title: "擦除客户工单451",
    conversationId: conv.id, contact: "13800000452" });
  await up(S, eraseTicket, "客户发票451.pdf", PDF);
  const eraseKey = db.query(
    "SELECT blob_key FROM ticket_attachments WHERE ticket_id = ?")
    .get(eraseTicket)?.blob_key;
  const preview = dataOf(await action("previewCustomerErasure",
    { ...S, customerKey: "member:m451" }));
  const erased = dataOf(await action("eraseCustomerData",
    { ...S, customerKey: "member:m451", confirmName: "擦除客户451" }));
  const eraseRows = db.query(
    "SELECT COUNT(*) AS c FROM ticket_attachments WHERE ticket_id = ?")
    .get(eraseTicket).c;
  check("擦除预览报附件计数、执行连带删行与文件",
    preview.ticketAttachments === 1
    && erased.ticketAttachments === 1 && eraseRows === 0
    && eraseKey && !existsSync(join(work, "data", "blobs", eraseKey))
    && !(await byId(eraseTicket)),
    JSON.stringify([preview, erased]).slice(0, 300));

  // 审计：上传/删除进审计，只记编号不记文件名
  const audit = dataOf(await action("listAuditLogs",
    { ...S, search: "工单附件" }));
  const auditText = JSON.stringify(audit);
  check("附件上传/删除进审计且不记文件名",
    (audit.items ?? []).some((x) => x.action === "uploadTicketAttachment")
    && (audit.items ?? []).some((x) => x.action === "deleteTicketAttachment")
    && !auditText.includes("发票451")
    && !auditText.includes("破损照片451"),
    auditText.slice(0, 400));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
