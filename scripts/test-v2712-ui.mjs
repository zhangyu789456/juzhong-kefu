// v2.7.12 前端审计回归（静态校验，不起服务、不做视觉验证）：
// 三栏窄屏钳制 / 移动底栏安全区 / 空与错误状态 / SSE 断线重连 /
// 长动作超时 / 键盘焦点陷阱 / 状态色对比度 / 访客窗触摸区 /
// 头像嵌套交互 / 登录页尺寸未动。
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
let fail = 0;
const ok = (cond, msg) => { console.log(`${cond ? "✓" : "✗"} ${msg}`); if (!cond) fail++; };

const theme = read("client/src/theme.css");
const app = read("client/src/App.tsx");
const api = read("client/src/api.ts");
const sdk = read("client/src/sdk-client.ts");

// —— 对比度工具 ——
function lum(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
function tokenVal(name, dark = false) {
  const scope = dark ? theme.slice(theme.indexOf("prefers-color-scheme: dark")) : theme;
  return scope.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
}

// —— 三栏：侧栏宽必须与令牌一致，否则 1280 档案展开时聊天区 <480 ——
const navToken = Number(theme.match(/--layout-nav-w:\s*(\d+)px/)?.[1]);
const sidebarW = Number(app.match(/const sidebarW = viewportW >= 768 \? (\d+) : 0/)?.[1]);
ok(navToken === 224, `侧栏令牌 ${navToken}px`);
ok(sidebarW === navToken, `工作台钳制用侧栏宽 ${sidebarW} 与令牌一致`);
{
  const maxList = Math.max(240, Math.min(420, 1280 - sidebarW - 288 - 480));
  const chat = 1280 - navToken - maxList - 288; // 实际侧栏按令牌宽渲染
  ok(chat >= 480, `1280px 档案展开时聊天区 ${chat}px ≥480`);
}
ok(app.includes("aria-valuemax={maxListWidth}"), "列表拖宽把手 aria-valuemax 为实际钳制上限");
ok(app.includes('e.key === "Home"') && app.includes('e.key === "End"'), "列表拖宽把手支持 Home/End");

// —— 移动底栏安全区：刘海屏底栏含 safe-area，内容/列表/Toast 都要让开 ——
ok(app.includes("max-md:pb-[calc(5rem+env(safe-area-inset-bottom))]"), "非工作台页底部留白含安全区");
ok(app.includes("h-[calc(100dvh-3.75rem-env(safe-area-inset-bottom))]"), "工作台列表高扣除底栏+安全区");
ok(app.includes("bottom-[calc(6rem+env(safe-area-inset-bottom))]"), "Toast 位置含安全区");

// —— 空/错误状态：查询失败不能伪装成空列表/0/无消息 ——
ok(app.includes("bucketQ.isError && !bucketQ.data"), "会话列表失败走错误态而非空状态");
ok(app.includes("对话列表加载失败"), "会话列表错误态有说明与重试");
ok(app.includes("detailQ.isError"), "对话详情失败有横幅提示");
ok(app.includes("对话内容加载失败"), "对话详情错误横幅文案");
ok(app.includes("overviewQ.isError && value == null"), "今日概览失败不显示假 0");
ok(app.includes("暂无消息"), "聊天流空状态有说明");
ok(app.includes("[overflow-wrap:anywhere]"), "气泡长串（链接/单号）可任意断行不溢出");

// —— SSE：断线退避重连不放弃；未开启/令牌失效才停；503 视为暂时故障 ——
ok(!api.includes("failures <= 3"), "SSE 不再连败 3 次永久放弃");
ok(api.includes("Math.min(30000"), "SSE 重连退避封顶 30 秒");
ok(api.includes("r.status === 404") && api.includes("r.status === 401"), "SSE 未开启/令牌失效停止重试");
ok(api.includes("AbortSignal.timeout(10000)"), "SSE 换票请求有超时不悬挂");
ok(api.includes("hadConnected"), "SSE 重连成功后立即刷新补漏");

// —— 长动作超时：导入确认/导出/对账/打款/验证码/图片等给 65 秒 ——
for (const a of ["confirmKnowledgeFileImport", "undoKnowledgeImport",
  "exportLedgerCsv", "exportQualityReportCsv", "reconcileFunds",
  "executeAfterSalePayout", "executeTransferPayout", "sendVerificationCode",
  "sendImageMessage", "loadDemo"])
  ok(sdk.includes(`"${a}"`), `长动作 ${a} 在 65 秒清单`);
ok(sdk.includes("可能已生效"), "超时文案提示结果可能已生效、防盲目重试重复副作用");
ok(/toastKindOf[\s\S]{0,200}超时/.test(app), "超时 Toast 按失败级播报");

// —— 键盘/焦点：弹窗 Tab 陷阱在焦点落到容器/背景时也要拉回 ——
ok(app.includes("!f.includes(document.activeElement as HTMLElement)"), "弹窗 Tab 焦点在外时拉回弹窗内");
ok(app.includes("(e.target as HTMLElement).blur()"), "输入中按 Esc 只失焦不返回列表丢草稿");
ok(app.includes("e.currentTarget.open = false"), "「更多」浮层 Esc 可关闭");

// —— 头像：嵌入访客窗无编辑权限不做可聚焦按钮；列表内不嵌套交互 ——
ok(app.includes("canEdit: false") || app.includes("canEdit?: boolean"), "头像编辑权限默认关（访客窗）");
ok(app.includes("canEdit: true"), "管理端头像可编辑");
ok(app.includes("<Avatar name={c.visitorName} size={48} interactive={false}"), "会话列表头像非嵌套按钮");
// 字母头像兜底底色：白字对比度（各色相）
{
  const m = app.match(/hsl\(\$\{hue\} 60% (\d+)%\)/);
  const light = Number(m?.[1]);
  const hslHex = (h, s, l) => {
    s /= 100; l /= 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return "#" + [f(0), f(8), f(4)].map((v) =>
      Math.round(v * 255).toString(16).padStart(2, "0")).join("");
  };
  for (const hue of [210, 150, 30, 270, 340, 180]) {
    const r = ratio("#ffffff", hslHex(hue, 60, light));
    ok(r >= 4.5, `字母头像 hue=${hue} 白字对比度 ${r.toFixed(2)} ≥4.5`);
  }
}

// —— 状态/优先级色：走令牌 + Pill 双通道，禁止裸色白字小胶囊 ——
ok(!/const STATUS_COLOR[^;]*#[0-9a-fA-F]{6}/.test(app), "STATUS_COLOR 无裸色值");
ok(app.includes('waiting: { fg: "var(--warning)"'), "等待中状态走 --warning 令牌");
ok(!app.includes("background: STATUS_COLOR"), "状态胶囊不再裸色底白字");
ok(!app.includes("background: priColor"), "优先级胶囊不再裸色底白字");
ok(!app.includes('bg-amber-500 font-semibold text-white'), "星标筛选不再琥珀底白字（约 2.1:1）");
for (const dark of [false, true]) {
  for (const fg of ["--success", "--warning", "--info", "--violet", "--dim"]) {
    const r = ratio(tokenVal(fg, dark), tokenVal("--surface", dark));
    ok(r >= 4.5, `${dark ? "深色" : "浅色"} 状态字 ${fg} on --surface ${r.toFixed(2)} ≥4.5`);
  }
}

// —— 访客悬浮窗触摸区：关闭钮/星级/引用取消 ≥36px ——
ok((app.match(/aria-label=\{(?:vt|t)\.closeChat\} className="flex h-9 w-9/g) ?? []).length >= 2,
  "访客窗关闭钮 36×36（嵌入+预览两处）");
ok((app.match(/flex h-9 w-9 items-center justify-center text-xl/g) ?? []).length >= 2,
  "满意度星级触摸区 36×36（两处）");
ok(app.includes('aria-label="取消引用" className="flex h-9 w-9'), "引用取消钮 36×36");

// —— 宽表窄屏横滑走组件面类 ——
ok((app.match(/jz-table-wrap/g) ?? []).length >= 2, "质检宽表走 .jz-table-wrap 横滑");

// —— 登录页尺寸定版未动 ——
ok(app.includes("h-[330px]"), "登录品牌区 330px 未动");
ok(app.includes("max-w-[420px]"), "登录卡片 max-w-420 未动");
ok(app.includes('const authInputCls = "h-9'), "登录输入 h-9 未动");

console.log(fail ? `\n${fail} 项失败` : "\n全部通过");
process.exit(fail ? 1 : 0);
