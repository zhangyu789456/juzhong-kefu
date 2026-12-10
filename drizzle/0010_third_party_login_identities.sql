ALTER TABLE accounts ADD COLUMN auth_provider TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE accounts ADD COLUMN auth_subject TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE UNIQUE INDEX accounts_auth_identity_unique
  ON accounts (auth_provider, auth_subject)
  WHERE auth_provider <> '' AND auth_subject <> '';
