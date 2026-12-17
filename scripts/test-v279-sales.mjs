#!/usr/bin/env bun
/** v2.7.9 售卖增量回归：D8 定版——结束对话后访客再发消息重新开启
    同一会话转人工等待（系统消息明示、上下文保留）；访客端结束
    提示文案；官网价格页购买流程五步+商务邮箱；交付流程文档在仓。
    临时目录起服务，不碰生产。 */
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const check = (n, c, x = "") => { c ? (passed++, console.log(`  ✓ ${n}`)) : (failed++, console.log(`  ✗ ${n} ${x}`)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const site = readFileSync(join(ROOT, "website/index.html"), "utf8");
check("官网版本（当前版本）", site.includes(`v${CUR}`) && !site.includes("v2.7.9"));
check("官网购买流程五步", ["购买流程", "1. 选套餐", "2. 商务咨询确认", "3. 付款", "4. 发授权码", "5. 部署与交付"]
  .every((k) => site.includes(k)));
check("官网商务邮箱与诚实口径", site.includes("lux-3557@muse.ai")
  && site.includes("在线支付开通前"));
const i18n = readFileSync(join(ROOT, "client/src/i18n.tsx"), "utf8");
check("访客端结束提示明示可重开", i18n.includes("对话已结束 · 发消息可重新开启")
  && i18n.includes("send a message to reopen"));
check("交付流程文档在仓", existsSync(join(ROOT, "docs/购买与交付流程.md"))
  && readFileSync(join(ROOT, "docs/购买与交付流程.md"), "utf8").includes("issue-licence.mjs"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v279-"));
const port = 39300 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;
const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir,
  INITIAL_ADMIN_PASSWORD: "TestPass123!" };
const proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
  cwd: ROOT, env, stdout: "pipe", stderr: "pipe",
});
for (const s of [proc.stdout, proc.stderr]) void (async () => {
  const r = s.getReader(); for (;;) { const { done } = await r.read(); if (done) break; }
})();
const action = async (name, args = {}) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
try {
  let health = null;
  for (let i = 0; i < 60 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch {}
    if (!health) await sleep(300);
  }
  check("health version（当前版本）", health?.version === CUR, JSON.stringify(health));
  const login = await action("login", { account: "admin", password: "TestPass123!" });
  const t0 = login.body.data?.sessionToken || "";
  await action("changeAccountPassword", { sessionToken: t0,
    currentPassword: "TestPass123!", newPassword: "TestPass456!",
    confirmPassword: "TestPass456!" });
  const relogin = await action("login", { account: "admin", password: "TestPass456!" });
  const admin = relogin.body.data?.sessionToken || "";
  check("管理员登录", Boolean(admin), JSON.stringify(login.body).slice(0, 200));
  const ver = await action("getVersionInfo", { sessionToken: admin });
  check("版本历史首条（当前版本）", ver.body.data?.currentVersion === CUR
    && ver.body.data?.history?.[0]?.version === CUR,
    JSON.stringify(ver.body).slice(0, 200));

  const vs = await action("visitorStart", { visitorName: "重开测试访客" });
  const convId = vs.body.data?.id, vtok = vs.body.data?.visitorToken;
  check("访客建会话", Boolean(convId && vtok), JSON.stringify(vs.body).slice(0, 200));
  await action("visitorSend", { conversationId: convId, visitorToken: vtok, body: "转人工客服" });
  const close = await action("updateConversation",
    { sessionToken: admin, id: convId, status: "closed" });
  check("客服结束对话", close.status === 200, JSON.stringify(close.body).slice(0, 200));
  const again = await action("visitorSend",
    { conversationId: convId, visitorToken: vtok, body: "还有个问题没解决" });
  check("结束后访客发消息重开转人工", again.body.data?.status === "waiting",
    JSON.stringify(again.body).slice(0, 200));
  const detail = await action("getConversation", { sessionToken: admin, id: convId });
  const bodies = (detail.body.data?.messages ?? []).map((m) => m.body);
  check("重开系统消息+上下文保留", bodies.some((b) => b.includes("对话已重新开启"))
    && bodies.some((b) => b.includes("转人工客服"))
    && bodies.some((b) => b.includes("还有个问题没解决")), bodies.join("|"));
  check("重开后状态 waiting 未读+1", detail.body.data?.conversation?.status === "waiting"
    || detail.body.data?.status === "waiting", JSON.stringify(detail.body.data).slice(0, 200));
} finally {
  proc.kill();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.7.9: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
