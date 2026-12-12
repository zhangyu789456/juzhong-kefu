-- v2.3.0：知识库文档导入整批撤销。导入时逐条保存快照
-- （新增条目的导入后内容、被覆盖条目的导入前/后内容），管理员可按
-- 导入记录整批撤销：删掉本批新增、还原被覆盖条目；导入后被人工
-- 改过或已删除的条目不强行回滚，撤销结果如实计数。全部原创实现。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，靠 __migrations
-- 记录保证只执行一次（与既有迁移同一约定）；建表/索引 IF NOT EXISTS 幂等。
-- 旧版本导入记录 detail_saved=0（未存快照），界面明示不可整批撤销。

ALTER TABLE knowledge_imports ADD COLUMN detail_saved INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE knowledge_imports ADD COLUMN undone_at INTEGER;
--> statement-breakpoint
ALTER TABLE knowledge_imports ADD COLUMN undone_by TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE knowledge_imports ADD COLUMN undo_removed_count INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE knowledge_imports ADD COLUMN undo_restored_count INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE knowledge_imports ADD COLUMN undo_kept_count INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
-- 每条实际落库的导入明细：action=import 本批新增（before_json 为空）/
-- overwrite 覆盖已有（before_json 为覆盖前快照）；after_json 为导入后
-- 快照，撤销时与当前内容比对，人工改过则保留不回滚。跳过的条目不落明细。
CREATE TABLE IF NOT EXISTS knowledge_import_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  import_id INTEGER NOT NULL,
  knowledge_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  before_json TEXT NOT NULL DEFAULT '',
  after_json TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS knowledge_import_items_import_idx
  ON knowledge_import_items (import_id, id);
