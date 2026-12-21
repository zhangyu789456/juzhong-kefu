-- v4.4.9 周期工单（每月巡检/对账/回访自动建单，不再靠
-- 人记）：此前重复性跟进只能逐次手动新建工单，本地
-- v4.4.8 实测 listRecurringTickets/saveRecurringTicket/
-- deleteRecurringTicket 均 400 未知接口。现管理员维护
-- 周期计划（专业版自动化），到期由工单列表/通知轮询
-- 懒扫描生成一张真实工单（source=recurring，SLA 同
-- slaDueDates 口径），错过多个周期只补一张不刷屏。
-- 存量数据无影响。
CREATE TABLE IF NOT EXISTS recurring_tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL DEFAULT '普通',
  owner TEXT NOT NULL DEFAULT '',
  cadence TEXT NOT NULL DEFAULT 'monthly',
  interval_count INTEGER NOT NULL DEFAULT 1,
  next_run_at INTEGER NOT NULL,
  last_run_at INTEGER,
  last_ticket_id INTEGER,
  run_count INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recurring_tickets_due
  ON recurring_tickets (enabled, next_run_at);
