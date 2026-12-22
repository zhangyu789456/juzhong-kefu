-- v4.9.0 访客个人数据副本导出：此前访客只能下载
-- 单会话聊天记录 txt（v4.2.6），自己留下的姓名/
-- 联系方式/会员标识、关联工单、评价、隐私同意
-- 记录、预约回访没有任何结构化副本入口（实测
-- 本地 v4.8.9 调 exportMyData/listVisitorDataExports
-- 均回 400 未知接口），企业客户被访客要求提供
-- 个人数据副本时只能人工拼 CSV+截图，且导出过
-- 没有无账可查。本迁移建 visitor_data_exports
-- 导出台账：访客凭本对话令牌在访客窗导出 JSON
-- 副本时落一行（访客名/联系方式/会员标识快照、
-- 消息/工单/同意/回访条数、是否截断、导出时刻），
-- 管理员查台账举证已履行。存量不回填（无行即
-- 从未导出）。CREATE 靠 __migrations 只执行一次。
CREATE TABLE IF NOT EXISTS visitor_data_exports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  visitor_name TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  member_id TEXT NOT NULL DEFAULT '',
  message_count INTEGER NOT NULL DEFAULT 0,
  ticket_count INTEGER NOT NULL DEFAULT 0,
  consent_count INTEGER NOT NULL DEFAULT 0,
  callback_count INTEGER NOT NULL DEFAULT 0,
  truncated INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS visitor_data_exports_conv_idx
  ON visitor_data_exports (conversation_id, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS visitor_data_exports_created_idx
  ON visitor_data_exports (created_at, id);
