// v4.0.2 回归：图片已提取文字不被重新提取失败清掉。
// 改前实测（v4.0.1 本地服务）：访客图片已成功提取文字后，
// OCR 未启用 / 启用未配置地址 / Webhook 调用失败三条路径再调
// extractImageText，ocrText 全部被清、状态打回 disabled/
// not_configured/failed，全文搜索命中由 1 条变 0 条。现已有
// 文字时保留 done+原文字并明示本次未重新提取/失败原因；原本
// 无文字时三状态如实回报不变；撤回仍清文字与搜索。
// 注：成功重新提取需公网 https OCR Webhook，本地无法真实调用，
// 成功覆盖分支未在本脚本实测（finishOcr 成功写形状未改）。
// 已提取状态以 finishOcr 成功落库的写形状播种（同 test-v366）。
// 运行前先 bun run build。
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync } from "node:fs";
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
check("package.json 版本 4.0.2", JSON.parse(read("package.json")).version === "4.0.2");
check("update-core CURRENT_VERSION 4.0.2",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.0.2"'));
const site = read("website/index.html");
check("官网 v4.0.2 与 v4.0<em>.2</em> 且无旧版",
  site.includes("v4.0.2") && site.includes("v4.0<em>.2</em>") && !site.includes("v4.0.1"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.0.2",
  readme.includes("当前版本：**v4.0.2**") && readme.includes("## v4.0.2 发布说明")
  && readme.includes("drizzle/0001–0044"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.0.2",
  actions.indexOf('version: "4.0.2"') > 0
  && actions.indexOf('version: "4.0.2"') < actions.indexOf('version: "4.0.1"'));
check("AGENTS.md v4.0.2 口径行",
  read("AGENTS.md").includes("（v4.0.2）：图片已提取文字保留唯一口径"));
check("extractImageText 描述含 v4.0.2 保留口径",
  actions.includes("已有成功提取文字时本次未提取/失败保留原文字与 done 状态并明示，成功重新提取才覆盖（v4.0.2）"));
check("finishOcr 失败保留既有文字接线",
  actions.includes("case when ${schema.messages.ocrText} <> '' then 'done' else 'failed' end")
  && actions.includes("ocrText: result.ok ? result.text : sql`${schema.messages.ocrText}`"));
const app = read("client/src/App.tsx");
check("前端设置页 OCR 说明明示失败不清已提取文字",
  app.includes("已成功提取的文字不会因停用、未配置或")
  && app.includes("重新提取失败被清掉，只有成功重新提取才覆盖"));
check("OCR 规则文档同步保留口径",
  read("docs/图片文字提取规则.md").includes("已成功提取的文字是留存证据（v4.0.2）"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言 ----
const work = mkdtempSync(join(tmpdir(), "juzhong-v402-"));
const dataDir = join(work, "data");
const port = 40260 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
    INITIAL_ADMIN_PASSWORD: "TestPass123!", RATE_LIMIT_AUTH_PER_MIN: "1000" },
  stdio: ["ignore", "pipe", "pipe"] });
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const dbExec = (sql, ...params) => {
  const db = new Database(join(dataDir, "juzhong.db"));
  const out = db.query(sql).all(...params);
  db.close();
  return out;
};
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
try {
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.0.2", health?.version === "4.0.2", JSON.stringify(health));
  const login = dataOf(await action("login", { account: "admin", password: "TestPass123!" }));
  await action("changeAccountPassword", { sessionToken: login.sessionToken,
    currentPassword: "TestPass123!", newPassword: "AdminPass456!",
    confirmPassword: "AdminPass456!" });
  const S = { sessionToken: login.sessionToken };
  const savePatch = async (patch) => {
    const cur = dataOf(await action("getSettings", { ...S })).settings;
    return action("saveSettings", { ...S, settings: { ...cur, ...patch } });
  };
  const vs = dataOf(await action("visitorStart", { visitorName: "OCR访客402" }));
  check("访客建会话", Boolean(vs.id && vs.visitorToken), JSON.stringify(vs).slice(0, 200));
  const mkImg = async (word) => {
    const img = dataOf(await action("sendImageMessage", {
      conversationId: vs.id, visitorToken: vs.visitorToken,
      senderRole: "visitor", dataBase64: PNG, mimeType: "image/png" }));
    if (word) {
      // finishOcr 成功落库写形状：此前已成功提取
      dbExec("UPDATE messages SET ocr_status='done', ocr_text=?, ocr_at=? WHERE id=?",
        word, Date.now(), img.messageId);
    }
    return img.messageId;
  };
  const readMsg = async (id) => {
    const conv = dataOf(await action("getConversation", { ...S, id: vs.id }));
    return (conv.messages ?? []).find((m) => m.id === id);
  };
  const search = async (kw) => dataOf(await action("searchAll", { ...S, keyword: kw }));
  const extract = async (id) =>
    dataOf(await action("extractImageText", { ...S, conversationId: vs.id, messageId: id }));

  /* 1 OCR 未启用（默认）：已有文字保留，无文字如实 disabled */
  const id1 = await mkImg("订单号独特词402甲");
  check("已提取文字可搜（改前基线）", (await search("订单号独特词402甲")).total === 1);
  const r1 = await extract(id1);
  const m1 = await readMsg(id1);
  check("未启用重新提取保留文字与 done 并明示",
    r1.status === "done" && r1.ocrText === "订单号独特词402甲"
    && r1.message.includes("未启用") && r1.message.includes("已保留此前提取的文字")
    && m1?.ocrStatus === "done" && m1?.ocrText === "订单号独特词402甲",
    JSON.stringify([r1, m1?.ocrStatus, m1?.ocrText]));
  check("未启用后搜索仍命中（改前 0 条）",
    (await search("订单号独特词402甲")).total === 1);
  const idNo1 = await mkImg("");
  const rNo1 = await extract(idNo1);
  check("无文字未启用仍如实 disabled 不编造",
    rNo1.status === "disabled" && rNo1.ocrText === "", JSON.stringify(rNo1));

  /* 2 OCR 启用未配置地址：已有文字保留，无文字如实 not_configured */
  await savePatch({ ocrEnabled: true, ocrWebhookUrl: "" });
  const id2 = await mkImg("发票独特词402乙");
  const r2 = await extract(id2);
  const m2 = await readMsg(id2);
  check("未配置重新提取保留文字与 done 并明示",
    r2.status === "done" && r2.ocrText === "发票独特词402乙"
    && r2.message.includes("未配置") && r2.message.includes("已保留此前提取的文字")
    && m2?.ocrStatus === "done" && m2?.ocrText === "发票独特词402乙",
    JSON.stringify([r2, m2?.ocrStatus, m2?.ocrText]));
  const idNo2 = await mkImg("");
  const rNo2 = await extract(idNo2);
  check("无文字未配置仍如实 not_configured",
    rNo2.status === "not_configured" && rNo2.ocrText === "", JSON.stringify(rNo2));

  /* 3 OCR 已配置但 Webhook 失败（内网地址被 SSRF 拒绝） */
  await savePatch({ ocrEnabled: true, ocrWebhookUrl: "https://127.0.0.1:9/ocr" });
  const id3 = await mkImg("保修卡独特词402丙");
  const r3 = await extract(id3);
  const m3 = await readMsg(id3);
  check("Webhook 失败保留文字与 done 并明示原因",
    r3.status === "done" && r3.ocrText === "保修卡独特词402丙"
    && r3.message.includes("重新提取失败") && r3.message.includes("已保留此前提取的文字")
    && m3?.ocrStatus === "done" && m3?.ocrText === "保修卡独特词402丙",
    JSON.stringify([r3, m3?.ocrStatus, m3?.ocrText]));
  check("Webhook 失败后搜索仍命中（改前 0 条）",
    (await search("保修卡独特词402丙")).total === 1);
  const idNo3 = await mkImg("");
  const rNo3 = await extract(idNo3);
  check("无文字 Webhook 失败仍如实 failed",
    rNo3.status === "failed" && rNo3.ocrText === "", JSON.stringify(rNo3));

  /* 4 原图不可读：已有文字保留 */
  const id4 = await mkImg("收货单独特词402丁");
  const imgUrl = dbExec("SELECT image_url FROM messages WHERE id=?", id4)[0]?.image_url ?? "";
  const blobPath = join(dataDir, `.${imgUrl}`);
  check("原图文件存在可删模拟不可读", imgUrl.startsWith("/blobs/") && existsSync(blobPath), imgUrl);
  unlinkSync(blobPath);
  const r4 = await extract(id4);
  const m4 = await readMsg(id4);
  check("原图不可读保留文字与 done 并明示",
    r4.status === "done" && r4.ocrText === "收货单独特词402丁"
    && r4.message.includes("原图已不可读") && r4.message.includes("已保留此前提取的文字")
    && m4?.ocrStatus === "done" && m4?.ocrText === "收货单独特词402丁",
    JSON.stringify([r4, m4?.ocrStatus, m4?.ocrText]));

  /* 5 存量不一致（有文字但状态 failed）未启用时自愈 done 不清文 */
  await savePatch({ ocrEnabled: false, ocrWebhookUrl: "" });
  const id5 = await mkImg("存量独特词402戊");
  dbExec("UPDATE messages SET ocr_status='failed' WHERE id=?", id5);
  const r5 = await extract(id5);
  const m5 = await readMsg(id5);
  check("存量有文字状态异常自愈 done 保留原文",
    r5.status === "done" && r5.ocrText === "存量独特词402戊"
    && m5?.ocrStatus === "done" && m5?.ocrText === "存量独特词402戊",
    JSON.stringify([r5, m5?.ocrStatus, m5?.ocrText]));

  /* 6 访客侧不下发提取文字（原路径不回退） */
  const convVisitor = dataOf(await action("getConversation",
    { id: vs.id, visitorToken: vs.visitorToken }));
  const mv = (convVisitor.messages ?? []).find((m) => m.id === id1);
  check("访客侧不下发提取状态与文字",
    mv?.ocrStatus === "" && mv?.ocrText === "", JSON.stringify(mv));

  /* 7 撤回仍清提取文字与搜索（主动删除口径不变） */
  const recall = await action("recallMessage", {
    visitorToken: vs.visitorToken, messageId: id1, conversationId: vs.id });
  check("访客撤回图片成功", recall.status === 200, JSON.stringify(recall.body));
  check("撤回后提取文字不再可搜",
    (await search("订单号独特词402甲")).total === 0);
} finally {
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  rmSync(work, { recursive: true, force: true });
}
console.log(`test-v402: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
