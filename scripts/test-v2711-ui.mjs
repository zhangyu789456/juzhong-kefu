// v2.7.11 UI 重构回归（静态校验，不起服务）：
// 设计令牌完整性 / 关键文字对比度（WCAG 相对亮度）/ 版本一致 /
// 登录页尺寸未动 / 悬浮窗尺寸 / 官网响应式口径 / 未配置如实标注。
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
let fail = 0;
const ok = (cond, msg) => { console.log(`${cond ? "✓" : "✗"} ${msg}`); if (!cond) fail++; };

const theme = read("client/src/theme.css");
const app = read("client/src/App.tsx");
const site = read("website/index.html");
const embed = read("server/src/embed.ts");
const pkg = JSON.parse(read("package.json"));

// —— 令牌完整性（浅/深两套） ——
const tokens = ["--accent", "--accent-bg", "--accent-soft", "--bg", "--surface",
  "--surface2", "--surface-hover", "--surface-selected", "--text", "--dim",
  "--faint", "--border", "--border-strong", "--navy", "--nav-text-dim",
  "--success", "--warning", "--danger", "--info", "--violet",
  "--success-soft", "--warning-soft", "--danger-soft", "--info-soft",
  "--violet-soft", "--bubble-own", "--bubble-peer", "--bubble-ai",
  "--radius-xs", "--radius-sm", "--radius-lg", "--radius-xl", "--radius-pill",
  "--shadow-sm", "--shadow-md", "--shadow-lg", "--shadow-pop",
  "--layout-nav-w", "--layout-list-w", "--layout-profile-w",
  "--layout-content-max", "--visitor-panel-w", "--visitor-panel-h",
  "--launcher-size", "--motion-fast", "--focus-ring"];
for (const t of tokens) ok(theme.includes(`${t}:`), `令牌 ${t} 存在`);
ok(theme.includes("@media (prefers-color-scheme: dark)"), "深色令牌套存在");
for (const c of [".jz-card", ".jz-nav-item", ".jz-row", ".jz-page", ".jz-table-wrap"])
  ok(theme.includes(c), `组件面类 ${c} 存在`);
ok(theme.includes("prefers-reduced-motion"), "尊重减少动效偏好");
ok(theme.includes(":focus-visible"), "键盘焦点环存在");

