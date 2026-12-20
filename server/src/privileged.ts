/* 在线更新宿主层：文件系统、子进程、部署库直读等宿主能力全部收在这里，
   动作层只能经契约调用。托管环境里本模块在独立宿主进程中按次执行；
   部署包布局（server.bundle.mjs + migrations/ + public/）里随服务常驻，
   定时检查在模块加载时启动（非部署布局直接不启动）。 */
import { definePrivilegedContracts, definePrivilegedHandlers, z } from "./sdk";
import { execFile, spawn } from "node:child_process";
import { createHash, verify } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { inflateRawSync } from "node:zlib";
import { Database } from "bun:sqlite";
import {
CURRENT_VERSION, UPDATE_KEY_ID, UPDATE_MAX_PACKAGE_BYTES, UPDATE_PUBLIC_KEY_PEM,
fetchUpdateCheck, validateUpdateUrl,
type AvailableUpdate, type UpdateSettingsFields,
} from "./update-core";
import {
  deriveLicenceState, licenceAllowsOnlineUpdate,
} from "./licence-core";
import { decryptSecret } from "./secret-core";

export const updateContracts = definePrivilegedContracts({
  updateHostInfo: {
    request: z.object({
      updateServerUrl: z.string().max(500),
      updateChannel: z.enum(["stable", "beta"]),
      updateAutoInstall: z.boolean(),
    }),
    response: z.object({
      serverUrl: z.string(),
      channel: z.enum(["stable", "beta"]),
      autoInstall: z.boolean(),
      deployLayout: z.boolean(),
    }),
    timeoutMs: 30000,
  },
  updateInstallPackage: {
    request: z.object({
      updateServerUrl: z.string().max(500),
      updateChannel: z.enum(["stable", "beta"]),
      updateAutoInstall: z.boolean(),
      downloadUrl: z.string().max(2000),
      latestVersion: z.string().max(30),
      sha256: z.string().max(64),
      size: z.number(),
      signature: z.string().max(1000),
      keyId: z.string().max(60),
      channel: z.string().max(30),
      activeCount: z.number().int().min(0),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    timeoutMs: 240000,
  },
});

/* 环境变量安全读取：读不到就当未设置，绝不抛错 */
function updateEnv(name: string): string {
  try {
    const value = process.env[name];
    return typeof value === "string" ? value : "";
  } catch { return ""; }
}

/* 部署包布局检测：入口是 server.bundle.mjs 且同目录有 migrations/ 与 public/。
   托管运行环境返回 null（只下载校验，不替换文件、不重启、不启动定时检查）。 */
function getDeployRoot(): string | null {
  try {
    const bunMain = (globalThis as { Bun?: { main?: string } }).Bun?.main;
    const entry = (typeof bunMain === "string" && bunMain) || process.argv[1] || "";
    if (!entry.endsWith("server.bundle.mjs")) return null;
    const root = path.dirname(path.resolve(entry));
    if (!existsSync(path.join(root, "migrations"))
      || !existsSync(path.join(root, "public"))) return null;
    return root;
  } catch { return null; }
}

function resolveUpdateDataDir(root: string): string {
  const configured = updateEnv("DATA_DIR").trim();
  if (!configured) return path.join(root, "data");
  return path.isAbsolute(configured) ? configured : path.join(root, configured);
}

type UpdateConfig = {
  serverUrl: string;
  channel: "stable" | "beta";
  autoInstall: boolean;
  publicKeyPem: string;
  deployRoot: string | null;
};

/* 更新配置解析：设置优先，环境变量回落（UPDATE_SERVER_URL / UPDATE_CHANNEL /
   UPDATE_AUTO_INSTALL / UPDATE_PUBLIC_KEY / UPDATE_PUBLIC_KEY_PATH）。
   渠道与自动安装的设置都有默认值，无法区分“未设置”与“设为默认”，因此任一处
   指定 beta / 开启自动安装即生效，只配 .env 的部署也能切渠道与开自动安装。 */
async function getUpdateConfig(fields: UpdateSettingsFields): Promise<UpdateConfig> {
  const deployRoot = getDeployRoot();
  const serverUrl = fields.updateServerUrl.trim() || updateEnv("UPDATE_SERVER_URL").trim();
  const channel: "stable" | "beta" =
    fields.updateChannel === "beta" || updateEnv("UPDATE_CHANNEL").trim() === "beta"
      ? "beta" : "stable";
  const autoInstall = fields.updateAutoInstall
    || updateEnv("UPDATE_AUTO_INSTALL").trim() === "true";
  let publicKeyPem = updateEnv("UPDATE_PUBLIC_KEY").trim();
  if (!publicKeyPem) {
    const keyPath = updateEnv("UPDATE_PUBLIC_KEY_PATH").trim();
    if (keyPath && deployRoot) {
      try {
        const resolved = path.isAbsolute(keyPath) ? keyPath : path.join(deployRoot, keyPath);
        publicKeyPem = (await fsp.readFile(resolved, "utf8")).trim();
      } catch { publicKeyPem = ""; }
    }
  }
  if (!publicKeyPem) publicKeyPem = UPDATE_PUBLIC_KEY_PEM;
  return { serverUrl, channel, autoInstall, publicKeyPem, deployRoot };
}

async function readBodyWithCap(res: Response, cap: number): Promise<Uint8Array> {
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > cap) throw new Error("too-large");
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > cap) {
        try { await reader.cancel(); } catch { /* 忽略 */ }
        throw new Error("too-large");
      }
      chunks.push(value);
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}

