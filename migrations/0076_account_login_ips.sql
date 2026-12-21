-- v4.6.2 账号新网络地址登录提醒：此前账号密码泄露后
-- 从任何陌生地址登录都静默成功——实测本地 v4.6.1
-- 客服账号先从常用地址登录，再从全新地址登录回
-- 「登录成功」，本人与管理员未读通知均为 0，成员
-- 操作记录也无此事，只能事后翻操作审计日志才看得
-- 见。本迁移新增 account_login_ips 记每账号常用登录
-- 地址：第一个地址静默作基线（存量账号升级首登不
-- 刷屏），之后没见过的地址登录成功即站内通知本人
-- 与全部启用管理员并记成员操作记录，地址随后记为
-- 常用、同一地址只提醒一次；每账号保留最近 20 个，
-- 删成员连带删除。CREATE TABLE/INDEX IF NOT EXISTS
-- 幂等，靠 __migrations 记录只执行一次。
CREATE TABLE IF NOT EXISTS account_login_ips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL,
  ip TEXT NOT NULL,
  login_count INTEGER NOT NULL DEFAULT 1,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS account_login_ips_account_ip_idx
  ON account_login_ips (account_id, ip);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS account_login_ips_account_last_idx
  ON account_login_ips (account_id, last_seen_at);
