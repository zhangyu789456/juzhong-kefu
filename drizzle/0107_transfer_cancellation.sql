-- v4.9.5 待接手转接撤回：此前转接一旦建了待接手
-- 记录，发起人没有任何撤回入口——转错人、对方请假
-- 或长期不接手时，发起人自己回复、改转他人、自动
-- 分配全被待接手指定拦截（实测本地 v4.9.4 调
-- cancelTransfer 回 400 未知接口，发起人回复与改转
-- 均被拒、自动分配明示等待、他人接入被拒，会话停
-- 在 waiting 无限期等一个不会来的人），只有对方
-- 拒绝或管理员介入才能结案。本迁移给 transfer_records
-- 加 cancel_reason/cancelled_by/cancelled_at：撤回只经
-- cancelTransfer（待接手才可撤回，发起人本人或管理
-- 员，原因选填敏感号码打码），状态置 cancelled 与
-- 拒绝 rejected、关闭自动取消 fallback 区分，撤回
-- 人/原因/时刻落记录供核对，会话回落发起人或等待
-- 队列。存量记录三列为空、行为不变。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，
-- 靠 __migrations 记录只执行一次。
ALTER TABLE transfer_records ADD COLUMN cancel_reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE transfer_records ADD COLUMN cancelled_by TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE transfer_records ADD COLUMN cancelled_at INTEGER;
