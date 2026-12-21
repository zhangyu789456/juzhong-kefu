-- v4.5.4 客服消息署名（转接后前任客服的话不再显示成
-- 新接待人的名字）：此前 messages 只有 sender 类型、
-- 没有发送客服姓名，前端气泡一律拿当前接待人署名——
-- 本地 v4.5.3 实测客服甲报价后会话改派给乙，甲乙两条
-- 客服消息下发均无署名字段、接待人已是乙，访客与工作
-- 台看到甲的报价署名成乙，导出聊天记录只写「客服」，
-- 甲转接后撤回自己的消息被拒、乙却能撤回甲的消息。
-- 本迁移给 messages 加 agent_name（sender=agent 时记
-- 实际发送客服姓名，访客/AI/系统恒为空串，存量消息
-- 为空串按当前接待人兜底不冒充署名）与
-- quoted_agent_name（引用客服消息时的发送者快照，
-- 原消息撤回时随引用快照一并清空）。改名连带两列，
-- 移除成员保留历史署名作审计痕迹。
ALTER TABLE messages ADD COLUMN agent_name TEXT NOT NULL DEFAULT '';
ALTER TABLE messages ADD COLUMN quoted_agent_name TEXT NOT NULL DEFAULT '';
