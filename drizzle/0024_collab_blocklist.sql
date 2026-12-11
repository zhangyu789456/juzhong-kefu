-- v2.0.0 功能查漏：会话置顶/星标、消息引用回复与撤回、访客黑名单
-- （防骚扰）、会话内部备注（@同事）、满意度留言。全部原创实现。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，靠 __migrations
-- 记录保证只执行一次（与既有迁移同一约定）。
ALTER TABLE conversations ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN starred INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN satisfaction_comment TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN quoted_message_id INTEGER;
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN quoted_body TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN quoted_sender TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN recalled_at INTEGER;
--> statement-breakpoint
-- 访客黑名单：按会员标识 / 联系方式 / 访客名拦截（key_type 区分，
-- block_key 为归一化后的值）。expires_at 为空表示长期有效。
CREATE TABLE IF NOT EXISTS visitor_blocklist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_type TEXT NOT NULL DEFAULT 'name',
  block_key TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  expires_at INTEGER,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS visitor_blocklist_key_idx
  ON visitor_blocklist (key_type, block_key);
--> statement-breakpoint
-- 会话内部备注：只对客服可见，访客端永不下发；mentions 为被 @ 的
-- 客服姓名（逗号分隔），被 @ 者收到站内通知。
CREATE TABLE IF NOT EXISTS internal_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  mentions TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS internal_notes_conv_idx
  ON internal_notes (conversation_id, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS conversations_pinned_idx
  ON conversations (pinned, updated_at);
