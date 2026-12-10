ALTER TABLE conversations ADD COLUMN snoozed_until INTEGER;
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN sla_first_response_due_at INTEGER;
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN sla_resolve_due_at INTEGER;
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN sla_first_response_at INTEGER;
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN source_ref TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS macros (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  reply_body TEXT NOT NULL DEFAULT '',
  add_tags TEXT NOT NULL DEFAULT '',
  assignee TEXT NOT NULL DEFAULT '',
  set_status TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
