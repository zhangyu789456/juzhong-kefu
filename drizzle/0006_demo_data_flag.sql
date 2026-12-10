ALTER TABLE conversations ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE knowledge ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE phrases ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE tickets ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE conversations SET is_demo = 1 WHERE source_page = '演示数据';
--> statement-breakpoint
UPDATE tickets SET is_demo = 1 WHERE title IN ('演示：客户反馈发货延迟', '演示：发票抬头修改') AND description = '演示工单，可删除。';
--> statement-breakpoint
UPDATE tickets SET is_demo = 1 WHERE conversation_id IN (SELECT id FROM conversations WHERE is_demo = 1);
--> statement-breakpoint
UPDATE knowledge SET is_demo = 1 WHERE (question, answer, category) IN (
  ('怎么退款？', '下单后 7 天内可在订单详情页申请退款，款项原路退回，1-3 个工作日到账。', '售后'),
  ('查一下物流', '在订单详情页可查看物流进度；发货后一般 2-4 天送达。', '物流'),
  ('营业时间是几点？', '我们每天 9:00-21:00 营业，节假日照常。', '通用'),
  ('支持哪些支付方式？', '支持微信支付、支付宝和银行卡。', '支付'),
  ('怎么开发票？', '订单完成后在订单详情页点「申请发票」，电子发票会发到您的邮箱。', '支付'),
  ('如何修改收货地址？', '未发货订单可在订单详情页修改地址；已发货请联系人工客服协助处理。', '物流'),
  ('优惠券怎么用？', '下单结算时在优惠券栏选择可用券即可抵扣，每单限用一张。', '支付'),
  ('商品有质量问题怎么办？', '签收后 7 天内拍照联系客服，核实后免费换货或退款。', '售后')
);
--> statement-breakpoint
UPDATE phrases SET is_demo = 1 WHERE scope = 'team' AND (title, body, category) IN (
  ('开场白', '您好，很高兴为您服务，请问有什么可以帮您？', '通用'),
  ('请稍等', '好的，我帮您核实一下，请稍等片刻。', '通用'),
  ('退款说明', '退款会在 1-3 个工作日内原路退回，请您留意到账通知。', '售后'),
  ('物流说明', '您的包裹正在运输中，预计 2-4 天送达，可在订单详情页查看进度。', '物流'),
  ('结束语', '感谢您的咨询，祝您生活愉快！', '通用')
);
