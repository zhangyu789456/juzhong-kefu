-- v1.9.0：统计预聚合 + 全文检索索引。
--
-- 统计口径与 v1.8.0 stats/mySummary 完全一致（按对话/工单创建时间归期、
-- 状态/坐席/负责人为当前值、演示数据不计、普通客服只看自己），只是把
-- 「每次全表拉取到内存聚合」换成写入时增量维护的预聚合表：
-- - 时间桶为 15 分钟（bucket = created_at 向下取整到 900000ms）。查看者
--   时区的偏移都是 15 分钟的整数倍（现代时区），所以任意时区的「今日/
--   近7天」边界都与桶边界对齐，预聚合不锁死服务器时区。
-- - 维护靠 SQLite 触发器：任何写路径（业务动作、演示数据、导入、以后
--   新增的代码）都不会漏，不依赖每个动作自觉更新汇总表。
-- - stats_*_facts 是每实体一行的辅助事实（消息数/首次响应/会员标记等），
--   供状态/坐席变更时把整份贡献从旧维度搬到新维度，以及会员/通话/
--   SLA 逾期等时间相关指标的索引查询；主指标读 stats_*_agg。
-- 全文检索：FTS5 + 自研中文二元分词（分词在 JS 层，见 actions.ts 的
-- tokenizeForSearch）。trigram 分词要求关键词至少 3 字，「退款」这类
-- 2 字中文词查不到，故不用；unicode61 整句中文是一个 token 也查不到。
-- 触发器只把变更登记进 search_dirty 队列，JS 层分词后写入 search_fts
-- （搜索时先排空队列、运行器后台定期排空，历史数据回填同理）。
CREATE TABLE IF NOT EXISTS stats_conv_facts (
  conv_id INTEGER PRIMARY KEY,
  bucket INTEGER NOT NULL,
  assignee TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  satisfaction INTEGER,
  handoff_base INTEGER NOT NULL DEFAULT 0,
  agent_replied INTEGER NOT NULL DEFAULT 0,
  msg_count INTEGER NOT NULL DEFAULT 0,
  first_visitor_at INTEGER,
  first_reply_at INTEGER,
  first_response_ms INTEGER,
  visitor_name TEXT NOT NULL DEFAULT '',
  has_member_id INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stats_conv_facts_bucket_idx ON stats_conv_facts (bucket);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stats_conv_facts_visitor_idx ON stats_conv_facts (visitor_name);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stats_conv_agg (
  bucket INTEGER NOT NULL,
  assignee TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  conv_count INTEGER NOT NULL DEFAULT 0,
  msg_count INTEGER NOT NULL DEFAULT 0,
  handoff_count INTEGER NOT NULL DEFAULT 0,
  satisfaction_sum INTEGER NOT NULL DEFAULT 0,
  satisfaction_count INTEGER NOT NULL DEFAULT 0,
  first_resp_sum_ms INTEGER NOT NULL DEFAULT 0,
  first_resp_count INTEGER NOT NULL DEFAULT 0,
  member_id_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, assignee, channel, status, is_demo)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stats_visitor_agg (
  visitor_name TEXT NOT NULL,
  assignee TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  conv_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (visitor_name, assignee, is_demo)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stats_ticket_facts (
  ticket_id INTEGER PRIMARY KEY,
  bucket INTEGER NOT NULL,
  owner TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  sla_resolved INTEGER NOT NULL DEFAULT 0,
  sla_ontime INTEGER NOT NULL DEFAULT 0,
  overdue_deadline INTEGER
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stats_ticket_facts_bucket_idx ON stats_ticket_facts (bucket);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stats_ticket_agg (
  bucket INTEGER NOT NULL,
  owner TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  ticket_count INTEGER NOT NULL DEFAULT 0,
  sla_resolved_count INTEGER NOT NULL DEFAULT 0,
  sla_ontime_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, owner, status, is_demo)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stats_call_facts (
  call_id INTEGER PRIMARY KEY,
  bucket INTEGER NOT NULL,
  conversation_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stats_call_facts_bucket_idx ON stats_call_facts (bucket);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stats_call_facts_conv_idx ON stats_call_facts (conversation_id);
--> statement-breakpoint
-- 今日接待去重表：bucket 为消息时间的 15 分钟桶；agent_name='' 表示客服
-- 消息（归属按查询时对话当前接待人，与旧口径一致），非空为「客服 X 已接入」
-- 系统记录里的人名。主键保证同桶同对话同人只记一行。
CREATE TABLE IF NOT EXISTS stats_handled (
  bucket INTEGER NOT NULL,
  conversation_id INTEGER NOT NULL,
  agent_name TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, conversation_id, agent_name)
);
--> statement-breakpoint
CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(
  kind UNINDEXED, ref_id UNINDEXED, conversation_id UNINDEXED,
  title, body, tokenize = 'unicode61 remove_diacritics 2'
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS search_dirty (
  kind TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  PRIMARY KEY (kind, ref_id)
);
--> statement-breakpoint
-- ---- 历史回填（幂等：facts 用 OR IGNORE，agg 仅在空表时回填）----
INSERT OR IGNORE INTO stats_conv_facts
  (conv_id, bucket, assignee, channel, status, is_demo, satisfaction,
   handoff_base, agent_replied, msg_count, first_visitor_at, first_reply_at,
   first_response_ms, visitor_name, has_member_id)
WITH base AS (
  SELECT c.*,
    (SELECT MIN(m.id) FROM messages m
      WHERE m.conversation_id = c.id AND m.sender = 'visitor') AS fv_id
  FROM conversations c
)
SELECT b.id, (b.created_at / 900000) * 900000, b.assignee, b.channel,
  b.status, b.is_demo, b.satisfaction,
  (b.handoff_at IS NOT NULL OR b.handoff_reason <> '' OR b.assignee <> ''),
  EXISTS (SELECT 1 FROM messages m
    WHERE m.conversation_id = b.id AND m.sender = 'agent'),
  (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = b.id),
  fv.created_at, fr.created_at,
  CASE WHEN fv.created_at IS NOT NULL AND fr.created_at IS NOT NULL
        AND fr.created_at >= fv.created_at
       THEN fr.created_at - fv.created_at END,
  b.visitor_name, (b.member_id <> '')
FROM base b
LEFT JOIN messages fv ON fv.id = b.fv_id
LEFT JOIN messages fr ON fr.id = (
  SELECT MIN(m.id) FROM messages m
  WHERE m.conversation_id = b.id AND m.sender IN ('ai', 'agent')
    AND b.fv_id IS NOT NULL AND m.id > b.fv_id
);
--> statement-breakpoint
INSERT INTO stats_conv_agg
  (bucket, assignee, channel, status, is_demo, conv_count, msg_count,
   handoff_count, satisfaction_sum, satisfaction_count,
   first_resp_sum_ms, first_resp_count, member_id_count)
SELECT bucket, assignee, channel, status, is_demo, COUNT(*), SUM(msg_count),
  SUM(handoff_base OR agent_replied), SUM(COALESCE(satisfaction, 0)),
  SUM(satisfaction IS NOT NULL), SUM(COALESCE(first_response_ms, 0)),
  SUM(first_response_ms IS NOT NULL), SUM(has_member_id)
FROM stats_conv_facts
WHERE NOT EXISTS (SELECT 1 FROM stats_conv_agg)
GROUP BY bucket, assignee, channel, status, is_demo;
--> statement-breakpoint
INSERT INTO stats_visitor_agg (visitor_name, assignee, is_demo, conv_count)
SELECT visitor_name, assignee, is_demo, COUNT(*) FROM stats_conv_facts
WHERE NOT EXISTS (SELECT 1 FROM stats_visitor_agg)
GROUP BY visitor_name, assignee, is_demo;
--> statement-breakpoint
INSERT OR IGNORE INTO stats_ticket_facts
  (ticket_id, bucket, owner, status, is_demo, sla_resolved, sla_ontime, overdue_deadline)
SELECT id, (created_at / 900000) * 900000, owner, status, is_demo,
  (status IN ('已解决', '已关闭') AND sla_resolve_due_at IS NOT NULL),
  (status IN ('已解决', '已关闭') AND sla_resolve_due_at IS NOT NULL
    AND updated_at <= sla_resolve_due_at),
  CASE WHEN status IN ('已解决', '已关闭') THEN NULL
       WHEN (CASE WHEN sla_first_response_at IS NULL THEN sla_first_response_due_at END) IS NULL
         THEN sla_resolve_due_at
       WHEN sla_resolve_due_at IS NULL
         THEN (CASE WHEN sla_first_response_at IS NULL THEN sla_first_response_due_at END)
       ELSE MIN((CASE WHEN sla_first_response_at IS NULL THEN sla_first_response_due_at END),
                sla_resolve_due_at)
  END
FROM tickets;
--> statement-breakpoint
INSERT INTO stats_ticket_agg
  (bucket, owner, status, is_demo, ticket_count, sla_resolved_count, sla_ontime_count)
SELECT bucket, owner, status, is_demo, COUNT(*), SUM(sla_resolved), SUM(sla_ontime)
FROM stats_ticket_facts
WHERE NOT EXISTS (SELECT 1 FROM stats_ticket_agg)
GROUP BY bucket, owner, status, is_demo;
--> statement-breakpoint
INSERT OR IGNORE INTO stats_call_facts (call_id, bucket, conversation_id, status)
SELECT id, (created_at / 900000) * 900000, conversation_id, status FROM call_sessions;
--> statement-breakpoint
INSERT OR IGNORE INTO stats_handled (bucket, conversation_id, agent_name, is_demo)
SELECT (m.created_at / 900000) * 900000, m.conversation_id,
  CASE WHEN m.sender = 'agent' THEN ''
       ELSE substr(m.body, 4, length(m.body) - 7) END,
  c.is_demo
FROM messages m JOIN conversations c ON c.id = m.conversation_id
WHERE m.sender = 'agent'
   OR (m.sender = 'system' AND m.body LIKE '客服 % 已接入' AND length(m.body) > 7);
--> statement-breakpoint
INSERT OR IGNORE INTO search_dirty (kind, ref_id) SELECT 'message', id FROM messages;
--> statement-breakpoint
INSERT OR IGNORE INTO search_dirty (kind, ref_id) SELECT 'ticket', id FROM tickets;
--> statement-breakpoint
INSERT OR IGNORE INTO search_dirty (kind, ref_id) SELECT 'knowledge', id FROM knowledge;
--> statement-breakpoint
-- ---- 增量维护触发器：对话 ----
DROP TRIGGER IF EXISTS stats_conv_insert;
--> statement-breakpoint
CREATE TRIGGER stats_conv_insert AFTER INSERT ON conversations BEGIN
  INSERT OR REPLACE INTO stats_conv_facts
    (conv_id, bucket, assignee, channel, status, is_demo, satisfaction,
     handoff_base, agent_replied, msg_count, visitor_name, has_member_id)
  VALUES (NEW.id, (NEW.created_at / 900000) * 900000, NEW.assignee, NEW.channel,
    NEW.status, NEW.is_demo, NEW.satisfaction,
    (NEW.handoff_at IS NOT NULL OR NEW.handoff_reason <> '' OR NEW.assignee <> ''),
    0, 0, NEW.visitor_name, (NEW.member_id <> ''));
  INSERT INTO stats_conv_agg
    (bucket, assignee, channel, status, is_demo, conv_count, msg_count,
     handoff_count, satisfaction_sum, satisfaction_count,
     first_resp_sum_ms, first_resp_count, member_id_count)
  VALUES ((NEW.created_at / 900000) * 900000, NEW.assignee, NEW.channel,
    NEW.status, NEW.is_demo, 1, 0,
    (NEW.handoff_at IS NOT NULL OR NEW.handoff_reason <> '' OR NEW.assignee <> ''),
    COALESCE(NEW.satisfaction, 0), (NEW.satisfaction IS NOT NULL), 0, 0,
    (NEW.member_id <> ''))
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
  VALUES (NEW.visitor_name, NEW.assignee, NEW.is_demo, 1)
  ON CONFLICT (visitor_name, assignee, is_demo) DO UPDATE SET
    conv_count = conv_count + 1;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_conv_update;
--> statement-breakpoint
CREATE TRIGGER stats_conv_update
AFTER UPDATE OF created_at, assignee, channel, status, is_demo, satisfaction,
  handoff_at, handoff_reason, visitor_name, member_id ON conversations
WHEN OLD.created_at IS NOT NEW.created_at OR OLD.assignee IS NOT NEW.assignee
  OR OLD.channel IS NOT NEW.channel OR OLD.status IS NOT NEW.status
  OR OLD.is_demo IS NOT NEW.is_demo OR OLD.satisfaction IS NOT NEW.satisfaction
  OR OLD.handoff_at IS NOT NEW.handoff_at OR OLD.handoff_reason IS NOT NEW.handoff_reason
  OR OLD.visitor_name IS NOT NEW.visitor_name OR OLD.member_id IS NOT NEW.member_id
BEGIN
  -- 旧维度整份贡献搬出（含已累计的消息数/首次响应）
  INSERT INTO stats_conv_agg
    (bucket, assignee, channel, status, is_demo, conv_count, msg_count,
     handoff_count, satisfaction_sum, satisfaction_count,
     first_resp_sum_ms, first_resp_count, member_id_count)
  SELECT bucket, assignee, channel, status, is_demo, -1, -msg_count,
    -(handoff_base OR agent_replied), -COALESCE(satisfaction, 0),
    -(satisfaction IS NOT NULL), -COALESCE(first_response_ms, 0),
    -(first_response_ms IS NOT NULL), -has_member_id
  FROM stats_conv_facts WHERE conv_id = NEW.id
  ON CONFLICT (bucket, assignee, channel, status, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count,
    msg_count = msg_count + excluded.msg_count,
    handoff_count = handoff_count + excluded.handoff_count,
    satisfaction_sum = satisfaction_sum + excluded.satisfaction_sum,
    satisfaction_count = satisfaction_count + excluded.satisfaction_count,
    first_resp_sum_ms = first_resp_sum_ms + excluded.first_resp_sum_ms,
    first_resp_count = first_resp_count + excluded.first_resp_count,
    member_id_count = member_id_count + excluded.member_id_count;
  -- 新维度整份贡献搬入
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
  FROM stats_conv_facts f WHERE f.conv_id = NEW.id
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
  WHERE OLD.visitor_name IS NOT NEW.visitor_name
     OR OLD.assignee IS NOT NEW.assignee OR OLD.is_demo IS NOT NEW.is_demo
  ON CONFLICT (visitor_name, assignee, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count;
  INSERT INTO stats_visitor_agg (visitor_name, assignee, is_demo, conv_count)
  SELECT NEW.visitor_name, NEW.assignee, NEW.is_demo, 1
  WHERE OLD.visitor_name IS NOT NEW.visitor_name
     OR OLD.assignee IS NOT NEW.assignee OR OLD.is_demo IS NOT NEW.is_demo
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
    visitor_name = NEW.visitor_name, has_member_id = (NEW.member_id <> '')
  WHERE conv_id = NEW.id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_conv_delete;
--> statement-breakpoint
CREATE TRIGGER stats_conv_delete AFTER DELETE ON conversations BEGIN
  INSERT INTO stats_conv_agg
    (bucket, assignee, channel, status, is_demo, conv_count, msg_count,
     handoff_count, satisfaction_sum, satisfaction_count,
     first_resp_sum_ms, first_resp_count, member_id_count)
  SELECT bucket, assignee, channel, status, is_demo, -1, -msg_count,
    -(handoff_base OR agent_replied), -COALESCE(satisfaction, 0),
    -(satisfaction IS NOT NULL), -COALESCE(first_response_ms, 0),
    -(first_response_ms IS NOT NULL), -has_member_id
  FROM stats_conv_facts WHERE conv_id = OLD.id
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
  VALUES (OLD.visitor_name, OLD.assignee, OLD.is_demo, -1)
  ON CONFLICT (visitor_name, assignee, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count;
  DELETE FROM stats_handled WHERE conversation_id = OLD.id;
  DELETE FROM stats_call_facts WHERE conversation_id = OLD.id;
  INSERT OR IGNORE INTO search_dirty (kind, ref_id)
    SELECT 'message', id FROM messages WHERE conversation_id = OLD.id;
  DELETE FROM stats_conv_facts WHERE conv_id = OLD.id;
END;
--> statement-breakpoint
-- ---- 增量维护触发器：消息（消息量/首次响应/转人工/今日接待/搜索队列）----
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
  FROM stats_conv_facts f WHERE f.conv_id = NEW.conversation_id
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
  WHERE conv_id = NEW.conversation_id;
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
DROP TRIGGER IF EXISTS stats_msg_delete;
--> statement-breakpoint
CREATE TRIGGER stats_msg_delete AFTER DELETE ON messages BEGIN
  INSERT INTO stats_conv_agg
    (bucket, assignee, channel, status, is_demo, conv_count, msg_count,
     handoff_count, satisfaction_sum, satisfaction_count,
     first_resp_sum_ms, first_resp_count, member_id_count)
  SELECT bucket, assignee, channel, status, is_demo, 0, -1, 0, 0, 0, 0, 0, 0
  FROM stats_conv_facts WHERE conv_id = OLD.conversation_id
  ON CONFLICT (bucket, assignee, channel, status, is_demo) DO UPDATE SET
    msg_count = msg_count + excluded.msg_count;
  UPDATE stats_conv_facts SET msg_count = msg_count - 1
  WHERE conv_id = OLD.conversation_id;
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('message', OLD.id);
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS search_msg_update;
--> statement-breakpoint
CREATE TRIGGER search_msg_update AFTER UPDATE OF body, sender, conversation_id
ON messages BEGIN
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('message', NEW.id);
END;
--> statement-breakpoint
-- ---- 增量维护触发器：工单 ----
DROP TRIGGER IF EXISTS stats_ticket_insert;
--> statement-breakpoint
CREATE TRIGGER stats_ticket_insert AFTER INSERT ON tickets BEGIN
  INSERT OR REPLACE INTO stats_ticket_facts
    (ticket_id, bucket, owner, status, is_demo, sla_resolved, sla_ontime, overdue_deadline)
  VALUES (NEW.id, (NEW.created_at / 900000) * 900000, NEW.owner, NEW.status, NEW.is_demo,
    (NEW.status IN ('已解决', '已关闭') AND NEW.sla_resolve_due_at IS NOT NULL),
    (NEW.status IN ('已解决', '已关闭') AND NEW.sla_resolve_due_at IS NOT NULL
      AND NEW.updated_at <= NEW.sla_resolve_due_at),
    CASE WHEN NEW.status IN ('已解决', '已关闭') THEN NULL
         WHEN (CASE WHEN NEW.sla_first_response_at IS NULL THEN NEW.sla_first_response_due_at END) IS NULL
           THEN NEW.sla_resolve_due_at
         WHEN NEW.sla_resolve_due_at IS NULL
           THEN (CASE WHEN NEW.sla_first_response_at IS NULL THEN NEW.sla_first_response_due_at END)
         ELSE MIN((CASE WHEN NEW.sla_first_response_at IS NULL THEN NEW.sla_first_response_due_at END),
                  NEW.sla_resolve_due_at)
    END);
  INSERT INTO stats_ticket_agg
    (bucket, owner, status, is_demo, ticket_count, sla_resolved_count, sla_ontime_count)
  SELECT bucket, owner, status, is_demo, 1, sla_resolved, sla_ontime
  FROM stats_ticket_facts WHERE ticket_id = NEW.id
  ON CONFLICT (bucket, owner, status, is_demo) DO UPDATE SET
    ticket_count = ticket_count + excluded.ticket_count,
    sla_resolved_count = sla_resolved_count + excluded.sla_resolved_count,
    sla_ontime_count = sla_ontime_count + excluded.sla_ontime_count;
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('ticket', NEW.id);
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_ticket_update;
--> statement-breakpoint
CREATE TRIGGER stats_ticket_update
AFTER UPDATE OF created_at, owner, status, is_demo, sla_resolve_due_at,
  sla_first_response_at, sla_first_response_due_at, updated_at ON tickets
WHEN OLD.created_at IS NOT NEW.created_at OR OLD.owner IS NOT NEW.owner
  OR OLD.status IS NOT NEW.status OR OLD.is_demo IS NOT NEW.is_demo
  OR OLD.sla_resolve_due_at IS NOT NEW.sla_resolve_due_at
  OR OLD.sla_first_response_at IS NOT NEW.sla_first_response_at
  OR OLD.sla_first_response_due_at IS NOT NEW.sla_first_response_due_at
  OR OLD.updated_at IS NOT NEW.updated_at
BEGIN
  INSERT INTO stats_ticket_agg
    (bucket, owner, status, is_demo, ticket_count, sla_resolved_count, sla_ontime_count)
  SELECT bucket, owner, status, is_demo, -1, -sla_resolved, -sla_ontime
  FROM stats_ticket_facts WHERE ticket_id = NEW.id
  ON CONFLICT (bucket, owner, status, is_demo) DO UPDATE SET
    ticket_count = ticket_count + excluded.ticket_count,
    sla_resolved_count = sla_resolved_count + excluded.sla_resolved_count,
    sla_ontime_count = sla_ontime_count + excluded.sla_ontime_count;
  UPDATE stats_ticket_facts SET
    bucket = (NEW.created_at / 900000) * 900000, owner = NEW.owner,
    status = NEW.status, is_demo = NEW.is_demo,
    sla_resolved = (NEW.status IN ('已解决', '已关闭')
      AND NEW.sla_resolve_due_at IS NOT NULL),
    sla_ontime = (NEW.status IN ('已解决', '已关闭')
      AND NEW.sla_resolve_due_at IS NOT NULL
      AND NEW.updated_at <= NEW.sla_resolve_due_at),
    overdue_deadline = CASE WHEN NEW.status IN ('已解决', '已关闭') THEN NULL
         WHEN (CASE WHEN NEW.sla_first_response_at IS NULL THEN NEW.sla_first_response_due_at END) IS NULL
           THEN NEW.sla_resolve_due_at
         WHEN NEW.sla_resolve_due_at IS NULL
           THEN (CASE WHEN NEW.sla_first_response_at IS NULL THEN NEW.sla_first_response_due_at END)
         ELSE MIN((CASE WHEN NEW.sla_first_response_at IS NULL THEN NEW.sla_first_response_due_at END),
                  NEW.sla_resolve_due_at)
    END
  WHERE ticket_id = NEW.id;
  INSERT INTO stats_ticket_agg
    (bucket, owner, status, is_demo, ticket_count, sla_resolved_count, sla_ontime_count)
  SELECT bucket, owner, status, is_demo, 1, sla_resolved, sla_ontime
  FROM stats_ticket_facts WHERE ticket_id = NEW.id
  ON CONFLICT (bucket, owner, status, is_demo) DO UPDATE SET
    ticket_count = ticket_count + excluded.ticket_count,
    sla_resolved_count = sla_resolved_count + excluded.sla_resolved_count,
    sla_ontime_count = sla_ontime_count + excluded.sla_ontime_count;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_ticket_delete;
--> statement-breakpoint
CREATE TRIGGER stats_ticket_delete AFTER DELETE ON tickets BEGIN
  INSERT INTO stats_ticket_agg
    (bucket, owner, status, is_demo, ticket_count, sla_resolved_count, sla_ontime_count)
  SELECT bucket, owner, status, is_demo, -1, -sla_resolved, -sla_ontime
  FROM stats_ticket_facts WHERE ticket_id = OLD.id
  ON CONFLICT (bucket, owner, status, is_demo) DO UPDATE SET
    ticket_count = ticket_count + excluded.ticket_count,
    sla_resolved_count = sla_resolved_count + excluded.sla_resolved_count,
    sla_ontime_count = sla_ontime_count + excluded.sla_ontime_count;
  DELETE FROM stats_ticket_facts WHERE ticket_id = OLD.id;
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('ticket', OLD.id);
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS search_ticket_update;
--> statement-breakpoint
CREATE TRIGGER search_ticket_update AFTER UPDATE OF title, description, contact, owner
ON tickets BEGIN
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('ticket', NEW.id);
END;
--> statement-breakpoint
-- ---- 增量维护触发器：通话 / 知识库 ----
DROP TRIGGER IF EXISTS stats_call_insert;
--> statement-breakpoint
CREATE TRIGGER stats_call_insert AFTER INSERT ON call_sessions BEGIN
  INSERT OR REPLACE INTO stats_call_facts (call_id, bucket, conversation_id, status)
  VALUES (NEW.id, (NEW.created_at / 900000) * 900000, NEW.conversation_id, NEW.status);
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_call_update;
--> statement-breakpoint
CREATE TRIGGER stats_call_update
AFTER UPDATE OF created_at, conversation_id, status ON call_sessions BEGIN
  UPDATE stats_call_facts SET bucket = (NEW.created_at / 900000) * 900000,
    conversation_id = NEW.conversation_id, status = NEW.status
  WHERE call_id = NEW.id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_call_delete;
--> statement-breakpoint
CREATE TRIGGER stats_call_delete AFTER DELETE ON call_sessions BEGIN
  DELETE FROM stats_call_facts WHERE call_id = OLD.id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS search_knowledge_insert;
--> statement-breakpoint
CREATE TRIGGER search_knowledge_insert AFTER INSERT ON knowledge BEGIN
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('knowledge', NEW.id);
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS search_knowledge_update;
--> statement-breakpoint
CREATE TRIGGER search_knowledge_update AFTER UPDATE OF question, answer, category
ON knowledge BEGIN
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('knowledge', NEW.id);
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS search_knowledge_delete;
--> statement-breakpoint
CREATE TRIGGER search_knowledge_delete AFTER DELETE ON knowledge BEGIN
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('knowledge', OLD.id);
END;
