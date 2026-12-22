-- v4.7.9 工单依赖关系：跨工单先后顺序此前只能靠
-- 备注约定「先修好设备再发补偿」（实测本地 v4.7.8
-- 调 setTicketDependency/listTicketDependencies 均
-- 回 400 未知接口、工单列表无依赖字段，前置单待
-- 处理时后置单直接改已解决成功）。本迁移建
-- ticket_dependencies（后置工单/前置工单/创建人/
-- 时刻），同对唯一索引兜底幂等；前置未已解决/已
-- 关闭时后置单不能办结，成环服务端拒绝。访客永
-- 不可见。存量无依赖行，行为不变。
-- CREATE 靠 __migrations 只执行一次。
CREATE TABLE ticket_dependencies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  depends_on_ticket_id INTEGER NOT NULL,
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_ticket_dependencies_pair
  ON ticket_dependencies (ticket_id, depends_on_ticket_id);
--> statement-breakpoint
CREATE INDEX idx_ticket_dependencies_ticket
  ON ticket_dependencies (ticket_id, id);
--> statement-breakpoint
CREATE INDEX idx_ticket_dependencies_depends_on
  ON ticket_dependencies (depends_on_ticket_id, id);
