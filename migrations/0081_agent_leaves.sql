-- v4.6.7 客服请假与代班：此前只有手动在线/忙碌/离线
-- 与全团队工作时间，客服请假没有登记入口（实测本地
-- v4.6.6 调 saveAgentLeave/listAgentLeaves/
-- cancelAgentLeave 均回 400 未知接口，成员列表无请假
-- 字段）——提前请假只能靠口头交代，忘下线时自动分配/
-- 转接/触发器照样派单给不在岗的人，工单 SLA 提醒也
-- 只发给请假的负责人，代班人无从承接。本迁移建
-- agent_leaves：agent_name 请假客服、delegate_name
-- 代班人（可空）、reason 理由（只对本人/管理员下发）、
-- starts_at/ends_at 请假时段、created_by 登记人、
-- cancelled_at/cancelled_by 取消留痕。生效判定唯一
-- 口径 activeLeaveFor/onLeaveKeys：未取消且
-- starts_at<=now<ends_at。存量无请假行，行为不变。
-- ALTER/CREATE 靠 __migrations 只执行一次。
CREATE TABLE agent_leaves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_name TEXT NOT NULL,
  delegate_name TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  created_by TEXT NOT NULL DEFAULT '',
  cancelled_at INTEGER,
  cancelled_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX idx_agent_leaves_agent ON agent_leaves (agent_name, starts_at, ends_at);
