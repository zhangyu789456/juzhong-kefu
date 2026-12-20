#!/usr/bin/env bun
/* 聚众客服授权码签发工具（销售方本地使用）。
   私钥绝不进仓库/客户包：从环境变量 LICENCE_PRIVATE_KEY_FILE 指向的
   本地文件读取（默认 ~/workspace/juzhong-team/licence-keys/licence-private.pem
   仅为本机约定，客户包里没有私钥、签不了码）。
   用法：
     bun scripts/issue-licence.mjs --customer "客户名" --tier standard \
       --domain kefu.example.com --months 12 [--seats 8] [--key /path/key.pem]
   tier: standard(5坐席) / professional(20) / enterprise(不限)
   --seats 覆盖默认坐席（超席加购，只能加不能减：标准版≥5、专业版≥20、
   企业版固定不限；非企业版上限 500，与系统坐席硬上限一致，防误发）；
   --months 维护期月数（默认12）；--domain 可用 *.example.com 通配子域名，
   只填主机名（不要带 https://、端口或路径），留空不绑域名（慎用）；
   --from YYYY-MM-DD 维护期起算日（默认今天）：续费重签时填旧码维护到期日，
   新维护期从旧到期日顺延，提前续费不损失剩余天数。
   输出一行授权码，交付客户在设置「授权与版本」粘贴录入。 */
import { createPrivateKey, randomUUID, sign } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const KNOWN = new Set(["customer", "tier", "domain", "months", "seats", "key", "from"]);
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const raw = process.argv[i];
  if (!raw.startsWith("--")) {
    console.error(`无法识别的参数: ${raw}（参数须为 --名称 值）`); process.exit(1);
  }
  const k = raw.slice(2);
  if (!KNOWN.has(k)) {
    console.error(`未知参数 --${k}，可用: ${[...KNOWN].map((x) => "--" + x).join(" ")}`);
    process.exit(1);
  }
  const v = process.argv[i + 1];
  if (v === undefined || v.startsWith("--")) {
    console.error(`参数 --${k} 缺少取值`); process.exit(1);
  }
  args[k] = v; i++;
}
const TIER_SEATS = { standard: 5, professional: 20, enterprise: 0 };
const customer = (args.customer ?? "").trim();
const tier = (args.tier ?? "").trim();
if (!customer || !(tier in TIER_SEATS)) {
  console.error("用法: bun scripts/issue-licence.mjs --customer 客户名 --tier standard|professional|enterprise [--domain kefu.example.com] [--months 12] [--seats N] [--from YYYY-MM-DD]");
  process.exit(1);
}
const seats = args.seats !== undefined ? Number(args.seats) : TIER_SEATS[tier];
if (!Number.isInteger(seats) || seats < 0 || seats > 500) {
  console.error("--seats 必须是 0-500 整数（0=不限，仅企业版；系统坐席名单硬上限 500）"); process.exit(1);
}
if (tier === "enterprise" && seats !== 0) {
  console.error("企业版为不限坐席，--seats 只能省略或填 0"); process.exit(1);
}
if (tier !== "enterprise" && seats < TIER_SEATS[tier]) {
  console.error(`${tier} 档位包含 ${TIER_SEATS[tier]} 坐席，--seats 只能加购不能少于档位坐席（填 0 会变成不限，已拦截防误发）`);
  process.exit(1);
}
const months = Number(args.months ?? 12);
if (!Number.isInteger(months) || months < 1 || months > 120) {
  console.error("--months 必须是 1-120 的整数"); process.exit(1);
}
const domain = (args.domain ?? "")
  .replace(/[\u00AD\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, "")
  .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
  .replace(/[\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/g, " ")
  .trim().toLowerCase().replace(/\.$/, "");
if (domain && !/^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain)) {
  console.error(`--domain 格式不正确: ${domain}（只填主机名如 kefu.example.com 或 *.example.com，不要带 https://、端口、路径）`);
  process.exit(1);
}
let from = new Date();
if (args.from !== undefined) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(args.from) || Number.isNaN(Date.parse(`${args.from}T00:00:00Z`))) {
    console.error("--from 须为 YYYY-MM-DD 日期（续费时填旧码维护到期日）"); process.exit(1);
  }
  from = new Date(`${args.from}T00:00:00Z`);
}
const keyPath = args.key || process.env.LICENCE_PRIVATE_KEY_FILE
  || join(homedir(), "workspace/juzhong-team/licence-keys/licence-private.pem");
if (!existsSync(keyPath)) {
  console.error(`找不到授权私钥: ${keyPath}（用 --key 或 LICENCE_PRIVATE_KEY_FILE 指定）`);
  process.exit(1);
}
const now = new Date();
const maintenanceUntil = new Date(from);
maintenanceUntil.setUTCMonth(maintenanceUntil.getUTCMonth() + months);
const payload = {
  v: 1,
  licenceId: randomUUID(),
  customer,
  tier,
  seats,
  domain,
  issuedAt: now.toISOString(),
  maintenanceUntil: maintenanceUntil.toISOString(),
};
const payloadBuf = Buffer.from(JSON.stringify(payload), "utf8");
const signature = sign(null, payloadBuf, createPrivateKey(readFileSync(keyPath, "utf8")));
const code = `JZKF1.${payloadBuf.toString("base64url")}.${signature.toString("base64url")}`;
console.error(`客户: ${customer} | 档位: ${tier} | 坐席: ${seats === 0 ? "不限" : seats} | 域名: ${payload.domain || "(不绑)"} | 维护至: ${payload.maintenanceUntil.slice(0, 10)} | 编号: ${payload.licenceId}`);
if (maintenanceUntil.getTime() < now.getTime()) {
  console.error("警告: 维护期已过期（--from + --months 早于今天），该码激活后为维护到期状态、停在线更新；非演练/补发请核对 --from");
}
console.log(code);
