/* v2.9.1 审计/UI/售卖回归：自接入三路径（直接回复/发图/宏回复）
   不绕坐席上限、知识库超 500 条 AI 仍检索得到且列表截断明示、
   触发器去 200 截断。登录页未动；微信/QQ/在线支付未配置不变。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const CUR = JSON.parse(read("package.json")).version;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};
check("版本多处一致", CUR === CUR
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("server/src/actions.ts").includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", read("client/src/App.tsx").includes("h-[330px]")
  && read("client/src/App.tsx").includes("max-w-[420px]"));
check("知识库功能路径无 limit(500) 截断",
  !/from\(schema\.knowledge\)[^\n]*\.limit\(500\)/.test(read("server/src/actions.ts")));
check("触发器无 limit(200) 截断",
  !read("server/src/actions.ts").includes("schema.triggerRules.id)).limit(200)"));
check("列表截断界面明示（知识库/话术/宏）",
  read("client/src/App.tsx").includes("AI 检索不受此限")
  && read("client/src/App.tsx").includes("团队/个人各最新 300 条")
  && read("client/src/App.tsx").includes("靠后的宏在此不可见"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v291-"));
const port = 29100 + Math.floor(Math.random() * 800);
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
const errOf = (res) => res.body.error ?? res.body.message ?? "";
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
  check("服务启动版本一致", health?.ok && health?.version === CUR, JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));

  /* ---- 自接入绕坐席：无坐席行账号、在线坐席已满 ---- */
  await action("createAccount", {
    sessionToken: admin, account: "13800002910", name: "无席客服乙",
    role: "agent", password: "AgentPass123!",
  });
  const cur = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  const fiveOnline = ["我", "小王", "坐席三", "坐席四", "坐席五"].map((name) => ({
    name, group: "", online: true, account: "", presence: "online",
    enabled: true, capacity: 5,
  }));
  const saved = await action("saveSettings", {
    sessionToken: admin, settings: { ...cur, agents: fiveOnline },
  });
  check("坐席名单置 5 人在线且无无席客服乙行", saved.status < 400,
    JSON.stringify(saved.body).slice(0, 200));
  const agentToken = await loginAs("13800002910", "AgentPass123!");
  check("无席账号可登录", Boolean(agentToken));

  const conv = dataOf(await action("visitorStart", { visitorName: "审计访客乙" }));
  check("访客建会话", Boolean(conv.id && conv.visitorToken), JSON.stringify(conv));

  const direct = await action("agentSend", {
    sessionToken: agentToken, conversationId: conv.id, body: "您好，我来接待",
  });
  check("坐席满时无席账号直接回复被拒（不绕接入校验）",
    direct.status >= 400 && errOf(direct).includes("坐席已满"),
    JSON.stringify(direct.body));
  const sticker = await action("sendImageMessage", {
    sessionToken: agentToken, conversationId: conv.id,
    senderRole: "agent", sticker: "hello",
  });
  check("坐席满时无席账号发表情被拒", sticker.status >= 400
    && errOf(sticker).includes("坐席已满"), JSON.stringify(sticker.body));
  const macro = dataOf(await action("createMacro", {
    sessionToken: admin, name: "仅回复宏", replyBody: "您好，马上为您处理",
  }));
  const macroRun = await action("executeMacro", {
    sessionToken: agentToken, conversationId: conv.id, macroId: macro.id,
  });
  check("坐席满时无席账号执行回复宏被拒", macroRun.status >= 400
    && errOf(macroRun).includes("坐席已满"), JSON.stringify(macroRun.body));
  const detail = dataOf(await action("getConversation",
    { sessionToken: admin, id: conv.id }));
  const bodies = (detail.messages ?? []).map((m) => m.body ?? "").join("\n");
  check("被拒三路径均未落消息、未成接待人",
    !bodies.includes("我来接待") && !bodies.includes("马上为您处理")
    && !(detail.conversation?.assignee),
    JSON.stringify(detail.conversation ?? {}).slice(0, 200));
  const adminReply = await action("agentSend", {
    sessionToken: admin, conversationId: conv.id, body: "您好，我来接待",
  });
  check("有坐席管理员直接回复正常接入", adminReply.status < 400
    && dataOf(adminReply).delivered === true, JSON.stringify(adminReply.body));

  /* ---- 知识库超 500：AI 检索靠后条目 + 列表截断明示 ---- */
  for (let i = 0; i < 500; i++) {
    await action("saveKnowledge", {
      sessionToken: admin, question: `填充问题第${i}号怎么处理`,
      answer: `填充答案第${i}号`, category: "填充", enabled: true,
    });
  }
  await action("saveKnowledge", {
    sessionToken: admin, question: "紫水晶保修政策是什么",
    answer: "紫水晶保修三年唯一答案", category: "保修", enabled: true,
  });
  const kbList = dataOf(await action("listKnowledge", { sessionToken: admin }));
  check("知识库列表回 total/truncated 口径",
    kbList.total >= 501 && kbList.truncated === true
    && kbList.items.length === 500 && kbList.limit === 500,
    JSON.stringify({ total: kbList.total, truncated: kbList.truncated,
      n: kbList.items?.length }));
  const conv2 = dataOf(await action("visitorStart", { visitorName: "保修访客" }));
  await action("visitorSend", {
    conversationId: conv2.id, visitorToken: conv2.visitorToken,
    body: "紫水晶保修政策是什么",
  });
  const detail2 = dataOf(await action("getConversation",
    { id: conv2.id, visitorToken: conv2.visitorToken }));
  const bodies2 = (detail2.messages ?? []).map((m) => m.body ?? "").join("\n");
  check("知识库超 500 条后靠后条目 AI 仍检索得到",
    bodies2.includes("紫水晶保修三年唯一答案"), bodies2.slice(0, 300));
  const macros = dataOf(await action("listMacros", { sessionToken: admin }));
  const phrases = dataOf(await action("listPhrases", { sessionToken: admin }));
  check("宏/话术列表回 total/truncated 口径",
    typeof macros.total === "number" && macros.truncated === false
    && typeof phrases.total === "number" && phrases.truncated === false,
    JSON.stringify({ macros: macros.total, phrases: phrases.total }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.9.1 审计售卖UI回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
