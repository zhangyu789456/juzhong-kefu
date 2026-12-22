-- v4.9.3 成员邀请链接：此前管理员添加成员只能代设
-- 初始密码再经聊天/口头转交（首次登录强制改密），
-- 初始密码在转交渠道留痕、被截获即可抢先登录；
-- 开放注册默认关闭、无邀请入口。实测本地 v4.9.2
-- 调 createMemberInvite/listMemberInvites/
-- getMemberInvite/acceptMemberInvite/
-- revokeMemberInvite 均回 400 未知接口。本迁移新增
-- member_invites：管理员预设登录账号/姓名/角色生成
-- 一次性限时邀请，受邀人凭链接自设密码开通；
-- token_hash 只存邀请令牌 SHA-256（明文只在创建
-- 响应给管理员一次，清单/审计/日志永不下发），
-- accepted_at/revoked_at 非空即作废，expires_at
-- 过期作废。CREATE TABLE 靠 __migrations 只执行一次。
CREATE TABLE member_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  account TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'agent',
  created_by_id INTEGER NOT NULL DEFAULT 0,
  created_by_name TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL,
  accepted_at INTEGER,
  accepted_account_id INTEGER NOT NULL DEFAULT 0,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX member_invites_pending_idx
  ON member_invites (accepted_at, revoked_at, expires_at);
