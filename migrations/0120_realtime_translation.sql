-- v4.9.18 双向实时互译安全版：客服回复经机器翻译
-- 发送时 body 存译文，原文与语言对存 messages 三列
-- （translation_original_body/source_locale/
-- target_locale），访客（本会话）与客服可查原文、
-- 他人不可见，撤回同步清空。翻译事件复用
-- ai_decision_logs（outcome=translation、
-- source_type=translation，文本列无需改表），审计
-- 不落原文译文敏感值。本迁移只加三列，不加新表。
ALTER TABLE messages
  ADD COLUMN translation_original_body TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE messages
  ADD COLUMN translation_source_locale TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE messages
  ADD COLUMN translation_target_locale TEXT NOT NULL DEFAULT '';
