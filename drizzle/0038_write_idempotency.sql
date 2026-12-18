-- v3.2.6 写操作幂等补齐：建工单/新增订单/售后退款扣款建单/
-- AI 额度发放与调整此前无幂等键，提交后响应丢失再点一次会
-- 重复建单、重复写账本、额度重复入账。client_request_id 存
-- 服务端加作用域前缀后的客户端幂等键（同操作人/同访客会话
-- 内唯一），重试认出已建记录直接返回原结果。旧客户端不带
-- 键（空串）不受唯一索引约束（部分索引，与 0037 同口径）。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，靠
-- __migrations 记录保证只执行一次。
ALTER TABLE tickets ADD COLUMN client_request_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_tickets_client_request
  ON tickets (client_request_id) WHERE client_request_id <> '';
--> statement-breakpoint
ALTER TABLE transactions ADD COLUMN client_request_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_client_request
  ON transactions (client_request_id) WHERE client_request_id <> '';
--> statement-breakpoint
ALTER TABLE after_sales ADD COLUMN client_request_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_after_sales_client_request
  ON after_sales (client_request_id) WHERE client_request_id <> '';
--> statement-breakpoint
ALTER TABLE ai_quota_ledger ADD COLUMN client_request_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_quota_ledger_client_request
  ON ai_quota_ledger (client_request_id) WHERE client_request_id <> '';
