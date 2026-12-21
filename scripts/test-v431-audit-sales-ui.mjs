// v4.3.1 回归：系统设置迁移包（换服务器/交付预置搬运营配置）。
// 改前实测（v4.3.0 本地服务）：改品牌/欢迎语后调
// exportSettingsBundle/importSettingsBundle 均 400 未知接口
// ——运营配置无导出入口，只能逐项手抄或整库拷贝（客户数
// 据与密钥一起搬）。现白名单迁移包导出/导入，密钥/授权/
// 坐席/客户等级不进包，导入复用 saveSettings 整包校验。
// 运行前先 build。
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
check("package.json 版本 4.3.1", JSON.parse(read("package.json")).version === "4.3.1");
check("update-core CURRENT_VERSION 4.3.1",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.3.1"'));
const site = read("website/index.html");
check("官网 v4.3.1 与 v4.3<em>.1</em> 且无旧版",
  site.includes("v4.3.1") && site.includes("v4.3<em>.1</em>") && !site.includes("4.3.0"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.3.1、无迁移口径",
  readme.includes("当前版本：**v4.3.1**") && readme.includes("## v4.3.1 发布说明")
  && readme.includes("无迁移（drizzle/0001–0052 不变）"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.3.1",
  actions.indexOf('version: "4.3.1"') > 0
  && actions.indexOf('version: "4.3.1"') < actions.indexOf('version: "4.3.0"'));
check("AGENTS.md v4.3.1 口径行",
  read("AGENTS.md").includes("（v4.3.1）：系统设置迁移包唯一口径"));
check("服务端白名单+导入复用 saveSettingsAction",
  actions.includes("SETTINGS_BUNDLE_FIELDS")
  && actions.includes("exportSettingsBundle: defineAction")
  && actions.includes("importSettingsBundle: defineAction")
  && actions.includes("saveSettingsAction.handler"));
check("runner 导出只读登记",
  read("server/src/runner.ts").includes('"exportSettingsBundle"'));
check("sdk-client 长动作登记",
  read("client/src/sdk-client.ts").includes('"importSettingsBundle"'));
check("无 0053 迁移（双份均无）",
  !existsSync(join(root, "drizzle/0053_settings_bundle.sql"))
  && !existsSync(join(root, "migrations/0053_settings_bundle.sql")));
const app = read("client/src/App.tsx");
check("前端配置迁移分组与面板",
  app.includes("配置迁移") && app.includes("导出设置迁移包")
  && app.includes("确认导入迁移包") && app.includes("settings-migration"));
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v431-"));
const port = 43170 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => r.body.error ?? "";
async function loginAs(account, password, newPassword) {
  const l = dataOf(await action("login", { account, password }));
  if (l.user?.mustChangePassword) {
    await action("changeAccountPassword", { sessionToken: l.sessionToken,
      currentPassword: password, newPassword, confirmPassword: newPassword });
  }
  return l.sessionToken;
}
try {
  proc = spawn("bun", ["server.bundle.mjs"], { cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
      INITIAL_ADMIN_PASSWORD: "TestPass431!",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.3.1", health?.version === "4.3.1", JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass431!", "NewPass431!");
  const S = { sessionToken: admin };
  const getSettings = async () => dataOf(await action("getSettings", S)).settings;

  // A：源系统配置（含密钥/工具凭据/会员等级，迁移包须剥离）
  const s0 = await getSettings();
  const channelId0 = s0.channelId;
  const agentNames0 = s0.agents.map((a) => a.name).join(",");
  Object.assign(s0, {
    brandName: "迁移源431", welcome: "欢迎语431", aiMode: "off",
    quickButtons: ["查物流431", "退款431"],
    wechatAppId: "wx431", wechatAppSecret: "SECRET431-DO-NOT-EXPORT",
    httpTools: [{ id: "tool431", name: "查单431",
      description: "查订单431", url: "https://example.com/tool431",
      method: "GET", authType: "bearer",
      authValue: "TOOLSECRET431", hasAuth: false, params: [],
      enabled: true }],
  });
  s0.embed = { ...s0.embed, label: "咨询431",
    allowedOrigins: ["https://www.example.com"] };
  s0.workHours = { ...s0.workHours, enabled: true,
    exceptions: [{ date: "2026-12-25", type: "closed",
      label: "圣诞431", start: "09:00", end: "18:00" }] };
  check("源设置保存成功",
    (await action("saveSettings", { ...S, settings: s0 })).status === 200);
  await action("setMemberLevel", { ...S, name: "客户431", level: 2 });

  // B：导出——白名单齐、密钥/身份/客户数据不进包
  const exp = await action("exportSettingsBundle", S);
  const ed = dataOf(exp);
  const bundle = JSON.parse(ed.content ?? "{}");
  check("导出 53 项、文件名与包格式正确",
    exp.status === 200 && ed.fieldCount === 53
    && ed.filename?.endsWith(".json")
    && bundle.format === "juzhong-kefu-settings-bundle"
    && bundle.bundleVersion === 1 && bundle.sourceVersion === "4.3.1"
    && bundle.settings?.brandName === "迁移源431",
    JSON.stringify(exp.body).slice(0, 300));
  check("迁移包不含任何密钥明文",
    !ed.content.includes("SECRET431-DO-NOT-EXPORT")
    && !ed.content.includes("TOOLSECRET431"));
  check("迁移包不含坐席/会员等级/渠道ID/授权/支付字段",
    !("agents" in bundle.settings) && !("memberLevels" in bundle.settings)
    && !("channelId" in bundle.settings)
    && !("licenceCode" in bundle.settings)
    && !("payApiKey" in bundle.settings)
    && !("wechatAppSecret" in bundle.settings));
  check("工具结构保留、凭据剥离且 hasAuth 点名",
    bundle.settings.httpTools?.[0]?.authValue === ""
    && bundle.settings.httpTools?.[0]?.hasAuth === true
    && ed.secretHints?.some((h) => h.includes("微信 AppSecret"))
    && ed.secretHints?.some((h) => h.includes("查单431")),
    JSON.stringify(ed.secretHints));

  // C：改掉目标设置后整包导入恢复，目标密钥/身份保留
  const s1 = await getSettings();
  Object.assign(s1, { brandName: "改后431", welcome: "改后欢迎431",
    aiMode: "always", quickButtons: ["改后按钮431"] });
  s1.embed = { ...s1.embed, label: "改后431", allowedOrigins: [] };
  s1.workHours = { ...s1.workHours, exceptions: [] };
  await action("saveSettings", { ...S, settings: s1 });
  const imp = await action("importSettingsBundle", { ...S, content: ed.content });
  const id = dataOf(imp);
  check("整包导入生效 53 项、无忽略、警告含密钥重填与嵌入白名单",
    imp.status === 200 && id.appliedFields?.length === 53
    && id.ignoredFields?.length === 0
    && id.warnings?.some((w) => w.includes("微信 AppSecret"))
    && id.warnings?.some((w) => w.includes("嵌入域名白名单")),
    JSON.stringify(imp.body).slice(0, 400));
  const s2 = await getSettings();
  check("导入后运营配置恢复（品牌/欢迎语/AI模式/快捷按钮/嵌入/节假日例外）",
    s2.brandName === "迁移源431" && s2.welcome === "欢迎语431"
    && s2.aiMode === "off"
    && s2.quickButtons.join(",") === "查物流431,退款431"
    && s2.embed.label === "咨询431"
    && s2.workHours.exceptions?.[0]?.label === "圣诞431",
    JSON.stringify({ b: s2.brandName, w: s2.welcome, ai: s2.aiMode }));
  check("目标已有密钥保留、渠道ID/坐席/会员等级不被迁移包冲掉",
    s2.hasWechatSecret === true
    && s2.httpTools?.[0]?.hasAuth === true
    && s2.channelId === channelId0
    && s2.agents.map((a) => a.name).join(",") === agentNames0
    && s2.memberLevels?.["客户431"] === 2,
    JSON.stringify({ ch: s2.channelId, ml: s2.memberLevels }));

  // D：部分包只改带字段，非白名单字段忽略明示
  const partial = JSON.stringify({
    format: "juzhong-kefu-settings-bundle", bundleVersion: 1,
    settings: { brandName: "部分导入431", agents: [],
      memberLevels: { "客户431": 0 }, channelId: "hacked431" },
  });
  const pImp = dataOf(await action("importSettingsBundle",
    { ...S, content: partial }));
  const s3 = await getSettings();
  check("部分包只生效品牌、身份字段忽略且不改原值",
    pImp.appliedFields?.join(",") === "brandName"
    && pImp.ignoredFields?.includes("agents")
    && pImp.ignoredFields?.includes("channelId")
    && s3.brandName === "部分导入431" && s3.welcome === "欢迎语431"
    && s3.channelId === channelId0
    && s3.memberLevels?.["客户431"] === 2
    && s3.agents.length > 0,
    JSON.stringify(pImp).slice(0, 300));

  // E：夹带密钥整包拒绝且不回显、不生效
  const leak = JSON.stringify({
    format: "juzhong-kefu-settings-bundle", bundleVersion: 1,
    settings: { brandName: "不该生效431", wechatAppSecret: "LEAK431" },
  });
  const leakR = await action("importSettingsBundle", { ...S, content: leak });
  check("夹带密钥拒绝、错误不回显密钥、设置未改",
    leakR.status !== 200 && errOf(leakR).includes("夹带密钥")
    && !errOf(leakR).includes("LEAK431")
    && (await getSettings()).brandName === "部分导入431",
    JSON.stringify(leakR.body).slice(0, 200));
  const toolLeak = JSON.stringify({
    format: "juzhong-kefu-settings-bundle", bundleVersion: 1,
    settings: { httpTools: [{ id: "t2", name: "工具2", description: "",
      url: "https://example.com/t2", method: "GET", authType: "bearer",
      authValue: "LEAKTOOL431", hasAuth: true, params: [], enabled: true }] },
  });
  const toolLeakR = await action("importSettingsBundle",
    { ...S, content: toolLeak });
  check("工具凭据夹带同样拒绝",
    toolLeakR.status !== 200 && errOf(toolLeakR).includes("httpTools.authValue")
    && !errOf(toolLeakR).includes("LEAKTOOL431"));

  // F：校验不过整包拒绝不半执行（渠道全停用/分配组不存在）
  const allOff = JSON.stringify({
    format: "juzhong-kefu-settings-bundle", bundleVersion: 1,
    settings: { brandName: "不该生效2-431",
      channels: bundle.settings.channels.map((c) => ({ ...c, enabled: false })) },
  });
  const allOffR = await action("importSettingsBundle", { ...S, content: allOff });
  check("渠道全停用整包拒绝、品牌未被半执行改掉",
    allOffR.status !== 200 && errOf(allOffR).includes("至少启用一个接入渠道")
    && (await getSettings()).brandName === "部分导入431",
    errOf(allOffR));
  const ghost = JSON.stringify({
    format: "juzhong-kefu-settings-bundle", bundleVersion: 1,
    settings: { channels: bundle.settings.channels.map((c, i) =>
      i === 0 ? { ...c, assignGroup: "不存在组431" } : c) },
  });
  const ghostR = await action("importSettingsBundle", { ...S, content: ghost });
  check("分配技能组不存在整包拒绝",
    ghostR.status !== 200 && errOf(ghostR).includes("不存在组431"),
    errOf(ghostR));

  // G：坏包格式逐类拒绝
  const badJson = await action("importSettingsBundle", { ...S, content: "不是JSON431" });
  const wrongFmt = await action("importSettingsBundle", { ...S,
    content: JSON.stringify({ format: "other", bundleVersion: 1, settings: { brandName: "x" } }) });
  const newVer = await action("importSettingsBundle", { ...S,
    content: JSON.stringify({ format: "juzhong-kefu-settings-bundle",
      bundleVersion: 2, settings: { brandName: "x" } }) });
  const empty = await action("importSettingsBundle", { ...S,
    content: JSON.stringify({ format: "juzhong-kefu-settings-bundle",
      bundleVersion: 1, settings: {} }) });
  check("坏JSON/格式不符/版本过新/空包均拒绝并指明原因",
    errOf(badJson).includes("不是合法的 JSON")
    && errOf(wrongFmt).includes("不是聚众客服设置迁移包")
    && errOf(newVer).includes("版本比当前系统新")
    && errOf(empty).includes("没有可导入的设置字段"),
    JSON.stringify([errOf(badJson), errOf(wrongFmt), errOf(newVer), errOf(empty)]));

  // H：高影响开关导入警告（开放注册），随即恢复关闭
  const openReg = dataOf(await action("importSettingsBundle", { ...S,
    content: JSON.stringify({ format: "juzhong-kefu-settings-bundle",
      bundleVersion: 1, settings: { allowOpenRegistration: true } }) }));
  check("开放注册导入生效且警告明示",
    openReg.warnings?.some((w) => w.includes("开放注册"))
    && (await getSettings()).allowOpenRegistration === true);
  await action("importSettingsBundle", { ...S,
    content: JSON.stringify({ format: "juzhong-kefu-settings-bundle",
      bundleVersion: 1, settings: { allowOpenRegistration: false } }) });
  check("开放注册已恢复关闭",
    (await getSettings()).allowOpenRegistration === false);

  // I：权限边界——普通客服与未登录不能导出/导入
  await action("createAccount", { ...S, account: "agent431@example.com",
    name: "客服431", role: "agent", password: "AgentInit431!" });
  const agent = await loginAs("agent431@example.com", "AgentInit431!",
    "AgentPass431!");
  const agentExp = await action("exportSettingsBundle",
    { sessionToken: agent });
  const agentImp = await action("importSettingsBundle",
    { sessionToken: agent, content: partial });
  const anonExp = await action("exportSettingsBundle", { sessionToken: "" });
  check("普通客服导出/导入均被拒、未登录被拒",
    agentExp.status !== 200 && agentImp.status !== 200
    && anonExp.status !== 200,
    JSON.stringify([agentExp.status, agentImp.status, anonExp.status]));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
