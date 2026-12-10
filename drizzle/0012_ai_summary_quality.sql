ALTER TABLE conversations ADD COLUMN ai_summary TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN ai_summary_updated_at INTEGER;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ai_quality (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL UNIQUE,
  resolved INTEGER,
  sentiment TEXT,
  quality_score INTEGER,
  sensitive_hits TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS ai_quality_conversation_id_unique ON ai_quality (conversation_id);
