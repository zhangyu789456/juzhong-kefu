// v4.4.6 回归：访客公告横幅（停业/维护/活动口径定时
// 上下线）。改前实测（v4.4.5 本地服务）：管理员保存
// visitorAnnouncementText/起止时间回 200 但被静默丢弃、
// 回读无该字段，getVisitorConfig 无 announcement，临时
// 公告只能改欢迎语凑数或逐个会话解释。现设置三字段存
// settings JSON（无迁移），生效判定只经服务端
// activeVisitorAnnouncement，访客配置只下发当前生效文案
// （未到开始不泄露、到期自动下线），保存校验整包拒绝
// 坏窗口，旧客户端不带字段保留原公告，迁移包带公告并
// 警告。运行前先 build。
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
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
check("package.json 版本 4.4.6", JSON.parse(read("package.json")).version === "4.4.6");
check("update-core CURRENT_VERSION 4.4.6",
  read("server/src/update-core.ts").includes('CURRENT_VERSION = "4.4.6"'));
const site = read("website/index.html");
check("官网 v4.4.6 与 v4.4<em>.6</em> 且无旧版、含访客公告横幅说明",
  site.includes("v4.4.6") && site.includes("v4.4<em>.6</em>")
  && !site.includes("v4.4.5") && site.includes("访客公告横幅"));
const readme = read("README.md");
check("README 当前版本与发布说明 v4.4.6、无迁移至 0061",
  readme.includes("当前版本：**v4.4.6**")
  && readme.includes("## v4.4.6 发布说明")
  && readme.includes("drizzle/0001–0061"));
const actions = read("server/src/actions.ts");
check("VERSION_HISTORY 首条 4.4.6",
  actions.indexOf('version: "4.4.6"') > 0
  && actions.indexOf('version: "4.4.6"') < actions.indexOf('version: "4.4.5"'));
check("AGENTS.md v4.4.6 口径行",
  read("AGENTS.md").includes("（v4.4.6）：访客公告横幅唯一口径"));
check("唯一判定/校验助手接线（访客配置只下发生效文案）",
  actions.includes("function activeVisitorAnnouncement")
  && actions.includes("function normalizeVisitorAnnouncement")
  && actions.includes("announcement: activeVisitorAnnouncement(s)")
  && actions.includes("normalizeVisitorAnnouncement(merged)"));
check("迁移包白名单含公告三字段",
  actions.includes('"visitorAnnouncementText", "visitorAnnouncementStartsAt"')
  && actions.includes("visitorAnnouncementEndsAt: s.visitorAnnouncementEndsAt"));
const app = read("client/src/App.tsx");
check("前端公告横幅双表面+设置表单+状态明示",
  app.includes("function AnnouncementBanner")
  && app.includes("text={cfg?.announcement ?? \"\"}")
  && app.includes("text={activeAnnouncementOf(settings)}")
  && app.includes("访客公告横幅（停业 / 维护 / 活动口径，定时上下线）")
  && app.includes("announcementStatusText(form)"));
check("访客公告 8 语言关闭文案",
  (read("client/src/i18n.tsx").match(/announcementClose:/g) ?? []).length >= 9);
check("登录页尺寸未动", app.includes("h-[330px]") && app.includes("max-w-[420px]"));
check("定价口径未动",
  site.includes("9,800") && site.includes("19,800") && site.includes("39,800"));

