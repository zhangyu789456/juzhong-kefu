-- v4.7.1 工单自定义字段：此前工单只有标题/描述/
-- 联系方式/优先级等固定字段，订单号、产品型号、
-- 故障类型、保修状态等售后结构化信息只能塞进描述
-- 自由文本（实测本地 v4.7.0 调 listTicketFieldDefs/
-- saveTicketFieldDef/setTicketFieldValues 均回 400
-- 未知接口，saveTicket 带 fieldValues 被静默丢弃，
-- 工单列表无 fieldValues 字段，按订单号搜索 0 张），
-- 售后无法按故障类型/保修状态筛选统计。本迁移建
-- ticket_field_defs（字段定义：文本/单选/数字、
-- 必填标记）与 ticket_field_values（工单填写值），
-- 同工单同字段唯一索引兜底；定义管理员维护、填写
-- 认工单负责人权限，访客无入口。存量无字段定义，
-- 行为不变。
-- ALTER/CREATE 靠 __migrations 只执行一次。
CREATE TABLE ticket_field_defs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'text',
  options TEXT NOT NULL DEFAULT '[]',
  required INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE ticket_field_values (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  field_id INTEGER NOT NULL,
  value TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_ticket_field_values_unique ON ticket_field_values (ticket_id, field_id);
--> statement-breakpoint
CREATE INDEX idx_ticket_field_values_field ON ticket_field_values (field_id, value);
