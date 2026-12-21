-- v4.6.4 工单处理工时登记：此前工单只有状态/SLA/备注，
-- 客服实际花了多少时间处理（排查、电话回访、远程协助、
-- 等供应商确认）没有任何登记口径——实测本地 v4.6.3 调
-- addTicketTimeLog/listTicketTimeLogs/deleteTicketTimeLog
-- 均回 400 未知接口，工单列表与客服绩效均无工时字段，
-- 售后按工时向客户对账、主管按人复盘工作量只能靠备注
-- 手写「处理了约一小时」，无法汇总。本迁移新建
-- ticket_time_logs：每条登记认工单、登记客服（服务端认
-- 登录身份，不认客户端自报）、分钟数（1–1440）、工作
-- 说明与实际工作时刻 worked_at（可补记过去、不可填
-- 未来）；工单总工时、绩效按人汇总、CSV 与开放 API
-- 均由此表聚合。存量工单无登记、总工时 0，行为不变。
-- 删工单/清演示/客户擦除连带删行，合并重复工单时
-- 工时迁入保留单。CREATE TABLE IF NOT EXISTS 幂等，
-- 靠 __migrations 记录只执行一次。
CREATE TABLE IF NOT EXISTS ticket_time_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  agent_name TEXT NOT NULL DEFAULT '',
  minutes INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  worked_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_ticket_time_logs_ticket
  ON ticket_time_logs (ticket_id, worked_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_ticket_time_logs_agent
  ON ticket_time_logs (agent_name, worked_at);
