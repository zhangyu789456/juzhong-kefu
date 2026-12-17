-- v2.7.13 工作台效率包：分配详情（为什么派给他）+ 未送达原因分类。
ALTER TABLE conversations ADD COLUMN assign_reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN assign_detail TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN assigned_at INTEGER;
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN failure_category TEXT NOT NULL DEFAULT '';
