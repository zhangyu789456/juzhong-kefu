-- v4.1.0 全文检索补内部备注与工单处理备注：此前 search_fts 只索引
-- 消息/工单/知识库，客服在内部备注里记的订单号/跟进要点、工单
-- 处理记录里记的批次/核查结论全局搜索恒 0 条（实测复现），只能
-- 逐个会话/工单翻备注区。kind 编码扩到 5 类（note=3、ticketNote=4），
-- FTS rowid 编码由 ref_id*4 改为 ref_id*8——旧编码行与新编码会
-- 撞号，故本迁移清掉旧索引并把五类原文全量登记进 search_dirty，
-- 运行器后台分批排空重建（searchAll 查询前也会排空最新一批）。
-- 工单备注只认 ticket_events type='note'，认领/转交/状态事件不
-- 进索引防刷屏；内部备注仍只对登录客服可搜，访客端永不下发。
CREATE TRIGGER IF NOT EXISTS search_note_insert
AFTER INSERT ON internal_notes BEGIN
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('note', NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS search_note_update
AFTER UPDATE OF body, author, conversation_id
ON internal_notes BEGIN
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('note', NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS search_note_delete
AFTER DELETE ON internal_notes BEGIN
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('note', OLD.id);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS search_ticket_note_insert
AFTER INSERT ON ticket_events WHEN NEW.type = 'note' BEGIN
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('ticketNote', NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS search_ticket_note_update
AFTER UPDATE OF detail, operator, type
ON ticket_events BEGIN
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('ticketNote', NEW.id);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS search_ticket_note_delete
AFTER DELETE ON ticket_events WHEN OLD.type = 'note' BEGIN
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('ticketNote', OLD.id);
END;
--> statement-breakpoint
DELETE FROM search_fts;
--> statement-breakpoint
INSERT OR IGNORE INTO search_dirty (kind, ref_id) SELECT 'message', id FROM messages;
--> statement-breakpoint
INSERT OR IGNORE INTO search_dirty (kind, ref_id) SELECT 'ticket', id FROM tickets;
--> statement-breakpoint
INSERT OR IGNORE INTO search_dirty (kind, ref_id) SELECT 'knowledge', id FROM knowledge;
--> statement-breakpoint
INSERT OR IGNORE INTO search_dirty (kind, ref_id) SELECT 'note', id FROM internal_notes;
--> statement-breakpoint
INSERT OR IGNORE INTO search_dirty (kind, ref_id)
  SELECT 'ticketNote', id FROM ticket_events WHERE type = 'note';
