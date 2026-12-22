-- v4.6.9 交接班记录：多班次团队下班交代此前只能靠
-- 口头/外部群聊（实测本地 v4.6.8 调
-- listShiftHandovers/saveShiftHandover/
-- ackShiftHandover/deleteShiftHandover 均回 400
-- 未知接口），接班人看没看过没有任何回执，夜班漏看
-- 未完事项直接漏单。本迁移建 shift_handovers
-- （标题/正文/重要程度/发布人/有效期）与
-- shift_handover_acks（接班确认回执，一人一条唯一
-- 索引兜底）。编辑标题/正文重置全部确认；到期只作
-- 历史不可再确认；访客无入口。存量无记录，行为不变。
-- ALTER/CREATE 靠 __migrations 只执行一次。
CREATE TABLE shift_handovers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT '普通',
  author_name TEXT NOT NULL,
  author_name_key TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX idx_shift_handovers_expires ON shift_handovers (expires_at);
--> statement-breakpoint
CREATE TABLE shift_handover_acks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  handover_id INTEGER NOT NULL,
  agent_name TEXT NOT NULL,
  agent_name_key TEXT NOT NULL,
  acked_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_shift_handover_acks_unique ON shift_handover_acks (handover_id, agent_name_key);
