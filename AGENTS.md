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
- 客户字段/工作时间/批量操作（v2.2.0，迁移 0026）：客户标识口径 member:<会员标识> > contact:<联系方式小写> > name:<访客名>（customerKeyOf，客户聚合/字段值/画像共用，同名合并 caveat 界面明示）；字段定义/填写/按字段筛选为专业版（customerFields），客户列表/画像全档位可读、存量值只读；工作时间存 settings.workHours（IANA 时区判定、单日单时段 start<end），非工作时间 visitorStart 提示、visitorSend 留言自动转工单（tickets.source=off_hours，同会话未关闭工单追加不重复建单，active 接待中豁免）；坐席上下线记 presence_events（setSeatPresence/登录/设置页 diff 统一记录）；批量操作 batchUpdateConversations 权限=管理员全部/普通客服仅自己接待，逐条成功失败不回滚，前端二次确认。改口径同步跑 `scripts/test-v220-features.mjs`。
- 慢客户端/超时（v2.2.0）：`BODY_READ_TIMEOUT_MS` 请求体读取总时限（408）、`SOCKET_IDLE_TIMEOUT_SEC` 连接空闲超时（SSE 心跳 15 秒保活）、同锁排队上限 200（503）；动作超时含排队，排队中已超时的动作轮到时跳过执行不落库（防 504 后重试重复副作用）；SSE 慢消费者背压（desiredSize<=0）直接断开靠轮询兜底。新增环境变量同步 `.env.example`。
- 客户聚合上限口径：aggregateCustomers 在 SQL 层排除演示会话并只选聚合列（最近 2000 条非演示）；字段值只按聚合到的 customerKey 分块取、已填计数走 GROUP BY，禁止整表 limit 后内存过滤/计数（静默丢数据）；resolveCustomerKey 定向核实标识（与 customerKeyOf 优先级一致），不跑全量聚合。标准版关键词搜索不匹配字段值（等价按字段筛选，专业版口径）。
- 知识库导入整批撤销（v2.3.0，迁移 0027）：confirmKnowledgeFileImport 逐条落 knowledge_import_items 快照（import 新增/overwrite 覆盖，before/after 内容口径=问题/答案/分类/启用/演示标记，命中数不回滚），detail_saved 区分旧记录（不可撤销、界面明示）；undoKnowledgeImport 仅管理员、倒序逐层还原，导入后人工改过（与 after 快照不一致）或已删的保留并计数，已撤销拒绝重复撤销；知识库非专业版功能，撤销不加档位拦截。改口径同步跑 `scripts/test-v230-kb-undo.mjs`。

- v2.3.1 修复：visitorToken 缺失/伪造/过期经 visitorAuthError 带 status=401（runner 透传 e.status），不要退回普通 Error 变成 500；首份备份无历史备份时启动后 1 秒生成；package-lock.json 已 gitignore（包管理器为 bun，锁文件 bun.lock 入库）。

- LiveKit 通话（v2.4.0）：`server/src/livekit.ts` 读 `.env` LIVEKIT_URL/API_KEY/API_SECRET（三项全填或全不填，密钥永不下发/日志），`getLiveKitToken` 鉴权同通话动作、令牌限定单房间 2 小时；前端 `livekit-client` 动态加载，配置了走 SFU/TURN、未配或连接失败回退 P2P。改口径跑 `scripts/test-livekit.mjs`。

- 高危安全（v2.4.1）：工作台 frame-ancestors 'self'/XFO SAMEORIGIN，扩展 postMessage 只认本页 data-juzhong-extension iframe 且限当前会话；转账 awaiting_payment→管理员 confirmChatTransferCollection 确认收款（收款交易号唯一、记入入账账本 reason）→pending 可领取，未收款禁止打款，领取/退回/确认/过期/打款落账均为条件更新防并发重复，管理员确认收款与打款入口在聊天 TransferCard；authStatus 不泄露默认口令状态；getVisitorToken 必须出示原令牌、过期行不删。改口径跑 `scripts/test-v241-security.mjs`。

