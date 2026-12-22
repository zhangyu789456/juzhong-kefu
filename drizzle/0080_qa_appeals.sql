-- v4.6.6 质检申诉复议：此前质检复核定稿后被评分
-- 客服没有任何申诉入口（实测本地 v4.6.5 调
-- appealQuality/listMyQualityReviews/
-- adjudicateQualityAppeal 均回 400 未知接口），
-- 管理员重新复核直接覆写最终分/评语/复核人无痕
-- （实测 2 分重审改 5 分，初审评语消失），分数进
-- 绩效与质检报表却无纠错通道。本迁移建 qa_appeals：
-- 每会话质检至多一条申诉（conversation_id 唯一），
-- original_score 为申诉时最终分快照，status
-- pending 待裁定/upheld 维持/adjusted 改判，
-- 裁定人/评语/改判分/时刻留痕。存量质检无申诉行，
-- 行为不变。ALTER/CREATE 靠 __migrations 只执行一次。
CREATE TABLE qa_appeals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL UNIQUE,
  appellant TEXT NOT NULL,
  reason TEXT NOT NULL,
  original_score INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  adjudicator TEXT NOT NULL DEFAULT '',
  adjudication_comment TEXT NOT NULL DEFAULT '',
  adjudicated_score INTEGER,
  created_at INTEGER NOT NULL,
  adjudicated_at INTEGER
);
--> statement-breakpoint
CREATE INDEX idx_qa_appeals_status ON qa_appeals (status, created_at);
