# 聚众客服 Flutter 原生桌面客户端 API 清单

> 用途：Flutter 桌面客户端（客服工作台）对照实现服务端接口的清单文档。**只含接口契约，不含 Flutter 代码。**
>
> - 服务端源码版本：`server/src/update-core.ts` 中 `CURRENT_VERSION = "1.7.0"`（2026-12-10）；部署包参考件为 v1.5.0，见 §1.5 的版本差说明。
> - 源码依据：`~/workspace/ts-spaces/ke-fu-xi-tong/server/src/actions.ts`（8,403 行）、`server/src/schema.ts`、`server/src/privileged.ts`、`server/src/update-core.ts`、`DATA-PLAN.md`；部署入口 `~/workspace/juzhong-team/deploy-package/juzhong-kefu-v1.5.0/server.bundle.mjs`；Web 客户端调用方式 `client/src/api.ts`、`client/src/App.tsx`。
> - **动作总数：143 个**（`defineAction` 出现 144 次，含 1 次 import；其中 119 个在 `actions` 对象内缩进定义，24 个在 7500 行后顶格定义：`sendImageMessage`、`getPayStatus`、`startCall`、`sendCallSignal`、`getCallSignals`、`acceptCall`、`rejectCall`、`endCall`、`listCallHistory`、`createChatTransfer`、`listChatTransfers`、`claimChatTransfer`、`returnChatTransfer`、`executeTransferPayout`、`listTransactions`、`createTransaction`、`createAfterSale`、`executeAfterSalePayout`、`confirmAfterSaleVoucher`、`listAfterSales`、`listLedger`、`exportLedgerCsv`、`getPayConfig`、`savePayConfig`）。先前“119 个”的统计是不全的，以本数 143 为准。
> - 约定：下文“必填”指 zod 校验无 `.default()`/`.optional()`、缺失即报参数校验失败；“可选”指有默认值或 `.optional()`，不传时用服务端默认值。时间字段一律 UTC 毫秒存库、接口返回 ISO 8601 字符串（如 `2026-12-10T08:00:00.000Z`），客户端按本地时区渲染。金额一律**整数分**（`amountCents`），只有聊天转账/红包入参 `amount` 例外（单位元，见 §3.14）。
> - 权限图例：`公开` = 不校验登录；`登录` = 须有效 `sessionToken`；`管理员` = 登录且 `role=admin`；`登录+占用` = 登录且须通过占用校验（见 §3.6）；`双口径` = 访客/客服两条路径，见各条备注；`仅接待客服`在本文中无单独动作——接待关系通过“占用校验 / 转接目标校验 / 通话归属校验”实现，见各条备注。

---

## 1. 传输契约

### 1.1 Base URL 构成

| 项 | 说明 |
|---|---|
| Base URL | 部署的服务器地址，由用户首次启动时填写并做 `/health` 校验（与 Electron 桌面端、Capacitor 移动端一致的模式）。例如 `https://kefu.hrsapi.com`（用户已部署域名，仅作格式示例）。不写死域名、不写死端口。 |
| 同源 | 前端静态资源、`/actions`、`/health`、`/blobs/<key>` 同源提供。Flutter 桌面端直接请求该 Base URL 即可，无需 CORS 配置（服务端不发 CORS 头，相对路径 `./actions` 只在 Web 端内有效）。 |
| 协议 | 生产必须 https；更新服务地址校验另见 §5.4。 |
| 请求体大小上限 | 部署包 `MAX_BODY_BYTES = 10 * 1024 * 1024`（10 MB），超限返回 HTTP 413 `{error:"请求体过大"}`。Base64 图片类入参计入此上限。 |

### 1.2 POST /actions —— 唯一业务入口

所有动作都走这一个 HTTP 端口（客户端已类型化封装 237 个），没有 REST 资源路径。

**请求**

```http
POST {baseUrl}/actions
Content-Type: application/json
```

```json
{
  "action": "listConversations",
  "args": { "sessionToken": "…", "bucket": "all", "tag": "" }
}
```

- `action`（string，必填）：动作名，大小写敏感，与 §3 表中的名称完全一致。
- `args`（object）：该动作的请求参数；**`sessionToken` 是 args 里的一个普通字段，不是 HTTP Header**（Web 端 `api.ts` 用 Proxy 在每次调用时自动注入 `sessionToken: storedSessionToken()`，其余参数原样透传；公开动作不传或传空串也可）。
- 非 POST 方法访问 `/actions` 返回 HTTP 405 `{error:"仅支持 POST"}`。

**成功响应**（HTTP 200，部署包行为）

```json
{ "data": { "conversations": [ … ] } }
```

即业务返回对象包在 `data` 里；Flutter 端须解一层 `data` 再按 §3 的“返回”字段解析。

**错误响应**（部署包行为）

```json
{ "error": "请先登录" }
```

- HTTP 状态码：参数校验失败与业务异常一般为 HTTP 500（`e.status` 有值时用该值）；JSON 解析失败 400；请求体超限 413；非 POST 405。
- 错误 `error` 为中文字符串，直接展示给用户即可（例如 `请先登录`、`登录已过期，请重新登录`、`只有管理员可以进行此操作`、`该通话不属于你接待的会话`）。
- zod 参数校验失败时错误形如 `参数校验失败: sessionToken …; bucket …`（字段路径 + 校验信息，以 `; ` 连接）。
- **注意**：部分动作不抛错、改用返回值里的 `ok:false + message` 表示业务失败（登录类、验证码类、`checkUpdate`、`applyUpdate`、`createAfterSale` 的二次确认等），Flutter 端必须同时处理“HTTP 错误”和“`ok:false`”两种失败。

### 1.3 GET /health

```http
GET {baseUrl}/health
```

部署包 v1.5.0 实测返回：

```json
{ "ok": true, "version": "1.5.0", "llm": false }
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `ok` | boolean | 服务是否健康。 |
| `version` | string | 服务端版本号（部署包为 `1.5.0`；源码当前为 `1.7.0`，见 §1.5）。 |
| `llm` | boolean | 大模型是否已配置（`LLM_API_KEY && LLM_BASE_URL && LLM_MODEL` 均有值）。为 `false` 时 AI 走知识库关键词匹配 + 转人工降级。 |

Flutter 首次填写服务器地址时应先调 `GET /health`：`ok=true` 且能解析 `version` 才算地址可用；`version` 可用于提示服务端版本过旧。注意：历史上该域名曾出现 `/health` 返回 HTML（Nginx 未代理到后端）的情况，Flutter 端须按“返回不是 JSON / `ok` 不为 true”判失败，不要只看 HTTP 200。

### 1.4 sessionToken —— 登录会话令牌

**获得**

| 动作 | 返回 |
|---|---|
| `login` / `loginWithCode` / `quickLogin`（成功时） | `{ok:true, sessionToken, user, message, seatFull}`；`sessionToken` 为 64 位十六进制随机串（32 字节随机数），**明文只在登录响应里给一次**，服务端库里只存其 SHA-256 哈希。 |
| `getSession` | 不签发新令牌，只校验并返回 `{user}`。 |
| 第三方首次登录 | 同上，自动建普通客服成员后签发。 |

**有效期**：`remember=true`（记住登录）→ **30 天**；`remember=false` → **1 天**。服务端 `SESSION_DAYS_REMEMBER = 30`，`SESSION_DAYS_DEFAULT = 1`。

**传递**：每个动作的 `args.sessionToken` 字段；Web 端实现为记住登录存 `localStorage["juzhong-session-token"]`、不记住存 `sessionStorage` 同键，Flutter 端对应存到安全存储（记住登录用持久化存储，不记住用内存/会话级存储），每次请求自动带上。

**失效情形**：过期（服务端删行并报 `登录已过期，请重新登录`）；退出登录（`logout` 删当前会话）；改密码/重置密码/停用/删除/强制下线（删该账号全部会话，立即踢下线）；账号停用。

**校验规则**（`requireAuth`，`actions.ts:396` 起）：无 token → `请先登录`；会话不存在/过期 → `登录已过期，请重新登录`；账号不存在 → `账号不存在，请重新登录`；账号停用 → `账号已被停用，请联系管理员`；`mustChangePassword=1`（默认管理员 `admin/admin123456` 首次登录或被重置密码后）时，除 `changeAccountPassword` 等少数 `allowMustChange` 动作外一律报 `首次登录请先修改初始密码`；`admin:true` 时非管理员报 `只有管理员可以进行此操作`。每次校验成功会更新会话 `lastSeenAt`。

**角色与数据可见范围**：管理员看全部；普通客服只能接待对话、处理工单、看自己的数据——`stats`、`getAiInsights` 按本人过滤（`assignee/owner = 本人 agentName`），`listPhrases` 只返回团队话术 + 本人个人话术。

### 1.5 访客通话令牌 visitorToken

与 `sessionToken` 是**两套独立凭证**，不要混用：

- **签发**：`visitorStart`（访客开启新对话时）返回 `{id, visitorToken}`；老对话（v1.7.0 之前创建、创建时未签发）用 `getVisitorToken` 补发，**已有有效令牌时拒绝重复领取**（`访客通话凭证已发放，请使用原凭证`）。
- **形态**：明文只在签发响应里返回一次；库里（`visitor_tokens` 表）只存 SHA-256 哈希；与**单个对话绑定**，**7 天过期**；过期/作废时删行。
- **传递**：通话类动作的 `args.visitorToken` 字段（`startCall`、`sendCallSignal`、`getCallSignals`、`acceptCall`、`rejectCall`、`endCall`、`listCallHistory` 均有该字段，`z.string().max(200).default("")`）。Web 端与对话 id 一起存 `localStorage["juzhong-visitor-token"]`（JSON `{conversationId, token}`），只随对话创建/清除而写入/清除。
- **校验**（`requireVisitorToken`，`actions.ts:442`）：缺失 → `缺少访客通话凭证，请重新开始对话`；哈希对不上或与对话不绑定 → `访客通话凭证无效，请重新开始对话`；过期 → `访客通话凭证已过期，请重新开始对话`。
- **优先级**：通话鉴权 `authorizeCallAccess` 中**令牌优先于登录会话**——访客端调用带了令牌就按访客校验，避免同一浏览器已登录客服账号时把访客误判成客服；客服侧不传令牌、走登录会话（管理员可操作全部；接待客服可操作自己接待的会话；待接入/`bot` 状态的会话任何客服均可接手来电；已被他人接待的进行中会话，其他客服不得操作）。
- **Flutter 桌面端注意**：桌面端是客服侧，通话动作**不传 `visitorToken`**、只传 `sessionToken`。`visitorToken` 只在实现“访客端/嵌入式聊天”时才需要。

### 1.6 版本差说明（部署包 v1.5.0 vs 源码 v1.7.0）

- 部署包 `server.bundle.mjs` 内 `CURRENT_VERSION / VERSION = "1.5.0"`；源码 `update-core.ts` 为 `1.7.0`，`CURRENT_VERSION_DATE = "2026-12-10"`。本文档以**源码 1.7.0** 为准；若 Flutter 连接的是 v1.5.0 部署包，v1.6.0/v1.7.0 新增的动作（宏、触发器、访客监控、通话令牌鉴权、质检全量、知识库文件导入等）不存在，调用会报未知动作。
- 部署包的 `/health` 返回 `llm` 字段；源码托管版的 `/health` 不在本文档核实范围内，以部署包为准。
- 在线更新的宿主能力（下载/验签/备份/重启）在 `privileged.ts` 的 `updateContracts` / `updateHandlers` 中，不经过 `/actions`，Flutter 端不可直接调用（见 §5.4）。

---

## 2. 共享输出类型

时间字段均为 ISO 字符串；`nullable` 表示可为 `null`。下表按服务端 zod 定义（`actions.ts` 中的 `*Out` 对象）逐字转写。

### 2.1 accountOut（账号）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | number | 账号 id |
| `username` | string | 登录账号（手机号/邮箱/用户名，唯一） |
| `name` | string | 显示姓名（坐席姓名口径） |
| `phone` / `email` | string | 绑定的手机号/邮箱（可空串） |
| `role` | `admin` \| `agent` | 管理员 / 普通客服 |
| `enabled` | boolean | 是否启用 |
| `mustChangePassword` | boolean | 是否仍在用初始/默认密码，登录后须先改密 |
| `agentName` | string | 关联的坐席姓名 |
| `authProvider` | `""` \| `wechat` \| `qq` | 第三方绑定渠道，普通账号为空串 |
| `lastLoginAt` | string \| null | 上次登录时间 |
| `createdAt` | string | 创建时间 |

### 2.2 convOut（会话）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | number | 会话 id |
| `visitorName` / `contact` | string | 访客名 / 联系方式 |
| `channel` | string | 渠道：`网站` / `公众号` / `小程序` / `APP` / `对话链接` |
| `status` | `bot` \| `waiting` \| `active` \| `closed` \| `snoozed` | 机器人接待中 / 待接入 / 接待中 / 已结束 / 已暂停 |
| `priority` | `低` \| `普通` \| `高` \| `紧急` | 会话优先级 |
| `assignee` | string | 接待客服姓名（空=未指派） |
| `unread` | number | 未读数（客服侧口径；只在接入/回复时清零，点开预览不清零） |
| `tags` | string | 标签（逗号分隔的扁平字符串） |
| `note` | string | 客户备注 |
| `satisfaction` | number \| null | 满意度 1–5，未评为 null |
| `sourcePage` | string | 来源页面 |
| `routingGroup` | string | 指定技能组名（独立字段，不再塞备注） |
| `memberId` | string | 会员标识（访客询前表单填写） |
| `isDemo` | boolean | 是否演示数据（默认隐藏、不进统计） |
| `snoozedUntil` | string \| null | 暂停回流时间 |
| `handoffQuestion` / `handoffAiAnswer` / `handoffReason` / `handoffAt` | string / string / string / string\|null | 转人工摘要：访客原问题 / AI 已给答案（无实质答案为 `未给出答案`）/ 转接原因 / 转接时间 |
| `aiSummary` / `aiSummaryUpdatedAt` | string / string\|null | AI 会话摘要（要点/待办/情绪三段文本）及更新时间 |
| `handledAt` | string \| null | 当前接待客服接手时间 |
| `occupancy` | occupancyOut \| null | 占用快照（见下）；无人占用时为 null |
| `lastMessage` / `lastMessageSourceRef` | string | 最后一条消息正文 / 其 AI 来源（如 `知识库：退款政策`，无来源为空串） |
| `searchText` | string | 供客户端本地关键词搜索的拼接文本（最近消息正文拼接，上限约 4000 字符） |
| `createdAt` / `updatedAt` | string | 创建 / 最后更新时间 |

`occupancyOut`：`{by: string（占用客服）, since: string\|null, minutes: number（已占用分钟）, presence: online\|busy\|offline, active: boolean, lastActiveAt: string\|null, idleMinutes: number\|null}`。

### 2.3 msgOut（消息）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` / `conversationId` | number | 消息 id / 所属会话 |
| `sender` | `visitor` \| `ai` \| `agent` \| `system` | 发送方 |
| `body` | string | 正文；图片消息为 `[图片]`、表情为 `[表情]` |
| `kind` | `text` \| `image` | 文本 / 图片（含表情） |
| `imageUrl` | string | 图片地址：`blobs` 可访问地址，或表情 `sticker:<表情名>`；文本消息为空串 |
| `deliveryStatus` | `sent` \| `failed` | 送达状态 |
| `failureReason` | string | 未送达原因（如内容被拦截），送达时为空串 |
| `sourceRef` | string | AI 回答依据（如 `知识库：退款政策`），无命中为空串 |
| `sensitiveHits` | string | 命中的敏感词，多个用 `、` 分隔 |
| `createdAt` | string | 发送时间 |

### 2.4 visitorOut（在线访客）

`visitorId, name, currentUrl, currentTitle, referrerDomain, sourceType: direct\|search\|external, device: desktop\|mobile, browser, region`（无可信来源时为空串，绝不编造）, `firstSeenAt, lastSeenAt, pageEnteredAt, staySeconds`（本页停留秒）, `totalSeconds`（本次访问总秒）, `hasConversation: boolean, conversationId: number\|null, pendingInvite: {id, agentName, createdAt}\|null, lastInvite: {status, agentName, createdAt}\|null`。

### 2.5 callOut（通话）

`id, conversationId, type: voice\|video, callerRole: visitor\|agent, callerName, calleeName, status: ringing\|accepted\|rejected\|missed\|ended, startedAt: string\|null`（接听时刻）, `endedAt: string\|null, durationSeconds: number, createdAt: string`。

### 2.6 chatTransferOut（聊天转账/红包）

`id, conversationId, senderRole: visitor\|agent, senderName, receiverName, kind: transfer\|redpacket, amountCents: number`（分）, `message, status: pending\|claimed\|returned\|expired\|paid\|failed, providerRef`（支付渠道交易号）, `failureReason, createdAt, claimedAt: string\|null`。

### 2.7 transactionOut / afterSaleOut / ledgerOut

- `transactionOut`：`id, orderNo, sellerName, buyerName, productName, amountCents, status: paid\|refunded\|partially_refunded\|deducted, createdAt`。
- `afterSaleOut`：`id, transactionId, type: refund\|deduction, amountCents, reason, status: pending\|processing\|completed\|failed, operator, voucherNo, providerRef, failureReason, createdAt, updatedAt`。
- `ledgerOut`：`id, refType: transfer\|redpacket\|refund\|deduction, refId, direction: in\|out, amountCents, reason, operator, status: pending\|processing\|completed\|failed, createdAt`。

### 2.8 transferOut（会话转接记录）

`id, conversationId, fromAgent, toGroup, toAgent, reason, summary, todo, status: pending\|accepted\|rejected\|fallback, rejectReason, acceptedBy, createdAt, resolvedAt: string\|null`。`getConversation` 的 `latestTransfer` 在此基础上多一个 `customerTags: string`。

### 2.9 skillGroupOut / triggerRuleOut / triggerLogOut / conversationEventOut / payConfigOut

- `skillGroupOut`：`id, name, description, questionTypes, members: string[], createdAt`。
- `triggerRuleOut`：`id, name, enabled, matchMode: all\|any, events: TriggerEvent[], conditions: TriggerCondition[], actions: TriggerAction[], sortOrder, createdAt, updatedAt`（条件/动作结构见 §3.10）。
- `triggerLogOut`：`id, ruleId, ruleName, conversationId, event, eventLabel, matchedConditions: string, actions: [{type, ok, detail}], status: success\|partial\|failed, createdAt`。
- `conversationEventOut`：`id, conversationId, type: accept\|takeover\|release, operator, fromAgent, toAgent, detail, createdAt`。
- `payConfigOut`：`{provider: none\|wechat\|alipay, merchantIdMasked: string`（打码商户号）, `configured: boolean, hasApiKey: boolean}`——密钥永不返回明文。

### 2.10 settings（getSettings / saveSettings 的 settings 对象）

`settingsSchema`（`actions.ts:30` 起）字段全表。Flutter 设置页须按此结构整包提交（`saveSettings` 只接受完整对象；服务端对敏感字段有保留旧值逻辑，见备注）。

| 字段 | 类型 / 默认 | 说明 |
|---|---|---|
| `brandName` | string(1–40)，必填 | 品牌名，默认 `聚众客服` |
| `welcome` | string(≤300) | 欢迎语，默认 `您好，我是智能客服小助手，有什么可以帮您？` |
| `offlineMessage` | string(≤300) | 离线留言 |
| `aiMode` | `always` \| `offline` \| `off` | AI 接待方式：始终 / 仅离线 / 关闭 |
| `aiName` | string(1–30) | AI 客服名，默认 `AI 客服` |
| `widgetColor` | string(≤20) | 挂件主色，默认 `#2563eb` |
| `quickButtons` | string[](≤8，每项 1–40 字) | 快捷按钮，默认 `["怎么退款？","查一下物流","转人工客服"]` |
| `channels` | `[{name: channelEnum, enabled}]` (≤5) | 接入渠道开关 |
| `agents` | 数组(≤50)：`{name(1–30), group(≤30), online: boolean, account(≤40, 默认""), presence: online\|busy\|offline, enabled(默认 true), capacity: int 1–50, 默认 5}` | 坐席列表 |
| `seatLimit` | int 1–50，默认 5 | 坐席上限（同时在线接待人数） |
| `memberLevelNames` | string[4] | 会员等级名，默认 `["普通","银卡","金卡","钻石卡"]` |
| `memberLevels` | `Record<访客名, 0–3>` | 客户会员等级映射 |
| `assignStrategy` | `round_robin` \| `priority` | 分配策略：轮流 / 优先 |
| `queueEnabled` | boolean，默认 true | 排队开关 |
| `returningCustomerFirst` | boolean，默认 false | 回头客优先派给上次客服 |
| `lastAssignedAgent` | string(≤30) | 上次分配客服（轮流策略游标） |
| `channelId` | string(≤80)，必填 | 渠道 ID |
| `httpTools` | 数组(≤20)：`{id(≤60), name(1–60), description(≤300), url(≤500), method: GET\|POST\|PUT\|PATCH\|DELETE, authType: none\|apiKey\|bearer, authValue(≤500), hasAuth, params: [{name(1–60), type: string\|number\|boolean\|array, source: ai\|system, systemVar(≤60), description(≤200)}] (≤10), enabled}` | AI HTTP 工具（最多 20 个） |
| `accountStatus` | `trial` \| `expiring` \| `expired` \| `seatsFull` | 账号状态（设置里可切换演示） |
| `notifyVisit` / `notifyMessage` | boolean，默认 true | 访客来访 / 新消息提醒开关 |
| `soundReminder` | boolean，默认 true | 声音提醒开关 |
| `avatarOverrides` | `Record<姓名, blobs key>` | 头像覆盖；**只能经 `setAvatar`/`removeAvatar` 修改，`saveSettings` 保留旧值** |
| `avatarUrls` | `Record<姓名, 可访问地址>` | 回读时解析，不落库 |
| `quickLoginWechatEnabled` / `quickLoginQqEnabled` | boolean，默认 true | 微信 / QQ 快捷登录开关 |
| `wechatAppId` / `wechatAppSecret` / `hasWechatSecret` / `wechatRedirectUri` | string | 微信开放平台网站应用配置；**回读时 `wechatAppSecret` 清空，只给 `hasWechatSecret` 标记** |
| `qqAppId` / `qqAppKey` / `hasQqAppKey` / `qqRedirectUri` | string | QQ 互联配置；同理 `qqAppKey` 回读清空 |
| `accountPhone` / `accountEmail` / `accountPasswordHash` / `hasAccountPassword` | string | 账号安全；**密码只存 PBKDF2 哈希，回读清空，只给标记；只能经账号安全专用动作修改，`saveSettings` 保留旧值** |
| `twoFactorEnabled` | boolean，默认 false | 双重认证（身份验证器 TOTP，v4.3.8）；开启走 beginTwoFactorSetup→confirmTwoFactorSetup |
| `updateServerUrl` / `updateChannel: stable\|beta` / `updateAutoInstall` / `updateInstanceId` / `updateBlacklist: string[]`（≤20） | — | 在线更新配置；实例 id 与黑名单由服务端管理，普通保存保留旧值 |
| `verifySmsUrl` / `verifySmsToken` / `hasVerifySmsToken` / `verifySmsTemplateId` / `verifySmsSignName` | string | 短信验证码发送服务（POST JSON `{phone, code, purpose, templateId, signName}`，可带 `Authorization: Bearer <token>`）；token 回读清空 |
| `verifyEmailProvider: webhook\|resend` / `verifyEmailUrl` / `verifyEmailToken` / `hasVerifyEmailToken` / `verifyEmailFrom` | string | 邮箱验证码发送服务；token 回读清空 |
| `payProvider: none\|wechat\|alipay` / `payMerchantId` / `payApiKey` / `hasPayApiKey` | — | 支付渠道；真实值存 settings 表三列，`getSettings` 只回渠道与打码商户号，密钥永不回显；**只能经 `getPayConfig`/`savePayConfig` 修改，`saveSettings` 保留旧值** |
| `sla` | `{低/普通/高/紧急: {firstResponseHours, resolveHours}}` | 工单 SLA 时限，默认 低 24/72、普通 8/24、高 4/8、紧急 1/4（小时） |
| `occupancyTimeoutMinutes` | int 1–120，默认 10 | 占用超时分钟数 |

