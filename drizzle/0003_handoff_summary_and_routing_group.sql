ALTER TABLE conversations ADD COLUMN routing_group TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN handoff_question TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN handoff_ai_answer TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN handoff_reason TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN handoff_at INTEGER;
--> statement-breakpoint
UPDATE conversations
SET routing_group = substr(note, 7)
WHERE note LIKE '指定技能组：%' AND instr(note, char(10)) = 0;
--> statement-breakpoint
UPDATE conversations
SET note = ''
WHERE note LIKE '指定技能组：%' AND instr(note, char(10)) = 0;
--> statement-breakpoint
UPDATE conversations
SET
  handoff_question = COALESCE((
    SELECT body FROM messages
    WHERE messages.conversation_id = conversations.id AND messages.sender = 'visitor'
    ORDER BY messages.id DESC LIMIT 1
  ), ''),
  handoff_ai_answer = COALESCE((
    SELECT body FROM messages
    WHERE messages.conversation_id = conversations.id AND messages.sender = 'ai'
      AND body NOT LIKE '%转接人工%' AND body NOT LIKE '%已转人工%'
      AND EXISTS (
        SELECT 1 FROM messages v
        WHERE v.conversation_id = conversations.id AND v.sender = 'visitor' AND v.id < messages.id
      )
    ORDER BY messages.id DESC LIMIT 1
  ), '未给出答案'),
  handoff_reason = '转人工（历史对话，未记录具体原因）',
  handoff_at = updated_at
WHERE status = 'waiting'
  AND EXISTS (
    SELECT 1 FROM messages
    WHERE messages.conversation_id = conversations.id AND messages.sender = 'visitor'
  );
