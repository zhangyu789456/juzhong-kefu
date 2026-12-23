-- v4.9.14 记客户信息动作卡安全版：访客自报联系
-- 方式/称呼/偏好等信息由本地规则识别后只生成待
-- 客服确认的 record_customer_info 动作卡，确认才
-- 写入客户资料、拒绝不写，绝不自动写入。卡片参
-- 数摘要与接口下发字段脱敏（手机号如 138****1234、
-- 邮箱/微信号/称呼部分打码），审计链不落原文；
-- 确认执行所需的真实值只存本受控列
-- secret_params_json，任何接口不下发，执行或拒绝
-- 后由服务端清除为 {}，执行失败回待确认时保留供
-- 重试。生成/确认/拒绝/执行成败接入
-- ai_decision_logs 审计链（只记脱敏摘要）。
ALTER TABLE ai_action_cards
  ADD COLUMN secret_params_json TEXT NOT NULL DEFAULT '{}';
