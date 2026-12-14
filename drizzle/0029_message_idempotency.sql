-- v2.7.4 消息发送幂等：client_msg_id 为客户端每次发送生成的唯一 id，
-- 网络重试/连点重发带同一 id 时服务端认出已落库消息直接返回，
-- 不重复落消息、不重复跑 AI/触发器/未读。旧客户端不带 id（空串）
-- 不受唯一索引约束（部分索引只管非空值）。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，靠 __migrations
-- 记录保证只执行一次（与 0024/0026 同口径）。
ALTER TABLE messages ADD COLUMN client_msg_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_client_msg
  ON messages (conversation_id, client_msg_id) WHERE client_msg_id <> '';
