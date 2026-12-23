-- v4.9.17 看图片办事安全版：访客图片经已配置
-- OCR/视觉 Webhook（复用 ocrEnabled/ocrWebhookUrl
-- 配置口径，不新造配置体系）识别文字，客服可见
-- 脱敏识别摘要（状态/脱敏要点/来源标注/关键字段
-- 高亮）；未配置如实标注未配置图片识别请人工查
-- 看原图，失败可重新提取，绝不编造识别结果。
-- 识别文本办事意图只生成待客服确认动作卡（订单
-- 号查订单物流只读按 v4.9.16 口径、故障/退款/投
-- 诉建工单、联系方式记客户信息），绝不自主写操
-- 作。本迁移只给 ai_action_cards 加 origin 来源列
-- （visitor_message/image_ocr）与索引，不加新表；
-- 识别事件复用 ai_decision_logs（outcome=
-- image_recognition、source_type=image_ocr，文本列
-- 无需改表），摘要与审计只落脱敏值不落识别原文。
ALTER TABLE ai_action_cards
  ADD COLUMN origin TEXT NOT NULL DEFAULT 'visitor_message';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_ai_action_cards_conv_origin
  ON ai_action_cards (conversation_id, origin, visitor_message_id);
