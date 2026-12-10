ALTER TABLE messages ADD COLUMN delivery_status TEXT NOT NULL DEFAULT 'sent';
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN failure_reason TEXT NOT NULL DEFAULT '';
