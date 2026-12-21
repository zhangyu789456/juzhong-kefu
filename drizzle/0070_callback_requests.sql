-- v4.5.6 访客预约回访（排队/非工作时间不用干等，
-- 留联系方式与期望时刻，客服认领后回访）：此前访客
-- 只有干等排队、离线留言转工单两条路——留言工单没有
-- 期望回访时刻、没有认领人、没有完成结果，访客说
-- 「明天下午打我电话」只能写进聊天正文靠客服自己记，
-- 本地 v4.5.5 实测 requestCallback/listCallbackRequests
-- 均回 400 未知接口。本迁移建 callback_requests：
-- 每会话至多一条未完结预约（pending 待认领/claimed
-- 已认领，部分唯一索引），done/cancelled 为历史；
-- reminded_at 为逾期提醒已发标记（条件认领防重复）。
CREATE TABLE IF NOT EXISTS callback_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  visitor_name TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT '',
  preferred_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  claimed_by TEXT NOT NULL DEFAULT '',
  claimed_at INTEGER,
  done_at INTEGER,
  outcome TEXT NOT NULL DEFAULT '',
  reminded_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS callback_requests_active_uq
  ON callback_requests (conversation_id)
  WHERE status IN ('pending', 'claimed');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS callback_requests_queue_idx
  ON callback_requests (status, preferred_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS callback_requests_claimed_idx
  ON callback_requests (claimed_by, status);
