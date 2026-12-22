-- v4.8.8 开放 API 调用审计台账：此前开放 API 密钥
-- 只有 last_used_at 一个最近使用时刻（实测本地
-- v4.8.7 建 tickets:read 密钥后成功同步工单、越权
-- 调会话回 403、伪造密钥回 401、吊销后再调回
-- 401，listApiKeys 始终只有 lastUsedAt，
-- listApiKeyUsage/exportApiKeyUsageCsv 均回 400 未
-- 知接口），哪把密钥何时调了哪个接口、下发多少
-- 条、被拒多少次、从哪个 IP 来全部无账可查，密钥
-- 泄露后被外部静默同步工单/会话（含联系方式）管
-- 理员无从发现。本迁移建 api_key_usage_logs：
-- runner 开放 API 入口每次调用尝试落一行（成功/
-- 无效密钥/已吊销/已过期/范围不足/限流/参数错/
-- 路径不存在/方法不允许），只记密钥编号与前缀、
-- 接口、范围、状态码、结果、下发条数、来源 IP 与
-- 客户端标识，绝不存密钥明文/哈希与下发内容；
-- 未知密钥尝试 api_key_id 为空且不存所呈密钥任
-- 何片段。保留 180 天且总量上限 20000 条（落账
-- 时节流清理）。存量调用不回填（无记录即未留痕，
-- 不冒充从未调用）。ALTER/CREATE 靠 __migrations
-- 记录只执行一次。
CREATE TABLE IF NOT EXISTS api_key_usage_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  api_key_id INTEGER,
  key_prefix TEXT NOT NULL DEFAULT '',
  endpoint TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT '',
  status_code INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL DEFAULT '',
  item_count INTEGER,
  ip TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS api_key_usage_logs_key_idx
  ON api_key_usage_logs (api_key_id, created_at, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS api_key_usage_logs_time_idx
  ON api_key_usage_logs (created_at, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS api_key_usage_logs_outcome_idx
  ON api_key_usage_logs (outcome, created_at);
