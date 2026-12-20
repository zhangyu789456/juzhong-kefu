// v4.1.4 回归：客服回复草稿按会话保留。
// 改前实测（v4.1.3 本地服务）：两位访客同时等待时，工作台
// 源码为全会话共用一个 draft 状态、切会话 effect 直接
// setDraft("") 清空，无按会话草稿存储、无列表草稿标记；
// 工单备注早已按工单独立保存，回复草稿漏了。客服给甲写
// 一半长回复切去处理乙，回来草稿全丢；AI 润色/建议异步
// 返回时若已切会话，结果填进当前会话输入框，有误发风险。
// 现草稿按会话存本页内存（不落 localStorage、不上传），
// 发送/敏感词确认/润色/建议捕获发起会话，列表标「草稿」，
// 正在输入只认最近 12 秒有改动。运行前先 build。
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`ok - ${name}`); }
  else { failed++; console.log(`FAIL - ${name} ${extra}`); }
};
const read = (p) => readFileSync(join(root, p), "utf8");

// ---- 静态断言 ----
check("package.json 版本 4.1.4", JSON.parse(read("package.json")).version === "4.1.4");
check("update-core CURRENT_VERSION 4.1.4",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.1.4"'));
const site = read("website/index.html");
check("官网 v4.1.4 与 v4.1<em>.4</em> 且无旧版",
  site.includes("v4.1.4") && site.includes("v4.1<em>.4</em>") && !site.includes("v4.1.3"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.1.4、无新迁移",
  readme.includes("当前版本：**v4.1.4**") && readme.includes("## v4.1.4 发布说明")
  && readme.includes("drizzle/0001–0045"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.1.4",
  actions.indexOf('version: "4.1.4"') > 0
  && actions.indexOf('version: "4.1.4"') < actions.indexOf('version: "4.1.3"'));
check("AGENTS.md v4.1.4 口径行",
  read("AGENTS.md").includes("（v4.1.4）：回复草稿唯一口径"));

const app = read("client/src/App.tsx");
const i18n = read("client/src/i18n.tsx");
// 工作台区（Workbench 函数内）单独核查，避免访客端同名 draft 干扰
const wbStart = app.indexOf("function Workbench(");
const wb = app.slice(wbStart, app.indexOf("function VisitorPreview", wbStart) > 0
  ? app.indexOf("function VisitorPreview", wbStart) : undefined);
check("草稿按会话存储、当前草稿按 selected 取",
  wb.includes("draftsByConversation")
  && wb.includes("draftsByConversation[selected] ?? \"\"")
  && wb.includes("const setDraftFor = (conversationId: number | null, text: string)"));
check("切会话不再清草稿",
  !wb.includes('setShowProfile(false); setDraft("");')
  && wb.includes("切会话不再清草稿"));
check("草稿上限 50 个会话、当前会话不淘汰、空草稿删键",
  wb.includes("while (keys.length > 50)")
  && wb.includes("Number(k) !== conversationId")
  && wb.includes("delete next[conversationId]"));
check("草稿不落 localStorage（工作台草稿区无持久化）",
  !/draftsByConversation[\s\S]{0,400}localStorage/.test(wb));
check("草稿模块级内存仓按客服归属、切页重挂载恢复",
  app.includes("let agentDraftStore")
  && wb.includes("agentDraftStore.owner === currentUser.agentName")
  && wb.includes("agentDraftStore = { owner: currentUser.agentName, drafts: next }"));
check("发送捕获发起会话、成功只清该会话草稿",
  wb.includes("conversationId: v.conversationId, body: v.body")
  && wb.includes('setDraftFor(v.conversationId, "");')
  && wb.includes("conversationId: sensitiveAlert.conversationId"));
check("润色/建议捕获发起会话、只写回原会话",
  wb.includes("api.polishReply({ text: v.text, conversationId: v.conversationId })")
  && wb.includes("setDraftFor(v.conversationId, r.text)")
  && wb.includes("已润色并存回原会话草稿")
  && wb.includes("suggest.variables?.conversationId ?? selected"));
check("列表行草稿标记只标有草稿不露正文",
  wb.includes("draftsByConversation[c.id]?.trim()")
  && wb.includes("{t.draftBadge}")
  && i18n.includes('draftBadge: "草稿"')
  && i18n.includes('draftBadge: "Draft"'));
check("正在输入只认最近 12 秒改动、切回旧草稿不假报",
  app.includes("lastEditRef")
  && app.includes("Date.now() - lastEditRef.current.at < 12000")
  && (app.match(/useTypingReport\((selected|convId), draft,/g) ?? []).length === 3);
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v414-"));
const port = 41470 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const start = () => {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass414!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
};
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
async function loginAs(account, password) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword: "NewPass414!",
      confirmPassword: "NewPass414!" });
  }
  return { token: l.sessionToken, name: l.user?.agentName ?? "" };
}
try {
  start();
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.1.4", health?.version === "4.1.4", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass414!");
  const S = { sessionToken: admin.token };
  const settings = dataOf(await action("getSettings", S)).settings;
  await action("saveSettings", { ...S, settings: { ...settings, aiMode: "off" } });

  // A：两位访客同时等待（改前草稿丢失的场景前提）
  const a = dataOf(await action("visitorStart", { visitorName: "草稿甲414" }));
  const b = dataOf(await action("visitorStart", { visitorName: "草稿乙414" }));
  check("两位访客同时进等待队列",
    a.status === "waiting" && b.status === "waiting" && a.id !== b.id,
    JSON.stringify([a.status, b.status]));

  // B：构建产物含草稿标记与润色存回文案（前端逻辑已打包上线口径）
  const html = await (await fetch(`${base}/`)).text();
  const asset = html.match(/assets\/main-[^"]+\.js/)?.[0];
  check("首页引用主 JS 包", Boolean(asset), html.slice(0, 200));
  const js = asset ? await (await fetch(`${base}/${asset}`)).text() : "";
  check("构建产物含草稿标记文案（中英）",
    js.includes("有未发送草稿，切回该会话可继续写")
    && js.includes("Unsent draft"));
  check("构建产物含润色存回原会话文案",
    js.includes("已润色并存回原会话草稿，切回该会话可继续发送"));

  // C：服务端行为不变——接待甲并回复，乙不受影响仍等待
  await action("updateConversation", { ...S, id: a.id, status: "active",
    assignee: admin.name, intent: "accept" });
  const sent = dataOf(await action("agentSend", { ...S, conversationId: a.id,
    body: "甲您好，订单已帮您核对", agentName: admin.name }));
  check("客服回复甲送达", sent.delivered === true, JSON.stringify(sent).slice(0, 200));
  const bView = dataOf(await action("getConversation", { ...S, id: b.id })).conversation ?? {};
  check("乙会话仍等待、无甲的回复串入",
    bView.status === "waiting"
    && !(bView.messages ?? []).some((m) => String(m.body).includes("订单已帮您核对")),
    JSON.stringify(bView.status));

  // D：版本清单首条 4.1.4
  const ver = dataOf(await action("getVersionInfo", S));
  const history = ver.history ?? ver.versions ?? [];
  check("getVersionInfo 首条 4.1.4",
    (ver.currentVersion ?? ver.version) === "4.1.4"
    || history[0]?.version === "4.1.4",
    JSON.stringify(ver).slice(0, 200));
} finally {
  proc?.kill();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
