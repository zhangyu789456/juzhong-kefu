-- v3.6.5 黑名单解除连带：拉黑一位同时有会员标识与联系方式的
-- 访客会写两条拦截记录（member+contact），此前设置页解除任意
-- 一条只删该条，界面却报「已解除拦截，该访客可重新咨询」，
-- 访客实际仍被另一条拦下（实测复现）。新增 block_group 把
-- 同一次拉黑写下的记录编为一组，解除任意一条连带整组删除；
-- 再次拉黑命中存量行时沿用并合并旧组。存量行 block_group
-- 为空（无从可靠判定哪两条是同一次拉黑，不猜），解除时按
-- 同名剩余有效拦截计数如实提示逐条解除。
-- ALTER TABLE ADD COLUMN 在 SQLite 无 IF NOT EXISTS，靠
-- __migrations 记录保证只执行一次。
ALTER TABLE visitor_blocklist ADD COLUMN block_group TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_visitor_blocklist_group
  ON visitor_blocklist (block_group);
