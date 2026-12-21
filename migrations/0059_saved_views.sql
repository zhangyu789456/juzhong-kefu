-- v4.4.2 保存筛选视图：工作台会话列表筛选组合此前只有
-- 本机 localStorage 记上次一组（标签/星标/我关注还不持久），
-- 换电脑、交接班、晨间分诊在多组口径间切换都要逐项重设，
-- 主管也无法把标准分诊视图发给全队（本地 v4.4.1 实测
-- listSavedViews/saveSavedView/deleteSavedView 均 400
-- 未知接口）。现个人视图只本人可见、团队共享视图全员可用
-- 仅管理员维护，应用时仍走 listConversations 同一服务端
-- 筛选口径，不缓存会话、不绕权限。存量数据无影响。
CREATE TABLE IF NOT EXISTS saved_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'personal',
  owner_name TEXT NOT NULL,
  bucket TEXT NOT NULL DEFAULT 'all',
  channel TEXT NOT NULL DEFAULT 'all',
  search TEXT NOT NULL DEFAULT '',
  tag TEXT NOT NULL DEFAULT '',
  awaiting_only INTEGER NOT NULL DEFAULT 0,
  starred_only INTEGER NOT NULL DEFAULT 0,
  followed_only INTEGER NOT NULL DEFAULT 0,
  sort TEXT NOT NULL DEFAULT 'recent',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saved_views_scope_owner
  ON saved_views (scope, owner_name);
