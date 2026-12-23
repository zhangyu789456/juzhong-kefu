-- v4.9.9 AI 知识自学每日自动提炼：此前历史
-- 对话提炼 FAQ 候选靠管理员手动点「提炼」，
-- 没人想起来就不学、无运行记录、候选敏感
-- 信息过滤弱（含手机号/邮箱/长数字串的问答
-- 对照样进候选、进大模型提示词）。现管理员
-- 可开启每日自动提炼（默认关闭、存量行为
-- 不变）：到点由通知轮询懒扫描从近 N 天真实
-- 对话提炼待审核候选，候选仍须人工审核才
-- 入知识库、绝不自动发布；敏感问答对跳过
-- 并计数。ai_learning_config 单例存开关/
-- 每日时刻/回看天数；ai_learning_runs 记每
-- 次运行（手动/自动、来源、扫描与产出计数、
-- 敏感跳过数、说明），自动运行按 run_date
-- 部分唯一索引认领防并发重复，手动运行不
-- 占当日自动名额。
CREATE TABLE IF NOT EXISTS ai_learning_config (
  id INTEGER PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  run_time TEXT NOT NULL DEFAULT '02:00',
  days INTEGER NOT NULL DEFAULT 7,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS ai_learning_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_date TEXT NOT NULL,
  trigger TEXT NOT NULL DEFAULT 'auto',
  source_type TEXT NOT NULL DEFAULT 'local_rule',
  scanned_conversations INTEGER NOT NULL DEFAULT 0,
  scanned_pairs INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL DEFAULT 0,
  skipped INTEGER NOT NULL DEFAULT 0,
  skipped_sensitive INTEGER NOT NULL DEFAULT 0,
  notice TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_learning_runs_auto_date
  ON ai_learning_runs (run_date)
  WHERE trigger = 'auto';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_ai_learning_runs_created
  ON ai_learning_runs (created_at);
