// v4.2.7 回归：知识条目版本历史与恢复。
// 改前实测（v4.2.6 本地服务）：活动答案「满100减50」误改
// 成「满100减5」后旧答案无处找回，listKnowledgeVersions/
// restoreKnowledgeVersion 均 400 未知接口，删除后条目消失。
// 现迁移 0051 触发器自动留修改前快照（全部写入口同口径，
// 命中递增与演示模板不留档），可恢复旧版、误删可找回。
// 运行前先 build。
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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
check("package.json 版本 4.2.7", JSON.parse(read("package.json")).version === "4.2.7");
check("update-core CURRENT_VERSION 4.2.7",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.2.7"'));
const site = read("website/index.html");
check("官网 v4.2.7 与 v4.2<em>.7</em> 且无旧版",
  site.includes("v4.2.7") && site.includes("v4.2<em>.7</em>") && !site.includes("4.2.6"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.2.7、迁移至 0051",
  readme.includes("当前版本：**v4.2.7**") && readme.includes("## v4.2.7 发布说明")
  && readme.includes("迁移 0051_knowledge_versions.sql"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.2.7",
  actions.indexOf('version: "4.2.7"') > 0
  && actions.indexOf('version: "4.2.7"') < actions.indexOf('version: "4.2.6"'));
check("AGENTS.md v4.2.7 口径行",
  read("AGENTS.md").includes("（v4.2.7）：知识条目版本历史唯一口径"));
check("迁移 0051 双份同步且含双触发器",
  existsSync(join(root, "drizzle/0051_knowledge_versions.sql"))
  && existsSync(join(root, "migrations/0051_knowledge_versions.sql"))
  && read("drizzle/0051_knowledge_versions.sql")
    === read("migrations/0051_knowledge_versions.sql")
  && read("drizzle/0051_knowledge_versions.sql")
    .includes("knowledge_version_on_update")
  && read("drizzle/0051_knowledge_versions.sql")
    .includes("knowledge_version_on_delete")
  && read("drizzle/0051_knowledge_versions.sql").includes("OLD.is_demo = 0"));
check("服务端三动作+操作人回填+历史图片引用保留",
  actions.includes("listKnowledgeVersions: defineAction")
  && actions.includes("listDeletedKnowledge: defineAction")
  && actions.includes("restoreKnowledgeVersion: defineAction")
  && actions.includes("stampKnowledgeVersionOperator")
  && actions.includes("历史版本快照引用的 FAQ 图片保留"));
const runner = read("server/src/runner.ts");
check("runner 只读登记版本历史两列表",
  runner.includes('"listKnowledgeVersions", "listDeletedKnowledge"'));
const app = read("client/src/App.tsx");
check("前端版本历史+已删除条目入口",
  app.includes("版本历史") && app.includes("已删除条目（可找回）")
  && app.includes("restoreKnowledgeVersion"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v427-"));
const port = 42770 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => r.body.error ?? "";
async function loginAs(account, password) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword: "NewPass427!",
      confirmPassword: "NewPass427!" });
  }
  return l.sessionToken;
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass427!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.2.7", health?.version === "4.2.7", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass427!");
  const S = { sessionToken: admin };
  const kbItem = async (q) => dataOf(await action("listKnowledge",
    { ...S, search: q })).items?.[0];
  const historyOf = async (id) => dataOf(await action("listKnowledgeVersions",
    { ...S, knowledgeId: id }));

  // A：新建无历史；误改后旧版留档（改前 400 未知接口）
  const future = new Date(Date.now() + 30 * 86400000).toISOString();
  const created = dataOf(await action("saveKnowledge", { ...S,
    question: "双十一优惠券怎么领427", answer: "满100减50，活动到11月11日427",
    category: "活动", enabled: true, aliases: ["优惠券领取427"],
    expiresAt: future }));
  const kid = created.id;
  const h0 = await historyOf(kid);
  check("新建条目历史为空、current 回读",
    kid > 0 && h0.total === 0 && h0.current?.answer.includes("满100减50"),
    JSON.stringify(h0));
  await action("saveKnowledge", { ...S, id: kid,
    question: "双十一优惠券怎么领427", answer: "满100减5（误改）427",
    category: "活动", enabled: true, aliases: ["优惠券领取427"],
    expiresAt: future });
  const h1 = await historyOf(kid);
  check("误改后旧版留档含原答案/别名/有效期/操作人（改前无处找回）",
    h1.total === 1 && h1.items[0].action === "update"
    && h1.items[0].answer.includes("满100减50")
    && h1.items[0].aliases.includes("优惠券领取427")
    && h1.items[0].expiresAt === future
    && h1.items[0].operator.length > 0,
    JSON.stringify(h1.items));
  const firstVersionId = h1.items[0].versionId;

  // B：原样保存不留档；启停切换留档
  await action("saveKnowledge", { ...S, id: kid,
    question: "双十一优惠券怎么领427", answer: "满100减5（误改）427",
    category: "活动", enabled: true, aliases: ["优惠券领取427"],
    expiresAt: future });
  check("内容原样保存不刷版本", (await historyOf(kid)).total === 1);
  await action("saveKnowledge", { ...S, id: kid,
    question: "双十一优惠券怎么领427", answer: "满100减5（误改）427",
    category: "活动", enabled: false });
  const h2 = await historyOf(kid);
  check("停用切换留修改前版本（启用态+误改答案）",
    h2.total === 2 && h2.items[0].enabled === true
    && h2.items[0].answer.includes("误改"),
    JSON.stringify(h2.items[0]));

  // C：恢复首版；当前版自动留档可再撤销；重复恢复同版拒绝
  const restored = await action("restoreKnowledgeVersion",
    { ...S, knowledgeId: kid, versionId: firstVersionId });
  const itemC = await kbItem("双十一优惠券怎么领427");
  check("恢复首版找回原答案/启用/别名/有效期",
    restored.status === 200 && dataOf(restored).recreated === false
    && itemC?.answer.includes("满100减50") && itemC?.enabled === true
    && itemC?.aliases.includes("优惠券领取427")
    && itemC?.expiresAt === future,
    `${JSON.stringify(restored.body)} ${JSON.stringify(itemC)}`);
  const h3 = await historyOf(kid);
  check("恢复本身留当前版（停用+误改）可再撤销",
    h3.total === 3 && h3.items[0].enabled === false
    && h3.items[0].answer.includes("误改"),
    JSON.stringify(h3.items[0]));
  const again = await action("restoreKnowledgeVersion",
    { ...S, knowledgeId: kid, versionId: firstVersionId });
  check("恢复与当前相同版本拒绝不假成功",
    errOf(again).includes("与当前内容相同"), JSON.stringify(again.body));

  // D：访客命中只涨命中数、不刷版本
  const hitsBefore = (await kbItem("双十一优惠券怎么领427"))?.hits ?? 0;
  const vD = dataOf(await action("visitorStart", { visitorName: "活动访客427" }));
  await action("visitorSend", { conversationId: vD.id,
    visitorToken: vD.visitorToken, body: "双十一优惠券怎么领427" });
  const itemD = await kbItem("双十一优惠券怎么领427");
  check("AI 命中涨命中数但不留版本",
    itemD.hits > hitsBefore && (await historyOf(kid)).total === 3,
    `hits ${hitsBefore}->${itemD.hits}`);

  // E：CSV 导入覆盖同样留档（触发器全入口同口径），操作人留空
  const csv = "问题,分类,答案,启用状态\r\n"
    + '"双十一优惠券怎么领427","活动","导入覆盖的答案427","启用"';
  const imp = dataOf(await action("importKnowledgeCsv",
    { ...S, csv, mode: "overwrite" }));
  const h4 = await historyOf(kid);
  check("CSV 导入覆盖留修改前版本、操作人留空标导入/系统",
    imp.overwritten === 1 && h4.total === 4
    && h4.items[0].answer.includes("满100减50")
    && h4.items[0].operator === "",
    `${JSON.stringify(imp)} ${JSON.stringify(h4.items[0])}`);

  // F：误删进已删除列表，按原编号+原命中找回
  const hitsAtDelete = (await kbItem("双十一优惠券怎么领427")).hits;
  await action("deleteKnowledge", { ...S, id: kid });
  const deleted = dataOf(await action("listDeletedKnowledge", { ...S }));
  const delItem = (deleted.items ?? []).find((x) => x.knowledgeId === kid);
  check("误删后已删除列表可见删除前快照（改前直接消失）",
    Boolean(delItem) && delItem.action === "delete"
    && delItem.answer.includes("导入覆盖的答案427")
    && delItem.operator.length > 0,
    JSON.stringify(deleted.items));
  const hDel = await historyOf(kid);
  check("已删除条目历史仍可查、current 为空",
    hDel.current === null && hDel.total === 5, JSON.stringify(hDel.total));
  const recreated = await action("restoreKnowledgeVersion",
    { ...S, knowledgeId: kid, versionId: delItem.versionId });
  const itemF = await kbItem("双十一优惠券怎么领427");
  check("找回误删条目：原编号/原命中/内容完整",
    dataOf(recreated).recreated === true && itemF?.id === kid
    && itemF?.hits === hitsAtDelete
    && itemF?.answer.includes("导入覆盖的答案427"),
    `${JSON.stringify(recreated.body)} ${JSON.stringify(itemF)}`);
  const deleted2 = dataOf(await action("listDeletedKnowledge", { ...S }));
  check("找回后不再出现在已删除列表",
    !(deleted2.items ?? []).some((x) => x.knowledgeId === kid));

  // G：问法已被其它条目占用时恢复拒绝并指明
  const g1 = dataOf(await action("saveKnowledge", { ...S,
    question: "退款多久到账427", answer: "3个工作日427",
    category: "售后", enabled: true })).id;
  await action("deleteKnowledge", { ...S, id: g1 });
  const g2 = dataOf(await action("saveKnowledge", { ...S,
    question: "退款多久到账427", answer: "7个工作日427",
    category: "售后", enabled: true })).id;
  const delG = (dataOf(await action("listDeletedKnowledge", { ...S })).items ?? [])
    .find((x) => x.knowledgeId === g1);
  const clash = await action("restoreKnowledgeVersion",
    { ...S, knowledgeId: g1, versionId: delG.versionId });
  check("同问法已被新条目占用时恢复拒绝、不建重复条目",
    g2 > 0 && errOf(clash).includes("已在知识条目"),
    JSON.stringify(clash.body));

  // H：普通客服无版本历史入口（仅管理员）
  await action("createAccount", { ...S, account: "agent427@example.com",
    name: "客服427", role: "agent", password: "InitPass427!" });
  const agentTok = await loginAs("agent427@example.com", "InitPass427!");
  const agentHist = await action("listKnowledgeVersions",
    { sessionToken: agentTok, knowledgeId: kid });
  const agentRestore = await action("restoreKnowledgeVersion",
    { sessionToken: agentTok, knowledgeId: kid, versionId: firstVersionId });
  check("普通客服查看/恢复版本历史均被拒",
    errOf(agentHist).includes("只有管理员")
    && errOf(agentRestore).includes("只有管理员"),
    `${JSON.stringify(agentHist.body)} ${JSON.stringify(agentRestore.body)}`);

  // I：演示模板不留档（改答案转正不留、删除不进已删除列表）
  await action("loadDemo", S);
  const demoKb = (dataOf(await action("listKnowledge", { ...S })).items ?? [])
    .filter((x) => x.isDemo);
  check("演示模板知识样本存在", demoKb.length >= 2, `demoKb=${demoKb.length}`);
  if (demoKb.length >= 2) {
    const [dEdit, dDelete] = demoKb;
    await action("saveKnowledge", { ...S, id: dEdit.id,
      question: dEdit.question, answer: `${dEdit.answer}（已改427）`,
      category: dEdit.category, enabled: true });
    check("模板改内容转正不留版本（旧版是模板本身）",
      (await historyOf(dEdit.id)).total === 0);
    await action("deleteKnowledge", { ...S, id: dDelete.id });
    const deleted3 = dataOf(await action("listDeletedKnowledge", { ...S }));
    check("演示模板删除不进已删除列表、不留档",
      !(deleted3.items ?? []).some((x) => x.knowledgeId === dDelete.id)
      && (await historyOf(dDelete.id)).total === 0);
  }
  // J：图片附件随版本恢复；移除图片后文件因历史引用保留
  const PNG427 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  const up427 = dataOf(await action("uploadKnowledgeImage",
    { ...S, dataBase64: PNG427, mimeType: "image/png" }));
  const imgKb = dataOf(await action("saveKnowledge", { ...S,
    question: "带图说明427", answer: "看图427", category: "通用",
    enabled: true, imageUrl: up427.imageUrl })).id;
  await action("saveKnowledge", { ...S, id: imgKb,
    question: "带图说明427", answer: "看图427", category: "通用",
    enabled: true, imageUrl: "" });
  const imgFile = join(work, "data", "blobs",
    up427.imageUrl.replace(/^\/blobs\//, ""));
  check("移除图片后文件因历史版本引用保留（不删成破图）",
    existsSync(imgFile), imgFile);
  const imgHist = await historyOf(imgKb);
  const imgRestore = await action("restoreKnowledgeVersion",
    { ...S, knowledgeId: imgKb, versionId: imgHist.items[0].versionId });
  const imgItem = await kbItem("带图说明427");
  check("恢复旧版带回图片附件且未明示缺失",
    dataOf(imgRestore).imageDropped === false
    && imgItem?.imageUrl === up427.imageUrl,
    `${JSON.stringify(imgRestore.body)} ${JSON.stringify(imgItem)}`);
} finally {
  if (proc) proc.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
