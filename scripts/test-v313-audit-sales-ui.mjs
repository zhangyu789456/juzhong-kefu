/* v3.1.3 审计/UI/售卖回归：标签身份大小写统一（筛选/计数/导出/
   抽检/打标去重同口径）。登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行。 */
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
check("版本 3.1.3 多处一致", CUR === "3.1.3"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.1<em>.3</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("标签身份口径已改",
  actSrc.includes("function dedupeTagList")
  && actSrc.includes("lower(replace(replace(replace(replace(replace(${cv.tags}")
  && actSrc.includes("tagDisplay")
  && appSrc.includes("t.toLowerCase() === tagFilter.toLowerCase()"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v313-"));
const port = 31300 + Math.floor(Math.random() * 90);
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
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  const mk = async (name, tags) => {
    const started = dataOf(await action("visitorStart",
      { visitorName: name, channel: "网站" }));
    await action("updateConversation", { ...S, id: started.id, tags });
    return started.id;
  };
  const a = await mk("标签甲313", "VIP,物流");
  const b = await mk("标签乙313", "vip");
  await mk("标签丙313", "普通");

  const byLower = dataOf(await action("listConversations",
    { ...S, tag: "vip", includeDemo: false }));
  const byUpper = dataOf(await action("listConversations",
    { ...S, tag: "VIP", includeDemo: false }));
  check("标签筛选大小写不敏感（vip/VIP 均命中两条）",
    byLower.total === 2 && byUpper.total === 2,
    JSON.stringify([byLower.total, byUpper.total]));
  const vipKeys = Object.entries(byLower.counts?.tags ?? {})
    .filter(([k]) => k.toLowerCase() === "vip");
  check("标签计数合并一枚（VIP+vip 合计 2）",
    vipKeys.length === 1 && vipKeys[0][1] === 2,
    JSON.stringify(byLower.counts?.tags));

  const exp = dataOf(await action("exportConversationsCsv",
    { ...S, tag: "vIp" }));
  check("导出按标签大小写不敏感",
    exp.count === 2 && exp.csv.includes("标签甲313")
    && exp.csv.includes("标签乙313") && !exp.csv.includes("标签丙313"),
    JSON.stringify(exp.count));

  await action("updateConversation", { ...S, id: a, tags: "VIP,vip, Vip" });
  const detailA = dataOf(await action("getConversation", { ...S, id: a }));
  check("手工改标签大小写去重保留先出现写法",
    (detailA.conversation?.tags ?? "") === "VIP",
    JSON.stringify(detailA.conversation?.tags));

  const batch = dataOf(await action("batchUpdateConversations",
    { ...S, ids: [b], action: "addTags", tags: "VIP" }));
  const detailB = dataOf(await action("getConversation", { ...S, id: b }));
  check("批量打标签不叠大小写重复份",
    batch.succeeded?.includes(b)
    && (detailB.conversation?.tags ?? "") === "vip",
    JSON.stringify([batch, detailB.conversation?.tags]));

  const rule = dataOf(await action("saveQaSampleRule", { ...S,
    name: "标签抽检313", type: "tag", tag: "vIp", enabled: true }));
  const sampled = dataOf(await action("runQaSampling",
    { ...S, ruleId: rule.id }));
  check("质检按标签抽检大小写不敏感",
    rule.id > 0 && sampled.sampled?.includes(a)
    && sampled.sampled?.includes(b),
    JSON.stringify([rule, sampled]).slice(0, 400));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.1.3 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
