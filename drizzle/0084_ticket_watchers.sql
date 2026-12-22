-- v4.7.0 工单关注人（抄送协作者）：此前工单只有
-- 负责人一人收转交/SLA 通知，仓库/财务等协作者想
-- 跟进他人负责的售后工单没有任何入口（实测本地
-- v4.6.9 调 setTicketWatcher/addTicketWatcher/
-- listTicketWatchers 均回 400 未知接口，工单列表无
-- watchers 字段，负责人加备注/改状态后协作者通知
-- 为 0），只能反复刷工单列表或靠外部群聊同步，
-- 退款复核、仓库确认这类跨岗协作静默漏跟进。本
-- 迁移建 ticket_watchers（工单/关注人/归一键/添加
-- 人），同工单同关注人归一键唯一索引兜底；负责人
-- 不兼任关注人（认领/转交/指派给关注人时自动解除
-- 其关注行），演示/已合并工单不接受关注，访客无
-- 入口。存量无关注行，行为不变。
-- ALTER/CREATE 靠 __migrations 只执行一次。
CREATE TABLE ticket_watchers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  agent_name TEXT NOT NULL,
  agent_name_key TEXT NOT NULL,
  added_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX idx_ticket_watchers_unique ON ticket_watchers (ticket_id, agent_name_key);
--> statement-breakpoint
CREATE INDEX idx_ticket_watchers_agent ON ticket_watchers (agent_name_key);