type UpdatePackage = { bytes: Uint8Array; zipPath: string | null };

/* 下载更新包并验 SHA-256 与 Ed25519 签名；任一不通过都删除更新包并拒绝安装。
   部署布局下落盘到 data/updates/<版本>.zip，托管环境只放内存。 */
async function downloadAndVerifyUpdate(
  config: UpdateConfig, check: AvailableUpdate,
): Promise<{ ok: true; pkg: UpdatePackage } | { ok: false; message: string }> {
  let downloadUrl: string;
  try {
    downloadUrl = new URL(check.downloadUrl, `${config.serverUrl.replace(/\/+$/, "")}/`).toString();
  } catch { return { ok: false, message: "更新包下载地址不合法，已拒绝安装" }; }
  if (!validateUpdateUrl(downloadUrl).ok) {
    return { ok: false, message: "更新包下载地址不合法，已拒绝安装" };
  }
  let bytes: Uint8Array;
  try {
    /* v2.7.10：手动跟随重定向逐跳复检地址（合法 CDN 跳转放行，
       跳内网/降 http 拒绝）；此前自动跟随可被 302 带到内网。 */
    let current = downloadUrl;
    let res: Response | null = null;
    for (let hop = 0; hop <= 3; hop++) {
      if (!validateUpdateUrl(current).ok) {
        return { ok: false, message: "更新包下载地址不合法，已拒绝安装" };
      }
      res = await fetch(current, {
        redirect: "manual", signal: AbortSignal.timeout(60000),
      });
      if (![301, 302, 303, 307, 308].includes(res.status)) break;
      const loc = res.headers.get("location");
      if (!loc || hop === 3) {
        return { ok: false, message: "更新包下载失败，请确认更新服务可访问后重试" };
      }
      current = new URL(loc, current).toString();
    }
    if (!res || !res.ok) return { ok: false, message: "更新包下载失败，请确认更新服务可访问后重试" };
    const declared = Number(res.headers.get("content-length") ?? "");
    if (Number.isFinite(declared) && declared > UPDATE_MAX_PACKAGE_BYTES) {
      return { ok: false, message: "更新包超过 200MB，已拒绝下载" };
    }
    bytes = await readBodyWithCap(res, UPDATE_MAX_PACKAGE_BYTES);
  } catch (e) {
    if (e instanceof Error && e.message === "too-large") {
      return { ok: false, message: "更新包超过 200MB，已拒绝下载" };
    }
    return { ok: false, message: "更新包下载失败，请确认更新服务可访问后重试" };
  }
  let zipPath: string | null = null;
  if (config.deployRoot) {
    try {
      const updatesDir = path.join(resolveUpdateDataDir(config.deployRoot), "updates");
      await fsp.mkdir(updatesDir, { recursive: true });
      zipPath = path.join(updatesDir, `${check.latestVersion}.zip`);
      await fsp.writeFile(zipPath, bytes);
    } catch { zipPath = null; /* 落盘失败不阻塞校验，安装阶段会再明确报错 */ }
  }
  const discard = async () => {
    if (!zipPath) return;
    try { await fsp.rm(zipPath, { force: true }); }
    catch { /* 删除失败不改变拒绝结论 */ }
  };
  let digest = "";
  try { digest = createHash("sha256").update(bytes).digest("hex"); }
  catch { digest = ""; }
  if (!digest || digest.toLowerCase() !== check.sha256.toLowerCase()) {
    await discard();
    return { ok: false, message: "更新包校验失败，已拒绝安装" };
  }
  let signatureOk = false;
  if (check.keyId === UPDATE_KEY_ID) {
    try {
      // 验签载荷固定 7 行：juzhong-update-v1 / server / 版本 / 渠道 / all / sha256 / size
      const payload = [
        "juzhong-update-v1", "server", check.latestVersion, check.channel,
        "all", check.sha256, String(check.size),
      ].join("\n");
      signatureOk = verify(
        null, Buffer.from(payload, "utf8"), config.publicKeyPem,
        Buffer.from(check.signature, "base64"),
      );
    } catch { signatureOk = false; }
  }
  if (!signatureOk) {
    await discard();
    return { ok: false, message: "更新包签名无效，已拒绝安装" };
  }
  return { ok: true, pkg: { bytes, zipPath } };
}

/* 手写最小 ZIP 解压：按 central directory 解析，只支持 stored 与 deflate
   （deflate 是裸流，必须用 inflateRawSync）；拒绝目录穿越的条目名。 */
