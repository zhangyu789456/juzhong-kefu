/* v3.6.5 审计/UI/售卖回归：黑名单双键解除连带整组
   （改前实测：拉黑同时有会员标识 VIP365 与联系方式
   13800000365 的访客写两条记录，设置页解除联系方式条
   后界面报「已解除拦截，该访客可重新咨询」，以同一
   会员标识/联系方式再发起咨询仍被统一提示拒绝——
   另一条会员标识记录还在拦。根源是 blockVisitor 双键
   各记一条、unblockVisitor 只删一条）。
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
check("版本 3.6.5 多处一致", CUR === "3.6.5"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.6<em>.5</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.6.5）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("迁移 0042 双份一致", read("drizzle/0042_blocklist_group.sql")
  === read("migrations/0042_blocklist_group.sql")
  && read("drizzle/0042_blocklist_group.sql").includes("block_group"));
check("黑名单连带接线", actSrc.includes("blockGroup")
  && actSrc.includes("remainingSameName")
  && appSrc.includes("连带 ${item.groupSize} 条")
  && appSrc.includes("可能仍被拦截，请逐条解除"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v365-"));
const port = 36500 + Math.floor(Math.random() * 80);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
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
  const list = async () => dataOf(await action("listBlocklist", S));

  /* ---- A 双键拉黑解除一条连带整组 ---- */
  const convA = dataOf(await action("visitorStart",
    { visitorName: "双键访客365", contact: "13800000365", memberId: "VIP365" }));
  check("双键访客建会话", Boolean(convA.id), JSON.stringify(convA));
  const blockA = dataOf(await action("blockVisitor",
    { ...S, conversationId: convA.id, reason: "骚扰", days: 0 }));
  check("双键拉黑写两条", blockA.keys?.length === 2 && !blockA.nameOnly,
    JSON.stringify(blockA));
  const listA = await list();
  check("两条同组 groupSize=2", listA.grandTotal === 2
    && listA.items.every((i) => i.groupSize === 2), JSON.stringify(listA));
  const blockedA = await action("visitorStart",
    { visitorName: "双键访客365", contact: "13800000365", memberId: "VIP365" });
  check("拉黑后不能再发起咨询", blockedA.status !== 200
    || Boolean(blockedA.body.error), JSON.stringify(blockedA.body));
  const contactRow = listA.items.find((i) => i.keyType === "contact");
  const unA = dataOf(await action("unblockVisitor", { ...S, id: contactRow.id }));
  check("解除一条连带整组 removedCount=2", unA.removedCount === 2
    && unA.remainingSameName === 0, JSON.stringify(unA));
  check("解除后黑名单为空", (await list()).grandTotal === 0);
  const againA = dataOf(await action("visitorStart",
    { visitorName: "双键访客365", contact: "13800000365", memberId: "VIP365" }));
  check("解除后真能重新咨询", Boolean(againA.id), JSON.stringify(againA));

  /* ---- B 只按联系方式再拉黑不拆散原组 ---- */
  const convB1 = dataOf(await action("visitorStart",
    { visitorName: "合并访客365", contact: "13800001365", memberId: "VIP1365" }));
  const convB2 = dataOf(await action("visitorStart",
    { visitorName: "合并访客乙365", contact: "13800001365" }));
  await action("blockVisitor",
    { ...S, conversationId: convB1.id, reason: "骚扰", days: 0 });
  const blockB2 = dataOf(await action("blockVisitor",
    { ...S, conversationId: convB2.id, reason: "改天数", days: 7 }));
  check("只按联系方式再拉黑一条", blockB2.keys?.length === 1,
    JSON.stringify(blockB2));
  const listB = await list();
  check("再拉黑不拆组仍 groupSize=2", listB.grandTotal === 2
    && listB.items.every((i) => i.groupSize === 2), JSON.stringify(listB));
  const memberRowB = listB.items.find((i) => i.keyType === "member");
  const unB = dataOf(await action("unblockVisitor", { ...S, id: memberRowB.id }));
  check("解除会员条连带联系方式条", unB.removedCount === 2
    && (await list()).grandTotal === 0, JSON.stringify(unB));

  /* ---- C 存量无组记录诚实计数 ---- */
  dbExec(`INSERT INTO visitor_blocklist
    (key_type, block_key, block_group, display_name, reason, created_by, expires_at, created_at)
    VALUES ('member', 'vip2365', '', '存量访客365', '旧版拉黑', '我', NULL, ?),
           ('contact', '13800002365', '', '存量访客365', '旧版拉黑', '我', NULL, ?)`,
    Date.now(), Date.now());
  const listC = await list();
  check("存量无组 groupSize=1", listC.grandTotal === 2
    && listC.items.every((i) => i.groupSize === 1), JSON.stringify(listC));
  const legacyContact = listC.items.find((i) => i.keyType === "contact");
  const unC1 = dataOf(await action("unblockVisitor",
    { ...S, id: legacyContact.id }));
  check("存量解除一条只删一条并报剩余 1", unC1.removedCount === 1
    && unC1.remainingSameName === 1, JSON.stringify(unC1));
  const stillBlocked = await action("visitorStart",
    { visitorName: "存量访客365", contact: "13800002365", memberId: "VIP2365" });
  check("存量剩余一条仍拦截（提示属实）", stillBlocked.status !== 200
    || Boolean(stillBlocked.body.error), JSON.stringify(stillBlocked.body));
  const legacyMember = (await list()).items[0];
  const unC2 = dataOf(await action("unblockVisitor",
    { ...S, id: legacyMember.id }));
  check("存量第二条解除后剩余 0", unC2.removedCount === 1
    && unC2.remainingSameName === 0, JSON.stringify(unC2));
  const againC = dataOf(await action("visitorStart",
    { visitorName: "存量访客365", contact: "13800002365", memberId: "VIP2365" }));
  check("存量全解除后能重新咨询", Boolean(againC.id), JSON.stringify(againC));

  /* ---- D 按名拉黑单条与幂等解除 ---- */
  const convD = dataOf(await action("visitorStart",
    { visitorName: "按名访客365" }));
  const blockD = dataOf(await action("blockVisitor",
    { ...S, conversationId: convD.id, reason: "", days: 0 }));
  check("按名拉黑一条", blockD.nameOnly === true && blockD.keys?.length === 1,
    JSON.stringify(blockD));
  const rowD = (await list()).items[0];
  const unD = dataOf(await action("unblockVisitor", { ...S, id: rowD.id }));
  check("按名解除单条", unD.removedCount === 1
    && unD.remainingSameName === 0, JSON.stringify(unD));
  const unNone = dataOf(await action("unblockVisitor", { ...S, id: 999999 }));
  check("解除不存在记录幂等", unNone.ok === true
    && unNone.removedCount === 0, JSON.stringify(unNone));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.6.5: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