// ---- 功能断言（本地服务）----
const work = mkdtempSync(join(tmpdir(), "juzhong-v446-"));
const port = 44600 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, { method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (r) => r.body.data ?? {};
const errOf = (r) => JSON.stringify(r.body).slice(0, 240);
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
      INITIAL_ADMIN_PASSWORD: "TestPass446!",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      LLM_BASE_URL: "", LLM_API_KEY: "", LLM_MODEL: "" },
    stdio: ["ignore", "pipe", "pipe"] });
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) health = await r.json(); } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("/health 版本 4.4.6", health?.version === "4.4.6", JSON.stringify(health));
  const S = { sessionToken: await loginAs("admin", "TestPass446!", "NewPass446!") };
  await action("createAccount", { ...S, account: "a446@example.com",
    name: "客服甲446", role: "agent", password: "AgentInit446!" });
  const A = { sessionToken: await loginAs("a446@example.com", "AgentInit446!", "AgentPass446!") };

  const settingsOf = async (who = S) =>
    dataOf(await action("getSettings", who)).settings ?? {};
  const visitorCfg = async () => dataOf(await action("getVisitorConfig", {}));
  const saveAnnouncement = async (patch, who = S) => {
    const cur = await settingsOf();
    return action("saveSettings", { ...who,
      settings: { ...cur, ...patch } });
  };
  const H = 3600e3, now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();

  // 默认未发布：访客配置公告为空串、设置三字段为空
  const cfg0 = await visitorCfg();
  const set0 = await settingsOf();
  check("默认未发布公告（访客配置空串、设置三字段空）",
    cfg0.announcement === ""
    && set0.visitorAnnouncementText === ""
    && set0.visitorAnnouncementStartsAt === ""
    && set0.visitorAnnouncementEndsAt === "",
    errOf({ body: cfg0 }));

  // 生效中公告：访客配置下发文案、设置回读 ISO、普通客服可见设置
  const activeText = "春节停业公告446：初一至初三暂停人工接待，留言照常受理";
  const save1 = await saveAnnouncement({
    visitorAnnouncementText: activeText,
    visitorAnnouncementStartsAt: iso(now - H),
    visitorAnnouncementEndsAt: iso(now + 24 * H) });
  const cfg1 = await visitorCfg();
  const set1 = await settingsOf();
  const setAgent = await settingsOf(A);
  check("生效中公告访客配置下发、设置回读、普通客服可见",
    save1.status === 200 && cfg1.announcement === activeText
    && set1.visitorAnnouncementText === activeText
    && set1.visitorAnnouncementStartsAt === iso(now - H)
    && setAgent.visitorAnnouncementText === activeText,
    errOf(save1));

  // 普通客服不能改公告（saveSettings 仅管理员），公告不变
  const agentSave = await saveAnnouncement(
    { visitorAnnouncementText: "客服擅自改公告446" }, A);
  check("普通客服保存设置被拒、公告不变",
    agentSave.status >= 400
    && (await visitorCfg()).announcement === activeText,
    errOf(agentSave));

  // 未来公告：设置保存成功但访客配置不泄露文案
  const futureText = "双十一活动公告446：未到开始不许泄露";
  const save2 = await saveAnnouncement({
    visitorAnnouncementText: futureText,
    visitorAnnouncementStartsAt: iso(now + 24 * H),
    visitorAnnouncementEndsAt: iso(now + 48 * H) });
  const cfg2 = await visitorCfg();
  check("未来公告保存成功但访客配置不泄露文案",
    save2.status === 200 && cfg2.announcement === ""
    && !JSON.stringify(cfg2).includes("双十一")
    && (await settingsOf()).visitorAnnouncementText === futureText,
    errOf(save2));

  // 已过期公告：允许保存（不拦其他设置），访客配置不展示
  const save3 = await saveAnnouncement({
    visitorAnnouncementText: "已过期公告446",
    visitorAnnouncementStartsAt: iso(now - 48 * H),
    visitorAnnouncementEndsAt: iso(now - H) });
  check("已过期公告允许保存、访客配置不展示",
    save3.status === 200 && (await visitorCfg()).announcement === "",
    errOf(save3));

  // 校验拒绝：结束≤开始 / 只填时间没文案 / 坏格式 / 超 366 天，
  // 且拒绝后原公告不变
  const badCases = [
    ["结束不晚于开始", { visitorAnnouncementText: "坏窗口446",
      visitorAnnouncementStartsAt: iso(now + H),
      visitorAnnouncementEndsAt: iso(now + H) }],
    ["只填时间没文案", { visitorAnnouncementText: "",
      visitorAnnouncementStartsAt: iso(now + H),
      visitorAnnouncementEndsAt: "" }],
    ["开始时间坏格式", { visitorAnnouncementText: "坏格式446",
      visitorAnnouncementStartsAt: "不是时间",
      visitorAnnouncementEndsAt: "" }],
    ["超 366 天", { visitorAnnouncementText: "超长公告446",
      visitorAnnouncementStartsAt: iso(now - H),
      visitorAnnouncementEndsAt: iso(now + 400 * 24 * H) }],
  ];
  for (const [name, patch] of badCases) {
    const r = await saveAnnouncement(patch);
    check(`保存校验拒绝：${name}，原公告不变`,
      r.status >= 400
      && (await settingsOf()).visitorAnnouncementText === "已过期公告446",
      errOf(r));
  }

  // 立即生效长期公告 + 旧客户端不带公告字段保存保留原公告
  const longText = "系统维护公告446：今晚 23 点起维护两小时";
  await saveAnnouncement({ visitorAnnouncementText: longText,
    visitorAnnouncementStartsAt: "", visitorAnnouncementEndsAt: "" });
  check("无起止时间公告立即生效长期展示",
    (await visitorCfg()).announcement === longText);
  const cur = await settingsOf();
  const legacy = { ...cur, welcome: "旧客户端保存欢迎语446" };
  delete legacy.visitorAnnouncementText;
  delete legacy.visitorAnnouncementStartsAt;
  delete legacy.visitorAnnouncementEndsAt;
  const legacySave = await action("saveSettings",
    { ...S, settings: legacy });
  const setAfterLegacy = await settingsOf();
  check("旧客户端不带公告字段保存保留原公告",
    legacySave.status === 200
    && setAfterLegacy.visitorAnnouncementText === longText
    && setAfterLegacy.welcome === "旧客户端保存欢迎语446"
    && (await visitorCfg()).announcement === longText,
    errOf(legacySave));

  // 迁移包：导出含公告三字段；导入未来公告警告明示且不泄露，
  // 导入生效公告后访客可见
  const exported = dataOf(await action("exportSettingsBundle", S));
  const bundle = JSON.parse(exported.content ?? "{}");
  check("迁移包导出含公告三字段、fieldCount 58",
    bundle.settings?.visitorAnnouncementText === longText
    && "visitorAnnouncementStartsAt" in (bundle.settings ?? {})
    && "visitorAnnouncementEndsAt" in (bundle.settings ?? {})
    && exported.fieldCount === 58,
    `fieldCount=${exported.fieldCount}`);
  bundle.settings.visitorAnnouncementText = "迁移未来公告446";
  bundle.settings.visitorAnnouncementStartsAt = iso(now + 24 * H);
  bundle.settings.visitorAnnouncementEndsAt = iso(now + 48 * H);
  const imported = await action("importSettingsBundle",
    { ...S, content: JSON.stringify(bundle) });
  const imp = dataOf(imported);
  check("迁移包导入未来公告警告明示、访客不泄露",
    imported.status === 200
    && (imp.warnings ?? []).some((w) => w.includes("访客公告横幅"))
    && (imp.appliedFields ?? []).includes("visitorAnnouncementText")
    && (await visitorCfg()).announcement === "",
    errOf(imported));
  bundle.settings.visitorAnnouncementText = "迁移生效公告446";
  bundle.settings.visitorAnnouncementStartsAt = "";
  bundle.settings.visitorAnnouncementEndsAt = "";
  const imported2 = await action("importSettingsBundle",
    { ...S, content: JSON.stringify(bundle) });
  check("迁移包导入生效公告访客可见",
    imported2.status === 200
    && (await visitorCfg()).announcement === "迁移生效公告446",
    errOf(imported2));

  // 清空文案与时间下线
  const cleared = await saveAnnouncement({
    visitorAnnouncementText: "",
    visitorAnnouncementStartsAt: "",
    visitorAnnouncementEndsAt: "" });
  check("清空文案与时间公告下线",
    cleared.status === 200 && (await visitorCfg()).announcement === "",
    errOf(cleared));
} finally {
  if (proc) proc.kill();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