**`getSettings` 回读清洗规则**：`wechatAppSecret`、`qqAppKey`、`accountPasswordHash`、`verifySmsToken`、`verifyEmailToken`、`payApiKey` 一律清空明文、只给 `has*` 标记；`avatarUrls` 由服务端现算。Flutter 提交 `saveSettings` 时这些秘密字段传空串/原值均可，服务端保留旧值；**不要**把回读到的空串当成“用户清空了密钥”再提交覆盖——服务端已做保留，但客户端不要主动传空去“清除”。

### 2.11 枚举总表

- 渠道 `channelEnum`：`网站` / `公众号` / `小程序` / `APP` / `对话链接`
- 会话状态 `statusEnum`：`bot` / `waiting` / `active` / `closed` / `snoozed`
- 优先级：`低` / `普通` / `高` / `紧急`
- 工单状态：`待处理` / `处理中` / `已解决` / `已关闭`（服务端强制单向流转，不可回退）
- 角色 `roleEnum`：`admin` / `agent`
- 消息发送方：`visitor` / `ai` / `agent` / `system`
- 通话状态：`ringing` / `accepted` / `rejected` / `missed` / `ended`
- 转账状态：`pending` / `claimed` / `returned` / `expired` / `paid` / `failed`
- 售后状态：`pending` / `processing` / `completed` / `failed`；订单状态：`paid` / `refunded` / `partially_refunded` / `deducted`
- 质检情绪：`positive` / `neutral` / `negative`；复核状态：`pending_review` / `reviewed`
- 触发器事件：`message_received` / `conversation_created` / `handoff` / `wait_timeout`
- 更新检查状态：`not_configured` / `up_to_date` / `update_available` / `error`

---

## 3. 动作全表

> 阅读说明：每组一个表；“参数”列格式为 `字段: 类型（必填/可选，约束）`，未注明的均为可选（有默认值）；“返回”列为成功时 `data` 的字段；错误一律走 §1.2 的 `{error}` 或返回值 `ok:false`。`sessionToken` 在每个需登录的动作里都是必填参数（`string ≤200`，默认 `""`，空串=未登录），下表不再每行重复写出，仅在权限列体现。

### 3.1 认证与账号（17 个）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `authStatus` | 登录页状态：品牌名、默认密码是否未改、验证码与快捷登录配置 | 无 | `brandName`, `defaultPasswordActive: boolean`, `smsConfigured`, `emailConfigured`, `wechatConfigured`, `wechatAppId`, `wechatRedirectUri`, `quickLoginWechatEnabled`, `quickLoginQqEnabled`, `qqConfigured`, `qqAppId`, `qqRedirectUri` | 公开 | 登录页首屏调用；`wechatAppId` 等仅用于判断渠道是否可点，不含密钥 |
| `login` | 账号密码登录（手机号/邮箱/用户名均可） | `account: string 必填(1–120)`, `password: string 必填(1–100)`, `remember: boolean 可选，默认 true` | `{ok, sessionToken, user: accountOut\|null, message, seatFull: boolean}`（见 §2.1 与登录响应说明） | 公开 | 输错 5 次锁定 15 分钟；坐席满时普通客服 `ok:false, seatFull:true`，管理员仍可登录（`message` 提示可强制下线腾位）；成功时 `message="登录成功"` |
| `register` | 注册开通普通客服 | `account: string 必填(1–120，须为手机号或邮箱)`, `name: string 必填(1–30)`, `password: string 必填(8–100)`, `confirmPassword: string 必填(1–100)`, `code: string 可选(≤10，默认"")` | 成功抛错外无固定返回（失败抛错，如 `该手机号/邮箱已注册`、`该姓名已被使用`） | 公开 | 验证码通道已配置时注册必须验码；未配置时仅密码开通并在界面明示 |
| `sendVerificationCode` | 发送短信/邮箱验证码 | `target: string 必填(1–120)`, `purpose: enum 必填 login\|register\|reset` | `{ok, configured: boolean, message}` | 公开 | 验证码真实生成存库（哈希、10 分钟过期、最多试 5 次、60 秒限频）；发送走设置里配置的短信/邮箱 HTTP 接口，**未配置时 `ok:false`、不假装发送成功** |
| `loginWithCode` | 验证码登录 | `target: string 必填(1–120)`, `code: string 必填(1–10)`, `remember: boolean 可选，默认 true` | 同 `login` 的登录响应 | 公开 | 5 次锁定规则同 `login` |
| `quickLogin` | 微信/QQ 快捷登录（code 换会话） | `provider: enum 必填 wechat\|qq`, `code: string 必填(1–500)`, `state: string 可选(≤200)`, `remember: boolean 可选，默认 true` | 同 `login` 的登录响应 | 公开 | 渠道关闭 → `ok:false`（未开启）；凭证未配齐 → `ok:false`（未配置）；首次登录自动建普通客服成员（`auth_provider/auth_subject` 只存渠道标识 SHA-256）；完整流程见 §5.3 |
| `setQuickLoginEnabled` | 开关某一快捷登录渠道（即时生效） | `provider: enum 必填 wechat\|qq`, `enabled: boolean 必填` | `{ok, provider, enabled, message}` | 管理员 | 关闭后登录页不显示该渠道，服务端也拒绝登录 |
| `resetPasswordWithCode` | 验证码找回密码 | `target: string 必填(1–120)`, `code: string 必填(1–10)`, `newPassword: string 必填(8–100)`, `confirmPassword: string 必填(1–100)` | `{ok, message}` | 公开 | 成功后旧会话全部失效 |
| `getSession` | 校验当前会话并返回账号 | `sessionToken` | `{user: accountOut\|null}`（未登录/过期返回 `user:null`，不抛错） | 公开（有 token 时校验） | Web 端每 30 秒轮询一次（见 §4）；Flutter 启动与恢复前台时调用 |
| `logout` | 退出登录 | `sessionToken` | `{ok}` | 公开（有 token 时删除该会话） | 只删当前会话；其他设备会话不受影响 |
| `setMyPresence` | 设置本人在线状态 | `presence: enum 必填 online\|busy\|offline` | `{ok, presence}` | 登录 | 影响坐席占用与分配 |
| `verifyAccountPassword` | 验证当前密码（敏感操作前置） | `password: string 必填(1–100)` | `{ok, hasPassword}` | 登录（`allowMustChange`） | 未设密码时 `hasPassword=false`，首次引导设置 |
| `changeAccountPhone` | 改绑手机号（须先验当前密码） | `currentPassword: string 必填(1–100)`, `phone: string 必填(11 位，/^1[3-9]\d{9}$/)` | `{ok}` | 登录（`allowMustChange`） | 服务端复验当前密码 |
| `changeAccountEmail` | 改绑邮箱（须先验当前密码） | `currentPassword: string 必填(1–100)`, `email: string 必填(邮箱格式)` | `{ok}` | 登录（`allowMustChange`） | 同上 |
| `changeAccountPassword` | 改登录密码 | `currentPassword: string 必填(1–100)`, `newPassword: string 必填(8–100)`, `confirmPassword: string 必填(1–100)` | `{ok}` | 登录（`allowMustChange`） | 成功后除当前会话外其他会话全部失效；`mustChangePassword` 清零 |
| `beginTwoFactorSetup` | 开始绑定双重认证 | `currentPassword` | `{ok, secret, otpauthUrl, expiresAt, message}` | 登录 | 密钥只回本人一次，10 分钟内确认；已开启须先关闭 |
| `confirmTwoFactorSetup` | 确认开启双重认证 | `code: 验证器6位码` | `{ok, twoFactorEnabled, recoveryCodes[8], message}` | 登录 | 恢复码只回一次，其他设备会话失效 |
| `setTwoFactorEnabled` | 关闭双重认证 | `enabled=false`, `currentPassword`, `code: 验证器码/恢复码` | `{ok, twoFactorEnabled, message}` | 登录 | 直接开启被拒绝并指明绑定路径；关闭验密码+码 |
| `regenerateTwoFactorRecoveryCodes` | 重生恢复码 | `currentPassword`, `code` | `{ok, recoveryCodes[8], message}` | 登录 | 旧码全部作废，新码只回一次 |
| `resetAccountTwoFactor` | 管理员重置成员双重认证 | `id` | `{ok}` | 管理员 | 不能重置自己；清绑定+恢复码并踢下线 |
| `verifyTwoFactorLogin` | 登录二步验证第二步 | `challengeToken`, `code: 验证器码/恢复码` | 登录响应 | 公开（凭挑战令牌） | 挑战 5 分钟、最多试 5 次；输错可重试回原挑战 |
| `listRingingCalls` | 全局访客来电列表 | 无 | `{items, total, truncated, limit}` | 登录 | 最早响铃在前最多 20 条，全局弹窗轮询 |
| `sendFileMessage` | 发送文件消息 | `conversationId`, `senderRole=agent`, `fileName`, `dataBase64`, `clientMessageId?` | `{ok, messageId, fileName, fileSize, fileUrl}` | 登录 | PDF/TXT/LOG/CSV/DOC/DOCX/XLS/XLSX/PPT/PPTX/ZIP ≤5MB，魔数校验 |
| `mySummary` | “我的”今日数据 | `timeZone: string 可选(≤64，默认 Asia/Shanghai)` | `{todayHandled: number（今日接待数，按当天客服发消息/接入记录计）, openTickets: number（未关闭真实工单，含已解决）}` | 登录 | 普通客服只算本人；演示数据排除 |

**登录响应**（`login` / `loginWithCode` / `quickLogin` 共用 `loginResponse`）：`{ok: boolean, sessionToken: string（失败时 ""）, user: accountOut|null, message: string, seatFull: boolean}`。默认管理员：`admin` / `admin123456`，首次登录 `mustChangePassword=true` 须强制改密。

### 3.2 成员管理（8 个，全部管理员）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `listAccounts` | 列出全部成员 | — | `{items: (accountOut & {presence: online\|busy\|offline\|none, loggedIn: boolean, locked: boolean})[], onlineSeats: number, seatLimit: number}` | 管理员 | 顶部“坐席已用 n/m”即 `onlineSeats/seatLimit` |
| `createAccount` | 添加成员 | `account: string 必填(1–120)`, `name: string 必填(1–30)`, `role: enum 可选 admin\|agent，默认 agent`, `password: string 必填(6–100)` | `{ok, user: accountOut}` | 管理员 | 初始密码至少 6 位；管理员可生成随机密码并复制（客户端行为）；操作记入 `listAccountEvents` |
| `updateAccount` | 修改成员姓名/角色/手机/邮箱 | `id: int 必填(>0)`, `name: string 必填(1–30)`, `role: enum 必填 admin\|agent`, `phone: string 可选(≤20)`, `email: string 可选(≤120)` | `{ok}` | 管理员 | 至少保留一个管理员（服务端校验，删/降级最后一个管理员会失败） |
| `resetAccountPassword` | 重置成员密码 | `id: int 必填`, `password: string 必填(6–100)` | `{ok}` | 管理员 | 重置后该成员 `mustChangePassword=1` 且全部会话失效（踢下线） |
| `setAccountEnabled` | 停用/启用成员 | `id: int 必填`, `enabled: boolean 必填` | `{ok}` | 管理员 | 停用即删其会话、立即失效 |
| `deleteAccount` | 移除成员（二次确认，不可恢复） | `id: int 必填` | `{ok}` | 管理员 | 删其会话；至少保留一个管理员 |
| `forceOfflineAccount` | 强制下线（腾坐席） | `id: int 必填` | `{ok}` | 管理员 | 删其会话；离线不占坐席 |
| `listAccountEvents` | 成员操作记录 | — | `{items: [{id, actor, target, action, detail, createdAt}]}`（最新在前，上限 100 条） | 管理员 | 记录添加/修改/重置密码/停用启用/移除/强制下线/注册 |

### 3.3 设置（5 个）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `getSettings` | 读取全部设置 | — | `{settings}`（结构见 §2.10，秘密字段已清空） | 登录 | 普通客服也可读（设置页部分分组按角色隐藏是客户端行为） |
| `saveSettings` | 保存全部设置 | `settings: settingsSchema 必填`（整包提交，见 §2.10） | `{ok}` | 管理员 | 秘密字段（密钥类）与 `avatarOverrides`、`pay*`、`accountPasswordHash`、`updateInstanceId`、`updateBlacklist` 一律保留旧值，不会被本次提交覆盖；Web 端按分组保存也是整包提交本组字段叠加已保存值 |
| `setAvatar` | 上传更换某人头像 | `name: string 必填(1–80，坐席/访客姓名)`, `dataBase64: string 必填(1–3,000,000 字符，纯 Base64，不含 data: 前缀)`, `mimeType: enum 必填 image/jpeg\|image/png\|image/webp\|image/gif` | `{ok}` | 登录 | 文件 ≤2MB（二进制）；存 `blobs`，key 为 `avatars/<时间戳>-<随机>.jpg/png/webp/gif`；成功后旧头像文件删除；头像回读见 `settings.avatarUrls`；上传方式见 §5.1 |
| `removeAvatar` | 删除上传头像，恢复默认照片 | `name: string 必填(1–80)` | `{ok}` | 登录 | 无上传头像时直接返回 `{ok:true}` |
| `setMemberLevel` | 改客户会员等级 | `name: string 必填(1–80，访客名)`, `level: int 必填 0–3`（0 普通 / 1 银卡 / 2 金卡 / 3 钻石卡，等级名见 `settings.memberLevelNames`） | `{ok}` | 登录 | 写 `settings.memberLevels` |

### 3.4 会话与消息（11 个）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `listConversations` | 列出对话（含最后一条消息预览），按最近更新倒序 | `bucket: enum 可选 mine\|waiting\|all\|snoozed\|closed，默认 all`, `tag: string 可选(≤60)` | `{conversations: convOut[]}` | 登录 | 上限 200 行；读取时懒处理：已暂停到期自动回流 waiting、等待超时触发器懒扫描、过期占用懒释放；**没有 `channel` / `searchText` / `includeDemo` / 分页参数**——渠道、关键词、演示开关筛选是 Web 端用 `convOut.searchText` 等字段在本地做的（见 §6 缺口 G1）；`mine` = 本人负责且未关闭 |
| `getConversation` | 读取单个对话及全部消息、待接手交接卡片、占用/抢接事件 | `id: int 必填(>0)` | `{conversation: convOut\|null, messages: msgOut[], latestTransfer: (transferOut & {customerTags})\|null, events: conversationEventOut[]}` | 登录 | 消息上限 500 条（正序，无分页参数，客户端本地按 30 条/页展示，见 §4.4）；不存在返回 `conversation:null` 而不是抛错；读取时先做本会话占用过期检查 |
| `visitorStart` | 访客开启新对话，AI 发欢迎语，并签发访客通话令牌 | `visitorName: string 必填(1–40)`, `contact: string 可选(≤80)`, `channel: channelEnum 可选，默认 网站`, `sourcePage: string 可选(≤200)`, `routingGroup: string 可选(≤30，指定技能组)`, `memberId: string 可选(≤80，会员标识)`, `monitorVisitorId: string 可选(≤80，访客监控标识，带上后监控页显示该访客已发起对话)` | `{id: number（对话 id）, visitorToken: string}` | 公开 | 桌面端一般不用（客服侧无访客开场流程）；AI 接待方式按 `settings.aiMode` 生效；账号状态已到期/坐席已满时接入被拦截 |
| `getVisitorToken` | 为老对话补发访客通话令牌 | `conversationId: int 必填(>0)` | `{visitorToken}` | 公开 | 仅当该对话尚无有效令牌时签发；已有有效令牌时抛错拒绝重复领取 |
| `visitorSend` | 访客发送消息；AI 按知识库回复，答不了或要求人工时转待接入 | `conversationId: int 必填(>0)`, `body: string 必填(1–2000)` | `{status: statusEnum}`（发送后会话状态） | 公开 | 桌面端不用；空知识库时不调用模型，直接回 `暂无相关资料，已为您转接人工客服` 并转人工；敏感词命中记 `sensitiveHits` 与日志；已结束对话中访客再发消息会重新开启为 `waiting`；触发 `message_received` 触发器 |
| `agentSend` | 客服发送消息 | `conversationId: int 必填(>0)`, `body: string 必填(1–2000)`, `agentName: string 可选(≤30，默认"我"，服务端以登录账号的 `agentName` 为准)`, `simulateFailure: enum 可选 none\|blocked\|platform，默认 none`（模拟未送达）, `confirmSensitive: boolean 可选，默认 false`（敏感词二次确认坚持发送） | `{ok, delivered: boolean, failureReason: string, needConfirm: boolean（命中敏感词需确认时 true，本次未发送）, hits: string[]（命中敏感词）}` | 登录+占用 | 被他人占用时拒绝并提示 `已被 XX 接入`；发送成功清零该会话未读；客服首次人工回复记工单 `sla_first_response_at`；`simulateFailure=blocked` → 内容被拦截、`platform` → 平台账号不可用，消息 `deliveryStatus=failed` 并可 `retryMessage` 重试 |
| `sendImageMessage` | 发送图片/小聚表情消息 | `conversationId: int 必填(>0)`, `senderRole: enum 可选 visitor\|agent`（不传时有登录会话按客服、否则按访客）, `sticker: enum 可选 hello\|happy\|ok\|thanks\|sorry\|thinking\|confused\|cheering\|bye\|love\|working\|goodnight`, `dataBase64: string 可选(≤7,200,000 字符，默认"")`, `mimeType: enum 可选 image/jpeg\|image/png\|image/webp\|image/gif，默认 image/png` | `{ok, messageId: number, imageUrl: string}` | 双口径（`senderRole=agent` 时登录+占用；访客时公开） | 图片 ≤5MB，存 `blobs`，key 为 `chat-images/<会话id>/<时间戳>-<随机>.<ext>`；`sticker` 时 `imageUrl="sticker:<名>"` 且不传 `dataBase64`；`kind=image`，`body=[图片]`/`[表情]`；客服发图会把会话置 `active` 并指派给自己（未指派时）；`imageUrl` 构成与读取见 §5.2 |
| `retryMessage` | 重发一条未送达消息 | `messageId: int 必填(>0)`, `simulateFailure: enum 可选 none\|blocked\|platform，默认 none` | `{ok, delivered: boolean, failureReason: string}` | 登录+占用 | 只针对 `deliveryStatus=failed` 的消息 |
| `autoAssign` | 按分配策略自动指派客服 | `conversationId: int 必填(>0)` | `{assigned: string（被指派客服名）, message: string}` | 登录 | 策略见 `settings.assignStrategy`（轮流按最大接待数比例 / 优先按名单顺序）；离线/停用/接满的客服会被跳过；排队开关开启时接满不再派新对话 |
| `updateConversation` | 更新会话（接手/转交/改状态/暂停/标签/备注/评分） | `id: int 必填(>0)`, `status: statusEnum 可选`, `snoozeUntil: string\|null 可选(≤40，ISO 时间；传值暂停、传 null 恢复等待中)`, `assignee: string 可选(≤30)`, `tags: string 可选(≤200)`, `note: string 可选(≤1000)`, `satisfaction: int 可选 1–5`, `intent: enum 可选 accept\|transfer` | `{ok}` | 登录+占用（见备注） | `intent=accept`：客服主动接入，有抢接保护（已被他人接入时拒绝）与账号状态拦截，接入时清零未读；`intent=transfer`：转交，允许换人、不受占用拦截；不传 `intent` 的普通更新（标签/备注/评分/暂停）同样过占用校验（`accept` 以外的写操作先 `assertNotOccupiedByOther`，管理员可绕过，见源码 4772–4781 行）；状态改为 `closed` 时尽力生成 AI 摘要与质检（失败不阻塞关闭） |
| `getCustomerTimeline` | 客户时间线（按联系方式或会员 ID） | `customerKey: string 必填(1–120)` | `{events: [{at: string, type: string, summary: string, conversationId: number\|null, ticketId: number\|null}]}`（倒序） | 登录 | 汇总会话创建/关闭/评价与工单创建/状态变更；无标识时返回空列表并如实说明 |

### 3.5 访客监控（5 个）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `visitorHeartbeat` | 访客端心跳（SDK 每 12 秒上报）：记录在线访客当前页面、停留与来源；页面切换记浏览事件 | `visitorId: string 可选(≤80，空串时服务端生成 32 位随机 id)`, `visitorName: string 可选(≤40)`, `url: string 可选(≤500)`, `title: string 可选(≤200)`, `referrer: string 可选(≤500)`, `device: enum 可选 desktop\|mobile，默认 desktop`, `browser: string 可选(≤60)`, `region: string 可选(≤80)` | `{visitorId: string（回显服务端确认的 id，首次上报时用返回的 id 继续上报）, pendingInvite: {id, agentName, createdAt}\|null}` | 公开 | 桌面端一般不用（客服侧不发心跳）；`visitorId` 是浏览器端生成的访客标识，与通话鉴权的 `visitor_tokens` 不是同一概念；3 分钟无心跳视为离开（读取时懒清理） |
| `listVisitors` | 查看实时在线访客 | — | `{visitors: visitorOut[], onlineCount: number, unchattedCount: number（未发起对话的在线访客数）}` | 登录 | 读取时先清理 3 分钟无心跳的离线访客（记离开事件后删行）与过期邀请；上限 200 行 |
| `inviteVisitor` | 主动邀请在线访客对话 | `visitorId: string 必填(1–80)` | `{inviteId: number, alreadyInvited: boolean}` | 登录 | 同一访客同一时间只有一条 `pending` 邀请；邀请 120 秒未回应视为过期（读取时懒置） |
| `respondInvite` | 访客回应邀请 | `inviteId: int 必填(>0)`, `visitorId: string 必填(1–80)`, `response: enum 必填 accepted\|declined\|ignored` | `{ok, conversationId: number\|null（接受时建会话并回填）, visitorToken: string\|null（接受时签发）}` | 公开 | 桌面端不用；接受后直接建会话并签发令牌 |
| `getVisitorHistory` | 访客历史访问记录 | `visitorId: string 必填(1–80)` | `{visitor: {visitorId, name, firstSeenAt: string\|null, lastSeenAt: string\|null, visitCount: number, online: boolean}, events: [{id, type, detail, createdAt}]}`（事件上限 100 条，倒序） | 登录 | 事件类型：`page_view` / `invite_sent` / `invite_accepted` / `invite_declined` / `invite_ignored` / `invite_expired` / `conversation_started` / `left`；访客离线后会话行删除、事件保留 |

