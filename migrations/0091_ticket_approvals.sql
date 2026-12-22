-- v4.7.7 工单审批：退款/补偿/优惠/换货等处理方案
-- 此前只能靠备注约定「等主管点头」（实测本地 v4.7.6
-- 调 requestTicketApproval/listTicketApprovals/
-- decideTicketApproval 均回 400 未知接口、工单列表
-- 无审批字段，退款单可直接改已解决、谁批的批了多
-- 少无从核对）。本迁移建 ticket_approvals（工单/类
-- 型/金额分/理由/申请人/审批人/状态/批复人与意见/
-- 提醒时刻），单工单同时至多一条待审批由部分唯一
-- 索引兜底。金额/理由/批复意见只对管理员/负责人/
-- 未认领查看者/申请人/审批人下发，访客永不可见。
-- 存量无审批行，行为不变。
-- CREATE 靠 __migrations 只执行一次。
CREATE TABLE ticket_approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT '退款审批',
  amount_cents INTEGER,
  reason TEXT NOT NULL DEFAULT '',
  requester_name TEXT NOT NULL DEFAULT '',
  approver_name TEXT NOT NULL DEFAULT '',
  approver_key TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  decided_by TEXT NOT NULL DEFAULT '',
  decision_note TEXT NOT NULL DEFAULT '',
  decided_at INTEGER,
  reminded_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_ticket_approvals_one_pending ON ticket_approvals (ticket_id) WHERE status = 'pending';
--> statement-breakpoint
CREATE INDEX idx_ticket_approvals_ticket ON ticket_approvals (ticket_id, status, id);
--> statement-breakpoint
CREATE INDEX idx_ticket_approvals_approver ON ticket_approvals (approver_key, status, created_at);
