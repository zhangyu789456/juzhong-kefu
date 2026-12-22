-- v4.7.8 访客自助问答答案反馈：此前帮助中心展开
-- 答案只记命中（实测本地 v4.7.7 调
-- submitHelpCenterFeedback 回 400 未知接口、知识
-- 列表无自助已解决/未解决计数、使用汇总无自助解
-- 决率），访客看了答案到底解决没有无从知道，管理
-- 员只能看命中数猜分流效果，答案写得不对也排不
-- 出优先改哪条。本迁移建 help_center_feedback
-- （知识条目/访客匿名标识哈希/已解决或未解决/时
-- 刻），同一访客同一条目唯一一行（重复提交幂等、
-- 改选更新原行），访客标识只存 SHA-256 哈希不存
-- 原文、不带联系方式。存量无反馈行，行为不变。
-- CREATE 靠 __migrations 只执行一次。
CREATE TABLE help_center_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  knowledge_id INTEGER NOT NULL,
  visitor_key_hash TEXT NOT NULL,
  result TEXT NOT NULL DEFAULT 'resolved',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_help_center_feedback_one
  ON help_center_feedback (knowledge_id, visitor_key_hash);
--> statement-breakpoint
CREATE INDEX idx_help_center_feedback_knowledge
  ON help_center_feedback (knowledge_id, result, updated_at);
