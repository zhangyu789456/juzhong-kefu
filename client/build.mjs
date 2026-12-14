// 聚众客服前端构建（独立部署版）：
// Bun.build 打包 React 应用到 public/assets/，PostCSS + Tailwind 处理
// theme.css，生成 public/index.html。产物由 server.bundle.mjs 静态托管。
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import tailwindcss from "@tailwindcss/postcss";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = join(root, "public");
const assetsDir = join(publicDir, "assets");

rmSync(publicDir, { recursive: true, force: true });
mkdirSync(assetsDir, { recursive: true });

// theme.css 单独走 PostCSS，这里把 JS 里的 css import 置空，避免重复打包
const stubCss = {
  name: "stub-css",
  setup(build) {
    build.onResolve({ filter: /\.css$/ }, (args) => ({ path: args.path, namespace: "stub-css" }));
    build.onLoad({ filter: /.*/, namespace: "stub-css" }, () => ({ contents: "", loader: "js" }));
  },
};

const result = await Bun.build({
  entrypoints: [join(root, "client/src/main.tsx")],
  outdir: assetsDir,
  target: "browser",
  // v2.7.4 代码分割：recharts/livekit 等动态 import 独立成 chunk，
  // 首屏只下主包，打开统计页/通话时才下对应 chunk
  splitting: true,
  minify: true,
  naming: "[name]-[hash].[ext]",
  publicPath: "./assets/",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  plugins: [stubCss],
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
const entry = result.outputs.find((o) => o.kind === "entry-point");
if (!entry) throw new Error("前端构建未产出入口文件");
const entryName = entry.path.split("/").pop();

// Tailwind CSS
const themeCss = readFileSync(join(root, "client/src/theme.css"), "utf8");
const processed = await postcss([tailwindcss()]).process(themeCss, {
  from: join(root, "client/src/theme.css"),
});
const cssHash = createHash("sha256").update(processed.css).digest("hex").slice(0, 8);
const cssName = `theme-${cssHash}.css`;
writeFileSync(join(assetsDir, cssName), processed.css);

// index.html：注入构建后的 JS/CSS 路径（相对路径，与 ./actions 协议一致）
const template = readFileSync(join(root, "client/index.html"), "utf8");
const html = template.replace(
  '<script src="./src/main.tsx" type="module"></script>',
  `<link rel="stylesheet" href="./assets/${cssName}" />\n    <script src="./assets/${entryName}" type="module"></script>`,
);
if (!html.includes(entryName)) throw new Error("index.html 模板注入失败");
writeFileSync(join(publicDir, "index.html"), html);

console.log(`前端构建完成: public/index.html + assets/${entryName} + assets/${cssName}（共 ${result.outputs.length + 1} 个文件）`);