function unzipUpdatePackage(
  bytes: Uint8Array,
): { name: string; data: Uint8Array }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number) => view.getUint16(o, true);
  const u32 = (o: number) => view.getUint32(o, true);
  let eocd = -1;
  const searchStart = Math.max(0, bytes.byteLength - (65536 + 22));
  for (let i = bytes.byteLength - 22; i >= searchStart; i--) {
    if (u32(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("更新包不是有效的 ZIP 文件");
  const totalEntries = u16(eocd + 10);
  const cdSize = u32(eocd + 12);
  const cdOffset = u32(eocd + 16);
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new Error("更新包为 ZIP64 格式，暂不支持");
  }
  if (totalEntries > 10000) throw new Error("更新包文件数量过多");
  const decoder = new TextDecoder();
  const entries: { name: string; data: Uint8Array }[] = [];
  let cursor = cdOffset;
  let totalUncompressed = 0;
  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > bytes.byteLength || u32(cursor) !== 0x02014b50) {
      throw new Error("更新包目录损坏");
    }
    const method = u16(cursor + 10);
    const compressedSize = u32(cursor + 20);
    const uncompressedSize = u32(cursor + 24);
    const nameLen = u16(cursor + 28);
    const extraLen = u16(cursor + 30);
    const commentLen = u16(cursor + 32);
    const localOffset = u32(cursor + 42);
    const nameStart = cursor + 46;
    if (nameStart + nameLen > bytes.byteLength) throw new Error("更新包目录损坏");
    const rawName = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    cursor = nameStart + nameLen + extraLen + commentLen;
    const name = rawName.replace(/\\/g, "/");
    if (!name || name.startsWith("/") || /^[a-zA-Z]:/.test(name)
      || name.split("/").some((seg) => seg === "..")) {
      throw new Error("更新包包含不安全的路径，已拒绝安装");
    }
    if (name.endsWith("/")) continue;
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > 500 * 1024 * 1024) throw new Error("更新包解压后过大，已拒绝安装");
    if (localOffset + 30 > bytes.byteLength || u32(localOffset) !== 0x04034b50) {
      throw new Error("更新包文件头损坏");
    }
    const localNameLen = u16(localOffset + 26);
    const localExtraLen = u16(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.byteLength) throw new Error("更新包数据不完整");
    const compressed = bytes.subarray(dataStart, dataEnd);
    let data: Uint8Array;
    if (method === 0) data = new Uint8Array(compressed);
    else if (method === 8) {
      /* v2.7.8：解压输出硬上限=条目声明大小。旧实现 inflateRawSync
         无上限，声明 uncompressedSize 造小、实际展开数 GB 的构造包
         在事后长度校验前就已把内存打爆（与 v2.7.7 知识库解压炸弹
         同类，更新包虽有签名仍做纵深防御）。 */
      try {
        data = inflateRawSync(compressed, { maxOutputLength: uncompressedSize });
      } catch { throw new Error("更新包数据损坏"); }
    } else throw new Error("更新包压缩方式不受支持");
    if (data.byteLength !== uncompressedSize) throw new Error("更新包数据损坏");
    entries.push({ name, data });
  }
  return entries;
}

async function runCommand(command: string, args: string[]): Promise<boolean> {
  try {
    return await new Promise<boolean>((resolve) => {
      execFile(command, args, { timeout: 15000 }, (error) => resolve(!error));
    });
  } catch { return false; }
}

async function detectPm2(): Promise<boolean> {
  if (updateEnv("pm_id")) return true;
  return await runCommand(process.platform === "win32" ? "where" : "which", ["pm2"]);
}

/* v2.7.6 更新前数据库快照：VACUUM INTO 一致性快照落进本次更新备份目录
   （与旧版程序文件同目录），完整性校验+fsync 后才改名发布，记录
   SHA-256/大小供回滚前验真。快照失败返回 null，调用方必须取消安装
   （没有可回滚的数据库就不许替换程序）。数据库文件不存在（全新部署
   尚未落库）返回 "absent"，回滚时只恢复程序、不动数据库。 */
type DbSnapshot = { file: string; sha256: string; sizeBytes: number };
async function snapshotDatabaseForUpdate(
  root: string, backupDir: string,
): Promise<DbSnapshot | "absent" | null> {
  const dbPath = path.join(resolveUpdateDataDir(root), "juzhong.db");
  if (!existsSync(dbPath)) return "absent";
  const tmpPath = path.join(backupDir, `juzhong.db.tmp-${process.pid}`);
  const finalPath = path.join(backupDir, "juzhong.db");
  try {
    const src = new Database(dbPath, { readonly: true });
    try {
      src.exec("PRAGMA busy_timeout=10000;");
      src.exec(`VACUUM INTO '${tmpPath.replace(/'/g, "''")}'`);
    } finally { src.close(); }
    const check = new Database(tmpPath, { readonly: true });
    try {
      const row = check.query("PRAGMA integrity_check").get() as
        { integrity_check?: string } | null;
      if (row?.integrity_check !== "ok") throw new Error("snapshot integrity failed");
    } finally { check.close(); }
    const handle = await fsp.open(tmpPath, "r");
    try { await handle.sync(); } finally { await handle.close(); }
    await fsp.rename(tmpPath, finalPath);
    try { await fsp.chmod(finalPath, 0o600); } catch { /* 非 POSIX 忽略 */ }
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(finalPath)) hash.update(chunk as Buffer);
    const stat = await fsp.stat(finalPath);
    return { file: "juzhong.db", sha256: hash.digest("hex"), sizeBytes: stat.size };
  } catch {
    await fsp.rm(tmpPath, { force: true }).catch(() => {});
    await fsp.rm(finalPath, { force: true }).catch(() => {});
    return null;
  }
}

