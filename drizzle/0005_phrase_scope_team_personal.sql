ALTER TABLE phrases ADD COLUMN scope TEXT NOT NULL DEFAULT 'team';
--> statement-breakpoint
ALTER TABLE phrases ADD COLUMN owner TEXT NOT NULL DEFAULT '';
