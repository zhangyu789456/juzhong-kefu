-- v4.8.5 未接来电回拨待办：此前访客发起语音/视频
-- 通话被拒接、响铃超时未接听或挂断未接通后，只在
-- 会话里留一条「对方未接听」系统消息——接待客服与
-- 管理员收不到任何通知、没有待办清单（实测本地
-- v4.8.4 访客来电被拒接后调 listMissedCallCallbacks
-- /handleMissedCallCallback 均回 400 未知接口、管
-- 理员站内通知无未接来电、会话行无待回拨字段），
-- 访客随即离开/会话被关后这通未接来电就沉底没人
-- 回拨。本迁移建 missed_call_callbacks：访客来电
-- 未接通只经 recordMissedCallCallback 生成一条待
-- 回拨（同会话已有待回拨时合并累计 repeat_count，
-- 不逐通刷待办），客服在工单页「未接来电」处理
-- 完成/无需回拨并留备注，后续任一通话接通自动
-- 完结。存量未接通话不回填生成待办，行为不变。
-- ALTER/CREATE 靠 __migrations 记录只执行一次。
CREATE TABLE IF NOT EXISTS missed_call_callbacks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  call_id INTEGER NOT NULL,
  last_call_id INTEGER NOT NULL DEFAULT 0,
  conversation_id INTEGER NOT NULL,
  call_type TEXT NOT NULL DEFAULT 'voice',
  reason TEXT NOT NULL DEFAULT 'missed',
  status TEXT NOT NULL DEFAULT 'pending',
  repeat_count INTEGER NOT NULL DEFAULT 1,
  assignee_name TEXT NOT NULL DEFAULT '',
  handled_by TEXT NOT NULL DEFAULT '',
  handled_at INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS missed_call_callbacks_call_idx
  ON missed_call_callbacks (call_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS missed_call_callbacks_status_idx
  ON missed_call_callbacks (status, created_at, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS missed_call_callbacks_conv_idx
  ON missed_call_callbacks (conversation_id, status);
