import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  data: text("data").notNull(),
  // 支付渠道配置（迁移 0014）：none 未配置 / wechat 微信支付 / alipay 支付宝。
  // pay_api_key 为商户密钥，只存服务端，任何读取动作都不回显明文。
  payProvider: text("pay_provider", { enum: ["none", "wechat", "alipay"] }).notNull().default("none"),
  payMerchantId: text("pay_merchant_id").notNull().default(""),
  payApiKey: text("pay_api_key").notNull().default(""),
});

export const conversations = sqliteTable("conversations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  visitorName: text("visitor_name").notNull(),
  contact: text("contact").notNull().default(""),
  channel: text("channel").notNull().default("网站"),
  status: text("status", { enum: ["bot", "waiting", "active", "closed", "snoozed"] })
    .notNull()
    .default("bot"),
  // 会话优先级（迁移 0021）：低/普通/高/紧急，供触发器「设置优先级」动作使用
  priority: text("priority", { enum: ["低", "普通", "高", "紧急"] }).notNull().default("普通"),
  // 暂停到期时间：status=snoozed 时有效，到期后 listConversations 懒回流为 waiting 并清空
  snoozedUntil: integer("snoozed_until", { mode: "timestamp_ms" }),
  assignee: text("assignee").notNull().default(""),
  // 当前接待客服接手该会话的时间（迁移 0016）：占用提示与抢接确认里的「已处理多久」
  // 由此算出；接待人变更时更新，接待人清空/会话离开进行中时清空
  handledAt: integer("handled_at", { mode: "timestamp_ms" }),
  // 分配详情（迁移 0031）：为什么派给当前接待人。assign_reason 为机器
  // 口径（round_robin/priority/returning_customer/self_accept/transfer/
  // manual_assign/macro/trigger/takeover/transfer_accept/transfer_reject），
  // assign_detail 为给客服看的人话说明（候选人数/接待量/排除原因等），
  // assigned_at 为本次分配时刻。接待人清空时三者一并清空，旧会话为空。
  assignReason: text("assign_reason").notNull().default(""),
  assignDetail: text("assign_detail").notNull().default(""),
  assignedAt: integer("assigned_at", { mode: "timestamp_ms" }),
  unread: integer("unread").notNull().default(0),
  // 双向已读回执水位（迁移 0048，v4.1.9）：agent_read_message_id
  // =接待客服已读到的最大消息 id，visitor_read_message_id=访客
  // 已读到的最大消息 id；只进不退、服务端钳制到真实可见消息，
  // 对方据此在己方最后一条消息下显示「已读」。存量会话迁移时
  // 按历史消息回填（视为已读，不让旧消息上线即假报未读）。
  agentReadMessageId: integer("agent_read_message_id").notNull().default(0),
  visitorReadMessageId: integer("visitor_read_message_id").notNull().default(0),
  tags: text("tags").notNull().default(""),
  note: text("note").notNull().default(""),
  satisfaction: integer("satisfaction"),
  // 满意度留言（迁移 0024）：访客评分时可选填的一句话评价
  satisfactionComment: text("satisfaction_comment").notNull().default(""),
  // 置顶/星标（迁移 0024）：团队共享标记，置顶会话在列表排最前
  pinned: integer("pinned").notNull().default(0),
  starred: integer("starred").notNull().default(0),
  sourcePage: text("source_page").notNull().default(""),
  // 来源活动归因（迁移 0062，v4.4.7）：建会话时由服务端从
  // 来源页 URL 的 utm_source/utm_medium/utm_campaign 解析
  // 落库（唯一口径 parseUtmAttribution），供资料区、搜索、
  // 统计与导出按投放活动归因；无标记/存量会话为空串，
  // 访客模式不下发（内部运营归因）。
  utmSource: text("utm_source").notNull().default(""),
  utmMedium: text("utm_medium").notNull().default(""),
  utmCampaign: text("utm_campaign").notNull().default(""),
  // 指定技能组单独存放，不再塞进客户备注 note
  routingGroup: text("routing_group").notNull().default(""),
  // 会员标识：访客接入时传入的会员 ID（询前表单可填），工作台列表/档案展示
  memberId: text("member_id").notNull().default(""),
  // 访客身份签名验证（迁移 0057，v4.4.0）：1=建会话时会员
  // 标识/姓名/联系方式经商家服务端 HMAC 签名校验通过；
  // 0=自报身份（未开启验证、匿名咨询或存量会话）。开启
  // 验证后未验证会话不继承会员等级，客服资料区明示。
  identityVerified: integer("identity_verified").notNull().default(0),
  // 访客语言（迁移 0032，v2.8.0）：建会话时归一化的访客窗语言，
  // 欢迎语/触发器自动回复按此取文案；旧会话默认 zh-CN
  locale: text("locale").notNull().default("zh-CN"),
  // 演示标记：1=载入演示数据产生，不进统计/客户汇总，可一键清除
  isDemo: integer("is_demo").notNull().default(0),
  // 转人工摘要：访客原问题 / AI 已给答案（没有则「未给出答案」）/ 转接原因 / 转接时间
  handoffQuestion: text("handoff_question").notNull().default(""),
  handoffAiAnswer: text("handoff_ai_answer").notNull().default(""),
  handoffReason: text("handoff_reason").notNull().default(""),
  handoffAt: integer("handoff_at", { mode: "timestamp_ms" }),
  // 交接摘要（迁移 0033，v2.8.1）：JSON 五字段（诉求/已尝试/情绪意图/
  // 关键信息/待办）；source=model 模型生成 / local_rule 本地规则提炼
  // （无模型时诚实标注）/ manual 人工编辑确认
  handoffSummary: text("handoff_summary").notNull().default(""),
  handoffSummarySource: text("handoff_summary_source").notNull().default(""),
  handoffSummaryConfirmedBy: text("handoff_summary_confirmed_by").notNull().default(""),
  handoffSummaryConfirmedAt: integer("handoff_summary_confirmed_at", { mode: "timestamp_ms" }),
  // AI 会话摘要：关闭时尽力生成（要点/待办/情绪三段），客服可手动编辑；生成失败留空
  aiSummary: text("ai_summary").notNull().default(""),
  aiSummaryUpdatedAt: integer("ai_summary_updated_at", { mode: "timestamp_ms" }),
  // 重复会话合并（迁移 0053，v4.3.2）：merged_into_id 非空 =
  // 本会话已并入保留会话（消息/备注/工单/关注/提醒已迁走），
  // 状态恒 closed、不进列表/计数/统计/导出、不可重开或再发
  // 消息；行保留作审计痕迹与访客侧合并提示。merged_by 为
  // 操作客服姓名（访客模式不下发）。
  mergedIntoId: integer("merged_into_id"),
  mergedAt: integer("merged_at", { mode: "timestamp_ms" }),
  mergedBy: text("merged_by").notNull().default(""),
  // 会话结单小结（迁移 0087，v4.7.3）：已结束会话由接待
  // 客服/管理员填结构化咨询分类（认 settings.wrapupCategories
  // 清单）与处理结果（服务端固定枚举），供统计页分类/结果
  // 分布与解决率；空=未填。重开进入新一轮随旧评价一并
  // 清空，访客模式不下发（内部运营分类）。
  wrapupCategory: text("wrapup_category").notNull().default(""),
  wrapupOutcome: text("wrapup_outcome").notNull().default(""),
  wrapupBy: text("wrapup_by").notNull().default(""),
  wrapupAt: integer("wrapup_at", { mode: "timestamp_ms" }),
  // 久未回复升级提醒认领键（迁移 0094，v4.8.1）：
  // "<首封未回复访客消息 id>:<阶段 1|2>"，同一轮待
  // 回复每阶段只提醒一次（条件更新认领防并发重复）；
  // 新一轮待回复首封消息 id 不同，旧键自动失效不误报
  // 阶段。空=本轮未提醒。访客模式不下发阶段。
  unansweredAlertKey: text("unanswered_alert_key").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  sender: text("sender", { enum: ["visitor", "ai", "agent", "system"] }).notNull(),
  // 客服消息署名（迁移 0068，v4.5.4）：sender=agent 时记实际
  // 发送客服姓名（文本/卡片/图片/表情/文件/语音/宏/定时投递
  // 同口径，认登录账号不认前端传入）；访客/AI/系统恒为空串，
  // 存量消息为空串时前端按当前接待人兜底不冒充署名。转接后
  // 前任客服消息仍署原名，改名连带、移除成员保留作审计痕迹。
  agentName: text("agent_name").notNull().default(""),
  body: text("body").notNull(),
  // 消息类型（迁移 0015）：text 文本 / image 图片（含小聚表情，image_url 为
  // blobs 可访问地址或 sticker:<表情名>，body 为「[图片]」/「[表情]」预览文案）
  kind: text("kind", { enum: ["text", "image", "product_card", "order_card", "file", "voice"] }).notNull().default("text"),
  imageUrl: text("image_url").notNull().default(""),
  // 文件消息（迁移 0047，v4.1.8）：kind=file 时 file_url 存无签名
  // /blobs/chat-files/<会话>/<随机名>.<扩展名>（读时现签下载地址，
  // 原文件名不进存储路径防路径穿越/重名覆盖），file_name 为清洗后
  // 原文件名（展示/下载名），file_size 字节数；body 存「[文件] 文件名」
  // 摘要供列表预览/搜索/导出/旧客户端兜底。
  fileName: text("file_name").notNull().default(""),
  fileSize: integer("file_size").notNull().default(0),
  fileUrl: text("file_url").notNull().default(""),
  // 语音消息（迁移 0067，v4.5.3）：kind=voice 时音频落
  // /blobs/chat-voice/<会话>/<随机名>.<扩展名>，复用上面
  // file_name/file_size/file_url 三列（读时现签播放地址），
  // voice_duration_sec 为录制端上报时长秒数（1-120，服务端
  // 只做范围校验不解码音频）；body 存「[语音] N秒」摘要供
  // 列表预览/搜索/导出/引用兜底。非语音消息恒为 0。
  voiceDurationSec: integer("voice_duration_sec").notNull().default(0),
  // 商品/订单卡片快照（迁移 0035，v2.8.5）：访客侧卡片协议校验后的
  // JSON；body 同步存文本摘要，旧客户端/列表预览/搜索按摘要兜底
  cardJson: text("card_json").notNull().default(""),
  // 敏感词命中（迁移 0016）：本条消息命中的敏感词，多个用「、」分隔；访客消息命中时客服侧标红提醒
  sensitiveHits: text("sensitive_hits").notNull().default(""),
  // 送达状态：sent=已送达，failed=未送达（failure_reason 写明原因，如内容被拦截）
  deliveryStatus: text("delivery_status", { enum: ["sent", "failed"] }).notNull().default("sent"),
  failureReason: text("failure_reason").notNull().default(""),
  // 未送达原因分类（迁移 0031）：blocked_content 内容被拦截 /
  // platform_unavailable 平台不可用 / channel_unconfigured 渠道未配置 /
  // visitor_unreachable 访客不可达 / network 网络异常 / unknown 未知；
  // 已送达为空。旧数据为空时读取侧按 failure_reason 文案推导分类。
  failureCategory: text("failure_category").notNull().default(""),
  // AI 回答依据来源（如「知识库：退款政策」）；未命中知识条目时为空字符串，不编造来源
  sourceRef: text("source_ref").notNull().default(""),
  // 引用回复（迁移 0024）：被引用消息 id + 发送时快照（正文截断/发送方），
  // 原消息被撤回时快照一并清空，不留已撤回内容
  quotedMessageId: integer("quoted_message_id"),
  quotedBody: text("quoted_body").notNull().default(""),
  quotedSender: text("quoted_sender").notNull().default(""),
  // 引用署名快照（迁移 0068，v4.5.4）：引用客服消息时记其
  // 发送客服姓名，引用气泡不拿当前接待人冒充；原消息撤回
  // 时随引用快照一并清空，改名连带。
  quotedAgentName: text("quoted_agent_name").notNull().default(""),
  // 撤回时间（迁移 0024）：非空表示已撤回，正文已清空、只显示「已撤回」
  recalledAt: integer("recalled_at", { mode: "timestamp_ms" }),
  // 消息编辑留痕（迁移 0069，v4.5.5）：发送后 5 分钟内
  // 原发送者可编辑文本消息，edited_at 为最近编辑时刻
  // （空=未编辑）、edit_count 为编辑次数、original_body
  // 为首次编辑前的原文（只对客服下发作举证留痕，访客
  // 模式恒为空；多次编辑不覆盖首次原文；撤回时随正文
  // 一并清空）。窗口锚定 created_at 不随编辑顺延。
  editedAt: integer("edited_at", { mode: "timestamp_ms" }),
  editCount: integer("edit_count").notNull().default(0),
  originalBody: text("original_body").notNull().default(""),
  // 实时互译译文原文（迁移 0120，v4.9.18）：客服回复经
  // 机器翻译发送时 body 存译文、translation_original_body
  // 存客服原文，source/target 记语言对；访客（本会话）与
  // 客服可查原文，他人不可见；撤回同步清空三列。非译文
  // 消息三列恒为空串。
  translationOriginalBody: text("translation_original_body")
    .notNull().default(""),
  translationSourceLocale: text("translation_source_locale")
    .notNull().default(""),
  translationTargetLocale: text("translation_target_locale")
    .notNull().default(""),
  // 发送幂等键（迁移 0029）：客户端每次发送生成的 clientMessageId，
  // 同会话内唯一（部分索引，空串=旧客户端不去重）
  clientMsgId: text("client_msg_id").notNull().default(""),
  // 图片文字提取（迁移 0036，v2.8.9）：本系统无内置 OCR，访客图片经
  // 管理员自备 OCR Webhook 提取；ocr_status 状态机见 app-integration.ts，
  // 未启用/未配置如实记 disabled/not_configured，ocr_text 不编造。
  ocrText: text("ocr_text").notNull().default(""),
  ocrStatus: text("ocr_status").notNull().default(""),
  ocrAt: integer("ocr_at", { mode: "timestamp_ms" }),
  // AI 回答反馈（迁移 0046，v4.1.7）：访客对知识库/引导流程 AI
  // 回答点「有帮助/没解决」；空=未反馈。没解决在 AI 接待中转人工
  // 并把原问题记入未匹配问题（reason=ai_unhelpful）进知识闭环。
  aiFeedback: text("ai_feedback", { enum: ["", "helpful", "unhelpful"] })
    .notNull().default(""),
  aiFeedbackAt: integer("ai_feedback_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  // 消息变更时刻（迁移 0044，v3.9.6）：撤回/引用快照清空/送达重发/
  // OCR 状态落库/附件清理等改旧消息时更新；详情增量同步据此把
  // 近期变更的旧消息一并下发，禁止只按 id 增量（撤回内容会在
  // 对方屏幕残留到 30 秒全量校准）。新建消息与 createdAt 同刻。
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const knowledge = sqliteTable("knowledge", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  category: text("category").notNull().default("通用"),
  // 别名问法（迁移 0030）：JSON 字符串数组，最多 5 条；未匹配问题
  // 「加为问法」落这里，RAG 检索与提示词都带上，提高同义问法命中
  aliases: text("aliases").notNull().default("[]"),
  // FAQ 图片附件（迁移 0033，v2.8.1）：无签名 /blobs/<key> 路径，
  // AI 命中该条目作答时主动随答案发一条图片消息；空=无附件
  imageUrl: text("image_url").notNull().default(""),
  enabled: integer("enabled").notNull().default(1),
  // 有效期（迁移 0050，v4.2.4）：活动/价格/政策类知识到期
  // 后 AI 不再检索作答（访客 AI 与客服建议回复同口径），
  // 条目保留待管理员改期/改答案；空=长期有效，存量默认空。
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  hits: integer("hits").notNull().default(0),
  // 最近命中时刻（迁移 0060，v4.4.4）：访客 AI 实际作答命中与
  // 自助问答展开查看统一经 recordKnowledgeHit 写入；空=升级前
  // 未记录（hits>0 时为历史命中、时刻未知，不冒充从未命中）。
  lastHitAt: integer("last_hit_at", { mode: "timestamp_ms" }),
  // 可见范围（迁移 0075，v4.6.1）：public=公开（访客 AI
  // 与自助问答可检索作答，存量默认）；internal=仅内部
  // （底价/审批门槛等内部口径，只供客服 AI 建议与
  // 工作台搜索参考，访客侧一律不检索/不下发/不计数）。
  visibility: text("visibility", { enum: ["public", "internal"] })
    .notNull().default("public"),
  // 适用语言（迁移 0103，v4.9.1）：空=通用/不限语言
  // （存量默认、行为不变）；非空认访客 8 种语言枚举
  // （zh-CN/en/zh-TW/ja/ko/es/fr/de），访客 AI/
  // 自助问答/客服建议只检索通用与访客语言一致的
  // 条目，英文政策不再答给中文访客、反之亦然。
  locale: text("locale").notNull().default(""),
  // 演示标记：1=模板问答（载入常用模板/演示数据），用户改过内容后清零
  isDemo: integer("is_demo").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 知识库文档导入记录（迁移 0019 建表、0027 整批撤销）：每次文件导入记
// 一条，含文件名、条目总数、新增/跳过/覆盖数、操作人与时间；v2.3.0 起
// 逐条快照存 knowledge_import_items，管理员可整批撤销（删本批新增、
// 还原被覆盖条目，导入后人工改过/已删的保留并如实计数）。
// detailSaved=0 为旧版本记录（未存快照），不可整批撤销。
export const knowledgeImports = sqliteTable("knowledge_imports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fileName: text("file_name").notNull(),
  totalEntries: integer("total_entries").notNull().default(0),
  importedCount: integer("imported_count").notNull().default(0),
  skippedCount: integer("skipped_count").notNull().default(0),
  overwrittenCount: integer("overwritten_count").notNull().default(0),
  operator: text("operator").notNull().default(""),
  detailSaved: integer("detail_saved").notNull().default(0),
  undoneAt: integer("undone_at", { mode: "timestamp_ms" }),
  undoneBy: text("undone_by").notNull().default(""),
  undoRemovedCount: integer("undo_removed_count").notNull().default(0),
  undoRestoredCount: integer("undo_restored_count").notNull().default(0),
  undoKeptCount: integer("undo_kept_count").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 导入明细快照（迁移 0027）：action=import 本批新增 / overwrite 覆盖已有；
// beforeJson 覆盖前快照（新增为空），afterJson 导入后快照，撤销时与当前
// 内容比对判断是否被人工改过。跳过的条目不落明细。
export const knowledgeImportItems = sqliteTable("knowledge_import_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  importId: integer("import_id").notNull(),
  knowledgeId: integer("knowledge_id").notNull(),
  action: text("action", { enum: ["import", "overwrite"] }).notNull(),
  beforeJson: text("before_json").notNull().default(""),
  afterJson: text("after_json").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 知识条目版本历史（迁移 0051，v4.2.7）：数据库触发器在
// knowledge 内容字段被改动/条目被删时自动留修改前快照
// （命中数递增不留档、演示模板不留档），全部写入口同
// 口径；管理员可查看并恢复任一旧版，误删条目可按原编号
// 找回。operator 手动保存/删除/恢复回填，导入等批量操作
// 留空。快照 JSON 含问题/答案/分类/别名/图片/启停/有效期/可见范围（v4.6.1）/适用语言（v4.9.1）。
export const knowledgeVersions = sqliteTable("knowledge_versions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  knowledgeId: integer("knowledge_id").notNull(),
  action: text("action", { enum: ["update", "delete"] }).notNull(),
  snapshotJson: text("snapshot_json").notNull(),
  operator: text("operator").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 未匹配问题工作流（迁移 0030）：AI 未命中/低置信/知识库为空时
// 记录访客问题，按规范化文本去重计数；同会话 10 分钟内重复问
// 不重复计数（防刷屏）。status: pending 待处理 / ignored 已忽略
// （可找回）/ resolved 已新建 FAQ 或加为问法。
export const unmatchedQuestions = sqliteTable("unmatched_questions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  question: text("question").notNull(),
  normalized: text("normalized").notNull().unique(),
  reason: text("reason", { enum: ["no_match", "low_confidence", "kb_empty", "ai_unhelpful"] })
    .notNull().default("no_match"),
  status: text("status", { enum: ["pending", "ignored", "resolved"] })
    .notNull().default("pending"),
  count: integer("count").notNull().default(1),
  firstAt: integer("first_at", { mode: "timestamp_ms" }).notNull(),
  lastAt: integer("last_at", { mode: "timestamp_ms" }).notNull(),
  lastConversationId: integer("last_conversation_id"),
  relatedConversationIds: text("related_conversation_ids").notNull().default("[]"),
  resolvedKnowledgeId: integer("resolved_knowledge_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 历史对话提炼 FAQ 候选（迁移 0030）：从真实对话提炼的问答候选，
// 人工审核通过才入知识库。sourceType=model 大模型提炼 /
// local_rule 本地规则提炼（未配置模型时如实标注，不假装 AI）。
export const faqCandidates = sqliteTable("faq_candidates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  question: text("question").notNull(),
  normalized: text("normalized").notNull().unique(),
  answer: text("answer").notNull(),
  category: text("category").notNull().default("通用"),
  sourceType: text("source_type", { enum: ["model", "local_rule"] })
    .notNull().default("local_rule"),
  sourceConversationIds: text("source_conversation_ids").notNull().default("[]"),
  occurrences: integer("occurrences").notNull().default(1),
  status: text("status", { enum: ["pending", "approved", "rejected"] })
    .notNull().default("pending"),
  reviewedBy: text("reviewed_by").notNull().default(""),
  reviewedAt: integer("reviewed_at", { mode: "timestamp_ms" }),
  knowledgeId: integer("knowledge_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// AI 知识自学每日自动提炼（迁移 0111，v4.9.9）：
// config 单例（id=1，默认关闭、每日 02:00、回看
// 7 天）；runs 记每次手动/自动运行的来源与计数，
// 自动运行 run_date 部分唯一索引认领防并发重复，
// 候选仍须人工审核才入知识库、绝不自动发布。
export const aiLearningConfig = sqliteTable("ai_learning_config", {
  id: integer("id").primaryKey(),
  enabled: integer("enabled").notNull().default(0),
  runTime: text("run_time").notNull().default("02:00"),
  days: integer("days").notNull().default(7),
  updatedBy: text("updated_by").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const aiLearningRuns = sqliteTable("ai_learning_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  runDate: text("run_date").notNull(),
  trigger: text("trigger", { enum: ["manual", "auto"] }).notNull().default("auto"),
  sourceType: text("source_type", { enum: ["model", "local_rule"] })
    .notNull().default("local_rule"),
  scannedConversations: integer("scanned_conversations").notNull().default(0),
  scannedPairs: integer("scanned_pairs").notNull().default(0),
  created: integer("created").notNull().default(0),
  updated: integer("updated").notNull().default(0),
  skipped: integer("skipped").notNull().default(0),
  skippedSensitive: integer("skipped_sensitive").notNull().default(0),
  notice: text("notice").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// AI 判定依据审计链（迁移 0112，v4.9.10）：每次
// AI 接待判定落一行——结果（已答/转人工）、来源
// （知识库/引导流程/无）、命中知识条目、置信强弱
// （认检索重叠口径，不编造百分比）、匹配分/问题
// 重叠/问题词数、工具名与成败、模型状态、转人工
// 原因。不存访客原文与工具参数/结果，访客不可见；
// 会话删除连带删行。
export const aiDecisionLogs = sqliteTable("ai_decision_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  visitorMessageId: integer("visitor_message_id").notNull().default(0),
  outcome: text("outcome", { enum: ["answered", "transferred",
    "action_pending", "action_confirmed", "action_rejected",
    "action_executed", "action_failed", "action_readonly",
    "action_recovered", "image_recognition",
    "translation", "flow_validation", "flow_dry_run",
    "channel_ai_config"] })
    .notNull().default("answered"),
  sourceType: text("source_type",
    { enum: ["knowledge", "flow", "none", "action_card",
      "image_ocr", "translation", "admin_config"] })
    .notNull().default("none"),
  sourceRef: text("source_ref").notNull().default(""),
  knowledgeId: integer("knowledge_id"),
  confidence: text("confidence",
    { enum: ["strong", "weak", "none", ""] }).notNull().default(""),
  matchScore: integer("match_score").notNull().default(0),
  questionOverlap: integer("question_overlap").notNull().default(0),
  queryTokens: integer("query_tokens").notNull().default(0),
  toolName: text("tool_name").notNull().default(""),
  toolStatus: text("tool_status",
    { enum: ["", "success", "failure", "not_used"] })
    .notNull().default(""),
  modelStatus: text("model_status",
    { enum: ["", "model", "local_fallback", "not_called"] })
    .notNull().default(""),
  handoffReason: text("handoff_reason").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull().$defaultFn(() => new Date()),
});

// 消息翻译缓存（迁移 0113，v4.9.11）：同一条消息同一
// 目标语言只真实调用一次管理员自备翻译 Webhook，
// 正文哈希对不上（编辑后）不复用旧译文；会话删除
// 连带删行。无内置翻译引擎，未配置不产生缓存行。
export const messageTranslations = sqliteTable("message_translations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  messageId: integer("message_id").notNull(),
  sourceLocale: text("source_locale").notNull().default(""),
  targetLocale: text("target_locale").notNull().default(""),
  bodyHash: text("body_hash").notNull().default(""),
  translatedText: text("translated_text").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull().$defaultFn(() => new Date()),
});

// AI 引导流程（迁移 0033，v2.8.1）：管理员维护名称/触发关键词/编号
// 步骤；访客消息命中任一关键词（子串、不分大小写）时 AI 按编号步骤
// 回复并计 hits，优先于知识库检索。steps/trigger_keywords 为 JSON。
export const aiFlows = sqliteTable("ai_flows", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  triggerKeywords: text("trigger_keywords").notNull().default("[]"),
  steps: text("steps").notNull().default("[]"),
  enabled: integer("enabled").notNull().default(1),
  sortOrder: integer("sort_order").notNull().default(0),
  hits: integer("hits").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// AI 引导流程运行审计（迁移 0114，v4.9.12）：每次
// 流程命中落一行运行记录，访客反馈推进/卡住/完成/
// 转人工更新状态，管理员看完成率与卡点分布。存流程
// 名与步骤快照（流程改名/改步骤/删除后历史仍可读），
// 不存访客原文；会话删除连带删行。
export const aiFlowRuns = sqliteTable("ai_flow_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  flowId: integer("flow_id").notNull().default(0),
  flowName: text("flow_name").notNull().default(""),
  conversationId: integer("conversation_id").notNull(),
  visitorMessageId: integer("visitor_message_id").notNull().default(0),
  matchedKeyword: text("matched_keyword").notNull().default(""),
  stepsSnapshot: text("steps_snapshot").notNull().default("[]"),
  totalSteps: integer("total_steps").notNull().default(0),
  currentStep: integer("current_step").notNull().default(1),
  stuckStep: integer("stuck_step").notNull().default(0),
  status: text("status", { enum: ["started", "progressing", "stuck",
    "completed", "transferred", "superseded"] })
    .notNull().default("started"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// AI 办事动作卡（迁移 0115，v4.9.13；迁移 0116，
// v4.9.14 记客户信息）：访客办事意图（建工单/打
// 标签/记客户信息）只生成待客服确认的动作卡，
// 确认才执行、拒绝不执行，模型绝不自主写操作；
// 查工单状态只读可直接执行。参数摘要与下发字段
// 脱敏，记客户信息的真实值只存服务端受控列
// secret_params_json（任何接口不下发、审计不落
// 原文），执行/拒绝后清除，执行失败回待确认时
// 保留供重试；生成/确认/拒绝/执行成败落
// ai_decision_logs 审计链；会话删除连带删行，
// 访客不可见。
export const aiActionCards = sqliteTable("ai_action_cards", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  visitorMessageId: integer("visitor_message_id").notNull().default(0),
  actionType: text("action_type",
    { enum: ["create_ticket", "add_tags", "query_ticket_status",
      "record_customer_info", "query_order_logistics"] })
    .notNull().default("create_ticket"),
  status: text("status",
    { enum: ["pending", "executing", "executed", "rejected",
      "failed"] })
    .notNull().default("pending"),
  paramsJson: text("params_json").notNull().default("{}"),
  // v4.9.14 受控真实值（仅 record_customer_info 待确认/
  // 执行失败待重试时非空）：只供服务端确认执行时内部
  // 写入客户资料，listAiActionCards 等接口绝不下发，
  // 审计/日志/摘要只用脱敏值；执行或拒绝后清为 {}。
  secretParamsJson: text("secret_params_json")
    .notNull().default("{}"),
  paramSummary: text("param_summary").notNull().default(""),
  basis: text("basis").notNull().default(""),
  riskNote: text("risk_note").notNull().default(""),
  sourceType: text("source_type",
    { enum: ["local_rule", "image_ocr"] })
    .notNull().default("local_rule"),
  // v4.9.17 看图片办事：卡片来源区分访客文本消息与
  // 图片识别（origin=image_ocr 时 visitor_message_id
  // 即图片消息编号，来源标注明示「图片识别」）。
  origin: text("origin",
    { enum: ["visitor_message", "image_ocr"] })
    .notNull().default("visitor_message"),
  sourceLabel: text("source_label").notNull().default(""),
  decidedBy: text("decided_by").notNull().default(""),
  decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
  executedResult: text("executed_result").notNull().default(""),
  failureReason: text("failure_reason").notNull().default(""),
  // v4.9.15 超时回收：executing 超 10 分钟未完成
  // 懒扫描回收 pending，计数与最近回收时刻留痕，
  // 回收原因写 failure_reason 明示可重试。
  // v4.9.16 查订单/物流只读动作：查询结局与实际
  // 工具（名称脱敏后落账），订单号/运单号原文不落
  // 卡片/审计/下发，只在服务端内存受控传给工具，
  // 查询结束即弃（secret_params_json 恒为 {}）。
  queryStatus: text("query_status",
    { enum: ["", "success", "failure", "not_configured",
      "missing_param", "rate_limited", "duplicate"] })
    .notNull().default(""),
  toolKind: text("tool_kind", { enum: ["", "http", "mcp", "none"] })
    .notNull().default(""),
  toolName: text("tool_name").notNull().default(""),
  recoveredCount: integer("recovered_count").notNull().default(0),
  lastRecoveredAt: integer("last_recovered_at",
    { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull().$defaultFn(() => new Date()),
});

export const phrases = sqliteTable("phrases", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  body: text("body").notNull(),
  category: text("category").notNull().default("通用"),
  // 范围：team=团队话术全员可见（旧数据默认），personal=个人话术仅 owner 本人可见
  scope: text("scope", { enum: ["team", "personal"] }).notNull().default("team"),
  // 个人话术的归属客服姓名，团队话术为空字符串
  owner: text("owner").notNull().default(""),
  // 演示标记：1=模板话术，用户改过内容后清零
  isDemo: integer("is_demo").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const tickets = sqliteTable("tickets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  contact: text("contact").notNull().default(""),
  priority: text("priority", { enum: ["低", "普通", "高", "紧急"] }).notNull().default("普通"),
  status: text("status", { enum: ["待处理", "处理中", "已解决", "已关闭"] }).notNull().default("待处理"),
  conversationId: integer("conversation_id"),
  // 负责人姓名（团队成员之一），空字符串 = 未认领
  owner: text("owner").notNull().default(""),
  // 工单来源（迁移 0026）：'' 普通 / off_hours 非工作时间留言自动转工单 / low_rating 低分评价跟进（v4.1.6）/ email 邮件转工单（v4.6.0）
  source: text("source").notNull().default(""),
  // 演示标记：1=演示工单，工单列表默认隐藏、不进统计
  isDemo: integer("is_demo").notNull().default(0),
  // SLA：创建时按优先级与设置中的时限算出首次响应/解决到期时间；
  // sla_first_response_at 为客服人工回复消息（关联对话客服首次回复，含宏回复）时间；
  // 认领/转交/状态变更/备注等内部动作不算首次响应
  slaFirstResponseDueAt: integer("sla_first_response_due_at", { mode: "timestamp_ms" }),
  slaResolveDueAt: integer("sla_resolve_due_at", { mode: "timestamp_ms" }),
  slaFirstResponseAt: integer("sla_first_response_at", { mode: "timestamp_ms" }),
  // 首次进入已解决/已关闭的时刻（迁移 0039）：SLA 是否按时解决只看
  // 它与解决到期比较，之后加备注/改标题/关单不再把按时解决翻成逾期
  slaResolvedAt: integer("sla_resolved_at", { mode: "timestamp_ms" }),
  // SLA 临期/逾期已发提醒标记（迁移 0055，v4.3.5）：逗号分隔的
  // 截止类型:阶段:到期毫秒，同一到期点每阶段只提醒一次
  slaRemindedKeys: text("sla_reminded_keys").notNull().default(""),
  // 建单幂等键（迁移 0038）：服务端加作用域前缀后存储、部分唯一索引
  clientRequestId: text("client_request_id").notNull().default(""),
  // 父工单（迁移 0061，v4.4.5 子工单）：空=普通/父工单，
  // 非空=内部拆分的子工单（只一层，父单不能是子工单）；
  // 子工单不关联会话、状态不回流访客，父单须等全部子工单
  // 已解决/已关闭才能解决/关闭。删父单时子工单解除关系保留。
  parentId: integer("parent_id"),
  // 已合并到保留工单（迁移 0064，v4.5.0 重复工单合并）：
  // 非空=本工单是重复单，已并入该保留工单并关闭，只作
  // 历史留存，不可再编辑/认领/转交/备注/批量处理；
  // 不记 slaResolvedAt，不算按时/逾期解决。
  mergedIntoId: integer("merged_into_id"),
  // 等待客户回复（迁移 0077，v4.6.3）：非空=已向客户索要
  // 资料/确认、等客户回复中，SLA 计时暂停（临期/逾期提醒
  // 跳过、胶囊标已暂停）；恢复处理/客户回复/解决关闭时把
  // 本次暂停时长顺延到未达成到期点并累计进
  // sla_paused_total_ms，等待时长不算客服逾期。状态本身
  // 不变（仍待处理/处理中），不新增状态枚举。
  waitingCustomerSince: integer("waiting_customer_since", { mode: "timestamp_ms" }),
  slaPausedTotalMs: integer("sla_paused_total_ms").notNull().default(0),
  // 工单满意度（迁移 0079，v4.6.5）：访客凭关联会话令牌
  // 在已解决/已关闭后评一次（1-5）；satisfaction_owner 为
  // 评价时负责人快照（绩效归属，之后转交不改、改名连带），
  // satisfaction_at 为评价时刻（绩效按此归期）。
  satisfaction: integer("satisfaction"),
  satisfactionComment: text("satisfaction_comment").notNull().default(""),
  satisfactionAt: integer("satisfaction_at", { mode: "timestamp_ms" }),
  satisfactionOwner: text("satisfaction_owner").notNull().default(""),
  // 访客催单（迁移 0089，v4.7.5）：待处理/处理中工单
  // 访客凭关联会话令牌「催一下」，urge_count 累计次数、
  // last_urge_at 最近催单时刻（4 小时冷却认它，条件
  // 更新防并发双催）；催单不抬优先级、不改 SLA 到期。
  urgeCount: integer("urge_count").notNull().default(0),
  lastUrgeAt: integer("last_urge_at", { mode: "timestamp_ms" }),
  // 工单解决确认与未解决重开（迁移 0096，v4.8.4）：
  // 已解决工单访客凭关联会话令牌确认解决（关单并记
  // resolution_confirmed_at）或点「还没解决」重开回
  // 处理中/待处理（reopen_count 累计、last_reopen_at
  // 记最近重开时刻，重开清 sla_resolved_at 与旧评价
  // 进入新一轮）。客服状态仍只向前流转，重开只经
  // respondTicketResolution 访客入口。
  resolutionConfirmedAt: integer("resolution_confirmed_at", { mode: "timestamp_ms" }),
  reopenCount: integer("reopen_count").notNull().default(0),
  lastReopenAt: integer("last_reopen_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 宏：一键多步操作（回复 + 追加标签 + 指派 + 改状态）。管理员维护，全员可执行。
// add_tags 为逗号分隔标签；assignee/set_status 为空字符串表示不改。
export const macros = sqliteTable("macros", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  replyBody: text("reply_body").notNull().default(""),
  addTags: text("add_tags").notNull().default(""),
  assignee: text("assignee").notNull().default(""),
  setStatus: text("set_status").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// AI 质检：会话关闭时尽力打分（是否解决/情绪/服务评分 1-5），每会话一条；
// 模型失败时 resolved/sentiment/quality_score 留空，只做敏感词检查（sensitive_hits）。
// 迁移 0016（全量质检）：source=auto 关闭自动生成 / sampled 抽检入队；
// review_status 待复核 pending_review / 已复核 reviewed；复核分 final_score、
// final_resolved 覆盖最终分数，AI 原分保留不动，复核人/评语/时间留痕。
export const aiQuality = sqliteTable("ai_quality", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull().unique(),
  resolved: integer("resolved"),
  sentiment: text("sentiment", { enum: ["positive", "neutral", "negative"] }),
  qualityScore: integer("quality_score"),
  sensitiveHits: text("sensitive_hits").notNull().default(""),
  source: text("source", { enum: ["auto", "sampled"] }).notNull().default("auto"),
  sampleRule: text("sample_rule").notNull().default(""),
  sampledBy: text("sampled_by").notNull().default(""),
  reviewStatus: text("review_status", { enum: ["pending_review", "reviewed"] }).notNull().default("pending_review"),
  finalScore: integer("final_score"),
  finalResolved: integer("final_resolved"),
  reviewer: text("reviewer").notNull().default(""),
  reviewComment: text("review_comment").notNull().default(""),
  reviewedAt: integer("reviewed_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 敏感词库（迁移 0016）：管理员维护，可增删改、启用/停用；词唯一，分类自由文本。
// 命中检测是规则匹配（子串），不依赖大模型，未配置模型时照常工作。
export const sensitiveWords = sqliteTable("sensitive_words", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  word: text("word").notNull().unique(),
  category: text("category").notNull().default("违规"),
  enabled: integer("enabled").notNull().default(1),
  createdBy: text("created_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 抽检规则（迁移 0016）：random 随机比例 / agent 指定客服 / tag 指定标签。
// ratio 只对 random 有效（0-100）；agent_name/tag 按规则类型填写。
export const qaSampleRules = sqliteTable("qa_sample_rules", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  type: text("type", { enum: ["random", "agent", "tag"] }).notNull().default("random"),
  ratio: integer("ratio").notNull().default(10),
  agentName: text("agent_name").notNull().default(""),
  tag: text("tag").notNull().default(""),
  enabled: integer("enabled").notNull().default(1),
  createdBy: text("created_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 抽检记录（迁移 0016）：每次抽检入队的事件，一会话一条，可追溯谁、按什么规则、
// 什么时候抽的；rule_id 为空 = 人工手动单条抽检。
export const qaSamples = sqliteTable("qa_samples", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull().unique(),
  ruleId: integer("rule_id"),
  ruleType: text("rule_type", { enum: ["random", "agent", "tag", "manual"] }).notNull().default("manual"),
  sampledBy: text("sampled_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 质检申诉（迁移 0080，v4.6.6）：已复核最终分被评分客服
// 7 天内可申诉一次（每会话质检一条，conversation_id 唯一），
// originalScore 为申诉时最终分快照；status pending 待裁定 /
// upheld 维持 / adjusted 改判，裁定即最终结论（裁定后不可
// 再申诉、不可绕过裁定重新复核覆写）。申诉理由只对申诉人/
// 复核人/管理员可见，访客永不可见；演示会话不接受申诉。
export const qaAppeals = sqliteTable("qa_appeals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull().unique(),
  appellant: text("appellant").notNull(),
  reason: text("reason").notNull(),
  originalScore: integer("original_score").notNull(),
  status: text("status", { enum: ["pending", "upheld", "adjusted"] }).notNull().default("pending"),
  adjudicator: text("adjudicator").notNull().default(""),
  adjudicationComment: text("adjudication_comment").notNull().default(""),
  adjudicatedScore: integer("adjudicated_score"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  adjudicatedAt: integer("adjudicated_at", { mode: "timestamp_ms" }),
});

// 敏感词日志（迁移 0016）：每次命中留痕。action：flagged 访客消息命中提醒 /
// warned 客服发送前提醒 / confirmed_send 客服确认坚持发送。
export const sensitiveLogs = sqliteTable("sensitive_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  messageId: integer("message_id").notNull().default(0),
  sender: text("sender", { enum: ["visitor", "agent"] }).notNull().default("visitor"),
  word: text("word").notNull(),
  action: text("action", { enum: ["flagged", "warned", "confirmed_send", "masked"] }).notNull().default("flagged"),
  operator: text("operator").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 工单处理记录：认领 / 转交 / 状态变更 / 备注（及手动创建），带操作人与时间，详情时间线展示
export const ticketEvents = sqliteTable("ticket_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticketId: integer("ticket_id").notNull(),
  type: text("type", { enum: ["create", "claim", "transfer", "status", "note"] }).notNull(),
  operator: text("operator").notNull().default(""),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 工单附件（迁移 0065，v4.5.1）：售后发票/破损照片/检测报告
// 挂在工单上跟进，不再散在会话文件消息与外部渠道。blob_key
// 为 blobs 随机路径（ticket-files/<工单>/<随机名>.<扩展名>），
// 原文件名只作展示；下载走签名地址，访客无入口。演示标记
// 认所属工单 is_demo（清演示连带删行与文件）。
export const ticketAttachments = sqliteTable("ticket_attachments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticketId: integer("ticket_id").notNull(),
  fileName: text("file_name").notNull(),
  fileSize: integer("file_size").notNull().default(0),
  blobKey: text("blob_key").notNull(),
  uploadedBy: text("uploaded_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 工单处理工时（迁移 0078，v4.6.4）：客服实际处理时长
// 登记——排查/电话回访/远程协助花了多少分钟、做了什么、
// 实际工作时刻 worked_at（可补记过去、不可填未来）。
// agent_name 认登录身份服务端写入（不认客户端自报，
// 防替他人刷工时）；工单总工时/绩效按人汇总/CSV/开放
// API 均由此表聚合，演示工单登记不进绩效。删工单/
// 清演示/客户擦除连带删行，合并时迁入保留单，改名
// 连带 agent_name。访客无入口、永不下发。
export const ticketTimeLogs = sqliteTable("ticket_time_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticketId: integer("ticket_id").notNull(),
  agentName: text("agent_name").notNull().default(""),
  minutes: integer("minutes").notNull().default(0),
  note: text("note").notNull().default(""),
  workedAt: integer("worked_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 登录账号：管理员/普通客服两种角色。密码只存 PBKDF2 哈希；
// username 为登录账号（手机号/邮箱/用户名，唯一），phone/email 可单独绑定用于登录与找回。
// agent_name 关联设置里的坐席姓名（接待/工单/话术归属口径），默认管理员关联第一位坐席。
export const accounts = sqliteTable("accounts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull().unique(),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  role: text("role", { enum: ["admin", "agent"] }).notNull().default("agent"),
  passwordHash: text("password_hash").notNull(),
  // 1=仍在用初始/默认密码，登录后必须先改密码才能进工作台
  mustChangePassword: integer("must_change_password").notNull().default(0),
  // 上次设密时刻（迁移 0073，v4.5.9 密码策略）：建号/注册/
  // 改密/重置/验证码找回都刷新，存量账号迁移时按创建时间
  // 回填；密码有效期（settings.passwordPolicy.expiryDays）
  // 据此判定，过期登录后强制改密（落 must_change_password
  // 复用既有强制改密链路）。空=未知（仅手改库出现），开启
  // 有效期时按已过期处理不放行。
  passwordChangedAt: integer("password_changed_at", { mode: "timestamp_ms" }),
  enabled: integer("enabled").notNull().default(1),
  agentName: text("agent_name").notNull().default(""),
  // 第三方快捷登录绑定：provider=wechat/qq；subject 只存渠道用户标识的 SHA-256，
  // 不保存 openid/unionid 明文。普通账号两列均为空。
  authProvider: text("auth_provider", { enum: ["", "wechat", "qq"] }).notNull().default(""),
  authSubject: text("auth_subject").notNull().default(""),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
  // 双重认证（迁移 0056，v4.3.8）：按账号绑定身份验证器
  // （TOTP，RFC 6238）。totp_secret 为验证器密钥的
  // AES-256-GCM 密文（只在绑定开始时给本人一次、回读永不
  // 下发），totp_pending_secret 为绑定中待确认密钥密文
  // （10 分钟过期、确认前不生效），totp_enabled_at 非空
  // 才算已开启，totp_last_counter 为已用过的最大时间步
  // （同一 6 位码用过即作废、防重放）。
  totpSecret: text("totp_secret").notNull().default(""),
  totpPendingSecret: text("totp_pending_secret").notNull().default(""),
  totpPendingExpiresAt: integer("totp_pending_expires_at", { mode: "timestamp_ms" }),
  totpEnabledAt: integer("totp_enabled_at", { mode: "timestamp_ms" }),
  totpLastCounter: integer("totp_last_counter").notNull().default(0),
  lastLoginAt: integer("last_login_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 登录会话：只存令牌的 SHA-256 哈希，明文令牌只在登录响应里给客户端一次。
// 重置密码/停用/删除/强制下线时删除该账号会话，立即踢下线。
export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  accountId: integer("account_id").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  // v4.9.2 登录设备记账（迁移 0104）：登录时来源 IP 与
  // User-Agent（截断），供本人清单辨认/精准下线陌生会话；
  // 存量会话为空、升级后首次请求回填当前值。只对本人下发。
  ip: text("ip").notNull().default(""),
  userAgent: text("user_agent").notNull().default(""),
});

// 成员邀请链接（迁移 0105，v4.9.3）：管理员预设登录
// 账号/姓名/角色生成一次性限时邀请，受邀人凭链接
// 自设密码开通，不再代设初始密码经聊天转交。
// token_hash 只存令牌 SHA-256（明文只在创建响应给
// 管理员一次）；accepted_at/revoked_at 非空或
// expires_at 过期即作废；邀请人被停用/移除/降级后
// 待接受邀请同样失效（接受时复检邀请人仍为启用
// 管理员）。邀请本身不占坐席，接受开通自动登录按登录口径
// 占席（满席明示、账号已开通可稍后登录）。
export const memberInvites = sqliteTable("member_invites", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  tokenHash: text("token_hash").notNull().unique(),
  account: text("account").notNull(),
  name: text("name").notNull(),
  role: text("role", { enum: ["admin", "agent"] }).notNull().default("agent"),
  createdById: integer("created_by_id").notNull().default(0),
  createdByName: text("created_by_name").notNull().default(""),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  acceptedAt: integer("accepted_at", { mode: "timestamp_ms" }),
  acceptedAccountId: integer("accepted_account_id").notNull().default(0),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 双重认证恢复码（迁移 0056，v4.3.8）：开启双重认证时
// 生成 8 个、明文只在生成时给本人一次，库里只存
// SHA-256 哈希；验证器丢失时凭恢复码登录/关闭双重认证，
// 每码只能用一次（used_at 非空即作废），重新生成整批作废旧码。
export const accountRecoveryCodes = sqliteTable("account_recovery_codes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: integer("account_id").notNull(),
  codeHash: text("code_hash").notNull(),
  usedAt: integer("used_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 历史密码（迁移 0073，v4.5.9 密码策略）：改密/重置/找回
// 时把旧密码的 PBKDF2 哈希记一条，只存哈希、永不下发
// 前端/审计/日志；settings.passwordPolicy.historyCount>0
// 时新密码不得与当前及最近 N 条历史相同（逐条哈希比对）。
// 每账号只保留最近 10 条（写入时修剪），删成员连带删除，
// 同名新账号不继承前任历史。
export const passwordHistory = sqliteTable("password_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: integer("account_id").notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 账号常用登录地址（迁移 0076，v4.6.2 新网络地址登录
// 提醒）：登录成功只经 completeLogin 一处记账——账号
// 第一个地址静默作常用地址基线（存量账号升级后首登
// 不刷屏），之后从没见过的地址登录成功即站内通知本
// 人与全部启用管理员并记成员操作记录，地址随后记为
// 常用（同一地址只提醒一次）。每账号保留最近 20 个
// 地址（按 last_seen_at 修剪，修剪掉的旧地址再登录
// 会重新提醒）；删成员连带删除，同名新账号不继承。
// 地址只进本人/管理员通知与成员操作记录，不下发访客、
// 不进设置迁移包。
export const accountLoginIps = sqliteTable("account_login_ips", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: integer("account_id").notNull(),
  ip: text("ip").notNull(),
  loginCount: integer("login_count").notNull().default(1),
  firstSeenAt: integer("first_seen_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 登录二步挑战（迁移 0056，v4.3.8）：密码/验证码/快捷
// 登录第一步通过但账号已开启双重认证时签发，只存挑战
// 令牌的 SHA-256 哈希，5 分钟过期、最多试 5 次，验证
// 通过或次数耗尽即删；挑战本身不是登录会话，拿不到
// 任何业务数据。
export const twoFactorChallenges = sqliteTable("two_factor_challenges", {
  id: text("id").primaryKey(),
  accountId: integer("account_id").notNull(),
  remember: integer("remember").notNull().default(1),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 验证码：真实生成、只存加盐哈希，10 分钟过期，最多试 5 次，用过即失效。
// 发送走设置里配置的短信/邮箱服务接口；未配置时不生成、不假装发送成功。
export const verificationCodes = sqliteTable("verification_codes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  target: text("target").notNull(),
  purpose: text("purpose", { enum: ["login", "register", "reset"] }).notNull(),
  codeHash: text("code_hash").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  attempts: integer("attempts").notNull().default(0),
  consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 成员操作记录：添加/修改/重置密码/停用启用/移除/强制下线/注册，真实落库供管理员查看
export const accountEvents = sqliteTable("account_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  actor: text("actor").notNull().default(""),
  target: text("target").notNull().default(""),
  action: text("action").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 操作审计日志（迁移 0054，v4.3.3）：敏感动作（改设置/删知识/
// 导出数据/授权/额度/支付配置/清演示等）成功与失败都由 runner
// 分发层统一落一条；只存操作人/角色/动作/结果/对象编号/安全
// 详情/IP，绝不存消息正文、密码、密钥、令牌与导出内容。
// 仅管理员经 listAuditLogs/exportAuditLogsCsv 查看，保留 365 天。
export const auditLogs = sqliteTable("audit_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  actorAccountId: integer("actor_account_id").notNull().default(0),
  actorName: text("actor_name").notNull().default(""),
  actorRole: text("actor_role").notNull().default(""),
  action: text("action").notNull(),
  actionLabel: text("action_label").notNull().default(""),
  outcome: text("outcome", { enum: ["success", "failure"] }).notNull().default("success"),
  target: text("target").notNull().default(""),
  detail: text("detail").notNull().default(""),
  ip: text("ip").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 技能组：售前组/售后组/技术组/投诉组等，按问题类型分工；组名唯一（迁移建唯一索引）。
// 会话的 routing_group 存目标组名，转接时据此路由。
export const skillGroups = sqliteTable("skill_groups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  // 负责的问题类型（自由文本，如「退款、退货、物流」）
  questionTypes: text("question_types").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 技能组成员：客服姓名划入组；同一组内同一客服不重复（迁移建复合唯一索引）。
// 删组时同步删成员关系，不删会话数据。
export const groupMembers = sqliteTable("group_members", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  groupId: integer("group_id").notNull(),
  agentName: text("agent_name").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 分级/跨组转接记录：pending 待接手 / accepted 已接手 / rejected 已拒绝（自动回落原客服）/
// fallback 已回落（预留，如超时回落）。reason 与 summary 必填，交接卡片据此展示。
// reject_reason 存拒绝原因，accepted_by 存实际接手客服（组转接时与 to_agent 可能不同）。
export const transferRecords = sqliteTable("transfer_records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  fromAgent: text("from_agent").notNull().default(""),
  toGroup: text("to_group").notNull().default(""),
  toAgent: text("to_agent").notNull().default(""),
  reason: text("reason").notNull(),
  summary: text("summary").notNull().default(""),
  todo: text("todo").notNull().default(""),
  status: text("status", { enum: ["pending", "accepted", "rejected", "fallback", "cancelled"] }).notNull().default("pending"),
  rejectReason: text("reject_reason").notNull().default(""),
  // 撤回留痕（迁移 0107，v4.9.5）：发起人/管理员撤回
  // 待接手转接时落撤回原因（敏感号码打码）/撤回人/
  // 撤回时刻，状态 cancelled 与拒绝 rejected、会话
  // 关闭自动取消 fallback 区分；存量记录为空。
  cancelReason: text("cancel_reason").notNull().default(""),
  cancelledBy: text("cancelled_by").notNull().default(""),
  cancelledAt: integer("cancelled_at", { mode: "timestamp_ms" }),
  // 交接摘要快照（迁移 0033）：转接时自动生成随记录走，接手前一屏看全
  handoffSummary: text("handoff_summary").notNull().default(""),
  handoffSummarySource: text("handoff_summary_source").notNull().default(""),
  acceptedBy: text("accepted_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  resolvedAt: integer("resolved_at", { mode: "timestamp_ms" }),
});

// 音视频通话会话（迁移 0014）：WebRTC 信令经服务端动作轮询交换，不用 WebSocket。
// status: ringing 响铃中 / accepted 已接听 / rejected 已拒绝 / missed 未接听 / ended 已结束。
// started_at 为接听时刻（响铃中为空），duration_seconds 在挂断时按接听时长计算。
export const callSessions = sqliteTable("call_sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  type: text("type", { enum: ["voice", "video"] }).notNull().default("voice"),
  callerRole: text("caller_role", { enum: ["visitor", "agent"] }).notNull().default("visitor"),
  callerName: text("caller_name").notNull().default(""),
  calleeName: text("callee_name").notNull().default(""),
  status: text("status", { enum: ["ringing", "accepted", "rejected", "missed", "ended"] })
    .notNull().default("ringing"),
  startedAt: integer("started_at", { mode: "timestamp_ms" }),
  endedAt: integer("ended_at", { mode: "timestamp_ms" }),
  durationSeconds: integer("duration_seconds").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 访客通话令牌（迁移 0016）：访客首次接入时签发，明文只在签发响应里给一次，
// 库里只存令牌的 SHA-256 哈希；与单个对话绑定、7 天过期；过期/作废时删行。
// 通话操作访客侧凭此令牌、客服侧凭登录会话鉴权。
export const visitorTokens = sqliteTable("visitor_tokens", {
  id: text("id").primaryKey(),
  conversationId: integer("conversation_id").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// WebRTC 信令：offer/answer/ice-candidate/bye，payload 为文本 JSON，
// 客户端按 afterId 增量轮询拉取对方信令。
export const callSignals = sqliteTable("call_signals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: integer("session_id").notNull(),
  sender: text("sender", { enum: ["visitor", "agent"] }).notNull(),
  kind: text("kind", { enum: ["offer", "answer", "ice-candidate", "bye"] }).notNull(),
  payload: text("payload").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 聊天内转账/红包（迁移 0014）：金额整数分。
// status: pending 待领取 / claimed 已领取待打款 / returned 已退回 /
// expired 已过期（24 小时未领取，读取时懒置）/ paid 已完成 / failed 失败。
// provider_ref 为支付渠道交易号；failure_reason 写明打款失败原因，绝不伪造到账。
export const chatTransfers = sqliteTable("chat_transfers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  senderRole: text("sender_role", { enum: ["visitor", "agent"] }).notNull().default("visitor"),
  senderName: text("sender_name").notNull().default(""),
  receiverName: text("receiver_name").notNull().default(""),
  kind: text("kind", { enum: ["transfer", "redpacket"] }).notNull().default("transfer"),
  amountCents: integer("amount_cents").notNull(),
  message: text("message").notNull().default(""),
  status: text("status", { enum: ["awaiting_payment", "pending", "claimed", "returned", "expired", "paid", "failed"] })
    .notNull().default("pending"),
  providerRef: text("provider_ref").notNull().default(""),
  failureReason: text("failure_reason").notNull().default(""),
  // 发送幂等键（迁移 0037）：客户端每次确认发送生成 clientRequestId，
  // 同会话同发送方内唯一（部分索引，空串=旧客户端不去重）
  clientRequestId: text("client_request_id").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  claimedAt: integer("claimed_at", { mode: "timestamp_ms" }),
});

// 订单/交易记录（迁移 0014）：出售方/购买方/商品/金额（整数分）。
// status: paid 已支付 / refunded 已退款 / partially_refunded 部分退款 / deducted 已扣款，
// 由售后单完成时按已完成退款/扣款总额回写。
export const transactions = sqliteTable("transactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderNo: text("order_no").notNull(),
  sellerName: text("seller_name").notNull(),
  buyerName: text("buyer_name").notNull(),
  productName: text("product_name").notNull(),
  amountCents: integer("amount_cents").notNull(),
  status: text("status", { enum: ["paid", "refunded", "partially_refunded", "deducted"] })
    .notNull().default("paid"),
  // 建单幂等键（迁移 0038）：服务端加作用域前缀后存储、部分唯一索引
  clientRequestId: text("client_request_id").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 售后单（迁移 0014）：refund 退款 / deduction 扣款，reason 必填。
// status: pending 待处理 / processing 处理中 / completed 已完成 / failed 失败。
// voucher_no 为管理员在渠道后台手动打款后的凭证号；provider_ref 为渠道打款交易号；
// failure_reason 写明渠道打款失败原因。
export const afterSales = sqliteTable("after_sales", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  transactionId: integer("transaction_id").notNull(),
  type: text("type", { enum: ["refund", "deduction"] }).notNull().default("refund"),
  amountCents: integer("amount_cents").notNull(),
  reason: text("reason").notNull(),
  // cancelled=已作废（迁移 0106，v4.9.4）：待处理单填错/
  // 客户撤回时作废释放可退额度，不占额度、不可再打款/
  // 凭证确认；作废人/原因/时刻落单留痕。
  status: text("status", { enum: ["pending", "processing", "completed", "failed", "cancelled"] })
    .notNull().default("pending"),
  operator: text("operator").notNull().default(""),
  voucherNo: text("voucher_no").notNull().default(""),
  providerRef: text("provider_ref").notNull().default(""),
  failureReason: text("failure_reason").notNull().default(""),
  cancelledAt: integer("cancelled_at", { mode: "timestamp_ms" }),
  cancelledBy: text("cancelled_by").notNull().default(""),
  cancelReason: text("cancel_reason").notNull().default(""),
  // 建单幂等键（迁移 0038）：服务端加作用域前缀后存储、部分唯一索引
  clientRequestId: text("client_request_id").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 资金账本（迁移 0014）：所有资金动作都写账本。
// ref_type: transfer 转账 / redpacket 红包 / refund 退款 / deduction 扣款；
// direction in 入账（待领取资金）/ out 出账（打款/退回）；
// status: pending 待处理 / processing 处理中 / completed 已完成 /
// failed 失败 / cancelled 已作废（v4.9.4 售后单作废同步账本）。
export const ledger = sqliteTable("ledger", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  refType: text("ref_type", { enum: ["transfer", "redpacket", "refund", "deduction"] }).notNull(),
  refId: integer("ref_id").notNull(),
  direction: text("direction", { enum: ["in", "out"] }).notNull().default("out"),
  amountCents: integer("amount_cents").notNull(),
  reason: text("reason").notNull().default(""),
  operator: text("operator").notNull().default(""),
  status: text("status", { enum: ["pending", "processing", "completed", "failed", "cancelled"] })
    .notNull().default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 实时访客监控（迁移 0017）：在线访客会话，只存当前在线的访客；
// 3 分钟收不到心跳视为离开，读取时懒清理删行；历史只留在 visitor_events。
// visitor_id 是浏览器端生成的访客标识，与通话鉴权的 visitor_tokens 无关。
export const visitorSessions = sqliteTable("visitor_sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  visitorId: text("visitor_id").notNull().unique(),
  visitorName: text("visitor_name").notNull().default(""),
  currentUrl: text("current_url").notNull().default(""),
  currentTitle: text("current_title").notNull().default(""),
  referrer: text("referrer").notNull().default(""),
  referrerDomain: text("referrer_domain").notNull().default(""),
  sourceType: text("source_type", { enum: ["direct", "search", "external"] }).notNull().default("direct"),
  device: text("device", { enum: ["desktop", "mobile"] }).notNull().default("desktop"),
  browser: text("browser").notNull().default(""),
  // 地区：没有可信来源时留空，绝不编造；目前 SDK 不上报地理位置
  region: text("region").notNull().default(""),
  firstSeenAt: integer("first_seen_at", { mode: "timestamp_ms" }).notNull(),
  lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" }).notNull(),
  pageEnteredAt: integer("page_entered_at", { mode: "timestamp_ms" }).notNull(),
  conversationId: integer("conversation_id"),
  // 心跳令牌哈希（迁移 0034，v2.8.2）：首次心跳服务端签发、只存
  // SHA-256，之后心跳/邀请回应须出示；空=旧行待认领签发
  heartbeatTokenHash: text("heartbeat_token_hash").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 访客时间线（迁移 0017）：页面浏览 / 邀请发出与回应 / 发起对话 / 离开。
// 访客离线后会话行删除，事件保留，可查历史访问记录。
export const visitorEvents = sqliteTable("visitor_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  visitorId: text("visitor_id").notNull(),
  type: text("type", { enum: ["page_view", "invite_sent", "invite_accepted", "invite_declined", "invite_ignored", "invite_expired", "conversation_started", "left"] }).notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 主动邀请记录（迁移 0017）：pending 待回应 / accepted 已接受 / declined 已拒绝 /
// ignored 已忽略 / expired 已过期（120 秒未回应或访客离线时懒置）。
// 同一访客同一时间只有一条 pending 邀请；接受后 conversation_id 回填。
export const visitorInvites = sqliteTable("visitor_invites", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  visitorId: text("visitor_id").notNull(),
  agentName: text("agent_name").notNull().default(""),
  status: text("status", { enum: ["pending", "accepted", "declined", "ignored", "expired"] })
    .notNull().default("pending"),
  conversationId: integer("conversation_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  respondedAt: integer("responded_at", { mode: "timestamp_ms" }),
});

// 会话占用与抢接事件（迁移 0016）：接手 / 抢接 / 占用释放 / 接入都记一条，
// 工作台「会话记录」与 listConversationEvents 据此展示，抢接留痕可查。
// type: accept 接入 / takeover 抢接 / release 占用释放。
export const conversationEvents = sqliteTable("conversation_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  type: text("type", { enum: ["accept", "takeover", "release"] }).notNull(),
  operator: text("operator").notNull().default(""),
  fromAgent: text("from_agent").notNull().default(""),
  toAgent: text("to_agent").notNull().default(""),
  detail: text("detail").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 客服操作活跃时间（迁移 0016）：只由真实操作更新——工作台真实交互心跳
// （markActivity，节流 60 秒）、发消息/接入/转接等客服动作；列表轮询不更新，
// 否则「长时间无操作」永远触发不了。占用超时释放据此判断。
export const agentActivity = sqliteTable("agent_activity", {
  agentName: text("agent_name").primaryKey(),
  lastActiveAt: integer("last_active_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 客服系统通知（迁移 0016）：抢接、占用释放等需要原客服知道的事。
// 只存未读的才进 listNotifications；已读即从列表消失， durable 记录在会话事件里。
// noteId（迁移 0041）：@提及通知派生自哪条内部备注，删备注时同事务
// 撤下派生通知（正文摘录+未读角标），禁止删了备注通知还留全文。
export const agentNotifications = sqliteTable("agent_notifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  agentName: text("agent_name").notNull(),
  conversationId: integer("conversation_id"),
  noteId: integer("note_id"),
  type: text("type", { enum: ["takeover", "released", "mention", "system"] }).notNull(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  isRead: integer("is_read").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 会话关注（迁移 0049，v4.2.0）：每位客服独立关注某会话
// （主管/协助同事跟进他人接待的会话），访客新消息经
// agent_notifications 提醒关注者（未读合并一条）。与全会话
// 共用的置顶/星标不同：关注是个人标记，非接待人也可关注/
// 取消，不改接待归属与未读口径；演示会话不接受关注。
export const conversationFollowers = sqliteTable("conversation_followers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  agentName: text("agent_name").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 跟进提醒（迁移 0052，v4.2.9）：每位客服对每会话一条
// 未完成提醒（部分唯一索引，重复设置=改期/改备注），
// 答应访客回访/查物流后回复时挂提醒，到期经站内通知
// 提醒本人。与会话暂停不同：不改会话状态（已关闭也可
// 设）、个人口径非全会话共用、访客永不可见；演示会话
// 不接受。notifiedAt=到期通知已发（条件更新防重复发），
// doneAt=已完成/已取消（完成保留行作痕迹，取消删行）。
export const conversationReminders = sqliteTable("conversation_reminders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  agentName: text("agent_name").notNull(),
  note: text("note").notNull().default(""),
  remindAt: integer("remind_at", { mode: "timestamp_ms" }).notNull(),
  notifiedAt: integer("notified_at", { mode: "timestamp_ms" }),
  doneAt: integer("done_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 定时发送消息（迁移 0058，v4.4.1）：客服在接待中会话
// 写好文本回复、约到未来时刻（最长 7 天）自动送达访客，
// 非工作时间先写好次日上班前发出，不必守在电脑前手动发。
// status: pending 待发送 / sent 已发送（sent_message_id
// 指向落库消息）/ cancelled 已取消 / failed 到期未发出
// （会话已结束/已被他人接待/作者停用等，fail_reason 明示
// 并站内通知作者，绝不静默丢弃或冒充已送达）。到期由
// 工作台列表与会话详情（含访客轮询）懒扫描投递，无定时
// 任务依赖；条件更新认领防并发重复发送。演示会话不接受。
export const scheduledMessages = sqliteTable("scheduled_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  agentName: text("agent_name").notNull(),
  body: text("body").notNull(),
  sendAt: integer("send_at", { mode: "timestamp_ms" }).notNull(),
  status: text("status", { enum: ["pending", "sent", "cancelled", "failed"] })
    .notNull().default("pending"),
  confirmSensitive: integer("confirm_sensitive").notNull().default(0),
  sensitiveHits: text("sensitive_hits").notNull().default(""),
  failReason: text("fail_reason").notNull().default(""),
  sentMessageId: integer("sent_message_id"),
  // v4.9.6 改期编辑留痕（迁移 0108）：最近改动人/时刻与累计改动次数
  editedAt: integer("edited_at", { mode: "timestamp_ms" }),
  editedBy: text("edited_by").notNull().default(""),
  editCount: integer("edit_count").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 保存筛选视图（迁移 0059，v4.4.2）：工作台会话列表的
// 筛选组合（分桶/渠道/关键词/标签/待回复/星标/我关注/
// 排序）此前只有本机 localStorage 记上次一组、标签/星标/
// 关注还不持久，换电脑、交接班、晨间分诊在多组口径间
// 切换都要逐项重设，主管也无法把标准分诊视图发给全队。
// scope=personal 只本人可见可用（owner_name=本人），
// scope=shared 团队共享全员可用、仅管理员维护
// （owner_name=创建管理员，移除创建者不删团队视图）。
// 视图只是筛选参数快照，应用时仍走 listConversations
// 同一服务端筛选口径，不缓存会话、不绕权限。访客无入口。
export const savedViews = sqliteTable("saved_views", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  scope: text("scope", { enum: ["personal", "shared"] })
    .notNull().default("personal"),
  ownerName: text("owner_name").notNull(),
  bucket: text("bucket", {
    enum: ["mine", "waiting", "all", "snoozed", "closed"],
  }).notNull().default("all"),
  channel: text("channel").notNull().default("all"),
  search: text("search").notNull().default(""),
  tag: text("tag").notNull().default(""),
  awaitingOnly: integer("awaiting_only").notNull().default(0),
  starredOnly: integer("starred_only").notNull().default(0),
  followedOnly: integer("followed_only").notNull().default(0),
  sort: text("sort", { enum: ["recent", "waiting_longest"] })
    .notNull().default("recent"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 周期工单（迁移 0063，v4.4.9）：每月巡检/对账/回访这类
// 重复建单此前只能靠客服记着手动新建，漏建即漏跟进。现
// 管理员维护周期计划（专业版自动化，同触发器口径），到期
// 由工单列表/通知轮询懒扫描生成一张真实工单（source=
// recurring，SLA 按生成时刻与优先级同 slaDueDates 口径），
// 停机/免费托管休眠错过多个周期只补一张不刷屏，next_run_at
// 推进到未来。owner 为生成工单的负责人（空=未认领进公共
// 池；负责人已停用/不在坐席名单时生成未认领并通知管理员，
// 不挂幽灵负责人）。标题/描述支持 {日期}/{月份}/{年份}
// 变量（生成时按北京时间替换，未知占位保存时拒绝）。
// 演示数据不产生周期计划；客户擦除按联系方式连带删除
// 同联系方式计划，防擦除后又生成带联系方式的工单。
export const recurringTickets = sqliteTable("recurring_tickets", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  contact: text("contact").notNull().default(""),
  priority: text("priority", { enum: ["低", "普通", "高", "紧急"] })
    .notNull().default("普通"),
  owner: text("owner").notNull().default(""),
  cadence: text("cadence", { enum: ["daily", "weekly", "monthly"] })
    .notNull().default("monthly"),
  intervalCount: integer("interval_count").notNull().default(1),
  nextRunAt: integer("next_run_at", { mode: "timestamp_ms" }).notNull(),
  lastRunAt: integer("last_run_at", { mode: "timestamp_ms" }),
  lastTicketId: integer("last_ticket_id"),
  runCount: integer("run_count").notNull().default(0),
  enabled: integer("enabled").notNull().default(1),
  createdBy: text("created_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 触发器规则（迁移 0021）：三段式自动化——触发事件 → 条件判断 → 执行动作。
// events/conditions/actions 均为 JSON 文本：
// events: ["message_received" 收到访客消息 | "conversation_created" 新会话创建 |
//   "handoff" 转人工 | "wait_timeout" 等待超时]；
// conditions: [{type:"keyword",keywords:[...]} 消息含关键词 | {type:"channel",channels:[...]} |
//   {type:"tag",tags:[...]} 客户标签 | {type:"customer_type",value:"first"|"returning"} 首次/老客户 |
//   {type:"wait_minutes",minutes:N} 等待超过 N 分钟 | {type:"status",statuses:[...]} |
//   {type:"source_page",contains:"..."} 来源页面含文字]；
// actions: [{type:"auto_reply",body} 自动回复 | {type:"add_tags",tags:[...]} 打标签 |
//   {type:"assign_agent",agent} 指派客服 | {type:"assign_group",group} 指派技能组 |
//   {type:"transfer_group",group} 转组（建转接记录走接手流程） |
//   {type:"create_ticket",title,priority,description} 建工单 |
//   {type:"set_priority",priority} 设会话优先级 | {type:"internal_note",text} 发内部提醒（记会话备注）]。
// match_mode: all 满足全部条件 / any 满足任一条件；sort_order 越小越先执行。
export const triggerRules = sqliteTable("trigger_rules", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  enabled: integer("enabled").notNull().default(1),
  matchMode: text("match_mode", { enum: ["all", "any"] }).notNull().default("all"),
  events: text("events").notNull().default('["message_received"]'),
  conditions: text("conditions").notNull().default("[]"),
  actions: text("actions").notNull().default("[]"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 触发器执行日志（迁移 0021）：每条规则每次触发写一条；rule_name 为触发时规则名快照，
// 删规则后日志仍可读；dedupe_key 用于同事件去重（规则+会话+事件+事件锚点）。
export const triggerLogs = sqliteTable("trigger_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ruleId: integer("rule_id").notNull(),
  ruleName: text("rule_name").notNull().default(""),
  conversationId: integer("conversation_id").notNull(),
  event: text("event").notNull().default(""),
  dedupeKey: text("dedupe_key").notNull().default(""),
  matchedConditions: text("matched_conditions").notNull().default(""),
  actions: text("actions").notNull().default("[]"),
  status: text("status", { enum: ["success", "partial", "failed"] }).notNull().default("success"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 访客黑名单（迁移 0024）：防骚扰拦截。key_type=member/contact/name，
// block_key 为归一化值（去空白、联系方式小写）；expires_at 空=长期。
// block_group（迁移 0042，v3.6.5）：同一次拉黑写下的多条记录
// （会员标识+联系方式）同组，解除任意一条连带整组；存量行为空。
export const visitorBlocklist = sqliteTable("visitor_blocklist", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  keyType: text("key_type", { enum: ["member", "contact", "name"] }).notNull().default("name"),
  blockKey: text("block_key").notNull(),
  blockGroup: text("block_group").notNull().default(""),
  displayName: text("display_name").notNull().default(""),
  reason: text("reason").notNull().default(""),
  createdBy: text("created_by").notNull().default(""),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 会话内部备注（迁移 0024）：只对客服可见；mentions 为被 @ 的客服姓名
// （逗号分隔），被 @ 者经 agent_notifications 收到站内通知。
export const internalNotes = sqliteTable("internal_notes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  author: text("author").notNull().default(""),
  body: text("body").notNull(),
  mentions: text("mentions").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 客户自定义字段定义（迁移 0026）：管理员维护，type=text/select/number，
// select 的 options 为 JSON 字符串数组；enabled=0 不再展示填写，存量值保留。
export const customerFieldDefs = sqliteTable("customer_field_defs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  type: text("type", { enum: ["text", "select", "number"] }).notNull().default("text"),
  options: text("options").notNull().default("[]"),
  enabled: integer("enabled").notNull().default(1),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 客户字段值（迁移 0026）：customer_key 与客户管理聚合口径一致
// （member:<会员标识> / contact:<联系方式小写> / name:<访客名>）。
export const customerFieldValues = sqliteTable("customer_field_values", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  customerKey: text("customer_key").notNull(),
  fieldId: integer("field_id").notNull(),
  value: text("value").notNull().default(""),
  updatedBy: text("updated_by").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 坐席上下线记录（迁移 0026）：在线状态每次变化记一条，供排班核对与
// 当日在线时长统计；source=login/manual/logout/forced/settings。
export const presenceEvents = sqliteTable("presence_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  agentName: text("agent_name").notNull(),
  presence: text("presence", { enum: ["online", "busy", "offline"] }).notNull(),
  source: text("source").notNull().default("manual"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// AI 每日调用计数（迁移 0028）：day 为 UTC 日期 YYYY-MM-DD，
// runner 推理单点条件递增占额（LLM_DAILY_LIMIT），重启不清零。
export const aiUsage = sqliteTable("ai_usage", {
  day: text("day").primaryKey(),
  calls: integer("calls").notNull().default(0),
});

// 系统通知（迁移 0035，v2.8.5）：管理员发布（manual）+ 账号/授权/
// AI 额度状态自动派生（derived，dedupe_key 防重复刷屏）。
// audience=admin 只给管理员，all 全体客服；expires_at 空=长期。
export const systemNotices = sqliteTable("system_notices", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind").notNull().default("manual"),
  severity: text("severity", { enum: ["info", "warn", "critical"] }).notNull().default("info"),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  audience: text("audience", { enum: ["all", "admin"] }).notNull().default("all"),
  dedupeKey: text("dedupe_key").notNull().default(""),
  isActive: integer("is_active").notNull().default(1),
  createdBy: text("created_by").notNull().default(""),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  // v4.8.3 已读回执催读（迁移 0095）：上次催读时刻
  // （4 小时冷却、条件更新认领防并发重复催读）与累计
  // 催读次数；回执名单复用 system_notice_reads 聚合。
  lastRemindedAt: integer("last_reminded_at", { mode: "timestamp_ms" }),
  remindCount: integer("remind_count").notNull().default(0),
});
export const systemNoticeReads = sqliteTable("system_notice_reads", {
  noticeId: integer("notice_id").notNull(),
  agentName: text("agent_name").notNull(),
  readAt: integer("read_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// AI 额度账户（迁移 0035，v2.8.5）：单行 id=1。mode=own_model
// 自备模型不扣费只计量；mode=pack 按额度包扣减真实模型调用。
export const aiQuotaAccount = sqliteTable("ai_quota_account", {
  id: integer("id").primaryKey(),
  mode: text("mode", { enum: ["own_model", "pack"] }).notNull().default("own_model"),
  balance: integer("balance").notNull().default(0),
  totalGranted: integer("total_granted").notNull().default(0),
  totalUsed: integer("total_used").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
// AI 额度流水：grant 发放额度包 / consume 扣减 / refund 模型失败
// 退回 / adjust 管理员调整。ref_key 唯一防付款凭证重复入账。
export const aiQuotaLedger = sqliteTable("ai_quota_ledger", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  delta: integer("delta").notNull(),
  balanceAfter: integer("balance_after").notNull(),
  kind: text("kind", { enum: ["grant", "consume", "refund", "adjust"] }).notNull(),
  feature: text("feature").notNull().default(""),
  packCode: text("pack_code").notNull().default(""),
  amountCents: integer("amount_cents").notNull().default(0),
  operator: text("operator").notNull().default(""),
  note: text("note").notNull().default(""),
  refKey: text("ref_key").notNull().default(""),
  // 发放/调整幂等键（迁移 0038）：与付款凭证 refKey 分开存，
  // 服务端加作用域前缀后存储、部分唯一索引
  clientRequestId: text("client_request_id").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 开放 API 密钥（迁移 0066，v4.5.2）：客户自有 CRM/ERP
// 经只读开放 API 同步工单/会话/统计，不再共用客服账号。
// 明文只在创建响应显示一次，库里只存 SHA-256 哈希与
// 前缀；scopes 逗号分隔（tickets:read/conversations:read/
// stats:read），expires_at 空=长期，revoked_at 非空=已
// 吊销，last_used_at 记最近成功调用。演示数据不下发。
/* v4.5.6 访客预约回访：访客留联系方式+期望时刻，
   客服认领后回电/回访并记录结果。status:
   pending 待认领 / claimed 已认领 / done 已完成 /
   cancelled 已取消；每会话至多一条未完结（部分
   唯一索引在迁移 0070）。contact 为访客主动留的
   回访联系方式，只对客服下发（他人已认领/已完结
   时对普通客服脱敏），访客模式只见脱敏。 */
/* 访客个人数据副本导出台账（迁移 0102，v4.9.0）：
   访客凭本对话令牌在访客窗导出自己的结构化
   JSON 副本（资料/消息/关联工单/评价/隐私同意/
   预约回访）时落一行快照，管理员查台账举证已
   履行数据副本请求。只经 exportMyData 落账、
   listVisitorDataExports/exportVisitorDataExportsCsv
   查阅导出（仅管理员、联系方式脱敏）；客服/管理
   员不能代访客导出。合并迁入保留会话，删会话/
   清演示/客户擦除连带删行；演示会话不可导出、
   不写台账，不进 AI/设置迁移包。 */
export const visitorDataExports = sqliteTable("visitor_data_exports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  visitorName: text("visitor_name").notNull().default(""),
  contact: text("contact").notNull().default(""),
  memberId: text("member_id").notNull().default(""),
  messageCount: integer("message_count").notNull().default(0),
  ticketCount: integer("ticket_count").notNull().default(0),
  consentCount: integer("consent_count").notNull().default(0),
  callbackCount: integer("callback_count").notNull().default(0),
  truncated: integer("truncated").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const callbackRequests = sqliteTable("callback_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  visitorName: text("visitor_name").notNull().default(""),
  contact: text("contact").notNull(),
  topic: text("topic").notNull().default(""),
  preferredAt: integer("preferred_at", { mode: "timestamp_ms" }).notNull(),
  status: text("status").notNull().default("pending"),
  claimedBy: text("claimed_by").notNull().default(""),
  claimedAt: integer("claimed_at", { mode: "timestamp_ms" }),
  doneAt: integer("done_at", { mode: "timestamp_ms" }),
  outcome: text("outcome").notNull().default(""),
  remindedAt: integer("reminded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const apiKeys = sqliteTable("api_keys", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  keyHash: text("key_hash").notNull(),
  scopes: text("scopes").notNull().default(""),
  createdBy: text("created_by").notNull().default(""),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
  lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/* v4.8.8 开放 API 调用审计台账：此前密钥只有
   last_used_at，成功同步/越权被拒/吊销后仍被调
   用/伪造密钥尝试全部无账，密钥泄露被静默同步
   工单会话无从发现。runner 开放 API 入口每次调
   用尝试落一行（迁移 0100），只记密钥编号与前
   缀、接口、范围、状态码、结果、下发条数、来源
   IP 与客户端标识，绝不存密钥明文/哈希与下发内
   容；未知密钥 apiKeyId 为空、不存所呈密钥片段。
   台账只经 listApiKeyUsage/exportApiKeyUsageCsv
   供管理员查阅导出，开放 API 本身不下发台账。 */
export const apiKeyUsageLogs = sqliteTable("api_key_usage_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  apiKeyId: integer("api_key_id"),
  keyPrefix: text("key_prefix").notNull().default(""),
  endpoint: text("endpoint").notNull().default(""),
  scope: text("scope").notNull().default(""),
  statusCode: integer("status_code").notNull().default(0),
  outcome: text("outcome").notNull().default(""),
  itemCount: integer("item_count"),
  ip: text("ip").notNull().default(""),
  userAgent: text("user_agent").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/* v4.5.7 客户组织（公司）管理：同一家公司的多个联系人
   此前只能靠客户自定义字段填「公司」文本——同公司写
   法不一就分裂、没有组织实体、不能按公司聚合会话/
   未读/满意度、不能按公司筛选客户名单。组织只经
   saveCustomerOrganization 维护（名称大小写/全角/零
   宽归一唯一，应用层校验），客户归属只经
   assignCustomerOrganization（customer_key 与客户聚
   合口径一致、每位客户至多归属一个组织，唯一索引
   在迁移 0071）；删组织只解除归属不删客户，客户数
   据擦除连带删归属行。组织是内部运营信息，访客无
   入口、不向访客下发、不进 AI。 */
export const customerOrganizations = sqliteTable("customer_organizations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  note: text("note").notNull().default(""),
  createdBy: text("created_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const customerOrganizationMembers = sqliteTable("customer_organization_members", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  organizationId: integer("organization_id").notNull(),
  customerKey: text("customer_key").notNull(),
  assignedBy: text("assigned_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/* v4.5.8 团队事件通知（群机器人 Webhook）：此前新会话/
   新工单/预约回访/低分评价只有站内通知，客服没打开
   工作台就漏看（独立部署小团队最常见漏单原因）。
   现管理员把钉钉/企业微信/飞书群机器人或自有服务的
   Webhook 地址配进来，事件发生时服务端推送一条文本
   提醒到群里。机器人地址含 access_token/key 等凭据，
   与签名密钥一并 AES-256-GCM 加密落库（url_encrypted/
   secret_encrypted），清单只回脱敏主机名；投递结果
   落 event_webhook_deliveries 供管理员核对（每通道
   保留最近 100 条），失败不回滚业务、不假装送达。
   推送正文不带联系方式/会员标识/消息正文/评价留言，
   只带编号与必要摘要。仅管理员维护，访客无入口。 */
export const eventWebhooks = sqliteTable("event_webhooks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  platform: text("platform", { enum: ["generic", "dingtalk", "wecom", "feishu"] })
    .notNull().default("generic"),
  urlEncrypted: text("url_encrypted").notNull().default(""),
  secretEncrypted: text("secret_encrypted").notNull().default(""),
  events: text("events").notNull().default(""),
  enabled: integer("enabled").notNull().default(1),
  createdBy: text("created_by").notNull().default(""),
  lastOk: integer("last_ok"),
  lastHttpStatus: integer("last_http_status"),
  lastMessage: text("last_message").notNull().default(""),
  lastSentAt: integer("last_sent_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
/* v4.9.8：投递失败重试——失败行保留标题/正文/
   关联编号供退避重试与管理员手动重发（正文同既有
   口径不带联系方式/消息正文，只带编号与摘要）；
   成功即清标题/正文不留副本，测试消息失败不存
   正文（管理员重新发送测试即可）。attempts 认
   本轮尝试次数，next_retry_at 为下次自动重试
   时刻（空=不再自动重试：已成功/已放弃/次数
   用尽/测试失败），retry_claimed_at 为重试认领
   租约防并发双发。 */
export const eventWebhookDeliveries = sqliteTable("event_webhook_deliveries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  webhookId: integer("webhook_id").notNull(),
  event: text("event").notNull(),
  ok: integer("ok").notNull().default(0),
  httpStatus: integer("http_status").notNull().default(0),
  message: text("message").notNull().default(""),
  title: text("title").notNull().default(""),
  body: text("body").notNull().default(""),
  refType: text("ref_type").notNull().default(""),
  refId: integer("ref_id").notNull().default(0),
  attempts: integer("attempts").notNull().default(1),
  nextRetryAt: integer("next_retry_at", { mode: "timestamp_ms" }),
  retryClaimedAt: integer("retry_claimed_at", { mode: "timestamp_ms" }),
  lastAttemptAt: integer("last_attempt_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/* v4.6.0 邮件转工单（邮箱渠道入站）：客户邮件经
   管理员自备邮件服务商的入站转发 Webhook 以 JSON
   POST 到 /inbound/email，凭共享密钥（只存 SHA-256
   哈希、永不回读）鉴权后建工单（tickets.source=
   'email'）或按 In-Reply-To/References 线程归并
   追加到原工单。本系统不内置邮箱服务器、不代发
   回复邮件，界面明示。inbound_emails 每封一行：
   message_id 唯一幂等（服务商重试不重复建单），
   status=created/appended/duplicate/blocked；
   删工单/客户擦除连带删行，不留发件人残留。 */
export const inboundEmailConfig = sqliteTable("inbound_email_config", {
  id: integer("id").primaryKey(),
  enabled: integer("enabled").notNull().default(0),
  secretHash: text("secret_hash").notNull().default(""),
  defaultOwner: text("default_owner").notNull().default(""),
  defaultPriority: text("default_priority",
    { enum: ["低", "普通", "高", "紧急"] }).notNull().default("普通"),
  updatedBy: text("updated_by").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull().$defaultFn(() => new Date()),
});
export const inboundEmails = sqliteTable("inbound_emails", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  messageId: text("message_id").notNull(),
  ticketId: integer("ticket_id"),
  fromAddr: text("from_addr").notNull().default(""),
  fromName: text("from_name").notNull().default(""),
  subject: text("subject").notNull().default(""),
  status: text("status",
    { enum: ["created", "appended", "duplicate", "blocked"] })
    .notNull().default("created"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull().$defaultFn(() => new Date()),
});

// 客服请假与代班（迁移 0081，v4.6.7）：请假时段内
// 自动分配/直派/转接/触发器/宏不派新对话、工单不
// 转交、本人不能上线、登录不自动上线；代班人承接
// 工单 SLA 临期/逾期提醒。生效判定唯一口径
// activeLeaveFor/onLeaveKeys（未取消且
// starts_at<=now<ends_at）；reason 只对本人/管理员
// 下发，取消留 cancelled_at/cancelled_by 不删行。
export const agentLeaves = sqliteTable("agent_leaves", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  agentName: text("agent_name").notNull(),
  delegateName: text("delegate_name").notNull().default(""),
  reason: text("reason").notNull().default(""),
  startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
  endsAt: integer("ends_at", { mode: "timestamp_ms" }).notNull(),
  createdBy: text("created_by").notNull().default(""),
  cancelledAt: integer("cancelled_at", { mode: "timestamp_ms" }),
  cancelledBy: text("cancelled_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 工单模板（迁移 0082，v4.6.8）：退货退款/发票重开/
// 设备维修等高频售后此前每次建单都要手填标题/描述/
// 优先级、建完再等认领，口径靠个人习惯（实测 v4.6.7
// 调 listTicketTemplates/saveTicketTemplate/
// deleteTicketTemplate 均回 400 未知接口，saveTicket
// 带 templateId 且标题留空被标题校验拒绝）。模板由
// 管理员维护、全员套用新建工单（全档位基础协作），
// 只存标题/描述/优先级/默认负责人，绝不存客户联系
// 方式（防模板把某位客户信息带给下一位客户）；标题/
// 描述认 {日期}/{月份}/{年份} 变量、未知占位保存拒绝。
// name_key 为 identityKey 归一唯一键（大小写/全半角
// 异写法不重名）；enabled=0 停用后不可套用（普通客服
// 清单不下发停用模板，管理员可见可再启用）；use_count/
// last_used_at 记套用次数供管理员清理闲置模板，删模板
// 不影响已建工单（工单不存模板外键，只在处理记录留名）。
export const ticketTemplates = sqliteTable("ticket_templates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  nameKey: text("name_key").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  priority: text("priority", { enum: ["低", "普通", "高", "紧急"] })
    .notNull().default("普通"),
  defaultOwner: text("default_owner").notNull().default(""),
  enabled: integer("enabled").notNull().default(1),
  useCount: integer("use_count").notNull().default(0),
  lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
  createdBy: text("created_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 交接班记录（迁移 0083，v4.6.9）：多班次团队下班
// 交代此前只能靠口头/外部群聊——实测 v4.6.8 调
// listShiftHandovers/saveShiftHandover/
// ackShiftHandover/deleteShiftHandover 均回 400
// 未知接口，接班人看没看过没有任何回执，夜班漏看
// 「等客户补照片」「已承诺明早回电」直接漏单。
// author_name_key/agent_name_key 为 identityKey
// 归一键（未确认筛选与一人一确认唯一索引认它）；
// expires_at 到期后只作历史、不可再确认；编辑标题/
// 正文重置全部确认（改了内容必须重读），只改重要
// 程度/有效期不重置。删记录连带删确认行；移除成员
// 删其确认行、其发布的记录保留作团队资产（管理员
// 可删）。访客无入口、不进 AI、不进设置迁移包。
export const shiftHandovers = sqliteTable("shift_handovers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  priority: text("priority", { enum: ["普通", "重要"] })
    .notNull().default("普通"),
  authorName: text("author_name").notNull(),
  authorNameKey: text("author_name_key").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const shiftHandoverAcks = sqliteTable("shift_handover_acks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  handoverId: integer("handover_id").notNull(),
  agentName: text("agent_name").notNull(),
  agentNameKey: text("agent_name_key").notNull(),
  ackedAt: integer("acked_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/* 工单关注人（迁移 0084，v4.7.0）：此前工单只有
   负责人一人收转交/SLA 通知，仓库/财务等协作者想
   跟进他人负责的售后工单无任何入口（实测 v4.6.9
   setTicketWatcher 等三接口均 400 未知接口、列表
   无 watchers 字段、负责人加备注/改状态后协作者
   通知为 0）。关注人经 setTicketWatcher 唯一口径
   增删：本人可关注/取消，抄送他人仅管理员/负责
   人；负责人不兼任关注人（认领/转交/批量指派给
   关注人自动解除其关注行）；单工单上限 20 人；
   演示/已合并工单不接受关注，访客无入口、不进
   AI。agent_name_key 为 identityKey 归一键（同工
   单同人唯一索引认它，我关注的筛选认它）；added_by
   记抄送人（本人关注即本人），改名连带两者、移除
   成员删其关注行，删工单/清演示/客户擦除连带删，
   重复工单合并迁入保留单去重。 */
/* v4.7.1 工单自定义字段：管理员定义售后结构化字段
   （订单号/产品型号/故障类型/保修状态等），客服建单/
   编辑时填写；定义与客户自定义字段分开（客户字段记
   人、工单字段记事），required=客服手工建单必填。 */
export const ticketFieldDefs = sqliteTable("ticket_field_defs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  type: text("type", { enum: ["text", "select", "number"] }).notNull().default("text"),
  options: text("options").notNull().default("[]"),
  required: integer("required").notNull().default(0),
  enabled: integer("enabled").notNull().default(1),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const ticketFieldValues = sqliteTable("ticket_field_values", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticketId: integer("ticket_id").notNull(),
  fieldId: integer("field_id").notNull(),
  value: text("value").notNull().default(""),
  updatedBy: text("updated_by").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
export const ticketWatchers = sqliteTable("ticket_watchers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticketId: integer("ticket_id").notNull(),
  agentName: text("agent_name").notNull(),
  agentNameKey: text("agent_name_key").notNull(),
  addedBy: text("added_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/* 每日运营简报订阅（迁移 0086，v4.7.2）：一人一行
   （account_id 与 agent_name_key 双唯一索引兜底），
   enabled+send_time（HH:MM，认工作时间时区）决定
   每日生成时刻，last_digest_date 为已生成日期
   （YYYY-MM-DD，同日只生成一次、条件更新认领防
   并发重复）。到点由通知轮询懒扫描生成站内通知
   简报（管理员团队口径、普通客服本人待办口径，
   只报聚合计数不带访客姓名/联系方式/消息正文），
   不发邮件/短信、不冒充外部送达。改名连带
   agent_name/agent_name_key，移除成员删行（同名
   新账号不继承前任订阅），不进设置迁移包。 */
export const reportDigestSubscriptions = sqliteTable(
  "report_digest_subscriptions", {
    id: integer("id").primaryKey({ autoIncrement: true }),
    accountId: integer("account_id").notNull(),
    agentName: text("agent_name").notNull(),
    agentNameKey: text("agent_name_key").notNull(),
    enabled: integer("enabled").notNull().default(0),
    sendTime: text("send_time").notNull().default("09:00"),
    lastDigestDate: text("last_digest_date").notNull().default(""),
    lastDigestAt: integer("last_digest_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  });

/* 客服月度绩效目标（迁移 0088，v4.7.4）：每位客服
   每月一行（agent_name_key+month 唯一索引兜底），
   四项目标空=该项不设；实际值复用客服绩效明细
   computeAgentPerformance 同一聚合按月窗口算达成
   进度，不另算一套。仅管理员设定/删除，普通客服
   只看自己一行；改名连带 agent_name/agent_name_key/
   created_by，移除成员删行（同名新账号不继承前任
   目标），不进设置迁移包。 */
export const agentGoals = sqliteTable("agent_goals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  agentName: text("agent_name").notNull(),
  agentNameKey: text("agent_name_key").notNull(),
  month: text("month").notNull(),
  targetConversations: integer("target_conversations"),
  targetSatisfaction: real("target_satisfaction"),
  targetFirstResponseSeconds: integer("target_first_response_seconds"),
  targetSlaRate: real("target_sla_rate"),
  createdBy: text("created_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/* 工单上门服务预约（迁移 0090，v4.7.6）：售后安装/
   维修/检测上门此前只能靠备注约定时间——没有时段、
   上门人、地址台账，同人撞单、请假撞期、临近无提醒、
   访客不知道师傅何时来。预约只经 saveTicketAppointment
   新建/改期、setTicketAppointmentStatus 完成/取消/
   未上门；地址与内部备注只对管理员/工单负责人/未认领
   工单查看者/上门人本人下发，访客只见类型与时段，
   通知与处理记录不带地址。演示/已合并/子工单/低分
   内部跟进工单不接受预约；合并迁入保留单，删工单/
   清演示/客户擦除连带删行，改名连带上门人/创建人/
   更新人，移除/停用成员清未完成预约上门人并通知
   管理员改派，不进设置迁移包。 */
/* 工单审批（迁移 0091，v4.7.7）：退款/补偿/优惠/
   换货等处理方案此前只能靠备注约定「等主管点头」，
   没有申请/批准/驳回台账，负责人可直接把退款单改
   已解决、事后无从核对谁批的、批了多少钱。审批只经
   requestTicketApproval 申请、decideTicketApproval
   批准/驳回/撤销，单工单同时至多一条待审批，待审批
   期间工单不能已解决/已关闭（三入口同守卫），申请
   人不能自批（审批人须是另一位坐席）。金额/理由/批
   复意见只对管理员/负责人/未认领查看者/申请人/审
   批人下发，访客永不可见；演示/已合并/子工单/低分
   内部跟进不接受审批，合并迁入保留单（双待审批时
   源单待审批自动撤销），删工单/清演示/客户擦除连
   带删行，改名连带申请人/审批人/批复人，移除/停用
   审批人清待审批审批人并通知管理员接批，不进设置
   迁移包。 */
export const ticketApprovals = sqliteTable("ticket_approvals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticketId: integer("ticket_id").notNull(),
  type: text("type", {
    enum: ["退款审批", "补偿审批", "优惠审批", "换货审批", "其他审批"],
  }).notNull().default("退款审批"),
  amountCents: integer("amount_cents"),
  reason: text("reason").notNull().default(""),
  requesterName: text("requester_name").notNull().default(""),
  approverName: text("approver_name").notNull().default(""),
  approverKey: text("approver_key").notNull().default(""),
  status: text("status", {
    enum: ["pending", "approved", "rejected", "cancelled"],
  }).notNull().default("pending"),
  decidedBy: text("decided_by").notNull().default(""),
  decisionNote: text("decision_note").notNull().default(""),
  decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
  remindedAt: integer("reminded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const ticketAppointments = sqliteTable("ticket_appointments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticketId: integer("ticket_id").notNull(),
  serviceType: text("service_type", {
    enum: ["上门维修", "安装调试", "现场检测", "取件送件", "其他上门"],
  }).notNull().default("上门维修"),
  startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
  endsAt: integer("ends_at", { mode: "timestamp_ms" }).notNull(),
  address: text("address").notNull().default(""),
  note: text("note").notNull().default(""),
  assigneeName: text("assignee_name").notNull().default(""),
  assigneeKey: text("assignee_key").notNull().default(""),
  status: text("status", {
    enum: ["scheduled", "completed", "cancelled", "no_show"],
  }).notNull().default("scheduled"),
  remindedAt: integer("reminded_at", { mode: "timestamp_ms" }),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
  createdBy: text("created_by").notNull().default(""),
  updatedBy: text("updated_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 访客自助问答答案反馈（迁移 0092，v4.7.8）：访客在
// 帮助中心展开答案后点「已解决/未解决」，同一访客
// 同一条目唯一一行（重复提交幂等、改选更新原行）。
// visitorKeyHash 只存访客匿名标识的 SHA-256 哈希，
// 不存原文、不带联系方式；计数只经本表聚合，禁止
// 在 knowledge 上另维护计数字段防漂移。删条目/清
// 演示连带删行（cascadeKnowledgeRemoved/clearDemo）。
/* 工单依赖关系（迁移 0093，v4.7.9）：跨工单先后
   顺序此前只能靠备注约定「先修好再补偿」，后置单
   可在前置单未处理时直接办结。依赖只经
   setTicketDependency 增删、listTicketDependencies
   查看；前置未已解决/已关闭时后置单不能办结（三
   入口共用 assertTicketDependenciesDone），成环拒
   绝，演示与真实不混挂，已合并源单请在保留单设。
   访客永不可见、不回流系统消息；合并迁入保留单
   （自环/重复/成环边丢弃），删工单/清演示/客户
   擦除连带删行，改名连带创建人，不进设置迁移包。 */
export const ticketDependencies = sqliteTable("ticket_dependencies", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticketId: integer("ticket_id").notNull(),
  dependsOnTicketId: integer("depends_on_ticket_id").notNull(),
  createdBy: text("created_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const helpCenterFeedback = sqliteTable("help_center_feedback", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  knowledgeId: integer("knowledge_id").notNull(),
  visitorKeyHash: text("visitor_key_hash").notNull(),
  result: text("result", { enum: ["resolved", "unresolved"] })
    .notNull().default("resolved"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/* 未接来电回拨待办（迁移 0097，v4.8.5）：访客来电
   被拒接/响铃超时/挂断未接通只经
   recordMissedCallCallback 生成（同会话已有待回拨
   合并累计 repeatCount、lastCallId 记最近一通），
   处理只经 handleMissedCallCallback，后续通话接通
   自动完结。客服发起未接通、演示/已合并/已关闭
   会话不生成；访客永不可见、不进 AI/设置迁移包。
   删会话/清演示/客户擦除连带删行，合并迁入保留
   会话，改名连带接待快照/处理人，停用/移除释放
   待回拨回公共池。 */
export const missedCallCallbacks = sqliteTable("missed_call_callbacks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  callId: integer("call_id").notNull(),
  lastCallId: integer("last_call_id").notNull().default(0),
  conversationId: integer("conversation_id").notNull(),
  callType: text("call_type", { enum: ["voice", "video"] })
    .notNull().default("voice"),
  reason: text("reason", { enum: ["rejected", "missed", "expired"] })
    .notNull().default("missed"),
  status: text("status", { enum: ["pending", "done", "dismissed"] })
    .notNull().default("pending"),
  repeatCount: integer("repeat_count").notNull().default(1),
  assigneeName: text("assignee_name").notNull().default(""),
  handledBy: text("handled_by").notNull().default(""),
  handledAt: integer("handled_at", { mode: "timestamp_ms" }),
  note: text("note").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/* 会话消息置顶（迁移 0098，v4.8.6）：长会话里的
   订单号/地址/承诺由客服置顶，双方聊天顶部常驻
   置顶条。只经 setMessagePinned 增删（管理员/接待
   客服/无人接待公共池，与标签备注同口径），系统/
   未送达/已撤回消息不可置顶，内部备注不在消息表
   天然不可置顶；访客只看置顶内容不见置顶人。
   撤回连带删行，合并迁入保留会话，删会话/清演示/
   客户擦除连带删行，改名连带 pinnedBy、移除成员
   保留原名作审计痕迹。不进设置迁移包/AI。 */
export const pinnedMessages = sqliteTable("pinned_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  messageId: integer("message_id").notNull(),
  pinnedBy: text("pinned_by").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/* 访客隐私同意台账（迁移 0099，v4.8.7）：管理员
   开启同意门后，访客勾选同意当前隐私说明版本才
   建会话/接受邀请，版本/说明快照/链接/语言/渠道/
   来源与同意时刻落本表供管理员查台账举证。默认
   关闭存量行为不变，存量会话不回填同意。合并迁
   入保留会话，删会话/清演示/客户擦除连带删行；
   演示会话不写台账，台账不进 AI/设置迁移包（设
   置本身进包，同意记录是客户数据不进包）。 */
export const visitorConsents = sqliteTable("visitor_consents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  policyVersion: text("policy_version").notNull().default(""),
  policyText: text("policy_text").notNull().default(""),
  policyUrl: text("policy_url").notNull().default(""),
  locale: text("locale").notNull().default(""),
  channel: text("channel").notNull().default(""),
  source: text("source", { enum: ["visitor_start", "invite"] })
    .notNull().default("visitor_start"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/* 数据保全锁定（迁移 0101，v4.8.9）：退款纠纷/
   投诉举证/监管核查期间，管理员把会话锁定保全
   ——保留清理、客户擦除、会话合并、消息撤回/
   编辑、关联工单删除全部拦截，证据不被自动
   清理或误操作删掉。只经 setLegalHold 设置、
   releaseLegalHold 解除（均仅管理员，原因必填
   且敏感号码打码），台账只经 listLegalHolds/
   exportLegalHoldsCsv（仅管理员）。每会话同时
   至多一条 active（部分唯一索引兜底），解除
   保留 released 历史行供核对；演示会话不可
   保全，已合并会话请在保留会话保全。普通客服
   只见已保全标记与时刻、不见原因，访客永不
   可见；改名连带保全人/解除人，移除成员保留
   原名作审计痕迹；不进 AI/设置迁移包。 */
export const legalHolds = sqliteTable("legal_holds", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  status: text("status", { enum: ["active", "released"] })
    .notNull().default("active"),
  reason: text("reason").notNull().default(""),
  heldBy: text("held_by").notNull().default(""),
  heldAt: integer("held_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  releasedBy: text("released_by").notNull().default(""),
  releasedAt: integer("released_at", { mode: "timestamp_ms" }),
  releaseReason: text("release_reason").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

/* 同事私聊（迁移 0109，v4.9.7）：坐席间点对点
   内部消息——发送只经 sendStaffMessage、会话
   清单只经 listStaffThreads、记录只经
   listStaffMessages（打开即标已读）。只有参与
   双方可见，管理员也不能偷看他人私聊，访客
   永不可见；敏感号码落库前打码、敏感词同客服
   消息口径。改名连带收发人，停用成员不可新发、
   移除成员历史保留原名供对方查看；不进 AI/
   设置迁移包/开放 API/CSV。 */
export const staffMessages = sqliteTable("staff_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  senderName: text("sender_name").notNull(),
  recipientName: text("recipient_name").notNull(),
  body: text("body").notNull(),
  readAt: integer("read_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
