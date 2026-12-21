-- v4.4.7 来源活动归因（投放链接带来的咨询按活动算量）：
-- 此前来源页只存原文、统计只有渠道维度，抖音/搜索投放
-- 的 utm_campaign 活动量无从归因；且 visitorStart 来源页
-- 上限 200 字与嵌入脚本传的 500 字不一致，长投放链接
-- 访客建会话直接参数校验失败。本迁移给 conversations 加
-- utm_source/utm_medium/utm_campaign 三列（建会话时由
-- 服务端 parseUtmAttribution 从来源页 URL 解析落库，空串
-- =无投放标记；存量会话不回填、不冒充已归因）。访客
-- 模式不下发三字段。ALTER TABLE ADD COLUMN 在 SQLite 无
-- IF NOT EXISTS，靠 __migrations 记录保证只执行一次。
ALTER TABLE conversations ADD COLUMN utm_source TEXT NOT NULL DEFAULT '';
ALTER TABLE conversations ADD COLUMN utm_medium TEXT NOT NULL DEFAULT '';
ALTER TABLE conversations ADD COLUMN utm_campaign TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS conversations_utm_campaign_idx
  ON conversations (utm_campaign, created_at);
