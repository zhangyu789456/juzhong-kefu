-- v4.7.3 会话结单小结：此前会话关闭后只有自由标签/
-- 备注与 AI 摘要，没有结构化咨询分类与处理结果
-- （实测本地 v4.7.2 调 setConversationWrapup/
-- getWrapupStats 均回 400 未知接口，会话详情无小结
-- 字段，统计无分类分布，设置无分类清单），老板问
-- 「这个月多少退款咨询、解决率多少」只能翻标签
-- 猜，标签写法不一还统计不准。本迁移给 conversations
-- 加 wrapup_category/wrapup_outcome/wrapup_by/
-- wrapup_at 四列（空=未填小结，存量会话不变），
-- 分类清单存 settings JSON（管理员可改），处理
-- 结果认服务端固定枚举。重开会话随旧评价一并清
-- 小结进入新一轮。ALTER 靠 __migrations 只执行一次。
ALTER TABLE conversations ADD COLUMN wrapup_category TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN wrapup_outcome TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN wrapup_by TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN wrapup_at INTEGER;
--> statement-breakpoint
CREATE INDEX idx_conv_wrapup_at ON conversations (wrapup_at);
