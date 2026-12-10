-- 实时访客监控（迁移 0020）：访客端 SDK 每 12 秒上报一次心跳，
-- 服务端记录在线访客会话；3 分钟收不到心跳视为离开（读取时懒清理）。
-- visitor_sessions 只存当前在线访客，离线即删行；历史留在 visitor_events。
-- visitor_id 是浏览器端生成的访客标识（localStorage 持久化），与通话
-- 鉴权用的 visitor_tokens（每对话签发）不是同一概念，不要混用。
CREATE TABLE IF NOT EXISTS visitor_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  visitor_name TEXT NOT NULL DEFAULT '',
  current_url TEXT NOT NULL DEFAULT '',
  current_title TEXT NOT NULL DEFAULT '',
  referrer TEXT NOT NULL DEFAULT '',
  referrer_domain TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT 'direct',
  device TEXT NOT NULL DEFAULT 'desktop',
  browser TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  page_entered_at INTEGER NOT NULL,
  conversation_id INTEGER,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS visitor_sessions_visitor_idx ON visitor_sessions (visitor_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS visitor_sessions_last_seen_idx ON visitor_sessions (last_seen_at);
--> statement-breakpoint
-- 访客时间线：页面浏览 / 邀请发出与回应 / 发起对话 / 离开。
-- 访客离线后会话行删除，事件保留，可查历史访问记录。
CREATE TABLE IF NOT EXISTS visitor_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  type TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS visitor_events_visitor_idx ON visitor_events (visitor_id, id);
--> statement-breakpoint
-- 主动邀请记录：pending 待回应 / accepted 已接受 / declined 已拒绝 /
-- ignored 已忽略 / expired 已过期（120 秒未回应或访客离线时懒置）。
-- 同一访客同一时间只有一条 pending 邀请；接受后 conversation_id 回填。
CREATE TABLE IF NOT EXISTS visitor_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  agent_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  conversation_id INTEGER,
  created_at INTEGER NOT NULL,
  responded_at INTEGER
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS visitor_invites_visitor_idx ON visitor_invites (visitor_id, id);
