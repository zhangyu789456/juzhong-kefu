-- v4.9.1 知识库分语言：此前知识条目没有适用语言
-- ——跨境商家把英文运费/退货政策写进知识库后，中文
-- 访客在自助问答照样搜到英文条目、访客 AI 把英文
-- 答案发给中文访客，英文访客反过来拿到中文答案：
-- 实测本地 v4.9.0 保存带 locale=en 的条目被静默
-- 丢弃该字段、清单无语言字段，中文访客问英文问题
-- AI 回英文答案、英文访客问中文问题 AI 回中文答案。
-- 本迁移给 knowledge 加 locale（空=通用/不限语言，
-- 存量默认、行为不变；非空认访客 8 种语言枚举，
-- 访客 AI/自助问答/客服建议只检索通用与访客语言
-- 一致的条目）。版本历史触发器同步重建：适用语言
-- 变更也留修改前快照、快照带 locale，恢复旧版不
-- 把分语言条目误恢复成通用。ALTER TABLE ADD COLUMN
-- 在 SQLite 无 IF NOT EXISTS，靠 __migrations
-- 记录只执行一次。
ALTER TABLE knowledge ADD COLUMN locale TEXT NOT NULL DEFAULT '';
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
  OR OLD.locale IS NOT NEW.locale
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
    'locale', OLD.locale,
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
    'locale', OLD.locale,
    'hits', OLD.hits,
    'isDemo', OLD.is_demo,
    'createdAt', OLD.created_at,
    'updatedAt', OLD.updated_at
  ), '', CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER));
END;
