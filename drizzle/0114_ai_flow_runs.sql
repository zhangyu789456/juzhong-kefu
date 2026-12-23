-- v4.9.12 AI 引导流程运行审计与效果统计：此前流程
-- 命中只在 ai_flows.hits 累计一个总数，访客走完没有、
-- 卡在哪一步、转人工了没有全部无账可查，管理员只能
-- 看命中数猜流程好不好用。现每次命中落一行运行记录，
-- 访客反馈推进/卡住/完成/转人工更新状态，管理员看
-- 完成率、卡点步与最近运行。存流程名与步骤快照，
-- 流程改名/改步骤/删除后历史仍可读；不存访客原文，
-- 会话删除连带删行。存量命中不回填。
CREATE TABLE IF NOT EXISTS ai_flow_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  flow_id INTEGER NOT NULL DEFAULT 0,
  flow_name TEXT NOT NULL DEFAULT '',
  conversation_id INTEGER NOT NULL,
  visitor_message_id INTEGER NOT NULL DEFAULT 0,
  matched_keyword TEXT NOT NULL DEFAULT '',
  steps_snapshot TEXT NOT NULL DEFAULT '[]',
  total_steps INTEGER NOT NULL DEFAULT 0,
  current_step INTEGER NOT NULL DEFAULT 1,
  stuck_step INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'started',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_ai_flow_runs_flow
  ON ai_flow_runs (flow_id, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_ai_flow_runs_conv
  ON ai_flow_runs (conversation_id, id);
