-- v4.5.5 消息编辑留痕（发错报价不用撤回重发，改了也
-- 留得下原文）：此前文本消息发出去只能在 5 分钟内撤回
-- 再重发——本地 v4.5.4 实测客服把专业版 19,800 写成
-- 1980、访客把问题打错，调 editMessage 两边均回 400
-- 未知接口，消息无 editedAt 字段；撤回重发访客看到一
-- 条「已撤回」加一条新消息、引用与上下文全断，客服
-- 承诺与访客诉求事后改口也无从核对。本迁移给
-- messages 加 edited_at（最近编辑时刻，空=未编辑）、
-- edit_count（编辑次数）与 original_body（首次编辑前
-- 的原文，只对客服下发作举证留痕，访客模式恒为空；
-- 撤回时随正文一并清空，客户擦除随消息行删除）。
ALTER TABLE messages ADD COLUMN edited_at INTEGER;
ALTER TABLE messages ADD COLUMN edit_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE messages ADD COLUMN original_body TEXT NOT NULL DEFAULT '';
