-- v4.1.7 AI 回答反馈闭环：此前访客对 AI 知识库/引导流程回答
-- 没有任何逐条反馈入口（实测本地 v4.1.6 AI 答完会话停在 bot、
-- 消息无反馈字段、submitAiFeedback 未知接口、AI 洞察无反馈口径、
-- 未匹配问题 0 条）——答案不对只能自己打字转人工或关单打低分，
-- 直接离开时 AI 独立解决率照样计解决，知识缺口无从发现。
-- 本迁移给 messages 加 ai_feedback/ai_feedback_at 记访客
-- 「有帮助/没解决」反馈；没解决在 AI 接待中转人工并把原问题
-- 记入 unmatched_questions（reason=ai_unhelpful，文本列无约束
-- 变更）。ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，
-- 靠 __migrations 记录保证只执行一次。
ALTER TABLE messages ADD COLUMN ai_feedback TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN ai_feedback_at INTEGER;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS messages_ai_feedback_idx
  ON messages (ai_feedback) WHERE ai_feedback <> '';
