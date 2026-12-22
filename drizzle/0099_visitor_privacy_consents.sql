-- v4.8.7 访客隐私同意台账：此前访客询前填姓名/联系
-- 方式/会员标识直接建会话，系统没有任何隐私告知与
-- 同意留痕（实测本地 v4.8.6 getVisitorConfig 无
-- privacyConsent、未同意 visitorStart 直接建会话
-- 成功、listVisitorConsents 回 400 未知接口），企业
-- 客户被问「访客同意的是哪一版隐私说明、何时同意」
-- 无从举证。本迁移建 visitor_consents：管理员开启
-- 同意门后，访客勾选同意当前版本才建会话/接受邀
-- 请，同意版本/说明快照/链接/语言/渠道/来源与时刻
-- 落台账；默认关闭存量行为不变，存量会话不回填
-- 同意（无记录即未留痕，不冒充已同意）。合并迁入
-- 保留会话，删会话/清演示/客户擦除连带删行。
-- ALTER/CREATE 靠 __migrations 记录只执行一次。
CREATE TABLE IF NOT EXISTS visitor_consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  policy_version TEXT NOT NULL DEFAULT '',
  policy_text TEXT NOT NULL DEFAULT '',
  policy_url TEXT NOT NULL DEFAULT '',
  locale TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'visitor_start',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS visitor_consents_conv_idx
  ON visitor_consents (conversation_id, created_at, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS visitor_consents_version_idx
  ON visitor_consents (policy_version, created_at);