/* 看护脚本（独立运行）：每 5 秒查 /health，最多 60 秒；版本对上写成功记录并删
   pending 标记；连续 3 次失败自动回滚并重启，写失败记录（进自动安装黑名单）。
   v2.7.6 回滚含数据库：先 pm2 stop 停掉失败版（绝不在运行中换库文件），
   程序/public/migrations 整体恢复到更新前（migrations 必须删掉新版新增
   文件，否则数据库快照恢复后旧版启动会把新迁移再跑一遍），数据库先验
   快照 SHA-256 再恢复；失败版期间的数据库另存 failed-db-* 保留，不静默
   丢弃。快照哈希对不上时只恢复程序、如实记录 dbRestored=false。 */
function buildWatchdogScript(opts: {
  root: string; updatesDir: string; backupDir: string;
  targetVersion: string; port: number; pm2App: string;
  dbPath: string; dbSnapshot: DbSnapshot | null;
}): string {
  const constants = [
    `const ROOT = ${JSON.stringify(opts.root)};`,
    `const UPDATES = ${JSON.stringify(opts.updatesDir)};`,
    `const BACKUP = ${JSON.stringify(opts.backupDir)};`,
    `const TARGET = ${JSON.stringify(opts.targetVersion)};`,
    `const PORT = ${JSON.stringify(opts.port)};`,
    `const APP = ${JSON.stringify(opts.pm2App)};`,
    `const DB_PATH = ${JSON.stringify(opts.dbPath)};`,
    `const DB_SNAPSHOT_SHA = ${JSON.stringify(opts.dbSnapshot?.sha256 ?? "")};`,
  ].join("\n");
  return `// 聚众客服更新看护：重启后健康检查，失败自动回滚含数据库快照（由在线更新生成）
import { chmodSync, cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
${constants}
let failures = 0;
const deadline = Date.now() + 60000;
async function healthy() {
  try {
    const res = await fetch("http://127.0.0.1:" + PORT + "/health", { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data) && data.ok === true && data.version === TARGET;
  } catch { return false; }
}
function rollback(reason) {
  let dbRestored = false;
  let dbNote = DB_SNAPSHOT_SHA ? "" : "更新前无数据库快照，仅恢复程序文件";
  let failedDbPreserved = null;
  // 先停失败版再换文件/数据库；停失败也继续恢复，重启时以恢复后文件为准
  try { execFileSync("pm2", ["stop", APP], { timeout: 20000, stdio: "ignore" }); } catch {}
  try {
    cpSync(join(BACKUP, "server.bundle.mjs"), join(ROOT, "server.bundle.mjs"));
    rmSync(join(ROOT, "public"), { recursive: true, force: true });
    cpSync(join(BACKUP, "public"), join(ROOT, "public"), { recursive: true });
    // migrations 整体恢复：删掉新版新增迁移，防快照库上重跑新迁移
    rmSync(join(ROOT, "migrations"), { recursive: true, force: true });
    cpSync(join(BACKUP, "migrations"), join(ROOT, "migrations"), { recursive: true });
  } catch {}
  if (DB_SNAPSHOT_SHA) {
    try {
      const snapshotPath = join(BACKUP, "juzhong.db");
      const digest = createHash("sha256").update(readFileSync(snapshotPath)).digest("hex");
      if (digest !== DB_SNAPSHOT_SHA) {
        dbNote = "数据库快照 SHA-256 校验未通过，未恢复数据库，请用 data/backups 的备份手动恢复";
      } else {
        if (existsSync(DB_PATH)) {
          const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
          failedDbPreserved = "failed-db-" + TARGET + "-" + stamp + ".db";
          cpSync(DB_PATH, join(UPDATES, failedDbPreserved));
          try { chmodSync(join(UPDATES, failedDbPreserved), 0o600); } catch {}
        }
        rmSync(DB_PATH, { force: true });
        rmSync(DB_PATH + "-wal", { force: true });
        rmSync(DB_PATH + "-shm", { force: true });
        cpSync(snapshotPath, DB_PATH);
        try { chmodSync(DB_PATH, 0o600); } catch {}
        dbRestored = true;
        dbNote = "已恢复更新前数据库快照；失败版期间的数据保留在 "
          + (failedDbPreserved || "（无）") + "，如需找回请联系管理员合并";
      }
    } catch (e) {
      dbNote = "数据库快照恢复失败（" + (e && e.message ? e.message : "未知错误")
        + "），快照保留在更新备份目录，请手动恢复";
    }
  }
  try {
    writeFileSync(join(UPDATES, "update-failed-" + TARGET + ".json"),
      JSON.stringify({ version: TARGET, reason, at: new Date().toISOString(),
        dbRestored, dbNote, failedDbPreserved }, null, 2));
    rmSync(join(UPDATES, "pending-" + TARGET + ".json"), { force: true });
  } catch {}
  execFile("pm2", ["restart", APP], () => {});
}
async function main() {
  while (Date.now() <= deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    if (await healthy()) {
      try {
        writeFileSync(join(UPDATES, "update-success-" + TARGET + ".json"),
          JSON.stringify({ version: TARGET, at: new Date().toISOString() }, null, 2));
        rmSync(join(UPDATES, "pending-" + TARGET + ".json"), { force: true });
      } catch {}
      return;
    }
    failures += 1;
    if (failures >= 3) { rollback("重启后健康检查连续 3 次失败，已自动回滚到上一版"); return; }
  }
  rollback("重启后 60 秒内健康检查未通过，已自动回滚到上一版");
}
main();
`;
}

