-- v4.2.0 会话关注（协作者跟进）：此前置顶/星标是全会话
-- 共用标记且只有接待客服或管理员可改（v4.0.0），主管/
-- 协助同事想持续跟进他人接待的会话没有任何入口——
-- @备注只通知一次、转接/指派通知只给接待人，访客再发
-- 消息跟进者收不到任何通知，只能反复翻列表。本迁移建
-- conversation_followers：每位客服独立关注（同会话同
-- 客服唯一），访客新消息经站内通知提醒关注者（同会话
-- 未读提醒合并一条，不刷屏），不抢接待、不改未读口径。
CREATE TABLE IF NOT EXISTS conversation_followers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  agent_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS conversation_followers_conv_agent_uq
  ON conversation_followers (conversation_id, agent_name);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS conversation_followers_agent_idx
  ON conversation_followers (agent_name, conversation_id);
