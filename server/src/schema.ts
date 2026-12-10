import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey(),
  data: text("data").notNull(),
});

export const conversations = sqliteTable("conversations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  visitorName: text("visitor_name").notNull(),
  contact: text("contact").notNull().default(""),
  channel: text("channel").notNull().default("网站"),
  status: text("status", { enum: ["bot", "waiting", "active", "closed"] })
    .notNull()
    .default("bot"),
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
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  conversationId: integer("conversation_id").notNull(),
  sender: text("sender", { enum: ["visitor", "ai", "agent", "system"] }).notNull(),
  body: text("body").notNull(),
  // 送达状态：sent=已送达，failed=未送达（failure_reason 写明原因，如内容被拦截）
  deliveryStatus: text("delivery_status", { enum: ["sent", "failed"] }).notNull().default("sent"),
  failureReason: text("failure_reason").notNull().default(""),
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
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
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
