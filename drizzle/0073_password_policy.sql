-- v4.5.9 账号密码策略（复杂度/有效期/历史防复用）：
-- 此前管理员建号与重置成员密码只要 6 位（实测 123456
-- 建号、654321 重置均成功），本人改密纯数字 12345678
-- 可用、改回上一个密码也可用，保存 passwordPolicy
-- 设置被静默丢弃，企业客户安全合规（等保/内审）要求
-- 的密码复杂度、定期更换、不得复用旧密码一项都配不
-- 了。本迁移给 accounts 加 password_changed_at（上次
-- 设密时刻，存量账号按创建时间回填近似，策略有效期
-- 默认关闭不影响存量登录）并建 password_history
-- （历史密码 PBKDF2 哈希，只存哈希永不下发，每账号
-- 保留最近 10 条，删成员连带删除）。
ALTER TABLE accounts ADD COLUMN password_changed_at INTEGER;
--> statement-breakpoint
UPDATE accounts SET password_changed_at = created_at
  WHERE password_changed_at IS NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS password_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS password_history_account_idx
  ON password_history (account_id, id);
