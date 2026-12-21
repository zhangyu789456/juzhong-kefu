-- v4.6.1 知识库内部可见性：此前知识条目没有可见范围
-- ——管理员把底价/审批门槛/内部处理口径写进知识库供
-- 客服参考，访客 AI 与自助问答（帮助中心）照样检索
-- 作答：实测本地 v4.6.0 保存带 visibility=internal 的
-- 条目被静默丢弃该字段，未登录访客在自助问答搜到
-- 「内部口径：底价八五折」原文、访客 AI 同样把原文
-- 发给访客，设置页只能提醒「开启前请确认知识库里
-- 没有内部口径」。本迁移给 knowledge 加 visibility
-- （public=公开，访客 AI/自助问答可检索，存量默认；
-- internal=仅内部，只供客服 AI 建议与工作台搜索
-- 参考，访客侧一律不检索/不下发/不计数）。
-- 版本历史触发器同步重建：可见范围变更也留修改前
-- 快照、快照带 visibility，恢复旧版不把内部条目
-- 误恢复成公开。ALTER TABLE ADD COLUMN 在 SQLite
-- 无 IF NOT EXISTS，靠 __migrations 记录只执行一次。
ALTER TABLE knowledge ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public';
--> statement-breakpoint
DROP TRIGGER IF EXISTS knowledge_version_on_update;
--> statement-breakpoint
CREATE TRIGGER knowledge_version_on_update
AFTER UPDATE ON knowledge
WHEN OLD.is_demo = 0 AND (
  OLD.question IS NOT NEW.question
  OR OLD.answer IS NOT NEW.answer
  OR OLD.category IS NOT NEW.category
  OR OLD.aliases IS NOT NEW.aliases
  OR OLD.image_url IS NOT NEW.image_url
  OR OLD.enabled IS NOT NEW.enabled
  OR OLD.expires_at IS NOT NEW.expires_at
  OR OLD.visibility IS NOT NEW.visibility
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
    'visibility', OLD.visibility,
    'hits', OLD.hits,
    'isDemo', OLD.is_demo,
    'createdAt', OLD.created_at,
    'updatedAt', OLD.updated_at
  ), '', CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS knowledge_version_on_delete;
--> statement-breakpoint
CREATE TRIGGER knowledge_version_on_delete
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
    'visibility', OLD.visibility,
    'hits', OLD.hits,
    'isDemo', OLD.is_demo,
    'createdAt', OLD.created_at,
    'updatedAt', OLD.updated_at
  ), '', CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