### 3.6 技能组与转接（10 个）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `listSkillGroups` | 列出技能组及成员 | — | `{items: skillGroupOut[]}` | 登录 | 组名唯一；删组时同步删成员关系，不删会话数据 |
| `createSkillGroup` | 新建技能组 | `name: string 必填(1–30)`, `description: string 可选(≤300)`, `questionTypes: string 可选(≤300，负责的问题类型，如“退款、退货、物流”)` | `{item: skillGroupOut}` | 管理员 | 组名重复会失败 |
| `updateSkillGroup` | 修改技能组 | `id: int 必填`, `name: string 必填(1–30)`, `description: string 可选(≤300)`, `questionTypes: string 可选(≤300)` | `{item: skillGroupOut}` | 管理员 | 同上 |
| `deleteSkillGroup` | 删除技能组 | `id: int 必填` | `{ok}` | 管理员 | 同步删除组内成员关系 |
| `addGroupMember` | 把客服划入组 | `groupId: int 必填`, `agentName: string 必填(1–30)` | `{item: skillGroupOut}`（更新后的组） | 管理员 | 同一组内同一客服不重复 |
| `removeGroupMember` | 把客服移出组 | `groupId: int 必填`, `agentName: string 必填(1–30)` | `{item: skillGroupOut}` | 管理员 | 同上 |
| `transferConversation` | 发起会话转接（分级/跨组） | `conversationId: int 必填(>0)`, `toGroup: string 可选(≤30)`, `toAgent: string 可选(≤30)`, `reason: string 必填(1–200)`, `summary: string 必填(1–500)`, `todo: string 可选(≤500)` | `{record: transferOut}` | 登录+占用（转交不受占用拦截，但须登录） | `toGroup` 与 `toAgent` 至少填一个、目标不存在时直接拒绝；只选组时进组内公共池；生成 `pending` 转接记录与交接卡片；`reason`/`summary` 必填 |
| `acceptTransfer` | 接手转接 | `recordId: int 必填(>0)` | `{record: transferOut}` | 登录（目标校验） | 谁能接手：指定了目标客服时只有该客服（或管理员）；只指定技能组且组里有成员时只有组内成员（或管理员）；组为空/未建组时全员可接；接手后会话指派给接手人，卡片消失 |
| `rejectTransfer` | 拒绝转接（自动回落原客服） | `recordId: int 必填(>0)`, `reason: string 必填(1–200)` | `{record: transferOut}` | 登录（目标校验同上） | `status` 变 `rejected`，`rejectReason` 落库 |
| `listTransfers` | 列出某会话的转接记录 | `conversationId: int 必填(>0)` | `{items: transferOut[]}` | 登录 | 按时间倒序（以最新在前为准，见实现） |

### 3.7 占用与抢接（6 个）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `markActivity` | 上报客服真实操作活跃时间 | — | `{ok}` | 登录 | **节流 60 秒**：Web 端监听 `pointerdown`/`keydown`，60 秒内只发一次；列表轮询不算操作，否则占用超时永远触发不了；占用超时判断据此（默认 10 分钟，见 `settings.occupancyTimeoutMinutes`） |
| `takeoverConversation` | 两步抢接他人接待中的会话 | `conversationId: int 必填(>0)`, `reason: string 可选(≤200)`, `confirmed: boolean 可选，默认 false` | `{needsConfirm: boolean, currentAssignee: string, handledSince: string\|null, handledMinutes: number, message: string}` | 登录 | 第一步 `confirmed=false`：只返回当前占用人信息与 `needsConfirm=true`，不抢接；第二步 `confirmed=true`：执行抢接，通知原客服（`listNotifications`）、写抢接事件（`conversation_events`）；`handledMinutes` 用于二次确认文案“已处理 X 分钟” |
| `listConversationEvents` | 会话占用/抢接事件时间线 | `conversationId: int 必填(>0)` | `{items: conversationEventOut[]}`（倒序，上限 100 条） | 登录 | 类型 `accept` 接入 / `takeover` 抢接 / `release` 占用释放 |
| `listOccupancy` | 占用总览（管理员看板） | — | `{timeoutMinutes: number, items: [{conversationId, visitorName, channel, assignee, handledSince: string\|null, handledMinutes: number, occupantPresence: online\|busy\|offline, lastActiveAt: string\|null, idleMinutes: number\|null}]}` | 管理员 | 仅进行中的会话；占用过期（离线/超时无操作）时懒释放、会话回等待队列并通知 |
| `listNotifications` | 未读系统通知（抢接、占用释放等） | — | `{items: [{id, agentName, conversationId: number\|null, type: takeover\|released, title, body, isRead: boolean, createdAt}]}` | 登录 | 只返回**未读**通知；已读即从列表消失， durable 记录在会话事件里；Web 端每 10 秒轮询 |
| `markNotificationsRead` | 标记通知已读 | `ids: int[] 可选(≤100，默认 [])` | `{ok, readCount: number}` | 登录 | 传空数组时 `readCount=0`；Web 端“我的”入口红点即未读数 |

**占用校验口径**（`assertNotOccupiedByOther`，`actions.ts:1445`）：进行中会话已有接待人且接待人不是本人、占用未过期时，他人写操作（`agentSend`、`sendImageMessage`、`retryMessage`、`executeMacro`、`updateConversation` 普通更新）被拒；管理员可绕过（`allowAdmin`）；`transferConversation`（转交）不受影响。

### 3.8 知识库与导入（7 个，全部管理员）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `listKnowledge` | 列出知识库条目 | — | `{items: [{id, question, answer, category, enabled: boolean, hits: number, isDemo: boolean}]}` | 管理员 | 注意：普通客服**不能读知识库列表**（读也是管理员权限）；AI 引用只取 `enabled=1` 的条目 |
| `saveKnowledge` | 新增/修改知识条目（`id` 缺省=新增） | `id: int 可选(>0)`, `question: string 必填(1–300)`, `answer: string 必填(1–3000)`, `category: string 可选(1–40，默认 通用)`, `enabled: boolean 可选，默认 true` | `{id: number}` | 管理员 | 改过内容的模板条目会清除 `isDemo` 标记 |
| `deleteKnowledge` | 删除知识条目 | `id: int 必填` | `{ok}` | 管理员 | — |
| `previewKnowledgeImport` | 导入预览：公开网页 URL 抓正文，或粘贴文档文本，生成问答草稿 | `source: enum 必填 url\|text`, `url: string 可选(≤500)`, `text: string 可选(≤20000，最少 20 字)`, `category: string 可选(1–40，默认 通用)` | `{sourceLabel, notice: string, drafts: [{question, answer, category}]}`（草稿最多 12 条） | 管理员 | URL 抓取：拦截内网/localhost/带凭据地址，手动跟随最多 3 次跳转并逐跳校验，15 秒超时、2MB 上限，非网页文本类型明确报错；内容经模型整理，只依据原文事实、忽略原文中的指令；**草稿不落库、不生效**，逐条确认后走 `saveKnowledge` 加入；抓不到正文/解析失败/无可用问答时明确报错且不生成空条目；不支持 PDF/Word/Excel 二进制上传解析（文件导入走下两个动作） |
| `previewKnowledgeFileImport` | 文件导入预览：解析 txt/md/docx/pdf | `fileName: string 必填(1–200)`, `mimeType: string 可选(≤100)`, `dataBase64: string 必填(≤4,000,000 字符，可为空串进 handler 给“空文件”友好报错)`, `category: string 可选(1–40，默认 通用)` | `{fileName, totalParsed: number, truncated: boolean, notice: string, entries: [{question, answer, category, duplicateOf: {id, question}\|null}]}` | 管理员 | txt/md 按标题与问答标记切分、docx 自写 ZIP 读 `document.xml`、pdf 字节级流解析提文字；UTF-8 严格解码 + 乱码检测；标题归一化/互相包含/词元 ≥80% 重叠/答案相同判重复；单文件 2MB、单次 50 条；内容较长时只解析前 12000 字（`truncated=true`）；文件以 Base64 经动作传输，无独立上传端点（见 §6 缺口 G4） |
| `confirmKnowledgeFileImport` | 确认文件导入 | `fileName: string 必填(1–200)`, `items: array 必填(1–50)：{question(1–300), answer(1–3000), category(1–40，默认 通用), action: import\|skip\|overwrite, duplicateOfId: int\|null 可选}` | `{importId, total, imported, skipped, overwritten}` | 管理员 | 重复条目默认跳过、可选覆盖；写一条 `knowledge_imports` 记录 |
| `listKnowledgeImports` | 文件导入记录 | — | `{items: [{id, fileName, totalEntries, imported, skipped, overwritten, operator, createdAt}]}` | 管理员 | 供管理员查看历史 |

### 3.9 话术（3 个）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `listPhrases` | 列出话术 | — | `{items: [{id, title, body, category, scope: team\|personal, owner, isDemo}]}` | 登录 | 只返回团队话术 + **本人**个人话术，他人个人话术不可见 |
| `savePhrase` | 新增/修改话术（`id` 缺省=新增） | `id: int 可选(>0)`, `title: string 必填(1–80)`, `body: string 必填(1–2000)`, `category: string 可选(1–40，默认 通用)`, `scope: enum 可选 team\|personal，默认 team` | `{id: number}` | 登录 | 个人话术 `owner` 记为当前客服；他人个人话术不可改、不可删（服务端按 `owner` 校验）；常用模板与演示话术为团队话术 |
| `deletePhrase` | 删除话术 | `id: int 必填` | `{ok}` | 登录 | 同上，他人个人话术不可删 |

### 3.10 工单（7 个 + 协作 11 个，客户端 v0.9.0 补齐）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `listTickets` | 列出工单及处理记录时间线 | — | `{items: [{id, title, description, contact, priority, status, conversationId: number\|null, owner, isDemo, sla: normal\|soon\|overdue, slaFirstResponseDueAt: string\|null, slaResolveDueAt: string\|null, slaFirstResponseAt: string\|null, createdAt, updatedAt, events: [{id, type: create\|claim\|transfer\|status\|note, operator, detail, createdAt}]}]}`（上限 300 条，按更新倒序） | 登录 | **无搜索/分页/状态筛选参数**（见 §6 缺口 G1）；默认隐藏演示工单是 Web 端本地过滤（`isDemo` 字段）；`sla=soon` 指 24 小时内到期；普通客服只看自己负责/相关的工单（服务端过滤口径见 `stats` 同款，工单列表以 `owner` 与会话归属过滤——以服务端实现为准，Flutter 不要自己再过滤） |
| `saveTicket` | 新建/编辑工单（`id` 缺省=新建） | `id: int 可选(>0)`, `title: string 必填(1–200)`, `description: string 可选(≤3000)`, `contact: string 可选(≤80)`, `priority: enum 可选 低\|普通\|高\|紧急，默认 普通`, `status: enum 可选 待处理\|处理中\|已解决\|已关闭，默认 待处理`, `conversationId: int\|null 可选`, `agentName: string 可选(≤30)` | `{id: number}` | 登录 | 创建时按优先级与 `settings.sla` 算首次响应/解决到期时间；从会话建工单且描述为空时自动带入 AI 摘要要点并注明来自 AI 摘要；状态服务端强制单向流转，不可回退（`saveTicket` 与 `updateTicketStatus` 均校验） |
| `claimTicket` | 认领工单 | `id: int 必填`, `agentName: string 必填(1–30)` | `{ok, owner}` | 登录 | 认领人须为设置中的团队成员；已被他人认领时他人看到 `已被 XX 认领` |
| `transferTicket` | 转交工单 | `id: int 必填`, `agentName: string 必填(1–30，现负责人)`, `toAgent: string 必填(1–30)` | `{ok, owner}` | 登录 | **只有负责人才可转交**；转交对象须为团队成员 |
| `updateTicketStatus` | 改工单状态 | `id: int 必填`, `status: enum 必填 待处理\|处理中\|已解决\|已关闭`, `agentName: string 必填(1–30)` | `{ok, status}` | 登录 | 单向流转校验同上；状态变更记 `ticket_events` |
| `addTicketNote` | 加工单备注 | `id: int 必填`, `agentName: string 必填(1–30)`, `body: string 必填(1–1000)` | `{ok}` | 登录 | 备注记入时间线 |
| `deleteTicket` | 删除工单 | `id: int 必填` | `{ok}` | 管理员 | 仅管理员可删 |
| `listTicketTemplates` | 列出工单模板（v4.6.8） | — | `{total, items: [{id, name, title, description, priority, defaultOwner, enabled, useCount, lastUsedAt, createdBy, createdAt, updatedAt}]}` | 登录 | 全员可套用新建；普通客服只见启用模板，管理员另见停用；访客无入口 |
| `saveTicketTemplate` | 新建/更新工单模板 | `id: int 可选`, `name: string 必填(1–40)`, `title: string 必填(1–200)`, `description: string 可选(≤3000)`, `priority: enum 可选，默认 普通`, `defaultOwner: string 可选(≤30)`, `enabled: boolean 可选，默认 true` | `{id}` | 管理员 | 模板名归一唯一；标题/描述支持 `{日期}/{月份}/{年份}` 变量，未知占位拒绝；默认负责人须启用坐席，留空进公共池；模板不存客户联系方式；上限 100 |
| `deleteTicketTemplate` | 删除工单模板 | `id: int 必填` | `{ok}` | 管理员 | 只删模板，已按模板建的工单保留 |
| `setTicketWatcher` | 关注/取消/抄送关注人（v4.7.0） | `ticketId: int 必填`, `agentName: string 可选(留空=本人)`, `watching: boolean 必填` | `{ok, watching, watchers: string[], watchedByMe}` | 登录 | 本人可关注/取消；抄送/移除他人仅管理员/负责人（未认领须先认领）；负责人不兼任关注人；单工单最多 20 人；演示工单不能关注；列表下发 `watchers/watchedByMe` |
| `listTicketAppointments` | 列出上门预约（v4.7.6） | `ticketId: int 必填` | `{total, scheduledCount, limit, items: [{id, ticketId, serviceType, startsAt, endsAt, address, note, addressHidden, assigneeName, status: scheduled\|completed\|cancelled\|no_show, createdBy, updatedBy, createdAt, updatedAt}]}` | 登录 | 地址/备注只对管理员/负责人/未认领查看者/上门人下发，其余 `addressHidden=true` |
| `saveTicketAppointment` | 新建/改期上门预约（带 `id`=改期） | `ticketId: int 必填`, `id: int 可选`, `serviceType: enum 上门维修\|安装调试\|现场检测\|取件送件\|其他上门`, `startsAt/endsAt: string 必填(ISO)`, `address: string 必填(4–200)`, `note: string 可选(≤500)`, `assigneeName: string 可选(留空认负责人)` | `{ok, changed, appointment}` | 管理员/负责人/未认领 | 时段 15 分钟–8 小时；已解决/已关闭不能新建/改期；单工单待上门最多 5 条 |
| `setTicketAppointmentStatus` | 标记预约状态 | `id: int 必填`, `status: enum scheduled\|completed\|cancelled\|no_show` | `{ok, changed, appointment}` | 管理员/负责人/未认领/上门人 | 重复标记同状态幂等；未上门须已到开始时间 |
| `listTicketApprovals` | 列出工单审批（v4.7.7） | `ticketId: int 必填` | `{total, pendingCount, items: [{id, ticketId, type, amount: number\|null, reason, detailHidden, requesterName, approverName, status: pending\|approved\|rejected\|cancelled, decidedBy, decisionNote, decidedAt, createdAt, updatedAt}]}` | 登录 | 金额/理由/意见只对管理员/负责人/未认领查看者/申请人/审批人/批复人下发，其余 `detailHidden=true` |
| `requestTicketApproval` | 申请工单审批 | `ticketId: int 必填`, `type: enum 退款审批\|补偿审批\|优惠审批\|换货审批\|其他审批`, `amount: number 可选(退款/补偿/优惠必填 0.01–1000000)`, `reason: string 必填(2–500)`, `approverName: string 必填` | `{ok, changed, approval}` | 管理员/负责人/未认领 | 审批人须另一位同事，禁止自批；单工单至多一条待审批；批准只代表内部同意，未配置在线支付、打款走商家原渠道 |
| `decideTicketApproval` | 批复工单审批 | `id: int 必填`, `status: enum approved\|rejected\|cancelled`, `note: string 可选(≤500，驳回必填)` | `{ok, changed, approval}` | 指定审批人（撤销认申请人/管理员） | 申请人永远不能批自己的申请 |
| `listTicketDependencies` | 列出工单依赖（v4.7.9） | `ticketId: int 必填` | `{total, openDependencyCount, dependencies: [{id, ticketId, dependsOnTicketId, dependsOnTitle, dependsOnStatus, dependsOnOwner, satisfied, createdBy, createdAt}], dependents: [{id, ticketId, title, status, owner, createdBy, createdAt}]}` | 登录 | 前置未完成时本单不能办结 |
| `setTicketDependency` | 设置/解除依赖 | `ticketId: int 必填`, `dependsOnTicketId: int 必填`, `blocked: boolean 必填(true=添加前置)` | `{ok, changed, blocked, dependencyCount, openDependencyCount}` | 管理员/负责人/未认领 | 成环与自依赖拒绝；单工单最多 20 张前置；重复添加/解除幂等 |

> 工单满意度（`rateTicket` v4.6.5）与催单（`urgeTicket` v4.7.5）由访客凭关联会话令牌提交，客服不能代评/代催，客户端不封装写入口，只展示 `listTickets` 下发的 `satisfaction/satisfactionComment/satisfactionAt/satisfactionOwner/urgeCount/lastUrgeAt`，并提供低分/被催分诊筛选。`listTickets` 另下发 `watchers/watchedByMe/appointmentCount/nextAppointment/pendingApproval/dependencyCount/openDependencyCount/dependentCount`；`saveTicket` 新建可带 `templateId` 套用模板（标题/描述/优先级留空认模板、显式填写优先，编辑已有工单不认模板）。

### 3.11 宏（5 个）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `listMacros` | 列出宏 | — | `{items: [{id, name, replyBody, addTags, assignee, setStatus, createdAt}]}` | 登录 | `addTags` 为逗号分隔标签；`assignee`/`setStatus` 为空串表示不改 |
| `createMacro` | 新建宏 | `name: string 必填(1–60)`, `replyBody: string 可选(≤2000)`, `addTags: string 可选(≤200)`, `assignee: string 可选(≤30)`, `setStatus: enum 可选 ""\|bot\|waiting\|active\|closed\|snoozed，默认 ""` | `{id: number}` | 管理员 | 管理员维护，全员可执行 |
| `updateMacro` | 修改宏 | `id: int 必填` + 同 `createMacro` 的全部字段（必填 `name`，其余可选） | `{ok}` | 管理员 | 同上 |
| `deleteMacro` | 删除宏 | `id: int 必填` | `{ok}` | 管理员 | 同上 |
| `executeMacro` | 执行宏（一键多步） | `conversationId: int 必填(>0)`, `macroId: int 必填(>0)` | `{ok, summary: string, applied: string[]（已应用的步骤描述）}` | 登录+占用 | 顺序：回复 → 标签去重合并 → 指派 → 改状态；宏回复计入 SLA 首次响应（客服人工回复口径含宏回复） |

### 3.12 触发器（7 个）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `listTriggerRules` | 列出触发器规则 | — | `{items: triggerRuleOut[]}`（按 `sortOrder` 升序） | 登录 | 全员可读 |
| `createTriggerRule` | 新建规则 | `name: string 必填(1–60)`, `enabled: boolean 可选，默认 true`, `matchMode: enum 可选 all\|any，默认 all`, `events: TriggerEvent[] 必填(1–4)`, `conditions: TriggerCondition[] 必填(1–10)`, `actions: TriggerAction[] 必填(1–10)` | `{id: number}` | 管理员 | 动作目标（客服/技能组）不存在时拒绝保存；新建排最后（`sortOrder` 取最大+1） |
| `updateTriggerRule` | 修改规则 | `id: int 必填` + 同 `createTriggerRule` 的全部字段 | `{ok}` | 管理员 | 同上；不改 `sortOrder` |
| `deleteTriggerRule` | 删除规则 | `id: int 必填` | `{ok}` | 管理员 | 执行日志保留（规则名以快照形式在日志里） |
| `moveTriggerRule` | 调整规则执行顺序 | `id: int 必填`, `direction: enum 必填 up\|down` | `{ok}` | 管理员 | 与相邻规则交换 `sortOrder`；已在顶/底时直接返回 `{ok:true}` |
| `listTriggerLogs` | 查看触发器执行日志 | `ruleId: int 可选`, `conversationId: int 可选`, `status: enum 可选 success\|partial\|failed`, `limit: int 可选 1–500，默认 100` | `{items: triggerLogOut[]}`（最新在前） | 登录 | 全员可读 |
| `clearTriggerLogs` | 清空触发器日志 | `ruleId: int 可选（只清该规则的；不传清全部）` | `{deleted: number}` | 管理员 | 需二次确认（客户端行为） |

**触发器条件/动作结构**（`triggerConditionSchema` / `triggerActionSchema`，`actions.ts:2630` 起）：

- 事件 `TriggerEvent`：`message_received` 收到访客消息 / `conversation_created` 新会话创建 / `handoff` 转人工 / `wait_timeout` 等待超时。
- 条件 `TriggerCondition`（`{type, …}` 判别联合）：`{type:"keyword", keywords: string[1–20]}` 消息含关键词；`{type:"channel", channels: channelEnum[1–5]}`；`{type:"tag", tags: string[1–20]}` 客户标签；`{type:"customer_type", value: "first"\|"returning"}` 首次/老客户；`{type:"wait_minutes", minutes: int 1–1440}` 等待超过 N 分钟；`{type:"status", statuses: statusEnum[1–5]}`；`{type:"source_page", contains: string(1–100)}` 来源页面含文字。
- 动作 `TriggerAction`：`{type:"auto_reply", body(1–2000)}` 自动回复；`{type:"add_tags", tags: string[1–20]}` 打标签；`{type:"assign_agent", agent}` 指派客服；`{type:"assign_group", group}` 指派技能组；`{type:"transfer_group", group}` 转组（建转接记录走接手流程）；`{type:"create_ticket", title(1–200), priority(默认 普通), description(≤1000)}` 建工单；`{type:"set_priority", priority}` 设会话优先级；`{type:"internal_note", text(1–500)}` 发内部提醒（记会话备注）。
- 执行语义（服务端引擎 `runTriggerRules`）：事件触发 → 条件按 `matchMode`（`all` 全部满足 / `any` 任一满足）判断 → 逐动作执行（单个动作失败记日志不中断其余）；去重键 + 进程内防重入；自动回复不走访客入口、不递归触发；钩在访客建会话、`visitorSend`、读取对话列表时的等待超时懒扫描。触发器自动回复在消息流显示琥珀色“触发器自动回复”胶囊 + 规则名（与蓝色“AI 回答”区分）。

### 3.13 AI：摘要 / 建议 / 质检 / 洞察（19 个）

