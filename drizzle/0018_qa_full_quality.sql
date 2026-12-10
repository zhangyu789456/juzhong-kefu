-- v1.7.0 Track 5 智能质检全量：敏感词库、抽检规则与记录、质检复核字段、敏感词日志、消息敏感词命中。
CREATE TABLE IF NOT EXISTS sensitive_words (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  word TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '违规',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS sensitive_words_word_unique ON sensitive_words (word);
--> statement-breakpoint
INSERT OR IGNORE INTO sensitive_words (word, category, enabled, created_by, created_at) VALUES
  ('傻逼', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('他妈', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('妈的', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('滚蛋', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('去死', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('废物', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('脑残', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('贱人', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('混蛋', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('王八蛋', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('私下转账', '违规', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('加私人微信', '违规', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('刷单返利', '违规', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('博彩', '违规', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('fuck', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('shit', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('bitch', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('bastard', '辱骂', 1, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS qa_sample_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'random',
  ratio INTEGER NOT NULL DEFAULT 10,
  agent_name TEXT NOT NULL DEFAULT '',
  tag TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS qa_samples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  rule_id INTEGER,
  rule_type TEXT NOT NULL DEFAULT 'manual',
  sampled_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS qa_samples_conversation_id_unique ON qa_samples (conversation_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS sensitive_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  message_id INTEGER NOT NULL DEFAULT 0,
  sender TEXT NOT NULL DEFAULT 'visitor',
  word TEXT NOT NULL,
  action TEXT NOT NULL DEFAULT 'flagged',
  operator TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sensitive_logs_conversation_id_idx ON sensitive_logs (conversation_id);
--> statement-breakpoint
ALTER TABLE ai_quality ADD COLUMN source TEXT NOT NULL DEFAULT 'auto';
--> statement-breakpoint
ALTER TABLE ai_quality ADD COLUMN sample_rule TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE ai_quality ADD COLUMN sampled_by TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE ai_quality ADD COLUMN review_status TEXT NOT NULL DEFAULT 'pending_review';
--> statement-breakpoint
ALTER TABLE ai_quality ADD COLUMN final_score INTEGER;
--> statement-breakpoint
ALTER TABLE ai_quality ADD COLUMN final_resolved INTEGER;
--> statement-breakpoint
ALTER TABLE ai_quality ADD COLUMN reviewer TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE ai_quality ADD COLUMN review_comment TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE ai_quality ADD COLUMN reviewed_at INTEGER;
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN sensitive_hits TEXT NOT NULL DEFAULT '';
