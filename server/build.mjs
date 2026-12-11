// 聚众客服服务端构建（独立部署版）：
// 把 runner + 全部业务动作打包为仓库根目录 server.bundle.mjs，
// 并把 drizzle/ 迁移 SQL 复制到 migrations/（运行器与在线更新的布局约定）。
// 两个产物都是构建生成物，已在 .gitignore 中，git pull 后重新 build 即可。
import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const result = await Bun.build({
  entrypoints: [join(root, "server/src/runner.ts")],
  outdir: root,
  naming: "server.bundle.mjs",
  target: "bun",
  minify: false,
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

const migrationsDir = join(root, "migrations");
rmSync(migrationsDir, { recursive: true, force: true });
mkdirSync(migrationsDir, { recursive: true });
const sqlFiles = readdirSync(join(root, "drizzle")).filter((f) => f.endsWith(".sql")).sort();
for (const file of sqlFiles) {
  copyFileSync(join(root, "drizzle", file), join(migrationsDir, file));
}

console.log(`服务端构建完成: server.bundle.mjs + migrations/（${sqlFiles.length} 个迁移）`);
