-- v4.3.3 操作审计日志：此前只有成员操作记录（添加/重置/
-- 停用/移除等账号类），改系统设置、删知识条目、导出客户
-- 名单/对话记录、激活/移除授权、清演示、调整 AI 额度、
-- 保存支付配置等敏感操作成功或失败都不留痕——数据被导出、
-- 知识被删、设置被改后无从追查是谁、何时、从哪个 IP 操作，
-- 普通客服越权尝试管理员接口也无记录。本迁移建 audit_logs：
-- runner 分发层对敏感动作清单统一落一条（成功/失败都记），
-- 只存操作人/角色/动作/结果/对象编号/安全详情/IP，绝不存
-- 消息正文、密码、密钥、令牌与导出内容。仅管理员可查/导出，
-- 保留 365 天由 runner 每小时清理。
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_account_id INTEGER NOT NULL DEFAULT 0,
  actor_name TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  action_label TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT 'success',
  target TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS audit_logs_created_idx
  ON audit_logs (created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS audit_logs_action_idx
  ON audit_logs (action, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx
  ON audit_logs (actor_account_id, id);
