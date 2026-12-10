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
