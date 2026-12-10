-- 触发器三段式自动化（v1.7.0 Track 3，迁移 0021）
-- conversations.priority：会话优先级（低/普通/高/紧急），供触发器「设置优先级」动作使用，
-- 工作台列表只给「高」「紧急」显示胶囊，默认「普通」不占视觉。
ALTER TABLE conversations ADD COLUMN priority TEXT NOT NULL DEFAULT '普通';
--> statement-breakpoint
-- trigger_rules：规则表。events/conditions/actions 均为 JSON 文本：
-- events: ["message_received" 收到访客消息 | "conversation_created" 新会话创建 |
--   "handoff" 转人工 | "wait_timeout" 等待超时]；
-- conditions: [{type:"keyword",keywords:[...]} 消息含关键词 |
--   {type:"channel",channels:[...]} 会话来源渠道 |
--   {type:"tag",tags:[...]} 客户标签 |
--   {type:"customer_type",value:"first"|"returning"} 首次会话/老客户 |
--   {type:"wait_minutes",minutes:N} 等待时长超过 N 分钟 |
--   {type:"status",statuses:[...]} 会话状态 |
--   {type:"source_page",contains:"..."} 来源页面含文字]；
-- actions: [{type:"auto_reply",body} 自动回复 |
--   {type:"add_tags",tags:[...]} 打标签 |
--   {type:"assign_agent",agent} 指派给指定客服 |
--   {type:"assign_group",group} 指派给技能组 |
--   {type:"transfer_group",group} 转组（建转接记录，走接手/拒绝回落流程） |
--   {type:"create_ticket",title,priority,description} 建工单 |
--   {type:"set_priority",priority} 设置会话优先级 |
--   {type:"internal_note",text} 发内部提醒（追加到会话备注，仅客服侧可见）]。
-- match_mode: all 满足全部条件 / any 满足任一条件；sort_order 越小越先执行。
-- 地区/设备条件不做：系统不采集访客地区与设备信息，无真实数据源，不编造。
CREATE TABLE IF NOT EXISTS trigger_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  match_mode TEXT NOT NULL DEFAULT 'all',
  events TEXT NOT NULL DEFAULT '["message_received"]',
  conditions TEXT NOT NULL DEFAULT '[]',
  actions TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
-- trigger_logs：执行日志。每条规则每次触发写一条；rule_name 为触发时规则名快照，
-- 删规则后日志仍可读；dedupe_key 用于同事件去重（规则+会话+事件+事件锚点）；
-- matched_conditions 为命中的条件中文描述；actions 为逐动作结果 JSON
-- [{type, ok, detail}]；status: success 全部成功 / partial 部分成功 / failed 全部失败。
CREATE TABLE IF NOT EXISTS trigger_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_id INTEGER NOT NULL,
  rule_name TEXT NOT NULL DEFAULT '',
  conversation_id INTEGER NOT NULL,
  event TEXT NOT NULL DEFAULT '',
  dedupe_key TEXT NOT NULL DEFAULT '',
  matched_conditions TEXT NOT NULL DEFAULT '',
  actions TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'success',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_trigger_logs_rule ON trigger_logs (rule_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_trigger_logs_conv ON trigger_logs (conversation_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_trigger_logs_created ON trigger_logs (created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_trigger_logs_dedupe ON trigger_logs (dedupe_key);
