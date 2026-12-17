/* v2.8.4 回归：客户字段自动识别（手机号/邮箱/订单号规则、只填空
   不覆盖人工值）+ 对话列表重点字段 + 按条件导出（管理员/条件/截断
   口径）+ 话术批量导入导出（去重/权限）+ 链接预览（内网拒绝、
   公网抓取用本地假公网不可行时只验拒绝与失败回 ok=false）+
   拼音首字母推导（与前端同算法在脚本内复算）。登录页未动。 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败

const root = new URL("..", import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};
const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v284-"));
const port = 28400 + Math.floor(Math.random() * 2000);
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
const errOf = (res) => (typeof res.body.error === "string" ? res.body.error : res.body.error?.message) ?? res.body.message ?? "";
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return "";
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    return dataOf(await action("login",
      { account, password: "AgentPass456!" })).sessionToken ?? "";
  }
  return first.sessionToken;
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动且版本（当前版本）", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  await action("createAccount", {
    sessionToken: admin, account: "agent284@example.com", name: "客服丙",
    role: "agent", password: "InitPass789!",
  });
  const agent = await loginAs("agent284@example.com", "InitPass789!");
  check("普通客服登录", Boolean(agent));

  /* ---- 客户字段定义 + 自动识别 ---- */
  const defIds = {};
  for (const name of ["手机号", "邮箱", "订单号"]) {
    const r = dataOf(await action("saveCustomerFieldDef",
      { sessionToken: admin, name, type: "text" }));
    defIds[name] = r.id;
  }
  check("建手机号/邮箱/订单号字段", Object.values(defIds).every(Boolean),
    JSON.stringify(defIds));

  const conv1 = dataOf(await action("visitorStart",
    { visitorName: "识别访客", channel: "网站" }));
  await action("visitorSend", {
    conversationId: conv1.id, visitorToken: conv1.visitorToken,
    body: "我的订单号：JZ20261217001，手机号 +86 138-1234-5678，邮箱 Foo.Bar@Example.COM，麻烦查一下",
  });
  const vals1 = dataOf(await action("getCustomerFieldValues",
    { sessionToken: admin, conversationId: conv1.id })).values ?? {};
  check("自动识别手机号（去 +86/分隔）", vals1[String(defIds["手机号"])] === "13812345678",
    JSON.stringify(vals1));
  check("自动识别邮箱（小写归一）", vals1[String(defIds["邮箱"])] === "foo.bar@example.com",
    JSON.stringify(vals1));
  check("自动识别订单号（标签优先）", vals1[String(defIds["订单号"])] === "JZ20261217001",
    JSON.stringify(vals1));

  // 不覆盖人工值：人工改手机号后，访客再发新号码不覆盖
  await action("setCustomerFieldValues", {
    sessionToken: admin, conversationId: conv1.id,
    values: [{ fieldId: defIds["手机号"], value: "13900001111" }],
  });
  await action("visitorSend", {
    conversationId: conv1.id, visitorToken: conv1.visitorToken,
    body: "换个号码联系我 13799998888",
  });
  const vals1b = dataOf(await action("getCustomerFieldValues",
    { sessionToken: admin, conversationId: conv1.id })).values ?? {};
  check("自动识别不覆盖人工值", vals1b[String(defIds["手机号"])] === "13900001111",
    JSON.stringify(vals1b));

  // 纯数字长串不当订单号；无标签字母数字混合串可识别
  const conv2 = dataOf(await action("visitorStart",
    { visitorName: "纯数字访客", channel: "网站" }));
  await action("visitorSend", {
    conversationId: conv2.id, visitorToken: conv2.visitorToken,
    body: "验证码是 123456789012，单号 AB12345678CD",
  });
  const vals2 = dataOf(await action("getCustomerFieldValues",
    { sessionToken: admin, conversationId: conv2.id })).values ?? {};
  check("订单号识别跳过纯数字串", vals2[String(defIds["订单号"])] === "AB12345678CD",
    JSON.stringify(vals2));

  /* ---- 对话列表重点字段 ---- */
  const list = dataOf(await action("listConversations",
    { sessionToken: admin, bucket: "all" })).conversations ?? [];
  const row1 = list.find((c) => c.id === conv1.id);
  check("列表重点字段齐全", row1?.keyFields?.phone === "13900001111"
    && row1?.keyFields?.email === "foo.bar@example.com"
    && row1?.keyFields?.orderNo === "JZ20261217001",
    JSON.stringify(row1?.keyFields));
  const detailVisitor = dataOf(await action("getConversation",
    { id: conv1.id, visitorToken: conv1.visitorToken }));
  check("访客模式不下发重点字段",
    detailVisitor.conversation?.keyFields?.phone === ""
    && detailVisitor.conversation?.keyFields?.orderNo === "",
    JSON.stringify(detailVisitor.conversation?.keyFields));

  /* ---- 按条件导出 ---- */
  const expAll = dataOf(await action("exportConversationsCsv",
    { sessionToken: admin }));
  check("导出全部含重点字段列", expAll.count >= 2
    && expAll.csv.includes("手机号,邮箱,订单号")
    && expAll.csv.includes("JZ20261217001")
    && expAll.truncated === false, JSON.stringify(expAll).slice(0, 200));
  const expOrder = dataOf(await action("exportConversationsCsv",
    { sessionToken: admin, keyField: "orderNo" }));
  check("按有订单号导出", expOrder.count === 2
    && expOrder.csv.includes("AB12345678CD"), `count=${expOrder.count}`);
  const expKw = dataOf(await action("exportConversationsCsv",
    { sessionToken: admin, keyword: "识别访客" }));
  check("按关键词导出只中一条", expKw.count === 1, `count=${expKw.count}`);
  const expChannel = dataOf(await action("exportConversationsCsv",
    { sessionToken: admin, channel: "APP" }));
  check("按渠道导出无匹配为 0", expChannel.count === 0, `count=${expChannel.count}`);
  const expAgent = await action("exportConversationsCsv",
    { sessionToken: agent });
  check("普通客服导出被拒", Boolean(errOf(expAgent)), JSON.stringify(expAgent.body));
  const expBadRange = await action("exportConversationsCsv",
    { sessionToken: admin, from: "2026-12-18", to: "2026-12-17" });
  check("导出起止倒置被拒", errOf(expBadRange).includes("开始时间"),
    JSON.stringify(expBadRange.body));

  /* ---- 话术批量导入导出 ---- */
  const imp1 = dataOf(await action("importPhrases", {
    sessionToken: agent, scope: "personal",
    items: [
      { title: "退款安抚", category: "售后", body: "退款会在 1-3 个工作日内原路退回" },
      { title: "物流查询", category: "物流", body: "我帮您确认包裹最新进度" },
      { title: "退款安抚", category: "售后", body: "退款会在 1-3 个工作日内原路退回" },
    ],
  }));
  check("批量导入去重（批内重复跳过）", imp1.added === 2 && imp1.skipped === 1,
    JSON.stringify(imp1));
  const imp2 = dataOf(await action("importPhrases", {
    sessionToken: agent, scope: "personal",
    items: [{ title: "退款安抚", category: "售后", body: "退款会在 1-3 个工作日内原路退回" }],
  }));
  check("批量导入与存量重复跳过", imp2.added === 0 && imp2.skipped === 1,
    JSON.stringify(imp2));
  const impTeamByAgent = await action("importPhrases", {
    sessionToken: agent, scope: "team",
    items: [{ title: "团队话术x", category: "通用", body: "内容x" }],
  });
  check("普通客服导入团队话术被拒", errOf(impTeamByAgent).includes("管理员"),
    JSON.stringify(impTeamByAgent.body));
  const impTeam = dataOf(await action("importPhrases", {
    sessionToken: admin, scope: "team",
    items: [{ title: "开场问候", category: "通用", body: "您好，很高兴为您服务" }],
  }));
  check("管理员导入团队话术", impTeam.added === 1, JSON.stringify(impTeam));
  const expPhrases = dataOf(await action("exportPhrases",
    { sessionToken: agent, scope: "all" }));
  check("导出可见话术（团队+本人个人）", expPhrases.csv.includes("开场问候")
    && expPhrases.csv.includes("退款安抚")
    && expPhrases.csv.startsWith("\uFEFF标题,分类,范围,内容"),
    JSON.stringify(expPhrases).slice(0, 200));
  const expPersonalOnly = dataOf(await action("exportPhrases",
    { sessionToken: admin, scope: "personal" }));
  check("管理员个人话术导出不含他人个人话术",
    !expPersonalOnly.csv.includes("退款安抚"), `count=${expPersonalOnly.count}`);

  /* ---- 拼音首字母（与前端同算法复算） ---- */
  const bounds = [["a","啊"],["b","八"],["c","擦"],["d","大"],["e","额"],
    ["f","发"],["g","嘎"],["h","哈"],["j","鸡"],["k","卡"],["l","拉"],
    ["m","妈"],["n","那"],["o","哦"],["p","趴"],["q","七"],["r","然"],
    ["s","三"],["t","他"],["w","挖"],["x","西"],["y","压"],["z","杂"]];
  const collator = new Intl.Collator("zh-u-co-pinyin");
  const initials = (text) => [...text].map((ch) => {
    let init = "a";
    for (const [letter, bound] of bounds) {
      if (collator.compare(ch, bound) >= 0) init = letter;
    }
    return init;
  }).join("");
  check("拼音首字母：退款=tk 物流=wl 发票=fp",
    initials("退款") === "tk" && initials("物流") === "wl"
    && initials("发票") === "fp",
    `${initials("退款")} ${initials("物流")} ${initials("发票")}`);

  /* ---- 链接预览 ---- */
  const prevPrivate = dataOf(await action("getLinkPreview",
    { sessionToken: admin, url: "http://127.0.0.1:3000/admin" }));
  check("链接预览拒绝内网地址", prevPrivate.ok === false,
    JSON.stringify(prevPrivate));
  const prevMeta = dataOf(await action("getLinkPreview",
    { sessionToken: admin, url: "http://169.254.169.254/latest/meta-data/" }));
  check("链接预览拒绝云元数据地址", prevMeta.ok === false,
    JSON.stringify(prevMeta));
  const prevBad = dataOf(await action("getLinkPreview",
    { sessionToken: admin, url: "javascript:alert(1)" }));
  check("链接预览拒绝非 http 协议", prevBad.ok === false,
    JSON.stringify(prevBad));
  const prevNoAuth = await action("getLinkPreview",
    { url: "https://example.com/" });
  check("链接预览须客服登录", Boolean(errOf(prevNoAuth)),
    JSON.stringify(prevNoAuth.body));
  const prevPublic = dataOf(await action("getLinkPreview",
    { sessionToken: admin, url: "https://example.com/" }));
  check("链接预览公网抓取（无外网时 ok=false 不报错）",
    typeof prevPublic.ok === "boolean" && prevPublic.host === "example.com",
    JSON.stringify(prevPublic));
  if (prevPublic.ok) {
    check("链接预览抓到标题", prevPublic.title.length > 0,
      JSON.stringify(prevPublic));
  } else {
    console.log("  （当前环境无外网，公网标题抓取未验，仅验失败不报错）");
  }
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.8.4 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
