/* v3.4.1 审计/UI/售卖回归：附件引用完整全站口径与文件生命周期
   （此前删 FAQ 附件只查知识条目引用，AI 已把同一图片发进
   会话时删条目破历史会话图；撤回图片只清地址不删文件、
   签名地址仍可打开；删成员只摘头像引用不删文件；给不存
   在的人设头像假成功留幽灵键；发图被拒图片已落盘成孤儿。
   现三处引用统一判定、撤回/删成员同步删文件、头像目标
   须真实存在、发图校验前置）。登录页未动；微信/QQ/在线
   支付未配置不变。用 bun 运行。 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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
check("版本 3.4.1 多处一致", CUR === "3.4.1"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.4<em>.1</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.4.1）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("全站引用判定/撤回删图/头像校验接线",
  actSrc.includes("deleteBlobIfUnreferenced")
  && actSrc.includes("recalledImageUrl")
  && actSrc.includes("未更换任何头像"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v341-"));
const port = 34100 + Math.floor(Math.random() * 90);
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
const errOf = (res) => String(res.body.error ?? "");
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return "";
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    const again = dataOf(await action("login",
      { account, password: "AgentPass456!" }));
    return again.sessionToken ?? "";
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
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  const blobFile = (imageUrl) => join(dataDir, "blobs",
    imageUrl.replace("/blobs/", ""));

  /* FAQ 图片被 AI 发进会话后删条目：历史会话图不破 */
  const up = dataOf(await action("uploadKnowledgeImage",
    { ...S, dataBase64: PNG, mimeType: "image/png" }));
  const kb = dataOf(await action("saveKnowledge", { ...S,
    question: "发票抬头怎么填341？", answer: "填公司全称与税号，示意图如下。",
    category: "支付", enabled: true, imageUrl: up.imageUrl }));
  check("带图 FAQ 保存", kb.id > 0 && existsSync(blobFile(up.imageUrl)),
    JSON.stringify(kb));
  const vs = dataOf(await action("visitorStart", { visitorName: "访客341甲" }));
  await action("visitorSend", { conversationId: vs.id,
    visitorToken: vs.visitorToken, body: "发票抬头怎么填341？" });
  const detail = dataOf(await action("getConversation", { ...S, id: vs.id }));
  const imgMsg = (detail.messages ?? []).find(
    (m) => m.sender === "ai" && m.kind === "image");
  check("AI 命中 FAQ 主动发图片进会话", Boolean(imgMsg),
    JSON.stringify(detail.messages?.map((m) => [m.sender, m.kind])));
  await action("deleteKnowledge", { ...S, id: kb.id });
  check("删 FAQ 条目后会话引用的附件文件保留（不破历史图）",
    existsSync(blobFile(up.imageUrl)));

  /* 撤回图片消息同步删文件 */
  const vs2 = dataOf(await action("visitorStart", { visitorName: "访客341乙" }));
  const sent = dataOf(await action("sendImageMessage", { ...S,
    conversationId: vs2.id, senderRole: "agent",
    dataBase64: PNG, mimeType: "image/png" }));
  const sentFile = blobFile(String(sent.imageUrl ?? "").split("?")[0]);
  check("客服发图落盘", sent.messageId > 0 && existsSync(sentFile),
    JSON.stringify(sent));
  const recalled = await action("recallMessage", { ...S,
    messageId: sent.messageId, conversationId: vs2.id });
  check("撤回图片成功且文件同步删除",
    dataOf(recalled).ok === true && !existsSync(sentFile),
    JSON.stringify(recalled.body));

  /* 给不存在的人设头像拒绝、不留文件/幽灵键 */
  const avatarDir = join(dataDir, "blobs", "avatars");
  const avatarCount = () => existsSync(avatarDir)
    ? readdirSync(avatarDir).length : 0;
  const beforeGhost = avatarCount();
  const ghost = await action("setAvatar", { ...S, name: "幽灵客服341",
    dataBase64: PNG, mimeType: "image/png" });
  const settingsAfterGhost = dataOf(await action("getSettings", S)).settings;
  check("不存在的人设头像拒绝且不留文件/幽灵键",
    errOf(ghost).includes("不存在")
    && avatarCount() === beforeGhost
    && !settingsAfterGhost?.avatarUrls?.["幽灵客服341"],
    JSON.stringify(ghost.body));

  /* 真实成员异写法设头像归一、删成员同步删头像文件 */
  const mk = await action("createAccount", { ...S,
    account: "alice341@example.com", name: "Alice341",
    role: "agent", password: "InitPass456!" });
  check("建成员 Alice341", dataOf(mk).ok === true, errOf(mk));
  const setVar = await action("setAvatar", { ...S, name: "alice341",
    dataBase64: PNG, mimeType: "image/png" });
  const settingsVar = dataOf(await action("getSettings", S)).settings;
  check("异写法设头像归一到现有写法",
    dataOf(setVar).ok === true
    && Boolean(settingsVar?.avatarUrls?.["Alice341"])
    && !settingsVar?.avatarUrls?.["alice341"],
    JSON.stringify(settingsVar?.avatarUrls));
  const accounts = dataOf(await action("listAccounts", S)).items ?? [];
  const alice = accounts.find((a) => a.name === "Alice341"
    || a.agentName === "Alice341");
  check("成员列表找到 Alice341", Boolean(alice?.id),
    JSON.stringify(accounts.map((a) => a.name)));
  const aliceAvatarFile = blobFile(String(
    settingsVar?.avatarUrls?.["Alice341"] ?? "").split("?")[0]);
  check("Alice 头像文件落盘", existsSync(aliceAvatarFile),
    aliceAvatarFile);
  await action("deleteAccount", { ...S, id: alice.id });
  const settingsAfterDelete = dataOf(await action("getSettings", S)).settings;
  check("删成员同步删头像文件与引用",
    !existsSync(aliceAvatarFile)
    && !settingsAfterDelete?.avatarUrls?.["Alice341"],
    aliceAvatarFile);

  /* 清演示：同图被真实会话引用时保留，真实消息撤回后才删 */
  await stopServer();
  const sharedRel = "chat-images/shared341/shared.png";
  mkdirSync(join(dataDir, "blobs", "chat-images", "shared341"),
    { recursive: true });
  writeFileSync(join(dataDir, "blobs", sharedRel),
    Buffer.from(PNG, "base64"));
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const demoConv = db.query(`INSERT INTO conversations
    (visitor_name, status, is_demo, created_at, updated_at)
    VALUES ('演示访客341', 'closed', 1, ?, ?) RETURNING id`)
    .get(now, now).id;
  const realConv = db.query(`INSERT INTO conversations
    (visitor_name, status, assignee, is_demo, created_at, updated_at)
    VALUES ('真实访客341', 'active', 'admin', 0, ?, ?) RETURNING id`)
    .get(now, now).id;
  const sharedUrl = `/blobs/${sharedRel}`;
  db.query(`INSERT INTO messages
    (conversation_id, sender, body, kind, image_url, created_at)
    VALUES (?, 'agent', '[图片]', 'image', ?, ?)`).run(demoConv, sharedUrl, now);
  const realMsg = db.query(`INSERT INTO messages
    (conversation_id, sender, body, kind, image_url, created_at)
    VALUES (?, 'agent', '[图片]', 'image', ?, ?) RETURNING id`)
    .get(realConv, sharedUrl, now).id;
  db.close();
  startServer();
  await waitHealth();
  const admin2 = await loginAs("admin", "AgentPass456!");
  const S2 = { sessionToken: admin2 };
  const cleared = dataOf(await action("clearDemo", S2));
  check("清演示后真实会话共用聊天图保留",
    cleared.ok === true && existsSync(join(dataDir, "blobs", sharedRel)),
    JSON.stringify(cleared));
  const recallReal = await action("recallMessage", { ...S2,
    messageId: realMsg, conversationId: realConv });
  check("最后一处引用撤回后共用图文件删除",
    dataOf(recallReal).ok === true
    && !existsSync(join(dataDir, "blobs", sharedRel)),
    JSON.stringify(recallReal.body));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.4.1 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