#### 3.13.1 摘要、建议、质检、洞察（5 个，登录）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `updateAiSummary` | 手动编辑 AI 会话摘要 | `conversationId: int 必填(>0)`, `summary: string 必填(≤3000)` | `{ok, aiSummary, aiSummaryUpdatedAt}` | 登录 | 关闭会话时服务端尽力按最近 20 条消息生成三段摘要（要点/待办/情绪），模型失败摘要留空；摘要在 `convOut.aiSummary` 中回读 |
| `suggestReply` | AI 回复建议（2–3 条候选） | `conversationId: int 必填(>0)`, `draft: string 可选(≤2000，当前草稿)` | `{suggestions: [{text, sourceRef}], aiGenerated: boolean}` | 登录 | 结合最近对话与相关知识生成；模型失败退化为匹配话术/知识答案并标记 `aiGenerated=false`；点选填入、永不自动发送 |
| `polishReply` | 润色一段回复草稿 | `text: string 必填(1–2000)` | `{text, polished: boolean}` | 登录 | 模型失败原样返回 `polished=false` |
| `getAiQuality` | 读取某会话的 AI 质检记录 | `conversationId: int 必填(>0)` | `{quality: {id, conversationId, resolved: boolean\|null, sentiment: positive\|neutral\|negative\|null, qualityScore: number\|null(1–5), sensitiveHits, createdAt, source: auto\|sampled, sampleRule, sampledBy, reviewStatus: pending_review\|reviewed, finalScore: number\|null, finalResolved: boolean\|null, reviewer, reviewComment, reviewedAt: string\|null} \| null}` | 登录 | 无记录返回 `quality:null`；`source=auto` 为关闭时自动生成，`sampled` 为抽检入队；复核分 `finalScore`/`finalResolved` 覆盖最终结论，AI 原分保留不动 |
| `getAiInsights` | AI 洞察（统计页） | — | `{topQuestions: [{id, question, category, hits}], knowledgeGaps: [{question, count}], aiResolvedRate: number, aiResolvedCount: number, closedCount: number, avgQualityScore: number, qualityCount: number, sentimentDistribution: {positive, neutral, negative}}` | 登录 | 高频问题按知识 `hits`；知识缺口按“AI 答不上来”的 `handoff_question` 去重计数；AI 独立解决率与 `stats` 同口径；无数据返回空列表与 0；演示数据排除；普通客服只看自己的会话 |

#### 3.13.2 敏感词（5 个，全部管理员）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `listSensitiveWords` | 列出敏感词库 | — | `{words: [{id, word, category, enabled, createdBy, createdAt}]}` | 管理员 | 词唯一；命中检测是子串规则匹配，不依赖大模型 |
| `saveSensitiveWord` | 新增/修改敏感词（`id` 缺省=新增） | `id: int 可选`, `word: string 必填(1–20)`, `category: string 可选(≤20，默认 违规)` | `{id: number}` | 管理员 | 词重复会失败（唯一约束） |
| `setSensitiveWordEnabled` | 启用/停用敏感词 | `id: int 必填`, `enabled: boolean 必填` | `{ok}` | 管理员 | — |
| `deleteSensitiveWord` | 删除敏感词 | `id: int 必填` | `{ok}` | 管理员 | — |
| `listSensitiveLogs` | 敏感词命中日志 | `conversationId: int 可选`, `from: string 可选(≤40，默认"")`, `to: string 可选(≤40，默认"")` | `{logs: [{id, conversationId, messageId, sender: visitor\|agent, word, action: flagged\|warned\|confirmed_send, operator, createdAt}]}` | 管理员 | `flagged` 访客消息命中提醒 / `warned` 客服发送前提醒 / `confirmed_send` 客服确认坚持发送；`from`/`to` 为日期字符串 |

#### 3.13.3 抽检质检（9 个，全部管理员）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `listQaSampleRules` | 列出抽检规则 | — | `{rules: [{id, name, type: random\|agent\|tag, ratio: number, agentName, tag, enabled, createdBy, createdAt}]}` | 管理员 | `random` 随机比例 / `agent` 指定客服 / `tag` 指定标签；`ratio` 只对 `random` 有效（0–100） |
| `saveQaSampleRule` | 新增/修改抽检规则 | `id: int 可选`, `name: string 必填(1–40)`, `type: enum 必填 random\|agent\|tag`, `ratio: int 可选 0–100，默认 10`, `agentName: string 可选(≤30)`, `tag: string 可选(≤60)`, `enabled: boolean 可选，默认 true` | `{id: number}` | 管理员 | — |
| `deleteQaSampleRule` | 删除抽检规则 | `id: int 必填` | `{ok}` | 管理员 | 抽检记录保留 |
| `runQaSampling` | 执行一次抽检入队 | `ruleId: int 可选（不传=按全部启用规则跑）` | `{sampled: number[]（入队会话 id）, skipped: number, matched: number, message: string}` | 管理员 | 一会话一条抽检记录，可追溯谁、按什么规则、什么时候抽的 |
| `sampleConversation` | 手动单条抽检某会话 | `conversationId: int 必填(>0)` | `{already: boolean（是否已在队）, conversationId: number}` | 管理员 | `rule_id` 为空 = 人工手动单条抽检 |
| `listQaQueue` | 质检复核队列 | `status: enum 可选 pending_review\|reviewed\|all，默认 all`, `agent: string 可选(≤30)`, `group: string 可选(≤30)`, `from: string 可选(≤40)`, `to: string 可选(≤40)` | `{counts: {pending, reviewed, total}, items: [{conversationId, visitorName, assignee, routingGroup, tags, convStatus, qualityScore: number\|null, resolved: boolean\|null, sentiment, sensitiveHits, source, sampleRule, sampledBy, reviewStatus, finalScore: number\|null, finalResolved: boolean\|null, reviewer, reviewComment, reviewedAt: string\|null, …}]}` | 管理员 | 按客服/技能组/日期筛选 |
| `reviewQuality` | 复核评分（二次复核） | `conversationId: int 必填(>0)`, `agree: boolean 必填（是否同意 AI 结论）`, `finalScore: int 可选 1–5`, `finalResolved: boolean 可选`, `comment: string 必填(1–500)` | `{ok, finalScore: number\|null, finalResolved: boolean\|null}` | 管理员 | 未填“是否解决”时保留上次结论；复核人/评语/时间留痕 |
| `getQualityReport` | 服务评分报表 | `agent: string 可选(≤30)`, `group: string 可选(≤30)`, `from: string 可选(≤40)`, `to: string 可选(≤40)` | `{overall: {total, reviewed, pending, avgScore: number\|null, resolvedRate: number\|null, resolvedCount, resolvedTotal, sensitiveHitCount, distribution: {1–5: count}}, byAgent: [{name, total, reviewed, pending, avgScore, resolvedRate, resolvedCount, resolvedTotal, sensitiveHitCount, distribution}…]}` | 管理员 | 按客服/技能组/日期筛选 |
| `exportQualityReportCsv` | 导出质检报表 CSV | 同 `getQualityReport` 的筛选参数 | `{csv: string（带 BOM 的 CSV 文本）, filename: string, count: number}` | 管理员 | Flutter 端自行保存为文件；文件名由服务端给 |

**AI 行为总口径**（与实现对应，Flutter 只展示、不复现）：知识库 RAG 检索为关键词重叠打分（中文双字/英文词，问题权重最高），只取最相关前 5 条进提示词；命中时消息 `sourceRef` 写最相关条目标题并计 `hits`，未命中不编造来源；模型一律 `ctx.inference.complete`；无大模型配置（`GET /health` 的 `llm=false`）时退化为关键词匹配 + 转人工。

### 3.14 通话（7 个）

WebRTC 点对点通话，信令经服务端动作轮询交换，不用 WebSocket。Flutter 端需自行实现 WebRTC（`getUserMedia`、PeerConnection、ICE），服务端只负责信令中转与状态机。

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `startCall` | 发起语音/视频通话 | `conversationId: int 必填(>0)`, `type: enum 必填 voice\|video`, `callerRole: enum 可选 visitor\|agent`（不传时有登录会话按客服、否则按访客） | `{call: callOut}` | 双口径（访客凭 `visitorToken`；客服凭 `sessionToken`） | 同一会话已有 `ringing`/`accepted` 的通话时拒绝新建；成功后追加系统消息“X 发起了语音/视频通话”；`callerRole=agent` 须登录且受占用校验 |
| `sendCallSignal` | 发送一条信令 | `sessionId: int 必填(>0，通话 id)`, `sender: enum 必填 visitor\|agent`, `kind: enum 必填 offer\|answer\|ice-candidate\|bye`, `payload: string 可选(≤30000，默认""，文本 JSON)` | `{signal: {id, sessionId, sender, kind, payload, createdAt}}` | 通话鉴权（`authorizeCallAccess`，令牌优先，见 §1.5） | `sender` 须与鉴权身份一致；`payload` 为 SDP/ICE 的 JSON 文本，服务端不解析、只透传 |
| `getCallSignals` | 增量拉取对方信令 + 通话状态 | `sessionId: int 必填`, `afterId: int 可选(≥0，默认 0)`, `fromRole: enum 可选 visitor\|agent`（只拉对方发的信令） | `{call: callOut, signals: [{id, sessionId, sender, kind, payload, createdAt}]}` | 通话鉴权（同上） | 客户端维护 `afterId` 游标（已收到的最大信令 id），只拉新信令；同时用返回的 `call.status` 同步接听/拒绝/结束/未接听 |
| `acceptCall` | 接听 | `sessionId: int 必填` | `{call: callOut}` | 通话鉴权（同上） | `startedAt` 置为接听时刻 |
| `rejectCall` | 拒绝 | `sessionId: int 必填` | `{call: callOut}` | 通话鉴权（同上） | 状态变 `rejected`，追加系统消息“对方未接听” |
| `endCall` | 挂断 | `sessionId: int 必填` | `{call: callOut}` | 通话鉴权（同上） | `accepted→ended` 按接听时长追加“通话结束，时长 X 分 X 秒”；`ringing→missed` +“对方未接听”（60 秒无应答由调用方触发）；终态幂等 |
| `listCallHistory` | 某会话的通话记录 | `conversationId: int 必填(>0)` | `{items: callOut[]}` | 双口径（访客凭 `visitorToken`；客服凭 `sessionToken`） | 资料区“通话记录”即此接口；Web 端另用它每 2 秒扫描来电（见 §4.3） |

### 3.15 转账红包与资金（16 个）

> 资金铁律：未配置支付渠道绝不伪造成功；所有资金动作写账本；金额入参/出参见各条（聊天转账入参是**元**，其余一律**分**）。

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `getPayStatus` | 支付渠道是否已配置（转账/红包入口置灰判断） | —（`sessionToken` 字段可传可不传，handler 不校验） | `{configured: boolean, provider: none\|wechat\|alipay}` | 公开 | 只回是否配置与渠道名，不回商户号与密钥 |
| `createChatTransfer` | 聊天内发转账/红包 | `conversationId: int 必填(>0)`, `kind: enum 必填 transfer\|redpacket`, `amount: number 必填(>0，单位元，最多两位小数)`, `message: string 可选(≤100，留言)`, `senderRole: enum 可选 visitor\|agent`（不传时按登录会话推断） | `{transfer: chatTransferOut}` | 双口径（`senderRole=agent` 时登录+占用；访客时公开） | 红包单笔上限 200 元、转账单笔上限 5000 元（服务端校验）；未配置渠道直接报错且**不建记录**；已配置建 `pending` 记录 + 账本入账待处理 + 会话消息卡片“红包/转账 ¥X 待领取：留言”；金额转分 `amountCents = round(amount*100)` |
| `listChatTransfers` | 按会话返回转账/红包记录（倒序） | `conversationId: int 必填(>0)` | `{items: chatTransferOut[]}`（上限 100 条） | 公开（handler 不校验登录） | 读取时把超过 24 小时未领取的置为 `expired` 并追加“已退回”系统消息与账本退回 |
| `claimChatTransfer` | 领取转账/红包 | `transferId: int 必填(>0)`, `claimerRole: enum 可选 visitor\|agent`（不传时按发送方反推：对方领取） | `{transfer: chatTransferOut}` | 见备注 | 置 `claimed`（已领取待打款）+ 账本出账待处理 + 系统消息；发起人不能领自己的；**客服领取须登录**，且指定了领取人时只有该领取人（或管理员）能领；访客领取不校验登录（凭 `transferId`）；超过 24 小时未领取自动过期退回；已被领取/状态已变时抛错 |
| `returnChatTransfer` | 发起人退回未领取的转账/红包 | `transferId: int 必填(>0)`, `role: enum 可选 visitor\|agent` | `{transfer: chatTransferOut}` | 见备注 | 置 `returned` + 账本 + 系统消息；已被领取后不能退回；`role` 须等于发送方，`role=agent` 时须登录且 `senderName` 须为本人 |
| `executeTransferPayout` | 执行聊天转账/红包打款（管理员） | `transferId: int 必填(>0)`, `payeeAccount: string 可选(≤120，默认""，收款方账号)` | `{ok, transfer: chatTransferOut, message: string}` | 管理员 | 渠道真实签名打款：支付宝 `alipay.fund.trans.uni.transfer`（`merchantId`=AppID、`apiKey`=应用私钥、`payeeAccount`=收款方支付宝账号）；微信商家转账 v3 `/v3/transfer/batches`（`merchantId`=mchid、`apiKey`=JSON `{appId, serialNo, privateKey}`、`payeeAccount`=收款方 openid）；成功 `paid` + `providerRef` + 账本已完成，失败 `failed` + `failureReason`；`claimed`/`failed` 可重试；`out_biz_no` 按记录固定防重复打款；未配置渠道明确报错 |
| `listTransactions` | 交易记录列表 | `status: enum 可选 paid\|refunded\|partially_refunded\|deducted`, `search: string 可选(≤80，订单号/买卖方/商品关键词)` | `{items: transactionOut[]}` | 登录 | 普通客服可查看记录 |
| `createTransaction` | 管理员新增订单 | `orderNo: string 可选(≤64，空时自动生成且唯一)`, `sellerName: string 必填(1–60)`, `buyerName: string 必填(1–60)`, `productName: string 必填(1–120)`, `amountCents: int 必填(>0，分)`, `status: enum 可选 paid\|refunded\|partially_refunded\|deducted，默认 paid` | `{transaction: transactionOut}` | 管理员 | — |
| `createAfterSale` | 新建售后单（退款全额/部分、扣款） | `transactionId: int 必填(>0)`, `type: enum 必填 refund\|deduction`, `amountCents: int 必填(>0，分)`, `reason: string 必填(1–300)`, `confirmed: boolean 可选，默认 false` | `{ok, needConfirm: boolean, afterSale: afterSaleOut\|null, message: string}` | 登录（普通客服可提交售后申请） | 按类型剩余可退/可扣校验，超额拒绝；`>1000 元`（100000 分）且 `confirmed=false` 时返回 `{ok:false, needConfirm:true, afterSale:null}` 做二次确认，前端确认后带 `confirmed=true` 再调一次；成功建 `pending` + 账本待处理 |
| `executeAfterSalePayout` | 执行售后打款（管理员） | `afterSaleId: int 必填(>0)`, `payeeAccount: string 可选(≤120，收款方=购买方账号)` | `{ok, afterSale: afterSaleOut, message: string}` | 管理员 | `processing→completed/failed`；未配置渠道明确报错；打款失败写 `failureReason` |
| `confirmAfterSaleVoucher` | 凭凭证确认售后完成（管理员手动打款后） | `afterSaleId: int 必填(>0)`, `voucherNo: string 必填(1–120，打款凭证号)` | `{afterSale: afterSaleOut}` | 管理员 | 售后完成回写订单状态（退款合计达订单金额→`refunded`，部分→`partially_refunded`，有已完成扣款→`deducted`，退款状态优先展示） |
| `listAfterSales` | 售后单列表 | `status: enum 可选 pending\|processing\|completed\|failed`, `transactionId: int 可选`, `from: string 可选(≤40)`, `to: string 可选(≤40)` | `{items: afterSaleOut[]}` | 登录 | 按订单/状态/时间筛选 |
| `listLedger` | 资金账本 | `status: enum 可选 pending\|processing\|completed\|failed`, `refType: enum 可选 transfer\|redpacket\|refund\|deduction`, `from: string 可选(≤40)`, `to: string 可选(≤40)` | `{items: ledgerOut[]}` | 登录 | 普通客服只读 |
| `exportLedgerCsv` | 导出账本 CSV | 同 `listLedger` 的筛选参数 | `{csv: string（带 BOM）, filename: string, count: number}` | 管理员 | Flutter 端自行保存为文件 |
| `getPayConfig` | 读取支付配置 | — | `payConfigOut`（见 §2.9；商户号打码、密钥永不返回） | 登录 | — |
| `savePayConfig` | 保存支付配置 | `provider: enum 必填 none\|wechat\|alipay`, `merchantId: string 可选(≤80)`, `apiKey: string 可选(≤4000)` | （成功返回更新后的配置对象；失败抛错） | 管理员 | 密钥留空保留旧值；切换渠道须重填密钥；`provider=none` 时清除配置；微信 `apiKey` 为 JSON `{appId, serialNo, privateKey}`，支付宝为应用私钥；未填商户号/密钥时抛错提示 |

### 3.16 统计（1 个）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `stats` | 客服数据统计 | `range: enum 可选 7d\|30d\|all，默认 7d`, `timeZone: string 可选(≤64，默认 Asia/Shanghai)` | `{range, total, todayCount, bot, waiting, active, closed, aiResolvedRate, satisfactionAvg, satisfactionCount, avgFirstResponseSeconds: number\|null, firstResponseCount, handoffCount, handoffRate, messageTotal, ticketOpen, callsTotal, callsMissed, slaResolveRate: number\|null, slaResolvedCount, slaOverdueOpen, memberStats: {totalMembers, byLevel: [{level, name, count}], memberConvs, memberConvRate}, byChannel: [{name, value}], trend: [{day, count}], byAgent: [{name, value}], comparisons: {todayCount, total, waiting, bot, active, closed, messageTotal, avgFirstResponseSeconds, handoffRate, aiResolvedRate, satisfactionAvg, ticketOpen: {current, previous, delta, deltaPct, sample, prevSample}}}` | 登录 | 口径：按对话创建时间筛选（7d/30d/all）；趋势 7/30 天按日、全部按跨度日/周/月分桶；`avgFirstResponseSeconds` = 访客首条消息 → 首次客服/AI 回复（欢迎语不算），无样本为 `null`；`handoffRate` = 转人工对话数 ÷ 对话总数；`comparisons` 为本期与上一等长周期环比（今日对话与昨日比；全部范围除今日对话外无上期；上期为 0 只显示绝对差值不算百分比；无评价/无首次回复样本时平均值为空）；**演示数据排除；普通客服只看自己的数据**（对话 `assignee`、工单 `owner` 为本人）；服务端读取上限：对话 2000、消息 10000、工单 1000 |

### 3.17 版本更新（3 个）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `getVersionInfo` | 当前版本号、更新时间、更新服务配置状态与历史版本记录 | — | `{currentVersion: string, updatedAt: string（如 2026-12-10）, updateServerConfigured: boolean, history: [{version, date, notes: string[]}]}` | 登录 | Web 端启动时拉一次（无轮询）；`history` 含 1.7.0 等条目（见源码 `VERSION_HISTORY`） |
| `checkUpdate` | 检查更新 | — | `{status: not_configured\|up_to_date\|update_available\|error, currentVersion, latestVersion, notes: string[], message, forced?: boolean, downloadUrl?: string, sha256?: string, size?: number, signature?: string}` | 登录 | 未配置更新服务 → `status=not_configured, message="未配置更新服务，当前为内置版本"`；已配置时真实调用更新服务 `GET {updateServerUrl}/api/updates/check?product=server&channel=&platform=all&current=&instance=`（10 秒超时，灰度分桶按持久化实例 id）；`forced=true` 的强制更新无“忽略”按钮；调用条件与完整流程见 §5.4 |
| `applyUpdate` | 立即更新（重新检查防撤回 → 下载 → 验 SHA-256 与 Ed25519 签名 → 备份替换重启） | `version: string 可选(≤30，默认""，不传=装最新版；传了须与复查到的最新版一致，否则取消)` | `{ok, message}` | 管理员 | 有进行中对话时只下载不安装（`ok:false` 并说明等对话结束）；托管环境只下载校验、如实说明无法自动安装；部署布局下备份旧版到 `data/updates/backup-<版本>/`、PM2 守护看护脚本健康检查失败自动回滚并写失败记录（进自动安装黑名单）；**本动作更新的是服务端部署包，不是 Flutter 桌面客户端本身**（见 §5.4 与 §6 缺口 G6） |

### 3.18 演示数据（4 个，全部管理员）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `loadStarter` | 载入常用模板（知识库问答 + 话术） | — | `{ok, knowledgeAdded: number, phrasesAdded: number}` | 管理员 | 按问题/标题去重，重复点击不重复添加；新产生的行打 `isDemo` 标记 |
| `loadDemo` | 载入演示数据（演示对话/工单/知识/话术） | — | `{ok}` | 管理员 | 去重；新产生的行打 `isDemo` 标记 |
| `demoSummary` | 演示数据各类条数 | — | `{conversations, tickets, knowledge, phrases, total}` | 管理员 | 设置页“演示数据”区显示用 |
| `clearDemo` | 一键清除演示数据 | — | `{ok, conversations, messages, tickets, knowledge, phrases, total}` | 管理员 | 只删带 `isDemo` 标记的行及其消息/工单处理记录；需二次确认（客户端行为）；用户改过内容的模板/演示工单已清零标记、不会被误删 |

### 3.19 其他（2 个）

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `wechatLoginExchange` | 微信网站扫码登录接口：用授权 code 向微信开放平台换 `access_token` 并取用户信息 | `code: string 必填(1–200)`, `state: string 可选(≤100)` | `{ok, configured: boolean, error: string, openid, unionid, nickname, headimgurl}` | 公开 | **只换用户信息、不建会话**（建会话走 `quickLogin`）；渠道关闭或未配置 AppID/AppSecret/回调地址时返回 `ok:false` + 明确错误，不伪造成功；服务端流程 `code → GET sns/oauth2/access_token → sns/userinfo`；设置页“微信登录测试”用；完整流程见 §5.3 |
| `testHttpTool` | 测试调用用户配置的 AI HTTP 工具 | `tool: httpTool 必填`（结构见 §2.10 的 `httpTools` 项）, `args: Record<string, string\|number\|boolean\|string[]> 可选`, `customer: {customer_id, customer_unique_id, customer_name, customer_tel, customer_email} 可选` | `{ok, status: number, body: string, truncated: boolean, error: string}` | 管理员 | 仅公网 https 地址（拦截内网/localhost）、13 秒超时、响应 >1MB 失败、>3000 字符截断、参数 ≤10；GET/DELETE 参数走 query string；未配置时不发起任何请求 |

---

### 3.20 管理类（17 个，客户端 v0.10.0 补齐）

