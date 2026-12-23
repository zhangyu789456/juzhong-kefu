-- v4.9.11 多语言自动匹配与翻译缓存：访客语言此前
-- 只认建会话时浏览器语言，访客用日语/韩语/英语等
-- 发消息时 AI 与系统回复仍按旧语言；翻译每次重复
-- 调用管理员自备 Webhook 且源语言一律按会话语言猜。
-- 现强信号内容识别自动更新会话语言，翻译结果按
-- 消息+目标语言+正文哈希缓存。无内置翻译引擎，
-- 未配置 Webhook 如实回 not_configured 不产生缓存。
CREATE TABLE IF NOT EXISTS message_translations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  source_locale TEXT NOT NULL DEFAULT '',
  target_locale TEXT NOT NULL DEFAULT '',
  body_hash TEXT NOT NULL DEFAULT '',
  translated_text TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_message_translations_msg
  ON message_translations (message_id, target_locale, body_hash);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_message_translations_conv
  ON message_translations (conversation_id, id);
