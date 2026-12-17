// v2.7.11 UI 重构回归（静态校验，不起服务）：
// 设计令牌完整性 / 关键文字对比度（WCAG 相对亮度）/ 版本一致 /
// 登录页尺寸未动 / 悬浮窗尺寸 / 官网响应式口径 / 未配置如实标注。
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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
ok(pkg.version === "2.7.11", `package.json 版本 ${pkg.version}`);
ok(read("server/src/update-core.ts").includes('CURRENT_VERSION = "2.7.11"'), "update-core 版本 2.7.11");
ok(site.includes("v2.7.11"), "官网版本 v2.7.11");
ok(read("README.md").includes("v2.7.11"), "README 版本 v2.7.11");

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

console.log(fail ? `\n${fail} 项失败` : "\n全部通过");
process.exit(fail ? 1 : 0);