- 一行嵌入 SDK（/embed.js）：生成器 `server/src/embed.ts`（runner 下发时烘焙 settings.embed 样式，no-cache），悬浮层 Shadow DOM + iframe 访客窗 `/?juzhong-embed=1`（仅此 URL 放开 frame-ancestors *，工作台仍 'self'）；嵌入模式前端只渲染 EmbedVisitor 且 api.ts 剥离 sessionToken 只走 visitorToken；未读/邀请 postMessage 双向只认对方窗口+origin；getVisitorConfig 只下发展示字段无密钥；saveSettings 的 embed 可选、旧客户端不带时保留原样式。改口径跑 `scripts/test-embed.mjs`。

- 中危安全（v2.5.1，迁移 0028）：落库密钥（支付 apiKey 列、settings JSON 的微信/QQ/验证码/httpTools.authValue/licenceCode）经 `server/src/secret-core.ts` AES-256-GCM 加密（enc:v1: 前缀，主密钥 .env SECRET_ENCRYPTION_KEY 或 data/.master-key 0600，永不进日志/health/仓库）；settings 写路径必须走 persistSettings（统一加密）、读路径 loadSettingsRaw 先解密再过 schema、旧明文读到自动迁移，解密失败返回空串不砖化。/blobs 直链须 HMAC 签名+过期（getUrl 下发、runner 校验、无签名/篡改/过期 404），消息落库只存无签名 /blobs/<key>、getConversation 读时现签。AI 配额在 runner 推理单点：LLM_DAILY_LIMIT（默认 5000，ai_usage 落库条件递增）/LLM_PER_MINUTE_LIMIT（120）/LLM_MAX_CONCURRENT（8），0=不限，超限抛错走业务降级，/health ai 字段报用量。权限：头像仅本人/管理员、拉黑仅接待人/管理员、listBlocklist 与 checkUpdate 仅管理员、getPayConfig 商户号仅管理员。专业版补齐：moveTriggerRule/clearTriggerLogs(triggers)、sampleConversation(aiQa)、confirmAfterSaleVoucher/exportLedgerCsv(funds)、getLiveKitToken(calls)、getVisitorHistory(visitorMonitor)；只读存量（资金列表/触发器规则日志/技能组/客户字段值/通话历史）与通话接听信令不拦截。改口径跑 `scripts/test-v242-security.mjs`。

- 意图打标/主动邀请（v2.6.0，调研见 `docs/RESEARCH-20261214.md`）：访客意图自动打标在 visitorSend 所有状态分支前统一执行（visitorStart 不带首问，首问必经 visitorSend），原创关键词规则 `INTENT_RULES`（退款/物流/发票/登录账号/价格咨询/售后维修/投诉/合作加盟，中文子串+英文词边界）命中给会话 tags 合并加「意图:<类目>」，去重、不覆盖人工标签、单会话意图标签上限 3 个（规则顺序即优先级）；开关 `settings.intentAutoTag` 默认开，旧 settings 无字段默认开、saveSettings 旧客户端不带时保留原值，管理端开关在「基础与聊天窗口」；工作台标签展示/筛选复用现有 tags。悬浮停留主动邀请：`settings.embed.proactiveDelaySec`（0=关闭，默认 30，0–600）/`proactiveText`（默认「您好，有什么可以帮您？」，≤60 字），旧 settings 兼容默认、旧客户端保存 embed 缺此二字段保留原值（embedSaveSchema）；embed.js 停留达延迟且未打开过聊天、未关闭过气泡、无未读/邀请气泡在显、非 hide/autoOpen 时弹一次，点 × 关闭后本会话不再弹（sessionStorage key=`juzhong-proactive-dismissed:<hostname>:<channelId>`），`data-proactive-delay`/`data-proactive-text` 逐站覆盖；管理端「网站嵌入」两字段+预览气泡+生成代码非默认才写 data 属性。改口径跑 `scripts/test-v260.mjs`（含 embed 主动邀请假 DOM 运行时），嵌入 SDK 其他口径仍跑 `scripts/test-embed.mjs`。

