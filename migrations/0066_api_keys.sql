-- v4.5.2 开放 API 密钥（客户自有 CRM/ERP 只读同步工单
-- 与会话，不再靠人工导 CSV 或把客服账号密码交给外部
-- 系统）：此前无任何对外只读接口——本地 v4.5.1 实测
-- listApiKeys/createApiKey/revokeApiKey 均回 400 未知
-- 接口，GET /open-api/v1/tickets 回落单页 HTML。外部
-- 系统要同步只能人工导出，或共用管理员登录会话（权限
-- 过大、无范围、无过期、无法单独吊销）。
-- 本迁移新建 api_keys：明文密钥只在创建响应显示一次，
-- 库里只存 SHA-256 哈希与前缀（前缀供管理员辨认，
-- 不足以调用）；scopes 为逗号分隔只读范围
-- （tickets:read/conversations:read/stats:read），
-- expires_at 空=长期有效，revoked_at 非空=已吊销，
-- last_used_at 记最近成功调用。演示数据永不经开放
-- API 下发；密钥哈希不进设置迁移包与任何回读动作。
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  scopes TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  expires_at INTEGER,
  last_used_at INTEGER,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS api_keys_hash_idx
  ON api_keys (key_hash);
CREATE INDEX IF NOT EXISTS api_keys_revoked_idx
  ON api_keys (revoked_at, id);
