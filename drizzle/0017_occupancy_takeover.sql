ALTER TABLE conversations ADD COLUMN handled_at INTEGER;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS conversation_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  operator TEXT NOT NULL DEFAULT '',
  from_agent TEXT NOT NULL DEFAULT '',
  to_agent TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS conversation_events_conversation_idx ON conversation_events (conversation_id, id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS agent_activity (
  agent_name TEXT PRIMARY KEY,
  last_active_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS agent_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_name TEXT NOT NULL,
  conversation_id INTEGER,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS agent_notifications_agent_idx ON agent_notifications (agent_name, is_read, id);