- 交付完整性（v2.7.0）：每次自动/手动备份生成同时间戳校验清单 `juzhong-<stamp>.manifest.json`（数据库+blobs 包大小与 SHA-256、版本、masterKeyIncluded:false），随轮转清理、配异地同步时一并上传（/health backup.manifest 与 backup.remote.manifest）；主密钥故意不进备份，/health backup.masterKey 明示 present/includedInBackup:false，换机恢复须单独带走 data/.master-key 或 .env SECRET_ENCRYPTION_KEY。管理员手动备份 `POST /admin/backup`（x-session-token 头，只认管理员且初始密码已改，普通客服/访客拒绝；BACKUP_ENABLED=false 时 409）；同秒已有备份时等下一秒再备，防清单哈希对应旧库。改口径跑 `scripts/test-v270-delivery.mjs`（全新安装→强制改密拦截→访客/客服/工单→手动备份清单校验→换目录恢复完整性）。

- 登录页紧凑化（v2.7.1）：桌面品牌区 330px、卡片 max-w-420/p-5、输入 h-9、移动头图 h-14，整页约原一半高；改登录页保持一屏看全，不要再堆高。

- 审计修复（v2.7.3）：取消公开默认管理员口令，初始密码取 `INITIAL_ADMIN_PASSWORD`（≥10 位）或随机生成落盘 `data/initial-admin-password.txt`（0600）+日志打印，测试脚本 spawn 须注入该 env；`/health` 公开只回 ok/version/uptime，细项须管理员会话或 `HEALTH_DETAIL_TOKEN`（测试 fetch 带 x-health-token）；`getSettings` 非管理员脱敏（httpTools/验证码与更新地址/AppId/支付商户号/授权客户/memberLevels/他人坐席账号不下发）；嵌入白名单 `settings.embed.allowedOrigins`（空=任意，填了 runner 按此下发 frame-ancestors，保存时 origin 格式校验、旧客户端不带保留）；登录与验证码防枚举同文案、验证码频控按 target 全 purpose+每日 10 次；记住登录 7 天；auth/visitor-sensitive 限流默认 30/min；SSRF 补 TEST-NET/192.0.0.0/24/6to4/Teredo/整数 IP。改口径跑 `scripts/test-v273-security.mjs`。

- 可靠性（v2.7.4，迁移 0029）：settings 修订号乐观并发——`settingsRevision` 仅 saveSettings 成功时 +1，带修订号的客户端与服务端不一致回 409 拒绝整包覆盖，旧客户端不带兼容放行；所有 settings 落库经进程内写队列串行，内部小变更（轮流分配指针/试用起始/旧明文密钥迁移）走 `mutateSettings`/`scheduleSettingsMaintenance` 重读最新再最小变更，禁止读路径整包回写旧快照。消息发送幂等：visitorSend/agentSend 可带 `clientMessageId`，同会话同 id 只落一条（`messages.client_msg_id` 部分唯一索引），重试不重复跑 AI/触发器/未读，旧客户端不带行为不变；前端每次发送生成 id、敏感词确认重发复用。备份原子发布：DB 备份 VACUUM INTO 临时文件→integrity_check→fsync→rename，清单同理，残留 `.tmp-*` 备份时清理。前端：`client/build.mjs` 开 splitting（recharts/livekit 独立 chunk，首屏主包 ~835KB），弹窗统一 `useModalFocus`（聚焦/Tab 陷阱/Esc/焦点还原），Toast 按文案分级（失败 alert+长停留），`--dim` 对比度 ≥5.4:1。改口径跑 `scripts/test-v274-reliability.mjs`。