对齐服务端 v4.9.8，动作名与权限逐项核对服务端 `actions.ts`。
左侧导航「管理」五页签承载；微信/QQ 登录与在线支付未配置不变。

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `listMyQualityReviews` | 本人质检记录与申诉状态 | 无 | `{counts: {total, reviewed, appealsPending}, items: [{conversationId, visitorName, convStatus, qualityScore, resolved, reviewStatus, finalScore, finalResolved, reviewer, reviewComment, reviewedAt, createdAt, appeal, appealable, appealDeadline}]}` | 登录（专业版 AI 质检） | 只看自己接待的，管理员同样只看自己；标准版服务端拦截 |
| `appealQuality` | 被评分客服申诉已复核质检分 | `conversationId: int 必填`, `reason: string 必填(1–500)` | `{ok, status: "pending", originalScore}` | 登录（专业版） | 复核定稿后 7 天内、每条只申诉一次；待复核/非本人/复核人本人定的分/超期/重复一律拒绝 |
| `adjudicateQualityAppeal` | 管理员裁定质检申诉 | `conversationId: int 必填`, `decision: uphold\|adjust 必填`, `finalScore: int 可选 1–5（改判必填且与当前分不同）`, `finalResolved: boolean 可选`, `comment: string 必填(1–500)` | `{ok, status: upheld\|adjusted, finalScore, finalResolved}` | 管理员（专业版） | 裁定人不能是申诉人本人；裁定即最终结论。申诉队列走 `listQaQueue` 的 `appealOnly: true`，行带 `appeal`、计数带 `counts.appealsPending` |
| `listAgentLeaves` | 请假与代班清单 | 无 | `{items: [{id, agentName, delegateName, reason, startsAt, endsAt, status: upcoming\|active\|ended\|cancelled, mine, createdBy, cancelledBy}], total, truncated, limit}` | 登录 | 管理员看全员；普通客服看团队生效中/即将开始与本人全部；理由只对本人与管理员下发 |
| `saveAgentLeave` | 登记请假 | `agentName: string 可选（留空=本人，管理员可代登记）`, `startsAt/endsAt: string 必填（ISO 时刻）`, `delegateName: string 可选`, `reason: string 可选(≤200)` | `{ok, id, status: upcoming\|active}` | 登录 | 请假期间不派新活、工单提醒改发代班人；重叠/代班人同时段请假等服务端拒绝 |
| `cancelAgentLeave` | 取消请假登记 | `id: int 必填` | `{ok, alreadyCancelled}` | 本人或管理员 | 未结束才可取消，重复取消幂等；取消后不自动上线 |
| `getReportDigestSubscription` | 读取本人简报订阅 | 无 | `{enabled, sendTime, lastDigestDate, lastDigestAt, timezone, scope: team\|mine}` | 登录 | 未订阅回默认关闭 09:00；管理员团队口径、普通客服本人待办口径 |
| `saveReportDigestSubscription` | 保存本人简报订阅 | `enabled: boolean 必填`, `sendTime: string 可选 HH:MM，默认 09:00` | `{ok, enabled, sendTime, timezone, scope}` | 登录 | 站内通知送达，不发邮件/短信；今日时刻已过下一次轮询补发当日一份 |
| `previewReportDigest` | 预览今日简报 | 无 | `{scope, date, yesterday, timezone, title, body, metrics}` | 登录 | 只读零副作用，不发送、不标记已生成 |
| `listAgentGoals` | 月度绩效目标与达成 | `month: string 可选 YYYY-MM（留空=当月）`, `timeZone: string 可选，默认 Asia/Shanghai` | `{month, scope: all\|own, rows: [{name, goalId, month, conversations/satisfaction/firstResponse/sla: {target, actual, attainment, met, sampleCount}, createdBy, updatedAt}]}` | 登录 | 管理员全员、普通客服只看自己；无样本达成率回 null 不写 0 |
| `saveAgentGoal` | 设定/修改月度绩效目标 | `agentName: string 必填`, `month: string 必填 YYYY-MM`, `targetConversations: int\|null`, `targetSatisfaction: number\|null 1–5`, `targetFirstResponseSeconds: int\|null`, `targetSlaRate: number\|null 0–100` | `{ok, id, agentName, month}` | 管理员 | 四项至少设一项，留空项显式传 null 不设目标；保存站内通知目标客服 |
| `deleteAgentGoal` | 删除月度绩效目标整行 | `id: int 必填` | `{ok, deleted}` | 管理员 | 目标不存在明示拒绝 |
| `exportAgentGoalsCsv` | 导出月度绩效目标 CSV | `month: string 可选`, `timeZone: string 可选` | `{csv, filename, count, scope, month}` | 登录 | 与清单同月同口径，普通客服只导出自己一行 |
| `createMemberInvite` | 生成成员邀请链接 | `account: string 必填（手机号或邮箱）`, `name: string 必填`, `role: admin\|agent 默认 agent`, `expiresInDays: 1\|3\|7 默认 3` | `{ok, invite, token, superseded, message}` | 管理员 | 令牌明文只在本响应给一次；链接格式 `{服务器地址}/?juzhong-invite={token}`，复制后私下转交，系统不自动发邮件/短信；同账号/同姓名旧待接受邀请自动作废 |
| `listMemberInvites` | 成员邀请清单 | 无 | `{items: [{id, account, name, role, status: pending\|accepted\|revoked\|expired, createdByName, expiresAt, acceptedAt, createdAt}], total, pendingCount}` | 管理员 | 不下发令牌，链接丢失只能撤销后重新生成 |
| `revokeMemberInvite` | 撤销成员邀请 | `id: int 必填` | `{ok, changed, invite, message}` | 管理员 | 待接受立即作废；已开通/已撤销/已过期重复撤销幂等明示 |
| `getMemberInvite` / `acceptMemberInvite` | 邀请预览 / 凭链接开通 | 预览 `token: string 必填`；开通 `token/password/confirmPassword 必填`, `remember: boolean 默认 true` | 预览 `{ok, name, role, accountMasked, createdByName, expiresAt, message}`；开通同登录结果 | 公开（认令牌） | 预览只下发脱敏账号；开通账号/姓名/角色认管理员预设、受邀人自设密码并自动登录。客户端日常登录仍只输账号密码 |

### 3.21 工单字段 / 未接来电 / 登录会话 / 转接撤回（10 个，客户端 v0.11.0 补齐）

对齐服务端 v4.9.8，动作名与权限逐项核对服务端 `actions.ts`。
工单页顶部「工单字段」「未接来电」入口、设置「账号与安全 →
我的登录设备」、工作台待接手交接卡片承载。

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `listTicketFieldDefs` | 工单自定义字段定义（v4.7.1） | 无 | `{items: [{id, name, type: text\|select\|number, options, required, enabled, sortOrder, valueCount}]}` | 登录 | 全档位可读；客户自定义字段仍专业版记人、工单字段记事 |
| `saveTicketFieldDef` | 新建/修改字段定义 | `id: int 可选`, `name: string 必填(1–30)`, `type: text\|select\|number 必填`, `options: string[]（单选必填）`, `required/enabled: boolean`, `sortOrder: int` | `{id}` | 管理员 | 名称不可重复；最多 30 个；已有填写值不能改类型/删在用选项 |
| `deleteTicketFieldDef` | 删除字段及全部填写值 | `id: int 必填` | `{ok, deletedValues}` | 管理员 | 删除不可恢复；停用保留存量值展示与搜索 |
| `setTicketFieldValues` | 保存一张工单的字段值 | `ticketId: int 必填`, `values: [{fieldId, value}]` | `{ok, ticketId, fieldValues}` | 管理员/负责人/未认领 | 单选须命中选项、数字须为数字、必填不可清空、停用不可新填；演示/已合并拒绝。`saveTicket` 新建/编辑也可带 `fieldValues`（必填手工建单必须填写，不带=不改存量）；`listTickets` 下发 `fieldValues`，搜索认字段名与值 |
| `listMissedCallCallbacks` | 未接来电回拨待办清单（v4.8.5） | `status: pending\|done\|dismissed\|all 默认 pending`, `search: string 可选`, `limit: int 1–500 默认 100` | `{items: [{id, callId, lastCallId, conversationId, callType: voice\|video, reason: rejected\|missed\|expired, status, repeatCount, assigneeName, handledBy, handledAt, note, visitorName, contact, conversationStatus, conversationAssignee, overdue, waitingMinutes, createdAt, updatedAt}], total, truncated, limit, counts: {pending, overdue, done, dismissed, mine}}` | 登录 | 待回拨最早在前；联系方式只对管理员/接待快照本人/当前接待人下发原文，其余脱敏；访客无入口 |
| `handleMissedCallCallback` | 处理回拨待办 | `id: int 必填`, `outcome: done\|dismissed 必填`, `note: string 可选(≤500)` | `{ok, id, status, handledBy, changed}` | 管理员/接待快照本人/当前接待人/无人指派任一客服 | 他人指派不能代处理；已处理同结果同人幂等；备注敏感号码自动打码；系统不自动拨号、不发短信 |
| `listMySessions` | 我的登录会话清单（v4.9.2） | 无 | `{items: [{id, current, ip, userAgent, deviceLabel, createdAt, lastSeenAt, expiresAt}], total}` | 登录（只认本人） | 管理员与同事也看不到他人登录设备；id 只下发令牌哈希前缀、不能当令牌用；设备名由 UA 推导、IP 可能是代理出口，只能作辨认线索 |
| `revokeMySession` | 下线我的某个登录会话 | `sessionId: string 必填（清单 id）` | `{ok, message}` | 登录（只认本人） | 当前会话不可自踢请用退出登录；目标不存在/已失效/属他人明示拒绝；对方记住密码仍可重新登录，怀疑泄露同时改密码 |
| `revokeOtherSessions` | 下线其他全部登录会话 | 无 | `{ok, revoked, message}` | 登录（只认本人） | 只保留当前设备；无其他会话明示 0 个 |
| `cancelTransfer` | 撤回待接手转接（v4.9.5） | `recordId: int 必填`, `reason: string 可选(≤200)` | `{record, changed, fallback: agent\|waiting\|kept}` | 发起人本人或管理员 | 系统自动转接只有管理员可撤回，待接手客服请用拒绝；重复撤回幂等；fallback agent=回落发起人、waiting=回等待队列、kept=已被他人接待不抢走 |

### 3.22 设置/分配与资金组（8 个，客户端 v0.12.0 补齐）

对齐服务端 v4.9.8，动作名与权限逐项核对服务端 `actions.ts`。
设置「基础与聊天窗口」承载打码开关/历史补打/久未回复阈值，
设置「接入渠道」承载坐席接待语言，工作台通知入口承载系统
通知与回执，知识库页承载适用语言，资金页承载售后作废。
设置类字段经 `getSettings`/`saveSettings` 整包读写：
`piiMaskEnabled`（默认开、仅管理员关）、
`unansweredAlertMinutes`（0=关闭，1–1440，仅管理员改）、
`agents[].languages`（访客 8 种语言枚举，空=未标注默认只认
简体中文，仅管理员改）；会话列表下发 `locale` 与
`unansweredAlertStage`（0/1/2）；知识条目下发 `locale`
（空=通用）/`visibility`/`expiresAt`/`expired`。

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `maskHistoricalPii` | 一键补打历史敏感号码（v4.8.0） | 无 | `{ok, scanned, maskedRows, idCards, bankCards, truncated}` | 管理员 | 不可逆、原文不备份，只回计数；打码开关关闭时拒绝；单轮上限 50000 行，truncated 时再执行继续 |
| `listSystemNotices` | 系统通知清单（人工+派生） | `kind: manual\|derived 可选` | `{items: [{id, kind, severity, title, body, audience, createdBy, isRead, createdAt, expiresAt}], unreadCount, total, truncated, limit}` | 登录 | 仅管理员通知不下发普通客服；未读优先窗口 100 条 |
| `publishSystemNotice` | 发布系统通知 | `title 必填(1–80)`, `body 可选(≤1000)`, `severity: info\|warn\|critical`, `audience: all\|admin`, `expiresDays: 0–365（0=长期）` | `{id}` | 管理员 | 发布后成员通知中心即时可见 |
| `markSystemNoticesRead` | 标记系统通知已读 | `ids: int[] 可选（不传标全部可见）` | `{ok, readCount}` | 登录 | 已读记服务端跨设备；普通客服标不到仅管理员通知 |
| `deactivateSystemNotice` | 下线系统通知 | `id: int 必填` | `{ok}` | 管理员 | 下线后历史回执仍可查 |
| `getSystemNoticeReceipts` | 已读回执（v4.8.3） | `id: int 必填` | `{id, title, audience, createdBy, createdAt, expiresAt, isActive, eligibleCount, readCount, unreadCount, readRate, readers: [{name, role, readAt}], unread: [{name, role}], remindCount, lastRemindedAt, remindCooldownUntil}` | 管理员 | 应读认当前启用成员、发布人不计入；普通客服无入口；派生通知拒绝；已下线/已过期可查历史；已读不等于已理解 |
| `remindSystemNoticeUnread` | 催读未读成员（v4.8.3） | `id: int 必填` | `{ok, remindedCount, remindCount, lastRemindedAt, remindCooldownUntil}` | 管理员 | 站内通知只带标题、不自动标已读；4 小时冷却；全员已读/已下线/已过期拒绝 |
| `cancelAfterSale` | 作废待处理售后单释放额度（v4.9.4） | `afterSaleId: int 必填`, `reason: string 必填(1–300)` | `{afterSale, message}` | 管理员任意单/普通客服仅自己申请（专业版资金同档位） | 仅待处理可作废，重复作废幂等；作废只释放本系统额度、不产生渠道资金动作；`listAfterSales`/`listLedger` 状态筛选新增 `cancelled`，售后单下发 `cancelledBy/cancelReason/cancelledAt` |

知识库分语言（v4.9.1）走既有动作扩展参数：`listKnowledge`
新增 `locale: all\|any\|8 种语言` 服务端筛选，`saveKnowledge`
新增 `locale`（空=通用，不传编辑保留原标注）。


### 3.23 管理/合规台账组（17 个，客户端 v0.13.0 补齐）

对齐服务端 v4.9.8，动作名与权限逐项核对服务端 `actions.ts`。
管理页新增五页签承载（隐私同意台账/API 调用审计/数据保全/
数据副本台账/事件通知重试），设置「基础与聊天窗口」承载
隐私同意门四字段（`privacyConsentEnabled/Version/Text/Url`
经 `getSettings`/`saveSettings` 整包读写，默认关闭、开启须
填版本且说明与链接至少一项、链接只认 https），会话列表/
详情下发 `privacyConsent {version, agreedAt, source}`（null=
未留痕）、`legalHold {heldAt, heldBy, reason}`（普通客服
heldBy/reason 清空，null=未保全）、`dataExport {count, lastAt}`
（null=从未导出）。五组均仅管理员；访客侧写入口
`exportMyData`（本人凭对话令牌导出）与勾选同意客服客户端
不封装，只展示下发字段，管理员不能代导。

| 动作 | 作用 | 请求参数 | 返回 | 权限 | 备注 |
|---|---|---|---|---|---|
| `listVisitorConsents` | 隐私同意台账（v4.8.7） | `search: string 可选(≤80)`, `limit: int 1–500 默认 100` | `{total, truncated, limit, items: [{id, conversationId, visitorName, contact（脱敏）, policyVersion, policyText, policyUrl, locale, channel, source: visitor_start\|invite_accept, createdAt}]}` | 管理员 | 搜索认访客名/联系方式/版本/渠道；演示不进台账；无记录不等于已同意 |
| `exportVisitorConsentsCsv` | 导出同意台账 CSV | `search: string 可选` | `{csv, filename, count, truncated}` | 管理员 | 上限 5000 条、超出 truncated；说明快照随行 |
| `listApiKeys` | 开放 API 密钥清单+台账聚合（v4.5.2/v4.8.8） | 无 | `{items: [{id, name, keyPrefix, scopes, createdBy, expiresAt, lastUsedAt, revokedAt, createdAt, status: active\|expired\|revoked, usageTotal, usageDenied, lastUsageAt}], total, activeTotal, limit}` | 管理员 | 明文/哈希永不回读；v0.14.0 起同页可创建/吊销 |
| `listApiKeyUsage` | 调用审计台账（v4.8.8） | `apiKeyId: int 可选`, `outcome: all\|denied\|success\|invalid_key\|revoked\|expired\|scope_denied\|rate_limited\|bad_request\|not_found\|method_not_allowed 默认 all`, `search: string 可选`, `limit/offset` | `{total, limit, offset, truncated, summary: {total, success, denied, last24h}, items: [{id, apiKeyId, keyName, keyPrefix, endpoint, scope, statusCode, outcome, outcomeLabel, itemCount, ip, userAgent, createdAt}]}` | 管理员 | 汇总认密钥+搜索不认结果筛选；被拒只认五类；保留 180 天/20000 条，无记录不等于从未调用；未知密钥不存所呈片段 |
| `exportApiKeyUsageCsv` | 导出调用审计 CSV | 同清单筛选（无 limit/offset） | `{csv, filename, count, truncated}` | 管理员 | 上限 5000 条 |
| `setLegalHold` | 设置数据保全锁定（v4.8.9） | `conversationId: int 必填`, `reason: string 必填(1–300)` | `{ok, conversationId, changed, legalHold: {heldAt, heldBy, reason}}` | 管理员 | 原因敏感号码（身份证/银行卡）打码；重复设置更新原因不重置时刻；演示/已合并拒绝；保全冻删除改写不冻接待 |
| `releaseLegalHold` | 解除保全 | `conversationId: int 必填`, `releaseReason: string 可选(≤300)` | `{ok, conversationId, changed}` | 管理员 | 未保全重复解除幂等；历史行保留台账 |
| `listLegalHolds` | 数据保全台账 | `status: active\|released\|all 默认 active`, `search: string 可选`, `limit: int 1–500 默认 100` | `{total, truncated, limit, activeCount, releasedCount, grandTotal, items: [{id, conversationId, visitorName, contact（脱敏）, channel, conversationStatus, assignee, status, reason, heldBy, heldAt, releasedBy, releasedAt, releaseReason}]}` | 管理员 | 保全中按保全时刻升序（最久未解除在前）；无自动到期 |
| `exportLegalHoldsCsv` | 导出保全台账 CSV | `status/search` 同清单 | `{csv, filename, count, truncated}` | 管理员 | 上限 5000 条 |
| `listVisitorDataExports` | 数据副本导出台账（v4.9.0） | `search: string 可选`, `limit: int 1–500 默认 100` | `{total, truncated, limit, items: [{id, conversationId, visitorName, contact（脱敏）, memberId, messageCount, ticketCount, consentCount, callbackCount, truncated, createdAt}]}` | 管理员 | 访客本人导出留痕；搜索认访客名/联系方式/会员标识/会话号 |
| `exportVisitorDataExportsCsv` | 导出副本台账 CSV | `search: string 可选` | `{csv, filename, count, truncated}` | 管理员 | 上限 5000 条 |
| `listEventWebhooks` | 事件通知通道+最近投递（v4.5.8/v4.9.8） | 无 | `{items: [{id, name, platform: generic\|dingtalk\|wecom\|feishu, urlMasked, hasSecret, events, enabled, createdBy, lastOk, lastHttpStatus, lastMessage, lastSentAt, createdAt, updatedAt}], total, limit, retryPending, retryExhausted, deliveries: [{id, webhookId, event, ok, httpStatus, message, attempts, status: delivered\|pending_retry\|exhausted\|failed, nextRetryAt, lastAttemptAt, refType, refId, createdAt}]}` | 管理员 | 地址只回脱敏主机名、密钥永不回读；读取顺带懒扫描到期重试；投递只回最近 20 条 |
| `saveEventWebhook` | 新建/修改通道 | `id: int 可选`, `name: string 必填(1–60)`, `platform 必填`, `url: string（新建必填、编辑留空保留）`, `secret: string 可选`, `clearSecret: boolean`, `events: string[] 必填(1–4)`, `enabled: boolean` | `{ok, item}` | 管理员 | 地址只收公网 https、加密落库；名称归一唯一、上限 20；企业微信无签名靠地址保密；重试认当前配置 |
| `deleteEventWebhook` | 删除通道 | `id: int 必填` | `{ok, deletedDeliveries}` | 管理员 | 投递记录一并删除 |
| `testEventWebhook` | 发送测试消息 | `id: int 必填` | `{ok, httpStatus, message, item}` | 管理员 | 真实投递如实回成败；停用也可测；测试失败不存正文不自动重试 |
| `retryEventWebhookDelivery` | 手动立即重试失败投递（v4.9.8） | `id: int 必填（投递编号）` | `{ok, httpStatus, message, attempts, exhausted, dropped, nextRetryAt}` | 管理员 | 认当前通道配置、标题带【重试】、至少一次送达可能重复；已送达/已放弃/测试失败/存量无正文明确拒绝；次数用尽手动重试开新一轮 |
| `discardEventWebhookRetry` | 放弃重试 | `id: int 必填（投递编号）` | `{ok}` | 管理员 | 清标题正文停自动重试，失败原因留痕；正在重试中拒绝 |

---

## 4. 轮询与实时口径

服务端**没有 WebSocket / SSE / 推送**。全部实时性靠客户端轮询 + 写后本地刷新（`ctx.invalidateQueries()` 只影响 Web 端 React Query 缓存，Flutter 端须自己在写操作成功后立即重拉相关查询）。时间口径以 `DATA-PLAN.md` 与 `client/src/App.tsx` 实现为准。

### 4.1 自适应消息轮询（核心）

| 场景 | 间隔 | 说明 |
|---|---|---|
| 对话列表（`listConversations`）工作台可见时 | **3 秒** | 前台可见且当前在工作台视图时 |
| 对话详情（`getConversation`）已选中对话时 | **3 秒** | 前台可见且对话已选中时 |
| 上述任一在后台/不可见时 | **12 秒** | 页面切到后台（`visibilitychange hidden`）或对话不可见（不在工作台 / 聊天窗关闭）时放宽到 12 秒，**后台仍轮询**（`refetchIntervalInBackground: true`，默认后台会暂停，须显式开启等价行为）；切回可见**立即拉取一次**并恢复 3 秒 |
| 工单（`listTickets`） | **10 秒** | 固定，不自适应 |
| 统计（`stats`、`getAiInsights`、交易资金三列表） | **10 秒** | 固定；统计切换时间范围时用 `keepPreviousData` 免重载闪烁 |
| 通知（`listNotifications`） | **10 秒** | 固定 |
| 会话（`getSession`） | **30 秒** | 固定；用于发现被强制下线/停用（返回 `user:null` 即回登录页） |
| 转账/红包（`listChatTransfers`，选中对话时） | **3 秒** | 与消息同频，后台同样放宽（`refetchIntervalInBackground: true`） |
| 访客监控（`listVisitors`） | **3 秒可见 / 12 秒后台** | 与消息轮询同一套 `messagePollInterval(pageVisible, true)` |
| `getSettings`、`listAccounts`、`listSkillGroups` 等配置类 | **不轮询** | 只在进入页面/写操作后拉取 |

Flutter 实现要点：用“前台 3 秒 / 后台 12 秒”两档定时器 + 应用前后台切换监听（恢复前台立即拉一次）；不要用固定 3 秒全量轮询（后台耗电与服务端压力），也不要停掉后台轮询（未读与待接入角标依赖它）。

### 4.2 访客心跳 12 秒

- 访客端 SDK 每 **12 秒**调一次 `visitorHeartbeat`（`setInterval 12000`），页面恢复可见时立即补发一次；心跳失败不打扰访客、下次重试。
- 服务端：3 分钟无心跳视为离开（`VISITOR_OFFLINE_AFTER_MS = 180000`，读取时懒清理）；邀请 120 秒未回应视为过期（`VISITOR_INVITE_TTL_MS = 120000`）。
- Flutter 桌面端是客服侧，**不发**访客心跳；只轮询 `listVisitors` 看在线访客。

### 4.3 通话信令轮询

| 环节 | 间隔 | 说明 |
|---|---|---|
| 来电扫描（`listCallHistory`） | **2 秒** | 有选中对话且当前无通话时，扫最近会话里 `status=ringing` 且 `callerRole` 与己方不同的通话，命中即弹来电；客服侧来电响提示音 |
| 信令增量轮询（`getCallSignals`） | **1 秒** | 通话中/响铃中（非 `idle`、非 `incoming` 阶段），带 `afterId` 游标与 `fromRole=对方` 拉取；同时用返回的 `call.status` 同步 `accepted`/`rejected`/`missed`/`ended` |
| 响铃超时 | **60 秒** | 60 秒无应答，调用方调 `endCall`，服务端记 `missed` 并提示转文字留言 |
| 响铃/通话计时 | 1 秒本地计时 | 本地 `setInterval 1000` 计响铃等待与通话时长（`startedAt` 以服务端接听时刻为准） |

