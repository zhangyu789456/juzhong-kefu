-- v4.1.9 双向已读回执：此前访客发完消息不知客服看没看到、
-- 客服回复后不知访客看没看到（实测 v4.1.8 详情无已读字段、
-- markConversationRead 未知接口），只能反复催问或重复发。
-- 本迁移给 conversations 加 agent_read_message_id /
-- visitor_read_message_id 双向已读水位（已读到的最大消息
-- id，只进不退、服务端钳制到真实可见消息）。存量会话按
-- 历史消息回填视为已读（客服侧认最新访客消息、访客侧认
-- 最新已送达客服/AI 消息），不让旧消息上线即假报未读。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，靠
-- __migrations 记录保证只执行一次。
ALTER TABLE conversations ADD COLUMN agent_read_message_id INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN visitor_read_message_id INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE conversations SET
  agent_read_message_id = COALESCE((SELECT MAX(id) FROM messages
    WHERE messages.conversation_id = conversations.id
      AND messages.sender = 'visitor'), 0),
  visitor_read_message_id = COALESCE((SELECT MAX(id) FROM messages
    WHERE messages.conversation_id = conversations.id
      AND messages.sender IN ('agent', 'ai')
      AND messages.delivery_status <> 'failed'), 0);
