-- v2.8.1 AI 引导流程 + FAQ 图片附件：流程名称/触发关键词/编号步骤；
-- 知识条目可挂一张图片附件，AI 命中作答时主动随答案发出。
ALTER TABLE knowledge ADD COLUMN image_url TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS ai_flows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  trigger_keywords TEXT NOT NULL DEFAULT '[]',
  steps TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  hits INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
-- 交接摘要（v2.8.1）：结构化五字段 JSON + 来源标注 + 确认人/时间，
-- 会话与转接记录各存一份，接手一屏可见、可编辑确认。
ALTER TABLE conversations ADD COLUMN handoff_summary TEXT NOT NULL DEFAULT '';
ALTER TABLE conversations ADD COLUMN handoff_summary_source TEXT NOT NULL DEFAULT '';
ALTER TABLE conversations ADD COLUMN handoff_summary_confirmed_by TEXT NOT NULL DEFAULT '';
ALTER TABLE conversations ADD COLUMN handoff_summary_confirmed_at INTEGER;
ALTER TABLE transfer_records ADD COLUMN handoff_summary TEXT NOT NULL DEFAULT '';
ALTER TABLE transfer_records ADD COLUMN handoff_summary_source TEXT NOT NULL DEFAULT '';
