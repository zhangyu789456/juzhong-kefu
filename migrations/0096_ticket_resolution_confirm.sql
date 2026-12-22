-- v4.8.4 工单解决确认与未解决重开：此前工单改「已解决」
-- 后访客只能评价或在聊天里发消息，问题其实没修好时
-- 没有任何工单维度入口把单重新打开（实测本地 v4.8.3
-- 已解决工单调 respondTicketResolution 回 400 未知接口、
-- 催单被拒「已处理完成无需催单」、列表与关联工单进度
-- 无确认/重开字段），客服单方面标已解决即可办结、
-- 客户没确认也算解决、重开几次无账可查。本迁移给
-- tickets 加 resolution_confirmed_at（访客确认解决
-- 时刻，确认即关单）/reopen_count（访客未解决重开
-- 累计次数）/last_reopen_at（最近重开时刻）。存量
-- 工单未确认未重开，行为不变。
-- ALTER TABLE 靠 __migrations 记录只执行一次。
ALTER TABLE tickets ADD COLUMN resolution_confirmed_at INTEGER;
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN reopen_count INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN last_reopen_at INTEGER;
