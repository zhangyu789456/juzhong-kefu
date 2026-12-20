-- v4.1.8 文件消息：此前访客与客服只能发文本/图片/表情，发票、
-- 合同、日志、表格等文件无任何发送入口（实测本地 v4.1.7 访客与
-- 客服 sendFileMessage 均 400 未知接口，PDF 冒充图片被魔数校验
-- 拒绝），客户只能截图或转外部渠道，客服发合同/报价单同样无路。
-- 本迁移给 messages 加 file_name/file_size/file_url 记文件消息
-- （kind=file，文件落 blobs/chat-files/，file_url 只存无签名路径
-- 读时现签，body 存「[文件] 文件名」摘要）。ALTER TABLE ADD
-- COLUMN 在 SQLite 无 IF NOT EXISTS，靠 __migrations 记录保证
-- 只执行一次。
ALTER TABLE messages ADD COLUMN file_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN file_size INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN file_url TEXT NOT NULL DEFAULT '';
