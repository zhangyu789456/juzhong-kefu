-- v2.7.12 AI 知识闭环：知识条目别名问法（JSON 数组，最多 5 条）+
-- 未匹配问题工作流（AI 未命中/低置信问题去重计数、忽略/找回）+
-- 历史对话提炼 FAQ 候选（人工审核通过才入知识库）。
ALTER TABLE knowledge ADD COLUMN aliases TEXT NOT NULL DEFAULT '[]';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS unmatched_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  normalized TEXT NOT NULL UNIQUE,
  reason TEXT NOT NULL DEFAULT 'no_match',
  status TEXT NOT NULL DEFAULT 'pending',
  count INTEGER NOT NULL DEFAULT 1,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  last_conversation_id INTEGER,
  related_conversation_ids TEXT NOT NULL DEFAULT '[]',
  resolved_knowledge_id INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_unmatched_status_count
  ON unmatched_questions (status, count DESC, last_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS faq_candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  normalized TEXT NOT NULL UNIQUE,
  answer TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '通用',
  source_type TEXT NOT NULL DEFAULT 'local_rule',
  source_conversation_ids TEXT NOT NULL DEFAULT '[]',
  occurrences INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by TEXT NOT NULL DEFAULT '',
  reviewed_at INTEGER,
  knowledge_id INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_faq_candidates_status
  ON faq_candidates (status, occurrences DESC, updated_at DESC);
