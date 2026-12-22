-- v4.6.5 工单满意度评价：此前只有会话满意度，离线
-- 留言/非工作时间/邮件生成的工单解决后客户无从评价
-- （实测本地 v4.6.4 工单已解决后调 rateTicket 回 400
-- 未知接口，工单列表与客服绩效均无工单满意度字段），
-- 售后处理好不好只能看会话分，工单负责人绩效缺一维，
-- 低分工单沉在已解决列表里没人回访。本迁移给 tickets
-- 加 satisfaction（1-5，空=未评价）/satisfaction_comment
-- （评价留言）/satisfaction_at（评价时刻，绩效按此归期）
-- /satisfaction_owner（评价时负责人快照，之后转交不改
-- 归属、改名连带）。存量工单未评价，行为不变。
-- ALTER TABLE 靠 __migrations 记录只执行一次。
ALTER TABLE tickets ADD COLUMN satisfaction INTEGER;
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN satisfaction_comment TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN satisfaction_at INTEGER;
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN satisfaction_owner TEXT NOT NULL DEFAULT '';
