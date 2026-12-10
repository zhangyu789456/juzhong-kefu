-- 访客通话令牌（v1.7.0 Track 1 安全修复）：访客首次接入时服务端签发，
-- 明文只在签发响应里给访客一次，库里只存 SHA-256 哈希（与登录会话同口径），
-- 令牌与单个对话绑定、7 天过期；通话操作（发起/信令/接听/拒绝/挂断/拉取）
-- 访客侧必须携带有效令牌，客服侧走登录会话鉴权。
CREATE TABLE IF NOT EXISTS visitor_tokens (
  id TEXT PRIMARY KEY,
  conversation_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS visitor_tokens_conversation_idx ON visitor_tokens (conversation_id, id);
