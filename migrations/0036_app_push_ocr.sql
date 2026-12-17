-- v2.8.9 APP 离线推送回调 / 图片文字提取接口先行：
-- 本系统不内置 OCR 引擎，提取经管理员自备 OCR Webhook 完成；
-- 未启用/未配置时状态如实记 disabled/not_configured，不编造文字。
-- ocr_status: '' 非图片或旧数据 / skipped 按规则不提取（客服图、表情）
--   / disabled 未启用 / not_configured 已启用未配置 / pending 提取中
--   / done 已提取（ocr_text 可空=图中无文字）/ failed 失败可重试。
ALTER TABLE messages ADD COLUMN ocr_text TEXT NOT NULL DEFAULT '';
ALTER TABLE messages ADD COLUMN ocr_status TEXT NOT NULL DEFAULT '';
ALTER TABLE messages ADD COLUMN ocr_at INTEGER;
