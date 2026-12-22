-- v4.9.4 售后单作废：此前待处理退款/扣款单没有任何
-- 作废入口——金额/订单填错、客户撤回申请后，待处理单
-- 永久占用订单剩余可退/可扣额度（实测本地 v4.9.3 调
-- cancelAfterSale 回 400 未知接口，错单占 80 元后正确
-- 的 30 元退款被「剩余可退 ¥20.00」拒绝），管理员只能
-- 按错金额打款或凭假凭证确认。本迁移给 after_sales 加
-- cancelled_at/cancelled_by/cancel_reason：作废只经
-- cancelAfterSale（待处理才可作废，管理员任意单、申请
-- 客服本人单，原因必填敏感号码打码），状态置 cancelled
-- 释放额度、待处理账本同步置 cancelled 留痕，作废人/
-- 原因/时刻落单供核对。存量单三列为空、行为不变。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，
-- 靠 __migrations 记录只执行一次。
ALTER TABLE after_sales ADD COLUMN cancelled_at INTEGER;
--> statement-breakpoint
ALTER TABLE after_sales ADD COLUMN cancelled_by TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE after_sales ADD COLUMN cancel_reason TEXT NOT NULL DEFAULT '';
