/* v3.3.2 审计/UI/售卖回归：设置保存服务端校验与前端一致性
   （此前多项拦截只在设置页 handleSaveGroup，直调 saveSettings
   可整包绕过落库：坐席清空、工作时间开启无工作日、微信/QQ
   回调 http、启用的 AI 工具 http/内网、主题色任意字符串、
   会员等级/快捷按钮重名、SLA 首次响应>解决、更新地址内网、
   工具/MCP 重复 id 串凭据）。登录页未动；微信/QQ/在线支付
   未配置不变。用 bun 运行。 */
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
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 900)); }
};
const appSrc = read("client/src/App.tsx");
const actSrc = read("server/src/actions.ts");
check("版本 3.3.2 多处一致", CUR === "3.3.2"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.3<em>.2</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.3.2）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("设置校验前后端接线", [
  "至少保留一位客服，且姓名不能为空",
  "至少设置一个工作日，或关闭工作时间",
  "微信授权回调 redirect_uri 请填写 https 地址",
  "首次响应时限不能大于解决时限",
].every((x) => actSrc.includes(x) && appSrc.includes(x))
  && actSrc.includes("validateUpdateUrl(merged.updateServerUrl.trim())"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v332-"));
const port = 33200 + Math.floor(Math.random() * 90);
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
  if (!first.sessionToken) return { token: "", user: null };
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    const again = dataOf(await action("login",
      { account, password: "AgentPass456!" }));
    return { token: again.sessionToken ?? "", user: again.user ?? first.user };
  }
  return { token: first.sessionToken, user: first.user };
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const { token: admin } = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const getSettings = async () =>
    dataOf(await action("getSettings", S)).settings;
  /* 直调保存：以当前设置为底只改一项，验服务端拦截/放行 */
  const saveMut = async (mut) => {
    const settings = await getSettings();
    mut(settings);
    return action("saveSettings", { ...S, settings });
  };
  const expectReject = async (name, mut, needle) => {
    const res = await saveMut(mut);
    check(name, dataOf(res).ok !== true && errOf(res).includes(needle),
      errOf(res) || JSON.stringify(res.body).slice(0, 300));
  };
  const expectOk = async (name, mut) => {
    const res = await saveMut(mut);
    check(name, dataOf(res).ok === true, errOf(res));
  };

  const before = await getSettings();
  check("默认设置基线正常", before.agents.length >= 1
    && before.widgetColor === "#2563eb", JSON.stringify(before.agents));

  await expectReject("坐席名单清空直调保存被拒",
    (s) => { s.agents = []; }, "至少保留一位客服");
  await expectReject("工作时间开启无工作日被拒", (s) => {
    s.workHours = { ...s.workHours, enabled: true,
      days: s.workHours.days.map((d) => ({ ...d, enabled: false })) };
  }, "至少设置一个工作日");
  await expectReject("微信回调 http 被拒",
    (s) => { s.wechatRedirectUri = "http://example.com/cb"; },
    "微信授权回调");
  await expectReject("QQ 回调非 https 被拒",
    (s) => { s.qqRedirectUri = "ftp://example.com/cb"; }, "QQ 回调地址");
  const tool = (over) => ({
    id: "tool332", name: "查订单332", description: "",
    url: "https://api.example.com/order", method: "GET",
    authType: "none", authValue: "", hasAuth: false, params: [],
    enabled: true, ...over });
  await expectReject("启用的 AI 工具 http 地址被拒",
    (s) => { s.httpTools = [tool({ url: "http://api.example.com/x" })]; },
    "已启用，请填写公网 https 地址");
  await expectReject("启用的 AI 工具带账号密码地址被拒",
    (s) => { s.httpTools = [tool({ url: "https://user:pass@api.example.com/x" })]; },
    "已启用，请填写公网 https 地址");
  await expectReject("AI 工具重复 id 被拒", (s) => {
    s.httpTools = [tool({}), tool({ name: "查物流332" })];
  }, "标识重复");
  const mcp = (over) => ({
    id: "mcp332", name: "MCP332", description: "",
    url: "https://mcp.example.com", authType: "none",
    authValue: "", hasAuth: false, enabled: false, ...over });
  await expectReject("MCP 重复 id 被拒", (s) => {
    s.mcpServers = [mcp({}), mcp({ name: "MCP乙332" })];
  }, "标识重复");
  await expectReject("窗口主题色任意字符串被拒",
    (s) => { s.widgetColor = "red;evil"; }, "窗口主题色不合法");
  await expectReject("悬浮按钮主题色不合法被拒",
    (s) => { s.embed = { ...s.embed, color: "#12345" }; },
    "悬浮按钮主题色不合法");
  await expectReject("渠道主题色不合法被拒", (s) => {
    s.channels = s.channels.map((c) =>
      c.name === "网站" ? { ...c, widgetColor: "blue" } : c);
  }, "窗口主题色不合法");
  await expectReject("会员等级重名（全角异写法）被拒", (s) => {
    s.memberLevelNames = ["普通", "ＶＩＰ", "vip", "钻石卡"];
  }, "会员等级名称");
  await expectReject("快捷按钮重复（大小写异写法）被拒", (s) => {
    s.quickButtons = ["查物流", "Ｈｅｌｌｏ", "hello"];
  }, "快捷按钮");
  await expectReject("SLA 首次响应大于解决被拒", (s) => {
    s.sla = { ...s.sla, 紧急: { firstResponseHours: 10, resolveHours: 4 } };
  }, "首次响应时限不能大于解决时限");
  await expectReject("更新服务内网地址被拒",
    (s) => { s.updateServerUrl = "https://192.168.1.10"; },
    "更新服务地址不合法");
  await expectReject("更新服务 http 公网地址被拒",
    (s) => { s.updateServerUrl = "http://updates.example.com"; },
    "更新服务地址不合法");

  /* 被拒后设置不变 */
  const after = await getSettings();
  check("连续被拒后设置未被污染", after.agents.length === before.agents.length
    && after.widgetColor === before.widgetColor
    && !after.wechatRedirectUri && !after.updateServerUrl
    && after.httpTools.length === 0,
    JSON.stringify({ agents: after.agents.length, color: after.widgetColor }));

  /* 合法值照常保存（不误伤正常配置） */
  await expectOk("https 回调可保存", (s) => {
    s.wechatRedirectUri = "https://kefu.example.com/";
    s.qqRedirectUri = "https://kefu.example.com/qq";
  });
  await expectOk("启用 https AI 工具可保存",
    (s) => { s.httpTools = [tool({})]; });
  await expectOk("停用 http AI 工具可保存（未启用不拦）",
    (s) => { s.httpTools = [tool({ url: "http://localhost:9/x", enabled: false })]; });
  await expectOk("合法主题色可保存", (s) => {
    s.widgetColor = "#0F766E";
    s.embed = { ...s.embed, color: "" };
    s.channels = s.channels.map((c) =>
      c.name === "网站" ? { ...c, widgetColor: "#7c3aed" } : c);
  });
  await expectOk("SLA 首次响应等于解决可保存", (s) => {
    s.sla = { ...s.sla, 紧急: { firstResponseHours: 4, resolveHours: 4 } };
  });
  await expectOk("更新服务 localhost http 可保存（本机调试）",
    (s) => { s.updateServerUrl = "http://localhost:8080"; });
  await expectOk("工作时间开启且有工作日可保存", (s) => {
    s.workHours = { ...s.workHours, enabled: true };
  });
  const final = await getSettings();
  check("合法保存已落库", final.widgetColor === "#0F766E"
    && final.updateServerUrl === "http://localhost:8080"
    && final.workHours.enabled === true
    && final.channels.find((c) => c.name === "网站")?.widgetColor === "#7c3aed",
    JSON.stringify({ color: final.widgetColor, url: final.updateServerUrl }));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv3.3.2 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
