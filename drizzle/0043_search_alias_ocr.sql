-- v3.6.6 全局搜索索引字段完整：知识库别名问法（0030 加的
-- aliases）与图片 OCR 提取文字（0036 加的 ocr_text）都是全文
-- 检索（0023）之后才加的字段，此前没接进搜索索引——知识库页
-- 搜索与 AI 命中都认别名，工作台全局搜索按别名问法恒 0 条；
-- OCR 提取只写 ocr_status/ocr_text/ocr_at，触发器列不含
-- ocr_text 不登记重索引，提取文字同样搜不到（实测复现）。
-- 本迁移：两个更新触发器补列（只改别名/OCR 落库即登记），
-- 并把存量知识条目与已有 OCR 文字的消息登记进 search_dirty
-- 回填重索引（drainSearchIndexDb 排空时按新口径分词，含别名）。
DROP TRIGGER IF EXISTS search_knowledge_update;
--> statement-breakpoint
CREATE TRIGGER search_knowledge_update
AFTER UPDATE OF question, answer, category, aliases
ON knowledge BEGIN
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('knowledge', NEW.id);
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS search_msg_update;
--> statement-breakpoint
CREATE TRIGGER search_msg_update
AFTER UPDATE OF body, sender, conversation_id, ocr_text
ON messages BEGIN
  INSERT OR IGNORE INTO search_dirty (kind, ref_id) VALUES ('message', NEW.id);
END;
--> statement-breakpoint
INSERT OR IGNORE INTO search_dirty (kind, ref_id)
  SELECT 'knowledge', id FROM knowledge;
--> statement-breakpoint
INSERT OR IGNORE INTO search_dirty (kind, ref_id)
  SELECT 'message', id FROM messages WHERE ocr_text <> '';
