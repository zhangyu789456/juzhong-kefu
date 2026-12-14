-- v2.5.1 AI 配额：大模型每日调用计数（UTC 日期），重启不清零。
-- runner 推理单点条件递增占额，超 LLM_DAILY_LIMIT 降级不调用。
CREATE TABLE IF NOT EXISTS ai_usage (
  day TEXT PRIMARY KEY,
  calls INTEGER NOT NULL DEFAULT 0
);
