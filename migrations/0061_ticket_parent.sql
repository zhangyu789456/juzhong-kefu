-- v4.4.5 工单子工单（复杂售后拆分协作）：此前工单只有
-- 单张平铺，换货+退款+发票这类需仓库/财务/开票多方协作
-- 的售后只能靠备注约定谁跟哪块——实测本地 v4.4.4 建父单
-- 后带 parentId 建「仓库确认退货」被静默吞掉建成无关联
-- 的独立工单，listTickets 无 parentId/子工单计数，父单
-- 在子任务未处理时直接改已关闭成功，访客被告知已关闭
-- 而仓库还没确认。本迁移给 tickets 加 parent_id（空=
-- 普通/父工单，非空=内部拆分的子工单，只一层）：子工单
-- 不关联会话、状态不回流访客，父单须等全部子工单已解决
-- /已关闭才能解决/关闭，删父单子工单解除关系保留。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，靠
-- __migrations 记录保证只执行一次。
ALTER TABLE tickets ADD COLUMN parent_id INTEGER;
CREATE INDEX IF NOT EXISTS tickets_parent_idx ON tickets (parent_id, id);