/* 部署布局内安装已校验的更新包：备份 → 解压校验 → 替换 → 重启/看护。
   调用前须已确认无进行中对话；所有路径都落在部署根目录内。 */
async function installDownloadedUpdate(
  config: UpdateConfig, check: AvailableUpdate, pkg: UpdatePackage,
): Promise<{ ok: boolean; message: string }> {
  const root = config.deployRoot;
  if (!root) return { ok: false, message: "当前为托管运行环境，无法自动安装更新" };
  try {
    const updatesDir = path.join(resolveUpdateDataDir(root), "updates");
    await fsp.mkdir(updatesDir, { recursive: true });
    const assertInside = (base: string, target: string) => {
      const rel = path.relative(base, target);
      if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("路径超出部署目录");
    };
    // 备份当前版本（先删同名旧备份），并写 pending 标记供重启后自检/看护
    const backupDir = path.join(updatesDir, `backup-${CURRENT_VERSION}`);
    assertInside(updatesDir, backupDir);
    await fsp.rm(backupDir, { recursive: true, force: true });
    await fsp.mkdir(backupDir, { recursive: true });
    await fsp.cp(path.join(root, "server.bundle.mjs"), path.join(backupDir, "server.bundle.mjs"));
    await fsp.cp(path.join(root, "public"), path.join(backupDir, "public"), { recursive: true });
    await fsp.cp(path.join(root, "migrations"), path.join(backupDir, "migrations"), { recursive: true });
    /* v2.7.6：替换程序前先给数据库做一致性快照。快照失败=取消安装，
       绝不带着「回滚只能恢复程序、数据库已被新迁移改过」的风险升级。 */
    const snapshot = await snapshotDatabaseForUpdate(root, backupDir);
    if (snapshot === null) {
      return {
        ok: false,
        message: "更新前数据库快照失败，已取消安装（当前版本未受影响）；请确认磁盘空间与 data 目录权限后重试",
      };
    }
    const dbSnapshot = snapshot === "absent" ? null : snapshot;
    // 只保留本次更新的回滚备份：旧 backup-* 含整库快照，长期堆积既占
    // 磁盘又扩大敏感数据面；可回滚的本来就只有最近一次更新前状态
    for (const name of await fsp.readdir(updatesDir).catch(() => [] as string[])) {
      if (/^backup-\d+\.\d+\.\d+$/.test(name) && name !== `backup-${CURRENT_VERSION}`) {
        await fsp.rm(path.join(updatesDir, name), { recursive: true, force: true })
          .catch(() => {});
      }
    }
    const pendingPath = path.join(updatesDir, `pending-${check.latestVersion}.json`);
    await fsp.writeFile(pendingPath, JSON.stringify({
      version: check.latestVersion, from: CURRENT_VERSION, backupDir,
      dbSnapshot, at: new Date().toISOString(),
    }, null, 2));
    // 解压到 staging 并校验内容完整性，校验不过删除解出目录、不动当前版本
    const extractDir = path.join(updatesDir, check.latestVersion);
    assertInside(updatesDir, extractDir);
    try {
      const entries = unzipUpdatePackage(pkg.bytes);
      await fsp.rm(extractDir, { recursive: true, force: true });
      await fsp.mkdir(extractDir, { recursive: true });
      for (const entry of entries) {
        const target = path.join(extractDir, ...entry.name.split("/").filter(Boolean));
        assertInside(extractDir, target);
        await fsp.mkdir(path.dirname(target), { recursive: true });
        await fsp.writeFile(target, entry.data);
      }
      const bundleStat = await fsp.stat(path.join(extractDir, "server.bundle.mjs")).catch(() => null);
      const indexStat = await fsp.stat(path.join(extractDir, "public", "index.html")).catch(() => null);
      const migrationNames = await fsp.readdir(path.join(extractDir, "migrations"))
        .catch(() => [] as string[]);
      let migrationsOk = migrationNames.length > 0
        && migrationNames.every((n) => /^\d+_.*\.sql$/.test(n));
      if (migrationsOk) {
        for (const name of migrationNames) {
          const stat = await fsp.stat(path.join(extractDir, "migrations", name));
          if (stat.size === 0) { migrationsOk = false; break; }
        }
      }
      if (!bundleStat?.isFile() || bundleStat.size === 0 || !indexStat?.isFile() || !migrationsOk) {
        throw new Error("更新包内容不完整");
      }
    } catch (e) {
      await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => {});
      await fsp.rm(pendingPath, { force: true }).catch(() => {});
      return {
        ok: false,
        message: e instanceof Error && e.message.includes("不安全")
          ? "更新包包含不安全的路径，已拒绝安装"
          : "更新包解压或内容校验失败（需包含 server.bundle.mjs、public/index.html 与 migrations），已拒绝安装，当前版本未受影响",
      };
    }
    // 替换：覆盖 bundle、public 整体替换、migrations 增量拷入（不删旧迁移）
    try {
      await fsp.cp(path.join(extractDir, "server.bundle.mjs"), path.join(root, "server.bundle.mjs"));
      await fsp.rm(path.join(root, "public"), { recursive: true, force: true });
      await fsp.cp(path.join(extractDir, "public"), path.join(root, "public"), { recursive: true });
      for (const name of await fsp.readdir(path.join(extractDir, "migrations"))) {
        await fsp.cp(path.join(extractDir, "migrations", name), path.join(root, "migrations", name));
      }
    } catch {
      /* 替换中途失败时新版尚未启动、数据库未被新迁移触碰，只需把程序
         与 migrations 整体恢复到更新前（删掉已拷入的新迁移） */
      try {
        await fsp.cp(path.join(backupDir, "server.bundle.mjs"), path.join(root, "server.bundle.mjs"));
        await fsp.rm(path.join(root, "public"), { recursive: true, force: true });
        await fsp.cp(path.join(backupDir, "public"), path.join(root, "public"), { recursive: true });
        await fsp.rm(path.join(root, "migrations"), { recursive: true, force: true });
        await fsp.cp(path.join(backupDir, "migrations"), path.join(root, "migrations"),
          { recursive: true });
      } catch { /* 恢复失败时备份目录保留，供管理员手动恢复 */ }
      await fsp.rm(pendingPath, { force: true }).catch(() => {});
      return { ok: false, message: "安装更新时替换文件失败，已用备份恢复上一版（数据库未被触碰）；备份保留在 data/updates 目录" };
    }
    // 重启：有 PM2 才自动重启并挂看护；无 PM2 绝不靠退出进程重启（如实提示手动重启）
    const pm2App = updateEnv("PM2_APP_NAME").trim() || "juzhong-kefu";
    if (!(await detectPm2())) {
      return {
        ok: true,
        message: `更新文件已替换，旧版程序与更新前数据库快照已备份到 data/updates/backup-${CURRENT_VERSION}，但当前不是 PM2 守护运行，服务不会自动重启、也没有自动回滚看护；请手动执行 pm2 restart ${pm2App} 或 bash start.sh 后刷新页面查看新版本，新版异常时停服后用该备份目录手动恢复程序与数据库`,
      };
    }
    const port = Number(updateEnv("PORT")) || 3000;
    try {
      const watchdogPath = path.join(updatesDir, `watchdog-${check.latestVersion}.mjs`);
      await fsp.writeFile(watchdogPath, buildWatchdogScript({
        root, updatesDir, backupDir, targetVersion: check.latestVersion, port, pm2App,
        dbPath: path.join(resolveUpdateDataDir(root), "juzhong.db"), dbSnapshot,
      }));
      const child = spawn(process.execPath || "bun", [watchdogPath], {
        detached: true, stdio: "ignore", cwd: root,
      });
      child.unref();
    } catch { /* 看护脚本启动失败不阻塞重启，pending 标记保留供启动自检 */ }
    /* v2.7.6 延迟重启：直接在本进程里执行 pm2 restart 会先把自己杀掉，
       applyUpdate 的 HTTP 响应永远发不出去（管理员只看到网络错误，
       还可能与优雅停机的在途等待互相死等到超时）。改为独立子进程
       延迟 2 秒重启，先让响应正常返回。 */
    try {
      const restarter = spawn(process.execPath || "bun", ["-e",
        `setTimeout(() => { require("node:child_process")`
        + `.execFile("pm2", ["restart", ${JSON.stringify(pm2App)}], () => {}); }, 2000);`],
        { detached: true, stdio: "ignore", cwd: root });
      restarter.unref();
    } catch {
      if (!(await runCommand("pm2", ["restart", pm2App]))) {
        return {
          ok: false,
          message: `更新文件已替换并备份旧版与数据库快照，但执行 pm2 restart ${pm2App} 失败，请手动重启服务后刷新页面查看新版本；若新版健康检查失败将自动回滚程序与数据库`,
        };
      }
    }
    return {
      ok: true,
      message: "更新包已安装，服务正在重启，约 10 秒后刷新页面查看新版本；若重启后健康检查失败将自动回滚到上一版程序与更新前数据库快照",
    };
  } catch {
    return { ok: false, message: "安装更新失败，当前版本未被替换或已用备份恢复，请查看 data/updates 目录后重试" };
  }
}

