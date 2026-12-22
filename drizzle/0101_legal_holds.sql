-- v4.8.9 数据保全锁定：此前退款纠纷/投诉举证
-- 会话没有任何保全入口（实测本地 v4.8.8 调
-- setLegalHold/listLegalHolds/releaseLegalHold
-- 均回 400 未知接口、会话详情无 legalHold 字段，
-- 已结束超期纠纷会话被保留清理直接删除，客户
-- 擦除预览无保全拦截），自动保留清理、客户
-- 擦除、会话合并、消息撤回/编辑都能把举证
-- 记录删掉或改掉。本迁移建 legal_holds：管理
-- 员设保全落一行 active（每会话同时至多一条，
-- 部分唯一索引兜底），解除改 released 保留
-- 历史供核对；原因/解除说明敏感号码打码后
-- 落库。存量会话不回填（无行即未保全）。
-- ALTER/CREATE 靠 __migrations 记录只执行一次。
CREATE TABLE IF NOT EXISTS legal_holds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  reason TEXT NOT NULL DEFAULT '',
  held_by TEXT NOT NULL DEFAULT '',
  held_at INTEGER NOT NULL,
  released_by TEXT NOT NULL DEFAULT '',
  released_at INTEGER,
  release_reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS legal_holds_active_conv_idx
  ON legal_holds (conversation_id) WHERE status = 'active';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS legal_holds_status_idx
  ON legal_holds (status, held_at, id);
