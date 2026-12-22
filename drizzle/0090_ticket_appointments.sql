-- v4.7.6 工单上门服务预约：此前售后安装/维修/检测
-- 上门只能靠工单备注约定时间（实测本地 v4.7.5 调
-- saveTicketAppointment/listTicketAppointments/
-- setTicketAppointmentStatus 均回 400 未知接口、工单
-- 列表与访客关联工单进度无预约字段），同人撞单、
-- 请假撞期、临近无提醒、访客不知道师傅何时来。本
-- 迁移建 ticket_appointments（工单/服务类型/时段/
-- 地址/内部备注/上门人/状态/提醒与完成时刻）。
-- 地址只对管理员/负责人/未认领查看者/上门人下发。
-- 存量无预约行，行为不变。
-- CREATE 靠 __migrations 只执行一次。
CREATE TABLE ticket_appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  service_type TEXT NOT NULL DEFAULT '上门维修',
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  assignee_name TEXT NOT NULL DEFAULT '',
  assignee_key TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'scheduled',
  reminded_at INTEGER,
  completed_at INTEGER,
  created_by TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX idx_ticket_appointments_ticket ON ticket_appointments (ticket_id, status, starts_at);
--> statement-breakpoint
CREATE INDEX idx_ticket_appointments_assignee ON ticket_appointments (assignee_key, status, starts_at);
--> statement-breakpoint
CREATE INDEX idx_ticket_appointments_due ON ticket_appointments (status, starts_at);
