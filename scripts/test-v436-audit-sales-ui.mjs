// v4.3.6 回归：数据备份管理进设置页 + 备份操作进审计。
// 改前实测（v4.3.5 本地服务）：前端对 /admin/backup 零引用，
// 管理员在产品里无备份入口；POST 备份与校验都成功后操作审计
// 仍只有登录/改密两条，备份/校验/越权尝试不留痕。
// 现设置「数据备份」分组直达既有宿主接口（状态/立即备份/
// 校验最新/主密钥提醒，不提供下载整库），两接口 POST 尝试
// 成功失败统一落审计。运行前先 build。
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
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
check("package.json 版本 4.3.6", JSON.parse(read("package.json")).version === "4.3.6");
check("update-core CURRENT_VERSION 4.3.6",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.3.6"'));
const site = read("website/index.html");
check("官网 v4.3.6 与 v4.3<em>.6</em> 且无旧版",
  site.includes("v4.3.6") && site.includes("v4.3<em>.6</em>")
  && !site.includes("v4.3.5"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.3.6、无迁移至 0055",
  readme.includes("当前版本：**v4.3.6**")
  && readme.includes("## v4.3.6 发布说明")
  && readme.includes("drizzle/0001–0055 不变"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.3.6",
  actions.indexOf('version: "4.3.6"') > 0
  && actions.indexOf('version: "4.3.6"') < actions.indexOf('version: "4.3.5"'));
check("AGENTS.md v4.3.6 口径行",
  read("AGENTS.md").includes("（v4.3.6）：数据备份管理唯一口径"));
check("无新迁移 0056",
  !existsSync(join(root, "drizzle/0056_backup.sql"))
  && !existsSync(join(root, "migrations/0056_backup.sql")));
const runner = read("server/src/runner.ts");
check("备份审计标签与两接口接线",
  runner.includes('manualBackup: "手动备份数据"')
  && runner.includes('verifyBackup: "校验备份与恢复演练"')
  && (runner.match(/recordAuditLog\("manualBackup"/g) ?? []).length >= 5
  && (runner.match(/recordAuditLog\("verifyBackup"/g) ?? []).length >= 5);
const app = read("client/src/App.tsx");
check("前端设置数据备份分组与面板",
  app.includes('{ key: "backup", label: "数据备份" }')
  && app.includes('id="settings-backup"')
  && app.includes("function BackupPanel")
  && app.includes('"./admin/backup"')
  && app.includes('"./admin/backup/verify"')
  && app.includes("立即备份") && app.includes("校验最新备份")
  && app.includes("主密钥不在备份内")
  && app.includes("不提供下载整库或一键恢复"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v436-"));
const port = 44136 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
  }
  return l.sessionToken;
}
const backupPost = async (path, token, extraHeaders = {}, body) => {
  const r = await fetch(`${base}${path}`, { method: "POST",
    headers: { ...(token ? { "x-session-token": token } : {}),
      ...(body != null ? { "Content-Type": "application/json" } : {}),
      ...extraHeaders },
    body: body != null ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass436!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.3.6 且公开版不下发备份细项",
    health?.version === "4.3.6" && health?.backup === undefined,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass436!", "NewPass436!");
  const S = { sessionToken: admin };
  await action("createAccount", { ...S, account: "a436@example.com",
    name: "客服甲436", role: "agent", password: "AgentInit436!" });
  const tokA = await loginAs("a436@example.com", "AgentInit436!", "AgentPass436!");
  const auditItems = async () =>
    dataOf(await action("listAuditLogs", { ...S, search: "备份" })).items ?? [];
  const byAction = (items, a) => items.filter((i) => i.action === a);

  // 普通客服备份被拒且进审计（失败、操作人是本人）
  const agentTry = await backupPost("/admin/backup", tokA);
  check("普通客服手动备份被拒 401", agentTry.status === 401, String(agentTry.status));
  let items = await auditItems();
  check("越权备份尝试进审计",
    byAction(items, "manualBackup").some((i) =>
      i.outcome === "failure" && i.actorName === "客服甲436"),
    JSON.stringify(items.map((i) => [i.action, i.outcome, i.actorName])));

  // 无令牌校验被拒且进审计
  const anonTry = await backupPost("/admin/backup/verify", "", {}, {});
  check("无令牌校验备份被拒 401", anonTry.status === 401, String(anonTry.status));
  items = await auditItems();
  check("无令牌校验尝试进审计",
    byAction(items, "verifyBackup").some((i) =>
      i.outcome === "failure" && i.actorName === "未登录"));

  // 跨站管理员备份被拒且进审计
  const crossTry = await backupPost("/admin/backup", admin,
    { Origin: "http://evil.example" });
  check("跨站备份被拒 403", crossTry.status === 403, String(crossTry.status));
  items = await auditItems();
  check("跨站备份尝试进审计",
    byAction(items, "manualBackup").filter((i) => i.outcome === "failure").length >= 2
    && byAction(items, "manualBackup").some((i) => i.detail.includes("跨站")));

  // 非 POST 探活不记审计（防扫描刷屏）
  const beforeGet = byAction(await auditItems(), "manualBackup").length;
  const getTry = await fetch(`${base}/admin/backup`,
    { headers: { "x-session-token": admin } });
  check("GET 备份 405", getTry.status === 405, String(getTry.status));
  check("GET 探活不进审计",
    byAction(await auditItems(), "manualBackup").length === beforeGet);

  // 管理员立即备份成功 + 审计成功（带 stamp、不带令牌）
  const bk = await backupPost("/admin/backup", admin);
  check("管理员立即备份成功",
    bk.status === 200 && bk.body.ok === true
    && /^\d{8}-\d{6}$/.test(bk.body.stamp ?? "")
    && Array.isArray(bk.body.files) && bk.body.files.length >= 1
    && bk.body.masterKeyIncluded === false,
    JSON.stringify(bk.body).slice(0, 200));
  items = await auditItems();
  const bkAudit = byAction(items, "manualBackup")
    .find((i) => i.outcome === "success");
  check("备份成功进审计（stamp/文件数）",
    Boolean(bkAudit) && bkAudit.target.includes(`stamp=${bk.body.stamp}`)
    && bkAudit.detail.includes(`stamp=${bk.body.stamp}`)
    && bkAudit.detail.includes("files="),
    JSON.stringify(bkAudit));
  check("审计不含会话令牌",
    !JSON.stringify(items).includes(admin) && !JSON.stringify(items).includes(tokA));

  // 管理员校验最新备份成功 + 审计成功
  const vf = await backupPost("/admin/backup/verify", admin, {}, {});
  check("管理员校验最新备份通过",
    vf.status === 200 && vf.body.ok === true && vf.body.stamp === bk.body.stamp
    && Array.isArray(vf.body.checks) && vf.body.checks.every((c) => c.ok),
    JSON.stringify(vf.body).slice(0, 200));
  items = await auditItems();
  const vfAudit = byAction(items, "verifyBackup")
    .find((i) => i.outcome === "success");
  check("校验成功进审计（校验项计数）",
    Boolean(vfAudit) && vfAudit.detail.includes("checks=")
    && vfAudit.detail.includes("failedChecks=0"),
    JSON.stringify(vfAudit));

  // 校验不存在的备份 404 + 审计失败
  const vf404 = await backupPost("/admin/backup/verify", admin, {},
    { stamp: "19990101-000000" });
  check("校验不存在备份 404", vf404.status === 404, String(vf404.status));
  items = await auditItems();
  check("校验不存在备份进审计失败",
    byAction(items, "verifyBackup").some((i) =>
      i.outcome === "failure" && i.target.includes("stamp=19990101-000000")));

  // 状态口径：管理员 /health 细项有备份状态，普通客服只有公开版
  const adminHealth = await (await fetch(`${base}/health`,
    { headers: { "x-session-token": admin } })).json();
  check("管理员健康细项含备份状态",
    adminHealth.backup?.retained >= 1
    && adminHealth.backup?.verify?.ok === true
    && adminHealth.backup?.verify?.stamp === bk.body.stamp
    && adminHealth.backup?.masterKey?.includedInBackup === false,
    JSON.stringify(adminHealth.backup));
  const agentHealth = await (await fetch(`${base}/health`,
    { headers: { "x-session-token": tokA } })).json();
  check("普通客服健康检查不下发备份细项", agentHealth.backup === undefined);

  // 普通客服无审计入口
  const agentAudit = await action("listAuditLogs", { sessionToken: tokA });
  check("普通客服读审计被拒", agentAudit.status !== 200, String(agentAudit.status));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
