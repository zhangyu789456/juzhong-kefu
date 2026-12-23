-- v4.9.15 AI 决策链时间线与动作卡超时回收：
-- 动作卡确认认领后进程重启/执行中断会永久停在
-- executing，既不能再确认也不能拒绝。现打开
-- 动作卡清单或决策链时间线时懒扫描：executing
-- 超 10 分钟未完成的卡条件回收为 pending，回收
-- 原因写 failure_reason 明示可重新确认或拒绝，
-- 本两列留痕回收次数与最近回收时刻；回收落
-- ai_decision_logs 审计（outcome=action_recovered）。
-- 记客户信息卡回收保留受控真实值供重试。
ALTER TABLE ai_action_cards
  ADD COLUMN recovered_count INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE ai_action_cards
  ADD COLUMN last_recovered_at INTEGER;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_ai_action_cards_status_updated
  ON ai_action_cards (status, updated_at);
