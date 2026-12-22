-- v4.9.2 登录会话管理（我的登录设备）：此前 sessions
-- 只记账号/过期/最近活跃，不记来源 IP 与设备——账号
-- 从新地址登录有提醒（v4.6.2），文案让本人「联系管理
-- 员强制下线陌生会话」，但本人看不到自己有几个登录
-- 会话、分别在哪台设备，只能改密码把全部设备一起踢
-- 下线，管理员强制下线也是全踢+坐席离线，精准踢掉
-- 陌生会话无入口。实测本地 v4.9.1 双登录后调
-- listMySessions/revokeMySession/revokeOtherSessions
-- 均回 400 未知接口。本迁移给 sessions 加 ip 与
-- user_agent（登录时记账、截断落库，只对本人下发；
-- 存量会话为空，升级后首次请求回填当前值）。ALTER
-- TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，靠
-- __migrations 记录只执行一次。
ALTER TABLE sessions ADD COLUMN ip TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE sessions ADD COLUMN user_agent TEXT NOT NULL DEFAULT '';
