-- v4.9.7 同事私聊（坐席间点对点内部消息）：此前
-- 同事之间没有任何点对点沟通入口——实测本地
-- v4.9.6 调 sendStaffMessage/listStaffThreads/
-- listStaffMessages 均回 400 未知接口；内部备注
-- @提及只能绑在某个访客会话上、交接班记录是班次
-- 级公告，「这个退款单你跟一下」「我去吃饭你帮我
-- 看一会儿队列」这类同事间私下交代只能靠外部
-- 微信群，客户信息随之流出系统、离职也带走记录。
-- 本迁移建 staff_messages：发送只经
-- sendStaffMessage、会话清单只经 listStaffThreads、
-- 记录只经 listStaffMessages（打开即标已读）；
-- 只有参与双方可见，管理员也不能偷看他人私聊，
-- 访客永不可见。敏感号码落库前打码、敏感词同
-- 客服消息口径提醒/打码；审计只记编号不记正文，
-- 不进设置迁移包/开放 API/CSV/AI。
CREATE TABLE IF NOT EXISTS staff_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_name TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_staff_messages_recipient
  ON staff_messages (recipient_name, read_at, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_staff_messages_sender
  ON staff_messages (sender_name, id);
