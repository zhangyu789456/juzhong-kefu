/* v2.8.8：触发器 assign_agent 改名同步 / 附件保留策略 /
   对话保持期配置 / 敏感词打码模式。登录页未动。 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const CUR = JSON.parse(read("package.json")).version;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};

check("当前版本为 2.8.8", CUR === "2.8.8", CUR);
check("update-core 与 package.json 一致",
  read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`));
check("官网当前版本一致且无上一版残留",
  (read("website/index.html").match(/v2\.8\.8/g) || []).length >= 3
  && !read("website/index.html").includes("v2.8.7"));
check("README 当前版本与发布说明",
  read("README.md").includes(`当前版本：**v${CUR}**`)
  && read("README.md").includes(`## v${CUR} 发布说明`));
check("登录页尺寸定版未动",
  read("client/src/App.tsx").includes("h-[330px]")
  && read("client/src/App.tsx").includes("max-w-[420px]"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v288-"));
const port = 28800 + Math.floor(Math.random() * 1200);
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
const errOf = (res) => String(res.body?.error?.message ?? res.body?.error ?? "");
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
const saveSettingsPatch = async (admin, patch) => {
  const cur = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  return action("saveSettings", {
    sessionToken: admin, settings: { ...cur, ...patch },
  });
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动且版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health).slice(0, 200));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  await action("createAccount", {
    sessionToken: admin, account: "agent288@example.com", name: "客服甲288",
    role: "agent", password: "InitPass789!",
  });
  const agent = await loginAs("agent288@example.com", "InitPass789!");
  check("客服登录", Boolean(agent));

  /* ---- 默认值：confirm + 永久保留 ---- */
  const s0 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("默认敏感词 confirm 模式", s0.sensitiveMode === "confirm", s0.sensitiveMode);
  check("默认保留期 0=永久",
    s0.conversationRetentionDays === 0 && s0.attachmentRetentionDays === 0);

  /* ---- 触发器 assign_agent 改名同步 ---- */
  const trig = dataOf(await action("createTriggerRule", {
    sessionToken: admin, name: "指派甲288", enabled: true, matchMode: "all",
    events: ["conversation_created"],
    conditions: [{ type: "keyword", keywords: ["绝不命中288"] }],
    actions: [{ type: "assign_agent", agent: "客服甲288" },
      { type: "add_tags", tags: ["保留标签"] }],
  }));
  check("建触发器指派客服甲288", Boolean(trig.id), JSON.stringify(trig));
  const accounts = dataOf(await action("listAccounts", { sessionToken: admin }));
  const acct = (accounts.accounts ?? accounts.items ?? [])
    .find((a) => a.name === "客服甲288");
  check("找到客服账号", Boolean(acct?.id), JSON.stringify(accounts).slice(0, 200));
  const renamed = await action("updateAccount", {
    sessionToken: admin, id: acct.id, name: "客服乙288", role: "agent",
    phone: "", email: "",
  });
  check("管理员改名成功", !errOf(renamed), errOf(renamed));
  const rules = dataOf(await action("listTriggerRules", { sessionToken: admin })).items ?? [];
  const rule = rules.find((r) => r.id === trig.id);
  const acts = rule?.actions ?? [];
  check("触发器 assign_agent 同步新名",
    acts.some((a) => a.type === "assign_agent" && a.agent === "客服乙288"),
    JSON.stringify(acts));
  check("触发器其他动作原样保留",
    acts.some((a) => a.type === "add_tags" && (a.tags ?? []).includes("保留标签")),
    JSON.stringify(acts));

  /* ---- 敏感词打码模式 ---- */
  const vs = dataOf(await action("visitorStart", { visitorName: "访客288" }));
  const convId = vs.id, vToken = vs.visitorToken;
  check("访客建会话", Boolean(convId && vToken));
  // confirm 模式：客服命中弹确认不发送
  const confirmRes = dataOf(await action("agentSend", {
    sessionToken: agent, conversationId: convId, body: "你这个废物别闹",
  }));
  check("confirm 模式客服命中需确认",
    confirmRes.needConfirm === true && (confirmRes.hits ?? []).includes("废物"),
    JSON.stringify(confirmRes));
  // 切打码模式
  const save1 = await saveSettingsPatch(admin, { sensitiveMode: "mask" });
  check("保存打码模式", !errOf(save1), errOf(save1));
  const maskRes = dataOf(await action("agentSend", {
    sessionToken: agent, conversationId: convId, body: "你这个废物别闹，FUCK",
  }));
  check("打码模式客服直接发送不弹确认",
    maskRes.ok === true && maskRes.needConfirm === false, JSON.stringify(maskRes));
  await action("visitorSend", {
    conversationId: convId, visitorToken: vToken, body: "废物客服，私下转账行吗",
  });
  let detail = dataOf(await action("getConversation",
    { id: convId, visitorToken: vToken }));
  const bodies = (detail.messages ?? []).map((m) => m.body ?? "");
  check("客服消息已打码落库",
    bodies.some((b) => b.includes("***") && !b.includes("废物") && !/fuck/i.test(b)),
    bodies.join(" | ").slice(0, 300));
  check("访客消息已打码落库",
    bodies.some((b) => b.includes("***客服") && !b.includes("私下转账")),
    bodies.join(" | ").slice(0, 300));
  const logs = dataOf(await action("listSensitiveLogs",
    { sessionToken: admin, conversationId: convId })).logs ?? [];
  check("打码命中记 masked 日志",
    logs.some((l) => l.action === "masked" && l.word === "废物"),
    JSON.stringify(logs).slice(0, 300));
  // 宏回复打码
  const macro = dataOf(await action("createMacro", {
    sessionToken: admin, name: "宏288", replyBody: "别说废物这种话",
    addTags: "", assignee: "", setStatus: "",
  }));
  const macroRes = await action("executeMacro", {
    sessionToken: agent, conversationId: convId, macroId: macro.id,
  });
  check("打码模式宏回复可执行", !errOf(macroRes), errOf(macroRes));
  detail = dataOf(await action("getConversation",
    { id: convId, visitorToken: vToken }));
  check("宏回复已打码",
    (detail.messages ?? []).some((m) => (m.body ?? "").includes("别说***这种话")),
    (detail.messages ?? []).map((m) => m.body).join(" | ").slice(0, 300));
  // 旧客户端保存不带新字段保留原值
  const cur = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  const { sensitiveMode: _sm, conversationRetentionDays: _c,
    attachmentRetentionDays: _a, ...legacy } = cur;
  await action("saveSettings", { sessionToken: admin, settings: legacy });
  const s1 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("旧客户端保存保留打码模式", s1.sensitiveMode === "mask", s1.sensitiveMode);

  /* ---- 附件保留 + 对话保持期 ---- */
  // 访客发一张 PNG（1x1）
  const pngB64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  const img = dataOf(await action("sendImageMessage", {
    conversationId: convId, visitorToken: vToken, senderRole: "visitor",
    dataBase64: pngB64, mimeType: "image/png",
  }));
  check("访客发图成功", img.ok === true, JSON.stringify(img).slice(0, 200));
  // 造一条已结束超期对话 + 一条含转账的已结束超期对话（直写库改时间）
  const vsOld = dataOf(await action("visitorStart", { visitorName: "旧访客288" }));
  const vsKeep = dataOf(await action("visitorStart", { visitorName: "保账访客288" }));
  await action("updateConversation",
    { sessionToken: admin, id: vsOld.id, status: "closed" });
  await action("updateConversation",
    { sessionToken: admin, id: vsKeep.id, status: "closed" });
  const db = new Database(join(dataDir, "juzhong.db"));
  const old = Date.now() - 40 * 86400000;
  db.query("UPDATE messages SET created_at=? WHERE kind='image'").run(old);
  db.query("UPDATE conversations SET updated_at=? WHERE id IN (?,?)")
    .run(old, vsOld.id, vsKeep.id);
  db.query(`INSERT INTO chat_transfers
    (conversation_id, sender_role, kind, amount_cents, status, created_at)
    VALUES (?, 'visitor', 'transfer', 100, 'pending', ?)`)
    .run(vsKeep.id, old);
  const blobRows = db.query(
    "SELECT image_url FROM messages WHERE kind='image'").all();
  db.close();
  const blobKey = String(blobRows[0]?.image_url ?? "").replace("/blobs/", "");
  check("图片附件文件存在", Boolean(blobKey)
    && existsSync(join(dataDir, "blobs", blobKey)), blobKey);
  // 保留期 0 时清理不动数据
  const noop = dataOf(await action("cleanupExpiredData", { sessionToken: admin }));
  check("保留期 0 清理不删数据",
    noop.attachmentsRemoved === 0 && noop.conversationsRemoved === 0,
    JSON.stringify(noop));
  const agentClean = await action("cleanupExpiredData", { sessionToken: agent });
  check("普通客服不能手动清理", Boolean(errOf(agentClean)),
    JSON.stringify(agentClean.body).slice(0, 200));
  // 设保留期 30 天后清理
  const save2 = await saveSettingsPatch(admin, {
    conversationRetentionDays: 30, attachmentRetentionDays: 30,
  });
  check("保存保留期设置", !errOf(save2), errOf(save2));
  const cleaned = dataOf(await action("cleanupExpiredData", { sessionToken: admin }));
  check("超期附件被清理", cleaned.attachmentsRemoved >= 1, JSON.stringify(cleaned));
  check("超期已结束对话被清理", cleaned.conversationsRemoved >= 1,
    JSON.stringify(cleaned));
  check("含转账对话跳过保账", cleaned.conversationsSkipped >= 1,
    JSON.stringify(cleaned));
  check("附件文件已删除", !existsSync(join(dataDir, "blobs", blobKey)));
  detail = dataOf(await action("getConversation",
    { id: convId, visitorToken: vToken }));
  check("附件消息留占位",
    (detail.messages ?? []).some((m) => (m.body ?? "").includes("附件保留策略清理")),
    (detail.messages ?? []).map((m) => m.body).join(" | ").slice(0, 300));
  const gone = await action("getConversation",
    { sessionToken: admin, id: vsOld.id });
  check("超期对话已删", Boolean(errOf(gone))
    || !(dataOf(gone).messages?.length), JSON.stringify(gone.body).slice(0, 200));
  const kept = dataOf(await action("getConversation",
    { sessionToken: admin, id: vsKeep.id }));
  check("含转账对话保留", Boolean(kept.conversation?.id === vsKeep.id
    || kept.id === vsKeep.id), JSON.stringify(kept).slice(0, 200));
  const alive = dataOf(await action("getConversation",
    { id: convId, visitorToken: vToken }));
  check("未超期对话不受影响", (alive.messages ?? []).length > 0);
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(`\nv2.8.8 保留策略与打码：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
