CREATE TABLE IF NOT EXISTS skill_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  question_types TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS skill_groups_name_unique ON skill_groups (name);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS group_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL,
  agent_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS group_members_group_agent_unique ON group_members (group_id, agent_name);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS transfer_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  from_agent TEXT NOT NULL DEFAULT '',
  to_group TEXT NOT NULL DEFAULT '',
  to_agent TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  todo TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  reject_reason TEXT NOT NULL DEFAULT '',
  accepted_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS transfer_records_conversation_idx ON transfer_records (conversation_id, id);
