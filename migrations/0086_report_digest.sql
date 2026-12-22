-- v4.7.2 每日运营简报订阅：此前数据统计只能打开
-- 统计页手动看，老板/客服没有任何每日汇总推送入口
-- （实测本地 v4.7.1 调 getReportDigestSubscription/
-- saveReportDigestSubscription/previewReportDigest
-- 均回 400 未知接口，stats 无订阅字段，站内通知无
-- 简报），昨日会话/工单/低分与当前待接入/逾期积压
-- 只能靠人每天想起来翻统计页，积压与差评容易漏看。
-- 本迁移建 report_digest_subscriptions（一人一行：
-- 开关、每日发送时刻、上次生成日期防同日重复），
-- 到点由通知轮询懒扫描生成站内通知简报（管理员看
-- 团队口径、普通客服只看本人待办），不发邮件/短信
-- 不冒充外部送达。存量无订阅，行为不变。
-- ALTER/CREATE 靠 __migrations 只执行一次。
CREATE TABLE report_digest_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL,
  agent_name TEXT NOT NULL,
  agent_name_key TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  send_time TEXT NOT NULL DEFAULT '09:00',
  last_digest_date TEXT NOT NULL DEFAULT '',
  last_digest_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_report_digest_account
  ON report_digest_subscriptions (account_id);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_report_digest_agent_key
  ON report_digest_subscriptions (agent_name_key);