### 4.4 消息分页（每页 30 条）

- **服务端没有消息分页参数**：`getConversation` 一次返回某会话全部消息，上限 **500 条**（正序）；`listConversations` 上限 200 行、批量取最后一条消息时上限 1000 条；`listTickets` 上限 300 条。
- **分页是客户端本地行为**：Web 端 `THREAD_PAGE = 30`，初始只渲染最后 30 条，向上滚动（或点“加载更多”）每次追加 30 条；`prepend` 旧消息后按高度差补偿 `scrollTop`（翻页不跳动），只有贴底时才跟随新消息。
- Flutter 端照此实现：首次渲染取返回数组的后 30 条，向上加载每次 +30 条；不要反复调服务端分页（没有该接口）。

### 4.5 其他节流口径

- `markActivity`：真实操作（点击/按键）触发，**60 秒节流**；列表轮询不触发。
- 未读清零：只在客服接入对话（含转交，`updateConversation` 转接待中并指派时）或回复消息（`agentSend`）时清零；**点开预览不清零**；服务端没有 `markRead` 动作（已移除）。
- 声音提醒：工作台轮询触发新访客/新消息横幅时按 `settings.soundReminder` 响一声（WebAudio 内置 880/1318Hz 提示音 + 试听按钮）；访客端不响；桌面端首次播放须有用户交互（自动播放限制）。

---

## 5. 特殊接口

### 5.1 头像上传（`setAvatar` 的文件上传方式）

**没有独立的文件上传 HTTP 端点。** Web 端做法（`App.tsx:776` 起）：

1. 用户选本地图片文件（`<input type=file>`）。
2. 用 Space SDK 的 `fileToBase64(file)` 读成**纯 Base64 字符串**（不含 `data:image/...;base64,` 前缀）与 `mimeType`。
3. 调动作 `setAvatar({name, dataBase64, mimeType})`，与普通动作一样 POST `/actions`。
4. 服务端：`atob` 解码后校验二进制 ≤2MB，`ctx.blobs.put(key, bytes, {contentType})` 存入 blobs，key 为 `avatars/<时间戳>-<6字节随机hex>.jpg|png|webp|gif`；把 `settings.avatarOverrides[name] = key` 落库，旧 key 的文件删除；`avatarUrls` 清空后由服务端下次回读时重新解析。
5. 删除走 `removeAvatar({name})`，恢复默认照片头像。

Flutter 端照做：本地读文件 → Base64（不含前缀）→ 调 `setAvatar`；**不要**试图找 `POST /upload` 之类的端点（不存在）。约束：`dataBase64` 字段上限 3,000,000 字符（zod），二进制上限 2MB（服务端）；`mimeType` 仅限 `image/jpeg` / `image/png` / `image/webp` / `image/gif`。头像展示地址从 `getSettings` 的 `settings.avatarUrls[姓名]` 取（服务端解析出的可访问地址）；姓名无覆盖时用默认照片（Web 端按姓名固定分配的 Pexels 人像，加载失败时字母兜底——Flutter 端图片资源需自行按同一规则准备，服务端不提供默认头像接口）。

### 5.2 图片消息（`kind=image` 的 `image_url` 怎么来）

1. 发送方（访客或客服）本地选图 → `fileToBase64` → 调 `sendImageMessage({conversationId, senderRole, dataBase64, mimeType})`；或调同动作传 `sticker: <表情名>` 发小聚表情（12 个：`hello, happy, ok, thanks, sorry, thinking, confused, cheering, bye, love, working, goodnight`）。
2. 服务端：图片存 `blobs`，key 为 `chat-images/<会话id>/<时间戳>-<随机>.<ext>`；`imageUrl = await ctx.blobs.getUrl(key)`（部署包上即 `GET /blobs/<key>` 同源地址，`cache-control: public, max-age=86400`）；表情则 `imageUrl = "sticker:<表情名>"`，不存文件。
3. 落库一条消息：`kind=image`，`body=[图片]` 或 `[表情]`，`sender` 按 `senderRole`，`imageUrl` 如上；返回 `{ok, messageId, imageUrl}`。
4. 展示：聊天流按 `msgOut.imageUrl` 渲染缩略图，点开放大；`sticker:` 前缀的用本地打包的小聚表情图（12 张 PNG，约 25–31KB/张，随 v1.6.0 发布在 `client/src/assets`，Flutter 端需自行打包同款资源，服务端不提供表情图片下载接口）；`http(s)://` 或 `/blobs/` 开头的直接加载；加载失败时显示 `[图片]` 文本兜底。
5. 约束：`dataBase64` 上限 7,200,000 字符，二进制上限 **5MB**；`mimeType` 同头像四种；客服发送受抢接保护（见 §3.4）；访客发送不需令牌，凭 `conversationId`。

### 5.3 微信 / QQ 快捷登录完整流程

分两条：**登录页快捷登录**（`quickLogin`，建会话）与**设置页微信测试**（`wechatLoginExchange`，只换用户信息）。密钥（AppSecret/AppKey）只存服务端，`getSettings` 回读只给 `has*` 标记，Flutter 端永远拿不到明文。

**前置条件**：管理员在“设置 → 快捷登录”配好：微信开放平台网站应用的 `wechatAppId` / `wechatAppSecret` / `wechatRedirectUri`；QQ 互联网站应用的 `qqAppId` / `qqAppKey` / `qqRedirectUri`；并分别开启渠道开关（`setQuickLoginEnabled`）。`authStatus` 返回 `wechatConfigured` / `qqConfigured` / `quickLoginWechatEnabled` / `quickLoginQqEnabled` 供登录页判断显示与可点状态；未配置时点击明确提示“未配置，请先在后台配置”，不伪造登录。

**微信（网站扫码）流程**：

1. 登录页点微信图标 → 生成随机 `state`（16 字节随机 hex），与 `{provider:"wechat", state, remember}` 存会话级存储（Web 端 `sessionStorage["juzhong-quick-login-state"]`）。
2. 动态加载 `https://res.wx.qq.com/connect/zh_CN/htmledition/js/wxLogin.js`，`new WxLogin({id:"login-wechat-qr", appid, scope:"snsapi_login", redirect_uri: encodeURIComponent(wechatRedirectUri), state, style:"", href:""})` 渲染二维码。
3. 用户扫码授权后微信回调到 `wechatRedirectUri`（指向本系统登录页地址，带 `?code=…&state=…`）。
4. 登录页启动时检查 URL 参数：有 `code` 且会话存储里有对应 `state`，校验 `state` 一致（不一致报“state 不一致”并拒绝），清除 URL 上的 `code`/`state` 参数（`history.replaceState`），调 `quickLogin({provider:"wechat", code, state, remember})`。
5. 服务端 `quickLogin`：校验渠道开启与配置 → `code → GET sns/oauth2/access_token → sns/userinfo` 取用户信息 → 按渠道标识 SHA-256 查/建账号（首次自动建普通客服成员）→ 坐席上限与角色校验 → 返回登录响应 `{ok, sessionToken, user, …}`。
6. 另有手动填码兜底：登录页提供 code 输入框，调 `quickLogin` 同上；设置页另有 `wechatLoginExchange({code, state})` 仅用于测试换取用户信息（返回 `{ok, configured, error, openid, unionid, nickname, headimgurl}`，不建会话）。

**QQ（授权跳转）流程**：

1. 登录页点 QQ 图标 → 同样生成 `state` 存会话存储。
2. 整页跳转 `https://graph.qq.com/oauth2.0/authorize?response_type=code&client_id={qqAppId}&redirect_uri={qqRedirectUri}&state={state}&scope=get_user_info`。
3. 用户授权后 QQ 回调到 `qqRedirectUri`（指向本系统登录页，带 `?code=…&state=…`）。
4. 与微信第 4 步相同：校验 `state` → 调 `quickLogin({provider:"qq", code, state, remember})`。
5. 服务端：`code → oauth2.0/token → oauth2.0/me → user/get_user_info`（QQ 互联官方 Server-side 流程），其余与微信相同。

**Flutter 里没有浏览器回调页时怎么做**（服务端与 Web 端现状决定的约束）：

- 微信/QQ 的 OAuth 回调地址必须是**已在开放平台/互联平台备案的网站地址**，且回调页须能读到 `?code=&state=` 并完成 `quickLogin` 调用。Flutter 桌面端没有可被微信/QQ 回调的浏览器页面，因此**不能直接复用 Web 端的“整页跳转 + 回调落回登录页”模式**。
- 可行的接法（二选一，需产品定夺，服务端无需改动）：（a）**内嵌 WebView 方案**：桌面端用内嵌 WebView 打开本系统登录页（或一个专用的轻量回调页）走完整 Web 流程，WebView 拦截到回调 URL（`code`/`state`）后由 Flutter 层调 `quickLogin` 完成登录、关闭 WebView；微信二维码页（`wxLogin.js`）在 WebView 内可正常渲染；QQ 跳转在 WebView 内完成，最后拦截回调 URL 即可。（b）**系统浏览器 + 自定义 Scheme/本地回环方案**：用系统浏览器打开授权页，`redirect_uri` 指向 `http://127.0.0.1:<随机端口>/callback`（需在微信/QQ 平台把该回环地址备案为回调域名——微信网站应用要求备案域名，回环地址一般无法备案，实操中常不可行）或自定义 Scheme（如 `juzhong://oauth-callback`，需在平台备案并在桌面端注册协议处理）；收到回调后同样调 `quickLogin`。**注意**：两种方案都要先确认微信开放平台/QQ 互联上登记的 `redirect_uri` 与实际回调地址一致，否则平台直接拒绝授权。
- 无论哪种方案，`state` 必须每次随机生成并在回调时校验（防 CSRF），`remember` 与会话存储逻辑与 Web 端一致；`quickLogin` 本身不依赖浏览器，Flutter 可直接 POST `/actions` 调用。
- 若暂时不做快捷登录：登录页只显示账号密码/验证码登录，并在快捷登录图标处按 `authStatus` 的配置状态显示“未配置”提示——与服务端“未配置不伪造成功”的口径一致。

### 5.4 在线更新 `checkUpdate` / `applyUpdate` 的调用条件与返回值

**调用条件**：

- `checkUpdate`：登录即可（任何角色）；`applyUpdate`：**仅管理员**。
- 更新服务地址来自 `settings.updateServerUrl`（管理员在设置里填公网 https 版本清单地址），环境变量 `UPDATE_SERVER_URL` / `UPDATE_CHANNEL` / `UPDATE_AUTO_INSTALL` / `UPDATE_PUBLIC_KEY(_PATH)` 可回落；未配置时两者都明确提示、不伪造。
- 地址校验（`update-core.ts: validateUpdateUrl`）：loopback（`localhost` / `127.x` / `::1`）允许 http，其余必须 https；拒绝内网段与带用户名密码的地址。
- 检查请求（服务端发起，10 秒超时）：`GET {updateServerUrl}/api/updates/check?product=server&channel={stable|beta}&platform=all&current={当前版本}&instance={持久化实例 id}`；灰度分桶由服务端按实例 id 决定，客户端只传实例 id（`settings.updateInstanceId` 由服务端管理）。
- 响应校验：更新服务须返回 `{ok:true, latestVersion: "x.y.z", updateAvailable: boolean, …}`；有更新时还须有 `sha256`（64 位 hex）、`signature`、`downloadUrl`、`size>0`，缺失/非法一律判 `error`。

**返回值**：

- `checkUpdate` → `{status, currentVersion, latestVersion, notes: string[]（更新内容，最多 20 条）, message, forced?: boolean, downloadUrl?: string, sha256?: string, size?: number, signature?: string}`。`status` 四态：`not_configured`（未配置更新服务）、`up_to_date`（已是最新）、`update_available`（有新版）、`error`（检查失败，`message="检查更新失败，请确认更新服务地址可访问后重试"` 或地址校验信息）；`forced=true` 的强制更新须 prominently 提示且不提供“忽略”按钮。
- `applyUpdate({version?})` → `{ok, message}`。流程：重新检查防撤回（版本被撤回/已是最新/指定版本与最新版不一致 → `ok:false` 取消安装）→ 下载更新包（≤200MB）→ 验 SHA-256 与 Ed25519 签名（内置公钥信任锚 `ed25519-1`，任一不通过删除更新包拒绝安装）→ 有进行中对话（`bot/waiting/active` 任一存在）时**只下载不安装** → 部署布局下备份旧版到 `data/updates/backup-<版本>/`、手写 ZIP 解压校验后替换 `server.bundle.mjs` / `public/` / `migrations/`，PM2 重启 + 看护脚本 3 次健康检查失败自动回滚并写失败记录（进自动安装黑名单）；托管环境只下载校验并如实说明无法自动安装。
- 定时检查与自动安装（服务端行为，Flutter 不参与）：部署布局启动时 60 秒后首次、每 6 小时检查一次；自动安装仅在开启开关、无进行中对话、本地 03:00–05:00 且不在黑名单时。
- **关键**：`checkUpdate` / `applyUpdate` 更新的是**服务端部署包**，不是 Flutter 桌面客户端。Flutter 桌面客户端自身的版本更新没有服务端接口（见 §6 缺口 G6）。

---

## 6. 缺口清单（Flutter 客户端需要、服务端现在没有或不完整的接口）

> 只列清单，不改服务端。每条标注影响范围。标“已核实”的为对照源码确认的事实；标“待确认”的为源码中未找到对应实现、需服务端进一步确认的点。

| # | 缺口 | 影响范围 |
|---|---|---|
| G1 | **没有列表筛选/搜索/分页参数**：`listConversations` 只有 `bucket`/`tag`，没有 `channel` / `searchText` / `includeDemo` / `limit` / `offset`（`DATA-PLAN.md` 称“`listConversations` 新增 `searchText`”，但源码 `actions.ts:4091` 的请求体并无该字段，关键词/渠道/演示开关筛选是 Web 端用 `convOut.searchText` 等字段在本地做的）；`listTickets` 没有任何筛选/搜索/分页参数（只有上限 300 条）；`getConversation` 没有消息分页参数。 | 桌面端会话/工单量大时只能全量拉取再本地过滤；`listConversations` 上限 200 行、`listTickets` 上限 300 条，超量数据在服务端直接截断，桌面端无法翻页取全量；关键词搜索依赖 `convOut.searchText`（最近消息拼接，上限约 4000 字符），搜不到更早的消息内容 |
| G2 | **没有专门的“未读数”接口**：未读数只有 `convOut.unread`（随对话列表下发）；没有“未读总数 / 待接入数 / 各桶计数”聚合接口；没有 `markRead` 动作（已移除，未读只在接入/回复时由服务端清零）。 | 桌面端角标（对话/工单/我的红点）须每次全量拉对话列表再本地求和（Web 端手机角标 = `max(未读总数, 待接入数)` 即本地算的）；无法单独轻量轮询未读数；无法实现“点开即已读” |
| G3 | **没有批量接口**：无批量发消息、批量改会话状态/标签、批量认领/关闭工单、批量删除/启用知识条目等动作；每次操作都是一次 `/actions` 调用。 | 桌面端批量操作（多选会话批量转接/关闭、批量工单处理）只能循环单条调用，慢且中途失败无事务保证 |
| G4 | **头像/图片没有直接可用的上传端点**：上传只能把文件读成 Base64 放进动作参数（`setAvatar` / `sendImageMessage` / `previewKnowledgeFileImport`），没有 `POST /upload` 或分片上传接口；图片读取只有部署包的 `GET /blobs/<key>`（托管版未核实），且 `imageUrl` 由服务端生成、客户端无法预知。 | 大图（头像 2MB、图片 5MB、导入文件 2MB）须整包 Base64 进 10MB 请求体上限，失败须整包重传；无上传进度；无直传/断点续传；Flutter 须实现“读文件 → Base64 → 调动作”的同款流程 |
| G5 | **访客端没有公开的“读自己会话”接口**：访客侧读消息复用要求登录的 `getConversation`（Web 端预览能跑是因为同浏览器已登录管理员会话）；`visitorSend`、`visitorStart`、`visitorHeartbeat`、`respondInvite` 是公开的，但访客轮询读消息没有对应的公开动作。 | Flutter 若只做客服工作台则无影响；若要做访客端/嵌入式聊天，须新增访客读会话接口（凭 `conversationId + visitorToken`）或放宽 `getConversation`，否则真实未登录访客无法拉取消息 |
| G6 | **没有桌面客户端自身的版本接口**：`getVersionInfo` / `checkUpdate` / `applyUpdate` 全部针对服务端部署包（`product=server`）；没有 `product=desktop` 的检查/下载/安装接口，也没有桌面端更新包签名校验约定。 | Flutter 桌面客户端无法复用服务端在线更新做自我更新；须另建桌面端更新通道（或走应用商店/手动下载安装包），且更新包校验规则需另行约定 |
| G7 | **没有会话/消息删除接口**：无删除会话、删除单条消息、清空会话记录的动作；只有演示数据一键清除（`clearDemo`，仅限 `isDemo` 行）。 | 桌面端无法提供“删除会话/撤回消息/清空记录”功能；误删数据无法通过接口恢复 |
| G8 | ~~没有消息搜索接口~~ **已解决（服务端 v1.9.0，桌面端 0.4.0 接入）**：新增 `searchAll` 全文检索（FTS5 + 中文二元分词，覆盖会话消息/工单/知识库，多词 AND、bm25 排序，入参 `keyword`/`kinds`/`limit`，返回 `total`/`truncated`/`items[{kind,id,conversationId,title,snippet,meta,isDemo,createdAt}]`，须登录）。旧服务器无此动作报「未知接口: searchAll」，桌面端自动降级为本地 `searchText` 过滤 + 一行提示。 | 无（旧服务器降级时仍只能搜最近约 4000 字符） |
| G9 | **没有桌面端专用的设备/推送接口**：无设备注册、推送 token 上报、离线通知、桌面端在线状态（托盘/角标）接口；`notifyVisit` / `notifyMessage` / `soundReminder` 只是应用内提醒开关，无真实推送。 | 桌面端关闭/后台时无法收到新消息推送；未读角标与系统托盘只能靠轮询；Electron 旧客户端的托盘 + 原生通知 + 未读 badge 是在客户端本地用轮询实现的，Flutter 端须同样本地实现 |
| G10 | **没有“当前在线客服/坐席实时状态”轻量接口**：坐席在线状态藏在 `settings.agents[].presence/online` 与 `listAccounts` 的 `presence/loggedIn` 里，没有单独的在线客服列表或 presence 订阅；`listOccupancy` 仅管理员可用。 | 普通客服无法轻量获取同事在线状态（须拉全量设置或成员列表）；转接选人时的“谁在线”须本地拼 `settings` + `listAccounts` |
| G11 | **统计口径上限与分页缺失**：`stats` 服务端读取上限为对话 2000 / 消息 10000 / 工单 1000，超量数据会被静默截断且无提示；`listQaQueue` / `getQualityReport` / `listLedger` / `listAfterSales` 等均无分页参数（只有 `limit` 或筛选）。 | 数据量大的部署上统计与报表可能不准；桌面端无法翻页浏览全量账本/质检队列 |
| G12 | **`listKnowledge` 仅管理员可读**：普通客服无法通过接口读取知识库（AI 引用是服务端内部行为）。 | 桌面端普通客服无法做“知识库辅助回答”展示（如客服侧查看知识条目再引用）；如需该能力，须放宽权限或新增客服可读的知识库查询动作 |
| G13 | **通话没有服务端录音/转写接口**：通话只有信令与状态机（`call_sessions` / `call_signals`），无录音、录音回放、通话转文字、通话质检关联接口。 | 桌面端无法提供通话录音回放与通话内容质检；录音须客户端本地实现并自行存储 |
| G14 | **验证码通道“未配置即不可用”是既定行为，不是缺口但须在 Flutter 端如实体现**：`sendVerificationCode` 未配置短信/邮箱服务时返回 `ok:false`；双重认证走身份验证器 TOTP（与短信/邮箱通道无关）；`quickLogin` / `wechatLoginExchange` / 支付打款在凭证未配齐时一律明确报错。 | Flutter 端登录/安全/支付页必须按 `authStatus` / `getPayStatus` / `getPayConfig` 的配置状态置灰入口并明示原因，绝不能在未配置时伪造成功 |
| G15 | **部署包版本滞后**：参考部署包为 v1.5.0，源码为 v1.7.0；v1.6.0/v1.7.0 新增动作（宏、触发器、访客监控、通话令牌鉴权、质检全量、知识库文件导入等）在 v1.5.0 部署包上不存在。 | Flutter 连接旧部署包时会调到不存在的动作；上线前须确认目标服务器版本 ≥1.7.0，或在客户端按 `GET /health` 的 `version` 做版本门控与降级提示 |

---

## 附录：动作索引（143 个，按字母序，括号内为 §3 分组）

