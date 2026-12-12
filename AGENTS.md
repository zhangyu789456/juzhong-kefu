# AGENTS.md

聚众客服独立部署仓库（公开）。clone 后 `bun install && bun run build && bun run start`
即可运行，不依赖任何托管平台；升级走 `git pull` + 重新构建 + 重启。

## 结构约定

- 业务动作：`server/src/actions.ts`（全部接口）、`server/src/schema.ts`（表结构）、
  `drizzle/`（迁移 SQL，新增迁移顺延编号，启动时自动执行且幂等）。
- 本地 SDK 替代层：`server/src/sdk.ts`、`client/src/sdk-client.ts`，原创实现，
  不要引入托管平台的 SDK 或本地绝对路径依赖。
- 独立运行器：`server/src/runner.ts`，构建为根目录 `server.bundle.mjs`；
  前端构建到 `public/`；迁移构建时复制到 `migrations/`。三者都是构建产物，不入库。
- 在线更新宿主层：`server/src/privileged.ts`，依赖构建布局
  （`server.bundle.mjs` + `public/` + `migrations/` 同目录），改布局时同步改它。
- 运行时数据只放 `data/`，配置只放 `.env`，两者永不入库、升级不覆盖。
- 微信/QQ 品牌图标内嵌在 `client/src/assets/brand-logos.ts`（base64），
  原图在同目录 PNG；同步通道传不了二进制，改图标时重新生成内嵌文件。

## 验证

- `bun run typecheck` 前后端都要过。
- 改完在干净目录模拟 clone：`bun install && bun run build` 后启动，
  验 `/health` 返回版本 JSON、登录、访客发消息、客服回复、重启后数据还在。

## 架构约定（v1.9.0，v2.0.0 服务端补充）
- 并发：只读动作并行、写按会话分锁、其余全局写锁（`runner.ts` 的 `READ_ONLY`/`lockKeyFor`）；新增动作时判断是否只读并登记，写动作尽量带 conversationId。
- 轮询增量协议：listConversations/getConversation 的 since 参数与 sync 游标是兼容契约，不传参必须保持全量行为，旧客户端靠它。
- 限流/备份/SSE/日志格式走 `.env`（见 `.env.example`），配置校验在 runner 启动处，新增环境变量同步加校验与模板说明。
- 压测脚本 `scripts/bench.mjs`，种子禁止对生产库执行。
- 统计预聚合/全文检索（迁移 0023）：stats/mySummary 读 stats_*_agg 预聚合表，维护靠触发器，新增写路径不要绕过表直接改数据文件；改统计口径必须同步改触发器/回填并跑 `scripts/test-v190.mjs` 新旧对比。searchAll 走 FTS5 + 中文二元分词，索引经 search_dirty 队列由 JS 分词写入（drainSearchIndexDb），新增可搜索实体要加触发器登记 + 排空分支。
- 备份异地同步：`BACKUP_S3_*` 环境变量（SigV4 自研签名在 runner.ts），密钥永不进日志/health/仓库；改备份流程时保持未配置如实关闭、失败不影响本地备份。
- 质检/资金预聚合（迁移 0025）：getQualityReport/getAiInsights/listQaQueue 计数/demoSummary/getFundsSummary 读 stats_quality_*/stats_gap_agg/stats_funds_*/stats_demo_agg，触发器增量维护；任意起止时间边缘桶由 *_facts 精确补算（bucketWindow）。改口径同步改触发器/回填并跑 `scripts/test-v200.mjs` 新旧对比。
- 备份含 blobs：默认 BACKUP_BLOBS=true，blobs 打 tar.gz 与数据库同时间戳配对，本地轮转与 S3 双对象同步；改备份流程保持未配置如实关闭、密钥不进日志/health（redactSecrets）。
- 访客鉴权：访客侧动作（visitorSend/sendImageMessage/转账领取退回/留言工单/updateConversation 访客模式）必须带与对话绑定的 visitorToken；getVisitorToken 已签发时须出示原令牌才轮换。开放注册默认关（settings.allowOpenRegistration），注册与快捷登录自动开通都受它控制。
- 授权校验（v2.1.0）：`server/src/licence-core.ts` 离线 Ed25519 授权码（JZKF1. 前缀），公钥内置、私钥绝不进仓库/客户包（签发 `scripts/issue-licence.mjs` 读本地私钥）；loadSettings 每次验签推导 seatLimit/licence，saveSettings 保留 licenceCode/trialStartedAt 且忽略客户端 seatLimit；专业版功能经 requirePro 服务端拦截（技能组/通话/资金/触发器/实时访客/AI质检），试用全功能 7 天、到期按标准版不锁系统；维护到期 checkUpdate/applyUpdate 停更。改档位口径同步改 licence-core 与 `scripts/test-v210-licence.mjs`。
