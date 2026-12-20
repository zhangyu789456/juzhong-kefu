-- v3.9.6 详情增量同步带旧消息变更：getConversation 增量此前
-- 只按 id > sinceMessageId 下发新消息，撤回（正文清空）、引用
-- 快照清空、未送达重发成功、OCR 状态落库、附件保留清理等
-- 改旧消息的变更不进增量响应——实测复现客服撤回误发消息后
-- 客服/访客两端增量轮询都回空数组，客户端缓存里旧正文残留
-- 到 30 秒全量校准才消失，撤回等于没撤干净。本迁移给
-- messages 加 updated_at 记变更时刻（存量回填 created_at），
-- 增量查询把近期变更的旧消息一并下发（客户端按 id 覆盖）。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，靠
-- __migrations 记录保证只执行一次。
ALTER TABLE messages ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE messages SET updated_at = created_at WHERE updated_at = 0;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS messages_conversation_updated_idx
  ON messages (conversation_id, updated_at);
