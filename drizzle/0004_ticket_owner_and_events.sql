ALTER TABLE tickets ADD COLUMN owner TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE ticket_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  operator TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX ticket_events_ticket_id_idx ON ticket_events (ticket_id, id);
