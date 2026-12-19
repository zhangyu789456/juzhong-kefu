-- v3.5.6 内部备注删除连带 @提及通知：此前删备注只删备注行，
-- @提及派生通知（正文前 200 字摘录）原样留在 agent_notifications：
-- 被 @ 的同事未读角标不降、点开通知仍看到已删备注全文（写错的
-- 客户信息/内部判断删了等于没删），会话里却找不到这条备注。
-- 新增 note_id 把提及通知与源备注关联，删备注同事务撤下派生
-- 通知；存量通知按「同会话+类型 mention+摘录=备注正文前 200 字
-- +标题=作者提及+收件人在 mentions 名单」且候选备注唯一时回填
-- 关联，候选不唯一（同文备注多条）不猜，删备注时按同文计数
-- 口径自愈清理（见 deleteInternalNote）。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，靠
-- __migrations 记录保证只执行一次。
ALTER TABLE agent_notifications ADD COLUMN note_id INTEGER;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_agent_notifications_note
  ON agent_notifications (note_id);
--> statement-breakpoint
UPDATE agent_notifications
SET note_id = (
  SELECT n.id FROM internal_notes n
  WHERE n.conversation_id = agent_notifications.conversation_id
    AND substr(n.body, 1, 200) = agent_notifications.body
    AND agent_notifications.title = n.author || ' 在内部备注里提到了你'
    AND instr(',' || n.mentions || ',',
      ',' || agent_notifications.agent_name || ',') > 0
)
WHERE type = 'mention' AND note_id IS NULL
  AND (
    SELECT COUNT(*) FROM internal_notes n
    WHERE n.conversation_id = agent_notifications.conversation_id
      AND substr(n.body, 1, 200) = agent_notifications.body
      AND agent_notifications.title = n.author || ' 在内部备注里提到了你'
      AND instr(',' || n.mentions || ',',
        ',' || agent_notifications.agent_name || ',') > 0
  ) = 1;
