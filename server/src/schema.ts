import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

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
  // 暂停到期时间：status=snoozed 时有效，到期后 listConversations 懒回流为 waiting 并清空
  snoozedUntil: integer("snoozed_until", { mode: "timestamp_ms" }),
  assignee: text("assignee").notNull().default(""),
  unread: integer("unread").notNull().default(0),
  tags: text("tags").notNull().default(""),
  note: text("note").notNull().default(""),
  satisfaction: integer("satisfaction"),
  sourcePage: text("source_page").notNull().default(""),
  // 指定技能组单独存放，不再塞进客户备注 note
  routingGroup: text("routing_group").notNull().default(""),
  // 会员标识：访客接入时传入的会员 ID（询前表单可填），工作台列表/档案展示
  memberId: text("member_id").notNull().default(""),
  // 演示标记：1=载入演示数据产生，不进统计/客户汇总，可一键清除
  isDemo: integer("is_demo").notNull().default(0),
  // 转人工摘要：访客原问题 / AI 已给答案（没有则「未给出答案」）/ 转接原因 / 转接时间
  handoffQuestion: text("handoff_question").notNull().default(""),
  handoffAiAnswer: text("handoff_ai_answer").notNull().default(""),
  handoffReason: text("handoff_reason").notNull().default(""),
  handoffAt: integer("handoff_at", { mode: "timestamp_ms" }),
  // AI 会话摘要：关闭时尽力生成（要点/待办/情绪三段），客服可手动编辑；生成失败留空
  aiSummary: text("ai_summary").notNull().default(""),
  aiSummaryUpdatedAt: integer("ai_summary_updated_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  sender: text("sender", { enum: ["visitor", "ai", "agent", "system"] }).notNull(),
  body: text("body").notNull(),
  // 消息类型（迁移 0015）：text 文本 / image 图片（含小聚表情，image_url 为
  // blobs 可访问地址或 sticker:<表情名>，body 为「[图片]」/「[表情]」预览文案）
  kind: text("kind", { enum: ["text", "image"] }).notNull().default("text"),
  imageUrl: text("image_url").notNull().default(""),
  // 送达状态：sent=已送达，failed=未送达（failure_reason 写明原因，如内容被拦截）
  deliveryStatus: text("delivery_status", { enum: ["sent", "failed"] }).notNull().default("sent"),
  failureReason: text("failure_reason").notNull().default(""),
  // AI 回答依据来源（如「知识库：退款政策」）；未命中知识条目时为空字符串，不编造来源
  sourceRef: text("source_ref").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const knowledge = sqliteTable("knowledge", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  category: text("category").notNull().default("通用"),
  enabled: integer("enabled").notNull().default(1),
  hits: integer("hits").notNull().default(0),
  // 演示标记：1=模板问答（载入常用模板/演示数据），用户改过内容后清零
  isDemo: integer("is_demo").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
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
  // 演示标记：1=演示工单，工单列表默认隐藏、不进统计
  isDemo: integer("is_demo").notNull().default(0),
  // SLA：创建时按优先级与设置中的时限算出首次响应/解决到期时间；
  // sla_first_response_at 为客服人工回复消息（关联对话客服首次回复，含宏回复）时间；
  // 认领/转交/状态变更/备注等内部动作不算首次响应
  slaFirstResponseDueAt: integer("sla_first_response_due_at", { mode: "timestamp_ms" }),
  slaResolveDueAt: integer("sla_resolve_due_at", { mode: "timestamp_ms" }),
  slaFirstResponseAt: integer("sla_first_response_at", { mode: "timestamp_ms" }),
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
export const aiQuality = sqliteTable("ai_quality", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull().unique(),
  resolved: integer("resolved"),
  sentiment: text("sentiment", { enum: ["positive", "neutral", "negative"] }),
  qualityScore: integer("quality_score"),
  sensitiveHits: text("sensitive_hits").notNull().default(""),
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
  enabled: integer("enabled").notNull().default(1),
  agentName: text("agent_name").notNull().default(""),
  // 第三方快捷登录绑定：provider=wechat/qq；subject 只存渠道用户标识的 SHA-256，
  // 不保存 openid/unionid 明文。普通账号两列均为空。
  authProvider: text("auth_provider", { enum: ["", "wechat", "qq"] }).notNull().default(""),
  authSubject: text("auth_subject").notNull().default(""),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: integer("locked_until", { mode: "timestamp_ms" }),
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
  status: text("status", { enum: ["pending", "accepted", "rejected", "fallback"] }).notNull().default("pending"),
  rejectReason: text("reject_reason").notNull().default(""),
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
  status: text("status", { enum: ["pending", "claimed", "returned", "expired", "paid", "failed"] })
    .notNull().default("pending"),
  providerRef: text("provider_ref").notNull().default(""),
  failureReason: text("failure_reason").notNull().default(""),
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
  status: text("status", { enum: ["pending", "processing", "completed", "failed"] })
    .notNull().default("pending"),
  operator: text("operator").notNull().default(""),
  voucherNo: text("voucher_no").notNull().default(""),
  providerRef: text("provider_ref").notNull().default(""),
  failureReason: text("failure_reason").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

// 资金账本（迁移 0014）：所有资金动作都写账本。
// ref_type: transfer 转账 / redpacket 红包 / refund 退款 / deduction 扣款；
// direction in 入账（待领取资金）/ out 出账（打款/退回）；
// status: pending 待处理 / processing 处理中 / completed 已完成 / failed 失败。
export const ledger = sqliteTable("ledger", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  refType: text("ref_type", { enum: ["transfer", "redpacket", "refund", "deduction"] }).notNull(),
  refId: integer("ref_id").notNull(),
  direction: text("direction", { enum: ["in", "out"] }).notNull().default("out"),
  amountCents: integer("amount_cents").notNull(),
  reason: text("reason").notNull().default(""),
  operator: text("operator").notNull().default(""),
  status: text("status", { enum: ["pending", "processing", "completed", "failed"] })
    .notNull().default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
