#!/usr/bin/env bun
/* 聚众客服授权码签发工具（销售方本地使用）。
   私钥绝不进仓库/客户包：从环境变量 LICENCE_PRIVATE_KEY_FILE 指向的
   本地文件读取（默认 ~/workspace/juzhong-team/licence-keys/licence-private.pem
   仅为本机约定，客户包里没有私钥、签不了码）。
   用法：
     bun scripts/issue-licence.mjs --customer "客户名" --tier standard \
       --domain kefu.example.com --months 12 [--seats 8] [--key /path/key.pem]
   tier: standard(5坐席) / professional(20) / enterprise(不限)
   --seats 覆盖默认坐席（超席加购）；--months 维护期月数（默认12）；
   --domain 可用 *.example.com 通配子域名，留空不绑域名（慎用）。
   输出一行授权码，交付客户在设置「授权与版本」粘贴录入。 */
import { createPrivateKey, randomUUID, sign } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const args = {};
for (let i = 2; i < process.argv.length; i += 2) {
  const k = process.argv[i]?.replace(/^--/, "");
  if (k) args[k] = process.argv[i + 1] ?? "";
}
const TIER_SEATS = { standard: 5, professional: 20, enterprise: 0 };
const customer = (args.customer ?? "").trim();
const tier = (args.tier ?? "").trim();
if (!customer || !(tier in TIER_SEATS)) {
  console.error("用法: bun scripts/issue-licence.mjs --customer 客户名 --tier standard|professional|enterprise [--domain kefu.example.com] [--months 12] [--seats N]");
  process.exit(1);
}
const seats = args.seats !== undefined && args.seats !== ""
  ? Number(args.seats) : TIER_SEATS[tier];
if (!Number.isInteger(seats) || seats < 0 || seats > 1000) {
  console.error("--seats 必须是 0-1000 整数（0=不限）"); process.exit(1);
}
const months = Number(args.months ?? 12);
if (!Number.isFinite(months) || months <= 0) {
  console.error("--months 必须是正数"); process.exit(1);
}
const keyPath = args.key || process.env.LICENCE_PRIVATE_KEY_FILE
  || join(homedir(), "workspace/juzhong-team/licence-keys/licence-private.pem");
if (!existsSync(keyPath)) {
  console.error(`找不到授权私钥: ${keyPath}（用 --key 或 LICENCE_PRIVATE_KEY_FILE 指定）`);
  process.exit(1);
}
const now = new Date();
const maintenanceUntil = new Date(now);
maintenanceUntil.setMonth(maintenanceUntil.getMonth() + months);
const payload = {
  v: 1,
  licenceId: randomUUID(),
  customer,
  tier,
  seats,
  domain: (args.domain ?? "").trim().toLowerCase(),
  issuedAt: now.toISOString(),
  maintenanceUntil: maintenanceUntil.toISOString(),
};
const payloadBuf = Buffer.from(JSON.stringify(payload), "utf8");
const signature = sign(null, payloadBuf, createPrivateKey(readFileSync(keyPath, "utf8")));
const code = `JZKF1.${payloadBuf.toString("base64url")}.${signature.toString("base64url")}`;
console.error(`客户: ${customer} | 档位: ${tier} | 坐席: ${seats === 0 ? "不限" : seats} | 域名: ${payload.domain || "(不绑)"} | 维护至: ${payload.maintenanceUntil.slice(0, 10)} | 编号: ${payload.licenceId}`);
console.log(code);
