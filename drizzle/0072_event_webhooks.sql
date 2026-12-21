-- v4.5.8 团队事件通知（群机器人 Webhook）：此前新
-- 会话/新工单/预约回访/低分评价只有站内通知，客服
-- 没打开工作台就漏看，本地 v4.5.7 管理员调
-- listEventWebhooks/saveEventWebhook/deleteEventWebhook/
-- testEventWebhook 均回 400 未知接口。本迁移建
-- event_webhooks（通道：平台/加密地址/加密签名密钥/
-- 订阅事件/启停/最近投递结果）与
-- event_webhook_deliveries（投递记录，每通道保留
-- 最近 100 条）。机器人地址含凭据，加密落库、清单
-- 只回脱敏主机名。
CREATE TABLE IF NOT EXISTS event_webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'generic',
  url_encrypted TEXT NOT NULL DEFAULT '',
  secret_encrypted TEXT NOT NULL DEFAULT '',
  events TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL DEFAULT '',
  last_ok INTEGER,
  last_http_status INTEGER,
  last_message TEXT NOT NULL DEFAULT '',
  last_sent_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS event_webhook_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  webhook_id INTEGER NOT NULL,
  event TEXT NOT NULL,
  ok INTEGER NOT NULL DEFAULT 0,
  http_status INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS event_webhook_deliveries_hook_idx
  ON event_webhook_deliveries (webhook_id, id);