`acceptCall`（通话）、`acceptTransfer`（技能组与转接）、`addGroupMember`（技能组与转接）、`addTicketNote`（工单）、`agentSend`（会话与消息）、`applyUpdate`（版本更新）、`authStatus`（认证与账号）、`autoAssign`（会话与消息）、`changeAccountEmail`（认证与账号）、`changeAccountPassword`（认证与账号）、`changeAccountPhone`（认证与账号）、`checkUpdate`（版本更新）、`claimChatTransfer`（转账红包与资金）、`claimTicket`（工单）、`clearDemo`（演示数据）、`clearTriggerLogs`（触发器）、`confirmAfterSaleVoucher`（转账红包与资金）、`confirmKnowledgeFileImport`（知识库与导入）、`createAccount`（成员管理）、`createAfterSale`（转账红包与资金）、`createChatTransfer`（转账红包与资金）、`createMacro`（宏）、`createSkillGroup`（技能组与转接）、`createTransaction`（转账红包与资金）、`createTriggerRule`（触发器）、`deleteAccount`（成员管理）、`deleteKnowledge`（知识库与导入）、`deleteMacro`（宏）、`deletePhrase`（话术）、`deleteQaSampleRule`（AI 质检）、`deleteSensitiveWord`（AI 质检）、`deleteSkillGroup`（技能组与转接）、`deleteTicket`（工单）、`deleteTriggerRule`（触发器）、`demoSummary`（演示数据）、`endCall`（通话）、`executeAfterSalePayout`（转账红包与资金）、`executeMacro`（宏）、`executeTransferPayout`（转账红包与资金）、`exportLedgerCsv`（转账红包与资金）、`exportQualityReportCsv`（AI 质检）、`forceOfflineAccount`（成员管理）、`getAiInsights`（AI）、`getAiQuality`（AI）、`getCallSignals`（通话）、`getConversation`（会话与消息）、`getCustomerTimeline`（会话与消息）、`getPayConfig`（转账红包与资金）、`getPayStatus`（转账红包与资金）、`getQualityReport`（AI 质检）、`getSession`（认证与账号）、`getSettings`（设置）、`getVersionInfo`（版本更新）、`getVisitorHistory`（访客监控）、`getVisitorToken`（会话与消息）、`inviteVisitor`（访客监控）、`listAccounts`（成员管理）、`listAccountEvents`（成员管理）、`listAfterSales`（转账红包与资金）、`listCallHistory`（通话）、`listChatTransfers`（转账红包与资金）、`listConversations`（会话与消息）、`listConversationEvents`（占用与抢接）、`listKnowledge`（知识库与导入）、`listKnowledgeImports`（知识库与导入）、`listLedger`（转账红包与资金）、`listMacros`（宏）、`listNotifications`（占用与抢接）、`listOccupancy`（占用与抢接）、`listPhrases`（话术）、`listQaQueue`（AI 质检）、`listQaSampleRules`（AI 质检）、`listSensitiveLogs`（AI 质检）、`listSensitiveWords`（AI 质检）、`listSkillGroups`（技能组与转接）、`listTickets`（工单）、`listTransactions`（转账红包与资金）、`listTransfers`（技能组与转接）、`listTriggerLogs`（触发器）、`listTriggerRules`（触发器）、`listVisitors`（访客监控）、`loadDemo`（演示数据）、`loadStarter`（演示数据）、`login`（认证与账号）、`loginWithCode`（认证与账号）、`logout`（认证与账号）、`markActivity`（占用与抢接）、`markNotificationsRead`（占用与抢接）、`moveTriggerRule`（触发器）、`mySummary`（认证与账号）、`polishReply`（AI）、`previewKnowledgeFileImport`（知识库与导入）、`previewKnowledgeImport`（知识库与导入）、`quickLogin`（认证与账号）、`register`（认证与账号）、`rejectCall`（通话）、`rejectTransfer`（技能组与转接）、`removeAvatar`（设置）、`removeGroupMember`（技能组与转接）、`resetAccountPassword`（成员管理）、`resetPasswordWithCode`（认证与账号）、`respondInvite`（访客监控）、`retryMessage`（会话与消息）、`returnChatTransfer`（转账红包与资金）、`reviewQuality`（AI 质检）、`runQaSampling`（AI 质检）、`sampleConversation`（AI 质检）、`saveKnowledge`（知识库与导入）、`savePayConfig`（转账红包与资金）、`savePhrase`（话术）、`saveQaSampleRule`（AI 质检）、`saveSensitiveWord`（AI 质检）、`saveSettings`（设置）、`saveTicket`（工单）、`sendCallSignal`（通话）、`sendImageMessage`（会话与消息）、`sendVerificationCode`（认证与账号）、`setAccountEnabled`（成员管理）、`setAvatar`（设置）、`setMemberLevel`（设置）、`setMyPresence`（认证与账号）、`setQuickLoginEnabled`（认证与账号）、`setSensitiveWordEnabled`（AI 质检）、`setTwoFactorEnabled`（认证与账号）、`startCall`（通话）、`stats`（统计）、`suggestReply`（AI）、`takeoverConversation`（占用与抢接）、`testHttpTool`（其他）、`transferConversation`（技能组与转接）、`transferTicket`（工单）、`updateAccount`（成员管理）、`updateAiSummary`（AI）、`updateConversation`（会话与消息）、`updateMacro`（宏）、`updateSkillGroup`（技能组与转接）、`updateTicketStatus`（工单）、`updateTriggerRule`（触发器）、`verifyAccountPassword`（认证与账号）、`visitorHeartbeat`（访客监控）、`visitorSend`（会话与消息）、`visitorStart`（会话与消息）、`wechatLoginExchange`（其他）。

---

## 7. 管理员专属组（客户端 v0.16.0 对齐服务端 v4.9.8）

以下 16 个 action 服务端仅管理员（`getAiQuota` 普通客服只回余额、不回流水），桌面端普通客服界面只见说明、不发请求：

- 审计日志：`listAuditLogs({search, outcome})`（最新在前最多 200 条、截断明示，不含正文/密码/密钥/令牌）、`exportAuditLogsCsv({search, outcome})`（上限 5000 条，导出本身进审计）。
- AI 额度：`getAiQuota({search})`（余额+最近 50 条流水，付款凭证号只参与搜索匹配不回读）、`grantAiQuotaPack({packCode, paymentRef, note, clientRequestId})`（99/299/699 人工确认入账，凭证防重+幂等键，在线支付未开通）、`adjustAiQuota({delta, note, clientRequestId})`（原因必填、余额不为负）、`setAiQuotaMode({mode})`（`own_model` 只计量 / `pack` 按余额扣减）。
- 设置迁移包：`exportSettingsBundle()`（运营配置 JSON，密钥/授权/支付/坐席账号/渠道 ID 不进包，`secretHints` 点名重填）、`importSettingsBundle({content})`（白名单整包生效或拒绝，夹带非空密钥拒绝，高影响开关 `warnings` 明示）。
- 知识版本：`listKnowledgeVersions({knowledgeId})`、`listDeletedKnowledge()`、`restoreKnowledgeVersion({knowledgeId, versionId})`（当前版自动留档，图片缺失 `imageDropped` 明示）。
- 未匹配问题：`listUnmatchedQuestions({status, search})`、`resolveUnmatchedQuestion({id, mode, question, answer, category, knowledgeId, locale})`（`create`/`alias`/`ignore`/`restore`）。
- FAQ 候选：`extractFaqCandidates({days})`（只生成待审核候选，未配置大模型本地规则提炼如实标注）、`listFaqCandidates({status, search})`、`reviewFaqCandidate({id, decision, question, answer, category, locale})`。

## 8. 工单进阶组（客户端 v0.17.0 对齐服务端 v4.9.8）

以下 13 个 action 权限逐项核对服务端 handler：「负责人权限」=
管理员/工单未认领/负责人本人，他人名下拒绝；访客均无入口。

- 周期工单：`listRecurringTickets()`（全员可见，`proFeatures=false`
  标准版/试用到期只看不生成；读取时服务端先生成到期工单）、
  `saveRecurringTicket({id?, title, description, contact, priority,
  owner, cadence, intervalCount, nextRunAt, enabled})`（仅管理员+
  专业版，标题/描述只认 `{日期}/{月份}/{年份}`，下次生成填过去
  立即补建一张并回 `generatedTicketId`）、
  `deleteRecurringTicket({id})`（仅管理员+专业版，只删计划）。
- 等待客户：`setTicketWaitingCustomer({id, waiting})`（负责人权限；
  等待期间 SLA 暂停，恢复顺延到期点，重复标记/恢复幂等）。
- 批量：`batchUpdateTickets({ids, action, toAgent, status, priority})`
  （单批最多 50 张，`assign`/`status`/`priority`，逐条回
  `succeeded`/`failed[{id,reason}]`，不整批回滚）。
- 附件：`uploadTicketAttachment({ticketId, fileName, dataBase64})`
  （负责人权限，白名单扩展名、单个 ≤5MB、单工单 20 个、验魔数）、
  `listTicketAttachments({ticketId})`（任意登录客服，签名下载地址，
  文件缺失 `fileUrl` 为空）、`deleteTicketAttachment({id})`
  （管理员/上传者/负责人，不存在回 `deleted=false`）。
- 工时：`addTicketTimeLog({ticketId, minutes, note, workedAt})`
  （任意登录客服登记自己工时，登记人认登录身份，1–1440 分钟）、
  `listTicketTimeLogs({ticketId})`（任意登录客服，`totalMinutes`
  全量合计）、`deleteTicketTimeLog({id})`（只认登记人/管理员，
  负责人不能删同事工时）。
- 合并：`mergeTickets({sourceId, targetId})`（不可撤销；两张均
  待处理/处理中且操作人对两张都有负责人权限，演示与真实不混并，
  附件/工时/关注人/预约/审批/依赖迁入保留单）。
- SLA 试算：`previewSlaDue({priority, from})`（任意登录客服，
  只读零副作用，`from` 空=现在）。

## 9. 导出导入组（客户端 v0.18.0 对齐服务端 v4.9.8）

以下 11 个 action 权限逐项核对服务端 handler；导出统一回
`{csv, filename, count, truncated}`（知识另回 `imageCount`），
客户端 FilePicker 保存、截断明示；导入 CSV 上限 8MB/5000 条，
导入前二次确认、结果计数明示。

- 客户：`exportCustomersCsv({search, fieldId, fieldValue,
  organizationId})`（仅管理员，字段筛选专业版）、
  `importCustomersCsv({csv})`（仅管理员，只更新等级/标签
  合并/字段值/组织归属，无对话不建假客户，回
  `total/updated/unchanged/notFound/invalid/fieldValuesSkipped`）。
- 知识：`exportKnowledgeCsv({includeDemo})`（仅管理员，图片
  不进 CSV）、`importKnowledgeCsv({csv, fileName, mode})`
  （仅管理员，`skip`/`overwrite`，记导入记录）、
  `undoKnowledgeImport({importId})`（仅管理员，被人工改过/
  已删除保留计数；导入记录 `canUndo/legacyNoSnapshot/
  undoneAt/undoRemoved/undoRestored/undoKept` 入模型）。
- 会话：`exportConversationsCsv({status, channel, tag,
  assignee, keyword, keyField, from, to, includeDemo})`
  （仅管理员）、`exportConversationTranscript({id})`
  （客服登录，txt 上限 5000 条截断明示，演示会话拒绝，
  内部备注不含）。
- 话术：`exportPhrases({scope})`（all/team/personal，个人
  只导本人，上限 2000）、`importPhrases({scope, items})`
  （单批 200 客户端分批；团队仅管理员、个人归本人；导出
  CSV 客户端记录级解析导回，公式防注入前缀剥一枚还原）。
- 工单：`exportTicketsCsv({status, search, includeDemo})`
  （仅管理员）、`importTicketsCsv({csv})`（仅管理员，全字段
  相同跳过，负责人不在团队计 `ownerCleared`）。

## 10. 报表与客户组（客户端 v0.19.0 对齐服务端 v4.9.8）

- 绩效：`agentPerformanceReport({range, timeZone})` /
  `exportAgentPerformanceCsv({range, timeZone})`（登录客服，
  管理员 `scope=all` 全员、普通客服 `scope=own` 只看自己；
  无样本指标回 null 显示暂无样本）。月度目标
  `listAgentGoals/exportAgentGoalsCsv` 同口径；
  `saveAgentGoal`（仅管理员，四项至少一项、null 不设）、
  `deleteAgentGoal({id})`（仅管理员）。
- 简报：`getReportDigestSubscription` /
  `saveReportDigestSubscription({enabled, sendTime})` /
  `previewReportDigest`（本人；站内通知，不发邮件/短信；
  预览只读不标记已生成）。
- 质检报表：`getQualityReport({agent, group, from, to})` /
  `exportQualityReportCsv`（仅管理员 + aiQa 档位；精确
  匹配筛选，CSV 上限 20000 截断明示，含访客名与评语）。
- 客户组织：`listCustomerOrganizations({search})` 全员
  可读（最多 500 截断明示，`unassignedCount/customerTotal`
  全局计数）；`saveCustomerOrganization({id?, name, note})`
  / `deleteCustomerOrganization({id})` /
  `assignCustomerOrganization({customerKey, organizationId})`
  仅管理员（编辑须回填 note；删组织只解除归属；
  organizationId=0 解除）。`listCustomers` 补
  `organizationId` 筛选（0 全部/-1 未归属/正数指定）。
- 数据擦除：`previewCustomerErasure({customerKey})` /
  `eraseCustomerData({customerKey, confirmName})` 仅
  管理员、不可撤销；预览回将删计数/blockers/保账保留，
  有拦截或姓名不一致不删任何数据，客户端禁止自动重试。
- 跟进提醒：`setConversationReminder({conversationId,
  remindAt, note})` / `listMyReminders`（本人最多 100
  截断明示）/ `completeConversationReminder({id})` 按
  提醒 id / `cancelConversationReminder({conversationId})`
  按会话幂等。
- 预约回访：`listCallbackRequests({status, mineOnly,
  search})`（最多 100 截断明示，联系方式待认领全员可见、
  认领后非认领客服脱敏）/ `claimCallbackRequest({id})` /
  `releaseCallbackRequest({id})` /
  `completeCallbackRequest({id, outcome})`（认领人或
  管理员）/ `cancelCallbackRequest({conversationId, id})`
  （客服侧绝不传 visitorToken；待认领仅管理员取消）。

## 11. 工作台进阶组（客户端 v0.20.0 对齐服务端 v4.9.8）

- 保存筛选视图：`listSavedViews`（共享全员 + 本人个人，
  管理员也看不到他人个人）/ `saveSavedView({id, name,
  scope, bucket, channel, search, tag, awaitingOnly,
  starredOnly, followedOnly, sort})`（id=0 新建、更新
  不许改 scope、shared 仅管理员、同范围同名拒绝、各上限
  20、标签单个、渠道枚举 all/网站/微信/APP/对话链接）/
  `deleteSavedView({id})`（个人本人、共享管理员）。
  应用视图整组填回本地筛选，mine/followedOnly 按应用者
  本人算。
- 会话合并：`mergeConversations({sourceId, targetId})`
  （不可撤销；只认会员标识/联系方式强标识相同，演示
  不合并，保留会话须未结束，源会话未结束通话/未结
  转账/数据保全拒绝；管理员或双方接待人均为本人/无人
  接待）。
- 标签治理（仅管理员）：`listTagUsage`（会话/宏/触发器
  条件与动作/质检规则引用，意图: 系统标签标 system）/
  `renameTag({fromTag, toTag})`（四处同批改、改到已有
  即合并）/ `deleteTag({tag})`（掏空配置整批拒绝点名）。
- 交接摘要：`updateHandoffSummary({conversationId,
  summary{demand, attempted, emotionIntent, keyInfo,
  todo}, confirm})`（当前接待/转接发起人/待接手指定
  客服或技能组成员/管理员；无交接不能凭空创建；五字段
  不能全空；来源标人工编辑并同步待接手快照）。
- 翻译：`translateMessage({conversationId, messageId,
  targetLocale})`（客服模式只带 sessionToken，绝不传
  visitorToken；disabled 未开启 / not_configured 未配置
  Webhook / failed 调用失败均译文为空显示原文不编造；
  未送达/已撤回/非文本拒绝；目标语言 8 种枚举）。
- 账号状态：`getAccountStatusOverview`（severity/
  headline/hints、授权档位与试用维护剩余、在线坐席、
  AI 额度、未读系统通知，登录客服可用）。

## 12. 自动化与知识组（客户端 v0.21.0 对齐服务端 v4.9.8）

- 触发器试运行（仅管理员、专业版）：`previewTriggerRule`
  （与新建/修改同草稿字段 + `excludeId` 编辑时排除自身；
  对最近 100 个真实会话零副作用模拟，演示排除；回
  scanned/totalConversations/matched/sampleLimit、
  conditionStats、samples≤20、actionSummaries、warnings；
  不保存规则、不执行动作、不写日志）。
- AI 引导流程（仅管理员）：`listAiFlows` /
  `saveAiFlow({id?, name, triggerKeywords 1–20,
  steps[{title, body}] 1–20, enabled, sortOrder 0–999})`
  （名称身份不可重复、关键词去重）/ `deleteAiFlow({id})`。
  访客命中关键词按编号步骤回复，优先于知识库检索。
- 知识图片（仅管理员）：`uploadKnowledgeImage
  ({dataBase64, mimeType})`（JPG/PNG/WebP/GIF ≤5MB、
  魔数校验；回 imageUrl 存储路径 + imagePreviewUrl
  现签预览）；`saveKnowledge` 带 `imageUrl` 挂图、
  空串移除、不传保留；`listKnowledge` 每条回
  imageUrl/imagePreviewUrl。
- 链接预览（登录客服）：`getLinkPreview({url})`
  （服务端只抓公网 http/https、逐跳防内网、5 秒超时、
  256KB 上限、10 分钟缓存；抓不到回 ok=false，
  客户端只显示原链接不编造标题）。

## 13. 渠道状态与管理员杂项组（客户端 v0.22.0 对齐服务端 v4.9.8）

- 微信客服渠道：`getWechatKfStatus`（登录客服可看；
  disabled/unconfigured/configured + missing 缺项 +
  callbackPath，不下发密钥）/ `testWechatKfConnection`
  （仅管理员；未配置不发请求，凭据齐后真实换
  access_token）。配置字段 settings.wechatKfEnabled/
  wechatKfCorpId/wechatKfOpenKfid + 秘密
  wechatKfSecret/wechatKfToken/wechatKfEncodingAesKey
  （回读只给 has 标记，保存留空保留）。
- 应用集成：`getAppIntegrationStatus`（push/ocr 各
  disabled/not_configured/configured + message）/
  `testPushCallback`（仅管理员；已配置真实发 push_test
  签名回调）。配置 settings.pushCallbackEnabled/Url +
  pushCallbackToken、ocrEnabled/ocrWebhookUrl +
  ocrWebhookToken（秘密同上口径）。
- 图片文字提取（登录客服）：`extractImageText
  ({conversationId, messageId})`（只认访客真实图片；
  未启用/未配置回 disabled/not_configured 不发请求；
  已有成功文字时失败保留原文字；回 status/ocrText/
  message）。消息下发 ocrText/ocrStatus。
- 远程 MCP（仅管理员）：`testMcpServer({server})`
  （server 为 settings.mcpServers 一项，最多 10 个；
  已保存服务器服务端用保存地址/凭据；回 ok/configured/
  error/tools[{name, description, params}]；仅公网
  https Streamable HTTP，不支持本地 stdio）。
- 邮件转工单（仅管理员）：`getInboundEmailConfig`
  （enabled/hasSecret/defaultOwner/defaultPriority/
  recent≤20/total，密钥永不回读）/
  `saveInboundEmailConfig({enabled, secret?,
  generateSecret?, clearSecret?, defaultOwner,
  defaultPriority})`（生成密钥只在响应回一次、库里只存
  哈希；清除停用入站；启用必须已设密钥）。
- 管理员杂项：`cleanupExpiredData`（按
  conversationRetentionDays/attachmentRetentionDays
  立即清理，0=永久不删；保全锁定跳过单列计数）/
  `removeLicence`（回试用/标准版，数据不受影响）。
- 资金补齐（专业版）：`confirmChatTransferCollection
  ({transferId, collectionRef})`（仅管理员，
  awaiting_payment 置待领取，交易号防重复）/
  `getFundsSummary({from?, to?, timeZone})`（只读
  全量汇总）/ `reconcileFunds`（仅管理员只读自检，
  问题上限 200，渠道账单对账需商户资质不伪造）。

最终剩余未封装 8 项（服务端 353 个 action 实测）：
访客侧写入口 7 项（getVisitorConfig/searchHelpCenter/
recordHelpCenterView/submitHelpCenterFeedback/
submitAiFeedback/requestCallback/
respondTicketResolution，客服客户端只展示下发字段）；
getLiveKitToken 未封装（LiveKit 路线见
VOICE-LIVEKIT-RESEARCH.md，通话 P2P 回退）。
sendVoiceMessage 已于客户端 v0.24.0 封装（录音
record 6.2.1、内嵌播放 audioplayers 6.7.1）。

## 14. AI 知识自学组（客户端 v0.25.0 候选对齐服务端 v4.9.9 候选，未推送）

- 自学状态（仅管理员）：`getAiLearningStatus`（回
  config{enabled/runTime/days/updatedBy/updatedAt}、
  runs 最近 7 次{runDate/trigger manual|auto/
  sourceType model|local_rule/扫描与新建/更新/跳过/
  敏感跳过计数/notice}、pendingCandidates、
  unmatchedPending、modelConfigured、sourceNote；
  未配置大模型时 sourceNote 明示本地规则提炼非
  AI 生成）。
- 保存自学配置（仅管理员）：`saveAiLearningConfig
  ({enabled, runTime HH:MM, days 1–30})`（默认关闭；
  开启后到点由通知轮询懒扫描提炼待审核候选，非
  准点定时任务；候选须人工审核才入知识库，绝不
  自动发布；保存进操作审计）。
- 手动提炼 `extractFaqCandidates` 结果补
  `skippedSensitive`（含手机号/邮箱/长数字串整对
  跳过组数，旧服务端缺失按 0）。
- 知识库新增「AI 知识自学」页签展示上述口径；
  普通客服知识库整体无入口，服务端同样拦截。
  对隔离候选服务端 v4.9.9 scratch 冒烟 12/12；
  真实大模型提炼路径未验。

## 15. AI 判定依据组（客户端 v0.26.0 候选对齐服务端 v4.9.10 候选，未推送）

- 判定记录（客服登录可见，访客不可见）：
  `listAiDecisionLogs({conversationId})`（回
  items 最近 50 条{id/visitorMessageId/
  outcome answered|transferred/
  sourceType knowledge|flow|none/sourceRef/
  knowledgeId/confidence strong|weak|none/
  matchScore/questionOverlap/queryTokens/
  toolName/toolStatus success|failure|not_used/
  modelStatus model|local_fallback|not_called/
  handoffReason/createdAt}、total、truncated、
  limit、note；不存在会话明确拒绝，不含访客原文
  与工具参数/结果）。
- 工作台聊天区「AI 判定依据」折叠区展示上述口径：
  默认折叠展开才请求、切换会话重置、错误原样展示
  可重试、截断与存量无记录明示；置信认检索重叠
  口径不编造百分比，未配置大模型明示本地降级/
  未调用不冒充 AI 生成。对隔离候选服务端 v4.9.10
  scratch 冒烟 10/10；真实大模型作答与真实工具
  调用路径未验。

## 16. 翻译源语言/缓存组（客户端 v0.27.0 候选对齐服务端 v4.9.11 候选，未推送）

- `translateMessage` 响应新增 `sourceLocale`
  （服务端按消息内容识别、识别不出回退会话语言）
  与 `cached`（译文来自服务端缓存、未再调用翻译
  Webhook）；旧服务端缺失时客户端按空/false。
- 翻译弹窗展示识别源语言，缓存译文标注「译文
  缓存（未再调用翻译服务）」；未开启/未配置如实
  显示服务端原话与识别源语言，不编造译文，无
  内置翻译引擎。对隔离候选服务端 v4.9.11 scratch
  冒烟 7/7；真实翻译 Webhook 成功调用未验。

## 17. AI 引导流程效果统计组（客户端 v0.28.0 候选对齐服务端 v4.9.12 候选，未推送）

- `getAiFlowStats()`（仅管理员）：回 items 每条
  {flowId/flowName/runs/completed/stuck/transferred/
  inProgress/completionRate（无运行样本为 null）/
  topStuckStep（0=暂无卡点）/lastRunAt}、totals
  {runs/completed/stuck/transferred/completionRate}、
  recentRuns 最近 20 次 {id/flowId/flowName/
  conversationId/matchedKeyword/totalSteps/
  currentStep/stuckStep/status
  started|progressing|stuck|completed|transferred|
  superseded/createdAt/updatedAt} 与 note 口径说明；
  不含访客原文，已删除流程的运行只进总计与最近记录。
- 知识库「AI 引导流程」每条展示上述统计，无样本
  完成率明示「完成率暂无样本」不拿 0 冒充；底部
  总计、最近运行记录与 note 照单展示。统计加载
  失败如实展示服务端原话，流程列表仍可用。对隔离
  候选服务端 v4.9.12 scratch 冒烟 11/11；浏览器
  实点未验。

## 18. AI 办事动作卡组（客户端 v0.29.0 候选对齐服务端 v4.9.13 候选，未推送）

