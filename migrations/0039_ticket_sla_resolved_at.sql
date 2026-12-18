-- v3.3.3 工单 SLA 解决时刻：此前没有「何时解决」的字段，
-- 工单列表与统计预聚合都拿 updated_at 当完成时刻与解决到期
-- 比较。按时解决后加备注/改标题/随后关单都会推 updated_at，
-- 一旦越过解决到期，按时解决就被翻成逾期、SLA 达成率虚低。
-- 新增 sla_resolved_at 记首次进入已解决/已关闭的时刻（状态
-- 只能向前流转，已解决→已关闭保留首次解决时刻），判定只认它。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，靠
-- __migrations 记录保证只执行一次。
ALTER TABLE tickets ADD COLUMN sla_resolved_at INTEGER;
--> statement-breakpoint
-- 存量回填：已解决/已关闭工单取处理记录里首次变更为
-- 已解决/已关闭的事件时刻；无此事件（补录/演示/旧数据）
-- 退回 updated_at，与旧口径一致不凭空改判。
UPDATE tickets SET sla_resolved_at = COALESCE(
  (SELECT MIN(created_at) FROM ticket_events
    WHERE ticket_id = tickets.id AND type = 'status'
      AND (detail LIKE '%变更为「已解决」%'
        OR detail LIKE '%变更为「已关闭」%')),
  updated_at)
WHERE status IN ('已解决', '已关闭');
--> statement-breakpoint
-- 统计触发器同口径：sla_ontime 改比 COALESCE(sla_resolved_at,
-- updated_at)（无解决时刻的完成单兜底旧口径），并把
-- sla_resolved_at 纳入 update 触发列。
DROP TRIGGER IF EXISTS stats_ticket_insert;
--> statement-breakpoint
CREATE TRIGGER stats_ticket_insert AFTER INSERT ON tickets BEGIN
  INSERT OR REPLACE INTO stats_ticket_facts
    (ticket_id, bucket, owner, status, is_demo, sla_resolved, sla_ontime, overdue_deadline)
  VALUES (NEW.id, (NEW.created_at / 900000) * 900000, NEW.owner, NEW.status, NEW.is_demo,
    (NEW.status IN ('已解决', '已关闭') AND NEW.sla_resolve_due_at IS NOT NULL),
    (NEW.status IN ('已解决', '已关闭') AND NEW.sla_resolve_due_at IS NOT NULL
      AND COALESCE(NEW.sla_resolved_at, NEW.updated_at) <= NEW.sla_resolve_due_at),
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
  sla_first_response_at, sla_first_response_due_at, sla_resolved_at, updated_at ON tickets
WHEN OLD.created_at IS NOT NEW.created_at OR OLD.owner IS NOT NEW.owner
  OR OLD.status IS NOT NEW.status OR OLD.is_demo IS NOT NEW.is_demo
  OR OLD.sla_resolve_due_at IS NOT NEW.sla_resolve_due_at
  OR OLD.sla_first_response_at IS NOT NEW.sla_first_response_at
  OR OLD.sla_first_response_due_at IS NOT NEW.sla_first_response_due_at
  OR OLD.sla_resolved_at IS NOT NEW.sla_resolved_at
  OR OLD.updated_at IS NOT NEW.updated_at
BEGIN
  INSERT INTO stats_ticket_agg
    (bucket, owner, status, is_demo, ticket_count, sla_resolved_count, sla_ontime_count)
  SELECT bucket, owner, status, is_demo, -1, -sla_resolved, -sla_ontime
  FROM stats_ticket_facts WHERE ticket_id = OLD.id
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
      AND COALESCE(NEW.sla_resolved_at, NEW.updated_at) <= NEW.sla_resolve_due_at),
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
-- 存量事实表按新口径重算 sla_resolved/sla_ontime，聚合表
-- 整表按事实表重建（回填触发的增量调整在此一并校正）。
UPDATE stats_ticket_facts SET
  sla_resolved = COALESCE((SELECT
    (t.status IN ('已解决', '已关闭') AND t.sla_resolve_due_at IS NOT NULL)
    FROM tickets t WHERE t.id = stats_ticket_facts.ticket_id), sla_resolved),
  sla_ontime = COALESCE((SELECT
    (t.status IN ('已解决', '已关闭') AND t.sla_resolve_due_at IS NOT NULL
      AND COALESCE(t.sla_resolved_at, t.updated_at) <= t.sla_resolve_due_at)
    FROM tickets t WHERE t.id = stats_ticket_facts.ticket_id), sla_ontime);
--> statement-breakpoint
DELETE FROM stats_ticket_agg;
--> statement-breakpoint
INSERT INTO stats_ticket_agg
  (bucket, owner, status, is_demo, ticket_count, sla_resolved_count, sla_ontime_count)
SELECT bucket, owner, status, is_demo, COUNT(*), SUM(sla_resolved), SUM(sla_ontime)
FROM stats_ticket_facts
GROUP BY bucket, owner, status, is_demo;
