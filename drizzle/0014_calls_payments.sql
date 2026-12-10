CREATE TABLE IF NOT EXISTS call_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'voice',
  caller_role TEXT NOT NULL DEFAULT 'visitor',
  caller_name TEXT NOT NULL DEFAULT '',
  callee_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ringing',
  started_at INTEGER,
  ended_at INTEGER,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS call_sessions_conversation_idx ON call_sessions (conversation_id, id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS call_signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL,
  sender TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS call_signals_session_idx ON call_signals (session_id, id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS chat_transfers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  sender_role TEXT NOT NULL DEFAULT 'visitor',
  sender_name TEXT NOT NULL DEFAULT '',
  receiver_name TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'transfer',
  amount_cents INTEGER NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  provider_ref TEXT NOT NULL DEFAULT '',
  failure_reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  claimed_at INTEGER
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS chat_transfers_conversation_idx ON chat_transfers (conversation_id, id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no TEXT NOT NULL,
  seller_name TEXT NOT NULL,
  buyer_name TEXT NOT NULL,
  product_name TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'paid',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS transactions_order_no_unique ON transactions (order_no);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS after_sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'refund',
  amount_cents INTEGER NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  operator TEXT NOT NULL DEFAULT '',
  voucher_no TEXT NOT NULL DEFAULT '',
  provider_ref TEXT NOT NULL DEFAULT '',
  failure_reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS after_sales_transaction_idx ON after_sales (transaction_id, id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref_type TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  direction TEXT NOT NULL DEFAULT 'out',
  amount_cents INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  operator TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ledger_ref_idx ON ledger (ref_type, ref_id, id);
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN pay_provider TEXT NOT NULL DEFAULT 'none';
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN pay_merchant_id TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN pay_api_key TEXT NOT NULL DEFAULT '';
