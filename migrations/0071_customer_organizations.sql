-- v4.5.7 客户组织（公司）管理（同一家公司的多个联系
-- 人归到一个组织，按公司聚合与筛选）：此前客户只有
-- 按会员标识/联系方式/访客名聚合的个人维度，同公司
-- 多位联系人只能靠客户自定义字段填「公司」文本——写
-- 法不一就分裂成多个公司、没有组织实体、不能按公司
-- 看会话/未读/满意度合计、客户名单不能按公司筛选，
-- 本地 v4.5.6 实测 listCustomerOrganizations/
-- saveCustomerOrganization/assignCustomerOrganization
-- 均回 400 未知接口、客户行无组织字段、传
-- organizationId 筛选被静默忽略。本迁移建
-- customer_organizations（组织，名称归一唯一由应用
-- 层校验）与 customer_organization_members（客户归
-- 属，customer_key 与客户聚合口径一致、每位客户至多
-- 一个组织唯一索引兜底）。
CREATE TABLE IF NOT EXISTS customer_organizations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS customer_organization_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id INTEGER NOT NULL,
  customer_key TEXT NOT NULL,
  assigned_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS customer_org_members_customer_uq
  ON customer_organization_members (customer_key);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS customer_org_members_org_idx
  ON customer_organization_members (organization_id);
