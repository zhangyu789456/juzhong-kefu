-- v4.5.0 重复工单合并（同一客户重复留言/多渠道建单并成
-- 一张跟进）：此前会话可合并、工单不能，重复工单只能手动
-- 关掉一张，描述/处理记录/子工单/负责人各留一半，关掉的
-- 那张还会被误认已处理。本地 v4.4.9 实测 mergeTickets 回
-- 400 未知接口。本迁移给 tickets 加 merged_into_id（空=
-- 普通工单，非空=重复单已并入该保留工单并关闭，只作历史
-- 留存）：合并时描述与处理记录迁入保留单、子工单改挂、
-- 优先级取高、SLA 到期取早，源单不记解决时刻不污染
-- SLA 达成口径。ALTER TABLE ADD COLUMN 在 SQLite 无
-- IF NOT EXISTS，靠 __migrations 记录保证只执行一次。
ALTER TABLE tickets ADD COLUMN merged_into_id INTEGER;
CREATE INDEX IF NOT EXISTS tickets_merged_into_idx ON tickets (merged_into_id, id);
