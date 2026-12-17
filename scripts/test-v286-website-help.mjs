/* v2.8.6 回归：官网信息密度（定位→渠道→AI→工作台→多端→数据→
   功能矩阵→上手→FAQ→CTA 顺序与真实功能文案、功能矩阵 24 项、
   陈旧版本号清除）+ 帮助 FAQ 6 类（授权域名/坐席满/试用到期/
   续费/备份主密钥/AI 额度，官网 HELP 与售后文档口径一致）+
   版本一致与服务启动。登录页未动（本轮零登录页改动）。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};
const read = (p) => readFileSync(join(root, p), "utf8");
const site = read("website/index.html");
const docs = read("docs/售后支持与常见问题.md");
const pkg = JSON.parse(read("package.json"));
const CUR = pkg.version; // v2.8.7 起当前版本以 package.json 为准

/* ---- 版本一致 ---- */
check("package.json 版本为当前版本", /^\d+\.\d+\.\d+$/.test(pkg.version), pkg.version);
check("update-core 版本与 package.json 一致",
  read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`));
check("官网无陈旧版本号", !site.includes("v2.8.5") && !site.includes("v2.8.6") && !site.includes("v2.8<em>.1"));
check("官网当前版本多处一致",
  (site.match(new RegExp("v" + CUR.replace(/\./g, "\."), "g")) || []).length >= 4 &&
  site.includes(`v${CUR.split(".").slice(0, 2).join(".")}<em>.${CUR.split(".")[2]}</em>`));
check("README 版本与发布说明",
  read("README.md").includes(`当前版本：**v${CUR}**`) &&
  read("README.md").includes(`## v${CUR} 发布说明`));
check("版本清单含当前版本",
  read("server/src/actions.ts").includes(`version: "${CUR}"`));

/* ---- 首页顺序：定位→渠道→AI→工作台→多端→数据→矩阵→上手→FAQ→CTA ---- */
const anchors = [
  ["定位 hero", "装进"], ["渠道", 'id="channels"'], ["AI", 'id="ai"'],
  ["工作台", 'id="workbench"'], ["多端", 'id="mobile"'],
  ["数据", 'id="analytics"'], ["功能矩阵", 'id="all-features"'],
  ["上手", 'id="steps"'], ["FAQ", 'id="faq"'], ["CTA", '<div class="cta-band">'],
];
let last = -1, ordered = true;
for (const [name, a] of anchors) {
  const i = site.indexOf(a);
  if (i <= last) { ordered = false; console.log("    顺序异常:", name, i, last); }
  last = i;
}
check("首页十段顺序正确", ordered);

/* ---- 各段密度关键词（只写已实现/如实标注） ---- */
const density = [
  "一客一套", "7 天全功能试用", "授权离线校验",           // 定位
  "一行嵌入", "渠道级配置", "商品 / 订单卡片", "微信客服接口先行", // 渠道
  "别名问法与 FAQ 图片", "引导流程", "五字段交接摘要", "知识闭环", // AI
  "待回复队列", "重点字段与全文搜索", "话术拼音",          // 工作台
  "访客窗 8 种语言", "macOS 打包中", "iOS 待上架",         // 多端
  "条件导出与资金对账", "备份与主密钥", "AI 额度余额",       // 数据
  "功能矩阵", "上线检查", "部署服务可选",                   // 矩阵/上手
  "先看帮助中心", "在线支付开通前不假装自动到账",            // CTA
];
for (const kw of density) check(`官网含「${kw}」`, site.includes(kw));
const featBlock = site.slice(site.indexOf("var FEATURES="),
  site.indexOf("var CASES="));
check("功能矩阵 24 项",
  (featBlock.match(/^\s*\['/gm) || []).length === 24,
  String((featBlock.match(/^\s*\['/gm) || []).length));

/* ---- 帮助 FAQ 6 类 ---- */
check("帮助含授权与售后分类",
  site.includes("'授权与售后'") && site.includes("helpCats"));
const six = [
  ["授权域名", "域名不一致"], ["坐席满", "坐席已满"],
  ["试用到期", "试用到期"], ["续费", "维护到期"],
  ["备份主密钥", "主密钥"], ["AI 额度", "AI 额度怎么计"],
];
for (const [name, kw] of six) {
  check(`帮助 FAQ 覆盖${name}`, site.includes(kw));
  check(`售后文档覆盖${name}`, docs.includes(kw.replace("怎么计", "")));
}
const helpBlock = site.slice(site.indexOf("var HELP="),
  site.indexOf("var PRICE_COMPARE="));
check("帮助共 20 篇", (helpBlock.match(/\{cat:/g) || []).length === 20,
  String((helpBlock.match(/\{cat:/g) || []).length));
check("授权与售后 8 篇",
  (helpBlock.match(/cat:'授权与售后'/g) || []).length === 8);
check("AI 额度口径为自动扣减（非旧人工计量）",
  site.includes("失败退回") && docs.includes("已接入自动扣减") &&
  !docs.includes("自动余额扣减尚未接入"));
check("售后文档缺口清单已勾销", !docs.includes("- [ ]"));
check("首页 FAQ 含试用/坐席/续费三问",
  site.includes("7 天试用到期会怎样？") &&
  site.includes("坐席已满是什么意思？") &&
  site.includes("维护到期 / 续费怎么算？"));

/* ---- 服务启动验版本 ---- */
const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v286-"));
const port = 28600 + Math.floor(Math.random() * 2000);
const proc = spawn("bun", ["server.bundle.mjs"], {
  cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
    INITIAL_ADMIN_PASSWORD: "TestPass123!" },
  stdio: ["ignore", "pipe", "pipe"],
});
try {
  let health = null;
  for (let i = 0; i < 80 && !health; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`);
      if (r.ok) health = await r.json();
    } catch { /* 未就绪 */ }
    if (!health) await new Promise((r) => setTimeout(r, 250));
  }
  check("服务启动且版本与 package.json 一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
} finally {
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(`\nv2.8.6 官网/帮助回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
