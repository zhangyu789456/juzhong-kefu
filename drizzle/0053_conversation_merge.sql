-- v4.3.2 重复会话合并：同一客户多开会话（换设备/重复点
-- 咨询/多渠道）此前没有任何合并入口——历史割裂在两条
-- 会话里、两位客服可能同时回复同一客户、列表与统计
-- 双份计数。本迁移给 conversations 加 merged_into_id/
-- merged_at/merged_by：被合并会话行保留作审计痕迹与
-- 访客侧合并提示，状态恒 closed、不进列表/计数/统计/
-- 导出、不可重开；消息/备注/工单/关注/提醒迁入保留
-- 会话（mergeConversations 同步事务）。
-- 统计口径同步：stats_conv_facts 加 is_merged，合并时
-- stats_conv_update 触发器把被合并会话整份贡献搬出
-- 预聚合且不再搬入（消息数由合并动作先迁到保留会话
-- 的 facts/agg，见 actions.ts），stats_visitor_agg 同
-- 步 -1；合并后误入被合并会话的消息不进统计
-- （stats_msg_insert 认 is_merged 跳过聚合，搜索队列
-- 与今日接待登记不变）。
ALTER TABLE conversations ADD COLUMN merged_into_id INTEGER;
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN merged_at INTEGER;
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN merged_by TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS conversations_merged_into_idx
  ON conversations (merged_into_id);
--> statement-breakpoint
ALTER TABLE stats_conv_facts ADD COLUMN is_merged INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE stats_conv_facts SET is_merged = 1
  WHERE conv_id IN (SELECT id FROM conversations
    WHERE merged_into_id IS NOT NULL);
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_conv_update;
--> statement-breakpoint
CREATE TRIGGER stats_conv_update
AFTER UPDATE OF created_at, assignee, channel, status, is_demo, satisfaction,
  handoff_at, handoff_reason, visitor_name, member_id, merged_into_id
  ON conversations
WHEN OLD.created_at IS NOT NEW.created_at OR OLD.assignee IS NOT NEW.assignee
  OR OLD.channel IS NOT NEW.channel OR OLD.status IS NOT NEW.status
  OR OLD.is_demo IS NOT NEW.is_demo OR OLD.satisfaction IS NOT NEW.satisfaction
  OR OLD.handoff_at IS NOT NEW.handoff_at OR OLD.handoff_reason IS NOT NEW.handoff_reason
  OR OLD.visitor_name IS NOT NEW.visitor_name OR OLD.member_id IS NOT NEW.member_id
  OR OLD.merged_into_id IS NOT NEW.merged_into_id
