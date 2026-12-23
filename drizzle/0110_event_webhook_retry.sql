-- v4.9.8 事件通知投递失败重试：此前群机器人
-- 投递单次尝试、无重试队列（v4.5.8 明示），
-- 机器人限流/群解散/网络瞬时故障时新访客、
-- 新工单、预约回访、低分评价推送直接丢失，
-- 投递记录只剩事件与失败原因、没有标题正文，
-- 管理员修好机器人地址后也无从重发那一条，
-- 只能等下一个事件。现失败行保留标题/正文/
-- 关联编号，退避自动重试（1/5/15/60 分钟，
-- 最多 5 次尝试）+ 管理员手动立即重试/放弃；
-- 成功即清标题正文，测试失败不存正文。
ALTER TABLE event_webhook_deliveries
  ADD COLUMN title TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE event_webhook_deliveries
  ADD COLUMN body TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE event_webhook_deliveries
  ADD COLUMN ref_type TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE event_webhook_deliveries
  ADD COLUMN ref_id INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE event_webhook_deliveries
  ADD COLUMN attempts INTEGER NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE event_webhook_deliveries
  ADD COLUMN next_retry_at INTEGER;
--> statement-breakpoint
ALTER TABLE event_webhook_deliveries
  ADD COLUMN retry_claimed_at INTEGER;
--> statement-breakpoint
ALTER TABLE event_webhook_deliveries
  ADD COLUMN last_attempt_at INTEGER;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_event_webhook_deliveries_retry
  ON event_webhook_deliveries (next_retry_at)
  WHERE next_retry_at IS NOT NULL;
