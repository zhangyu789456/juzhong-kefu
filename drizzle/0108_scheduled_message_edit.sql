-- v4.9.6 定时发送改期编辑与未发出重约：此前定时
-- 消息约错时间/写错内容没有任何修改入口——实测
-- 本地 v4.9.5 调 updateScheduledMessage 回 400
-- 未知接口，待发清单只有「取消」，客服只能取消后
-- 重新手写一遍；到期未发出（failed，如会话被他人
-- 接待/命中敏感词）更只能看原因、原文无处重约，
-- 恢复接待后还要凭记忆重写。本迁移给
-- scheduled_messages 加 edited_at/edited_by/
-- edit_count：改期编辑只经 updateScheduledMessage
-- （待发 pending 可改内容/时刻，未发出 failed
-- 可改后重新待发，已发送/已取消拒绝；只认作者
-- 本人，管理员只能取消不能代改防冒名），改动
-- 次数与最近改动人/时刻落记录供核对。存量三列
-- 为空/0、行为不变。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，
-- 靠 __migrations 记录只执行一次。
ALTER TABLE scheduled_messages ADD COLUMN edited_at INTEGER;
--> statement-breakpoint
ALTER TABLE scheduled_messages ADD COLUMN edited_by TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE scheduled_messages ADD COLUMN edit_count INTEGER NOT NULL DEFAULT 0;
