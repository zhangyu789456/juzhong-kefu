-- v1.8.0 底层架构优化：热路径索引（全部 IF NOT EXISTS，幂等，可重复执行）。
-- 此前 messages / conversations 两张最热的表没有任何索引：对话列表、消息
-- 拉取、等待超时扫描全是全表扫描，数据量越大轮询越慢。
CREATE INDEX IF NOT EXISTS messages_conversation_id_idx ON messages (conversation_id, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS messages_created_at_idx ON messages (created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS conversations_updated_at_idx ON conversations (updated_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS conversations_status_updated_idx ON conversations (status, updated_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS conversations_assignee_status_idx ON conversations (assignee, status);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS conversations_visitor_name_idx ON conversations (visitor_name);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tickets_status_updated_idx ON tickets (status, updated_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tickets_owner_status_idx ON tickets (owner, status);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tickets_conversation_idx ON tickets (conversation_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS knowledge_enabled_idx ON knowledge (enabled, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS phrases_scope_owner_idx ON phrases (scope, owner);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS accounts_phone_idx ON accounts (phone);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS accounts_email_idx ON accounts (email);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sessions_account_idx ON sessions (account_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS verification_codes_target_idx ON verification_codes (target, purpose, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS account_events_created_idx ON account_events (created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS transfer_records_status_idx ON transfer_records (status, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS call_sessions_status_idx ON call_sessions (status, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS chat_transfers_status_created_idx ON chat_transfers (status, created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS transactions_created_idx ON transactions (created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS after_sales_status_idx ON after_sales (status, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ledger_created_idx ON ledger (created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS visitor_invites_status_created_idx ON visitor_invites (status, created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS trigger_rules_enabled_sort_idx ON trigger_rules (enabled, sort_order, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS sensitive_logs_created_idx ON sensitive_logs (created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS group_members_agent_idx ON group_members (agent_name);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS agent_activity_agent_idx ON agent_activity (agent_name);
