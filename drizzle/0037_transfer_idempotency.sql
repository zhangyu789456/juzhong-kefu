-- v3.2.5 聊天转账/红包发送幂等：client_request_id 为客户端每次
-- 确认发送生成的唯一 id，网络超时/响应丢失后重试带同一 id 时
-- 服务端认出已建记录直接返回，不重复建待付款记录/账本/聊天
-- 消息。旧客户端不带 id（空串）不受唯一索引约束（部分索引）。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，靠 __migrations
-- 记录保证只执行一次（与 0029 同口径）。
ALTER TABLE chat_transfers ADD COLUMN client_request_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_transfers_client_request
  ON chat_transfers (conversation_id, sender_role, client_request_id)
  WHERE client_request_id <> '';
