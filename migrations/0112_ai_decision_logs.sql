-- v4.9.10 AI 判定依据审计链：此前 AI 回复
-- 只有消息上一句来源标注，转人工分支还不带
-- 来源，查了哪条知识、匹配强弱、工具调没调、
-- 为什么转人工无账可查。现每次 AI 接待判定
-- 落一行（结果/来源/知识条目/匹配分与重叠/
-- 工具名与成败/模型状态/转人工原因），工作台
-- 按会话可查；不存访客原文与工具参数结果，
-- 访客不可见。置信只分强/弱/无（认检索重叠
-- 口径），不编造百分比。
CREATE TABLE IF NOT EXISTS ai_decision_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  visitor_message_id INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT '',
  source_ref TEXT NOT NULL DEFAULT '',
  knowledge_id INTEGER,
  confidence TEXT NOT NULL DEFAULT '',
  match_score INTEGER NOT NULL DEFAULT 0,
  question_overlap INTEGER NOT NULL DEFAULT 0,
  query_tokens INTEGER NOT NULL DEFAULT 0,
  tool_name TEXT NOT NULL DEFAULT '',
  tool_status TEXT NOT NULL DEFAULT '',
  model_status TEXT NOT NULL DEFAULT '',
  handoff_reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_ai_decision_logs_conv
  ON ai_decision_logs (conversation_id, id);