/* 启动自检（部署布局才做）：pending 标记版本与当前版本一致 = 新版已正常启动，
   删标记并写成功记录；版本对不上不动，等看护脚本或管理员处理。 */
async function runUpdateStartupSelfCheck(): Promise<void> {
  try {
    const root = getDeployRoot();
    if (!root) return;
    const updatesDir = path.join(resolveUpdateDataDir(root), "updates");
    const names = await fsp.readdir(updatesDir).catch(() => [] as string[]);
    for (const name of names) {
      const match = /^pending-(\d+\.\d+\.\d+)\.json$/.exec(name);
      if (!match || match[1] !== CURRENT_VERSION) continue;
      await fsp.rm(path.join(updatesDir, name), { force: true });
      const successPath = path.join(updatesDir, `update-success-${CURRENT_VERSION}.json`);
      const exists = await fsp.stat(successPath).then(() => true).catch(() => false);
      if (!exists) {
        await fsp.writeFile(successPath, JSON.stringify({
          version: CURRENT_VERSION, at: new Date().toISOString(),
        }, null, 2));
      }
    }
  } catch { /* 自检失败不影响正常使用 */ }
}

/* 失败记录里的版本视为黑名单（只拦自动安装，不拦管理员手动点） */
async function readFailedUpdateVersions(config: UpdateConfig): Promise<string[]> {
  if (!config.deployRoot) return [];
  try {
    const updatesDir = path.join(resolveUpdateDataDir(config.deployRoot), "updates");
    const names = await fsp.readdir(updatesDir).catch(() => [] as string[]);
    return names.flatMap((name) => {
      const match = /^update-failed-(\d+\.\d+\.\d+)\.json$/.exec(name);
      return match?.[1] ? [match[1]] : [];
    });
  } catch { return []; }
}

