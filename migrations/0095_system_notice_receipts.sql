-- v4.8.3 系统通知已读回执与未读催读：此前管理员
-- 发布系统通知后看不到谁已读谁未读（实测本地
-- v4.8.2 调 getSystemNoticeReceipts/
-- remindSystemNoticeUnread 均回 400 未知接口，
-- 管理员列表无回执字段，未读客服无任何提醒），
-- 退款口径/合规要求发出去只能逐个问看没看。本
-- 迁移给 system_notices 加催读认领列：上次催读
-- 时刻（4 小时冷却、条件更新防并发重复催读）与
-- 累计催读次数；已读回执复用 system_notice_reads
-- 按当前启用成员聚合，不另建名单表。ALTER 靠
-- __migrations 只执行一次。
ALTER TABLE system_notices ADD COLUMN last_reminded_at INTEGER;
ALTER TABLE system_notices ADD COLUMN remind_count INTEGER NOT NULL DEFAULT 0;