- 数据一致性/对账/路由（v2.7.5）：资金多步写走 `withSyncTransaction` 同步事务（bun:sqlite 单连接，事务回调内禁止 await/网络/文件 IO，防并行动作语句串入事务被误提交/回滚；只用 Drizzle `.all()`/`.run()` 同步执行）。已事务化：addMessage（消息+会话 updatedAt）、建订单防重、建售后（额度校验+售后单+账本）、凭证确认、售后/转账渠道打款的前置状态与结果落账（渠道网络调用在事务外）、聊天转账创建/领取/退回/确认收款/过期。账本核心为同步版 `addLedgerTx`/`setLedgerStatusTx`/`latestLedgerTx`/`refreshTransactionStatusTx`，新增资金写路径必须组合进事务、禁止逐条 await 落库。本地对账 `reconcileFunds`（管理员+专业版，只读登记 runner READ_ONLY）：查已完成售后/已支付转账缺账本、账本孤儿、订单状态不一致、售后超额、凭证重复、processing 超 30 分钟未落账，上限 200 项 truncated 明示；只查本系统数据，渠道账单对账需商户资质不伪造。前端路由历史：主页面 hash `#/页面`（VIEW_KEYS 白名单，parseViewHash），navigate push、纠正 replace、popstate/hashchange 切页，设置未保存拦截覆盖后退（hash 推回+确认弹窗），深链登录直达、普通客服误入纠正回工作台；嵌入访客窗不走此路由。改口径跑 `scripts/test-v275-consistency.mjs`。

- 更新回滚含数据库/备份校验（v2.7.6）：在线更新安装前 `snapshotDatabaseForUpdate` 给数据库 VACUUM INTO 快照进 `data/updates/backup-<当前版>/juzhong.db`（integrity+fsync+SHA-256，快照失败取消安装；无库文件记 absent 只恢复程序）；pending 标记带 dbSnapshot。看护回滚先 `pm2 stop` 再整体恢复 bundle/public/migrations（migrations 必须删新版新增文件，防快照库重跑新迁移）+ 验快照哈希后恢复数据库（删 -wal/-shm），失败版库另存 `failed-db-<版本>-<时间戳>.db`，失败记录带 dbRestored/dbNote/failedDbPreserved；快照哈希不符只恢复程序如实记录。`data/updates` 只保留最近一次回滚备份，旧 backup-* 安装时清理。替换中途失败（新版未启动、库未触碰）只恢复程序+migrations。备份校验 `POST /admin/backup/verify`（管理员会话，可选 stamp）：清单逐文件大小/SHA-256、DB integrity/foreign_key/核心表计数、blobs tar.gz 流式验头校验和与路径安全、隔离演练目录打开备份库（不碰线上、用完删），结果逐项返回且最近一次进 /health 细项 backup.verify。改口径跑 `scripts/test-v276-rollback-backup.mjs`（含假 PM2/假更新服务坏版回滚演练）。