/* 定时检查读部署库：settings JSON 与进行中对话数（只读连接，读完即关） */
function readDeployState(
  root: string,
): { raw: Record<string, unknown>; activeCount: number } | null {
  try {
    const dbPath = path.join(resolveUpdateDataDir(root), "juzhong.db");
    const db = new Database(dbPath, { readonly: true });
    try {
      const row = db.query("SELECT data FROM settings WHERE id = 1").get() as
        { data?: unknown } | null;
      const count = db.query(
        "SELECT COUNT(*) AS n FROM conversations WHERE status IN ('bot','waiting','active')",
      ).get() as { n?: unknown } | null;
      let raw: Record<string, unknown> = {};
      if (row && typeof row.data === "string") {
        const parsed = JSON.parse(row.data) as unknown;
        if (parsed && typeof parsed === "object") raw = parsed as Record<string, unknown>;
      }
      return { raw, activeCount: typeof count?.n === "number" ? count.n : 0 };
    } finally { db.close(); }
  } catch { return null; }
}

function persistDeployInstanceId(
  root: string, raw: Record<string, unknown>, instanceId: string,
): void {
  const dbPath = path.join(resolveUpdateDataDir(root), "juzhong.db");
  const db = new Database(dbPath);
  try {
    const data = JSON.stringify({ ...raw, updateInstanceId: instanceId });
    if (db.query("SELECT id FROM settings WHERE id = 1").get()) {
      db.query("UPDATE settings SET data = ? WHERE id = 1").run(data);
    } else {
      db.query("INSERT INTO settings (id, data) VALUES (1, ?)").run(data);
    }
  } finally { db.close(); }
}

/* 从部署库 settings JSON 里只取更新相关字段（类型不对一律回落默认） */
function updateFieldsFromRaw(raw: Record<string, unknown>): UpdateSettingsFields & {
  updateInstanceId: string; updateBlacklist: string[];
} {
  return {
    updateServerUrl: typeof raw.updateServerUrl === "string" ? raw.updateServerUrl : "",
    updateChannel: raw.updateChannel === "beta" ? "beta" : "stable",
    updateAutoInstall: raw.updateAutoInstall === true,
    updateInstanceId: typeof raw.updateInstanceId === "string" ? raw.updateInstanceId : "",
    updateBlacklist: Array.isArray(raw.updateBlacklist)
      ? raw.updateBlacklist.filter((v): v is string => typeof v === "string").slice(0, 20)
      : [],
  };
}

/* 定时检查：有更新先下载校验；仅当开启自动安装、无进行中对话、本地 03:00–05:00
   且版本不在黑名单（含失败记录）时才安装，其余只下载不安装。异常只记日志。
   v3.8.5 授权门控与手动检查/立即更新同口径（licenceAllowsOnlineUpdate）：
   此前定时检查不查授权——维护期/试用到期后手动检查明示「在线更新已
   停止」，定时检查却照常向更新服务查询、下载，开自动安装时凌晨还会
   自动装，等于维护费停缴照样升级。现不在维护期且不在试用中时直接
   跳过，不发请求、不下载、不安装（系统继续可用，续费/录入授权码后
   下一轮自动恢复）。授权码在库中为密文，先 decryptSecret 再验签推导；
   定时检查无请求域名，域名绑定不在此处判定（激活与手动检查仍按
   访问域名校验）。 */
