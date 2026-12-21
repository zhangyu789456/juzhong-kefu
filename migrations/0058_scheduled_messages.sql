-- v4.4.1 客服定时发送消息：此前客服回复只能当场发送，
-- 非工作时间答应访客「明天上午确认后回复」只能靠跟进
-- 提醒到期再手动发（本地 v4.4.0 实测 scheduleMessage
-- 直接 400 未知接口）。现接待中客服可把文本回复约到
-- 未来时刻（最长 7 天）自动送达访客，到期由工作台
-- 列表/会话详情（含访客轮询）懒扫描投递；会话已结束、
-- 已被他人接待、作者已停用等到期发不出时标 failed 并
-- 站内通知作者，绝不静默丢弃。存量数据无影响。
CREATE TABLE IF NOT EXISTS scheduled_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  agent_name TEXT NOT NULL,
  body TEXT NOT NULL,
  send_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  confirm_sensitive INTEGER NOT NULL DEFAULT 0,
  sensitive_hits TEXT NOT NULL DEFAULT '',
  fail_reason TEXT NOT NULL DEFAULT '',
  sent_message_id INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scheduled_messages_due
  ON scheduled_messages (status, send_at);
CREATE INDEX IF NOT EXISTS idx_scheduled_messages_conv
  ON scheduled_messages (conversation_id, status);