- 审计修复（v2.7.7）：知识库导入解压流式限读（`inflateCapped` 单流 16MB、PDF 多流累计 40 万字截断，非法 XML 实体码点替换不抛错）；防枚举补齐——loginWithCode/resetPasswordWithCode 未知/停用账号与验证码错误同文案，consumeVerificationCode 全错误同文案，未知账号走 `burnPasswordHashTime` 等价 PBKDF2 防时序枚举；畸形百分号编码 safePublicPath//blobs 不抛 URIError；LLM 响应 2MB、更新检查 512KB 流式限读；blobs.put 原子发布（tmp+fsync+rename）；/admin/backup* 跨站 Origin 校验（crossSiteRejected）；HEALTH_DETAIL_TOKEN 恒时比较；过期 sessions/7 天前 verification_codes 每小时清理（visitor_tokens 过期行保留防枚举）。改口径跑 `scripts/test-v277-audit.mjs`。管理端登录页未动（本轮零前端改动）。
- 审计修复（v2.7.8）：ensureDefaultAdmin 进程内共享同一次创建（并发首访不双建/不覆写初始密码文件，失败清 in-flight 允许重试）；touchActivity 原子 upsert（onConflictDoUpdate，跨会话并行不撞主键）；懒扫描条件更新——releaseStaleForConversation（id+active+原接待人，returning 无改动不发消息/事件/通知）、reflowExpiredSnoozes（id+snoozed+原 snoozedUntil）、expireStaleInvites/pruneOfflineVisitors（pending 条件置过期、离线条件删除后才记事件）；decodeHtmlEntities 非法码点替换（与 decodeXmlEntities 同口径）；getConversation 图片 decodeURIComponent 失败按无图；privileged unzip inflateRawSync maxOutputLength=声明大小；deliverVerificationCode 只允许 http/https 且 redirect manual（3xx 按发送失败）；runner 每小时清 7 天前 call_signals；client api.ts 增量缓存上限淘汰（列表 20/详情 30，消息/事件按 id 截 1000/100，事件倒序不可按插入序淘汰）。改口径跑 `scripts/test-v278-audit.mjs`。管理端登录页未动。

- 售卖增量（v2.7.9）：D8 定版——closed 会话访客再发消息重新开启同一会话转 waiting（系统消息「对话已重新开启，等待客服接入」、上下文保留），访客端 convEnded 文案明示「发消息可重新开启」，不要改成拦截丢消息；官网价格页购买流程五步（选套餐→商务咨询 lux-3557@muse.ai→付款→发授权码→部署交付，在线支付未开通如实标注人工确认发码）；交付 SOP `docs/购买与交付流程.md`。改口径跑 `scripts/test-v279-sales.mjs`。
- 审计修复（v2.7.10）：sendVerificationCode 频控先行、不该发也落已作废标记行（防两次请求探注册）；changeAccountPassword/Phone/Email/setTwoFactorEnabled 进 runner AUTH_ACTIONS 限流。updateConversation 不带 intent 的 assignee 与 executeMacro 的 assignee 一律 assertAssignable（自接 selfAccept 口径），宏敏感词/状态校验在任一步执行前、宏 snoozed 写 +1 小时到期，snoozeUntil 须未来；rejectTransfer 已关闭会话拒绝；retryMessage 只认 agent 消息+当前接待人/管理员。listTickets 事件只查本页工单最近 3000 条、getCallSignals 增量条件进 SQL；getLiveKitToken 仅 ringing/accepted。更新检查/下载重定向逐跳 validateUpdateUrl、内网段补 CGNAT/文档/映射；迁移事务异常 exit(1) 拒绝启动；每小时清 180 天前 visitor_events/已处理 visitor_invites/已读 agent_notifications。前端 sdk-client 长动作（visitorSend/AI/导入/宏/批量/更新等）超时 65 秒、其余 30 秒。改口径跑 `scripts/test-v2710-audit.mjs`。管理端登录页未动。
- 审计修复（v2.7.11）：已关闭会话客服侧一律不静默复活——agentSend/sendImageMessage(agent)/autoAssign/executeMacro/updateConversation intent=accept|transfer 对 closed 拒绝（agentSend 幂等重试先返回原结果不受拦）；显式改状态 reopen 留「对话已重新开启」系统消息、重复关闭不重复刷结束消息；访客再发重开（D8）不变。saveTicket 访客新建 status/priority 服务端固定待处理/普通，客服口径不变。SSE 长期令牌不进 URL：POST /events/ticket（x-session-token/x-visitor-token 头+跨站校验）换 60 秒一次性票（只存哈希、消费即删、上限 2000），GET /events 只认 ?ticket=，旧 ?token= 拒绝回退轮询；前端 connectSse 换票订阅、断线换新票重连（连败 3 次放弃走轮询）。listConversations 预览/searchText 按会话窗口函数取最近 50 条（非末条 substr 500），不再全局 limit 1000 被单会话占满。改口径跑 `scripts/test-v2711-audit.mjs`。管理端登录页未动。
- UI 重构（v2.7.11）：设计令牌唯一源 `client/src/theme.css`（颜色/字号/间距/圆角/阴影/状态色/布局宽度，规范 `docs/DESIGN-SYSTEM.md`），官网同族令牌对齐；按钮底用 `--accent-bg`（深色白字对比度），`--accent` 只作文字/链接色；组件禁止裸色值（品牌色除外）；登录页尺寸定版不动。改令牌/框架跑 `scripts/test-v2711-ui.mjs`。
- 审计修复（2026-12-17，未发布，基于 v2.7.11）：满意度只能访客在会话结束时/后评一次，客服侧代评、处理中先评、重复改分一律拒绝。listConversations 全量模式 bucket/tag/starredOnly 筛选下推 SQL（增量模式保持 removedIds 口径不变），全量超 200 条 sync.truncated 明示。已关闭会话 createChatTransfer 拒绝（先于支付未配置报错）、updateConversation 静默改派/暂停拒绝（显式改状态重开可同时指派）、不存在会话不报假成功。改口径跑 `scripts/test-audit-20261217.mjs`。管理端登录页未动。

