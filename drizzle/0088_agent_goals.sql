-- v4.7.4 客服月度绩效目标：此前客服绩效明细只有
-- 实际值（接待量/满意度/首响/工单 SLA），没有任何
-- 目标设定与达成进度入口（实测本地 v4.7.3 调
-- listAgentGoals/saveAgentGoal/deleteAgentGoal 均回
-- 400 未知接口，绩效行无目标字段），管理员定月度
-- 考核只能靠表格外对照，客服本人也不知道自己离
-- 目标还差多少。本迁移建 agent_goals（每位客服每
-- 月一行：接待量/满意度/平均首响秒/工单 SLA 达成
-- 率四项目标，空=该项不设目标），实际值复用客服
-- 绩效明细同一聚合按月窗口计算，不另算一套。存量
-- 无目标，行为不变。CREATE 靠 __migrations 只执行
-- 一次。
CREATE TABLE agent_goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_name TEXT NOT NULL,
  agent_name_key TEXT NOT NULL,
  month TEXT NOT NULL,
  target_conversations INTEGER,
  target_satisfaction REAL,
  target_first_response_seconds INTEGER,
  target_sla_rate REAL,
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_agent_goals_agent_month
  ON agent_goals (agent_name_key, month);
--> statement-breakpoint
CREATE INDEX idx_agent_goals_month ON agent_goals (month);
