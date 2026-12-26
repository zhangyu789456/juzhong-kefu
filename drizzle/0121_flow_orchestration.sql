-- v4.9.19 AI 流程编排校验/试运行/渠道级 AI 配置：
-- 流程节点链与校验、试运行 dry-run、渠道 AI 配置
-- 变更事件复用 ai_decision_logs 审计链（outcome=
-- flow_validation/flow_dry_run/channel_ai_config，
-- conversation_id=0 单独标注不混真实会话，文本列
-- 无需改表）；渠道阈值存 settings JSON 的
-- channels[].aiHandoffThreshold 与全局
-- aiHandoffThreshold（null/缺失沿用全局）。本迁移
-- 只补审计 outcome 索引，不加新表、不改存量数据。
CREATE INDEX IF NOT EXISTS idx_ai_decision_logs_outcome
  ON ai_decision_logs (outcome, id);