BEGIN
  -- 旧维度整份贡献搬出（含已累计的消息数/首次响应）；
  -- 已合并会话的贡献早已搬出，后续更新不再重复搬出
  INSERT INTO stats_conv_agg
    (bucket, assignee, channel, status, is_demo, conv_count, msg_count,
     handoff_count, satisfaction_sum, satisfaction_count,
     first_resp_sum_ms, first_resp_count, member_id_count)
  SELECT bucket, assignee, channel, status, is_demo, -1, -msg_count,
    -(handoff_base OR agent_replied), -COALESCE(satisfaction, 0),
    -(satisfaction IS NOT NULL), -COALESCE(first_response_ms, 0),
    -(first_response_ms IS NOT NULL), -has_member_id
  FROM stats_conv_facts WHERE conv_id = NEW.id AND is_merged = 0
  ON CONFLICT (bucket, assignee, channel, status, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count,
    msg_count = msg_count + excluded.msg_count,
    handoff_count = handoff_count + excluded.handoff_count,
    satisfaction_sum = satisfaction_sum + excluded.satisfaction_sum,
    satisfaction_count = satisfaction_count + excluded.satisfaction_count,
    first_resp_sum_ms = first_resp_sum_ms + excluded.first_resp_sum_ms,
    first_resp_count = first_resp_count + excluded.first_resp_count,
    member_id_count = member_id_count + excluded.member_id_count;
  -- 新维度整份贡献搬入（被合并会话不再搬入，统计只认保留会话）
  INSERT INTO stats_conv_agg
    (bucket, assignee, channel, status, is_demo, conv_count, msg_count,
     handoff_count, satisfaction_sum, satisfaction_count,
     first_resp_sum_ms, first_resp_count, member_id_count)
  SELECT (NEW.created_at / 900000) * 900000, NEW.assignee, NEW.channel,
    NEW.status, NEW.is_demo, 1, f.msg_count,
    ((NEW.handoff_at IS NOT NULL OR NEW.handoff_reason <> '' OR NEW.assignee <> '')
      OR f.agent_replied),
    COALESCE(NEW.satisfaction, 0), (NEW.satisfaction IS NOT NULL),
    COALESCE(f.first_response_ms, 0), (f.first_response_ms IS NOT NULL),
    (NEW.member_id <> '')
  FROM stats_conv_facts f
  WHERE f.conv_id = NEW.id AND f.is_merged = 0
    AND NEW.merged_into_id IS NULL
  ON CONFLICT (bucket, assignee, channel, status, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count,
    msg_count = msg_count + excluded.msg_count,
    handoff_count = handoff_count + excluded.handoff_count,
    satisfaction_sum = satisfaction_sum + excluded.satisfaction_sum,
    satisfaction_count = satisfaction_count + excluded.satisfaction_count,
    first_resp_sum_ms = first_resp_sum_ms + excluded.first_resp_sum_ms,
    first_resp_count = first_resp_count + excluded.first_resp_count,
    member_id_count = member_id_count + excluded.member_id_count;
  -- 访客聚合：合并时旧维度 -1 且不再 +1；其余更新同原口径
  INSERT INTO stats_visitor_agg (visitor_name, assignee, is_demo, conv_count)
  SELECT OLD.visitor_name, OLD.assignee, OLD.is_demo, -1
  WHERE (OLD.visitor_name IS NOT NEW.visitor_name
     OR OLD.assignee IS NOT NEW.assignee OR OLD.is_demo IS NOT NEW.is_demo
     OR (OLD.merged_into_id IS NULL AND NEW.merged_into_id IS NOT NULL))
    AND OLD.merged_into_id IS NULL
  ON CONFLICT (visitor_name, assignee, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count;
  INSERT INTO stats_visitor_agg (visitor_name, assignee, is_demo, conv_count)
  SELECT NEW.visitor_name, NEW.assignee, NEW.is_demo, 1
  WHERE (OLD.visitor_name IS NOT NEW.visitor_name
     OR OLD.assignee IS NOT NEW.assignee OR OLD.is_demo IS NOT NEW.is_demo)
    AND NEW.merged_into_id IS NULL
  ON CONFLICT (visitor_name, assignee, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count;
  UPDATE stats_handled SET is_demo = NEW.is_demo
  WHERE conversation_id = NEW.id AND is_demo IS NOT NEW.is_demo;
  UPDATE stats_conv_facts SET
    bucket = (NEW.created_at / 900000) * 900000, assignee = NEW.assignee,
    channel = NEW.channel, status = NEW.status, is_demo = NEW.is_demo,
    satisfaction = NEW.satisfaction,
    handoff_base = (NEW.handoff_at IS NOT NULL OR NEW.handoff_reason <> ''
      OR NEW.assignee <> ''),
    visitor_name = NEW.visitor_name, has_member_id = (NEW.member_id <> ''),
    is_merged = (NEW.merged_into_id IS NOT NULL)
  WHERE conv_id = NEW.id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_msg_insert;
--> statement-breakpoint
CREATE TRIGGER stats_msg_insert AFTER INSERT ON messages BEGIN
  INSERT INTO stats_conv_agg
    (bucket, assignee, channel, status, is_demo, conv_count, msg_count,
     handoff_count, satisfaction_sum, satisfaction_count,
     first_resp_sum_ms, first_resp_count, member_id_count)
  SELECT f.bucket, f.assignee, f.channel, f.status, f.is_demo, 0, 1,
    CASE WHEN NEW.sender = 'agent' AND f.agent_replied = 0 AND f.handoff_base = 0
         THEN 1 ELSE 0 END,
    0, 0,
    CASE WHEN NEW.sender IN ('ai', 'agent') AND f.first_visitor_at IS NOT NULL
          AND f.first_reply_at IS NULL AND NEW.created_at >= f.first_visitor_at
         THEN NEW.created_at - f.first_visitor_at ELSE 0 END,
    CASE WHEN NEW.sender IN ('ai', 'agent') AND f.first_visitor_at IS NOT NULL
          AND f.first_reply_at IS NULL AND NEW.created_at >= f.first_visitor_at
         THEN 1 ELSE 0 END,
    0
  FROM stats_conv_facts f
  WHERE f.conv_id = NEW.conversation_id AND f.is_merged = 0
  ON CONFLICT (bucket, assignee, channel, status, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count,
    msg_count = msg_count + excluded.msg_count,
    handoff_count = handoff_count + excluded.handoff_count,
    satisfaction_sum = satisfaction_sum + excluded.satisfaction_sum,
    satisfaction_count = satisfaction_count + excluded.satisfaction_count,
    first_resp_sum_ms = first_resp_sum_ms + excluded.first_resp_sum_ms,
    first_resp_count = first_resp_count + excluded.first_resp_count,
    member_id_count = member_id_count + excluded.member_id_count;
  UPDATE stats_conv_facts SET
    msg_count = msg_count + 1,
    first_visitor_at = CASE WHEN NEW.sender = 'visitor' AND first_visitor_at IS NULL
                            THEN NEW.created_at ELSE first_visitor_at END,
    first_reply_at = CASE WHEN NEW.sender IN ('ai', 'agent')
                           AND first_visitor_at IS NOT NULL AND first_reply_at IS NULL
                          THEN NEW.created_at ELSE first_reply_at END,
    first_response_ms = CASE WHEN NEW.sender IN ('ai', 'agent')
                              AND first_visitor_at IS NOT NULL AND first_reply_at IS NULL
                              AND NEW.created_at >= first_visitor_at
                             THEN NEW.created_at - first_visitor_at
                             ELSE first_response_ms END,
    agent_replied = (agent_replied OR NEW.sender = 'agent')
  WHERE conv_id = NEW.conversation_id AND is_merged = 0;
  INSERT OR IGNORE INTO stats_handled (bucket, conversation_id, agent_name, is_demo)
  SELECT (NEW.created_at / 900000) * 900000, NEW.conversation_id,
    CASE WHEN NEW.sender = 'agent' THEN ''
         ELSE substr(NEW.body, 4, length(NEW.body) - 7) END,
    c.is_demo
  FROM conversations c
  WHERE c.id = NEW.conversation_id
    AND (NEW.sender = 'agent'
      OR (NEW.sender = 'system' AND NEW.body LIKE '客服 % 已接入'
          AND length(NEW.body) > 7));
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('message', NEW.id);
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_conv_delete;
--> statement-breakpoint
CREATE TRIGGER stats_conv_delete AFTER DELETE ON conversations BEGIN
  -- 已合并会话贡献合并时已搬出，保留清理整删时不再重复搬出
  INSERT INTO stats_conv_agg
    (bucket, assignee, channel, status, is_demo, conv_count, msg_count,
     handoff_count, satisfaction_sum, satisfaction_count,
     first_resp_sum_ms, first_resp_count, member_id_count)
  SELECT bucket, assignee, channel, status, is_demo, -1, -msg_count,
    -(handoff_base OR agent_replied), -COALESCE(satisfaction, 0),
    -(satisfaction IS NOT NULL), -COALESCE(first_response_ms, 0),
    -(first_response_ms IS NOT NULL), -has_member_id
  FROM stats_conv_facts WHERE conv_id = OLD.id AND is_merged = 0
  ON CONFLICT (bucket, assignee, channel, status, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count,
    msg_count = msg_count + excluded.msg_count,
    handoff_count = handoff_count + excluded.handoff_count,
    satisfaction_sum = satisfaction_sum + excluded.satisfaction_sum,
    satisfaction_count = satisfaction_count + excluded.satisfaction_count,
    first_resp_sum_ms = first_resp_sum_ms + excluded.first_resp_sum_ms,
    first_resp_count = first_resp_count + excluded.first_resp_count,
    member_id_count = member_id_count + excluded.member_id_count;
  INSERT INTO stats_visitor_agg (visitor_name, assignee, is_demo, conv_count)
  SELECT OLD.visitor_name, OLD.assignee, OLD.is_demo, -1
  WHERE OLD.merged_into_id IS NULL
  ON CONFLICT (visitor_name, assignee, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count;
  DELETE FROM stats_handled WHERE conversation_id = OLD.id;
  DELETE FROM stats_call_facts WHERE conversation_id = OLD.id;
  INSERT OR IGNORE INTO search_dirty (kind, ref_id)
    SELECT 'message', id FROM messages WHERE conversation_id = OLD.id;
  DELETE FROM stats_conv_facts WHERE conv_id = OLD.id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_msg_delete;
--> statement-breakpoint
CREATE TRIGGER stats_msg_delete AFTER DELETE ON messages BEGIN
  INSERT INTO stats_conv_agg
    (bucket, assignee, channel, status, is_demo, conv_count, msg_count,
     handoff_count, satisfaction_sum, satisfaction_count,
     first_resp_sum_ms, first_resp_count, member_id_count)
  SELECT bucket, assignee, channel, status, is_demo, 0, -1, 0, 0, 0, 0, 0, 0
  FROM stats_conv_facts
  WHERE conv_id = OLD.conversation_id AND is_merged = 0
  ON CONFLICT (bucket, assignee, channel, status, is_demo) DO UPDATE SET
    msg_count = msg_count + excluded.msg_count;
  UPDATE stats_conv_facts SET msg_count = msg_count - 1
  WHERE conv_id = OLD.conversation_id AND is_merged = 0;
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('message', OLD.id);
END;