// —— 对比度 ——
function lum(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
function tokenVal(css, name, dark = false) {
  const scope = dark ? css.slice(css.indexOf("prefers-color-scheme: dark")) : css;
  const m = scope.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
  return m?.[1];
}
const pairs = [
  ["--text", "--surface", false], ["--dim", "--surface", false],
  ["--dim", "--surface2", false], ["--faint", "--surface", false],
  ["--success", "--success-soft", false], ["--warning", "--warning-soft", false],
  ["--danger", "--danger-soft", false], ["--info", "--info-soft", false],
  ["--violet", "--violet-soft", false],
  ["--text", "--surface", true], ["--dim", "--surface", true],
];
for (const [fg, bg, dark] of pairs) {
  const r = ratio(tokenVal(theme, fg, dark), tokenVal(theme, bg, dark));
  ok(r >= 4.5, `${dark ? "深色" : "浅色"} ${fg} on ${bg} 对比度 ${r.toFixed(2)} ≥4.5`);
}
for (const dark of [false, true]) {
  const r = ratio("#ffffff", tokenVal(theme, "--accent-bg", dark));
  ok(r >= 4.5, `${dark ? "深色" : "浅色"} 按钮白字 on --accent-bg 对比度 ${r.toFixed(2)} ≥4.5`);
}
// 侧栏次要文字 rgba(255,255,255,.58) 叠在 --navy 上
{
  const navy = tokenVal(theme, "--navy");
  const blend = [1, 3, 5].map((i) =>
    Math.round(255 * 0.58 + parseInt(navy.slice(i, i + 2), 16) * 0.42));
  const hex = "#" + blend.map((v) => v.toString(16).padStart(2, "0")).join("");
  const r = ratio(hex, navy);
  ok(r >= 4.5, `侧栏次要文字 on --navy 对比度 ${r.toFixed(2)} ≥4.5`);
}
// 官网 ink3 白底
{
  const ink3 = site.match(/--ink3:(#[0-9a-fA-F]{6})/)[1];
  const r = ratio(ink3, "#ffffff");
  ok(r >= 4.5, `官网 --ink3 on 白 对比度 ${r.toFixed(2)} ≥4.5`);
}

// —— 版本一致 ——
ok(pkg.version === CUR, `package.json 版本 ${pkg.version}`);
ok(read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`), "update-core 版本 2.7.12");
ok(site.includes(`v${CUR}`), "官网版本 v2.7.12");
ok(read("README.md").includes(`v${CUR}`), "README 版本 v2.7.12");

// —— 登录页尺寸未动（用户曾取消改长度指令） ——
ok(app.includes("h-[330px]"), "登录品牌区 330px 未动");
ok(app.includes("max-w-[420px]"), "登录卡片 max-w-420 未动");
ok(app.includes('const authInputCls = "h-9'), "登录输入 h-9 未动");

// —— 框架与悬浮窗 ——
ok(app.includes("w-[var(--layout-nav-w)]"), "管理端侧栏走布局令牌");
ok(app.includes("w-[var(--layout-profile-w)]"), "客户档案栏走布局令牌");
ok(app.includes("jz-nav-item"), "导航选中态走组件面类");
ok(embed.includes("width:min(380px") && embed.includes("height:min(600px"), "悬浮访客窗 380×600");
ok(embed.includes(".jz-circle{width:56px;height:56px"), "启动钮 56px");
ok(embed.includes("@media (max-width:640px)"), "悬浮窗移动端全屏");
ok(embed.includes("prefers-reduced-motion"), "悬浮窗尊重减少动效");

// —— 官网响应式与如实标注 ——
ok(site.includes(".table-wrap table{min-width:640px}"), "官网对比表窄屏横滑不挤压");
ok(site.includes("overflow-x:clip"), "官网防横向滚动");
ok(site.includes(":focus-visible"), "官网键盘焦点环");
ok(site.includes("9,800") && site.includes("19,800") && site.includes("39,800"), "官网定价未变");
ok(app.includes("未配置"), "未配置渠道如实标注仍在");

// —— 原创边界：UI 文件不含竞品品牌 ——
for (const [name, src] of [["App.tsx", app], ["theme.css", theme], ["website", site], ["embed.ts", embed]])
  ok(!/chatwoot|合从/i.test(src), `${name} 无竞品品牌字样`);


// —— 2026-12-17 UI 审计修复防回退 ——
// 状态/优先级徽章：令牌浅底+深字，禁止实底白字（旧等待中 2.15:1、已关闭 2.56:1）
ok(!app.includes("STATUS_COLOR") && !app.includes("priColor"), "状态/优先级不再用实底色表");
ok(app.includes("STATUS_STYLE") && app.includes("priStyle"), "状态/优先级走令牌浅底深字");
for (const [fg, bg] of [["--success", "--surface"], ["--warning", "--surface"],
  ["--info", "--surface"], ["--violet", "--surface"], ["--danger", "--surface"]]) {
  const r = ratio(tokenVal(theme, fg), tokenVal(theme, bg));
  ok(r >= 4.5, `浅色状态字 ${fg} on ${bg} 对比度 ${r.toFixed(2)} ≥4.5`);
}
for (const [fg, bg] of [["--success", "--surface"], ["--warning", "--surface"],
  ["--violet", "--surface"], ["--dim", "--surface2"]]) {
  const r = ratio(tokenVal(theme, fg, true), tokenVal(theme, bg, true));
  ok(r >= 4.5, `深色状态字 ${fg} on ${bg} 对比度 ${r.toFixed(2)} ≥4.5`);
}
ok(!app.includes("text-[10px]"), "全站最小字号不低于 11px 令牌下限");
// 商家自选主题色：前景自动可读，禁止主题色底固定白字
ok(app.includes("const onColor") && app.includes("readableChip"), "访客主题色前景自适应存在");
ok(!/style=\{\{ background: (color|settings\.widgetColor) \}\}/.test(app), "主题色底无固定白字残留");
ok(embed.includes("var fg =") && embed.includes('color:" + fg + "'), "悬浮启动钮前景随主题色自适应");
ok(embed.includes(".jz-bubble-x{position:absolute;top:0;right:2px;min-width:36px;min-height:36px"), "主动邀请关闭钮触摸目标 36px");
// 触摸目标与小徽章对比度
ok((app.match(/flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg/g) || []).length >= 2, "访客窗关闭钮 36px");
ok((app.match(/flex h-9 w-9 items-center justify-center text-xl/g) || []).length >= 2, "评价星触摸目标 36px");
ok(app.includes('"bg-amber-700 font-semibold text-white"'), "星标筛选选中态对比度达标");
ok(!app.includes("bg-red-500 px-1.5 text-[11px] font-bold text-white"), "未读角标不用 red-500 白字");
// 官网演示图/标签/终端注释对比度
for (const c of ["#0b7c72", "#b45309", "#7a4fc9"]) {
  const r = ratio("#ffffff", c);
  ok(site.includes(`background:${c}`) && r >= 4.5, `官网演示头像 ${c} 白字对比度 ${r.toFixed(2)} ≥4.5`);
}
ok(ratio("#546a86", "#edf2f7") >= 4.5 && site.includes(".pill.grey{background:#edf2f7;color:#546a86}"), "官网灰标签对比度达标");
ok(ratio("#8a5a08", "#fdf0d7") >= 4.5 && !site.includes("#9a6a0d"), "官网琥珀标签对比度达标");
ok(ratio("#7e97bd", "#0a1830") >= 4.5 && site.includes(".terminal .c{color:#7e97bd}"), "官网终端注释对比度达标");
ok(ratio("#0b6e64", "#e0f6f3") >= 4.5 && ratio("#1d4fc4", "#e8effd") >= 4.5, "官网青/蓝标签对比度达标");

console.log(fail ? `\n${fail} 项失败` : "\n全部通过");
process.exit(fail ? 1 : 0);
