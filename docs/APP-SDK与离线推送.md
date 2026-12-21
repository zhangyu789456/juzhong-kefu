# APP SDK 接入与离线推送回调（v2.8.9 接口先行）

## 先说清现状（不冒充已接通）

- **原生 SDK 包尚未发布**：没有 iOS/Android 原生 SDK 可下载。本文档是
  接口先行——APP 用现有访客接口即可接入，协议稳定后原生包按同一协议封装。
- **本系统不直连 APNs / FCM / 厂商推送通道**，也不持有你的推送证书。
  离线推送走「回调到你自备的推送服务，再由它转发」：客服/AI 回复时，
  本系统向你配置的回调地址发一条签名 HTTP 回调，你的服务收到后按
  `memberId` 找到用户设备，走你自己的 APNs/FCM/厂商通道推送。
- **未启用/未配置回调地址时不发送任何回调**，设置页与
  `getAppIntegrationStatus` 如实标注 `disabled` / `not_configured`。

## 接入方式二选一

### 方式 A：WebView 嵌入（最快）

APP 内 WebView 打开客服访客窗页面，或加载一行嵌入脚本 `embed.js`
（见 README「一行嵌入 SDK」）。商品/订单上下文用 `data-context-card`
或 `jz.setContext(card)` 带入。离线推送仍走下方回调，APP 收到推送后
打开 WebView 即可看到新消息。

### 方式 B：原生界面调访客接口

全部接口走同一个入口：`POST https://客服域名/actions`，
请求体 `{"action": "动作名", "args": {...}}`，响应 `{"data": {...}}`
或 `{"error": "..."}`。APP 访客侧用到的动作：

| 动作 | 用途 | 关键参数 |
| --- | --- | --- |
| `getVisitorConfig` | 拉欢迎语/主题色/快捷问题等展示配置 | `channel: "APP"` |
| `visitorStart` | 建会话，返回 `id` 与 `visitorToken` | `visitorName`、`memberId`（你的用户 ID，推送定位靠它）、`channel: "APP"`、可选 `card`/`contextNote` 带商品订单上下文 |
| `visitorSend` | 发文本/卡片消息 | `conversationId`、`visitorToken`、`body`、可选 `clientMessageId`（重试去重）、`card` |
| `sendImageMessage` | 发图片（base64，≤5MB，JPG/PNG/WebP/GIF） | `conversationId`、`visitorToken`、`senderRole: "visitor"`、`dataBase64`、`mimeType` |
| `getConversation` | 拉消息（增量同步） | `id`、`visitorToken`、`sinceMessageId`（上次最大消息 id，0=全量最近 500 条） |
| `getVisitorToken` | 令牌续期（必须出示原令牌） | `conversationId`、`visitorToken` |

约定与注意事项：

- `visitorToken` 与会话绑定、只在建会话时返回一次，APP 须持久保存；
  丢失无法凭会话 id 补领，只能重新建会话。不要把令牌写进日志或分享链接。
- `memberId` 填你系统里的用户唯一 ID：离线推送回调靠它定位设备，
  客户字段/画像也按它聚合。未登录用户可留空，但此时推送回调的
  `memberId` 为空、你的推送服务应跳过推送。
- 前台收消息：每 3–5 秒带 `sinceMessageId` 增量拉取（响应 `sync`
  给最新游标）；切后台停止轮询，靠离线推送唤醒后补拉。
- 发送重试带同一 `clientMessageId`，服务端去重不会重复落消息。
- 访客模式读会话不下发内部备注/标签/交接摘要等客服内部字段。

- **访客会员身份签名验证（v4.4.0，默认关闭）**：管理员在
  「设置 → 基础与聊天窗口」填签名密钥并开启后，带 `memberId`
  的 `visitorStart` 必须同时带 `identityTimestamp`（unix 秒）
  与 `identitySignature`：商家服务端对
  `juzhong-identity-v1\n<memberId>\n<visitorName>\n<contact>\n<unix秒>`
  做 HMAC-SHA256 取 hex 小写，时间戳 5 分钟内有效。无签名/
  过期/篡改会被拒绝建会话（不落数据），访客可去掉 `memberId`
  匿名咨询；匿名咨询不受影响。网页嵌入可用
  `data-identity-timestamp` / `data-identity-signature`，或
  `jz.identify({id, profile:{name, contact}, signature, timestamp})`。
  **签名密钥只放商家服务端，绝不写进 APP 包或网页前端**
  （签名本身 5 分钟过期）。校验通过的会话工作台明示
  「身份已验证」；开启后未验证会话不继承会员等级。

## 离线推送回调配置

后台「设置 → 渠道 → APP 离线推送回调」：启用 + 填回调地址（公网
https）+ 建议填签名 Token，保存后点「测试回调」真实发一条
`push_test` 验证连通。Token 加密存服务端、回读不显示。

触发时机：客服消息、带来源的 AI 回答（知识库/触发器自动回复）
落库且已送达后异步回调；欢迎语、系统消息、未送达消息、演示会话
不回调。单次尝试、5 秒超时、**无重试队列**——漏推靠 APP 打开时
增量拉取兜底，通知文案不要承诺必达。

回调请求：`POST 回调地址`，JSON 体：

```json
{
  "version": 1,
  "event": "message_created",
  "eventId": "msg-12345",
  "conversationId": 678,
  "messageId": 12345,
  "sender": "agent",
  "kind": "text",
  "preview": "您好，订单已经发货了",
  "channel": "APP",
  "memberId": "user-10086",
  "visitorName": "张三",
  "createdAt": "2026-12-17T12:00:00.000Z"
}
```

- `preview` 截断 120 字（图片为 `[图片]`/`[表情]`），全文回 APP 内拉取。
- `eventId` 幂等键：同一条消息只有一个，接收方按它去重。
- 请求头：`X-Juzhong-Event`、`X-Juzhong-Timestamp`（unix 秒）；
  配了 Token 时另有 `X-Juzhong-Signature: sha256=<hex>`，
  签名 = HMAC-SHA256(Token, `"<时间戳>.<请求体原文>"`)。
  接收方必须验签并拒绝时间偏差超过 5 分钟的请求防重放。
- 回调地址须公网 https：内网/重定向目标会被拒绝（SSRF 防护），
  本地联调请用公网可达的测试地址。

验签示例（Node.js）：

```js
import { createHmac, timingSafeEqual } from "node:crypto";
function verify(token, timestamp, rawBody, signature) {
  const expected = createHmac("sha256", token)
    .update(`${timestamp}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(signature.replace(/^sha256=/, ""), "hex");
  return a.length === b.length && timingSafeEqual(a, b)
    && Math.abs(Date.now() / 1000 - Number(timestamp)) < 300;
}
```

## 后续增量（未实现，不承诺时间）

原生 SDK 包、推送重试队列、按渠道分别配置回调、客服侧 APP 推送。
在那之前，客服侧提醒仍靠工作台/桌面客户端/安卓 App 的在线通知。
