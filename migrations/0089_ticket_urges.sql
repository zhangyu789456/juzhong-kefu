-- v4.7.5 访客工单催单：此前访客工单只有进度条看状态、
-- 解决后评价，处理中迟迟没进展时没有任何催办入口（实测
-- 本地 v4.7.4 访客调 urgeTicket 回 400 未知接口、工单
-- 列表与关联工单进度无催单字段），只能在聊天里反复问
-- 「好了吗」，负责人收不到工单维度提醒、催了几次无账
-- 可查。本迁移给 tickets 加 urge_count（累计催单次数）
-- /last_urge_at（最近催单时刻，4 小时冷却认它）。存量
-- 工单未被催过，行为不变。
-- ALTER TABLE 靠 __migrations 记录只执行一次。
ALTER TABLE tickets ADD COLUMN urge_count INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN last_urge_at INTEGER;
