-- v4.6.3 工单等待客户回复（等客户补资料时 SLA 暂停，
-- 不再把客户等待算成客服逾期）：此前工单只有待处理/
-- 处理中/已解决/已关闭四状态，客服已请客户补照片/
-- 确认地址、球在客户那边时没有任何标记——实测本地
-- v4.6.2 调 setTicketWaitingCustomer 回 400 未知接口、
-- tickets 无等待字段，到期一过工单照样标 SLA 逾期并
-- 给负责人发逾期提醒，绩效 SLA 达成率被客户等待
-- 拉低，客服只能靠备注约定「在等客户」，交接班也
-- 看不出哪些单卡在客户那边。本迁移给 tickets 加
-- waiting_customer_since（非空=等待客户回复中，SLA
-- 暂停）与 sla_paused_total_ms（历次暂停累计毫秒，
-- 恢复时把本次暂停时长顺延到未达成到期点）。存量
-- 工单默认未等待、累计 0，行为不变。ALTER TABLE
-- 靠 __migrations 记录只执行一次。
ALTER TABLE tickets ADD COLUMN waiting_customer_since INTEGER;
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN sla_paused_total_ms INTEGER NOT NULL DEFAULT 0;
