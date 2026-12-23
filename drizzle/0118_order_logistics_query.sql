-- v4.9.16 MCP/HTTP 查订单物流只读动作安全版：
-- 访客查订单/物流意图由本地规则识别（非 AI 生成），
-- 只经已配置且启用的只读工具查询（HTTP 仅 GET、
-- MCP 仅查询类工具，写方法/写工具绝不调用，模型
-- 不自主决定查询参数之外的任何写操作）。订单号/
-- 运单号原文不落卡片、审计、日志与接口下发，只在
-- 服务端内存受控传给工具、查询后即弃；卡片只留
-- 脱敏摘要与本三列结局（query_status/tool_kind/
-- tool_name 工具名脱敏）。未配置/未启用如实回
-- not_configured 不编造结果；失败/超时如实降级；
-- 同会话限流去重；成败/未配置全部落 ai_decision_logs
-- 审计链（outcome=action_readonly）与判定时间线。
ALTER TABLE ai_action_cards
  ADD COLUMN query_status TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE ai_action_cards
  ADD COLUMN tool_kind TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE ai_action_cards
  ADD COLUMN tool_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_ai_action_cards_conv_type_created
  ON ai_action_cards (conversation_id, action_type, created_at);