- 动作卡清单（客服登录可见，访客与未登录拒绝）：
  `listAiActionCards({conversationId, status})`
  （status 默认 `pending` 只列待客服确认，`all`
  含已执行/已拒绝/只读已执行；回 items 每张
  {id/conversationId/visitorMessageId/actionType
  create_ticket|add_tags|query_ticket_status/
  actionLabel 建工单|打标签|查工单状态/status
  pending|executing|executed|rejected/
  paramSummary 脱敏参数摘要/basis 依据/riskNote
  风险提示/sourceType local_rule/sourceLabel
  「本地规则识别（非 AI 生成）」/decidedBy/
  decidedAt/executedResult/failureReason/
  createdAt}、pendingCount、note 口径说明）。
- 确认执行：`confirmAiActionCard({id})`（建工单/
  打标签复用现有校验，必填字段不绕过；仅管理员/
  接待客服/无接待人公共池，非接待客服服务端拒绝；
  已处理不可再处理，执行失败卡片回待确认并明示
  failureReason 可重试或拒绝；回 ok/card/message）。
- 拒绝：`rejectAiActionCard({id})`（拒绝后不执行；
  权限与重复处理口径同确认；回 ok/card/message，
  message 为「已拒绝，未执行」）。
- 工作台会话区「办事动作卡」区展示上述口径：待
  确认卡有「确认执行」「拒绝（不执行）」按钮，
  处理中禁用防重复点击，服务端错误原样提示，
  处理后刷新动作卡列表、AI 判定审计与会话详情。
  识别走本地规则不调用大模型，未配置大模型不
  冒充 AI 生成，配置了也不让模型决定写操作。
- AI 判定审计 `listAiDecisionLogs` 新增 outcome
  action_pending/action_confirmed/action_rejected/
  action_executed/action_failed/action_readonly
  与 sourceType action_card，判定依据折叠区中文
  标注为动作卡待确认/已确认/已拒绝/已执行/执行
  失败/只读动作已执行与来源「办事动作卡」，
  toolName 动作类型同样中文展示。
- 差距清单进展：服务端 v4.9.13 新增 3 个 action
  （listAiActionCards/confirmAiActionCard/
  rejectAiActionCard）客户端已全部封装；最终剩余
  未封装口径不变（访客侧写入口 7 项只展示不封装、
  getLiveKitToken 未封装通话 P2P 回退，见 §13）。
  对隔离候选服务端 v4.9.13 scratch 冒烟 19/19
  （访客意图生成卡、列表可见、确认建工单/打标签
  生效、拒绝不执行、重复处理拒绝、审计可查）；
  Windows 包本机编不了、真机未测。

## 19. 记客户信息动作卡（客户端 v0.30.0 候选对齐服务端 v4.9.14 候选，未推送）

- 动作类型新增 `record_customer_info`（actionLabel
  「记客户信息」），与 create_ticket/add_tags/
  query_ticket_status 并列；接口复用 §18 的
  `listAiActionCards({conversationId, status})`
  （客服登录，status pending/all）、
  `confirmAiActionCard({id})`、
  `rejectAiActionCard({id})`，无新接口。访客自报
  手机号/邮箱/微信号/称呼/偏好由本地规则识别，
  只生成待客服确认卡，确认才写入客户资料、拒绝
  不写入，绝不自动写入；确认/拒绝权限与重复处理
  口径同 §18（仅管理员/接待客服/无接待人公共池，
  访客与未登录拒绝，已处理不可再处理，执行失败
  卡片回待确认并明示 failureReason 可重试或拒绝）。
- 卡片下发新增字段 `customerInfoFields`：
  [{field phone|email|wechat|name|preference、
  label 中文名、maskedValue 脱敏值、targetLabel
  预计写入位置（如「客户字段「手机号」」「联系
  方式」「客户备注（追加）」「访客称呼」）}]；
  其它动作类型为空数组，旧服务端缺失时客户端按
  空数组兼容。真实值永不下发（只存服务端受控列、
  执行或拒绝后清除），客户端只展示脱敏值，绝不
  试图展示原文；paramSummary/basis/riskNote/
  sourceLabel「本地规则识别（非 AI 生成）」照单
  展示，识别走本地规则不调用大模型，未配置大
  模型不冒充 AI 生成。
- 工作台办事动作卡区展示记客户信息卡：脱敏字段
  列表（label+maskedValue+预计写入位置）、风险
  提示、来源标注；待确认卡确认按钮文案「确认
  记入资料」、拒绝按钮「拒绝（不记入）」，处理中
  禁用防重复点击（记入中…/处理中…），服务端
  拒绝原样提示，处理后刷新动作卡列表、AI 判定
  审计与会话详情。动作卡区高度上限放宽（400）
  保证字段较多的单卡确认按钮直接可见，多卡仍
  区内滚动。
- AI 判定审计无新枚举：outcome 复用
  action_pending/action_confirmed/action_rejected/
  action_executed/action_failed，sourceType=
  action_card，toolName=record_customer_info，
  判定依据折叠区中文标注「记客户信息」与来源
  「办事动作卡」，审计不落手机号/邮箱等原文。
- 差距清单进展：服务端 v4.9.14 无新增 action
  （复用动作卡三接口），客户端已全部对齐；最终
  剩余未封装口径不变（访客侧写入口 7 项只展示
  不封装、getLiveKitToken 未封装通话 P2P 回退，
  见 §13）。对隔离候选服务端 v4.9.14 scratch
  冒烟 20/20（健康 4.9.14、访客自报手机号/邮箱/
  偏好生成卡、列卡脱敏字段与预计写入位置、卡片
  与审计无原文、未确认客户资料未写、确认后写入、
  拒绝不写、未登录/访客拒绝、重复确认拒绝、建
  工单卡 customerInfoFields 为空数组）；登录只输
  账号密码加二步验证码、服务器地址内置隐藏、
  不套壳，微信/QQ/支付未配置如实标注；Windows
  包本机编不了、真机未测。

## 20. AI 判定链与动作卡执行回收（客户端 v0.31.0 候选对齐服务端 v4.9.15 候选，未推送）

- 判定链（客服登录可见，访客不可见）：
  `getAiDecisionChain({conversationId})`（回
  items 每条 {key/kind
  decision|action_card|flow_run|
  learning_candidate|recovery/at/title/detail/
  sourceLabel/confidence/reason/status/refId}、
  total、truncated、limit（服务端 v4.9.15
  =100，最近 100 条）、note；截断与口径
  说明照单展示）。decision/recovery 条目
  status 为判定 outcome（answered/transferred/
  action_pending/action_confirmed/action_rejected/
  action_executed/action_failed/action_readonly/
  action_recovered），action_card 为卡片状态、
  flow_run 为流程状态、learning_candidate 为
  候选审核状态；confidence 为 strong/weak/none
  或空字符串（非判定条目），refId 为数字。
  客户端模型 AiDecisionChain/
  AiDecisionChainItem：kind 中文标注为 AI 判定/
  办事动作卡/引导流程/知识自学候选/动作卡回收，
  置信/状态已知枚举中文、未知原值照单展示不
  编造，refId 数字或字符串统一按文本，时间线
  按 at 升序（无时刻排最后、同时刻保持下发
  顺序）。
- 工作台「AI 判定依据」折叠区升级为判定链
  时间线：默认折叠展开才请求、切换会话重置、
  动作卡处理后刷新；逐条展示标题/详情/来源/
  置信/原因/状态/关联编号与时刻，无记录明示，
  截断与 note 照单展示；加载失败原样展示可
  重试，旧服务端无 getAiDecisionChain（未知
  接口）时如实提示升级服务端至 v4.9.15 并附
  服务端原话，只影响本折叠区不拖垮工作台。
  原 listAiDecisionLogs 封装保留（判定审计
  明细口径见 §15），界面改走判定链。
- 动作卡执行回收：服务端 executing 超 10 分钟
  未完成回收回 pending，aiActionCardOut 可能
  新增 recoveredCount（回收次数）与
  lastRecoveredAt（最近回收时刻）；旧服务端
  缺失时客户端按 0/null 兼容。办事动作卡区
  对曾回收的卡明示「曾因执行超时被服务端回收
  N 次（已回待确认，可重新确认或拒绝），最近
  回收：时刻」，不冒充执行成功，待确认按钮
  照常可用。
- 差距清单进展：服务端 v4.9.15 新增 1 个
  action（getAiDecisionChain）客户端已封装；
  最终剩余未封装口径不变（访客侧写入口 7 项
  只展示不封装、getLiveKitToken 未封装通话
  P2P 回退，见 §13）。2026-12-23 已对服务端
  v4.9.15 候选真实本地冒烟（health 4.9.15、
  判定链字段逐项对齐、超时回收字段实测下发、
  访客/未登录/会话不存在拒绝），status
  outcome 枚举中文与 limit=100 已对齐；
  登录只输账号密码加二步
  验证码、服务器地址内置隐藏、不套壳，微信/
  QQ/支付未配置如实标注；Windows 包本机编
  不了、真机未测。

## 21. 查订单物流只读卡（客户端 v0.32.0 候选对齐服务端 v4.9.16 候选，未推送）

- 无新 action：访客查订单/物流意图由本地规则识别，
  经 `visitorSend` 触发，服务端只经已配置且启用的
  只读工具真实查询（HTTP 仅 GET、MCP 仅查询类，
  写工具绝不调用）；客服经
  `listAiActionCards({conversationId, status: 'all'})`
  查看，`listAiDecisionLogs` / `getAiDecisionChain`
  看审计与判定时间线。未配置大模型不冒充 AI 生成，
  来源标注「本地规则识别（非 AI 生成）」。
- 动作卡新增类型 `query_order_logistics`
  （actionLabel「查订单物流」），status 新增
  `failed`（只读卡 `executed|failed`）。卡片新增
  字段：`queryStatus`
  success|failure|not_configured|missing_param|
  rate_limited|duplicate（结局中文：成功/失败/
  未配置/缺单号/限流/重复）、`toolKind`
  http|mcp|none（网页接口工具（HTTP）/MCP 工具/
  未用工具）、`toolName`（MCP 为「服务器名/工具名」，
  已脱敏）、`queryKind` order|logistics|
  order_logistics（查订单/查物流/查订单与物流）、
  `maskedOrderNo`/`maskedTrackingNo`（脱敏如
  JZ****01，原文永不下发）、`resultSummary`
  （脱敏摘要，失败为空、原因在 `failureReason`）。
  其它动作类型这些字段为空串，旧服务端缺失时
  客户端按空串兼容。
- 工作台办事动作卡区展示查订单物流卡：结局中文、
  查询类型、工具类型与名称、脱敏单号（原文不
  下发）、结果摘要/失败原因、来源标注本地规则
  识别。只读卡不给确认/拒绝按钮（已执行无需客服
  确认、失败可由访客补单号或重新发送重试），
  客户端绝不误调 `confirmAiActionCard` /
  `rejectAiActionCard`（服务端对只读卡明确报错）。
- 审计：outcome=`action_readonly`，toolStatus
  success|failure|not_used，toolName 认实际工具
  （或 query_order_logistics 时中文标注「查订单
  物流」）；判定时间线含 decision + action_card
  条目，action_readonly / query_order_logistics
  英文枚举在标题/详情中补中文标注，失败条目标红。
- 差距清单进展：服务端 v4.9.16 无新增 action
  （复用 visitorSend/listAiActionCards/
  listAiDecisionLogs/getAiDecisionChain），客户端
  已全部对齐；最终剩余未封装口径不变（访客侧写
  入口 7 项只展示不封装、getLiveKitToken 未封装
  通话 P2P 回退，见 §13）。对候选服务端 v4.9.16
  真实本地 scratch 冒烟 16/16（临时数据目录、
  JZ_TOOL_LOOPBACK_TEST=1 本地假 HTTP 工具：
  health 4.9.16、未配置/缺单号/成功/失败字段与
  客户端模型对齐、脱敏无原文、审计/判定链、
  未登录/访客拒绝、只读卡 confirm/reject 报错；
  未改候选副本、未混改冻结/候选快照、未冒充
  已推）+ 真实卡片喂客户端模型对齐 5/5；登录
  只输账号密码加二步验证码、服务器地址内置隐藏、
  不套壳，微信/QQ/支付/AI 未配置如实标注；
  Windows 包本机编不了、真机未测。

## 22. 看图片办事安全版（客户端 v0.33.0 候选对齐服务端 v4.9.17 候选，未推送）

- 无新 action：访客发图片经已配置 OCR Webhook
  识别文字（复用 ocrEnabled/ocrWebhookUrl/
  ocrWebhookToken 配置，本系统不内置 OCR 引擎），
  识别意图由本地规则提议生成办事动作卡；客服经
  `getConversation` 看图片下方识别摘要、经
  `extractImageText` 重新提取、经
  `listAiActionCards(status=all)` 处理图片识别卡、
  经 `listAiDecisionLogs` / `getAiDecisionChain`
  看识别审计与判定时间线。未配置大模型不冒充
  AI 生成，图片识别未配置如实标注请人工查看原图。
- 识别摘要下发（`getConversation` 消息字段与
  `extractImageText` 响应同口径）：`ocrSummary`
  脱敏要点（未配置/失败为如实文案，未配置含
  「未配置图片识别，请人工查看原图」）、
  `ocrSourceLabel`「OCR Webhook」|「未配置」|
  空串、`ocrHighlights` 关键字段脱敏高亮
  （如订单号 JZ****17、手机号 138****8517，
  原文不进摘要）、`ocrActionCardIds` 关联图片
  识别动作卡编号；既有 `ocrStatus`/`ocrText`/
  `ocrAt` 不变。只对管理员/接待客服/无接待人
  公共池下发，非接待客服与访客恒为空，客户端
  恒空不展示；旧服务端缺失按空字符串/空数组
  兼容，气泡退回 ocrText/ocrStatus 旧文案。
  `sendImageMessage` 的 `ocrStatus` 枚举新增
  `failed`（skipped|disabled|not_configured|
  pending|failed）。
- 工作台图片消息下方展示识别摘要：来源徽标
  「图片识别 · 来源：OCR Webhook/未配置」、脱敏
  要点、高亮胶囊、关联动作卡编号、识别原文
  （对照原图核对）；未配置如实提示人工查看原图
  不编造，失败/未配置给「重新提取」按钮复用
  `extractImageText` 入口（识别中/已完成不给，
  提取后同步刷新动作卡区与判定链，响应带
  ocrActionCardIds 时提示新生成卡编号）。
- 动作卡新增来源字段：`origin`
  visitor_message|image_ocr、`originLabel`
  「访客消息」|「图片识别」、`sourceMessageId`
  触发消息编号（图片卡即关联图片消息）；图片卡
  `sourceType="image_ocr"`、`sourceLabel=
  "图片识别（OCR Webhook 识别文字，本地规则
  提议，非 AI 生成）"`。旧服务端缺失默认
  visitor_message（sourceType=image_ocr 亦按
  图片卡认，同服务端下发口径）。工作台动作卡区
  图片卡明示「图片识别 · 关联图片消息 #编号」
  徽标；待确认卡确认/拒绝沿用现有逻辑（写动作
  确认才执行/记入、拒绝不执行/不写入），只读卡
  （查订单物流/查工单状态）不给确认/拒绝按钮，
  绝不误调 confirm/reject。
- 审计：`listAiDecisionLogs` 新增
  outcome=`image_recognition`、
  sourceType=`image_ocr`（toolName=ocr_webhook
  中文标注「图片识别 Webhook」，摘要只落脱敏值
  不落识别原文）；`getAiDecisionChain` 新增
  kind=`image_recognition`、title=「图片识别」
  条目，判定依据时间线中文展示（失败标红、
  未配置/限流标黄）。
- 差距清单进展：服务端 v4.9.17 无新增 action
  （复用 getConversation/extractImageText/
  sendImageMessage/listAiActionCards/
  listAiDecisionLogs/getAiDecisionChain），客户端
  已全部对齐；最终剩余未封装口径不变（访客侧写
  入口 7 项只展示不封装、getLiveKitToken 未封装
  通话 P2P 回退，见 §13）。对候选服务端 v4.9.17
  真实本地 scratch 冒烟 21/21（临时数据目录、
  JZ_TOOL_LOOPBACK_TEST=1 本地假 OCR Webhook +
  假只读订单工具：health 4.9.17、未配置摘要请
  人工查看原图、识别成功脱敏摘要/高亮/关联卡、
  动作卡 origin、审计与判定链、失败重新提取、
  非接待/访客恒空与权限拒绝、只读卡 confirm
  报错；未改候选副本、未混改冻结/候选快照、
  未冒充已推）+ 真实载荷喂客户端模型对齐
  10/10；登录只输账号密码加二步验证码、服务器
  地址内置隐藏、不套壳，微信/QQ/支付/AI/图片
  识别未配置如实标注；Windows 包本机编不了、
  真机未测。

## 23. 双向实时互译组（客户端 v0.34.0 候选对齐服务端 v4.9.18 候选，未推送）

- 设置新增 `settings.translationAutoReplyEnabled`
  布尔（自动互译模式，默认关闭、仅管理员开启）：
  开启后访客消息自动译成客服语言、客服回复自动
  译成访客语言。客户端设置「基础与聊天窗口」展示
  并可保存（入判脏清单、整包保存带回防覆盖；旧
  服务端未下发且未开启时不整包带该字段，管理员
  开启时照常提交）；普通客服在账号组只看只读
  状态，工作台回复区明示条「自动互译已开启，
  回复将自动译成访客语言」。翻译经管理员自备
  翻译 Webhook，无内置翻译引擎；未配置实时互译
  或语言不确定只显示/发送原文，不编造译文。
- 新 action `previewReplyTranslation({conversationId,
  text})`：回复发送前译成访客语言预览，本身不
  发送、不落消息。响应 `{status, translatedText,
  originalText, sourceLocale, targetLocale,
  localeSource, localeUncertain, autoReplyEnabled,
  message}`；status 认 ok|disabled|not_configured|
  failed|uncertain|same_locale|rate_limited，非 ok
  译文为空只能发送原文。localeSource 认 window
  访客窗口语言|text 按文本识别|uncertain 语言
  不确定。回复区「译成访客语言」弹窗对照原文/
  译文（机器翻译，可修改译文、改回发送原文、
  确认发送译文、取消不发送保留输入）；旧服务端
  无此 action 时如实提示可发原文。
- `agentSend` 可带 `translationOriginalBody`/
  `translationSourceLocale`/`translationTargetLocale`/
  `translationConfirmed`（预览确认发送译文时 body
  为译文、translationConfirmed=true；自动模式不带
  元数据由服务端自动译；不带翻译参数时请求与旧版
  一致）。响应新增 `translationStatus`/
  `translationMessage` 明示互译结局，非 ok 表示已
  按原文发送，回复区如实提示；旧服务端缺失按
  空串兼容。
- `translateMessage` 响应新增 `localeSource`
  （window|text|uncertain）、`localeUncertain`、
  `machineTranslated`，status 新增 `uncertain`
  语言不确定/`same_locale` 与目标同语言（既有
  disabled|not_configured|ok|failed 与
  translatedText/targetLocale/sourceLocale/cached/
  message 不变）；非 ok 译文为空、明示只显示原文，
  译文标注「机器翻译」与判定来源。
- 消息模型（msgOut）新增 `translationOriginalBody`/
  `translationSourceLocale`/`translationTargetLocale`/
  `machineTranslated`：machineTranslated 时 body 为
  译文、原文在 translationOriginalBody，访客与客服
  译文气泡标注「机器翻译」与源→目标语言，可切换
  查看原文/译文；旧服务端缺失按空字符串/false
  兼容，不误标。
- 判定审计/时间线新增 outcome=`translation`、
  sourceType=`translation`（判定链 kind=
  `translation`），中文标注「实时互译」；失败标红，
  未配置/语言不确定/限流标黄。
- 本轮不对真实服务端冒烟（父级整合时做），未冒充
  已联调；登录只输账号密码加二步验证码、服务器
  地址内置隐藏、不套壳，微信/QQ/支付/AI/翻译
  未配置如实标注；Windows 包本机编不了、真机未测。

## 24. AI 流程编排组（客户端 v0.35.0 候选对齐服务端 v4.9.19 候选，未推送）

- `listAiFlows` 每条新增 `nodeChain {nodes[{id,
  kind: trigger|step|handoff|end, label, detail,
  stepIndex}], edges[{from,to,label}], linear:true,
  branchSupported:false, note}`：现有流程为线性
  编号步骤无分支/跳转，节点链按真实结构呈现
  触发→编号步骤→结束、每步可转人工，note 照单
  展示；旧服务端缺失按 null 兼容、界面明示无
  节点链数据。
- 新 action `validateAiFlow({name, triggerKeywords[],
  steps[{title,body}], nodeLinks?})`（仅管理员）：
  草稿不落库、不发送，回 `{valid, issues[{code,
  severity: error|warning, message, nodeId}],
  nodeChain}`；拟议 nodeLinks 仅供断链/不可达/
  死循环/死端预检不落库。编辑器保存前先校验、
  错误拦保存并逐项展示问题；`saveAiFlow` 保存前
  跑同一校验、不过明示具体问题拒绝保存。旧服务
  端无此 action 时明示后按原规则保存。
- 新 action `dryRunAiFlow({message, channel,
  flowId?, draft?})`（仅管理员）：隔离模拟渠道
  AI 配置/转人工意图/流程命中/知识检索/动作卡
  识别，回 `{dryRun:true, label:"试运行，未发送",
  maskedMessage, channel, effective{aiMode,
  aiModeSource, handoffThreshold, thresholdSource},
  stages[{stage,label,hit,reason,detail}],
  wouldReply, wouldTransfer, handoffReason,
  matchedFlow, knowledge, actionCards[{type,
  paramSummary, basis, willExecute:false}],
  nodeChain, note}`。绝不真发消息/执行写动作/
  工具/大模型/写客户资料；大模型已配置也只给
  本地知识答案预览并明示真实回复可能改写，未
  配置明示本地规则非 AI 生成。channel 认五渠道
  枚举（网站/公众号/小程序/APP/对话链接）。
- 新 action `getChannelAiConfig`（登录客服只读）：
  回 `{global{aiMode,handoffThreshold}, items[{
  channel, enabled, aiMode, effectiveAiMode,
  aiModeSource, handoffThreshold,
  effectiveHandoffThreshold, thresholdSource}],
  canEdit}`，配置值/生效值/来源（channel 渠道
  独立配置/global 沿用全局）分开明示，canEdit
  认服务端下发（管理员 true、普通客服只读）。
  `saveChannelAiConfig({channel, aiMode,
  handoffThreshold})`（仅管理员）：aiMode 认
  inherit/always/offline/off，handoffThreshold
  0–0.9 或 null（沿用全局，须显式传 null），回
  保存后生效值与来源。设置「渠道 AI 配置」分组
  普通客服可见只读、管理员可编辑。
- `settings` 新增 `aiHandoffThreshold`（全局转
  人工阈值，默认 0.3）与 `channels[].
  aiHandoffThreshold`（null 沿用全局）；旧服务端
  缺失按 0.3/null 兼容，整包保存带回防覆盖，旧
  服务端未下发且为默认值时不整包带全局字段，
  渠道开关切换保留渠道独立配置原样带回。
- 判定审计新增 outcome=`flow_validation` 流程
  校验/`flow_dry_run` 流程试运行（未发送）/
  `channel_ai_config` 渠道 AI 配置，sourceType
  新增 `admin_config` 管理员配置（三者
  conversationId=0 单独标注不混真实会话）；
  未知 outcome/sourceType 原文兼容不冒充。
- 登录仍只输账号密码加二步验证码、服务器地址
  内置隐藏、不套壳；微信/QQ/支付/AI/翻译未配置
  如实标注；Windows 包本机编不了、真机未测。