- 审计/体验修复（v2.7.12）：SSE 票绑定换票身份（只存令牌哈希），换票/消费/15 秒心跳三处复检（客服须启用且已改初始密码），单身份未用票上限 10（429）；`optionalAuthStrict` 供业务身份判定，强制改密会话不得冒充客服。closed 补齐 retryMessage/status=snoozed 拒绝；幂等键落库加 visitor:/agent: 前缀隔离（旧无前缀按 sender 兼容）；访客发图查黑名单；访客同会话未关闭工单上限 5、关联会话不存在拒绝，访客模式 saveTicket/updateConversation/recallMessage 走 visitor-sensitive 限流；getVisitorToken 会话不存在与令牌无效同文案 401。暂停回流只扫到期行、占用释放/等待超时按 updatedAt 升序、listPhrases 团队/个人分开取数、suggestReply 可见范围下推 SQL、getCustomerTimeline 定向查询。前端 SSE 退避重连 3s→30s 不设上限（仅 404/401/403 停，取代 v2.7.11 连败 3 次放弃口径），换票 10s 超时、重连成功 onInvalidate 补漏；长动作 65s 清单补导入确认/撤销、导出、对账、打款、验证码、发图、演示加载，超时文案明示可能已生效。改口径跑 `scripts/test-v2712-audit.mjs` + `scripts/test-v2712-ui.mjs`。管理端登录页未动。

- AI 知识闭环（v2.7.12，迁移 0030）：knowledge.aliases JSON 数组别名问法（≤5，rankKnowledgeScored 检索+提示词带问法，saveKnowledge 不带 aliases 保留原问法）；unmatched_questions 由 visitorSend 在 AI 未命中（no_match）/低置信（low_confidence，问题重叠为 0 或覆盖率<0.3 且无整句加分）/知识库为空（kb_empty）时记录，规范化去重、同会话 10 分钟重复不计数、ignored 保持忽略、resolved 又未命中重开；访客转人工/投诉/触发器自动回复不记。faq_candidates 历史对话提炼（近 30 天非演示对话问答对分组），模型可用走模型、未配置/失败降级本地规则并标注 sourceType=local_rule+notice，审核通过才入知识库、驳回不复活、重复审核拒绝。管理动作 listUnmatchedQuestions/listFaqCandidates 登记 runner READ_ONLY，其余走全局写锁。备份 runBackup 串行队列排队（手动撞自动不再 409，失败回 500）。改口径跑 `scripts/test-v2712-kb-loop.mjs`；v276 测试动态版本号（package.json 当前版+patch+1 坏版）+备份重试+快照路径 backup-<当前版>，v277/v278 清理样本插入后重启断言。管理端登录页未动；微信/QQ/在线支付未配置状态不变。
