-- v4.6.8 工单模板：退货退款/发票重开/设备维修等高频
-- 售后此前每次建单都要手填标题/描述/优先级、建完再等
-- 认领（实测本地 v4.6.7 调 listTicketTemplates/
-- saveTicketTemplate/deleteTicketTemplate 均回 400
-- 未知接口，saveTicket 带 templateId 且标题留空被标题
-- 校验拒绝）。本迁移建 ticket_templates：name 模板名
-- （name_key 归一唯一）、title/description 建单文案
-- （认 {日期}/{月份}/{年份} 变量）、priority 优先级、
-- default_owner 默认负责人（可空=未认领进公共池）、
-- enabled 启停、use_count/last_used_at 套用统计、
-- created_by 创建管理员。模板绝不存客户联系方式；
-- 删模板不影响已建工单。存量无模板行，行为不变。
-- ALTER/CREATE 靠 __migrations 只执行一次。
CREATE TABLE ticket_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT '普通',
  default_owner TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  use_count INTEGER NOT NULL DEFAULT 0,
  last_used_at INTEGER,
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_ticket_templates_name_key ON ticket_templates (name_key);
