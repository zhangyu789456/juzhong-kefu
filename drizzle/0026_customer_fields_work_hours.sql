-- v2.2.0 功能线：客户自定义字段（管理员定义文本/单选/数字，值按客户标识
-- 存）、坐席上下线记录、非工作时间留言工单来源标记。全部原创实现。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，靠 __migrations
-- 记录保证只执行一次（与既有迁移同一约定）；建表/索引 IF NOT EXISTS 幂等。

-- 客户自定义字段定义：type=text 文本 / select 单选（options 为 JSON 数组）/
-- number 数字。enabled=0 时工作台与客户页不再展示填写（存量值保留）。
CREATE TABLE IF NOT EXISTS customer_field_defs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'text',
  options TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS customer_field_defs_name_idx
  ON customer_field_defs (name);
--> statement-breakpoint
-- 客户字段值：customer_key 为客户标识（member:<会员标识> /
-- contact:<联系方式小写> / name:<访客名>，与客户管理页聚合口径一致）；
-- value 统一存文本（数字存规范化数字串，单选存选项原文）。
CREATE TABLE IF NOT EXISTS customer_field_values (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_key TEXT NOT NULL,
  field_id INTEGER NOT NULL,
  value TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS customer_field_values_key_field_idx
  ON customer_field_values (customer_key, field_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS customer_field_values_field_idx
  ON customer_field_values (field_id, value);
--> statement-breakpoint
-- 坐席上下线记录：每次在线状态变化记一条（online/busy/offline），
-- source 区分 login 登录上线 / manual 手动切换 / logout 退出 /
-- forced 管理员强制下线 / settings 设置页调整。
CREATE TABLE IF NOT EXISTS presence_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_name TEXT NOT NULL,
  presence TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS presence_events_agent_idx
  ON presence_events (agent_name, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS presence_events_created_idx
  ON presence_events (created_at);
--> statement-breakpoint
-- 工单来源：'' 普通 / off_hours 非工作时间留言自动转工单（同会话未关闭
-- 的此类工单承接后续留言，不重复建单）。
ALTER TABLE tickets ADD COLUMN source TEXT NOT NULL DEFAULT '';
