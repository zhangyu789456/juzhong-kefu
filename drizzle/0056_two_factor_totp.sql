-- v4.3.8 双重认证（TOTP 身份验证器）：此前双重认证只有
-- 全局设置里的一个开关占位，点开启被服务端拒绝「登录
-- 二次验证尚未开通」，账号密码泄露即可直接登录工作台。
-- 本迁移把双重认证落到每个账号：totp_secret 为身份验
-- 证器密钥（AES-256-GCM 加密落库、只在绑定开始时给本
-- 人一次），totp_pending_secret 为绑定中待确认密钥
-- （10 分钟过期、确认前不生效），totp_enabled_at 非空
-- 才算已开启，totp_last_counter 记已用过的最大时间步
-- 防同一验证码重放。恢复码只存 SHA-256 哈希、每码只
-- 能用一次；登录二步挑战只存令牌哈希、5 分钟过期、
-- 最多试 5 次。存量账号默认未开启，行为不变。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，
-- 靠 __migrations 记录保证只执行一次。
ALTER TABLE accounts ADD COLUMN totp_secret TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN totp_pending_secret TEXT NOT NULL DEFAULT '';
ALTER TABLE accounts ADD COLUMN totp_pending_expires_at INTEGER;
ALTER TABLE accounts ADD COLUMN totp_enabled_at INTEGER;
ALTER TABLE accounts ADD COLUMN totp_last_counter INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS account_recovery_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL,
  code_hash TEXT NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recovery_codes_account
  ON account_recovery_codes (account_id);
CREATE TABLE IF NOT EXISTS two_factor_challenges (
  id TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL,
  remember INTEGER NOT NULL DEFAULT 1,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_two_factor_challenges_account
  ON two_factor_challenges (account_id);
