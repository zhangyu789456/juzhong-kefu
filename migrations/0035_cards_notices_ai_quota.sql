-- v2.8.5 商品/订单卡片：messages.kind 增 product_card/order_card，
-- card_json 存访客侧卡片协议的结构化快照（服务端校验后落库，
-- body 存文本摘要供旧客户端/列表预览/搜索兜底）。
ALTER TABLE messages ADD COLUMN card_json TEXT NOT NULL DEFAULT '';

-- v2.8.5 系统通知：管理员发布 + 账号/授权/AI 额度状态自动派生。
-- dedupe_key 唯一防同一状态重复刷屏；audience=admin 只给管理员，
-- all 全体客服。已读按客服姓名记 system_notice_reads，跨设备生效。
CREATE TABLE IF NOT EXISTS system_notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'manual',
  severity TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  audience TEXT NOT NULL DEFAULT 'all',
  dedupe_key TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL DEFAULT '',
  expires_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_system_notices_dedupe
  ON system_notices(dedupe_key) WHERE dedupe_key <> '';
CREATE TABLE IF NOT EXISTS system_notice_reads (
  notice_id INTEGER NOT NULL,
  agent_name TEXT NOT NULL,
  read_at INTEGER NOT NULL,
  PRIMARY KEY (notice_id, agent_name)
);

-- v2.8.5 AI 额度：单账户余额 + 流水。mode=own_model 自备模型不扣费
-- （只计量 total_used）；mode=pack 按额度包扣减（99 元/1 万条、
-- 299 元/3.5 万条、699 元/9 万条），每次真实模型调用扣 1 条，
-- 本地规则/FAQ 直发/模型失败不扣。流水记发放/扣减/退回/调整，
-- ref_key 唯一防同一付款凭证重复入账。
CREATE TABLE IF NOT EXISTS ai_quota_account (
  id INTEGER PRIMARY KEY,
  mode TEXT NOT NULL DEFAULT 'own_model',
  balance INTEGER NOT NULL DEFAULT 0,
  total_granted INTEGER NOT NULL DEFAULT 0,
  total_used INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO ai_quota_account (id, mode, balance, total_granted, total_used, updated_at)
  VALUES (1, 'own_model', 0, 0, 0, 0);
CREATE TABLE IF NOT EXISTS ai_quota_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  kind TEXT NOT NULL,
  feature TEXT NOT NULL DEFAULT '',
  pack_code TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL DEFAULT 0,
  operator TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  ref_key TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ai_quota_ledger_ref
  ON ai_quota_ledger(ref_key) WHERE ref_key <> '';
