# 聚众客服架构说明（v1.9.0）

单机独立部署：Bun 运行器（`server/src/runner.ts`）+ SQLite（WAL）+ 前端静态产物，PM2 守护，Nginx 反代。无重型依赖，`git pull && bun install && bun run build && pm2 restart juzhong-kefu` 即可升级，`data/` 与 `.env` 不受影响。

## 请求路径
`POST /actions {action, args}` → 限流（按 IP 分 auth/访客/通用三类）→ 参数校验 → 并发调度 → 动作层（`server/src/actions.ts`）→ SQLite。
并发模型：只读动作并行；带 conversationId 的写按会话分锁；账号/设置/资金等走全局写锁。单动作超时默认 60 秒（504）。

## 实时同步
默认轮询 + 增量协议：`listConversations` 传 `sinceUpdatedAt` 只回变更行与 `removedIds`；`getConversation` 传 `sinceMessageId/sinceEventId` 只回新消息/事件。不传参为全量，旧客户端兼容。Web 客户端本地合并、30 秒全量校准。
可选 SSE：`.env` 设 `SSE_ENABLED=true` 并按 `nginx.conf` 注释放行 `/events` 后，服务端推「有变更」信号，前端立即拉取增量并放宽轮询；默认关。

## 数据与备份
迁移在 `drizzle/`，启动时逐文件事务执行（幂等）。自动备份默认每 24 小时把数据库一致性备份到 `data/backups/` 保留 7 份；`.env` 配置 `BACKUP_S3_*` 后自动同步到 S3 兼容对象存储（自研 SigV4 签名、失败重试、`/health` 的 `backup.remote` 看状态，未配置只本地备份），恢复步骤见 README「自动备份、异地同步与恢复」。`/health` 返回 `{ok, version}` 及 DB/磁盘/备份细项。

## 统计预聚合与全文检索（v1.9.0，迁移 0023）
`stats`/`mySummary` 不再全表拉取聚合，改读预聚合表 `stats_conv_agg`/`stats_ticket_agg`/`stats_handled` 等：15 分钟时间桶 × 坐席/渠道/状态维度，SQLite 触发器在写入时增量维护（任何写路径不漏），历史数据迁移时回填。桶与任意查看者时区日期边界对齐，口径与旧算法逐项一致（`scripts/test-v190.mjs` 造数据三时区 × 三范围 × 管理员/客服对比）。会员名单、通话、SLA 逾期等走辅助事实表索引查询。
全文检索 `searchAll`：FTS5 索引 + 自研中文二元分词（trigram 要求关键词 ≥3 字、「退款」查不到，故不用），覆盖会话消息/工单/知识库，bm25 排序、原文子串校验过滤误报。触发器把变更登记进 `search_dirty` 队列，JS 分词后入索引；搜索前排最新一批，运行器后台持续排空历史回填。

## 配置
全部走 `.env`（模板 `.env.example`）：端口、数据目录、大模型、限流、备份、SSE、日志格式。配置不合法启动直接报错退出。未配置大模型/更新服务/支付时如实提示并降级，不假装成功。

## 基准
`scripts/bench.mjs` 可复现压测（种子只用于压测库，切勿对生产库执行）。v1.8.0 相对 v1.7.0：同负载下列表轮询 p50 从约 4.8 秒降到增量约 7 毫秒，吞吐从积压的 15 req/s 恢复到按节奏跑满。
`scripts/test-v190.mjs --bench` 对比 v1.9.0：5000 对话 × 20 消息种子下 stats（30 天）旧全表算法与预聚合耗时、全文检索与 LIKE 全表扫耗时（数字见脚本输出，随机器变化）。
