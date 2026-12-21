-- v4.6.0 邮件转工单（邮箱渠道入站）：此前客户发到
-- 客服邮箱的邮件进不了系统——POST /inbound/email
-- 落到前端 SPA 首页回 200，邮件服务商误以为送达、
-- 工单静默丢失，客服只能在邮箱与工作台两边来回看，
-- 邮件咨询不进工单队列/SLA/统计。本迁移建
-- inbound_email_config（单行配置：启用开关、入站
-- 密钥 SHA-256 哈希只存哈希永不回读、默认负责人/
-- 默认优先级）与 inbound_emails（每封入站邮件一行：
-- message_id 唯一幂等防服务商重试重复建单、线程
-- 归并到的工单、处理结果 created/appended/
-- duplicate/blocked）。工单本体复用 tickets，
-- source='email'，不另建邮件工单表。
CREATE TABLE IF NOT EXISTS inbound_email_config (
  id INTEGER PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  secret_hash TEXT NOT NULL DEFAULT '',
  default_owner TEXT NOT NULL DEFAULT '',
  default_priority TEXT NOT NULL DEFAULT '普通',
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS inbound_emails (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id TEXT NOT NULL,
  ticket_id INTEGER,
  from_addr TEXT NOT NULL DEFAULT '',
  from_name TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'created',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS inbound_emails_message_id_idx
  ON inbound_emails (message_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS inbound_emails_ticket_idx
  ON inbound_emails (ticket_id, id);
