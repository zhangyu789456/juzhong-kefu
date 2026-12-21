-- v4.5.1 工单附件（售后发票/破损照片/检测报告挂工单
-- 跟进）：此前工单只有描述与处理记录文本，客户在会话里
-- 发的发票/照片只能靠翻聊天记录找，换负责人/合并重复单
-- 时证据散落（本地 v4.5.0 实测 uploadTicketAttachment /
-- listTicketAttachments / deleteTicketAttachment 均回 400
-- 未知接口、工单页无附件入口）。本迁移新建
-- ticket_attachments：附件行挂工单，文件落 blobs
-- ticket-files/<工单>/<随机名>.<扩展名>，原文件名只作
-- 展示、下载走签名地址，访客无入口；删工单/清演示/客户
-- 擦除连带删行与文件，合并重复工单时附件迁入保留单。
CREATE TABLE IF NOT EXISTS ticket_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  file_size INTEGER NOT NULL DEFAULT 0,
  blob_key TEXT NOT NULL,
  uploaded_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ticket_attachments_ticket_idx
  ON ticket_attachments (ticket_id, id);
