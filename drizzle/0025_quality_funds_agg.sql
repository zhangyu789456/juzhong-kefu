-- v2.0.0（服务端）：质检报表 / AI 洞察 / 资金汇总 / 演示计数预聚合。
-- 口径与 v1.9.0 逐项一致（最终分=复核分覆盖 AI 分、演示数据不计、
-- 客服/技能组为对话当前值、质检按 ai_quality.created_at 归期、资金按
-- 各实体 created_at 归期、敏感词命中为该会话全部日志条数），只是把
-- 「拉 2000/5000 行到内存聚合（超限静默截断）」换成触发器增量维护的
-- 预聚合表 + 历史回填。时间桶 15 分钟与 0023 一致；任意起止时间的
-- 边缘桶由 stats_*_facts 精确补算（见 actions.ts hybrid 查询），
-- 任意时区日期边界仍与桶边界对齐。
CREATE TABLE IF NOT EXISTS stats_quality_facts (
  conversation_id INTEGER PRIMARY KEY,
  quality_id INTEGER NOT NULL,
  bucket INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  assignee TEXT NOT NULL DEFAULT '',
  routing_group TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  review_status TEXT NOT NULL DEFAULT '',
  eff_score INTEGER,
  eff_resolved INTEGER,
  sentiment TEXT,
  sensitive_count INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stats_quality_facts_bucket_idx ON stats_quality_facts (bucket);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stats_quality_facts_created_idx ON stats_quality_facts (created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stats_quality_agg (
  bucket INTEGER NOT NULL,
  assignee TEXT NOT NULL DEFAULT '',
  routing_group TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  review_status TEXT NOT NULL DEFAULT '',
  total INTEGER NOT NULL DEFAULT 0,
  score_sum INTEGER NOT NULL DEFAULT 0,
  score_count INTEGER NOT NULL DEFAULT 0,
  score_sum_all INTEGER NOT NULL DEFAULT 0,
  score_count_all INTEGER NOT NULL DEFAULT 0,
  dist1 INTEGER NOT NULL DEFAULT 0, dist2 INTEGER NOT NULL DEFAULT 0,
  dist3 INTEGER NOT NULL DEFAULT 0, dist4 INTEGER NOT NULL DEFAULT 0,
  dist5 INTEGER NOT NULL DEFAULT 0,
  resolved_count INTEGER NOT NULL DEFAULT 0,
  resolved_total INTEGER NOT NULL DEFAULT 0,
  sensitive_hits INTEGER NOT NULL DEFAULT 0,
  sentiment_positive INTEGER NOT NULL DEFAULT 0,
  sentiment_neutral INTEGER NOT NULL DEFAULT 0,
  sentiment_negative INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, assignee, routing_group, is_demo, review_status)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stats_gap_agg (
  question TEXT NOT NULL,
  assignee TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  conv_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (question, assignee, is_demo)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stats_funds_facts (
  entity TEXT NOT NULL,
  ref_id INTEGER NOT NULL,
  bucket INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  dim1 TEXT NOT NULL DEFAULT '',
  dim2 TEXT NOT NULL DEFAULT '',
  dim3 TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (entity, ref_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stats_funds_facts_created_idx ON stats_funds_facts (created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stats_funds_agg (
  bucket INTEGER NOT NULL,
  entity TEXT NOT NULL,
  dim1 TEXT NOT NULL DEFAULT '',
  dim2 TEXT NOT NULL DEFAULT '',
  dim3 TEXT NOT NULL DEFAULT '',
  cnt INTEGER NOT NULL DEFAULT 0,
  amount_cents_sum INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, entity, dim1, dim2, dim3)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS stats_demo_agg (
  entity TEXT PRIMARY KEY,
  cnt INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS knowledge_hits_idx ON knowledge (hits DESC, id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_quality_created_idx ON ai_quality (created_at);
--> statement-breakpoint
INSERT OR IGNORE INTO stats_quality_facts
  (conversation_id, quality_id, bucket, created_at, assignee, routing_group,
   is_demo, review_status, eff_score, eff_resolved, sentiment, sensitive_count)
SELECT q.conversation_id, q.id, (q.created_at / 900000) * 900000, q.created_at,
  c.assignee, c.routing_group, c.is_demo, q.review_status,
  COALESCE(q.final_score, q.quality_score),
  COALESCE(q.final_resolved, q.resolved), q.sentiment,
  (SELECT COUNT(*) FROM sensitive_logs sl WHERE sl.conversation_id = q.conversation_id)
FROM ai_quality q JOIN conversations c ON c.id = q.conversation_id;
--> statement-breakpoint
INSERT INTO stats_quality_agg (bucket, assignee, routing_group, is_demo, review_status, total, score_sum, score_count, score_sum_all, score_count_all, dist1, dist2, dist3, dist4, dist5, resolved_count, resolved_total, sensitive_hits, sentiment_positive, sentiment_neutral, sentiment_negative)
SELECT bucket, assignee, routing_group, is_demo, review_status, COUNT(*),
  SUM(CASE WHEN eff_score BETWEEN 1 AND 5 THEN eff_score ELSE 0 END),
  SUM(COALESCE(eff_score BETWEEN 1 AND 5, 0)),
  SUM(COALESCE(eff_score, 0)), SUM(eff_score IS NOT NULL),
  SUM(COALESCE(eff_score = 1, 0)), SUM(COALESCE(eff_score = 2, 0)), SUM(COALESCE(eff_score = 3, 0)),
  SUM(COALESCE(eff_score = 4, 0)), SUM(COALESCE(eff_score = 5, 0)),
  SUM(COALESCE(eff_resolved = 1, 0)), SUM(eff_resolved IS NOT NULL), SUM(sensitive_count),
  SUM(COALESCE(sentiment = 'positive', 0)), SUM(COALESCE(sentiment = 'neutral', 0)), SUM(COALESCE(sentiment = 'negative', 0))
FROM stats_quality_facts
WHERE NOT EXISTS (SELECT 1 FROM stats_quality_agg)
GROUP BY bucket, assignee, routing_group, is_demo, review_status;
--> statement-breakpoint
INSERT INTO stats_gap_agg (question, assignee, is_demo, conv_count)
SELECT trim(handoff_question), assignee, is_demo, COUNT(*) FROM conversations
WHERE handoff_reason LIKE '%AI 答不上来%' AND trim(handoff_question) <> ''
  AND NOT EXISTS (SELECT 1 FROM stats_gap_agg)
GROUP BY trim(handoff_question), assignee, is_demo;
--> statement-breakpoint
INSERT OR IGNORE INTO stats_funds_facts
  (entity, ref_id, bucket, created_at, dim1, dim2, dim3, amount_cents)
SELECT 'transaction', id, (created_at / 900000) * 900000, created_at, status, '', '', amount_cents
FROM transactions;
--> statement-breakpoint
INSERT OR IGNORE INTO stats_funds_facts
  (entity, ref_id, bucket, created_at, dim1, dim2, dim3, amount_cents)
SELECT 'aftersale', id, (created_at / 900000) * 900000, created_at, type, status, '', amount_cents
FROM after_sales;
--> statement-breakpoint
INSERT OR IGNORE INTO stats_funds_facts
  (entity, ref_id, bucket, created_at, dim1, dim2, dim3, amount_cents)
SELECT 'ledger', id, (created_at / 900000) * 900000, created_at, ref_type, direction, status, amount_cents
FROM ledger;
--> statement-breakpoint
INSERT OR IGNORE INTO stats_funds_facts
  (entity, ref_id, bucket, created_at, dim1, dim2, dim3, amount_cents)
SELECT 'chat_transfer', id, (created_at / 900000) * 900000, created_at, kind, status, '', amount_cents
FROM chat_transfers;
--> statement-breakpoint
INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
SELECT bucket, entity, dim1, dim2, dim3, COUNT(*), SUM(amount_cents)
FROM stats_funds_facts
WHERE NOT EXISTS (SELECT 1 FROM stats_funds_agg)
GROUP BY bucket, entity, dim1, dim2, dim3;
--> statement-breakpoint
INSERT OR IGNORE INTO stats_demo_agg (entity, cnt)
SELECT 'knowledge', COUNT(*) FROM knowledge WHERE is_demo = 1;
--> statement-breakpoint
INSERT OR IGNORE INTO stats_demo_agg (entity, cnt)
SELECT 'phrases', COUNT(*) FROM phrases WHERE is_demo = 1;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_quality_insert;
--> statement-breakpoint
CREATE TRIGGER stats_quality_insert AFTER INSERT ON ai_quality BEGIN
  INSERT OR REPLACE INTO stats_quality_facts
    (conversation_id, quality_id, bucket, created_at, assignee, routing_group,
     is_demo, review_status, eff_score, eff_resolved, sentiment, sensitive_count)
  SELECT q.conversation_id, q.id, (q.created_at / 900000) * 900000, q.created_at,
    c.assignee, c.routing_group, c.is_demo, q.review_status,
    COALESCE(q.final_score, q.quality_score),
    COALESCE(q.final_resolved, q.resolved), q.sentiment,
    (SELECT COUNT(*) FROM sensitive_logs sl WHERE sl.conversation_id = q.conversation_id)
  FROM ai_quality q JOIN conversations c ON c.id = q.conversation_id
  WHERE q.id = NEW.id;
  INSERT INTO stats_quality_agg (bucket, assignee, routing_group, is_demo, review_status, total, score_sum, score_count, score_sum_all, score_count_all, dist1, dist2, dist3, dist4, dist5, resolved_count, resolved_total, sensitive_hits, sentiment_positive, sentiment_neutral, sentiment_negative)
  SELECT bucket, assignee, routing_group, is_demo, review_status, 1*1,
    1*(CASE WHEN eff_score BETWEEN 1 AND 5 THEN eff_score ELSE 0 END),
    1*COALESCE(eff_score BETWEEN 1 AND 5, 0),
    1*COALESCE(eff_score, 0), 1*(eff_score IS NOT NULL),
    1*COALESCE(eff_score = 1, 0), 1*COALESCE(eff_score = 2, 0), 1*COALESCE(eff_score = 3, 0),
    1*COALESCE(eff_score = 4, 0), 1*COALESCE(eff_score = 5, 0),
    1*COALESCE(eff_resolved = 1, 0), 1*(eff_resolved IS NOT NULL),
    1*sensitive_count,
    1*COALESCE(sentiment = 'positive', 0), 1*COALESCE(sentiment = 'neutral', 0),
    1*COALESCE(sentiment = 'negative', 0)
  FROM stats_quality_facts WHERE conversation_id = NEW.conversation_id
  ON CONFLICT (bucket, assignee, routing_group, is_demo, review_status) DO UPDATE SET
    total = total + excluded.total, score_sum = score_sum + excluded.score_sum,
    score_count = score_count + excluded.score_count,
    score_sum_all = score_sum_all + excluded.score_sum_all,
    score_count_all = score_count_all + excluded.score_count_all,
    dist1 = dist1 + excluded.dist1, dist2 = dist2 + excluded.dist2,
    dist3 = dist3 + excluded.dist3, dist4 = dist4 + excluded.dist4,
    dist5 = dist5 + excluded.dist5,
    resolved_count = resolved_count + excluded.resolved_count,
    resolved_total = resolved_total + excluded.resolved_total,
    sensitive_hits = sensitive_hits + excluded.sensitive_hits,
    sentiment_positive = sentiment_positive + excluded.sentiment_positive,
    sentiment_neutral = sentiment_neutral + excluded.sentiment_neutral,
    sentiment_negative = sentiment_negative + excluded.sentiment_negative;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_quality_update;
--> statement-breakpoint
CREATE TRIGGER stats_quality_update
AFTER UPDATE OF conversation_id, resolved, sentiment, quality_score,
  final_score, final_resolved, review_status, created_at ON ai_quality
BEGIN
  INSERT INTO stats_quality_agg (bucket, assignee, routing_group, is_demo, review_status, total, score_sum, score_count, score_sum_all, score_count_all, dist1, dist2, dist3, dist4, dist5, resolved_count, resolved_total, sensitive_hits, sentiment_positive, sentiment_neutral, sentiment_negative)
  SELECT bucket, assignee, routing_group, is_demo, review_status, -1*1,
    -1*(CASE WHEN eff_score BETWEEN 1 AND 5 THEN eff_score ELSE 0 END),
    -1*COALESCE(eff_score BETWEEN 1 AND 5, 0),
    -1*COALESCE(eff_score, 0), -1*(eff_score IS NOT NULL),
    -1*COALESCE(eff_score = 1, 0), -1*COALESCE(eff_score = 2, 0), -1*COALESCE(eff_score = 3, 0),
    -1*COALESCE(eff_score = 4, 0), -1*COALESCE(eff_score = 5, 0),
    -1*COALESCE(eff_resolved = 1, 0), -1*(eff_resolved IS NOT NULL),
    -1*sensitive_count,
    -1*COALESCE(sentiment = 'positive', 0), -1*COALESCE(sentiment = 'neutral', 0),
    -1*COALESCE(sentiment = 'negative', 0)
  FROM stats_quality_facts WHERE conversation_id = OLD.conversation_id
  ON CONFLICT (bucket, assignee, routing_group, is_demo, review_status) DO UPDATE SET
    total = total + excluded.total, score_sum = score_sum + excluded.score_sum,
    score_count = score_count + excluded.score_count,
    score_sum_all = score_sum_all + excluded.score_sum_all,
    score_count_all = score_count_all + excluded.score_count_all,
    dist1 = dist1 + excluded.dist1, dist2 = dist2 + excluded.dist2,
    dist3 = dist3 + excluded.dist3, dist4 = dist4 + excluded.dist4,
    dist5 = dist5 + excluded.dist5,
    resolved_count = resolved_count + excluded.resolved_count,
    resolved_total = resolved_total + excluded.resolved_total,
    sensitive_hits = sensitive_hits + excluded.sensitive_hits,
    sentiment_positive = sentiment_positive + excluded.sentiment_positive,
    sentiment_neutral = sentiment_neutral + excluded.sentiment_neutral,
    sentiment_negative = sentiment_negative + excluded.sentiment_negative;
  DELETE FROM stats_quality_facts WHERE conversation_id = OLD.conversation_id;
  INSERT OR REPLACE INTO stats_quality_facts
    (conversation_id, quality_id, bucket, created_at, assignee, routing_group,
     is_demo, review_status, eff_score, eff_resolved, sentiment, sensitive_count)
  SELECT q.conversation_id, q.id, (q.created_at / 900000) * 900000, q.created_at,
    c.assignee, c.routing_group, c.is_demo, q.review_status,
    COALESCE(q.final_score, q.quality_score),
    COALESCE(q.final_resolved, q.resolved), q.sentiment,
    (SELECT COUNT(*) FROM sensitive_logs sl WHERE sl.conversation_id = q.conversation_id)
  FROM ai_quality q JOIN conversations c ON c.id = q.conversation_id
  WHERE q.id = NEW.id;
  INSERT INTO stats_quality_agg (bucket, assignee, routing_group, is_demo, review_status, total, score_sum, score_count, score_sum_all, score_count_all, dist1, dist2, dist3, dist4, dist5, resolved_count, resolved_total, sensitive_hits, sentiment_positive, sentiment_neutral, sentiment_negative)
  SELECT bucket, assignee, routing_group, is_demo, review_status, 1*1,
    1*(CASE WHEN eff_score BETWEEN 1 AND 5 THEN eff_score ELSE 0 END),
    1*COALESCE(eff_score BETWEEN 1 AND 5, 0),
    1*COALESCE(eff_score, 0), 1*(eff_score IS NOT NULL),
    1*COALESCE(eff_score = 1, 0), 1*COALESCE(eff_score = 2, 0), 1*COALESCE(eff_score = 3, 0),
    1*COALESCE(eff_score = 4, 0), 1*COALESCE(eff_score = 5, 0),
    1*COALESCE(eff_resolved = 1, 0), 1*(eff_resolved IS NOT NULL),
    1*sensitive_count,
    1*COALESCE(sentiment = 'positive', 0), 1*COALESCE(sentiment = 'neutral', 0),
    1*COALESCE(sentiment = 'negative', 0)
  FROM stats_quality_facts WHERE conversation_id = NEW.conversation_id
  ON CONFLICT (bucket, assignee, routing_group, is_demo, review_status) DO UPDATE SET
    total = total + excluded.total, score_sum = score_sum + excluded.score_sum,
    score_count = score_count + excluded.score_count,
    score_sum_all = score_sum_all + excluded.score_sum_all,
    score_count_all = score_count_all + excluded.score_count_all,
    dist1 = dist1 + excluded.dist1, dist2 = dist2 + excluded.dist2,
    dist3 = dist3 + excluded.dist3, dist4 = dist4 + excluded.dist4,
    dist5 = dist5 + excluded.dist5,
    resolved_count = resolved_count + excluded.resolved_count,
    resolved_total = resolved_total + excluded.resolved_total,
    sensitive_hits = sensitive_hits + excluded.sensitive_hits,
    sentiment_positive = sentiment_positive + excluded.sentiment_positive,
    sentiment_neutral = sentiment_neutral + excluded.sentiment_neutral,
    sentiment_negative = sentiment_negative + excluded.sentiment_negative;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_quality_delete;
--> statement-breakpoint
CREATE TRIGGER stats_quality_delete AFTER DELETE ON ai_quality BEGIN
  INSERT INTO stats_quality_agg (bucket, assignee, routing_group, is_demo, review_status, total, score_sum, score_count, score_sum_all, score_count_all, dist1, dist2, dist3, dist4, dist5, resolved_count, resolved_total, sensitive_hits, sentiment_positive, sentiment_neutral, sentiment_negative)
  SELECT bucket, assignee, routing_group, is_demo, review_status, -1*1,
    -1*(CASE WHEN eff_score BETWEEN 1 AND 5 THEN eff_score ELSE 0 END),
    -1*COALESCE(eff_score BETWEEN 1 AND 5, 0),
    -1*COALESCE(eff_score, 0), -1*(eff_score IS NOT NULL),
    -1*COALESCE(eff_score = 1, 0), -1*COALESCE(eff_score = 2, 0), -1*COALESCE(eff_score = 3, 0),
    -1*COALESCE(eff_score = 4, 0), -1*COALESCE(eff_score = 5, 0),
    -1*COALESCE(eff_resolved = 1, 0), -1*(eff_resolved IS NOT NULL),
    -1*sensitive_count,
    -1*COALESCE(sentiment = 'positive', 0), -1*COALESCE(sentiment = 'neutral', 0),
    -1*COALESCE(sentiment = 'negative', 0)
  FROM stats_quality_facts WHERE conversation_id = OLD.conversation_id
  ON CONFLICT (bucket, assignee, routing_group, is_demo, review_status) DO UPDATE SET
    total = total + excluded.total, score_sum = score_sum + excluded.score_sum,
    score_count = score_count + excluded.score_count,
    score_sum_all = score_sum_all + excluded.score_sum_all,
    score_count_all = score_count_all + excluded.score_count_all,
    dist1 = dist1 + excluded.dist1, dist2 = dist2 + excluded.dist2,
    dist3 = dist3 + excluded.dist3, dist4 = dist4 + excluded.dist4,
    dist5 = dist5 + excluded.dist5,
    resolved_count = resolved_count + excluded.resolved_count,
    resolved_total = resolved_total + excluded.resolved_total,
    sensitive_hits = sensitive_hits + excluded.sensitive_hits,
    sentiment_positive = sentiment_positive + excluded.sentiment_positive,
    sentiment_neutral = sentiment_neutral + excluded.sentiment_neutral,
    sentiment_negative = sentiment_negative + excluded.sentiment_negative;
  DELETE FROM stats_quality_facts WHERE conversation_id = OLD.conversation_id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_quality_conv_insert;
--> statement-breakpoint
CREATE TRIGGER stats_quality_conv_insert AFTER INSERT ON conversations BEGIN
  INSERT INTO stats_gap_agg (question, assignee, is_demo, conv_count)
  SELECT trim(NEW.handoff_question), NEW.assignee, NEW.is_demo, 1
  WHERE NEW.handoff_reason LIKE '%AI 答不上来%' AND trim(NEW.handoff_question) <> ''
  ON CONFLICT (question, assignee, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count;
  INSERT OR REPLACE INTO stats_quality_facts
    (conversation_id, quality_id, bucket, created_at, assignee, routing_group,
     is_demo, review_status, eff_score, eff_resolved, sentiment, sensitive_count)
  SELECT q.conversation_id, q.id, (q.created_at / 900000) * 900000, q.created_at,
    NEW.assignee, NEW.routing_group, NEW.is_demo, q.review_status,
    COALESCE(q.final_score, q.quality_score),
    COALESCE(q.final_resolved, q.resolved), q.sentiment,
    (SELECT COUNT(*) FROM sensitive_logs sl WHERE sl.conversation_id = q.conversation_id)
  FROM ai_quality q WHERE q.conversation_id = NEW.id;
  INSERT INTO stats_quality_agg (bucket, assignee, routing_group, is_demo, review_status, total, score_sum, score_count, score_sum_all, score_count_all, dist1, dist2, dist3, dist4, dist5, resolved_count, resolved_total, sensitive_hits, sentiment_positive, sentiment_neutral, sentiment_negative)
  SELECT bucket, assignee, routing_group, is_demo, review_status, 1*1,
    1*(CASE WHEN eff_score BETWEEN 1 AND 5 THEN eff_score ELSE 0 END),
    1*COALESCE(eff_score BETWEEN 1 AND 5, 0),
    1*COALESCE(eff_score, 0), 1*(eff_score IS NOT NULL),
    1*COALESCE(eff_score = 1, 0), 1*COALESCE(eff_score = 2, 0), 1*COALESCE(eff_score = 3, 0),
    1*COALESCE(eff_score = 4, 0), 1*COALESCE(eff_score = 5, 0),
    1*COALESCE(eff_resolved = 1, 0), 1*(eff_resolved IS NOT NULL),
    1*sensitive_count,
    1*COALESCE(sentiment = 'positive', 0), 1*COALESCE(sentiment = 'neutral', 0),
    1*COALESCE(sentiment = 'negative', 0)
  FROM stats_quality_facts WHERE conversation_id = NEW.id
  ON CONFLICT (bucket, assignee, routing_group, is_demo, review_status) DO UPDATE SET
    total = total + excluded.total, score_sum = score_sum + excluded.score_sum,
    score_count = score_count + excluded.score_count,
    score_sum_all = score_sum_all + excluded.score_sum_all,
    score_count_all = score_count_all + excluded.score_count_all,
    dist1 = dist1 + excluded.dist1, dist2 = dist2 + excluded.dist2,
    dist3 = dist3 + excluded.dist3, dist4 = dist4 + excluded.dist4,
    dist5 = dist5 + excluded.dist5,
    resolved_count = resolved_count + excluded.resolved_count,
    resolved_total = resolved_total + excluded.resolved_total,
    sensitive_hits = sensitive_hits + excluded.sensitive_hits,
    sentiment_positive = sentiment_positive + excluded.sentiment_positive,
    sentiment_neutral = sentiment_neutral + excluded.sentiment_neutral,
    sentiment_negative = sentiment_negative + excluded.sentiment_negative;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_quality_conv_update;
--> statement-breakpoint
CREATE TRIGGER stats_quality_conv_update
AFTER UPDATE OF assignee, routing_group, is_demo, handoff_reason, handoff_question
ON conversations
WHEN OLD.assignee IS NOT NEW.assignee OR OLD.routing_group IS NOT NEW.routing_group
  OR OLD.is_demo IS NOT NEW.is_demo OR OLD.handoff_reason IS NOT NEW.handoff_reason
  OR OLD.handoff_question IS NOT NEW.handoff_question
BEGIN
  INSERT INTO stats_gap_agg (question, assignee, is_demo, conv_count)
  SELECT trim(OLD.handoff_question), OLD.assignee, OLD.is_demo, -1
  WHERE OLD.handoff_reason LIKE '%AI 答不上来%' AND trim(OLD.handoff_question) <> ''
  ON CONFLICT (question, assignee, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count;
  INSERT INTO stats_gap_agg (question, assignee, is_demo, conv_count)
  SELECT trim(NEW.handoff_question), NEW.assignee, NEW.is_demo, 1
  WHERE NEW.handoff_reason LIKE '%AI 答不上来%' AND trim(NEW.handoff_question) <> ''
  ON CONFLICT (question, assignee, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count;
  INSERT INTO stats_quality_agg (bucket, assignee, routing_group, is_demo, review_status, total, score_sum, score_count, score_sum_all, score_count_all, dist1, dist2, dist3, dist4, dist5, resolved_count, resolved_total, sensitive_hits, sentiment_positive, sentiment_neutral, sentiment_negative)
  SELECT bucket, assignee, routing_group, is_demo, review_status, -1*1,
    -1*(CASE WHEN eff_score BETWEEN 1 AND 5 THEN eff_score ELSE 0 END),
    -1*COALESCE(eff_score BETWEEN 1 AND 5, 0),
    -1*COALESCE(eff_score, 0), -1*(eff_score IS NOT NULL),
    -1*COALESCE(eff_score = 1, 0), -1*COALESCE(eff_score = 2, 0), -1*COALESCE(eff_score = 3, 0),
    -1*COALESCE(eff_score = 4, 0), -1*COALESCE(eff_score = 5, 0),
    -1*COALESCE(eff_resolved = 1, 0), -1*(eff_resolved IS NOT NULL),
    -1*sensitive_count,
    -1*COALESCE(sentiment = 'positive', 0), -1*COALESCE(sentiment = 'neutral', 0),
    -1*COALESCE(sentiment = 'negative', 0)
  FROM stats_quality_facts WHERE conversation_id = NEW.id
  ON CONFLICT (bucket, assignee, routing_group, is_demo, review_status) DO UPDATE SET
    total = total + excluded.total, score_sum = score_sum + excluded.score_sum,
    score_count = score_count + excluded.score_count,
    score_sum_all = score_sum_all + excluded.score_sum_all,
    score_count_all = score_count_all + excluded.score_count_all,
    dist1 = dist1 + excluded.dist1, dist2 = dist2 + excluded.dist2,
    dist3 = dist3 + excluded.dist3, dist4 = dist4 + excluded.dist4,
    dist5 = dist5 + excluded.dist5,
    resolved_count = resolved_count + excluded.resolved_count,
    resolved_total = resolved_total + excluded.resolved_total,
    sensitive_hits = sensitive_hits + excluded.sensitive_hits,
    sentiment_positive = sentiment_positive + excluded.sentiment_positive,
    sentiment_neutral = sentiment_neutral + excluded.sentiment_neutral,
    sentiment_negative = sentiment_negative + excluded.sentiment_negative;
  UPDATE stats_quality_facts SET assignee = NEW.assignee,
    routing_group = NEW.routing_group, is_demo = NEW.is_demo
  WHERE conversation_id = NEW.id;
  INSERT INTO stats_quality_agg (bucket, assignee, routing_group, is_demo, review_status, total, score_sum, score_count, score_sum_all, score_count_all, dist1, dist2, dist3, dist4, dist5, resolved_count, resolved_total, sensitive_hits, sentiment_positive, sentiment_neutral, sentiment_negative)
  SELECT bucket, assignee, routing_group, is_demo, review_status, 1*1,
    1*(CASE WHEN eff_score BETWEEN 1 AND 5 THEN eff_score ELSE 0 END),
    1*COALESCE(eff_score BETWEEN 1 AND 5, 0),
    1*COALESCE(eff_score, 0), 1*(eff_score IS NOT NULL),
    1*COALESCE(eff_score = 1, 0), 1*COALESCE(eff_score = 2, 0), 1*COALESCE(eff_score = 3, 0),
    1*COALESCE(eff_score = 4, 0), 1*COALESCE(eff_score = 5, 0),
    1*COALESCE(eff_resolved = 1, 0), 1*(eff_resolved IS NOT NULL),
    1*sensitive_count,
    1*COALESCE(sentiment = 'positive', 0), 1*COALESCE(sentiment = 'neutral', 0),
    1*COALESCE(sentiment = 'negative', 0)
  FROM stats_quality_facts WHERE conversation_id = NEW.id
  ON CONFLICT (bucket, assignee, routing_group, is_demo, review_status) DO UPDATE SET
    total = total + excluded.total, score_sum = score_sum + excluded.score_sum,
    score_count = score_count + excluded.score_count,
    score_sum_all = score_sum_all + excluded.score_sum_all,
    score_count_all = score_count_all + excluded.score_count_all,
    dist1 = dist1 + excluded.dist1, dist2 = dist2 + excluded.dist2,
    dist3 = dist3 + excluded.dist3, dist4 = dist4 + excluded.dist4,
    dist5 = dist5 + excluded.dist5,
    resolved_count = resolved_count + excluded.resolved_count,
    resolved_total = resolved_total + excluded.resolved_total,
    sensitive_hits = sensitive_hits + excluded.sensitive_hits,
    sentiment_positive = sentiment_positive + excluded.sentiment_positive,
    sentiment_neutral = sentiment_neutral + excluded.sentiment_neutral,
    sentiment_negative = sentiment_negative + excluded.sentiment_negative;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_quality_conv_delete;
--> statement-breakpoint
CREATE TRIGGER stats_quality_conv_delete AFTER DELETE ON conversations BEGIN
  INSERT INTO stats_gap_agg (question, assignee, is_demo, conv_count)
  SELECT trim(OLD.handoff_question), OLD.assignee, OLD.is_demo, -1
  WHERE OLD.handoff_reason LIKE '%AI 答不上来%' AND trim(OLD.handoff_question) <> ''
  ON CONFLICT (question, assignee, is_demo) DO UPDATE SET
    conv_count = conv_count + excluded.conv_count;
  INSERT INTO stats_quality_agg (bucket, assignee, routing_group, is_demo, review_status, total, score_sum, score_count, score_sum_all, score_count_all, dist1, dist2, dist3, dist4, dist5, resolved_count, resolved_total, sensitive_hits, sentiment_positive, sentiment_neutral, sentiment_negative)
  SELECT bucket, assignee, routing_group, is_demo, review_status, -1*1,
    -1*(CASE WHEN eff_score BETWEEN 1 AND 5 THEN eff_score ELSE 0 END),
    -1*COALESCE(eff_score BETWEEN 1 AND 5, 0),
    -1*COALESCE(eff_score, 0), -1*(eff_score IS NOT NULL),
    -1*COALESCE(eff_score = 1, 0), -1*COALESCE(eff_score = 2, 0), -1*COALESCE(eff_score = 3, 0),
    -1*COALESCE(eff_score = 4, 0), -1*COALESCE(eff_score = 5, 0),
    -1*COALESCE(eff_resolved = 1, 0), -1*(eff_resolved IS NOT NULL),
    -1*sensitive_count,
    -1*COALESCE(sentiment = 'positive', 0), -1*COALESCE(sentiment = 'neutral', 0),
    -1*COALESCE(sentiment = 'negative', 0)
  FROM stats_quality_facts WHERE conversation_id = OLD.id
  ON CONFLICT (bucket, assignee, routing_group, is_demo, review_status) DO UPDATE SET
    total = total + excluded.total, score_sum = score_sum + excluded.score_sum,
    score_count = score_count + excluded.score_count,
    score_sum_all = score_sum_all + excluded.score_sum_all,
    score_count_all = score_count_all + excluded.score_count_all,
    dist1 = dist1 + excluded.dist1, dist2 = dist2 + excluded.dist2,
    dist3 = dist3 + excluded.dist3, dist4 = dist4 + excluded.dist4,
    dist5 = dist5 + excluded.dist5,
    resolved_count = resolved_count + excluded.resolved_count,
    resolved_total = resolved_total + excluded.resolved_total,
    sensitive_hits = sensitive_hits + excluded.sensitive_hits,
    sentiment_positive = sentiment_positive + excluded.sentiment_positive,
    sentiment_neutral = sentiment_neutral + excluded.sentiment_neutral,
    sentiment_negative = sentiment_negative + excluded.sentiment_negative;
  DELETE FROM stats_quality_facts WHERE conversation_id = OLD.id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_sensitive_insert;
--> statement-breakpoint
CREATE TRIGGER stats_sensitive_insert AFTER INSERT ON sensitive_logs BEGIN
  INSERT INTO stats_quality_agg (bucket, assignee, routing_group, is_demo, review_status, total, score_sum, score_count, score_sum_all, score_count_all, dist1, dist2, dist3, dist4, dist5, resolved_count, resolved_total, sensitive_hits, sentiment_positive, sentiment_neutral, sentiment_negative)
  SELECT bucket, assignee, routing_group, is_demo, review_status,
    0,0,0,0,0,0,0,0,0,0,0,0, 1, 0,0,0
  FROM stats_quality_facts WHERE conversation_id = NEW.conversation_id
  ON CONFLICT (bucket, assignee, routing_group, is_demo, review_status) DO UPDATE SET
    sensitive_hits = sensitive_hits + excluded.sensitive_hits;
  UPDATE stats_quality_facts SET sensitive_count = sensitive_count + (1)
  WHERE conversation_id = NEW.conversation_id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_sensitive_delete;
--> statement-breakpoint
CREATE TRIGGER stats_sensitive_delete AFTER DELETE ON sensitive_logs BEGIN
  INSERT INTO stats_quality_agg (bucket, assignee, routing_group, is_demo, review_status, total, score_sum, score_count, score_sum_all, score_count_all, dist1, dist2, dist3, dist4, dist5, resolved_count, resolved_total, sensitive_hits, sentiment_positive, sentiment_neutral, sentiment_negative)
  SELECT bucket, assignee, routing_group, is_demo, review_status,
    0,0,0,0,0,0,0,0,0,0,0,0, -1, 0,0,0
  FROM stats_quality_facts WHERE conversation_id = OLD.conversation_id
  ON CONFLICT (bucket, assignee, routing_group, is_demo, review_status) DO UPDATE SET
    sensitive_hits = sensitive_hits + excluded.sensitive_hits;
  UPDATE stats_quality_facts SET sensitive_count = sensitive_count + (-1)
  WHERE conversation_id = OLD.conversation_id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_sensitive_update;
--> statement-breakpoint
CREATE TRIGGER stats_sensitive_update AFTER UPDATE OF conversation_id
ON sensitive_logs WHEN OLD.conversation_id IS NOT NEW.conversation_id BEGIN
  INSERT INTO stats_quality_agg (bucket, assignee, routing_group, is_demo, review_status, total, score_sum, score_count, score_sum_all, score_count_all, dist1, dist2, dist3, dist4, dist5, resolved_count, resolved_total, sensitive_hits, sentiment_positive, sentiment_neutral, sentiment_negative)
  SELECT bucket, assignee, routing_group, is_demo, review_status,
    0,0,0,0,0,0,0,0,0,0,0,0, -1, 0,0,0
  FROM stats_quality_facts WHERE conversation_id = OLD.conversation_id
  ON CONFLICT (bucket, assignee, routing_group, is_demo, review_status) DO UPDATE SET
    sensitive_hits = sensitive_hits + excluded.sensitive_hits;
  UPDATE stats_quality_facts SET sensitive_count = sensitive_count + (-1)
  WHERE conversation_id = OLD.conversation_id;
  INSERT INTO stats_quality_agg (bucket, assignee, routing_group, is_demo, review_status, total, score_sum, score_count, score_sum_all, score_count_all, dist1, dist2, dist3, dist4, dist5, resolved_count, resolved_total, sensitive_hits, sentiment_positive, sentiment_neutral, sentiment_negative)
  SELECT bucket, assignee, routing_group, is_demo, review_status,
    0,0,0,0,0,0,0,0,0,0,0,0, 1, 0,0,0
  FROM stats_quality_facts WHERE conversation_id = NEW.conversation_id
  ON CONFLICT (bucket, assignee, routing_group, is_demo, review_status) DO UPDATE SET
    sensitive_hits = sensitive_hits + excluded.sensitive_hits;
  UPDATE stats_quality_facts SET sensitive_count = sensitive_count + (1)
  WHERE conversation_id = NEW.conversation_id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_funds_transaction_insert;
--> statement-breakpoint
CREATE TRIGGER stats_funds_transaction_insert AFTER INSERT ON transactions BEGIN
  INSERT OR REPLACE INTO stats_funds_facts
    (entity, ref_id, bucket, created_at, dim1, dim2, dim3, amount_cents)
  VALUES ('transaction', NEW.id, (NEW.created_at / 900000) * 900000, NEW.created_at,
    NEW.status, '', '', NEW.amount_cents);
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, 1*1, 1*amount_cents
  FROM stats_funds_facts WHERE entity = 'transaction' AND ref_id = NEW.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_funds_transaction_update;
--> statement-breakpoint
CREATE TRIGGER stats_funds_transaction_update AFTER UPDATE OF status, amount_cents, created_at ON transactions BEGIN
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, -1*1, -1*amount_cents
  FROM stats_funds_facts WHERE entity = 'transaction' AND ref_id = OLD.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
  UPDATE stats_funds_facts SET bucket = (NEW.created_at / 900000) * 900000,
    created_at = NEW.created_at, dim1 = NEW.status, dim2 = '', dim3 = '',
    amount_cents = NEW.amount_cents
  WHERE entity = 'transaction' AND ref_id = NEW.id;
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, 1*1, 1*amount_cents
  FROM stats_funds_facts WHERE entity = 'transaction' AND ref_id = NEW.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_funds_transaction_delete;
--> statement-breakpoint
CREATE TRIGGER stats_funds_transaction_delete AFTER DELETE ON transactions BEGIN
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, -1*1, -1*amount_cents
  FROM stats_funds_facts WHERE entity = 'transaction' AND ref_id = OLD.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
  DELETE FROM stats_funds_facts WHERE entity = 'transaction' AND ref_id = OLD.id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_funds_aftersale_insert;
--> statement-breakpoint
CREATE TRIGGER stats_funds_aftersale_insert AFTER INSERT ON after_sales BEGIN
  INSERT OR REPLACE INTO stats_funds_facts
    (entity, ref_id, bucket, created_at, dim1, dim2, dim3, amount_cents)
  VALUES ('aftersale', NEW.id, (NEW.created_at / 900000) * 900000, NEW.created_at,
    NEW.type, NEW.status, '', NEW.amount_cents);
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, 1*1, 1*amount_cents
  FROM stats_funds_facts WHERE entity = 'aftersale' AND ref_id = NEW.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_funds_aftersale_update;
--> statement-breakpoint
CREATE TRIGGER stats_funds_aftersale_update AFTER UPDATE OF type, status, amount_cents, created_at ON after_sales BEGIN
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, -1*1, -1*amount_cents
  FROM stats_funds_facts WHERE entity = 'aftersale' AND ref_id = OLD.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
  UPDATE stats_funds_facts SET bucket = (NEW.created_at / 900000) * 900000,
    created_at = NEW.created_at, dim1 = NEW.type, dim2 = NEW.status, dim3 = '',
    amount_cents = NEW.amount_cents
  WHERE entity = 'aftersale' AND ref_id = NEW.id;
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, 1*1, 1*amount_cents
  FROM stats_funds_facts WHERE entity = 'aftersale' AND ref_id = NEW.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_funds_aftersale_delete;
--> statement-breakpoint
CREATE TRIGGER stats_funds_aftersale_delete AFTER DELETE ON after_sales BEGIN
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, -1*1, -1*amount_cents
  FROM stats_funds_facts WHERE entity = 'aftersale' AND ref_id = OLD.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
  DELETE FROM stats_funds_facts WHERE entity = 'aftersale' AND ref_id = OLD.id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_funds_ledger_insert;
--> statement-breakpoint
CREATE TRIGGER stats_funds_ledger_insert AFTER INSERT ON ledger BEGIN
  INSERT OR REPLACE INTO stats_funds_facts
    (entity, ref_id, bucket, created_at, dim1, dim2, dim3, amount_cents)
  VALUES ('ledger', NEW.id, (NEW.created_at / 900000) * 900000, NEW.created_at,
    NEW.ref_type, NEW.direction, NEW.status, NEW.amount_cents);
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, 1*1, 1*amount_cents
  FROM stats_funds_facts WHERE entity = 'ledger' AND ref_id = NEW.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_funds_ledger_update;
--> statement-breakpoint
CREATE TRIGGER stats_funds_ledger_update AFTER UPDATE OF ref_type, direction, status, amount_cents, created_at ON ledger BEGIN
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, -1*1, -1*amount_cents
  FROM stats_funds_facts WHERE entity = 'ledger' AND ref_id = OLD.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
  UPDATE stats_funds_facts SET bucket = (NEW.created_at / 900000) * 900000,
    created_at = NEW.created_at, dim1 = NEW.ref_type, dim2 = NEW.direction, dim3 = NEW.status,
    amount_cents = NEW.amount_cents
  WHERE entity = 'ledger' AND ref_id = NEW.id;
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, 1*1, 1*amount_cents
  FROM stats_funds_facts WHERE entity = 'ledger' AND ref_id = NEW.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_funds_ledger_delete;
--> statement-breakpoint
CREATE TRIGGER stats_funds_ledger_delete AFTER DELETE ON ledger BEGIN
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, -1*1, -1*amount_cents
  FROM stats_funds_facts WHERE entity = 'ledger' AND ref_id = OLD.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
  DELETE FROM stats_funds_facts WHERE entity = 'ledger' AND ref_id = OLD.id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_funds_chat_transfer_insert;
--> statement-breakpoint
CREATE TRIGGER stats_funds_chat_transfer_insert AFTER INSERT ON chat_transfers BEGIN
  INSERT OR REPLACE INTO stats_funds_facts
    (entity, ref_id, bucket, created_at, dim1, dim2, dim3, amount_cents)
  VALUES ('chat_transfer', NEW.id, (NEW.created_at / 900000) * 900000, NEW.created_at,
    NEW.kind, NEW.status, '', NEW.amount_cents);
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, 1*1, 1*amount_cents
  FROM stats_funds_facts WHERE entity = 'chat_transfer' AND ref_id = NEW.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_funds_chat_transfer_update;
--> statement-breakpoint
CREATE TRIGGER stats_funds_chat_transfer_update AFTER UPDATE OF kind, status, amount_cents, created_at ON chat_transfers BEGIN
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, -1*1, -1*amount_cents
  FROM stats_funds_facts WHERE entity = 'chat_transfer' AND ref_id = OLD.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
  UPDATE stats_funds_facts SET bucket = (NEW.created_at / 900000) * 900000,
    created_at = NEW.created_at, dim1 = NEW.kind, dim2 = NEW.status, dim3 = '',
    amount_cents = NEW.amount_cents
  WHERE entity = 'chat_transfer' AND ref_id = NEW.id;
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, 1*1, 1*amount_cents
  FROM stats_funds_facts WHERE entity = 'chat_transfer' AND ref_id = NEW.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_funds_chat_transfer_delete;
--> statement-breakpoint
CREATE TRIGGER stats_funds_chat_transfer_delete AFTER DELETE ON chat_transfers BEGIN
  INSERT INTO stats_funds_agg (bucket, entity, dim1, dim2, dim3, cnt, amount_cents_sum)
  SELECT bucket, entity, dim1, dim2, dim3, -1*1, -1*amount_cents
  FROM stats_funds_facts WHERE entity = 'chat_transfer' AND ref_id = OLD.id
  ON CONFLICT (bucket, entity, dim1, dim2, dim3) DO UPDATE SET
    cnt = cnt + excluded.cnt,
    amount_cents_sum = amount_cents_sum + excluded.amount_cents_sum;
  DELETE FROM stats_funds_facts WHERE entity = 'chat_transfer' AND ref_id = OLD.id;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_demo_knowledge_insert;
--> statement-breakpoint
CREATE TRIGGER stats_demo_knowledge_insert AFTER INSERT ON knowledge BEGIN
  INSERT INTO stats_demo_agg (entity, cnt) VALUES ('knowledge', NEW.is_demo = 1)
  ON CONFLICT (entity) DO UPDATE SET cnt = cnt + excluded.cnt;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_demo_knowledge_update;
--> statement-breakpoint
CREATE TRIGGER stats_demo_knowledge_update AFTER UPDATE OF is_demo ON knowledge
WHEN OLD.is_demo IS NOT NEW.is_demo BEGIN
  INSERT INTO stats_demo_agg (entity, cnt)
  VALUES ('knowledge', (NEW.is_demo = 1) - (OLD.is_demo = 1))
  ON CONFLICT (entity) DO UPDATE SET cnt = cnt + excluded.cnt;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_demo_knowledge_delete;
--> statement-breakpoint
CREATE TRIGGER stats_demo_knowledge_delete AFTER DELETE ON knowledge BEGIN
  INSERT INTO stats_demo_agg (entity, cnt) VALUES ('knowledge', -(OLD.is_demo = 1))
  ON CONFLICT (entity) DO UPDATE SET cnt = cnt + excluded.cnt;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_demo_phrases_insert;
--> statement-breakpoint
CREATE TRIGGER stats_demo_phrases_insert AFTER INSERT ON phrases BEGIN
  INSERT INTO stats_demo_agg (entity, cnt) VALUES ('phrases', NEW.is_demo = 1)
  ON CONFLICT (entity) DO UPDATE SET cnt = cnt + excluded.cnt;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_demo_phrases_update;
--> statement-breakpoint
CREATE TRIGGER stats_demo_phrases_update AFTER UPDATE OF is_demo ON phrases
WHEN OLD.is_demo IS NOT NEW.is_demo BEGIN
  INSERT INTO stats_demo_agg (entity, cnt)
  VALUES ('phrases', (NEW.is_demo = 1) - (OLD.is_demo = 1))
  ON CONFLICT (entity) DO UPDATE SET cnt = cnt + excluded.cnt;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS stats_demo_phrases_delete;
--> statement-breakpoint
CREATE TRIGGER stats_demo_phrases_delete AFTER DELETE ON phrases BEGIN
  INSERT INTO stats_demo_agg (entity, cnt) VALUES ('phrases', -(OLD.is_demo = 1))
  ON CONFLICT (entity) DO UPDATE SET cnt = cnt + excluded.cnt;
END;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stats_funds_agg_dims_idx
  ON stats_funds_agg (entity, dim1, dim2, dim3, bucket);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS stats_quality_agg_dims_idx
  ON stats_quality_agg (is_demo, assignee, routing_group, review_status, bucket);
--> statement-breakpoint
