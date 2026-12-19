/* v3.6.4 审计/UI/售卖回归：敏感词全部停用不再复活内置词表
   （改前实测：18 枚种子词停到只剩 1 枚时其余词确实不命中，
   停掉最后一枚后全部复活——界面显示全部已停用，客服发送
   「私下转账」仍 needConfirm、访客消息仍记敏感词日志；
   只剩一枚已停用自定义词时同样复活。根源是 loadSensitiveWords
   按「启用行数为 0」回落内置词表，而非「词库删空」）。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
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
check("版本 3.6.4 多处一致", CUR === "3.6.4"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.6<em>.4</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.6.4）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("敏感词回落只认删空接线",
  actSrc.includes("rows.filter((r) => r.enabled === 1)")
  && !actSrc.includes("where(eq(schema.sensitiveWords.enabled, 1))")
  && appSrc.includes("全部停用即不再检测；把词库删空才会回落内置词表"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v364-"));
const port = 36400 + Math.floor(Math.random() * 80);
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

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const first = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" }));
  let admin = first.sessionToken;
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: admin,
      currentPassword: "TestPass123!", newPassword: "AgentPass456!",
      confirmPassword: "AgentPass456!" });
    admin = dataOf(await action("login",
      { account: "admin", password: "AgentPass456!" })).sessionToken;
  }
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const dbExec = (sql, ...params) => {
    const db = new Database(join(dataDir, "juzhong.db"));
    const out = db.query(sql).all(...params);
    db.close();
    return out;
  };
  const conv = dataOf(await action("visitorStart",
    { visitorName: "敏感词访客364" }));
  check("访客建会话", Boolean(conv.id && conv.visitorToken),
    JSON.stringify(conv));
  const agentProbe = async (text) => dataOf(await action("agentSend",
    { ...S, conversationId: conv.id, body: text }));
  const logTotal = async () =>
    dataOf(await action("listSensitiveLogs", S)).total;

  /* ---- A 初始种子词启用中 ---- */
  const list0 = dataOf(await action("listSensitiveWords", S));
  check("初始种子词 18 枚全启用", list0.grandTotal === 18
    && list0.words.filter((w) => w.enabled).length === 18,
    JSON.stringify({ grandTotal: list0.grandTotal }));
  const hit0 = await agentProbe("请私下转账给我364甲");
  check("启用中客服发送命中弹确认", hit0.needConfirm === true
    && hit0.hits?.includes("私下转账"), JSON.stringify(hit0));

  /* ---- B 停到只剩最后一枚 ---- */
  const last = list0.words[list0.words.length - 1];
  for (const w of list0.words.slice(0, -1)) {
    await action("setSensitiveWordEnabled", { ...S, id: w.id, enabled: false });
  }
  const onlyLastOff = await agentProbe("请私下转账给我364乙");
  check("只剩最后一枚时已停用词不命中", onlyLastOff.needConfirm === false
    && onlyLastOff.ok === true && (onlyLastOff.hits ?? []).length === 0,
    JSON.stringify(onlyLastOff));
  const lastHit = await agentProbe(`you ${last.word} 364`);
  check("最后一枚启用词仍命中", lastHit.needConfirm === true
    && lastHit.hits?.includes(last.word), JSON.stringify(lastHit));

  /* ---- C 全部停用：不再复活（改前此处全命中） ---- */
  await action("setSensitiveWordEnabled",
    { ...S, id: last.id, enabled: false });
  const list1 = dataOf(await action("listSensitiveWords", S));
  check("全部停用后词库仍有 18 行、启用 0",
    list1.grandTotal === 18
    && list1.words.filter((w) => w.enabled).length === 0,
    JSON.stringify({ grandTotal: list1.grandTotal }));
  const allOff1 = await agentProbe("请私下转账给我364丙");
  check("全部停用客服发送不再弹确认", allOff1.needConfirm === false
    && allOff1.ok === true && (allOff1.hits ?? []).length === 0,
    JSON.stringify(allOff1));
  const allOff2 = await agentProbe(`you ${last.word} 364 again`);
  check("全部停用最后一枚也不复活", allOff2.needConfirm === false
    && (allOff2.hits ?? []).length === 0, JSON.stringify(allOff2));
  const logsBefore = await logTotal();
  await action("visitorSend", { conversationId: conv.id,
    visitorToken: conv.visitorToken, body: "我要私下转账364丁" });
  check("全部停用访客消息不记敏感词日志",
    (await logTotal()) === logsBefore,
    JSON.stringify({ logsBefore }));
  const visitorMsg = dbExec(
    "SELECT sensitive_hits FROM messages WHERE conversation_id = ? AND sender = 'visitor' ORDER BY id DESC LIMIT 1",
    conv.id)[0];
  check("全部停用访客消息无敏感词标记",
    !visitorMsg?.sensitive_hits, JSON.stringify(visitorMsg));

  /* ---- D 重新启用单枚：只检测该枚 ---- */
  const transferWord = list1.words.find((w) => w.word === "私下转账");
  await action("setSensitiveWordEnabled",
    { ...S, id: transferWord.id, enabled: true });
  const reHit = await agentProbe("请私下转账给我364戊");
  check("重启用单枚恢复命中", reHit.needConfirm === true
    && reHit.hits?.length === 1 && reHit.hits.includes("私下转账"),
    JSON.stringify(reHit));
  const reOther = await agentProbe(`you ${last.word} 364 third`);
  check("重启用单枚不带回其余内置词", reOther.needConfirm === false
    && (reOther.hits ?? []).length === 0, JSON.stringify(reOther));
  await action("setSensitiveWordEnabled",
    { ...S, id: transferWord.id, enabled: false });
  const offAgain = await agentProbe("请私下转账给我364己");
  check("再次全部停用仍不检测", offAgain.needConfirm === false
    && (offAgain.hits ?? []).length === 0, JSON.stringify(offAgain));

  /* ---- E 删空词库：按文案回落内置 ---- */
  for (const w of list1.words) {
    await action("deleteSensitiveWord", { ...S, id: w.id });
  }
  const list2 = dataOf(await action("listSensitiveWords", S));
  check("删空后词库为 0", list2.grandTotal === 0,
    JSON.stringify({ grandTotal: list2.grandTotal }));
  const fallbackHit = await agentProbe("请私下转账给我364庚");
  check("删空回落内置词表命中", fallbackHit.needConfirm === true
    && fallbackHit.hits?.includes("私下转账"),
    JSON.stringify(fallbackHit));

  /* ---- F 只剩一枚已停用自定义词：同样不复活 ---- */
  const custom = dataOf(await action("saveSensitiveWord",
    { ...S, word: "自定义违禁词364", category: "违规" }));
  check("添加自定义敏感词", Boolean(custom.id), JSON.stringify(custom));
  const customHit = await agentProbe("这是自定义违禁词364啊");
  check("自定义词启用中命中", customHit.needConfirm === true
    && customHit.hits?.includes("自定义违禁词364"),
    JSON.stringify(customHit));
  const builtinGone = await agentProbe("请私下转账给我364辛");
  check("自维护词库后内置词不再检测", builtinGone.needConfirm === false
    && (builtinGone.hits ?? []).length === 0, JSON.stringify(builtinGone));
  await action("setSensitiveWordEnabled",
    { ...S, id: custom.id, enabled: false });
  const soleOffCustom = await agentProbe("这是自定义违禁词364呀");
  check("唯一自定义词停用后不命中", soleOffCustom.needConfirm === false
    && (soleOffCustom.hits ?? []).length === 0,
    JSON.stringify(soleOffCustom));
  const soleOffBuiltin = await agentProbe("请私下转账给我364壬");
  check("唯一行已停用不复活内置词表", soleOffBuiltin.needConfirm === false
    && (soleOffBuiltin.hits ?? []).length === 0,
    JSON.stringify(soleOffBuiltin));
  await action("deleteSensitiveWord", { ...S, id: custom.id });
  const fallbackAgain = await agentProbe("请私下转账给我364癸");
  check("删掉最后一行回落内置词表", fallbackAgain.needConfirm === true
    && fallbackAgain.hits?.includes("私下转账"),
    JSON.stringify(fallbackAgain));

  console.log(`\n结果：${pass} 通过，${fail} 失败`);
  if (fail) process.exitCode = 1;
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
