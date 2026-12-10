ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text';
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN image_url TEXT NOT NULL DEFAULT '';