async function runScheduledUpdateCheck(root: string): Promise<void> {
  try {
    const state = readDeployState(root);
    if (!state) return;
    const licence = deriveLicenceState({
      licenceCode: typeof state.raw.licenceCode === "string"
        ? decryptSecret(state.raw.licenceCode) : "",
      trialStartedAt: typeof state.raw.trialStartedAt === "string"
        ? state.raw.trialStartedAt : "",
      host: "",
    });
    if (!licenceAllowsOnlineUpdate(licence)) {
      console.log(
        `[update] 当前未在维护期/试用中（${licence.status}），定时检查已跳过，在线更新停止`);
      return;
    }
    const fields = updateFieldsFromRaw(state.raw);
    const config = await getUpdateConfig(fields);
    if (!config.serverUrl || !validateUpdateUrl(config.serverUrl).ok) return;
    let instanceId = fields.updateInstanceId;
    if (!instanceId) {
      instanceId = crypto.randomUUID();
      persistDeployInstanceId(root, state.raw, instanceId);
    }
    const check = await fetchUpdateCheck(config, instanceId);
    if (check.kind !== "update_available") return;
    const downloaded = await downloadAndVerifyUpdate(config, check);
    if (!downloaded.ok) {
      console.error(`[update] 定时下载新版本 ${check.latestVersion} 失败：${downloaded.message}`);
      return;
    }
    const hour = new Date().getHours();
    const blacklist = new Set([
      ...fields.updateBlacklist, ...(await readFailedUpdateVersions(config)),
    ]);
    const freshState = readDeployState(root);
    const activeCount = freshState?.activeCount ?? state.activeCount;
    const canAutoInstall = config.autoInstall && activeCount === 0
      && hour >= 3 && hour < 5 && !blacklist.has(check.latestVersion);
    if (!canAutoInstall) {
      console.log(`[update] 新版本 ${check.latestVersion} 已下载并通过校验，等待管理员手动安装或凌晨自动安装窗口`);
      return;
    }
    const result = await installDownloadedUpdate(config, check, downloaded.pkg);
    console.log(`[update] 自动安装 ${check.latestVersion}：${result.message}`);
  } catch (e) {
    console.error("[update] 定时检查更新失败", e);
  }
}

/* 定时检查只在部署布局下启动（启动 60 秒后首次，之后每 6 小时；
   UPDATE_CHECK_INITIAL_DELAY_MS 可调首次延迟 1–60 秒，供部署验证/
   回归测试缩短等待，缺省与旧版一致 60 秒）；
   托管环境绝不启动，任何异常都不能拖垮服务。 */
function startUpdateScheduler(): void {
  try {
    const root = getDeployRoot();
    if (!root) return;
    const run = () => { void runScheduledUpdateCheck(root); };
    const delayMs = Number(updateEnv("UPDATE_CHECK_INITIAL_DELAY_MS"));
    const first = setTimeout(run,
      Number.isFinite(delayMs) && delayMs > 0
        ? Math.min(60_000, Math.max(1_000, delayMs)) : 60_000);
    const timer = setInterval(run, 6 * 60 * 60 * 1000);
    first.unref?.();
    timer.unref?.();
  } catch { /* 定时检查启动失败绝不拖垮服务 */ }
}
startUpdateScheduler();

export const updateHandlers = definePrivilegedHandlers(updateContracts, {
  /* 宿主侧更新配置（设置 + 环境变量回落）与部署布局判断；顺带做启动自检 */
  updateHostInfo: async (args) => {
    await runUpdateStartupSelfCheck();
    const config = await getUpdateConfig(args);
    return {
      serverUrl: config.serverUrl, channel: config.channel,
      autoInstall: config.autoInstall, deployLayout: Boolean(config.deployRoot),
    };
  },
  /* 下载更新包 → 验 SHA-256 与签名 → 托管环境如实拒绝 / 有进行中对话只下载 /
     部署布局备份替换重启。黑名单只拦自动安装，不拦管理员手动点。 */
  updateInstallPackage: async (args) => {
    const config = await getUpdateConfig(args);
    const check: AvailableUpdate = {
      kind: "update_available", latestVersion: args.latestVersion, notes: [],
      forced: false, downloadUrl: args.downloadUrl, sha256: args.sha256,
      size: args.size, signature: args.signature, keyId: args.keyId,
      channel: args.channel,
    };
    const downloaded = await downloadAndVerifyUpdate(config, check);
    if (!downloaded.ok) return { ok: false, message: downloaded.message };
    if (!config.deployRoot) {
      return {
        ok: false,
        message: "更新包已下载并通过校验（SHA-256 与签名均有效），但当前为托管运行环境，无法自动替换文件与重启；请由管理员用部署包手动升级",
      };
    }
    if (args.activeCount > 0) {
      return {
        ok: false,
        message: `更新包已下载并通过校验，但当前有 ${args.activeCount} 个进行中对话，为避免中断接待暂不安装；请等对话全部结束后再点“立即更新”`,
      };
    }
    return await installDownloadedUpdate(config, check, downloaded.pkg);
  },
});
