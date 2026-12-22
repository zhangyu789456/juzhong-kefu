-- v4.8.6 会话消息置顶：此前长会话里的订单号/收货
-- 地址/客服承诺只能靠翻聊天记录或引用回复找——会话
-- 置顶（conversations.pinned）置的是整个会话，单条
-- 重要消息没有任何标记入口（实测本地 v4.8.5 访客
-- 发订单号后调 setMessagePinned 回 400 未知接口、
-- 会话详情无 pinnedMessages、列表行无置顶消息数），
-- 转接换客服、访客隔天回来都要从头翻。本迁移建
-- pinned_messages：客服把重要消息置顶后双方聊天
-- 顶部常驻置顶条、点按跳回原消息；只经
-- setMessagePinned 增删，撤回连带删行，合并迁入
-- 保留会话，删会话/清演示/客户擦除连带删行。
-- 存量消息不回填置顶，行为不变。
-- ALTER/CREATE 靠 __migrations 记录只执行一次。
CREATE TABLE IF NOT EXISTS pinned_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL,
  message_id INTEGER NOT NULL,
  pinned_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS pinned_messages_msg_idx
  ON pinned_messages (message_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pinned_messages_conv_idx
  ON pinned_messages (conversation_id, created_at, id);
