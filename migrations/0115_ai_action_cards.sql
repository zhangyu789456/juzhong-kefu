-- v4.9.13 AI 办事动作卡安全版：访客办事意图
-- （建工单/打标签/查工单状态）此前 AI 只能答话，
-- 写操作要客服手工在工单页/资料区重做一遍。现
-- 本地规则识别意图后只生成待客服确认的动作卡
-- （类型/参数摘要/依据/风险/来源标注），客服
-- 确认才执行、拒绝不执行，模型绝不自主写操作；
-- 查工单等只读动作可直接执行并落审计。参数
-- 摘要脱敏（手机号/邮箱/长数字串不原样落审计），
-- 生成/确认/拒绝/执行成败接入 ai_decision_logs
-- 审计链。会话删除连带删行。
CREATE TABLE IF NOT EXISTS ai_action_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  visitor_message_id INTEGER NOT NULL DEFAULT 0,
  action_type TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  params_json TEXT NOT NULL DEFAULT '{}',
  param_summary TEXT NOT NULL DEFAULT '',
  basis TEXT NOT NULL DEFAULT '',
  risk_note TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT 'local_rule',
  source_label TEXT NOT NULL DEFAULT '',
  decided_by TEXT NOT NULL DEFAULT '',
  decided_at INTEGER,
  executed_result TEXT NOT NULL DEFAULT '',
  failure_reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_ai_action_cards_conv
  ON ai_action_cards (conversation_id, status, id);
