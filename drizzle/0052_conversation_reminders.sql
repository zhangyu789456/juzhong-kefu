-- v4.2.9 跟进提醒（个人回访提醒）：此前客服答应访客
-- 「明天回访/查到物流再回复」没有任何提醒入口——会话
-- 暂停只有 15 分钟/1 小时/明天上午三档且会把会话状态
-- 改成已暂停（全会话共用、访客侧可见状态变化），会话
-- 关闭后暂停入口直接消失，承诺只能靠客服自己记、静默
-- 落空。本迁移建 conversation_reminders：每位客服对
-- 每会话一条未完成提醒（部分唯一索引），到期经站内
-- 通知提醒本人，不改会话状态/接待归属，访客永不可见。
CREATE TABLE IF NOT EXISTS conversation_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  agent_name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  remind_at INTEGER NOT NULL,
  notified_at INTEGER,
  done_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS conversation_reminders_active_uq
  ON conversation_reminders (conversation_id, agent_name)
  WHERE done_at IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS conversation_reminders_agent_idx
  ON conversation_reminders (agent_name, done_at, remind_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS conversation_reminders_due_idx
  ON conversation_reminders (done_at, notified_at, remind_at);
