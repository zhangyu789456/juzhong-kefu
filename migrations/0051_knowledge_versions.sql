-- v4.2.7 知识条目版本历史与恢复：此前手动编辑/启停/
-- 导入覆盖/加别名等全部写入口都原地覆写 knowledge 行，
-- 误删直接删行——实测本地 v4.2.6 把活动答案「满100减50」
-- 误改成「满100减5」后旧答案无处找回，listKnowledgeVersions/
-- restoreKnowledgeVersion 均 400 未知接口，删除后条目消失；
-- 导入整批撤销（v2.3.0）只覆盖文件导入批次，救不了手动
-- 改错与误删，价格/政策类答案改错后 AI 立刻照新答案回复。
-- 本迁移建 knowledge_versions 并用数据库触发器捕获旧版
-- 快照：任何写入口（手动保存/启停/文件与 CSV 导入覆盖/
-- 未匹配加问法/导入撤销/恢复本身）只要改动内容字段，
-- 修改前版本自动留档，恢复本身也可再撤销；命中数递增
-- 与更新时刻变化不留档（AI 每次命中不刷版本），演示
-- 模板条目不留档（清演示不产生可恢复的模板残留）。
-- 快照含问题/答案/分类/别名/图片附件/启停/有效期，
-- operator 由手动保存/删除/恢复动作回填，导入等批量
-- 操作留空（界面标「导入/系统操作」）。
CREATE TABLE IF NOT EXISTS knowledge_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  knowledge_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  operator TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS knowledge_versions_kid_idx
  ON knowledge_versions (knowledge_id, id);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS knowledge_version_on_update
AFTER UPDATE ON knowledge
WHEN OLD.is_demo = 0 AND (
  OLD.question IS NOT NEW.question
  OR OLD.answer IS NOT NEW.answer
  OR OLD.category IS NOT NEW.category
  OR OLD.aliases IS NOT NEW.aliases
  OR OLD.image_url IS NOT NEW.image_url
  OR OLD.enabled IS NOT NEW.enabled
  OR OLD.expires_at IS NOT NEW.expires_at
  OR OLD.is_demo IS NOT NEW.is_demo
)
BEGIN
  INSERT INTO knowledge_versions (knowledge_id, action, snapshot_json, operator, created_at)
  VALUES (OLD.id, 'update', json_object(
    'question', OLD.question,
    'answer', OLD.answer,
    'category', OLD.category,
    'aliases', OLD.aliases,
    'imageUrl', OLD.image_url,
    'enabled', OLD.enabled,
    'expiresAt', OLD.expires_at,
    'hits', OLD.hits,
    'isDemo', OLD.is_demo,
    'createdAt', OLD.created_at,
    'updatedAt', OLD.updated_at
  ), '', CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS knowledge_version_on_delete
AFTER DELETE ON knowledge
WHEN OLD.is_demo = 0
BEGIN
  INSERT INTO knowledge_versions (knowledge_id, action, snapshot_json, operator, created_at)
  VALUES (OLD.id, 'delete', json_object(
    'question', OLD.question,
    'answer', OLD.answer,
    'category', OLD.category,
    'aliases', OLD.aliases,
    'imageUrl', OLD.image_url,
    'enabled', OLD.enabled,
    'expiresAt', OLD.expires_at,
    'hits', OLD.hits,
    'isDemo', OLD.is_demo,
    'createdAt', OLD.created_at,
    'updatedAt', OLD.updated_at
  ), '', CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
