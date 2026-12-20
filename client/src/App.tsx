import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { actionFields, fileToBase64 } from "./sdk-client";
import avatar1 from "./assets/avatar-1.jpg";
import avatar2 from "./assets/avatar-2.jpg";
import avatar3 from "./assets/avatar-3.jpg";
import avatar4 from "./assets/avatar-4.jpg";
import avatar5 from "./assets/avatar-5.jpg";
import avatar6 from "./assets/avatar-6.jpg";
import avatar7 from "./assets/avatar-7.jpg";
import avatar8 from "./assets/avatar-8.jpg";
import avatar9 from "./assets/avatar-9.jpg";
import avatar10 from "./assets/avatar-10.jpg";
import avatarAi from "./assets/avatar-ai.jpg";
import visitorHero from "./assets/visitor-hero.jpg";
import emptyKnowledgeImg from "./assets/empty-knowledge.jpg";
import docsBannerImg from "./assets/docs-banner.jpg";
import settingsPhotoImg from "./assets/settings-photo.jpg";
import mascotMainImg from "./assets/mascot-main.png";
import emojiHelloImg from "./assets/emoji-hello.png";
import emojiHappyImg from "./assets/emoji-happy.png";
import emojiOkImg from "./assets/emoji-ok.png";
import emojiThanksImg from "./assets/emoji-thanks.png";
import emojiSorryImg from "./assets/emoji-sorry.png";
import emojiThinkingImg from "./assets/emoji-thinking.png";
import emojiConfusedImg from "./assets/emoji-confused.png";
import emojiCheeringImg from "./assets/emoji-cheering.png";
import emojiByeImg from "./assets/emoji-bye.png";
import emojiLoveImg from "./assets/emoji-love.png";
import emojiWorkingImg from "./assets/emoji-working.png";
import emojiGoodnightImg from "./assets/emoji-goodnight.png";
import emptyChatPng from "./assets/empty-chat.png";
import emptyTicketPng from "./assets/empty-ticket.png";
import emptyCustomerPng from "./assets/empty-customer.png";
import emptyStatsPng from "./assets/empty-stats.png";
import callBgImg from "./assets/call-bg.png";
import redpacketCoverImg from "./assets/redpacket-cover.png";
import guideAiImg from "./assets/guide-ai.png";
import guideTransferImg from "./assets/guide-transfer.png";
import { qqLogoImg, wechatLogoImg } from "./assets/brand-logos";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, IS_EMBED, type ApiResponse, storedSessionToken, saveSessionToken, clearSessionToken, storedVisitorToken, saveVisitorToken, clearVisitorToken, listConversationsSync, getConversationSync, connectSse, isSseConnected } from "./api";
import type { Actions } from "../../server/src/actions";
import { LanguageSwitch, LocaleContext, LOCALE_STORAGE_KEY, STRINGS, VISITOR_LOCALE_LABELS, VISITOR_LOCALES, VISITOR_STRINGS, VisitorLanguageSelect, normalizeLocale, normalizeVisitorLocale, pickLocalized, saveVisitorLocale, storedVisitorLocale, useLocale, type Locale, type VisitorLocale } from "./i18n";
const FIELDS = actionFields<typeof Actions>();
/* v3.2.0：全角折半角（与服务端 identityKey 同口径）——成员管理
   手机号/邮箱校验、会员等级与标签兜底判定认全角写法。登录页未动。 */
function foldFullWidth(v: string): string {
  /* v3.2.1：与服务端同口径剥零宽/BOM 等不可见字符、Unicode 空白
     归一空格（零宽连接/非连接符有正字法含义，不剥）。 */
  return v.replace(/[\u00AD\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, "")
    .replace(/[\uFF01-\uFF5E]/g,
      (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/[\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/g, " ");
}
function identityKey(v: string): string {
  return foldFullWidth(v).trim().toLowerCase();
}
/* v3.2.2：日期筛选/统计「今日」一律按查看者（浏览器）时区，与
   服务端 parseTimeFilter/stats 同口径；此前日期筛选按服务器时区，
   云主机 UTC 时与界面日期差 8 小时。取不到时回退 Asia/Shanghai。 */
function viewerTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
}

type Settings = ApiResponse<typeof api, "getSettings">["settings"];
type Conv = ApiResponse<typeof api, "listConversations">["conversations"][number];
type Msg = ApiResponse<typeof api, "getConversation">["messages"][number];
type Kb = ApiResponse<typeof api, "listKnowledge">["items"][number];
type Phrase = ApiResponse<typeof api, "listPhrases">["items"][number];
type Ticket = ApiResponse<typeof api, "listTickets">["items"][number];
type SkillGroup = ApiResponse<typeof api, "listSkillGroups">["items"][number];
type View = "workbench" | "visitor" | "visitors" | "knowledge" | "tickets" | "customers" | "stats" | "docs" | "settings" | "mine" | "login" | "account" | "funds" | "qa";
/* v2.7.5 路由历史：主页面写入地址栏 #/页面，可收藏/分享深链、刷新
   停留在当前页、浏览器前进/后退切页。只认白名单页面名，其余 hash
   （锚点/第三方回调残留）忽略回工作台；嵌入访客窗不走此路由。 */
const VIEW_KEYS: readonly View[] = ["workbench", "visitor", "visitors", "knowledge",
  "tickets", "customers", "stats", "docs", "settings", "mine", "login", "account", "funds", "qa"];
function parseViewHash(): View | null {
  const m = /^#\/([a-z]+)$/.exec(window.location.hash);
  return m && (VIEW_KEYS as readonly string[]).includes(m[1] as string)
    ? (m[1] as View) : null;
}
type VisitorItem = ApiResponse<typeof api, "listVisitors">["visitors"][number];
type ChatTransfer = ApiResponse<typeof api, "listChatTransfers">["items"][number];
type CallRecord = ApiResponse<typeof api, "listCallHistory">["items"][number];
type Transaction = ApiResponse<typeof api, "listTransactions">["items"][number];
type AfterSale = ApiResponse<typeof api, "listAfterSales">["items"][number];
type LedgerItem = ApiResponse<typeof api, "listLedger">["items"][number];
/* 小聚表情包：原创卡通形象「小聚」12 张表情真实图片，随系统发布、不外链 */
const STICKERS = [
  { key: "hello", label: "打招呼", img: emojiHelloImg },
  { key: "happy", label: "开心", img: emojiHappyImg },
  { key: "ok", label: "OK", img: emojiOkImg },
  { key: "thanks", label: "谢谢", img: emojiThanksImg },
  { key: "sorry", label: "抱歉", img: emojiSorryImg },
  { key: "thinking", label: "思考", img: emojiThinkingImg },
  { key: "confused", label: "疑惑", img: emojiConfusedImg },
  { key: "cheering", label: "加油", img: emojiCheeringImg },
  { key: "bye", label: "再见", img: emojiByeImg },
  { key: "love", label: "爱心", img: emojiLoveImg },
  { key: "working", label: "工作中", img: emojiWorkingImg },
  { key: "goodnight", label: "晚安", img: emojiGoodnightImg },
] as const;
type StickerKey = (typeof STICKERS)[number]["key"];
function stickerImg(imageUrl: string): string | null {
  if (!imageUrl.startsWith("sticker:")) return null;
  return STICKERS.find((x) => x.key === imageUrl.slice(8))?.img ?? null;
}
/* 金额精确口径（v3.2.4）：金额一律整数分存储/计算，显示按整数分
   拼字符串，不走 (cents/100).toFixed(2) 浮点；输入按十进制字符串
   精确解析成整数分，不走 Number(text)*100。此前 Number() 把
   「1e2」「0x10」当 100/16 元、极小金额（如 0.000000001）取整成
   0 分仍建 ¥0.00 转账/红包与账本、大额订单分币浮点差 1 分；
   全角数字、千分位与 ¥ 前缀（从发票/账单复制粘贴）又被误拒。
   现只认十进制写法（可带 ¥/￥ 前缀、千分位、全角数字/小数点/
   逗号，最多两位小数），科学计数/十六进制/正负号一律报格式错；
   单笔上限 ¥100 亿（整数分安全范围内，服务端同口径拦截）。 */
const MAX_AMOUNT_CENTS = 1_000_000_000_000;
function centsText(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
function yuan(cents: number): string { return `¥${centsText(cents)}`; }
function parseYuanToCents(text: string): number | null {
  const folded = text.trim()
    .replace(/[０-９．，]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/^￥\s*/, "¥").replace(/^¥\s*/, "");
  if (!/^(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(folded)) return null;
  const [intPart = "0", fracPart = ""] = folded.replace(/,/g, "").split(".");
  const cents = BigInt(intPart || "0") * 100n
    + BigInt((fracPart + "00").slice(0, 2));
  return cents > BigInt(MAX_AMOUNT_CENTS) ? null : Number(cents);
}
const AMOUNT_FORMAT_ERROR = "金额格式不正确或超过单笔上限 ¥100 亿：请填如 12.34（最多两位小数，可带 ¥ 与千分位）";
type CurrentUser = NonNullable<ApiResponse<typeof api, "getSession">["user"]>;

/* 状态徽章走令牌「浅底+深字」双通道：旧实底白字在琥珀/灰/绿底上仅 2.2-3.3:1，
   小字不达 WCAG AA 4.5:1；令牌对浅/深色均 >=5:1（见 docs/DESIGN-SYSTEM.md）。 */
const STATUS_STYLE: Record<string, { fg: string; bg: string }> = {
  bot: { fg: "var(--success)", bg: "var(--success-soft)" },
  waiting: { fg: "var(--warning)", bg: "var(--warning-soft)" },
  active: { fg: "var(--info)", bg: "var(--info-soft)" },
  closed: { fg: "var(--dim)", bg: "var(--surface2)" },
  snoozed: { fg: "var(--violet)", bg: "var(--violet-soft)" },
};
const statusStyle = (status: string): { fg: string; bg: string } =>
  STATUS_STYLE[status] ?? { fg: "var(--dim)", bg: "var(--surface2)" };
/* 商家自选主题色可为任意浅色：按钮/顶栏文字色按相对亮度自动取白或深墨，
   快捷回复字色与底色对比不足 4.5:1 时回落到可读色，避免白字压浅底看不见。 */
function hexLum(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1] ?? "0", 16);
  const v = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => c / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (v[0] ?? 0) + 0.7152 * (v[1] ?? 0) + 0.0722 * (v[2] ?? 0);
}
function contrastOf(a: string, b: string): number {
  const x = hexLum(a), y = hexLum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const onColor = (bg: string) => (contrastOf("#ffffff", bg) >= contrastOf("#16233f", bg) ? "#ffffff" : "#16233f");
const readableChip = (color: string, dark: boolean) =>
  contrastOf(color, dark ? "#1c2436" : "#ffffff") >= 4.5 ? color : dark ? "#ffffff" : "#16233f";
const CHANNELS = ["网站", "公众号", "小程序", "APP", "对话链接"] as const;
const PIE_COLORS = ["#2563eb", "#16a34a", "#b45309", "#8b5cf6", "#ec4899"];

/* QA-001：对话筛选与选中对话持久化到 localStorage，刷新后恢复，不再回到「全部」/
   按首条待接入重算。存的值先校验：筛选只认已知状态，选中只认正整数 id；
   选中对话已被删除时在工作台按详情查询结果清除（见 Workbench）。 */
const CONV_FILTER_STORAGE_KEY = "juzhong-conv-filter";
const SELECTED_CONV_STORAGE_KEY = "juzhong-selected-conv";
/* 对话列表分桶：我的 / 等待中 / 全部 / 已暂停 / 已关闭（调用 listConversations 的 bucket 参数）。
   旧版筛选值 bot/active 不再是桶，恢复时归到「全部」，不让旧存值把列表筛空。 */
const CONV_BUCKETS = ["mine", "waiting", "all", "snoozed", "closed"] as const;
type ConvBucket = (typeof CONV_BUCKETS)[number];
const CONV_FILTERS = CONV_BUCKETS;
const CHANNEL_FILTERS = ["all", "网站", "微信", "APP", "对话链接"] as const;
type ConvFilterState = { status: string; channel: string; search: string;
  awaitingOnly: boolean; sort: "recent" | "waiting_longest" };
function storedConvFilter(): ConvFilterState {
  try {
    const raw = localStorage.getItem(CONV_FILTER_STORAGE_KEY);
    if (!raw) return { status: "all", channel: "all", search: "", awaitingOnly: false, sort: "recent" };
    // 旧版存的是纯状态字符串，新版存 JSON（状态+渠道+关键词），两种都认
    if ((CONV_FILTERS as readonly string[]).includes(raw)) return { status: raw, channel: "all", search: "", awaitingOnly: false, sort: "recent" };
    const parsed = JSON.parse(raw) as Partial<ConvFilterState>;
    return {
      status: parsed.status && (CONV_FILTERS as readonly string[]).includes(parsed.status) ? parsed.status : "all",
      channel: parsed.channel && (CHANNEL_FILTERS as readonly string[]).includes(parsed.channel) ? parsed.channel : "all",
      search: typeof parsed.search === "string" ? parsed.search.slice(0, 100) : "",
      awaitingOnly: parsed.awaitingOnly === true,
      sort: parsed.sort === "waiting_longest" ? "waiting_longest" : "recent",
    };
  } catch { return { status: "all", channel: "all", search: "", awaitingOnly: false, sort: "recent" }; }
}
function persistConvFilter(state: ConvFilterState) {
  try { localStorage.setItem(CONV_FILTER_STORAGE_KEY, JSON.stringify(state)); } catch { /* 存储不可用时仅本次生效 */ }
}
/* 渠道筛选「微信」涵盖公众号与小程序两个现有渠道标记 */
function channelMatches(filterChannel: string, convChannel: string): boolean {
  if (filterChannel === "all") return true;
  if (filterChannel === "微信") return ["微信", "公众号", "小程序"].includes(convChannel);
  return convChannel === filterChannel;
}

/* 等待时长文案（v2.7.13）：待回复会话已等待多久，列表行与档案共用 */
function waitingLabel(waitingSince: string | null): string {
  if (!waitingSince) return "";
  const sec = Math.max(0, Math.floor((Date.now() - new Date(waitingSince).getTime()) / 1000));
  if (sec < 60) return "已等待不到 1 分钟";
  if (sec < 3600) return `已等待 ${Math.floor(sec / 60)} 分钟`;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return m ? `已等待 ${h} 小时 ${m} 分钟` : `已等待 ${h} 小时`;
}
function waitingTone(waitingSince: string | null): "red" | "amber" | "blue" {
  if (!waitingSince) return "blue";
  const min = (Date.now() - new Date(waitingSince).getTime()) / 60000;
  return min >= 30 ? "red" : min >= 10 ? "amber" : "blue";
}
/* 访客等待队列文案（v4.1.2）：服务端 queueAhead=前面还有几位
   访客在等待（详情轮询现算）；0=下一位，null/旧服务端无字段
   回退原「正在为您转接人工…」，不编造预计等待时长。 */
function visitorQueueLabel(
  vt: { transferring: string; queueNext: string; queueAhead: (n: number) => string },
  queueAhead: number | null | undefined,
): string {
  if (queueAhead == null) return vt.transferring;
  return queueAhead === 0 ? vt.queueNext : vt.queueAhead(queueAhead);
}
/* 关联工单进度条（v4.2.2）：访客留言/非工作时间生成的工单
   状态在访客窗（嵌入窗与访客端预览）常驻显示最近一张，
   多张时同显其余张数；只报工单号与状态（服务端 linkedTickets
   不下发标题/负责人/处理备注），状态变更另有系统消息回流
   消息流。无关联工单不渲染、不占位。 */
function LinkedTicketBanner({ vt, tickets, dark }: {
  vt: (typeof VISITOR_STRINGS)[VisitorLocale];
  tickets: { id: number; status: string }[] | undefined;
  dark?: boolean;
}) {
  if (!tickets?.length) return null;
  const statusLabel = (status: string) => status === "处理中" ? vt.ticketStatusProcessing
    : status === "已解决" ? vt.ticketStatusResolved
    : status === "已关闭" ? vt.ticketStatusClosed : vt.ticketStatusPending;
  const latest = tickets[0] as { id: number; status: string };
  return (
    <div role="status" className={`shrink-0 border-b px-4 py-2 text-xs leading-relaxed ${dark ? "border-white/10 bg-white/5 text-white/85" : "border-[var(--border)] bg-[var(--surface2)]/70 text-[var(--dim)]"}`}>
      {vt.ticketProgress(latest.id, statusLabel(latest.status))}
      {tickets.length > 1 ? ` · ${tickets.slice(1).map((x) => `#${x.id} ${statusLabel(x.status)}`).join(" · ")}` : ""}
    </div>
  );
}
/* 正在输入上报（v4.1.3，v4.1.4 修订）：草稿最近 12 秒内有
   改动时立即报一次、之后每 2.5 秒续报（服务端 6 秒过期）；
   草稿清空/发送后清空/切会话/卸载/停笔超 12 秒时上报停止。
   只报布尔不传草稿内容；失败静默（感知是增强、不能打扰
   输入）。v4.1.4 起草稿按会话保留：切回有旧草稿的会话只是
   停在那里看、并没有在输入，禁止因草稿非空就假报正在输入；
   草稿放着不动（人已离开）同样停报，不让对方干等。 */
function useTypingReport(
  conversationId: number | null, draftText: string, enabled: boolean,
  visitorToken = "",
) {
  const hasDraft = draftText.trim().length > 0;
  const lastEditRef = useRef<{ conversationId: number | null; text: string; at: number }>(
    { conversationId: null, text: "", at: 0 });
  useEffect(() => {
    const prev = lastEditRef.current;
    if (prev.conversationId === conversationId && prev.text !== draftText) {
      lastEditRef.current = { conversationId, text: draftText, at: Date.now() };
    } else if (prev.conversationId !== conversationId) {
      lastEditRef.current = { conversationId, text: draftText, at: 0 };
    }
  }, [conversationId, draftText]);
  useEffect(() => {
    if (conversationId == null || !hasDraft || !enabled) return;
    const report = (typing: boolean) => {
      void api.setTyping({ conversationId, typing, visitorToken })
        .catch(() => { /* 感知上报失败不打扰输入 */ });
    };
    let stopped = false;
    const tick = () => {
      const recentlyEdited = Date.now() - lastEditRef.current.at < 12000;
      if (recentlyEdited) { stopped = false; report(true); }
      else if (!stopped) { stopped = true; report(false); }
    };
    tick();
    const timer = setInterval(tick, 2500);
    return () => { clearInterval(timer); report(false); };
  }, [conversationId, hasDraft, enabled, visitorToken]);
}
/* 双向已读回执上报（v4.1.9）：会话打开且页面在前台时，把
   己方已读水位推进到最新消息（服务端钳制/只进不退、接待人
   口径复核）；按会话+最新消息 id 去重，不随轮询重复上报，
   页面切回前台时补报。失败静默（回执是增强、不打扰聊天）。
   访客带本对话令牌上报，客服不带令牌走登录会话。 */
function useMarkConversationRead(
  conversationId: number | null, lastMessageId: number, enabled: boolean,
  visitorToken = "",
) {
  const reportedRef = useRef("");
  useEffect(() => {
    if (conversationId == null || !enabled || lastMessageId <= 0) return;
    const report = () => {
      if (document.visibilityState !== "visible") return;
      const key = `${conversationId}:${lastMessageId}:${visitorToken ? "v" : "a"}`;
      if (reportedRef.current === key) return;
      reportedRef.current = key;
      void api.markConversationRead({
        conversationId, upToMessageId: lastMessageId, visitorToken,
      }).catch(() => { reportedRef.current = ""; });
    };
    report();
    document.addEventListener("visibilitychange", report);
    return () => document.removeEventListener("visibilitychange", report);
  }, [conversationId, lastMessageId, enabled, visitorToken]);
}
/* v4.1.4：客服回复草稿的本页内存仓——工作台切到工单/知识
   页会卸载重挂载，草稿放组件 state 会丢，故存模块级内存按
   客服身份归属；不落 localStorage、不上传服务端，刷新即清，
   换账号登录时 owner 对不上、看不到上一位客服的草稿。 */
let agentDraftStore: { owner: string; drafts: Record<number, string> } =
  { owner: "", drafts: {} };
/* 分配原因机器口径 -> 中文标签（v2.7.13 分配详情） */
const ASSIGN_REASON_LABEL: Record<string, string> = {
  round_robin: "轮流分配", priority: "优先分配", returning_customer: "回头客优先",
  self_accept: "主动接入", transfer: "转交", manual_assign: "手动指派",
  macro: "宏指派", trigger: "触发器指派", takeover: "抢接",
  transfer_accept: "转接接手", transfer_reject: "转接回落",
};

/* 系统通知中心（v2.8.5）：真实来源只有服务端——抢接/占用释放/
   @提醒（agent_notifications）+ 管理员发布与账号/授权/AI 额度
   状态派生（system_notices），已读记服务端跨设备。不再放前端
   写死的示例通知冒充系统通知；本地只留旧版清理。 */
type SysNotification = { id: string; title: string; body: string; at: string; important: boolean; read: boolean };
function storedNotifications(): SysNotification[] {
  try { localStorage.removeItem("juzhong-notifications-v1"); } catch { /* 忽略 */ }
  return [];
}
function persistNotifications(_list: SysNotification[]) { /* 已读走服务端，本地不存 */ }
function storedSelectedConv(): number | null {
  try {
    const v = Number(localStorage.getItem(SELECTED_CONV_STORAGE_KEY));
    return Number.isInteger(v) && v > 0 ? v : null;
  } catch { return null; }
}
function persistSelectedConv(id: number | null) {
  try {
    if (id == null) localStorage.removeItem(SELECTED_CONV_STORAGE_KEY);
    else localStorage.setItem(SELECTED_CONV_STORAGE_KEY, String(id));
  } catch { /* 存储不可用时仅本次生效 */ }
}
/* 实时访客监控的访客标识：浏览器端生成一次、localStorage 持久化（同一
   浏览器多标签页共享），心跳与邀请回应都凭它认访客。注意与通话鉴权用的
   juzhong-visitor-token（每对话签发、随对话创建/清除）不是同一个东西。 */
const VISITOR_ID_STORAGE_KEY = "juzhong-visitor-id";
function storedVisitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_ID_STORAGE_KEY);
    if (existing) return existing;
    const id = typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `v-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(VISITOR_ID_STORAGE_KEY, id);
    return id;
  } catch { return `v-${Date.now()}-${Math.random().toString(36).slice(2)}`; }
}
/* 心跳签名（v2.8.2）：首次心跳服务端签发令牌，存 localStorage 与
   访客标识配对，之后心跳/邀请回应/监控关联都出示；服务端拒绝
   （令牌失效/标识被他人占用）时换新标识+清令牌，下次心跳重新签发。 */
const HEARTBEAT_TOKEN_STORAGE_KEY = "juzhong-heartbeat-token";
function storedHeartbeatToken(): string {
  try { return localStorage.getItem(HEARTBEAT_TOKEN_STORAGE_KEY) ?? ""; }
  catch { return ""; }
}
function saveHeartbeatToken(token: string) {
  try {
    if (token) localStorage.setItem(HEARTBEAT_TOKEN_STORAGE_KEY, token);
  } catch { /* 存储不可用时下次心跳重新签发 */ }
}
function resetVisitorIdentity(): string {
  const id = typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `v-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    localStorage.setItem(VISITOR_ID_STORAGE_KEY, id);
    localStorage.removeItem(HEARTBEAT_TOKEN_STORAGE_KEY);
  } catch { /* 忽略 */ }
  return id;
}
/* 访客设备与浏览器：只按 UA 粗分桌面/手机与常见浏览器名，不采集更多信息 */
function detectVisitorDevice(): { device: "desktop" | "mobile"; browser: string } {
  const ua = navigator.userAgent;
  const mobile = /Mobi|Android|iPhone|iPad|iPod/i.test(ua);
  let browser = "其他浏览器";
  if (/Edg\//.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/.test(ua)) browser = "Opera";
  else if (/Chrome\//.test(ua)) browser = "Chrome";
  else if (/Firefox\//.test(ua)) browser = "Firefox";
  else if (/Safari\//.test(ua)) browser = "Safari";
  return { device: mobile ? "mobile" : "desktop", browser };
}

/* 消息轮询自适应：当前对话可见时 3 秒轮询；页面切到后台（visibilityState
   为 hidden）或对话不可见（不在工作台 / 访客聊天窗关闭）时放宽到 12 秒；
   切回可见时立即拉取一次，之后恢复 3 秒。后台仍要轮询，所以消息查询需
   refetchIntervalInBackground: true（默认后台会暂停，达不到 12 秒一拉）。
   工单与数据页保持原 10 秒轮询，不走这里。 */
const MESSAGE_POLL_VISIBLE_MS = 3000;
const MESSAGE_POLL_BACKGROUND_MS = 12000;
function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onChange);
    onChange();
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}
function messagePollInterval(pageVisible: boolean, conversationVisible: boolean): number {
  // v1.8.0：SSE 已连接时变更由通知驱动立即刷新，轮询放宽为兜底（15s/30s）
  if (isSseConnected()) return pageVisible && conversationVisible ? 15000 : 30000;
  return pageVisible && conversationVisible ? MESSAGE_POLL_VISIBLE_MS : MESSAGE_POLL_BACKGROUND_MS;
}
/* 从不可见切回可见时立即拉取一次（查询库默认切回不自动拉取）。
   首次挂载不额外拉取，避免与首屏请求重复；回调里再挡正在进行的请求。 */
function useRefetchOnVisible(visible: boolean, refetch: () => void) {
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;
  const wasVisibleRef = useRef(visible);
  useEffect(() => {
    const wasVisible = wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (visible && !wasVisible) refetchRef.current();
  }, [visible]);
}

function fmtTime(iso: string, locale: Locale = "zh-CN") {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString(locale, { month: "numeric", day: "numeric" }) + " " + d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}
/* 真实人像照片头像（正版图库照片，字节已存入本项目 assets）：
   不同人按姓名固定分配不同照片，AI 用固定戴耳机客服照片；
   上传更换的头像优先（settings.avatarUrls），加载失败回落字母头像，不出破图。
   点击任意头像打开头像操作（上传更换 / 删除恢复默认）。 */
const AVATAR_PHOTOS = [avatar1, avatar2, avatar3, avatar4, avatar5, avatar6, avatar7, avatar8, avatar9, avatar10];
/* canEdit 仅管理端为 true：嵌入访客窗不在 Provider 内，头像只是展示，
   不能做成可聚焦的「点击更换」按钮误导访客（键盘还会多一个无用停靠点）。 */
const AvatarContext = createContext<{
  urls: Record<string, string>; openEditor: (name: string) => void; canEdit?: boolean;
}>({
  urls: {}, openEditor: () => {}, canEdit: false,
});
function defaultAvatarPhoto(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_PHOTOS[hash % AVATAR_PHOTOS.length] as string;
}
function Avatar({ name, size = 36, className = "", kind, interactive }: {
  name: string; size?: number; className?: string; kind?: "ai";
  /* interactive=false：纯展示（嵌在列表按钮内时避免嵌套交互/抢键盘焦点） */
  interactive?: boolean;
}) {
  const { t } = useLocale();
  const { urls, openEditor, canEdit } = useContext(AvatarContext);
  const editable = interactive ?? canEdit ?? false;
  const [failedSrc, setFailedSrc] = useState("");
  const src = urls[name] ?? (kind === "ai" ? avatarAi : defaultAvatarPhoto(name));
  const hues = [210, 150, 30, 270, 340, 180];
  const hue = hues[(name.charCodeAt(0) || 0) % hues.length] ?? 210;
  const open = (e: { stopPropagation: () => void; preventDefault: () => void }) => {
    e.stopPropagation(); e.preventDefault(); openEditor(name);
  };
  return (
    <span role={editable ? "button" : undefined} tabIndex={editable ? 0 : undefined}
      title={editable ? `更换${name}的头像` : undefined}
      aria-label={editable ? `${name}的头像，点击更换或删除` : undefined}
      onClick={editable ? open : undefined}
      onKeyDown={editable
        ? (e) => { if ((e.key === "Enter" && !e.nativeEvent.isComposing) || e.key === " ") open(e); }
        : undefined}
      className={`relative inline-flex shrink-0 overflow-hidden rounded-full ${editable ? "cursor-pointer" : ""} ${className}`}
      style={{ width: size, height: size }}>
      {failedSrc === src ? (
        <span aria-hidden className="flex h-full w-full items-center justify-center font-semibold text-white"
          /* 明度 32%：各色相白字对比度均 ≥4.5:1（45% 时青/绿仅约 2.4-2.6:1） */
          style={{ background: `hsl(${hue} 60% 32%)`, fontSize: size * 0.42 }}>
          {name.slice(0, 1) || t.visitor.slice(0, 1)}
        </span>
      ) : (
        <img src={src} alt={editable ? `${name}的头像` : ""} width={size} height={size}
          className="h-full w-full object-cover" loading="lazy"
          onError={() => setFailedSrc(src)} />
      )}
    </span>
  );
}
/* 会员标识徽标：等级>普通或带会员标识时显示，颜色随等级区分 */
const MEMBER_BADGE_CLS = [
  "bg-gray-500/15 text-gray-600 dark:text-gray-300",
  "bg-slate-400/25 text-slate-700 dark:text-slate-200",
  "bg-amber-400/25 text-amber-800 dark:text-amber-200",
  "bg-violet-500/20 text-violet-700 dark:text-violet-300",
];
/* v3.1.6：会员等级按访客名大小写不敏感读（与服务端同口径，
   存量等级键可能是任一写法，同名异写法取较高等级） */
function memberLevelOf(settings: Settings, name: string): number {
  const want = identityKey(name);
  let level = 0;
  for (const [k, v] of Object.entries(settings.memberLevels)) {
    if (identityKey(k) === want) level = Math.max(level, v);
  }
  return level;
}
function MemberBadge({ settings, name, memberId, level: levelProp }: {
  settings: Settings; name: string; memberId?: string; level?: number;
}) {
  /* v3.8.6：等级认服务端随行下发的 memberLevel——普通客服的
     settings.memberLevels 被脱敏为空表，按表算永远是「普通」，
     金卡徽标消失/误标普通。未传 level 时回落旧口径（管理员）。 */
  const level = levelProp ?? memberLevelOf(settings, name);
  if (level === 0 && !memberId) return null;
  const label = settings.memberLevelNames[level] ?? "普通";
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${MEMBER_BADGE_CLS[level]}`}
      title={memberId ? `会员标识 ${memberId}` : undefined}>
      会员·{label}{memberId ? <span className="font-normal opacity-80">{memberId}</span> : null}
    </span>
  );
}
/* 内置短提示音（WebAudio 合成，无外部音频文件）：新访客/新消息横幅触发时响一声。
   浏览器自动播放限制：用户先在页面上点过一次后才能出声，未交互时静默跳过。 */
let reminderAudioCtx: AudioContext | null = null;
function playReminderSound() {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    reminderAudioCtx ??= new Ctor();
    const ctx = reminderAudioCtx;
    if (ctx.state === "suspended") void ctx.resume();
    const now = ctx.currentTime;
    [880, 1318].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = now + i * 0.14;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.25);
    });
  } catch { /* 出声失败不影响横幅提醒 */ }
}
/* 线条图标（自绘通用形状，手机底栏/菜单用） */
const ICON_PATHS: Record<string, ReactNode> = {
  chat: <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5Z" />,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 15.4c1.6.7 2.7 2.2 3.1 4.6" /></>,
  ticket: <><path d="M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6Z" /><path d="M13 5v2M13 11v2M13 17v2" /></>,
  book: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 0 4 5.5v14Z" /><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c.9-3.8 4-6 8-6s7.1 2.2 8 6" /></>,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  gear: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" /></>,
  code: <path d="m8 8-4 4 4 4M16 8l4 4-4 4" />,
  window: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M6.5 6.5h.01M9.5 6.5h.01" /></>,
  chevron: <path d="m9 5 7 7-7 7" />,
  bolt: <path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2Z" />,
  smile: <><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5c.8 1.2 2 1.8 3.5 1.8s2.7-.6 3.5-1.8M9 9.5h.01M15 9.5h.01" /></>,
  image: <><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="10" r="1.6" /><path d="m5 19 5-5 3 3 3-3 3 3" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  phone: <path d="M5 4h4l1.5 4.5L8 10a12 12 0 0 0 6 6l1.5-2.5L20 15v4a2 2 0 0 1-2.2 2A17 17 0 0 1 3 6.2 2 2 0 0 1 5 4Z" />,
  video: <><rect x="3" y="6" width="12" height="12" rx="2" /><path d="m15 10.5 6-3.5v10l-6-3.5" /></>,
  swap: <path d="M7 4 3.5 7.5 7 11M3.5 7.5H17M17 13l3.5 3.5L17 20M20.5 16.5H7" />,
  envelope: <><rect x="5" y="3" width="14" height="18" rx="2" /><circle cx="12" cy="9" r="2.4" /><path d="M9.5 15.5h5" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>,
  micOff: <><path d="m4 4 16 16M9 9v2a3 3 0 0 0 5.2 2M15 5.5A3 3 0 0 1 15 8v3M5.5 11a6.5 6.5 0 0 0 10.4 5.2M12 17.5V21" /></>,
  camOff: <><path d="m4 4 16 16M10 6h5a2 2 0 0 1 2 2v1.5l4-2.5v9.5M3 8.5V16a2 2 0 0 0 2 2h9" /></>,
  switchCam: <path d="M20 8A8 8 0 0 0 5.6 6M4 16a8 8 0 0 0 14.4 2M20 3v5h-5M4 21v-5h5" />,
  wallet: <><rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M3 10h18M16.5 15h.01" /></>,
  shield: <><path d="M12 3 5 5.5v5c0 4.5 3 8 7 9.5 4-1.5 7-5 7-9.5v-5L12 3Z" /><path d="m9 11.5 2.2 2.2L15.5 9.5" /></>,
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></>,
  /* 文件消息（v4.1.8）：文档+折角，自绘通用形状 */
  file: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" /><path d="M14 3v5h5" /></>,
};
function Icon({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      {ICON_PATHS[name]}
    </svg>
  );
}
/* 手机端输入框统一 16px（max-md:text-base），防 iOS 聚焦自动放大；桌面端保持 text-sm */
const inputCls = "w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm max-md:text-base text-[var(--text)] outline-none transition-colors placeholder:text-[var(--faint)] hover:border-[var(--border-strong)] focus:border-[var(--accent)]";
/* iOS 键盘避让：聊天容器保持 100dvh，监听 visualViewport 算键盘高度，
   输入框聚焦时把输入区（含快捷回复 chips）垫到键盘上方并滚动可见；键盘收起/失焦后 inset 归零、布局恢复。
   Android 靠 viewport 的 interactive-widget=resizes-content 收缩布局，此时 inset≈0 不重复垫高；桌面端不生效。 */
function useKeyboardInset() {
  const ref = useRef<HTMLDivElement>(null);
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let raf = 0;
    let lastInset = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = ref.current;
        const active = document.activeElement;
        const isTextField = active instanceof HTMLTextAreaElement || active instanceof HTMLSelectElement
          || (active instanceof HTMLInputElement && !["checkbox", "radio", "color", "button", "submit"].includes(active.type));
        if (!el || !isTextField || !el.contains(active) || !window.matchMedia("(max-width: 767px)").matches) {
          lastInset = 0;
          setInset(0);
          return;
        }
        const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
        const next = kb > 40 ? kb : 0;
        setInset(next);
        if (next > 0 && Math.abs(next - lastInset) > 8) {
          el.scrollIntoView({ block: "end", behavior: "smooth" });
        }
        lastInset = next;
      });
    };
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, []);
  return { ref, inset };
}
const btnCls = "rounded-[var(--radius-sm)] bg-[var(--accent-bg)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] shadow-[var(--shadow-sm)] hover:bg-[var(--accent-bg-hover)] active:bg-[var(--accent-bg-active)] disabled:opacity-50 disabled:shadow-none";
const ghostCls = "rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-hover)] disabled:opacity-50";
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="mb-1 block text-xs font-medium text-[var(--dim)]">{label}</span>{children}</label>;
}
function Empty({ text, action, image, imageAlt }: { text: string; action?: ReactNode; image?: string; imageAlt?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center text-sm text-[var(--dim)]">
      {image && <img src={image} alt={imageAlt ?? ""} className="h-40 w-full max-w-sm rounded-[var(--radius-lg)] bg-[var(--surface)] object-contain" loading="lazy" />}
      <p>{text}</p>{action}
    </div>
  );
}
/* 统一加载骨架：列表/卡片加载时占位，避免纯文字闪烁与布局跳动 */
function SkeletonRows({ rows = 4, label = "正在加载…" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-2.5 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} aria-hidden className="flex items-center gap-3">
          <span className="skeleton h-10 w-10 shrink-0 rounded-full" />
          <span className="min-w-0 flex-1 space-y-1.5">
            <span className="skeleton block h-3.5 w-2/5 rounded" />
            <span className="skeleton block h-3 w-4/5 rounded" />
          </span>
        </div>
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}
/* 统一错误态：说明 + 重试按钮，各页面不再各写一句灰字 */
function ErrorState({ text, onRetry, compact }: { text: string; onRetry?: () => void; compact?: boolean }) {
  return (
    <div role="alert" className={`flex flex-col items-center gap-3 px-6 text-center ${compact ? "py-4" : "py-10"}`}>
      <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--danger)]/10 text-lg font-bold text-[var(--danger)]">!</span>
      <p className="text-sm text-[var(--dim)]">{text}</p>
      {onRetry && <button className={ghostCls} onClick={onRetry}>重试</button>}
    </div>
  );
}
/* 引用回复的输入区提示条：显示被引用内容，可取消 */
type QuoteTarget = { id: number; body: string; senderName: string };
function QuoteBar({ quote, onCancel }: { quote: QuoteTarget; onCancel: () => void }) {
  return (
    <div className="mb-2 flex items-start gap-2 rounded-lg border-l-[3px] border-[var(--accent)] bg-[var(--surface2)] px-3 py-2 text-[13px]">
      <span className="min-w-0 flex-1">
        <span className="font-medium text-[var(--dim)]">引用 {quote.senderName}：</span>
        <span className="break-words">{quote.body}</span>
      </span>
      <button aria-label="取消引用" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base leading-none text-[var(--dim)]" onClick={onCancel}>×</button>
    </div>
  );
}
/* 两步确认删除，避免误删（iframe 里不能用 confirm） */
function ConfirmDelete({ label, onConfirm }: { label?: string; onConfirm: () => void }) {
  const { t } = useLocale();
  const text = label ?? t.delete;
  const [arming, setArming] = useState(false);
  useEffect(() => { if (!arming) return; const t = setTimeout(() => setArming(false), 3000); return () => clearTimeout(t); }, [arming]);
  return arming
    ? <button className="rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white" onClick={onConfirm}>{t.confirmDelete(text)}</button>
    : <button className={ghostCls} onClick={() => setArming(true)}>{text}</button>;
}
function StarterButton({ toast, invalidate, className, label }: { toast: (t: string) => void; invalidate: () => void; className?: string; label?: string }) {
  const { t } = useLocale();
  const load = useMutation({
    mutationFn: () => api.loadStarter({}),
    onSuccess: (r) => {
      toast(r.knowledgeAdded + r.phrasesAdded > 0
        ? t.starterLoaded(r.knowledgeAdded, r.phrasesAdded)
        : t.starterExists);
      invalidate();
    },
    onError: () => toast(t.loadFailRetry),
  });
  return <button className={className ?? btnCls} disabled={load.isPending} onClick={() => load.mutate()}>
    {load.isPending ? t.loadingStarter : label ?? t.loadStarter}</button>;
}

/* 快捷话术范围：团队话术全员可见，个人话术仅本人可见（服务端已过滤，这里只做筛选展示） */
type PhraseScope = Phrase["scope"];
type PhraseScopeFilter = "all" | PhraseScope;
const PHRASE_SCOPE_LABEL: Record<PhraseScope, string> = { team: "团队话术", personal: "个人话术" };
function filterPhrasesByScope(items: Phrase[], filter: PhraseScopeFilter): Phrase[] {
  return filter === "all" ? items : items.filter((p) => p.scope === filter);
}
/* v4.1.5 话术变量：插入草稿时按当前会话替换 {访客}/{访客名}
   {客服}/{客服名} {渠道} {对话号}（与宏回复/触发器自动回复
   服务端同口径）；未知占位如 {订单号} 留在草稿里由客服
   手填、发送前看得见，禁止原样把已知变量字面填进输入框。 */
function fillPhraseVars(body: string, conv: { id: number; visitorName: string; channel: string }, agentName: string): string {
  const map: Record<string, string> = {
    "访客": conv.visitorName, "访客名": conv.visitorName,
    "客服": agentName, "客服名": agentName,
    "渠道": conv.channel, "对话号": String(conv.id),
  };
  return body.replace(/\{([\p{L}\p{N}_]{1,20})\}/gu,
    (whole, name: string) => name in map ? (map[name] ?? whole) : whole);
}
const TEMPLATE_VAR_HINT = "可用变量 {访客} {客服} {渠道} {对话号}，插入/发送时按当前会话自动替换";

/* 话术拼音首字母检索（v2.8.4，原创）：用浏览器自带中文拼音排序
   （Intl.Collator zh-u-co-pinyin）把每个汉字与各首字母的界字比较，
   推导首字母串（如「退款」→ tk），不引入拼音词库；多音字按默认
   读音。环境不支持拼音排序时退化为纯中文/原文检索。 */
const PINYIN_BOUNDS: [string, string][] = [
  ["a", "啊"], ["b", "八"], ["c", "擦"], ["d", "大"], ["e", "额"],
  ["f", "发"], ["g", "嘎"], ["h", "哈"], ["j", "鸡"], ["k", "卡"],
  ["l", "拉"], ["m", "妈"], ["n", "那"], ["o", "哦"], ["p", "趴"],
  ["q", "七"], ["r", "然"], ["s", "三"], ["t", "他"], ["w", "挖"],
  ["x", "西"], ["y", "压"], ["z", "杂"],
];
let pinyinCollator: Intl.Collator | null | undefined;
const pinyinInitialCache = new Map<string, string>();
function pinyinInitial(ch: string): string {
  const hit = pinyinInitialCache.get(ch);
  if (hit !== undefined) return hit;
  if (pinyinCollator === undefined) {
    try {
      const c = new Intl.Collator("zh-u-co-pinyin");
      // 不支持拼音排序的环境会把汉字按码点排，界字比较结果不可信，先自检
      pinyinCollator = c.compare("退", "他") >= 0 && c.compare("退", "挖") < 0 ? c : null;
    } catch { pinyinCollator = null; }
  }
  let initial = "";
  if (pinyinCollator && /[\u4e00-\u9fff]/.test(ch)) {
    initial = "a";
    for (const [letter, bound] of PINYIN_BOUNDS) {
      if (pinyinCollator.compare(ch, bound) >= 0) initial = letter;
    }
  } else if (/[a-z0-9]/i.test(ch)) {
    initial = ch.toLowerCase();
  }
  pinyinInitialCache.set(ch, initial);
  return initial;
}
function pinyinInitials(text: string): string {
  return [...text].map(pinyinInitial).join("");
}
/* 话术检索：中文/原文子串，或纯字母数字时按拼音首字母串匹配
   （标题+分类优先，正文首字母也算）。 */
function phraseMatchesQuery(phrase: Phrase, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = `${phrase.title} ${phrase.category} ${phrase.body}`.toLowerCase();
  if (hay.includes(q)) return true;
  if (!/^[a-z0-9]+$/.test(q)) return false;
  return pinyinInitials(`${phrase.title}${phrase.category}`).includes(q)
    || pinyinInitials(phrase.body).includes(q);
}
/* v3.1.0：配置列表（宏/触发器/流程/技能组/抽检规则）服务端全量
   返回，本地关键词匹配即可全量定位；trim+大小写不敏感同其它搜索。 */
function configSearchHit(query: string, ...fields: (string | string[])[]): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.flat().some((f) => f.toLowerCase().includes(q));
}
function filterPhrases(items: Phrase[], scope: PhraseScopeFilter, query: string): Phrase[] {
  return filterPhrasesByScope(items, scope).filter((p) => phraseMatchesQuery(p, query));
}
/* 话术批量导入解析（v2.8.4，v3.2.3 往返一致性）：支持
   「标题|分类|内容」「标题|内容」逐行格式与导出 CSV（标题,分类,
   范围,内容 / 标题,分类,内容，范围列忽略、按导入时所选范围）。
   带表头的 CSV 必须按 CSV 记录解析而非逐行拆——此前先按行拆再按
   |/制表拆，导出的话术只要内容含换行就被拆成两条假话术、含 |
   或制表符就错位截断，csvCell 防公式注入加的单引号前缀导回时
   还留在标题/内容里（去重认不出、变成带撇号的重复话术），且
   解析封顶 200 条静默丢弃其余（导出上限 2000 条）。现 CSV 模式
   全文记录级解析（引号内换行/逗号/|/制表/双引号原样保留）、
   还原防注入单引号，解析不再封顶，超 200 条由导入分批提交。 */
function parsePhraseImport(text: string): { title: string; category: string; body: string }[] {
  const src = text.replace(/^\uFEFF/, "");
  /* 导出 CSV 的逆操作：csvCell 对以 = + - @（可带前导空白）或
     制表/回车开头的单元格加单引号防公式注入，导回时剥掉这一枚，
     否则同一话术导回变成带撇号的新话术、去重失效。仅 CSV 模式
     还原，逐行手写格式里撇号是原文照留。 */
  const unescapeCsvCell = (v: string): string =>
    /^'(?='*[\s\uFEFF]*[=+\-@])/.test(v) || /^'(?='*[\t\r])/.test(v)
      ? v.slice(1) : v;
  const toItem = (cells: string[], fromCsv: boolean, joiner = ",") => {
    let row = cells;
    if (row.length >= 4
      && ["团队话术", "个人话术"].includes((row[2] ?? "").trim())) {
      row = [row[0] as string, row[1] as string, row.slice(3).join(",")];
    }
    const clean = (v: string) => (fromCsv ? unescapeCsvCell(v) : v).trim();
    const title = clean(row[0] ?? "").slice(0, 80);
    const body = clean(row.length >= 3
      ? row.slice(2).join(joiner) : row[1] ?? "").slice(0, 2000);
    const category = clean(row.length >= 3 ? row[1] ?? "" : "")
      .slice(0, 40) || "通用";
    return title && body ? { title, category, body } : null;
  };
  const out: { title: string; category: string; body: string }[] = [];
  if (/^\s*(?:"标题"|标题|"title"|title)\s*,/i.test(src)) {
    /* CSV 记录级解析：引号字段内的换行/逗号/|/制表都是内容，
       双写引号还原为一枚；记录分隔只认引号外的 CRLF/LF/CR。 */
    const records: string[][] = [];
    let record: string[] = [], field = "", inQuote = false, quoted = false;
    const endField = () => { record.push(field); field = ""; quoted = false; };
    const endRecord = () => { endField(); records.push(record); record = []; };
    for (let i = 0; i < src.length; i++) {
      const ch = src[i] as string;
      if (inQuote) {
        if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
        else if (ch === '"') inQuote = false;
        else field += ch;
      } else if (ch === '"' && field === "" && !quoted) {
        inQuote = true; quoted = true;
      } else if (ch === ",") endField();
      else if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && src[i + 1] === "\n") i++;
        endRecord();
      } else field += ch;
    }
    if (field !== "" || record.length) endRecord();
    for (const cells of records) {
      const head = (cells[0] ?? "").trim();
      if (!cells.some((c) => c.trim())
        || head === "标题" || head.toLowerCase() === "title") continue;
      const item = toItem(cells, true);
      if (item) out.push(item);
    }
    return out;
  }
  const splitCsv = (line: string): string[] => {
    const cells: string[] = [];
    let cur = "", inQuote = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i] as string;
      if (inQuote) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQuote = false;
        else cur += ch;
      } else if (ch === '"') inQuote = true;
      else if (ch === ",") { cells.push(cur); cur = ""; }
      else cur += ch;
    }
    cells.push(cur);
    return cells;
  };
  for (const rawLine of src.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const joiner = line.includes("|") ? "|"
      : line.includes("\t") ? "\t" : ",";
    const cells = joiner === "," ? splitCsv(line) : line.split(joiner);
    if ((cells[0] ?? "").trim() === "标题"
      || (cells[0] ?? "").trim().toLowerCase() === "title") continue;
    const item = toItem(cells, false, joiner);
    if (item) out.push(item);
  }
  return out;
}
function downloadCsvFile(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
function PhraseScopeTabs({ value, onChange, items, ariaLabel, large = false }: {
  value: PhraseScopeFilter; onChange: (v: PhraseScopeFilter) => void; items: Phrase[]; ariaLabel: string;
  /* large：手机端触摸目标，pills 高度至少 44px；桌面端保持原尺寸 */
  large?: boolean;
}) {
  const { t } = useLocale();
  const tabs: [PhraseScopeFilter, string][] = [
    ["all", t.phraseAll(items.length)],
    ["team", t.phraseTeam(items.filter((p) => p.scope === "team").length)],
    ["personal", t.phrasePersonal(items.filter((p) => p.scope === "personal").length)],
  ];
  return (
    <div className="flex gap-1.5" role="tablist" aria-label={ariaLabel}>
      {tabs.map(([k, label]) => (
        <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={`rounded-full text-xs ${large ? "min-h-11 px-3.5 py-2" : "px-2.5 py-1"} ${value === k ? "bg-[var(--accent-bg)] font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
          {label}
        </button>
      ))}
    </div>
  );
}
function PhraseScopeBadge({ phrase }: { phrase: Phrase }) {
  const { t } = useLocale();
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${phrase.scope === "personal" ? "bg-[var(--accent)]/10 font-medium text-[var(--accent)]" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
      {phrase.scope === "personal" ? t.phrasePersonalBadge(phrase.owner) : t.phraseTeamBadge}
    </span>
  );
}

/* 演示标记徽标：演示对话/工单与模板问答/话术统一打标 */
function DemoBadge({ template = false }: { template?: boolean }) {
  const { t } = useLocale();
  return <span className="shrink-0 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-xs font-medium text-[var(--warning)]">{template ? t.template : t.demo}</span>;
}

/* 状态胶囊标签：颜色 + 文字双通道（语义色令牌见 theme.css），小号圆角胶囊全站统一 */
type PillTone = "green" | "amber" | "red" | "blue" | "violet" | "gray";
const PILL_TONE_VAR: Record<PillTone, string> = {
  green: "var(--success)", amber: "var(--warning)", red: "var(--danger)",
  blue: "var(--info)", violet: "var(--violet)", gray: "var(--dim)",
};
function Pill({ tone, children, title }: { tone: PillTone; children: ReactNode; title?: string }) {
  const color = PILL_TONE_VAR[tone];
  return (
    <span title={title} className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
      style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: color, color: onColor(color) }} />
      {children}
    </span>
  );
}
/* 标签字符串（逗号/顿号/空格分隔）拆成数组，与服务端 tag 筛选同一口径 */
function splitTags(tags: string): string[] {
  return tags.split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean);
}
/* 工单 SLA 状态：正常（绿）/ 临期（琥珀，24 小时内到期）/ 逾期（红），服务端计算 */
const SLA_META: Record<Ticket["sla"], { label: string; tone: PillTone }> = {
  normal: { label: "SLA 正常", tone: "green" },
  soon: { label: "SLA 临期", tone: "amber" },
  overdue: { label: "SLA 逾期", tone: "red" },
};
function SlaPill({ ticket }: { ticket: Ticket }) {
  const meta = SLA_META[ticket.sla];
  return <Pill tone={meta.tone}>{meta.label}</Pill>;
}
/* 工单当前最紧的到期时间：未首次响应先看首次响应到期，之后看解决到期 */
function ticketSlaDue(ticket: Ticket): { label: string; at: string } | null {
  /* v3.3.3：已解决/已关闭显示首次解决时刻（SLA 按时判定认它，
     解决后加备注/关单不翻逾期），不再只剩「解决到期」看不出
     到底何时解决的。存量无解决时刻退回解决到期展示。 */
  if ((ticket.status === "已解决" || ticket.status === "已关闭")
    && ticket.slaResolvedAt) {
    return { label: "解决于", at: ticket.slaResolvedAt };
  }
  if (!ticket.slaFirstResponseAt && ticket.slaFirstResponseDueAt) {
    return { label: "首次响应到期", at: ticket.slaFirstResponseDueAt };
  }
  if (ticket.slaResolveDueAt) return { label: "解决到期", at: ticket.slaResolveDueAt };
  if (ticket.slaFirstResponseDueAt) return { label: "首次响应到期", at: ticket.slaFirstResponseDueAt };
  return null;
}

/* ---------- 聚众客服 JS SDK: window.juzhong / window.juzhongLink ---------- */
type SdkEvent = { name: string; at: string; detail: string };
type Jz = {
  identify: (a: { id: string; profile?: { name?: string } }) => void;
  reset: () => void; open: () => void; close: () => void; toggle: () => void;
  setLocale: (l: string) => void; setColorScheme: (s: string) => void;
  setRouting: (g: string) => void;
  registerComposerAction: (a: { id: string; label: string }) => void;
  registerQuickReply: (a: { id: string; label: string; text?: string }) => void;
  setPresend: (a: { text: string }) => void;
  setPickerData: (type: string, items: string[]) => void;
  openPicker: (type: string) => void;
  /* 带上下文咨询（v2.8.5）：setContext 把正在看的商品/订单带进
     对话（未建会话时作首条上下文，已建会话直接发卡片消息）；
     sendCard 打开聊天并发送卡片，可带一句话。 */
  setContext: (card: MessageCard) => void;
  sendCard: (card: MessageCard, text?: string) => void;
  on: (event: string, handler: (detail: unknown) => void) => void;
  off: (event: string, handler: (detail: unknown) => void) => void;
  /* 实时访客监控：立即上报一次访客心跳（平时 SDK 每 12 秒自动上报） */
  heartbeatNow: () => void;
  readonly isOpen: boolean; readonly state: string;
};
declare global {
  interface Window {
    juzhong?: ((cb: (jz: Jz) => void) => void) & { q?: ((jz: Jz) => void)[] };
    juzhongLink?: (cb: (jz: Jz) => void) => void;
  }
}
type SdkState = {
  open: boolean; state: string; locale: string; scheme: string; routing: string;
  visitorName: string; visitorId: string; presend: string;
  quickReplies: { id: string; label: string; text?: string }[];
  composerActions: { id: string; label: string }[];
  picker: { type: string; items: string[] } | null;
  pendingCard: { card: MessageCard; text: string; seq: number } | null;
  log: SdkEvent[];
};


/* ---------------- 新手引导 / 快捷键（简单操作层） ----------------
   首次进入自动弹出三步引导，关闭后记住（localStorage），侧栏可随时重开；
   快捷键帮助同理。只做导航与提示，不改变任何业务动作。 */
const ONBOARD_KEY = "juzhong-onboarded-v1";
function isTypingTarget(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
}
function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-[var(--border)] bg-[var(--surface2)] px-1.5 py-0.5 font-sans text-[11px] font-medium text-[var(--text)]">{children}</kbd>;
}
const SHORTCUTS: [string, string][] = [
  ["Alt + 1 / 2 / 3 / 4", "切换：工作台 / 工单 / 数据统计 / 我的"],
  ["Ctrl 或 ⌘ + K", "工作台内聚焦搜索会话"],
  ["J / K", "工作台内切换下一条 / 上一条会话（不在输入框时）"],
  ["Enter", "发送消息"],
  ["Shift + Enter", "输入框内换行"],
  ["Esc", "关闭浮层；无浮层时返回会话列表"],
  ["?", "打开 / 关闭快捷键帮助"],
];

/* 弹窗焦点管理（v2.7.4）：打开时焦点进弹窗首个可操作元素，Tab 在
   弹窗内循环不跑到背景页，Esc 关闭，关闭后焦点还给触发按钮。
   open=false 时不挂监听；onClose 不传则 Esc 不关闭（如通话中）。 */
function useModalFocus(open: boolean, onClose?: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const node = ref.current;
    if (!node) return;
    const prev = document.activeElement as HTMLElement | null;
    const focusables = () => Array.from(node.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter((el) => el.offsetParent !== null || el === document.activeElement);
    (focusables()[0] ?? node).focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && closeRef.current) {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
      } else if (e.key === "Tab") {
        const f = focusables();
        if (!f.length) { e.preventDefault(); return; }
        const first = f[0] as HTMLElement;
        const last = f[f.length - 1] as HTMLElement;
        /* 焦点落在弹窗容器（点空白处）或已跑到背景时，旧逻辑只拦首/末
           元素，Shift+Tab 会逃到背景页。焦点不在可聚焦列表内一律拉回。 */
        if (!f.includes(document.activeElement as HTMLElement)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      if (prev && document.contains(prev)) prev.focus();
    };
  }, [open ]);
  return ref;
}
/* 发送幂等键（v2.7.4）：每次发送生成一个，同一条消息的重试
   （敏感词确认重发/网络重试）复用同一 id，服务端只落一条。 */
function newClientMessageId(): string {
  try { return crypto.randomUUID(); }
  catch { return `m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`; }
}
/* 写操作幂等键（v3.2.6）：建工单/新增订单/售后建单/AI 额度
   发放与调整一次提交意图一个键——sig 为意图字段签名，表单
   不变时重试（响应丢失再点提交）复用同一键，服务端认出原
   记录不重复建单/入账；改了表单即新意图自动换键；提交成功
   后调用方清空槽位，下一次同内容提交是新意图照常新建。 */
type RequestKeySlot = { sig: string; key: string } | null;
function requestKeyFor(slot: { current: RequestKeySlot }, sig: string): string {
  if (!slot.current || slot.current.sig !== sig) {
    slot.current = { sig, key: newClientMessageId() };
  }
  return slot.current.key;
}
/* Toast 分级（v2.7.4）：按文案推断成功/提醒/失败，配色+图标+
   停留时长分级，失败用 role=alert 立即播报，其余 role=status。 */
type ToastKind = "success" | "warn" | "error" | "info";
function toastKindOf(text: string): ToastKind {
  if (/失败|错误|不能|无法|超过|已满|不存在|未生效|被占用|拒绝|未送达|抢接|超时/.test(text)) return "error";
  if (/请先|请填写|请输入|请检查|提醒|注意|未配置|尚未|不能为空|需要先/.test(text)) return "warn";
  if (/已保存|已发送|已复制|已删除|已更换|已恢复|已撤回|已生成|已开启|已关闭|成功|完成|已收到|已加入|已更新/.test(text)) return "success";
  return "info";
}
function ShortcutHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  const modalRef = useModalFocus(open, onClose);
  if (!open) return null;
  return (
    <div ref={modalRef} tabIndex={-1} className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="快捷键帮助"
      onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-[var(--surface)] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-bold">快捷键</h2>
          <button aria-label="关闭快捷键帮助" className="px-2 text-xl leading-none text-[var(--dim)]" onClick={onClose}>×</button>
        </div>
        <ul className="mt-3 space-y-2.5 text-sm">
          {SHORTCUTS.map(([keys, desc]) => (
            <li key={keys} className="flex items-center gap-3">
              <span className="w-36 shrink-0"><Kbd>{keys}</Kbd></span>
              <span className="text-[var(--dim)]">{desc}</span>
            </li>
          ))}
        </ul>
        <button className={`${btnCls} mt-4 w-full`} onClick={onClose}>知道了</button>
      </div>
    </div>
  );
}
function OnboardingGuide({ open, isAdmin, go, onClose }: {
  open: boolean; isAdmin: boolean; go: (v: View) => void; onClose: () => void;
}) {
  const modalRef = useModalFocus(open, onClose);
  if (!open) return null;
  const steps: { title: string; body: string; action?: string; view?: View }[] = [
    { title: "1. 在工作台接待", body: "左栏选会话，中栏回复，右栏看客户档案。等待中的会话点「接入」即可开始，常用操作都在输入框上方一排。", action: "去工作台", view: "workbench" },
    { title: "2. 用话术和 AI 提速", body: "回复时点「话术」一键填入常用语，或点「AI 建议」生成候选回复，确认后再发送，不会自动发。", action: isAdmin ? "去知识库" : undefined, view: isAdmin ? "knowledge" : undefined },
    { title: "3. 让访客找到你", body: isAdmin ? "先到访客端试聊一遍，再把聊天入口接到你的网站；工单、客户、统计都在左侧分组导航里。" : "新消息和待接入会在左侧导航亮红点；处理不了的会话可转接或转工单跟进。", action: isAdmin ? "去访客端试聊" : "看工单", view: isAdmin ? "visitor" : "tickets" },
  ];
  return (
    <div ref={modalRef} tabIndex={-1} className="fixed inset-0 z-[90] flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label="新手引导">
      <div className="w-full max-w-lg rounded-2xl bg-[var(--surface)] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">欢迎使用聚众客服</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">三步上手，之后随时可在左侧「新手引导」重看。按 <Kbd>?</Kbd> 查看快捷键。</p>
          </div>
          <button aria-label="关闭新手引导" className="px-2 text-xl leading-none text-[var(--dim)]" onClick={onClose}>×</button>
        </div>
        <ol className="mt-4 space-y-3">
          {steps.map((st) => (
            <li key={st.title} className="rounded-xl bg-[var(--surface2)] p-3.5">
              <p className="text-sm font-semibold">{st.title}</p>
              <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{st.body}</p>
              {st.action && st.view && (
                <button className="mt-2 text-sm font-medium text-[var(--accent)] underline"
                  onClick={() => { onClose(); go(st.view as View); }}>{st.action} →</button>
              )}
            </li>
          ))}
        </ol>
        <button className={`${btnCls} mt-4 w-full`} onClick={onClose}>开始使用</button>
      </div>
    </div>
  );
}

export function App() {
  // 嵌入访客窗模式（客户站点 iframe）：只渲染访客聊天，不进工作台/登录
  if (IS_EMBED) return <EmbedVisitor />;
  const qc = useQueryClient();
  const [view, setView] = useState<View>(() => parseViewHash() ?? "workbench");
  // 登录会话：令牌存浏览器（记住登录=localStorage），刷新后用 getSession 恢复；
  // 未登录只显示登录页，工作台任何页面都进不去；初始密码未改时先强制改密。
  const [sessionToken, setSessionToken] = useState(storedSessionToken);
  const authStatusQ = useQuery({ queryKey: ["authStatus"], queryFn: () => api.authStatus({}) });
  const sessionQ = useQuery({
    queryKey: ["session", sessionToken], enabled: sessionToken !== "",
    queryFn: () => api.getSession({ sessionToken }), refetchInterval: 30000,
  });
  const currentUser: CurrentUser | null = sessionQ.data?.user ?? null;
  const authed = Boolean(currentUser && !currentUser.mustChangePassword);
  // v1.8.0 SSE 实时通知（可选）：连上后有变更立即刷新列表/详情/通知/工单
  useEffect(() => {
    if (!authed) return;
    return connectSse(() => {
      void qc.invalidateQueries({ queryKey: ["conversations"] });
      void qc.invalidateQueries({ queryKey: ["conversation"] });
      void qc.invalidateQueries({ queryKey: ["serverNotifications"] });
      void qc.invalidateQueries({ queryKey: ["tickets"] });
    });
  }, [authed, qc]);
  const isAdmin = currentUser?.role === "admin";
  useEffect(() => {
    if (sessionToken && sessionQ.isSuccess && !sessionQ.data.user) {
      clearSessionToken();
      setSessionToken("");
    }
  }, [sessionToken, sessionQ.isSuccess, sessionQ.data]);
  // 设置页未保存拦截：有未保存分组时切页先确认，避免修改静默丢失
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [pendingNav, setPendingNav] = useState<View | null>(null);
  const pendingNavRef = useModalFocus(pendingNav !== null, () => setPendingNav(null));
  /* v2.7.5 路由历史：applyView 同步写 hash（push=新历史记录可后退，
     replace=纠正当前记录不留后退陷阱）；navigate 是用户主动切页，
     设置未保存时先确认。后退/前进/手动改 hash 由 popstate/hashchange
     监听接管，同样受未保存拦截（把 hash 推回设置页再弹确认）。 */
  const applyView = (next: View, mode: "push" | "replace") => {
    setView(next);
    const hash = `#/${next}`;
    if (window.location.hash !== hash) {
      if (mode === "push") window.history.pushState(null, "", hash);
      else window.history.replaceState(null, "", hash);
    }
  };
  const navigate = (next: View) => {
    if (next === view) return;
    if (view === "settings" && settingsDirty) setPendingNav(next);
    else applyView(next, "push");
  };
  const viewRef = useRef(view);
  viewRef.current = view;
  const settingsDirtyRef = useRef(settingsDirty);
  settingsDirtyRef.current = settingsDirty;
  useEffect(() => {
    if (!parseViewHash()) {
      window.history.replaceState(null, "", `#/${viewRef.current}`);
    }
    const onHistory = () => {
      const target = parseViewHash() ?? "workbench";
      if (target === viewRef.current) return;
      if (viewRef.current === "settings" && settingsDirtyRef.current) {
        window.history.pushState(null, "", "#/settings");
        setPendingNav(target);
        return;
      }
      setView(target);
    };
    window.addEventListener("popstate", onHistory);
    window.addEventListener("hashchange", onHistory);
    return () => {
      window.removeEventListener("popstate", onHistory);
      window.removeEventListener("hashchange", onHistory);
    };
  }, []);
  // 普通客服打不开管理页面：误入（含深链/后退）时回到工作台并纠正 hash
  useEffect(() => {
    if (currentUser?.role === "agent"
      && ["visitor", "knowledge", "customers", "docs", "settings", "login"].includes(view)) {
      applyView("workbench", "replace");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, view]);
  // 选中对话刷新恢复：初始值读 localStorage，每次变更同步写回（返回列表则清除）
  const [selectedConv, setSelectedConvState] = useState<number | null>(storedSelectedConv);
  const setSelectedConv = (id: number | null) => { persistSelectedConv(id); setSelectedConvState(id); };
  const [toast, setToast] = useState<{ text: string; kind: ToastKind } | null>(null);
  const [notifications, setNotificationsState] = useState<SysNotification[]>(storedNotifications);
  const setNotifications = (list: SysNotification[]) => { persistNotifications(list); setNotificationsState(list); };
  const ticketsQ = useQuery({ queryKey: ["tickets"], queryFn: () => api.listTickets({}), refetchInterval: 10000, enabled: authed });
  /* v2.9.7：待处理工单角标用服务端精确计数，不再只数 300 窗口；
     v3.3.5：openTotal=待处理+处理中，与「我的」/统计同口径 */
  const openTicketCount = ticketsQ.data?.openTotal
    ?? (ticketsQ.data?.items ?? []).filter((x) => !x.isDemo && (x.status === "待处理" || x.status === "处理中")).length;
  const settingsQ = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}), enabled: authed });
  // 对话列表只在工作台可见：不在工作台或页面在后台时放宽轮询，切回立即拉取
  const pageVisible = usePageVisible();
  const convListVisible = pageVisible && view === "workbench";
  const convsQ = useQuery({
    queryKey: ["conversations"], queryFn: () => listConversationsSync({}), enabled: authed,
    refetchInterval: messagePollInterval(pageVisible, view === "workbench"),
    refetchIntervalInBackground: true,
  });
  useRefetchOnVisible(convListVisible, () => { if (!convsQ.isFetching) void convsQ.refetch(); });
  const settings = settingsQ.data?.settings;
  const conversations = convsQ.data?.conversations ?? [];
  // 统一口径：待接入数与未读数都只算真实对话（演示数据不进角标/侧栏计数）
  /* v2.9.7：待接入/未读角标用服务端精确计数，不再只数 200 窗口 */
  const waitingCount = convsQ.data?.counts?.waiting
    ?? conversations.filter((c) => c.status === "waiting" && !c.isDemo).length;
  const unreadTotal = convsQ.data?.counts?.unread
    /* v3.3.8 兜底口径同服务端：未读只算未结束会话 */
    ?? conversations.filter((c) => !c.isDemo && c.status !== "closed")
      .reduce((a, c) => a + c.unread, 0);
  // 手机底栏「对话」角标取未读与待接入的较大值：待接入即使未读为 0 也要露角标
  const chatBadge = Math.max(unreadTotal, waitingCount);
  const [sdk, setSdk] = useState<SdkState>(() => ({
    open: false, state: "idle", locale: storedVisitorLocale(), scheme: "light", routing: "",
    visitorName: "", visitorId: "", presend: "", quickReplies: [], composerActions: [], picker: null, pendingCard: null, log: [],
  }));
  const locale = normalizeLocale(sdk.locale);
  const t = STRINGS[locale];
  /* 服务端系统通知（抢接/占用释放/邀请接受/待接手转接/工单转交）：10 秒轮询未读，合并进本地通知列表展示
     （工作台顶部横幅 +「我的」通知中心）；标已读/清空时同步调接口，已读即消失，
      durable 记录在会话事件里。id 前缀 srv- 用于区分来源。 */
  const serverNotifsQ = useQuery({
    queryKey: ["serverNotifications"],
    queryFn: () => api.listNotifications({}),
    refetchInterval: 10000, enabled: authed,
  });
  const serverNotifications: SysNotification[] = (serverNotifsQ.data?.items ?? []).map((n) => ({
    id: `srv-${n.id}`, title: n.title, body: n.body,
    at: fmtTime(n.createdAt, locale), important: n.type === "takeover" || n.type === "system", read: false,
  }));
  /* 系统通知（v2.8.5）：管理员发布 + 状态派生，已读在服务端；
     含已读一并展示在通知中心，未读重要通知进工作台横幅。 */
  const systemNotifsQ = useQuery({
    queryKey: ["systemNotices"],
    queryFn: () => api.listSystemNotices({}),
    refetchInterval: 30000, enabled: authed,
  });
  const systemNotifications: SysNotification[] = (systemNotifsQ.data?.items ?? []).map((n) => ({
    id: `sys-${n.id}`, title: n.title, body: n.body,
    at: fmtTime(n.createdAt, locale),
    important: n.severity !== "info", read: n.isRead,
  }));
  const allNotifications: SysNotification[] = [
    ...serverNotifications,
    ...systemNotifications,
    ...notifications.filter((n) => !n.id.startsWith("srv-") && !n.id.startsWith("sys-")),
  ];
  /* v2.9.5：角标用服务端精确未读总数——此前只数窗口内条目，
     未读超 50/100 时少报。本地通知仍按本地未读计。 */
  const unreadNotifications =
    (serverNotifsQ.data?.total ?? serverNotifications.length)
    + (systemNotifsQ.data?.unreadCount
      ?? systemNotifications.filter((n) => !n.read).length)
    + notifications.filter((n) => !n.id.startsWith("srv-")
      && !n.id.startsWith("sys-") && !n.read).length;
  /* v2.9.8：bulk=全部已读/清空——服务端按全量未读生效（ids=[]），
     此前只标窗口内 50/100 条，窗口外未读清不掉、清空后复活；
     单条已读不带 bulk，只标该条。 */
  const setAllNotifications = (list: SysNotification[], opts?: { bulk?: boolean }) => {
    const prevSrv = allNotifications.filter((n) => n.id.startsWith("srv-"));
    const nextSrv = list.filter((n) => n.id.startsWith("srv-"));
    const readIds = nextSrv
      .filter((n) => n.read && prevSrv.some((p) => p.id === n.id && !p.read))
      .map((n) => Number(n.id.slice(4)));
    const removedIds = prevSrv
      .filter((p) => !nextSrv.some((n) => n.id === p.id))
      .map((n) => Number(n.id.slice(4)));
    const ids = [...readIds, ...removedIds];
    if (opts?.bulk && prevSrv.some((n) => !n.read)) {
      void api.markNotificationsRead({ ids: [] })
        .then(() => qc.invalidateQueries({ queryKey: ["serverNotifications"] }))
        .catch(() => { /* 下次轮询再同步 */ });
    } else if (ids.length) void api.markNotificationsRead({ ids }).catch(() => { /* 下次轮询再同步 */ });
    const prevSys = allNotifications.filter((n) => n.id.startsWith("sys-"));
    const nextSys = list.filter((n) => n.id.startsWith("sys-"));
    const sysReadIds = nextSys
      .filter((n) => n.read && prevSys.some((p) => p.id === n.id && !p.read))
      .map((n) => Number(n.id.slice(4)));
    const sysRemoved = prevSys.filter((p) => !nextSys.some((n) => n.id === p.id));
    if (sysReadIds.length || sysRemoved.length || opts?.bulk) {
      void api.markSystemNoticesRead({
        ids: opts?.bulk || (sysRemoved.length && nextSys.length === 0) ? [] : sysReadIds,
      }).then(() => qc.invalidateQueries({ queryKey: ["systemNotices"] }))
        .catch(() => { /* 下次轮询再同步 */ });
    }
    setNotifications(list.filter((n) => !n.id.startsWith("srv-") && !n.id.startsWith("sys-")));
  };
  // 来访 / 发消息提醒（设置开关控制，应用内横幅）：在应用层对比轮询结果，
  // 客服不在工作台时新访客/新消息也会记下，回到工作台顶部显示；首次加载不提醒
  const [liveAlert, setLiveAlert] = useState("");
  const prevConvsRef = useRef<Map<number, { unread: number }> | null>(null);
  useEffect(() => {
    // 对话列表首次加载完成前不对比，避免把存量对话误报为新访客
    if (!settings || !convsQ.isSuccess) return;
    // 免打扰（v2.7.13）：本人免打扰未到期时静音横幅与提示音，
    // 未读角标照常累计；到期后下一次变化恢复提醒
    const dndUntil = currentUser ? settings.dndByAgent[currentUser.agentName] : undefined;
    const dndActive = Boolean(dndUntil && new Date(dndUntil).getTime() > Date.now());
    const prev = prevConvsRef.current;
    const next = new Map(conversations.map((c) => [c.id, { unread: c.unread }]));
    if (prev) {
      for (const c of conversations) {
        if (c.isDemo) continue;
        const before = prev.get(c.id);
        if (!before && settings.notifyVisit && !dndActive) {
          setLiveAlert(t.visitAlert(c.visitorName, t.channels[c.channel] ?? c.channel));
          if (settings.soundReminder) playReminderSound();
          break;
        }
        if (before && c.unread > before.unread && settings.notifyMessage && !dndActive) {
          setLiveAlert(t.messageAlert(c.visitorName));
          if (settings.soundReminder) playReminderSound();
          break;
        }
      }
    }
    prevConvsRef.current = next;
  }, [conversations, settings, t, convsQ.isSuccess, currentUser]);

  /* setLocale（SDK 与界面切换共用，v2.8.0）：访客窗 8 种语言，
     工作台/登录页仍中英双语——访客语言为 ja 等时工作台回退中文，
     登录页不随访客语言变化。访客选择单独持久化，中/英同时写旧键。 */
  const applyLocale = (value: string) => {
    const next = normalizeVisitorLocale(value);
    saveVisitorLocale(next);
    if (next === "zh-CN" || next === "en") {
      try { localStorage.setItem(LOCALE_STORAGE_KEY, next); } catch { /* 存储不可用时仅本次生效 */ }
    }
    setSdk((prev) => ({ ...prev, locale: next }));
  };
  const applyLocaleRef = useRef(applyLocale);
  applyLocaleRef.current = applyLocale;
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const sdkRef = useRef(sdk);
  sdkRef.current = sdk;
  const handlersRef = useRef<Map<string, ((d: unknown) => void)[]>>(new Map());
  const emit = (name: string, detail = "") => {
    setSdk((s) => ({ ...s, log: [{ name, at: new Date().toLocaleTimeString("zh-CN"), detail }, ...s.log].slice(0, 60) }));
    for (const h of handlersRef.current.get(name) ?? []) h(detail);
  };
  const emitRef = useRef(emit);
  emitRef.current = emit;

  useEffect(() => {
    const jz: Jz = {
      identify: (a) => { setSdk((s) => ({ ...s, visitorId: a.id, visitorName: a.profile?.name ?? s.visitorName })); emitRef.current("user:identified", a.id); },
      reset: () => { setSdk((s) => ({ ...s, visitorId: "", visitorName: "", presend: "", pendingCard: null })); emitRef.current("user:reset"); },
      open: () => {
        setSdk((s) => ({ ...s, open: true, state: "connecting" }));
        emitRef.current("chat:open");
        setTimeout(() => setSdk((s) => s.open ? { ...s, state: "open" } : s), 350);
      },
      close: () => { setSdk((s) => ({ ...s, open: false, state: "closed" })); emitRef.current("chat:close"); },
      toggle: () => {
        const next = !sdkRef.current.open;
        setSdk((s) => ({ ...s, open: next, state: next ? "connecting" : "closed" }));
        emitRef.current(next ? "chat:open" : "chat:close");
        if (next) setTimeout(() => setSdk((s) => s.open ? { ...s, state: "open" } : s), 350);
      },
      setLocale: (l) => applyLocaleRef.current(l),
      setColorScheme: (sc) => setSdk((s) => ({ ...s, scheme: sc })),
      setRouting: (g) => setSdk((s) => ({ ...s, routing: g })),
      registerComposerAction: (a) => setSdk((s) => ({ ...s, composerActions: [...s.composerActions.filter((x) => x.id !== a.id), a] })),
      registerQuickReply: (a) => setSdk((s) => ({ ...s, quickReplies: [...s.quickReplies.filter((x) => x.id !== a.id), a] })),
      setPresend: (a) => setSdk((s) => ({ ...s, presend: a.text })),
      setPickerData: (type, items) => setSdk((s) => ({ ...s, picker: { type, items } })),
      openPicker: (type) => emitRef.current("picker:request", type),
      setContext: (card) => {
        setSdk((s) => ({ ...s, pendingCard: { card, text: "", seq: (s.pendingCard?.seq ?? 0) + 1 } }));
        emitRef.current("context:set", card.type === "product" ? card.title : card.orderNo);
      },
      sendCard: (card, text) => {
        setSdk((s) => ({ ...s, open: true, state: "open",
          pendingCard: { card, text: text ?? "", seq: (s.pendingCard?.seq ?? 0) + 1 } }));
        emitRef.current("card:send", card.type === "product" ? card.title : card.orderNo);
      },
      on: (event, handler) => {
        const arr = handlersRef.current.get(event) ?? [];
        arr.push(handler);
        handlersRef.current.set(event, arr);
      },
      off: (event, handler) => {
        const arr = handlersRef.current.get(event);
        if (!arr) return;
        const next = arr.filter((h) => h !== handler);
        if (next.length) handlersRef.current.set(event, next);
        else handlersRef.current.delete(event);
      },
      heartbeatNow: () => { window.dispatchEvent(new CustomEvent("juzhong:heartbeat-now")); },
      get isOpen() { return sdkRef.current.open; },
      get state() { return sdkRef.current.state; },
    };
    const queue = window.juzhong?.q ?? [];
    const entry = (cb: (h: Jz) => void) => cb(jz);
    window.juzhong = entry;
    window.juzhongLink = entry;
    for (const cb of queue) cb(jz);
    window.dispatchEvent(new CustomEvent("juzhong:ready", { detail: jz }));
    const onOnline = () => { emitRef.current("network:online"); setSdk((s) => s.open ? { ...s, state: "open" } : s); };
    const onOffline = () => { emitRef.current("network:offline"); setSdk((s) => s.open ? { ...s, state: "reconnecting" } : s); };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => { window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); };
  }, []);

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = (t: string) => {
    const kind = toastKindOf(t);
    setToast({ text: t, kind });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    // 失败停留最久（要看清原因），提醒次之，成功/信息短停留不挡操作
    toastTimer.current = setTimeout(() => setToast(null),
      kind === "error" ? 5500 : kind === "warn" ? 4500 : 3000);
  };
  const invalidate = () => { void qc.invalidateQueries(); };
  const handleLogin = (token: string, remember: boolean) => {
    saveSessionToken(token, remember);
    setSessionToken(token);
    // 深链登录：地址栏已有 #/页面 时登录后直达该页，否则工作台
    applyView(parseViewHash() ?? "workbench", "replace");
    void qc.invalidateQueries();
  };
  const logout = useMutation({
    mutationFn: () => api.logout({}),
    onSettled: () => {
      clearSessionToken();
      setSessionToken("");
      setSelectedConv(null);
      setSettingsDirty(false);
      applyView("workbench", "replace");
      qc.clear();
    },
  });
  // 头像操作：点击各处头像打开，上传更换（本地图片）或删除恢复默认照片
  const [avatarEditName, setAvatarEditName] = useState<string | null>(null);
  const avatarModalRef = useModalFocus(avatarEditName !== null, () => setAvatarEditName(null));
  const avatarFileRef = useRef<HTMLInputElement>(null);
  const uploadAvatar = useMutation({
    mutationFn: async (file: File) => {
      if (!avatarEditName) throw new Error("未选择头像");
      if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
        throw new Error("请选择 JPG、PNG、WebP 或 GIF 图片");
      }
      if (file.size > 2 * 1024 * 1024) throw new Error("头像图片不能超过 2MB，请换一张较小的图片");
      const { dataBase64, mimeType } = await fileToBase64(file);
      return api.setAvatar({ name: avatarEditName, dataBase64, mimeType: mimeType as "image/jpeg" | "image/png" | "image/webp" | "image/gif" });
    },
    onSuccess: () => { showToast("头像已更换"); setAvatarEditName(null); invalidate(); },
    onError: (e) => showToast(e instanceof Error && e.message ? e.message : "头像上传失败，请重试"),
  });
  const deleteAvatar = useMutation({
    mutationFn: (name: string) => api.removeAvatar({ name }),
    onSuccess: () => { showToast("头像已删除，已恢复默认头像"); setAvatarEditName(null); invalidate(); },
    onError: () => showToast("删除头像失败，请重试"),
  });

  const proLocked = settings ? !settings.licence.proFeatures : false;
  // 导航按工作流分组（接待→业务→分析→系统），组内顺序即使用频率；入口一个不少，只加分组标题
  const nav: { key: View; label: string; icon: string; group: string; dot?: boolean; pro?: boolean }[] = [
    { key: "workbench", label: t.navWorkbench, icon: "chat", group: "接待", dot: chatBadge > 0 },
    { key: "visitors", label: t.navVisitors, icon: "eye", group: "接待", pro: true },
    { key: "visitor", label: t.navVisitor, icon: "window", group: "接待" },
    { key: "tickets", label: t.navTickets, icon: "ticket", group: "业务", dot: openTicketCount > 0 },
    { key: "customers", label: t.navCustomers, icon: "users", group: "业务" },
    { key: "knowledge", label: t.navKnowledge, icon: "book", group: "业务" },
    { key: "funds", label: "交易资金", icon: "wallet", group: "业务", pro: true },
    { key: "stats", label: t.navStats, icon: "chart", group: "分析" },
    { key: "qa", label: "质检中心", icon: "shield", group: "分析", pro: true },
    { key: "docs", label: t.navDocs, icon: "code", group: "系统" },
    { key: "settings", label: t.navSettings, icon: "gear", group: "系统" },
  ];
  const navGroups = ["接待", "业务", "分析", "系统"];
  // 手机底栏只放 5 个高频入口，其余收进「我的」，跟手机 App 一样
  // 未读提示统一小红点：对话 / 工单 / 我的同一式样，不再混用数字角标
  const visibleNav = isAdmin ? nav : nav.filter((n) => ["workbench", "visitors", "tickets", "funds", "stats"].includes(n.key));
  const mobileNav: { key: View; label: string; icon: string; dot?: boolean }[] = isAdmin ? [
    { key: "workbench", label: t.navChats, icon: "chat", dot: chatBadge > 0 },
    { key: "tickets", label: t.navTickets, icon: "ticket", dot: openTicketCount > 0 },
    { key: "customers", label: t.navCustomers, icon: "users" },
    { key: "stats", label: t.navStats, icon: "chart" },
    { key: "mine", label: t.navMine, icon: "user", dot: unreadNotifications > 0 },
  ] : [
    { key: "workbench", label: t.navChats, icon: "chat", dot: chatBadge > 0 },
    { key: "tickets", label: t.navTickets, icon: "ticket", dot: openTicketCount > 0 },
    { key: "stats", label: t.navStats, icon: "chart" },
    { key: "mine", label: t.navMine, icon: "user", dot: unreadNotifications > 0 },
  ];
  const mobileActive: View = ["visitor", "visitors", "knowledge", "docs", "settings", "login", "account", "funds", "qa"].includes(view) ? "mine" : view;
  const chatOpenMobile = view === "workbench" && selectedConv != null;
  // 新手引导：首次进入自动弹出，关闭后记住；快捷键帮助按 ? 开关
  const [guideOpen, setGuideOpen] = useState(() => {
    try { return localStorage.getItem(ONBOARD_KEY) !== "1"; } catch { return false; }
  });
  const [helpOpen, setHelpOpen] = useState(false);
  const closeGuide = () => {
    setGuideOpen(false);
    try { localStorage.setItem(ONBOARD_KEY, "1"); } catch { /* 存储不可用时仅本次关闭 */ }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && ["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        const target = (["workbench", "tickets", "stats", "mine"] as View[])[Number(e.key) - 1];
        if (target) navigate(target);
      } else if (e.key === "?" && !isTypingTarget(e)) {
        e.preventDefault();
        setHelpOpen((v) => !v);
      } else if (e.key === "Escape") {
        setHelpOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // navigate 依赖 view/settingsDirty，变化时重绑即可
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, settingsDirty]);

  // 未登录：只显示登录页（注册/找回密码/验证码/微信扫码都在登录页内）
  if (!sessionToken || (sessionQ.isSuccess && !currentUser)) {
    return (
      <LocaleContext.Provider value={{ locale, t, setLocale: applyLocale }}>
        <LoginPage status={authStatusQ.data} statusLoading={authStatusQ.isLoading} onLogin={handleLogin} />
      </LocaleContext.Provider>
    );
  }
  if (!currentUser) {
    return (
      <LocaleContext.Provider value={{ locale, t, setLocale: applyLocale }}>
        <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-6 text-center text-sm text-[var(--dim)]">
          {sessionQ.isError ? (
            <span>
              {t.loadFail}
              <button className={`${btnCls} ml-3`} onClick={() => void sessionQ.refetch()}>{t.reload}</button>
            </span>
          ) : t.loading}
        </div>
      </LocaleContext.Provider>
    );
  }
  // 初始密码未改：强制先改密码，改完才能进工作台
  if (currentUser.mustChangePassword) {
    return (
      <LocaleContext.Provider value={{ locale, t, setLocale: applyLocale }}>
        <ForceChangePassword user={currentUser} brandName={authStatusQ.data?.brandName ?? "聚众客服"}
          onDone={() => { void sessionQ.refetch(); invalidate(); }}
          onLogout={() => logout.mutate()} />
      </LocaleContext.Provider>
    );
  }

  return (
    <LocaleContext.Provider value={{ locale, t, setLocale: applyLocale }}>
    <AvatarContext.Provider value={{ urls: settings?.avatarUrls ?? {}, openEditor: setAvatarEditName, canEdit: true }}>
    <div className="flex min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {/* 桌面侧栏 */}
      <aside className="sticky top-0 hidden h-screen w-[var(--layout-nav-w)] shrink-0 flex-col bg-[var(--navy)] text-white md:flex">
        <div className="px-5 pb-2 pt-safe">
          <div className="pt-5 text-lg font-bold">{settings?.brandName ?? "聚众客服"}</div>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-[color:var(--nav-text-dim)]">
            <span className="inline-block h-2 w-2 rounded-full bg-green-400" />
            {settings?.aiMode === "off" ? t.aiOff : t.aiOnline} · {t.waitingCount(waitingCount)}
          </div>
        </div>
        <nav className="scrollthin mt-2 flex-1 overflow-y-auto px-3 pb-2" aria-label={t.mainNav}>
          {navGroups.map((group) => {
            const items = visibleNav.filter((n) => n.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group} className="mt-3 first:mt-1">
                <p className="px-3 pb-1 text-[11px] font-semibold tracking-widest text-[color:var(--nav-text-dim)]">{group}</p>
                <div className="space-y-0.5">
                  {items.map((n) => (
                    <button key={n.key} onClick={() => navigate(n.key)} aria-current={view === n.key}
                      title={n.pro && proLocked ? "专业版功能，升级后可用" : undefined}
                      className={`jz-nav-item flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm ${n.pro && proLocked ? "opacity-45" : ""}`}>
                      <Icon name={n.icon} size={18} />{n.label}
                      {n.pro && proLocked ? <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[11px]">专业版</span> : null}
                      {n.dot ? <span aria-hidden className="ml-auto h-2 w-2 shrink-0 rounded-full bg-red-500" /> : null}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>
        <div className="px-3 pb-2">
          <button onClick={() => navigate("mine")} aria-current={view === "mine"}
            className="jz-nav-item flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm">
            <Icon name="user" size={19} />{t.sysNotifications}
            {unreadNotifications > 0 ? <span aria-hidden className="ml-auto h-2 w-2 shrink-0 rounded-full bg-red-500" /> : null}
          </button>
          {isAdmin && (
            <button onClick={() => navigate("login")} aria-current={view === "login"}
              className="jz-nav-item flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm">
              <Icon name="bolt" size={19} />{t.wechatLogin}
            </button>
          )}
          <div className="mt-2 flex items-center gap-2.5 rounded-lg bg-white/10 px-3 py-2.5">
            <Avatar name={currentUser.agentName} size={32} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{currentUser.name}</span>
              <span className="block truncate text-[11px] text-[color:var(--nav-text-dim)]">
                {currentUser.role === "admin" ? t.roleAdmin : t.roleAgent} · {currentUser.username}
              </span>
            </span>
            <button aria-label={t.logout} title={t.logout} disabled={logout.isPending}
              className="shrink-0 rounded-lg px-2 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10"
              onClick={() => logout.mutate()}>
              {t.logout}
            </button>
          </div>
        </div>
        <div className="flex gap-1 px-3 pb-1">
          <button onClick={() => setGuideOpen(true)}
            className="jz-nav-item flex-1 px-2 py-1.5 text-left text-xs">新手引导</button>
          <button onClick={() => setHelpOpen(true)} title="快捷键（按 ? 打开）"
            className="jz-nav-item flex-1 px-2 py-1.5 text-left text-xs">快捷键 <span aria-hidden>?</span></button>
        </div>
        <div className="px-5 pb-5">
          <LanguageSwitch dark />
          <p className="mt-3 text-[11px] leading-relaxed text-[color:var(--nav-text-dim)]">{t.tagline}</p>
        </div>
      </aside>

      {/* 手机底栏含 safe-area（刘海屏约 +34px）：底部留白必须一并算入，
          否则页面末尾操作被底栏遮住（pb-20 在带安全区的机型不够） */}
      <main className={`min-w-0 flex-1 md:pb-0 ${view === "workbench" ? "" : "max-md:pb-[calc(5rem+env(safe-area-inset-bottom))]"}`}>
        {!settings ? (
          settingsQ.isError ? (
            <div className="px-6 py-16 text-center">
              <p className="text-sm text-[var(--dim)]">{t.loadFail}</p>
              <button className={`${btnCls} mt-4`} onClick={() => void settingsQ.refetch()}>{t.reload}</button>
            </div>
          ) : <p className="px-6 py-16 text-center text-sm text-[var(--dim)]">{t.loading}</p>
        ) : view === "workbench" ? (
          <Workbench conversations={conversations} settings={settings} currentUser={currentUser} selected={selectedConv} setSelected={setSelectedConv}
            goVisitor={() => navigate("visitor")} goSettings={() => navigate("settings")} goMine={() => navigate("mine")}
            goTickets={() => navigate("tickets")} goKnowledge={() => navigate("knowledge")}
            notifications={allNotifications} setNotifications={setAllNotifications}
            liveAlert={liveAlert} setLiveAlert={setLiveAlert}
            toast={showToast} invalidate={invalidate} />
        ) : view === "visitor" ? (
          <Visitor settings={settings} sdk={sdk} setSdk={setSdk} emit={emit} toast={showToast} invalidate={invalidate} />
        ) : view === "visitors" ? (
          <VisitorMonitor toast={showToast} invalidate={invalidate} openConversation={(id) => { setSelectedConv(id); navigate("workbench"); }} />
        ) : view === "knowledge" ? (
          <Knowledge toast={showToast} invalidate={invalidate} />
        ) : view === "tickets" ? (
          <Tickets settings={settings} currentUser={currentUser} toast={showToast} invalidate={invalidate} />
        ) : view === "customers" ? (
          <Customers settings={settings} currentUser={currentUser} toast={showToast} invalidate={invalidate} open={(id) => { setSelectedConv(id); navigate("workbench"); }} />
        ) : view === "funds" ? (
          <Funds currentUser={currentUser} toast={showToast} invalidate={invalidate} />
        ) : view === "stats" ? (
          <Stats currentUser={currentUser} />
        ) : view === "qa" ? (
          <QualityCenter currentUser={currentUser} toast={showToast} invalidate={invalidate}
            openConversation={(id) => { setSelectedConv(id); navigate("workbench"); }} />
        ) : view === "docs" ? (
          <Docs settings={settings} sdk={sdk} goVisitor={() => navigate("visitor")} toast={showToast} />
        ) : view === "login" ? (
          <WeChatLogin settings={settings} goSettings={() => navigate("settings")} toast={showToast} />
        ) : view === "mine" ? (
          <Mine settings={settings} conversations={conversations} currentUser={currentUser} go={navigate} toast={showToast} invalidate={invalidate}
            notifications={allNotifications} setNotifications={setAllNotifications} onLogout={() => logout.mutate()} />
        ) : view === "account" ? (
          <AccountSecurityPage settings={settings} currentUser={currentUser} toast={showToast} invalidate={invalidate} />
        ) : (
          <SettingsView settings={settings} currentUser={currentUser} toast={showToast} invalidate={invalidate} onDirtyChange={setSettingsDirty} />
        )}
      </main>

      {/* 手机底栏：5 个入口；打开对话时隐藏，聊天全屏 */}
      {!chatOpenMobile && (
        <nav aria-label={t.mainNav} className={`fixed inset-x-0 bottom-0 z-40 grid ${mobileNav.length === 5 ? "grid-cols-5" : "grid-cols-4"} border-t border-[var(--border)] bg-[var(--surface)]/95 shadow-[0_-4px_16px_rgba(22,40,63,.06)] backdrop-blur pb-safe md:hidden`}>
          {mobileNav.map((n) => (
            <button key={n.key} onClick={() => navigate(n.key)} aria-current={mobileActive === n.key}
              className={`relative flex min-w-0 flex-col items-center gap-0.5 py-1.5 text-[11px] transition-colors active:opacity-60 ${mobileActive === n.key ? "font-semibold text-[var(--accent)]" : "text-[var(--dim)]"}`}>
              <span className={`relative rounded-full px-4 py-0.5 transition-colors ${mobileActive === n.key ? "bg-[var(--accent)]/10" : ""}`}>
                <Icon name={n.icon} size={23} />
                {n.dot ? <span aria-hidden className="absolute right-1 top-0 h-2 w-2 rounded-full bg-red-500" /> : null}
              </span>
              {n.label}
            </button>
          ))}
        </nav>
      )}
      {/* 设置未保存离开确认 */}
      {pendingNav && (
        <div ref={pendingNavRef} tabIndex={-1} className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" role="alertdialog" aria-modal="true"
          aria-label={t.unsavedLeaveTitle}>
          <div className="w-full max-w-sm rounded-2xl bg-[var(--surface)] p-5 shadow-2xl">
            <h2 className="font-bold">{t.unsavedLeaveTitle}</h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{t.unsavedLeaveBody}</p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button className={ghostCls} onClick={() => setPendingNav(null)}>{t.unsavedStay}</button>
              <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white"
                onClick={() => { const target = pendingNav; setPendingNav(null); setSettingsDirty(false); applyView(target, "push"); }}>
                {t.unsavedLeave}
              </button>
            </div>
          </div>
        </div>
      )}
      <OnboardingGuide open={guideOpen} isAdmin={isAdmin} go={navigate} onClose={closeGuide} />
      <ShortcutHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
      {/* Toast 层级（z-50）低于抽屉/菜单遮罩（z-60）与抽屉本体（z-70），且不拦截点按，不会盖住抽屉关闭按钮 */}
      {toast && (
        <div role={toast.kind === "error" ? "alert" : "status"}
          className={`pointer-events-none fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-full border-l-4 bg-[var(--navy)] px-4 py-2 text-sm text-white shadow-lg md:bottom-8 ${
            toast.kind === "error" ? "border-red-400" : toast.kind === "warn" ? "border-amber-400"
            : toast.kind === "success" ? "border-emerald-400" : "border-sky-400"}`}>
          <span aria-hidden className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
            toast.kind === "error" ? "bg-red-600" : toast.kind === "warn" ? "bg-amber-700"
            : toast.kind === "success" ? "bg-emerald-700" : "bg-sky-700"}`}>
            {toast.kind === "error" ? "!" : toast.kind === "warn" ? "!" : toast.kind === "success" ? "✓" : "i"}
          </span>
          <span className="min-w-0">{toast.text}</span>
        </div>
      )}
      {/* 头像操作弹窗：上传更换 / 删除恢复默认 */}
      {avatarEditName && (
        <div ref={avatarModalRef} tabIndex={-1} className="fixed inset-0 z-[85] flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={`${avatarEditName}的头像操作`}>
          <div className="w-full max-w-sm rounded-2xl bg-[var(--surface)] p-5 shadow-2xl">
            <div className="flex items-center gap-3">
              <Avatar name={avatarEditName} size={52} interactive={false} />
              <div className="min-w-0">
                <h2 className="truncate font-bold">{avatarEditName}的头像</h2>
                <p className="text-xs text-[var(--dim)]">
                  {settings?.avatarUrls[avatarEditName] ? "当前为上传的头像" : "当前为默认照片头像"}
                </p>
              </div>
            </div>
            <input ref={avatarFileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden"
              aria-label="选择头像图片"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) uploadAvatar.mutate(f); }} />
            <div className="mt-4 space-y-2">
              <button className={`${btnCls} w-full`} disabled={uploadAvatar.isPending}
                onClick={() => avatarFileRef.current?.click()}>
                {uploadAvatar.isPending ? "上传中…" : "上传更换头像"}
              </button>
              <button className={`${ghostCls} w-full`} disabled={!settings?.avatarUrls[avatarEditName] || deleteAvatar.isPending}
                onClick={() => deleteAvatar.mutate(avatarEditName)}>
                删除头像，恢复默认
              </button>
              <button className={`${ghostCls} w-full`} onClick={() => setAvatarEditName(null)}>取消</button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">支持 JPG、PNG、WebP、GIF，最大 2MB。删除后回到默认照片头像。</p>
          </div>
        </div>
      )}
    </div>
    </AvatarContext.Provider>
    </LocaleContext.Provider>
  );
}

/* ---------------- 登录 / 注册 / 找回密码 ----------------
   账号密码、验证码两种主登录方式，密码框下方有微信 / QQ 快捷登录图标；
   注册即开通普通客服；验证码或第三方渠道未配置时明确提示，不假装成功。 */
type AuthStatus = ApiResponse<typeof api, "authStatus">;
const authInputCls = "h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm max-md:text-base text-[var(--text)] outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-[var(--accent)]/15";
function AuthField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-[var(--text)]">{label}</span>
      {children}
    </label>
  );
}
type QuickLoginProvider = "wechat" | "qq";
const QUICK_LOGIN_STATE_KEY = "juzhong-quick-login-state";
/* 微信 / QQ 真实品牌标识图（透明底 PNG，随系统打包在 assets）：
   微信为官方绿 #07C160 双气泡，QQ 为眨眼企鹅 + 红围巾；仅作快捷登录渠道识别。 */
function QuickLoginIcon({ provider }: { provider: QuickLoginProvider }) {
  return (
    <img src={provider === "wechat" ? wechatLogoImg : qqLogoImg} alt="" aria-hidden
      className="h-8 w-8 object-contain" draggable={false} />
  );
}
function LoginPage({ status, statusLoading, onLogin }: {
  status: AuthStatus | undefined; statusLoading: boolean;
  onLogin: (token: string, remember: boolean) => void;
}) {
  const { t } = useLocale();
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [tab, setTab] = useState<"password" | "code">("password");
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [name, setName] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [code, setCode] = useState("");
  const [quickCode, setQuickCode] = useState("");
  const [quickProvider, setQuickProvider] = useState<QuickLoginProvider | null>(null);
  const [quickState, setQuickState] = useState("");
  const quickCallbackHandledRef = useRef(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [countdown, setCountdown] = useState(0);
  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);
  const brandName = status?.brandName ?? "聚众客服";
  const isPhone = /^1[3-9]\d{9}$/.test(account.trim());
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(account.trim());
  const channelConfigured = isPhone ? status?.smsConfigured : isEmail ? status?.emailConfigured : undefined;
  const switchMode = (next: "login" | "register" | "forgot") => {
    setMode(next); setError(""); setNotice(""); setCode("");
  };
  const fail = (e: unknown) => setError(e instanceof Error && e.message ? e.message : t.opFail);
  const sendCode = async (purpose: "login" | "register" | "reset") => {
    setError(""); setNotice("");
    if (!isPhone && !isEmail) { setError(t.authErrTarget); return; }
    setBusy(true);
    try {
      const r = await api.sendVerificationCode({ target: account.trim(), purpose });
      if (!r.ok) { setError(r.message); return; }
      setNotice(r.message);
      setCountdown(60);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const submitPassword = async () => {
    setError(""); setNotice("");
    if (!account.trim()) { setError(t.authErrAccount); return; }
    if (!password) { setError(t.authErrPassword); return; }
    setBusy(true);
    try {
      const r = await api.login({ account: account.trim(), password, remember });
      if (!r.ok || !r.sessionToken) { setError(r.message); return; }
      onLogin(r.sessionToken, remember);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const submitCode = async () => {
    setError(""); setNotice("");
    if (!isPhone && !isEmail) { setError(t.authErrTarget); return; }
    if (!code.trim()) { setError(t.authErrCode); return; }
    setBusy(true);
    try {
      const r = await api.loginWithCode({ target: account.trim(), code: code.trim(), remember });
      if (!r.ok || !r.sessionToken) { setError(r.message); return; }
      onLogin(r.sessionToken, remember);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const submitRegister = async () => {
    setError(""); setNotice("");
    if (!name.trim()) { setError(t.authErrName); return; }
    if (!isPhone && !isEmail) { setError(t.authErrTarget); return; }
    if (password.length < 8) { setError(t.authErrPasswordShort); return; }
    if (password !== confirmPassword) { setError(t.authErrPasswordMismatch); return; }
    if (channelConfigured && !code.trim()) { setError(t.authErrCode); return; }
    setBusy(true);
    try {
      const r = await api.register({
        account: account.trim(), name: name.trim(), password, confirmPassword, code: code.trim(),
      });
      if (!r.ok || !r.sessionToken) { setError(r.message); return; }
      onLogin(r.sessionToken, true);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const submitForgot = async () => {
    setError(""); setNotice("");
    if (!isPhone && !isEmail) { setError(t.authErrTarget); return; }
    if (!code.trim()) { setError(t.authErrCode); return; }
    if (password.length < 8) { setError(t.authErrPasswordShort); return; }
    if (password !== confirmPassword) { setError(t.authErrPasswordMismatch); return; }
    setBusy(true);
    try {
      const r = await api.resetPasswordWithCode({
        target: account.trim(), code: code.trim(), newPassword: password, confirmPassword,
      });
      setNotice(r.message);
      setMode("login"); setTab("password"); setPassword(""); setConfirmPassword(""); setCode("");
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const submitQuickLogin = async (
    provider: QuickLoginProvider, code: string, state: string, rememberValue: boolean,
  ) => {
    setError(""); setNotice("");
    setBusy(true);
    try {
      const r = await api.quickLogin({ provider, code: code.trim(), state, remember: rememberValue });
      if (!r.ok || !r.sessionToken) { setError(r.message); return; }
      try { sessionStorage.removeItem(QUICK_LOGIN_STATE_KEY); } catch { /* 忽略 */ }
      onLogin(r.sessionToken, rememberValue);
    } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const startQuickLogin = (provider: QuickLoginProvider) => {
    setError(""); setNotice("");
    const configured = provider === "wechat" ? status?.wechatConfigured : status?.qqConfigured;
    const providerName = provider === "wechat" ? t.quickLoginWechatName : t.quickLoginQqName;
    if (!configured) {
      setQuickProvider(null);
      setError(t.quickLoginNotConfigured(providerName));
      return;
    }
    const state = [...crypto.getRandomValues(new Uint8Array(16))]
      .map((b) => b.toString(16).padStart(2, "0")).join("");
    try {
      sessionStorage.setItem(QUICK_LOGIN_STATE_KEY, JSON.stringify({ provider, state, remember }));
    } catch { /* 存储不可用时仍可手动填 code 完成登录 */ }
    if (provider === "wechat") {
      setQuickState(state);
      setQuickProvider("wechat");
      setQuickCode("");
      return;
    }
    const params = new URLSearchParams({
      response_type: "code",
      client_id: status?.qqAppId ?? "",
      redirect_uri: status?.qqRedirectUri ?? "",
      state,
      scope: "get_user_info",
    });
    window.location.assign(`https://graph.qq.com/oauth2.0/authorize?${params.toString()}`);
  };
  const submitWechatQuickCode = async () => {
    if (!quickCode.trim()) { setError(t.wechatCodeLabel); return; }
    await submitQuickLogin("wechat", quickCode, quickState, remember);
  };
  // 第三方授权回调落回本页时（redirect_uri 指向本系统地址），校验 state 后自动完成登录
  useEffect(() => {
    if (quickCallbackHandledRef.current) return;
    quickCallbackHandledRef.current = true;
    try {
      const params = new URLSearchParams(window.location.search);
      const code = params.get("code") ?? "";
      const state = params.get("state") ?? "";
      const raw = sessionStorage.getItem(QUICK_LOGIN_STATE_KEY);
      if (!code || !raw) return;
      const stored = JSON.parse(raw) as { provider?: string; state?: string; remember?: boolean };
      params.delete("code");
      params.delete("state");
      const query = params.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
      sessionStorage.removeItem(QUICK_LOGIN_STATE_KEY);
      if ((stored.provider !== "wechat" && stored.provider !== "qq") || !stored.state || stored.state !== state) {
        setError(t.quickLoginStateMismatch);
        return;
      }
      void submitQuickLogin(stored.provider, code, state, stored.remember !== false);
    } catch { /* 无回调参数或存储不可用时保持普通登录页 */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // 微信快捷登录二维码（配置齐全时按开放平台内嵌方式渲染）
  useEffect(() => {
    if (quickProvider !== "wechat" || !status?.wechatConfigured || !quickState) return;
    const render = () => {
      const el = document.getElementById("login-wechat-qr");
      if (el && window.WxLogin) {
        el.innerHTML = "";
        new window.WxLogin({
          id: "login-wechat-qr",
          appid: status.wechatAppId,
          scope: "snsapi_login",
          redirect_uri: encodeURIComponent(status.wechatRedirectUri),
          state: quickState,
          style: "",
          href: "",
        });
      }
    };
    if (window.WxLogin) { render(); return; }
    const existing = document.querySelector<HTMLScriptElement>('script[data-juzhong-wxlogin="1"]');
    if (existing) {
      existing.addEventListener("load", render, { once: true });
      return () => existing.removeEventListener("load", render);
    }
    const script = document.createElement("script");
    script.src = "https://res.wx.qq.com/connect/zh_CN/htmledition/js/wxLogin.js";
    script.dataset.juzhongWxlogin = "1";
    script.onload = render;
    script.onerror = () => setError(t.wechatNotConfigured);
    document.body.appendChild(script);
  }, [quickProvider, quickState, status?.wechatConfigured, status?.wechatAppId, status?.wechatRedirectUri, t]);
  const passwordInput = (label: string, value: string, setValue: (v: string) => void,
    placeholder: string, autoComplete: string, onEnter?: () => void) => (
    <AuthField label={label}>
      <span className="relative block">
        <input aria-label={label} type={showPassword ? "text" : "password"} autoComplete={autoComplete}
          className={`${authInputCls} pr-16`} placeholder={placeholder} value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && onEnter) onEnter(); }} />
        <button type="button" aria-label={showPassword ? t.loginHidePassword : t.loginShowPassword}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--dim)] hover:bg-[var(--surface2)]"
          onClick={() => setShowPassword(!showPassword)}>
          {showPassword ? t.loginHidePassword : t.loginShowPassword}
        </button>
      </span>
    </AuthField>
  );
  const codeRow = (purpose: "login" | "register" | "reset") => (
    <AuthField label={t.loginCode}>
      <span className="flex gap-2">
        <input {...FIELDS.loginWithCode.code} aria-label={t.loginCode} inputMode="numeric" autoComplete="one-time-code"
          className={authInputCls} placeholder={t.loginCodePh} value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
        <button type="button" disabled={busy || countdown > 0}
          className="h-9 shrink-0 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm font-medium text-[var(--accent)] disabled:opacity-50"
          onClick={() => void sendCode(purpose)}>
          {countdown > 0 ? t.loginResendCode(countdown) : t.loginSendCode}
        </button>
      </span>
    </AuthField>
  );
  const title = mode === "register" ? t.registerTitle : mode === "forgot" ? t.forgotTitle : t.loginWelcome;
  const subtitle = mode === "register" ? t.registerSubtitle : mode === "forgot" ? t.forgotSubtitle : t.loginSubtitle;
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <div className="mx-auto grid min-h-screen w-full max-w-6xl items-center gap-5 px-4 py-3 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:py-5">
        {/* 桌面品牌区 */}
        <section aria-label={brandName} className="relative hidden h-[330px] overflow-hidden rounded-[20px] lg:block">
          <img src={visitorHero} alt="客服人员佩戴耳机接待客户" className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-[var(--navy)]/72" />
          <div className="relative flex h-full flex-col justify-between p-5 text-white">
            <div>
              <p className="text-xl font-bold">{brandName}</p>
              <p className="mt-1 text-sm text-white/70">{t.tagline}</p>
            </div>
            <ul className="space-y-2 text-sm font-medium">
              {[t.loginBrandLine1, t.loginBrandLine2, t.loginBrandLine3].map((line) => (
                <li key={line} className="flex items-center gap-3">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/15">
                    <Icon name="bolt" size={15} />
                  </span>{line}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 登录卡片 */}
        <section aria-label={title} className="mx-auto w-full max-w-[420px] rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[0_12px_32px_rgba(22,35,63,0.12)] sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-base font-bold lg:hidden">{brandName}</p>
              <h1 className="text-xl font-bold leading-tight">{title}</h1>
              <p className="mt-0.5 text-xs leading-snug text-[var(--dim)]">{subtitle}</p>
            </div>
            <LanguageSwitch />
          </div>
          <img src={visitorHero} alt="客服人员佩戴耳机接待客户"
            className="mt-3 h-14 w-full rounded-xl object-cover lg:hidden" />

          {mode === "login" && (
            <div className="mt-3 grid grid-cols-2 rounded-full bg-[var(--surface2)] p-1" role="tablist" aria-label={t.loginSubmit}>
              {([["password", t.loginTabPassword], ["code", t.loginTabCode]] as const).map(([k, label]) => (
                <button key={k} role="tab" aria-selected={tab === k}
                  className={`h-8 rounded-full text-sm transition ${tab === k ? "bg-[var(--surface)] font-semibold shadow-sm" : "text-[var(--dim)]"}`}
                  onClick={() => { setTab(k); setError(""); setNotice(""); }}>
                  {label}
                </button>
              ))}
            </div>
          )}

          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-red-500/10 px-3 py-1.5 text-sm font-medium leading-relaxed text-red-700 dark:text-red-300">{error}</p>
          )}
          {notice && (
            <p role="status" className="mt-3 rounded-lg bg-emerald-500/10 px-3 py-1.5 text-sm font-medium leading-relaxed text-emerald-700 dark:text-emerald-300">{notice}</p>
          )}

          <div className="mt-3 space-y-2.5">
            {mode === "register" && (
              <AuthField label={t.registerName}>
                <input {...FIELDS.register.name} aria-label={t.registerName} autoComplete="name"
                  className={authInputCls} placeholder={t.registerNamePh} value={name}
                  onChange={(e) => setName(e.target.value)} />
              </AuthField>
            )}
            <AuthField label={mode === "login" && tab === "password" ? t.loginAccount : t.loginCodeTarget}>
                <input {...FIELDS.login.account} aria-label={mode === "login" && tab === "password" ? t.loginAccount : t.loginCodeTarget}
                  autoComplete="username" className={authInputCls}
                  placeholder={mode === "login" && tab === "password" ? t.loginAccountPh : t.loginCodeTargetPh}
                  value={account} onChange={(e) => setAccount(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && mode === "login" && tab === "password") void submitPassword(); }} />
            </AuthField>

            {mode === "login" && tab === "password" && (
              <>
                {passwordInput(t.loginPassword, password, setPassword, t.loginPasswordPh, "current-password", () => void submitPassword())}
                <div className="flex items-center justify-between gap-3">
                  <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--dim)]">
                    <input type="checkbox" checked={remember} aria-label={t.loginRemember}
                      className="h-4 w-4 accent-[var(--accent)]"
                      onChange={(e) => setRemember(e.target.checked)} />
                    {t.loginRemember}
                  </label>
                  <button type="button" className="text-sm font-medium text-[var(--accent)]"
                    onClick={() => switchMode("forgot")}>{t.loginForgot}</button>
                </div>
                <button type="button" disabled={busy || statusLoading}
                  className="h-9 w-full rounded-lg bg-[var(--accent-bg)] text-[15px] font-semibold text-[var(--on-accent)] shadow-sm transition hover:brightness-110 disabled:opacity-50"
                  onClick={() => void submitPassword()}>
                  {busy ? t.loginSubmitting : t.loginSubmit}
                </button>
                {(status?.quickLoginWechatEnabled || status?.quickLoginQqEnabled) && (
                  <section aria-label={t.quickLogin} className="pt-1">
                    <div className="flex items-center gap-3" aria-hidden>
                      <span className="h-px flex-1 bg-[var(--border)]" />
                      <span className="text-xs font-medium text-[var(--dim)]">{t.quickLogin}</span>
                      <span className="h-px flex-1 bg-[var(--border)]" />
                    </div>
                    <div className="mt-2 flex items-start justify-center gap-6">
                      {status.quickLoginWechatEnabled && (
                        <button type="button" aria-label={t.quickLoginWechat} disabled={busy || statusLoading}
                          className="group flex w-14 flex-col items-center gap-0.5 rounded-xl py-0.5 text-xs font-medium text-[var(--text)] outline-none transition hover:bg-[var(--surface2)] focus-visible:ring-4 focus-visible:ring-emerald-500/20 disabled:opacity-50"
                          onClick={() => startQuickLogin("wechat")}>
                          <QuickLoginIcon provider="wechat" />
                          <span>{t.quickLoginWechatName}</span>
                        </button>
                      )}
                      {status.quickLoginQqEnabled && (
                        <button type="button" aria-label={t.quickLoginQq} disabled={busy || statusLoading}
                          className="group flex w-14 flex-col items-center gap-0.5 rounded-xl py-0.5 text-xs font-medium text-[var(--text)] outline-none transition hover:bg-[var(--surface2)] focus-visible:ring-4 focus-visible:ring-sky-500/20 disabled:opacity-50"
                          onClick={() => startQuickLogin("qq")}>
                          <QuickLoginIcon provider="qq" />
                          <span>{t.quickLoginQqName}</span>
                        </button>
                      )}
                    </div>
                    {quickProvider === "wechat" && status.wechatConfigured && (
                      <div className="mt-2 space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-4">
                        <div id="login-wechat-qr" className="mx-auto flex min-h-[180px] items-center justify-center overflow-hidden rounded-xl bg-white" />
                        <p className="text-center text-sm font-medium">{t.wechatScanTip}</p>
                        <AuthField label={t.wechatCodeLabel}>
                          <input {...FIELDS.quickLogin.code} aria-label={t.wechatCodeLabel} className={authInputCls} value={quickCode}
                            onChange={(e) => setQuickCode(e.target.value)} />
                        </AuthField>
                        <button type="button" disabled={busy}
                          className="h-9 w-full rounded-lg bg-[#07c160] text-[15px] font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
                          onClick={() => void submitWechatQuickCode()}>
                          {busy ? t.loginSubmitting : t.quickLoginWechatComplete}
                        </button>
                      </div>
                    )}
                  </section>
                )}
              </>
            )}

            {mode === "login" && tab === "code" && (
              <>
                {codeRow("login")}
                {(isPhone || isEmail) && channelConfigured === false && (
                  <p className="text-[13px] leading-relaxed text-amber-700 dark:text-amber-300">
                    {isPhone ? "短信发送服务未配置，验证码暂不可用，请改用密码登录或联系管理员配置。" : "邮箱发送服务未配置，验证码暂不可用，请改用密码登录或联系管理员配置。"}
                  </p>
                )}
                <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--dim)]">
                  <input type="checkbox" checked={remember} aria-label={t.loginRemember}
                    className="h-4 w-4 accent-[var(--accent)]"
                    onChange={(e) => setRemember(e.target.checked)} />
                  {t.loginRemember}
                </label>
                <button type="button" disabled={busy}
                  className="h-9 w-full rounded-lg bg-[var(--accent-bg)] text-[15px] font-semibold text-[var(--on-accent)] shadow-sm transition hover:brightness-110 disabled:opacity-50"
                  onClick={() => void submitCode()}>
                  {busy ? t.loginSubmitting : t.loginCodeSubmit}
                </button>
              </>
            )}

            {mode === "register" && (
              <>
                {codeRow("register")}
                {(isPhone || isEmail) && channelConfigured === false && (
                  <p className="text-[13px] leading-relaxed text-[var(--dim)]">
                    验证码发送服务未配置，本次注册用密码开通；配置后注册需验码。
                  </p>
                )}
                {passwordInput(t.registerPassword, password, setPassword, t.loginPasswordPh, "new-password")}
                {passwordInput(t.registerConfirm, confirmPassword, setConfirmPassword, t.loginPasswordPh, "new-password", () => void submitRegister())}
                <button type="button" disabled={busy}
                  className="h-9 w-full rounded-lg bg-[var(--accent-bg)] text-[15px] font-semibold text-[var(--on-accent)] shadow-sm transition hover:brightness-110 disabled:opacity-50"
                  onClick={() => void submitRegister()}>
                  {busy ? t.registerSubmitting : t.registerSubmit}
                </button>
              </>
            )}

            {mode === "forgot" && (
              <>
                {codeRow("reset")}
                {(isPhone || isEmail) && channelConfigured === false && (
                  <p className="text-[13px] leading-relaxed text-amber-700 dark:text-amber-300">
                    验证码发送服务未配置，暂时无法自助找回密码。请联系管理员在成员管理中重置密码，或配置发送服务后重试。
                  </p>
                )}
                {passwordInput(t.forgotNewPassword, password, setPassword, t.loginPasswordPh, "new-password")}
                {passwordInput(t.registerConfirm, confirmPassword, setConfirmPassword, t.loginPasswordPh, "new-password", () => void submitForgot())}
                <button type="button" disabled={busy}
                  className="h-9 w-full rounded-lg bg-[var(--accent-bg)] text-[15px] font-semibold text-[var(--on-accent)] shadow-sm transition hover:brightness-110 disabled:opacity-50"
                  onClick={() => void submitForgot()}>
                  {busy ? t.forgotSubmitting : t.forgotSubmit}
                </button>
              </>
            )}
          </div>

          <p className="mt-3 text-center text-sm text-[var(--dim)]">
            {mode === "login" ? (
              status?.allowOpenRegistration ? (
                <>{t.loginNoAccount}
                  <button type="button" className="ml-1 font-semibold text-[var(--accent)]"
                    onClick={() => switchMode("register")}>{t.loginRegister}</button>
                </>
              ) : null
            ) : (
              <>{mode === "register" ? t.registerHasAccount : ""}
                <button type="button" className="ml-1 font-semibold text-[var(--accent)]"
                  onClick={() => switchMode("login")}>{t.registerBackLogin}</button>
              </>
            )}
          </p>
        </section>
      </div>
    </div>
  );
}

/* 首次登录强制改密：初始密码不改，进不了工作台 */
function ForceChangePassword({ user, brandName, onDone, onLogout }: {
  user: CurrentUser; brandName: string; onDone: () => void; onLogout: () => void;
}) {
  const { t } = useLocale();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setError("");
    if (!currentPassword) { setError(t.authErrPassword); return; }
    if (newPassword.length < 8) { setError(t.authErrPasswordShort); return; }
    if (newPassword !== confirmPassword) { setError(t.authErrPasswordMismatch); return; }
    setBusy(true);
    try {
      await api.changeAccountPassword({ currentPassword, newPassword, confirmPassword });
      onDone();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t.opFail);
    } finally { setBusy(false); }
  };
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-4 py-8 text-[var(--text)]">
      <section aria-label={t.forceChangeTitle}
        className="w-full max-w-[440px] rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[0_18px_50px_rgba(22,35,63,0.12)] sm:p-8">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-[var(--dim)]">{brandName}</p>
            <h1 className="mt-1 text-2xl font-bold">{t.forceChangeTitle}</h1>
          </div>
          <LanguageSwitch />
        </div>
        <p className="mt-3 rounded-xl bg-amber-500/12 px-3.5 py-2.5 text-sm leading-relaxed text-amber-800 dark:text-amber-200">
          {t.forceChangeBody}
        </p>
        <p className="mt-4 text-sm text-[var(--dim)]">
          {user.name} · {user.username} · {user.role === "admin" ? t.roleAdmin : t.roleAgent}
        </p>
        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-red-500/10 px-3.5 py-2.5 text-sm font-medium text-red-700 dark:text-red-300">{error}</p>
        )}
        <div className="mt-5 space-y-4">
          <AuthField label={t.forceChangeCurrent}>
            <input {...FIELDS.changeAccountPassword.currentPassword} aria-label={t.forceChangeCurrent} type="password" autoComplete="current-password"
              className={authInputCls} value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)} />
          </AuthField>
          <AuthField label={t.forgotNewPassword}>
            <input {...FIELDS.changeAccountPassword.newPassword} aria-label={t.forgotNewPassword} type="password" autoComplete="new-password"
              className={authInputCls} value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)} />
          </AuthField>
          <AuthField label={t.registerConfirm}>
            <input {...FIELDS.changeAccountPassword.confirmPassword} aria-label={t.registerConfirm} type="password" autoComplete="new-password"
              className={authInputCls} value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) void submit(); }} />
          </AuthField>
          <button type="button" disabled={busy}
            className="h-11 w-full rounded-xl bg-[var(--accent-bg)] text-[15px] font-semibold text-[var(--on-accent)] shadow-sm transition hover:brightness-110 disabled:opacity-50"
            onClick={() => void submit()}>
            {busy ? t.loginSubmitting : t.forceChangeSubmit}
          </button>
          <button type="button" disabled={busy}
            className="h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-medium disabled:opacity-50"
            onClick={onLogout}>
            {t.logout}
          </button>
        </div>
      </section>
    </div>
  );
}

/* ---------------- 微信快捷登录（网站扫码） ----------------
   按微信开放平台「网站应用微信登录开发指南」内嵌二维码方式：
   引入 wxLogin.js，new WxLogin({id, appid, scope:'snsapi_login', redirect_uri, state, style, href})。
   appid / redirect_uri 从「设置 → 快捷登录」读取；渠道关闭或未配置时明确提示不可用。
   AppSecret 只存服务端，换 code 走服务端动作 wechatLoginExchange。 */
declare global {
  interface Window {
    WxLogin?: new (options: {
      id: string; appid: string; scope: string; redirect_uri: string;
      state: string; style: string; href: string;
    }) => unknown;
  }
}
function WeChatLogin({ settings, goSettings, toast }: {
  settings: Settings; goSettings: () => void; toast: (t: string) => void;
}) {
  const { t } = useLocale();
  const [showQr, setShowQr] = useState(false);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [result, setResult] = useState("");
  const configured = Boolean(settings.quickLoginWechatEnabled && settings.wechatAppId && settings.hasWechatSecret && settings.wechatRedirectUri);
  const [state] = useState(() => crypto.randomUUID());
  useEffect(() => {
    if (!showQr || !configured) return;
    const render = () => {
      const el = document.getElementById("wechat-login-qr");
      if (el && window.WxLogin) {
        el.innerHTML = "";
        new window.WxLogin({
          id: "wechat-login-qr",
          appid: settings.wechatAppId,
          scope: "snsapi_login",
          redirect_uri: encodeURIComponent(settings.wechatRedirectUri),
          state,
          style: "",
          href: "",
        });
      }
    };
    if (window.WxLogin) { render(); return; }
    const script = document.createElement("script");
    script.src = "https://res.wx.qq.com/connect/zh_CN/htmledition/js/wxLogin.js";
    script.onload = render;
    script.onerror = () => toast(t.wechatNotConfigured);
    document.body.appendChild(script);
  }, [showQr, configured, settings.wechatAppId, settings.wechatRedirectUri, state, t, toast]);
  const exchange = useMutation({
    mutationFn: () => api.wechatLoginExchange({ code: code.trim(), state }),
    onSuccess: (r) => setResult(r.ok
      ? `已获取微信用户信息：${r.nickname || r.openid}${r.unionid ? `（unionid ${r.unionid}）` : ""}`
      : r.error),
    onError: (e) => setResult(e instanceof Error && e.message ? e.message : t.opFail),
  });
  return (
    <div className="mx-auto max-w-md px-4 pb-10 pt-safe">
      <div className="pt-8 text-center">
        <h1 className="text-xl font-bold">{settings.brandName}</h1>
        <p className="mt-1 text-sm text-[var(--dim)]">{t.wechatLoginHint}</p>
      </div>
      <div className="mt-6 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        {!settings.quickLoginWechatEnabled ? (
          <div className="text-center">
            <p role="alert" className="rounded-lg bg-amber-500/10 px-3 py-2 text-left text-sm leading-relaxed text-amber-800 dark:text-amber-200">
              微信快捷登录已在后台关闭，登录页不会显示微信图标。
            </p>
            <button className={`${btnCls} mt-4`} onClick={goSettings}>{t.navSettings}</button>
          </div>
        ) : !showQr ? (
          <button className="w-full rounded-full bg-[#07c160] px-4 py-3 text-base font-semibold text-white"
            onClick={() => setShowQr(true)}>
            {t.wechatLogin}
          </button>
        ) : configured ? (
          <div className="text-center">
            <div id="wechat-login-qr" className="mx-auto flex min-h-[280px] items-center justify-center" />
            <p className="mt-2 text-sm text-[var(--dim)]">{t.wechatScanTip}</p>
          </div>
        ) : (
          <div className="text-center">
            <div aria-label={t.wechatQrPlaceholder}
              className="mx-auto flex h-[220px] w-[220px] items-center justify-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface2)] px-4 text-center text-sm text-[var(--dim)]">
              {t.wechatQrPlaceholder}
            </div>
            <p role="alert" className="mt-4 rounded-lg bg-amber-500/10 px-3 py-2 text-left text-sm leading-relaxed text-amber-800 dark:text-amber-200">
              {t.wechatNotConfigured}
            </p>
            <button className={`${btnCls} mt-4`} onClick={goSettings}>{t.navSettings}</button>
          </div>
        )}
        <div className="mt-6 space-y-2 border-t border-[var(--border)] pt-4">
          <Field label={t.wechatCodeLabel}>
            <input {...FIELDS.wechatLoginExchange.code} aria-label={t.wechatCodeLabel} className={inputCls} value={code}
              onChange={(e) => { setCode(e.target.value); setCodeError(""); }} placeholder="code" />
            {codeError && <span role="alert" className="mt-1 block text-xs text-red-600">{codeError}</span>}
          </Field>
          <button className={`${ghostCls} w-full`} disabled={exchange.isPending}
            onClick={() => { if (!code.trim()) { setCodeError("请先填写授权 code"); return; } exchange.mutate(); }}>
            {t.wechatExchange}
          </button>
          <p className="text-xs leading-relaxed text-[var(--dim)]">{t.wechatExchangeHint}</p>
          {result && <p role="status" className="rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm">{result}</p>}
        </div>
      </div>
    </div>
  );
}

/* ---------------- 在线更新（接口层） ----------------
   显示当前版本与更新时间、检查更新、历史更新记录。未配置更新服务器时
   明确提示「未配置更新服务，当前为内置版本」，不伪造下载/安装成功。 */
function UpdatePanel({ settings, toast, invalidate, showServerConfig = false }: {
  settings: Settings; toast: (t: string) => void; invalidate: () => void; showServerConfig?: boolean;
}) {
  const versionQ = useQuery({ queryKey: ["versionInfo"], queryFn: () => api.getVersionInfo({}) });
  const [checkResult, setCheckResult] = useState<Awaited<ReturnType<typeof api.checkUpdate>> | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [serverUrl, setServerUrl] = useState(settings.updateServerUrl);
  useEffect(() => { setServerUrl(settings.updateServerUrl); }, [settings.updateServerUrl]);
  const [channel, setChannel] = useState<Settings["updateChannel"]>(settings.updateChannel);
  useEffect(() => { setChannel(settings.updateChannel); }, [settings.updateChannel]);
  const [autoInstall, setAutoInstall] = useState(settings.updateAutoInstall);
  useEffect(() => { setAutoInstall(settings.updateAutoInstall); }, [settings.updateAutoInstall]);
  const check = useMutation({
    mutationFn: () => api.checkUpdate({}),
    onSuccess: (r) => {
      setCheckResult(r);
      toast(r.status === "update_available" ? `发现新版本 ${r.latestVersion}` : r.message);
    },
    onError: () => toast("检查更新失败，请重试"),
  });
  const apply = useMutation({
    mutationFn: (version: string) => api.applyUpdate({ version }),
    onSuccess: (r) => toast(r.message),
    onError: () => toast("更新失败，请重试"),
  });
  const saveServer = useMutation({
    mutationFn: () => api.saveSettings({ settings: { ...settings, updateServerUrl: serverUrl.trim(), updateChannel: channel, updateAutoInstall: autoInstall } }),
    onSuccess: () => { toast("更新设置已保存"); setCheckResult(null); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "保存失败，请重试"),
  });
  const info = versionQ.data;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm">
          当前版本 <span className="font-bold num">{info ? `v${info.currentVersion}` : "…"}</span>
          {info && <span className="text-[var(--dim)]"> · 更新时间 {info.updatedAt}</span>}
        </p>
        <span className="ml-auto flex flex-wrap gap-2">
          <button className={btnCls} disabled={check.isPending} onClick={() => check.mutate()}>
            {check.isPending ? "检查中…" : "检查更新"}
          </button>
          <button className={ghostCls} aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)}>
            更新记录
          </button>
        </span>
      </div>
      {checkResult && (
        <div role="status" className={`rounded-xl p-3 text-sm leading-relaxed ${
          checkResult.status === "update_available"
            ? "bg-[var(--accent)]/10 text-[var(--text)]"
            : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
          {checkResult.status === "not_configured" && <p>未配置更新服务，当前为内置版本（v{checkResult.currentVersion}）。配置更新服务器地址后才能在线检查与升级。</p>}
          {checkResult.status === "up_to_date" && <p>已是最新版本（v{checkResult.currentVersion}）。</p>}
          {checkResult.status === "error" && <p>{checkResult.message}</p>}
          {checkResult.status === "update_available" && (
            <>
              <p className="font-semibold">发现新版本 v{checkResult.latestVersion}（当前 v{checkResult.currentVersion}）</p>
              {checkResult.forced && (
                <p className="mt-1 font-semibold text-red-600 dark:text-red-400">强制更新：必须更新后才能继续使用，但不会在接待中途强行重启</p>
              )}
              {typeof checkResult.size === "number" && checkResult.size > 0 && (
                <p className="mt-1 text-xs text-[var(--dim)]">更新包约 {(checkResult.size / 1024 / 1024).toFixed(1)} MB</p>
              )}
              {checkResult.notes.length > 0 && (
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {checkResult.notes.map((n) => <li key={n}>{n}</li>)}
                </ul>
              )}
              <span className="mt-2 flex flex-wrap gap-2">
                <button className={btnCls} disabled={apply.isPending}
                  onClick={() => apply.mutate(checkResult.latestVersion)}>
                  {apply.isPending ? "更新中…" : "立即更新"}
                </button>
                {!checkResult.forced && (
                  <button className={ghostCls} onClick={() => setCheckResult(null)}>忽略本次</button>
                )}
              </span>
            </>
          )}
        </div>
      )}
      {showServerConfig && (
        <div className="space-y-2 rounded-xl bg-[var(--surface2)] p-3">
          <Field label="更新服务器地址（聚众客服更新服务，公网 https）">
            <input {...FIELDS.saveSettings.settings.updateServerUrl} aria-label="更新服务器地址" className={inputCls} value={serverUrl}
              placeholder="https://updates.你的域名.com"
              onChange={(e) => setServerUrl(e.target.value)} />
          </Field>
          <div>
            <span className="mb-1 block text-xs font-medium text-[var(--dim)]">更新渠道</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="更新渠道">
              {([["stable", "正式版"], ["beta", "内测版"]] as const).map(([value, label]) => (
                <button key={value} type="button" aria-pressed={channel === value}
                  className={`min-h-11 rounded-lg border px-4 py-2 text-sm ${channel === value
                    ? "border-[var(--accent)] bg-[var(--accent-bg)] font-medium text-[var(--on-accent)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"}`}
                  onClick={() => setChannel(value)}>
                  {label}<span className="ml-1.5 text-xs opacity-75">{value}</span>
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">内测渠道同时接收正式版与内测版更新</p>
          </div>
          <div>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={autoInstall} aria-label="自动安装"
                onChange={(e) => setAutoInstall(e.target.checked)} />
              自动安装
            </label>
            <p className="text-xs leading-relaxed text-[var(--dim)]">
              开启后，有新版时系统只在无进行中对话且凌晨 03:00–05:00 才自动安装；默认关闭，只下载、不自动装，等管理员点“立即更新”。维护期/试用到期后在线更新停止：手动检查与定时检查都不再查询、下载或安装，续费或录入授权码后恢复
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className={ghostCls}
              disabled={saveServer.isPending
                || (serverUrl.trim() === settings.updateServerUrl
                  && channel === settings.updateChannel
                  && autoInstall === settings.updateAutoInstall)}
              onClick={() => saveServer.mutate()}>保存更新设置</button>
            <p className="text-xs leading-relaxed text-[var(--dim)]">
              {settings.updateServerUrl
                ? "已配置更新服务，检查更新将查询该更新服务的版本。"
                : "未配置更新服务，当前为内置版本；填入真实更新服务器地址后才能在线升级。"}
            </p>
          </div>
        </div>
      )}
      {showHistory && info && (
        <div className="space-y-3">
          <h3 className="text-sm font-bold">历史版本</h3>
          {info.history.map((h) => (
            <article key={h.version} className="rounded-xl border border-[var(--border)] p-3">
              <p className="text-sm font-semibold num">v{h.version}
                <span className="ml-2 text-xs font-normal text-[var(--dim)]">{h.date}</span>
                {h.version === info.currentVersion && (
                  <span className="ml-2 rounded-full bg-[var(--accent)]/10 px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">当前版本</span>
                )}
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm leading-relaxed text-[var(--dim)]">
                {h.notes.map((n) => <li key={n}>{n}</li>)}
              </ul>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- 手机「我的」 ---------------- */

/* 账号状态卡（v2.8.5）：授权/坐席/AI 额度/未读通知总览，
   与工作台横幅同一服务端口径；管理员可在此发布系统通知。 */
function AccountStatusCard({ currentUser, toast, invalidate, go }: {
  currentUser: CurrentUser; toast: (t: string) => void;
  invalidate: () => void; go: (v: View) => void;
}) {
  const q = useQuery({
    queryKey: ["accountStatusOverview"],
    queryFn: () => api.getAccountStatusOverview({}),
    refetchInterval: 30000,
  });
  const d = q.data;
  const [showPublish, setShowPublish] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [severity, setSeverity] = useState<"info" | "warn" | "critical">("info");
  const [audience, setAudience] = useState<"all" | "admin">("all");
  const publish = useMutation({
    mutationFn: () => api.publishSystemNotice({ title: title.trim(), body: body.trim(), severity, audience }),
    onSuccess: () => {
      toast("系统通知已发布"); setTitle(""); setBody(""); setShowPublish(false); invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "发布失败，请重试"),
  });
  /* v2.8.7 审计修复：此前管理员只能发布系统通知、前端无下线入口
     （服务端 deactivateSystemNotice 已有），发错只能等过期。发布
     面板内列出生效中的人工通知并可下线，派生通知由状态自动管理
     不在此下线（v3.7.7 起状态恢复后自动下线、不再残留未读）。 */
  const noticesQ = useQuery({
    queryKey: ["systemNotices", "admin-manage"],
    /* v3.0.3：按人工类型服务端筛选——此前从未读优先窗口前端过滤，
       更早已读人工通知被挤出后无从下线。 */
    queryFn: () => api.listSystemNotices({ kind: "manual" }),
    enabled: showPublish && currentUser.role === "admin",
  });
  const deactivate = useMutation({
    mutationFn: (id: number) => api.deactivateSystemNotice({ id }),
    onSuccess: () => { toast("系统通知已下线"); void noticesQ.refetch(); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "下线失败，请重试"),
  });
  const manualNotices = (noticesQ.data?.items ?? []).filter((n) => n.kind === "manual");
  if (!d) return null;
  const cls = d.severity === "critical"
    ? "border-red-500/30 bg-red-500/8 text-red-700 dark:text-red-300"
    : d.severity === "warn"
      ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200"
      : "border-emerald-500/25 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300";
  return (
    <section aria-label="账号状态" className={`mt-4 rounded-2xl border px-4 py-3.5 ${cls}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[15px] font-semibold">账号状态</h2>
        <span className="text-xs opacity-80">
          {d.severity === "critical" ? "需立即处理" : d.severity === "warn" ? "临期提醒" : "正常"}
        </span>
        {currentUser.role === "admin" && (
          <span className="ml-auto flex gap-2">
            <button className="text-xs font-semibold underline" onClick={() => go("settings")}>去设置处理</button>
            <button className="text-xs font-semibold underline" aria-expanded={showPublish}
              onClick={() => setShowPublish(!showPublish)}>发布系统通知</button>
          </span>
        )}
      </div>
      <p className="mt-1 text-sm leading-relaxed">{d.headline}</p>
      {d.hints.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-[13px] leading-relaxed">
          {d.hints.map((h, i) => <li key={i}>· {h.text}</li>)}
        </ul>
      )}
      <p className="mt-1.5 text-xs opacity-80">
        AI 额度：{d.aiQuota.mode === "pack"
          ? `余额 ${d.aiQuota.balance} 条（累计发放 ${d.aiQuota.totalGranted}、已用 ${d.aiQuota.totalUsed}）`
          : `自备模型不扣额度（累计模型调用 ${d.aiQuota.totalUsed} 次）`}
        {d.unreadNotices > 0 ? ` · 未读系统通知 ${d.unreadNotices} 条` : ""}
      </p>
      {showPublish && currentUser.role === "admin" && (
        <div className="mt-3 space-y-2 rounded-xl bg-[var(--surface)] p-3 text-[var(--text)]">
          <input aria-label="通知标题" className={inputCls} maxLength={80}
            placeholder="通知标题，如：今晚 23 点短时维护" value={title}
            onChange={(e) => setTitle(e.target.value)} />
          <textarea aria-label="通知正文" className={`${inputCls} resize-none`} rows={3} maxLength={1000}
            placeholder="通知正文（可选）" value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <select aria-label="通知级别" className={inputCls + " w-auto"} value={severity}
              onChange={(e) => setSeverity(e.target.value as typeof severity)}>
              <option value="info">普通</option><option value="warn">重要</option><option value="critical">紧急</option>
            </select>
            <select aria-label="通知范围" className={inputCls + " w-auto"} value={audience}
              onChange={(e) => setAudience(e.target.value as typeof audience)}>
              <option value="all">全体客服</option><option value="admin">仅管理员</option>
            </select>
            <button className={btnCls} disabled={!title.trim() || publish.isPending}
              onClick={() => publish.mutate()}>{publish.isPending ? "发布中…" : "发布"}</button>
          </div>
          <p className="text-xs opacity-70">账号/授权/AI 额度等状态派生通知由系统按真实状态自动生成，状态恢复后自动下线、不再计未读；下方人工通知需手动下线。</p>
          {noticesQ.data?.truncated && (
            <p className="text-xs text-amber-600">生效中的人工通知共 {noticesQ.data.total} 条，仅显示最近 {noticesQ.data.limit} 条，更早人工通知不在下方列表。</p>
          )}
          {manualNotices.length > 0 && (
            <div className="border-t border-[var(--border)] pt-2">
              <p className="text-xs font-semibold opacity-80">生效中的人工通知（可下线）</p>
              <ul className="mt-1.5 space-y-1.5">
                {manualNotices.map((n) => (
                  <li key={n.id} className="flex items-center gap-2 text-[13px]">
                    <span className="min-w-0 flex-1 truncate">{n.title}
                      <span className="opacity-60">（{n.audience === "admin" ? "仅管理员" : "全体客服"}）</span>
                    </span>
                    <button className="shrink-0 text-xs font-semibold underline"
                      disabled={deactivate.isPending}
                      onClick={() => deactivate.mutate(n.id)}>下线</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Mine({ settings, currentUser, go, toast, invalidate, notifications, setNotifications, onLogout }: {
  settings: Settings; conversations: Conv[]; currentUser: CurrentUser; go: (v: View) => void;
  toast: (t: string) => void; invalidate: () => void;
  notifications: SysNotification[]; setNotifications: (list: SysNotification[], opts?: { bulk?: boolean }) => void;
  onLogout: () => void;
}) {
  const [showNotifications, setShowNotifications] = useState(false);
  const unreadNotifications = notifications.filter((n) => !n.read).length;
  const { t } = useLocale();
  const me = settings.agents.find((a) => a.name === currentUser.agentName);
  // 今日接待/待处理工单按服务端真实记录计算（演示数据不计入），口径见卡片小字
  const summaryQ = useQuery({
    queryKey: ["mySummary"],
    queryFn: () => api.mySummary({ timeZone: viewerTimeZone() }),
    refetchInterval: 10000,
  });
  const todayCount = summaryQ.data?.todayHandled ?? 0;
  const openTickets = summaryQ.data?.openTickets ?? 0;
  const [showUpdate, setShowUpdate] = useState(false);
  const toggleOnline = useMutation({
    mutationFn: () => api.setMyPresence({ presence: me?.presence === "offline" || !me ? "online" : "offline" }),
    onSuccess: () => { toast(me?.online ? t.exitedToast : t.resumedToast); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : t.opFail),
  });
  const allMenu: { key: View; label: string; icon: string; hint: string }[] = [
    { key: "workbench", label: t.navChats, icon: "chat", hint: t.hintChats },
    { key: "visitors", label: t.navVisitors, icon: "eye", hint: t.hintVisitors },
    { key: "tickets", label: t.navTickets, icon: "ticket", hint: t.hintTickets },
    { key: "customers", label: t.navCustomers, icon: "users", hint: t.hintCustomers },
    { key: "funds", label: "交易资金", icon: "wallet", hint: "订单、售后退款/扣款与资金账本" },
    { key: "stats", label: t.navStats, icon: "chart", hint: t.hintStats },
    { key: "qa", label: "质检中心", icon: "shield", hint: "抽检、复核与服务评分报表" },
    { key: "knowledge", label: t.navKnowledge, icon: "book", hint: t.hintKnowledge },
    { key: "visitor", label: t.visitorPreview, icon: "window", hint: t.hintVisitor },
    { key: "docs", label: t.navDocs, icon: "code", hint: t.hintDocs },
    { key: "settings", label: t.navSettings, icon: "gear", hint: t.hintSettings },
    { key: "account", label: t.accountSecurity, icon: "user", hint: "手机号 / 邮箱 / 登录密码" },
    { key: "login", label: t.wechatLogin, icon: "bolt", hint: t.wechatLoginHint },
  ];
  const menu = currentUser.role === "admin" ? allMenu
    : allMenu.filter((m) => ["workbench", "visitors", "tickets", "funds", "stats", "account"].includes(m.key));
  return (
    <div className="mx-auto max-w-2xl px-4 pb-10 pt-safe">
      <div className="flex items-center gap-3.5 pt-6">
        <span className="relative">
          <Avatar name={currentUser.agentName} size={56} className="max-md:rounded-[18px]" />
          <span className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-[var(--bg)] ${me?.online ? "bg-green-500" : "bg-gray-400"}`} />
        </span>
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold">{currentUser.name}</h1>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            {currentUser.role === "admin" ? t.roleAdmin : t.roleAgent} · {currentUser.username}
            {me?.group ? ` · ${me.group}` : ""} · {me?.online ? t.online : t.offline}
            {settings.aiMode === "off" ? ` · ${t.aiOff}` : ` · ${t.aiOnlineNamed(settings.aiName)}`}
          </p>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <button onClick={() => go("workbench")} aria-label={t.todayAria(todayCount)}
          className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-4 text-left active:bg-[var(--surface2)]">
          <span className="block text-[26px] font-bold leading-none num">{summaryQ.data ? todayCount : summaryQ.isError ? "—" : "…"}</span>
          <span className="mt-1.5 block text-[13px] text-[var(--dim)]">{t.todayHandled}</span>
          <span className="mt-1 block text-[11px] leading-snug text-[var(--dim)]">{t.todayHandledNote}</span>
        </button>
        <button onClick={() => go("tickets")} aria-label={t.ticketsAria(openTickets)}
          className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-4 text-left active:bg-[var(--surface2)]">
          <span className="block text-[26px] font-bold leading-none num">{summaryQ.data ? openTickets : summaryQ.isError ? "—" : "…"}</span>
          <span className="mt-1.5 block text-[13px] text-[var(--dim)]">{t.openTickets}</span>
          <span className="mt-1 block text-[11px] leading-snug text-[var(--dim)]">{t.openTicketsNote}</span>
        </button>
      </div>

      <AccountStatusCard currentUser={currentUser} toast={toast} invalidate={invalidate} go={go} />
      <div className="mt-4 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
        <button onClick={() => setShowNotifications(!showNotifications)} aria-expanded={showNotifications}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-[var(--surface2)]">
          <span className="relative flex h-9 w-9 items-center justify-center rounded-[10px] bg-amber-500/10 text-amber-600">
            <Icon name="bolt" size={20} />
            {unreadNotifications > 0 && <span aria-hidden className="absolute right-1 top-1 h-2 w-2 rounded-full bg-red-500" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium">{t.sysNotifications}</span>
            <span className="block truncate text-xs text-[var(--dim)]">{t.sysNotificationsHint}</span>
          </span>
          <span className="text-[var(--dim)]"><Icon name="chevron" size={18} /></span>
        </button>
        {showNotifications && (
          <section aria-label={t.sysNotifications} className="border-t border-[var(--border)] px-4 py-3">
            {notifications.length === 0 ? (
              <p className="py-3 text-sm text-[var(--dim)]">{t.notificationsEmpty}</p>
            ) : (
              <>
                <ul className="space-y-2">
                  {notifications.map((n) => (
                    <li key={n.id}>
                      <button className="w-full rounded-xl bg-[var(--surface2)] px-3 py-2.5 text-left"
                        aria-label={`${n.title}（${n.read ? t.notificationRead : t.notificationUnread}）`}
                        onClick={() => setNotifications(notifications.map((x) => x.id === n.id ? { ...x, read: true } : x))}>
                        <span className="flex items-center gap-2">
                          {!n.read && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-red-500" />}
                          <span className={`min-w-0 flex-1 truncate text-sm ${n.read ? "text-[var(--dim)]" : "font-semibold"}`}>{n.title}</span>
                          {n.important && <span className="shrink-0 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger)]">{t.notificationImportant}</span>}
                          <span className="shrink-0 text-xs text-[var(--dim)]">{n.at}</span>
                        </span>
                        <span className="mt-1 block text-sm leading-relaxed text-[var(--dim)]">{n.body}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button className={ghostCls} disabled={unreadNotifications === 0}
                    onClick={() => setNotifications(notifications.map((n) => ({ ...n, read: true })), { bulk: true })}>{t.markAllRead}</button>
                  <button className={ghostCls} onClick={() => setNotifications([], { bulk: true })}>{t.clearNotifications}</button>
                </div>
              </>
            )}
          </section>
        )}
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
        <button onClick={() => setShowUpdate(!showUpdate)} aria-expanded={showUpdate}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-[var(--surface2)]">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-emerald-500/10 text-emerald-600">
            <Icon name="bolt" size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium">检查更新</span>
            <span className="block truncate text-xs text-[var(--dim)]">当前版本与历史更新记录</span>
          </span>
          <span className="text-[var(--dim)]"><Icon name="chevron" size={18} /></span>
        </button>
        {showUpdate && (
          <section aria-label="检查更新" className="border-t border-[var(--border)] px-4 py-3">
            <UpdatePanel settings={settings} toast={toast} invalidate={invalidate} />
          </section>
        )}
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
        {menu.map((m, i) => (
          <button key={m.key} onClick={() => go(m.key)}
            className={`flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-[var(--surface2)] ${i > 0 ? "border-t border-[var(--border)]" : ""}`}>
            <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-[var(--accent)]/10 text-[var(--accent)]"><Icon name={m.icon} size={20} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium">{m.label}</span>
              <span className="block truncate text-xs text-[var(--dim)]">{m.hint}</span>
            </span>
            <span className="text-[var(--dim)]"><Icon name="chevron" size={18} /></span>
          </button>
        ))}
        <button onClick={() => toggleOnline.mutate()} disabled={toggleOnline.isPending}
          className="flex w-full items-center gap-3 border-t border-[var(--border)] px-4 py-3.5 text-left active:bg-[var(--surface2)]">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-red-500/10 text-red-500"><Icon name="user" size={20} /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-medium">{me?.online ? t.exitReception : t.resumeOnline}</span>
            <span className="block truncate text-xs text-[var(--dim)]">{me?.online ? t.exitHint : t.resumeHint}</span>
          </span>
          <span className="text-[var(--dim)]"><Icon name="chevron" size={18} /></span>
        </button>
      </div>
      <button onClick={onLogout}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 text-[15px] font-medium text-red-600 active:bg-[var(--surface2)]">
        {t.logout}
      </button>
      <div className="mt-5 flex justify-center"><LanguageSwitch /></div>
      <p className="mt-4 text-center text-xs text-[var(--dim)]">{t.tagline}</p>
    </div>
  );
}

/* 订单号识别：优先「订单号：XXX」，其次独立的长字母数字串 */
function extractOrderNo(body: string): string | null {
  const labelled = body.match(/订单号\s*[:：]?\s*([A-Za-z0-9][A-Za-z0-9-]{5,})/);
  if (labelled?.[1]) return labelled[1];
  const bare = body.match(/\b([A-Z]{2}\d{8,}|[A-Za-z0-9]{12,})\b/);
  return bare?.[1] ?? null;
}
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* 落到兜底 */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch { return false; }
}


/* 链接识别与预览卡（v2.8.4）：消息正文里的 http/https 链接可点开；
   客服侧另抓标题/摘要/封面做预览卡（服务端公网校验+缓存），
   抓不到只显示原链接。访客侧只 linkify，不发预览请求。 */
const URL_IN_TEXT = /(https?:\/\/[^\s<>"'）】」]+)/g;
function firstUrlInText(text: string): string {
  const m = text.match(/https?:\/\/[^\s<>"'）】」]+/);
  return m ? m[0].replace(/[，。、；：！？.,;:!?]+$/, "") : "";
}
function renderTextWithLinks(text: string): ReactNode {
  const parts = text.split(URL_IN_TEXT);
  if (parts.length === 1) return text;
  return parts.map((part, i) => {
    if (!/^https?:\/\//.test(part)) return part;
    const url = part.replace(/[，。、；：！？.,;:!?]+$/, "");
    const tail = part.slice(url.length);
    return (
      <span key={i}>
        <a href={url} target="_blank" rel="noopener noreferrer"
          className="break-all font-medium text-[var(--accent)] underline decoration-[var(--accent)]/40 underline-offset-2">
          {url}
        </a>{tail}
      </span>
    );
  });
}
function LinkPreviewCard({ url }: { url: string }) {
  const q = useQuery({
    queryKey: ["linkPreview", url],
    queryFn: () => api.getLinkPreview({ url }),
    staleTime: 10 * 60 * 1000, retry: false,
  });
  const d = q.data;
  if (!d?.ok) return null;
  return (
    <a href={d.url} target="_blank" rel="noopener noreferrer"
      aria-label={`链接预览：${d.title || d.host}`}
      className="mt-1.5 flex max-w-sm gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 text-left shadow-sm transition-colors hover:bg-[var(--surface2)]">
      {d.image && (
        <img src={d.image} alt="" loading="lazy" referrerPolicy="no-referrer"
          className="h-14 w-14 shrink-0 rounded-lg object-cover"
          onError={(e) => { e.currentTarget.style.display = "none"; }} />
      )}
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-semibold text-[var(--text)]">{d.title || d.host}</span>
        {d.description && (
          <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-[var(--dim)]">{d.description}</span>
        )}
        <span className="mt-0.5 block truncate text-[11px] text-[var(--dim)]">{d.host}</span>
      </span>
    </a>
  );
}


/* 商品/订单卡片（v2.8.5）：访客带上下文咨询的结构化卡片，
   工作台与访客窗同渲染；链接新窗口打开，图片加载失败隐藏。 */
type MessageCard = NonNullable<Msg["card"]>;
function cardMoneyText(cents: number | null | undefined, currency: string): string {
  if (cents == null) return "";
  return currency === "CNY" ? yuan(cents) : `${currency} ${centsText(cents)}`;
}
function MessageCardView({ card, own }: { card: MessageCard; own: boolean }) {
  const isProduct = card.type === "product";
  const price = isProduct
    ? cardMoneyText(card.priceCents, card.currency)
    : cardMoneyText(card.amountCents, card.currency);
  const inner = (
    <div className="flex gap-3 p-3">
      {card.imageUrl ? (
        <img src={card.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer"
          className="h-16 w-16 shrink-0 rounded-lg object-cover"
          onError={(e) => { e.currentTarget.style.display = "none"; }} />
      ) : (
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)]/10 text-[var(--accent)]">
          <Icon name={isProduct ? "wallet" : "ticket"} size={26} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="shrink-0 rounded-full bg-[var(--accent)]/10 px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
            {isProduct ? "商品咨询" : "订单咨询"}
          </span>
          {!isProduct && card.statusLabel && (
            <span className="shrink-0 rounded-full bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
              {card.statusLabel}
            </span>
          )}
          {isProduct && card.stockLabel && (
            <span className="shrink-0 text-[11px] text-[var(--dim)]">{card.stockLabel}</span>
          )}
        </span>
        <span className="mt-1 line-clamp-2 block text-sm font-semibold leading-snug text-[var(--text)]">
          {isProduct ? card.title : (card.title || `订单 ${card.orderNo}`)}
        </span>
        {!isProduct && (
          <span className="mt-0.5 block truncate text-xs text-[var(--dim)] num">
            订单号 {card.orderNo}{card.placedAt ? ` · ${card.placedAt}` : ""}
          </span>
        )}
        {isProduct && card.subtitle && (
          <span className="mt-0.5 line-clamp-1 block text-xs text-[var(--dim)]">{card.subtitle}</span>
        )}
        {isProduct && card.sku && (
          <span className="mt-0.5 block truncate text-xs text-[var(--dim)]">SKU {card.sku}</span>
        )}
        {!isProduct && card.logisticsLabel && (
          <span className="mt-0.5 line-clamp-1 block text-xs text-[var(--dim)]">物流：{card.logisticsLabel}</span>
        )}
        {!isProduct && card.items.length > 0 && (
          <span className="mt-1 block space-y-0.5">
            {card.items.map((it, i) => (
              <span key={i} className="flex justify-between gap-2 text-xs text-[var(--dim)]">
                <span className="min-w-0 truncate">{it.name} ×{it.qty}</span>
                {it.priceCents != null && <span className="num shrink-0">{cardMoneyText(it.priceCents, card.currency)}</span>}
              </span>
            ))}
          </span>
        )}
        {card.attributes.length > 0 && (
          <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
            {card.attributes.map((a, i) => (
              <span key={i} className="text-xs text-[var(--dim)]">{a.label}：{a.value}</span>
            ))}
          </span>
        )}
        {price && (
          <span className="mt-1.5 flex items-baseline gap-2">
            <span className="text-base font-bold text-[var(--danger)] num">{price}</span>
            {isProduct && card.originalPriceCents != null
              && card.priceCents != null && card.originalPriceCents > card.priceCents && (
              <span className="text-xs text-[var(--dim)] line-through num">
                {cardMoneyText(card.originalPriceCents, card.currency)}
              </span>
            )}
          </span>
        )}
      </span>
    </div>
  );
  const cls = `block w-[min(320px,100%)] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-left shadow-sm ${own ? "ml-auto" : ""}`;
  return card.url ? (
    <a href={card.url} target="_blank" rel="noopener noreferrer" className={`${cls} transition-colors hover:bg-[var(--surface2)]`}
      aria-label={`${isProduct ? "商品" : "订单"}卡片：${isProduct ? card.title : card.orderNo}，点击打开`}>
      {inner}
    </a>
  ) : <div className={cls}>{inner}</div>;
}

const THREAD_PAGE = 30;
type PendingImage = { id: number; url: string; status: "sending" | "failed"; retry: () => void };
/* 文件消息（v4.1.8）：待发送文件条（发送中/失败重发，幂等键复用） */
type PendingFile = { id: number; name: string; size: number;
  status: "sending" | "failed"; retry: () => void };
function formatFileSize(bytes: number): string {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
const TRANSFER_STATUS_META: Record<ChatTransfer["status"], { label: string; tone: PillTone }> = {
  awaiting_payment: { label: "待付款", tone: "amber" },
  pending: { label: "待领取", tone: "amber" },
  claimed: { label: "已领取 · 待打款", tone: "blue" },
  returned: { label: "已退回", tone: "gray" },
  expired: { label: "已过期", tone: "gray" },
  paid: { label: "已完成", tone: "green" },
  failed: { label: "打款失败", tone: "red" },
};
/* 聊天内转账/红包卡片：状态就地更新，领取/退回按钮在卡片上 */
function TransferCard({ transfer, myRole, busy, onClaim, onReturn, isAdmin, onConfirmCollection, onPayout, demoMode = false }: {
  transfer: ChatTransfer; myRole: "visitor" | "agent"; busy: boolean;
  onClaim: (id: number) => void; onReturn: (id: number) => void;
  isAdmin?: boolean;
  // v3.9.0：演示会话存量转账不能确认收款/领取/打款，只留退回清理
  demoMode?: boolean;
  onConfirmCollection?: (id: number, collectionRef: string) => void;
  onPayout?: (id: number, payeeAccount: string) => void;
}) {
  const [collectionRef, setCollectionRef] = useState("");
  const [payeeAccount, setPayeeAccount] = useState("");
  const isRed = transfer.kind === "redpacket";
  const meta = TRANSFER_STATUS_META[transfer.status];
  const mine = transfer.senderRole === myRole;
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div className="w-[min(270px,82%)] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-sm">
        {isRed && <img src={redpacketCoverImg} alt="小聚红包封面" className="h-24 w-full object-cover object-top" loading="lazy" />}
        <div className="p-3.5">
          <div className="flex items-center gap-2">
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${isRed ? "bg-orange-500/12 text-orange-600" : "bg-[var(--accent)]/10 text-[var(--accent)]"}`}>
              <Icon name={isRed ? "envelope" : "swap"} size={18} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{isRed ? "红包" : "转账"} <span className="num">{yuan(transfer.amountCents)}</span></span>
              <span className="block truncate text-xs text-[var(--dim)]">
                {transfer.senderName} → {transfer.receiverName}{transfer.message ? ` · ${transfer.message}` : ""}
              </span>
            </span>
            <Pill tone={meta.tone}>{meta.label}</Pill>
          </div>
          {transfer.status === "failed" && transfer.failureReason && (
            <p className="mt-2 text-xs leading-relaxed text-red-600" role="alert">{transfer.failureReason}</p>
          )}
          {demoMode && (transfer.status === "awaiting_payment"
            || transfer.status === "pending" || transfer.status === "claimed"
            || transfer.status === "failed") && (
            <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
              演示会话的存量{isRed ? "红包" : "转账"}不能确认收款、领取或打款，只能由发起人退回或到期自动取消/退回。
            </p>
          )}
          {transfer.status === "pending" && (
            <div className="mt-3 flex gap-2">
              {!mine && !demoMode && (
                <button className={`${btnCls} flex-1`} disabled={busy} onClick={() => onClaim(transfer.id)}>
                  {busy ? "领取中…" : isRed ? "领取红包" : "领取转账"}
                </button>
              )}
              {mine && (
                <button className={`${ghostCls} flex-1`} disabled={busy} onClick={() => onReturn(transfer.id)}>
                  {busy ? "退回中…" : "退回"}
                </button>
              )}
            </div>
          )}
          {transfer.status === "awaiting_payment" && (
            <p className="mt-2 text-xs text-[var(--dim)]">待付款：管理员确认收款后才可领取。</p>
          )}
          {transfer.status === "awaiting_payment" && demoMode && mine && (
            <div className="mt-2 flex gap-2">
              <button className={`${ghostCls} flex-1`} disabled={busy} onClick={() => onReturn(transfer.id)}>
                {busy ? "退回中…" : "退回清理"}
              </button>
            </div>
          )}
          {transfer.status === "awaiting_payment" && !demoMode && myRole === "agent" && isAdmin && onConfirmCollection && (
            <div className="mt-2 flex gap-2">
              <input aria-label="渠道收款交易号" className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-sm"
                value={collectionRef} onChange={(e) => setCollectionRef(e.target.value)} placeholder="渠道收款交易号（大小写/空格/全角半角/零宽不敏感）" />
              <button className={btnCls} disabled={busy || !collectionRef.trim()}
                onClick={() => onConfirmCollection(transfer.id, collectionRef.trim())}>确认收款</button>
            </div>
          )}
          {transfer.status === "claimed" && (
            <p className="mt-2 text-xs text-[var(--dim)]">已领取，等待管理员执行打款到账。</p>
          )}
          {(transfer.status === "claimed" || transfer.status === "failed") && !demoMode && myRole === "agent" && isAdmin && onPayout && (
            <div className="mt-2 flex gap-2">
              <input aria-label="收款方账号" className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-sm"
                value={payeeAccount} onChange={(e) => setPayeeAccount(e.target.value)} placeholder="收款方支付宝账号/openid" />
              <button className={btnCls} disabled={busy || !payeeAccount.trim()}
                onClick={() => onPayout(transfer.id, payeeAccount.trim())}>执行打款</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
function timeDividerLabel(iso: string, locale: Locale): string {
  const d = new Date(iso);
  const now = new Date();
  const hm = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return hm;
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `昨天 ${hm}`;
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString(locale, sameYear
    ? { month: "numeric", day: "numeric" }
    : { year: "numeric", month: "numeric", day: "numeric" }) + " " + hm;
}
/* 聊天流（访客窗与工作台共用）：己方品牌蓝浅底、对方浅灰白底，圆角 12px+；
   头像只在换人时出现（访客/AI 用小聚主形象，客服用真实头像照片）；
   跨天或间隔 30 分钟以上插入居中时间分隔；系统消息居中灰色小字；
   图片消息圆角缩略图点开放大；转账/红包卡片按时间并入聊天流。 */
type TranslateResult = { status: "disabled" | "not_configured" | "ok" | "failed"; translatedText: string; message: string };
function Thread({ messages, agentLabel, threadKey, toast, onRetry, perspective = "agent",
  visitorName = "", transfers = [], transferBusy = false, onClaimTransfer, onReturnTransfer,
  isAdmin = false, onConfirmCollection, onPayoutTransfer, demoMode = false,
  pendingImages = [], pendingFiles = [], onQuote, onRecall, onTranslate, translateLabels,
  onAiFeedback, aiFeedbackLabels, fileLabels, readReceipt }: {
  messages: Msg[]; agentLabel: string; threadKey?: number | null;
  toast?: (t: string) => void; onRetry?: (messageId: number) => void;
  onQuote?: (q: QuoteTarget) => void; onRecall?: (messageId: number) => void;
  /* 双向翻译（v2.8.0）：对方文本消息下「翻译/原文」切换；未开启/
     未配置时服务端如实回状态，界面 toast 明示且保持原文。 */
  onTranslate?: (messageId: number) => Promise<TranslateResult>;
  translateLabels?: { translate: string; showOriginal: string; translating: string;
    disabledMsg: string; notConfiguredMsg: string; failedMsg: string };
  /* AI 回答反馈（v4.1.7）：访客对知识库/引导流程 AI 回答点
     有帮助/没解决（资格认服务端 aiFeedbackEligible）；没解决在
     AI 接待中转人工。客服侧不传此回调，只看反馈结果标记。 */
  onAiFeedback?: (messageId: number, feedback: "helpful" | "unhelpful") =>
    Promise<{ transferred: boolean }>;
  aiFeedbackLabels?: { helpful: string; unhelpful: string; thanks: string;
    transferred: string; recorded: string; fail: string };
  /* 文件消息（v4.1.8）：文件卡下载文案，访客窗传 8 语言包，
     客服侧不传走中文默认。 */
  fileLabels?: { download: string; unavailable: string };
  /* 双向已读回执（v4.1.9）：peerReadMessageId=对方已读水位，
     己方最后一条已送达未撤回消息被水位覆盖时其下显示 label
     （客服侧「访客已读」、访客窗 8 种语言「已读」）。 */
  readReceipt?: { peerReadMessageId: number; label: string };
  perspective?: "agent" | "visitor"; visitorName?: string;
  transfers?: ChatTransfer[]; transferBusy?: boolean;
  onClaimTransfer?: (id: number) => void; onReturnTransfer?: (id: number) => void;
  isAdmin?: boolean;
  onConfirmCollection?: (id: number, collectionRef: string) => void;
  onPayoutTransfer?: (id: number, payeeAccount: string) => void;
  demoMode?: boolean;
  pendingImages?: PendingImage[];
  pendingFiles?: PendingFile[];
}) {
  const { t, locale } = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState(THREAD_PAGE);
  const [translations, setTranslations] = useState<Record<number, string>>({});
  const [translatingId, setTranslatingId] = useState<number | null>(null);
  /* 图片文字提取（v2.8.9）：手动重新提取的结果先本地覆盖展示，
     轮询刷新后以服务端落库状态为准；未配置如实 toast 不编造。 */
  const [ocrOverrides, setOcrOverrides] = useState<
    Record<number, { status: string; text: string }>>({});
  const [ocrBusyId, setOcrBusyId] = useState<number | null>(null);
  const retryOcr = async (m: Msg) => {
    if (ocrBusyId === m.id) return;
    setOcrBusyId(m.id);
    try {
      const r = await api.extractImageText({
        conversationId: m.conversationId, messageId: m.id,
      });
      setOcrOverrides((prev) => ({ ...prev,
        [m.id]: { status: r.status, text: r.ocrText } }));
      toast?.(r.message);
    } catch (e) {
      toast?.(e instanceof Error && e.message ? e.message : "提取失败，请稍后重试");
    } finally { setOcrBusyId(null); }
  };
  const toggleTranslate = async (m: Msg) => {
    if (!onTranslate || !translateLabels) return;
    if (translations[m.id]) {
      setTranslations((prev) => { const next = { ...prev }; delete next[m.id]; return next; });
      return;
    }
    setTranslatingId(m.id);
    try {
      const r = await onTranslate(m.id);
      if (r.status === "ok" && r.translatedText) {
        setTranslations((prev) => ({ ...prev, [m.id]: r.translatedText }));
      } else {
        toast?.(r.status === "disabled" ? translateLabels.disabledMsg
          : r.status === "not_configured" ? translateLabels.notConfiguredMsg
          : translateLabels.failedMsg);
      }
    } catch { toast?.(translateLabels.failedMsg); }
    finally { setTranslatingId(null); }
  };
  /* AI 回答反馈本地覆盖：点完立即显示选中态，轮询刷新后以服务端
     落库 aiFeedback 为准（覆盖值与服务端一致时无感）。 */
  const [aiFeedbackOverrides, setAiFeedbackOverrides] = useState<
    Record<number, "helpful" | "unhelpful">>({});
  const [aiFeedbackBusyId, setAiFeedbackBusyId] = useState<number | null>(null);
  const submitAiFeedback = async (m: Msg, feedback: "helpful" | "unhelpful") => {
    if (!onAiFeedback || !aiFeedbackLabels || aiFeedbackBusyId === m.id) return;
    setAiFeedbackBusyId(m.id);
    try {
      const r = await onAiFeedback(m.id, feedback);
      setAiFeedbackOverrides((prev) => ({ ...prev, [m.id]: feedback }));
      toast?.(feedback === "helpful" ? aiFeedbackLabels.thanks
        : r.transferred ? aiFeedbackLabels.transferred
        : aiFeedbackLabels.recorded);
    } catch { toast?.(aiFeedbackLabels.fail); }
    finally { setAiFeedbackBusyId(null); }
  };
  const [lightbox, setLightbox] = useState("");
  const lightboxRef = useModalFocus(lightbox !== "", () => setLightbox(""));
  const nearBottomRef = useRef(true);
  const prevLenRef = useRef(0);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setVisibleCount(THREAD_PAGE);
    nearBottomRef.current = true;
    prevLenRef.current = 0;
  }, [threadKey]);
  // 转账/红包的纯文本卡片消息由卡片本体替代，避免同屏重复两条
  const flowMessages = messages.filter((m) =>
    !(transfers.length > 0 && /^(转账|红包) ¥[\d.]+ (待领取|待付款)/.test(m.body)));
  type FlowItem = { at: number; msg?: Msg; transfer?: ChatTransfer };
  const flow: FlowItem[] = ([
    ...flowMessages.map((m) => ({ at: new Date(m.createdAt).getTime(), msg: m })),
    ...transfers.map((tr) => ({ at: new Date(tr.createdAt).getTime(), transfer: tr })),
  ] as FlowItem[]).sort((a, b) => a.at - b.at
    /* v3.2.7：同毫秒消息与转账卡补确定次序（消息在前、各自按
       id），此前返回 0 靠拼接序，轮询合并后同刻条目次序漂移。 */
    || (a.msg && b.transfer ? -1 : a.transfer && b.msg ? 1
      : (a.msg?.id ?? a.transfer?.id ?? 0) - (b.msg?.id ?? b.transfer?.id ?? 0)));
  const visible = flow.slice(Math.max(0, flow.length - visibleCount));
  const hasEarlier = flow.length > visible.length;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const isFirst = prevLenRef.current === 0 && flow.length > 0;
    const grew = flow.length > prevLenRef.current;
    if (isFirst || (grew && nearBottomRef.current)) {
      el.scrollTo({ top: el.scrollHeight });
    }
    prevLenRef.current = flow.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow.length, threadKey, pendingImages.length, pendingFiles.length]);
  const loadEarlier = () => {
    const el = ref.current;
    if (!el || !hasEarlier) return;
    const prevHeight = el.scrollHeight;
    const prevTop = el.scrollTop;
    setVisibleCount((c) => c + THREAD_PAGE);
    requestAnimationFrame(() => {
      const node = ref.current;
      if (node) node.scrollTop = prevTop + (node.scrollHeight - prevHeight);
    });
  };
  const copyOrder = (no: string) => {
    void copyText(no).then((ok) => toast?.(ok ? t.copiedOrder(no) : t.copyFailed));
  };
  const isOwn = (sender: Msg["sender"]) =>
    perspective === "visitor" ? sender === "visitor" : sender !== "visitor";
  const lastOwnMsgId = readReceipt ? Math.max(0, ...messages
    .filter((m) => !m.recalledAt && m.deliveryStatus !== "failed"
      && (perspective === "visitor" ? m.sender === "visitor" : m.sender === "agent"))
    .map((m) => m.id)) : 0;
  const senderName = (m: Msg) =>
    m.sender === "visitor" ? (visitorName || t.visitor) : m.sender === "ai" ? t.aiAgent : agentLabel;
  return (
    <div ref={ref} className="scrollthin min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 max-md:space-y-2.5 max-md:px-3.5 max-md:py-3"
      onScroll={(e) => {
        const el = e.currentTarget;
        nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        if (el.scrollTop < 40 && hasEarlier) loadEarlier();
      }}>
      {hasEarlier && (
        <p className="text-center">
          <button className="rounded-full bg-[var(--surface2)] px-3 py-1.5 text-xs text-[var(--dim)]" onClick={loadEarlier}>
            {t.loadEarlier}
          </button>
        </p>
      )}
      {flow.length === 0 && pendingImages.length === 0 && (
        <p role="status" className="px-4 py-10 text-center text-sm text-[var(--dim)]">
          {perspective === "visitor" ? "暂无消息，在下方输入框发送第一条消息吧。" : "暂无消息，等待访客发送或在下方主动回复。"}
        </p>
      )}
      {visible.map((item, i) => {
        const prev = visible[i - 1];
        const showTime = !prev || item.at - prev.at > 30 * 60_000
          || new Date(item.at).toDateString() !== new Date(prev.at).toDateString();
        const iso = new Date(item.at).toISOString();
        if (item.transfer) {
          return (
            <div key={`tr-${item.transfer.id}`}>
              {showTime && (
                <p className="mb-2 text-center"><span className="rounded-full bg-black/[0.04] px-2.5 py-0.5 text-[11px] text-[var(--dim)] num dark:bg-white/10">{timeDividerLabel(iso, locale)}</span></p>
              )}
              <TransferCard transfer={item.transfer} myRole={perspective} busy={transferBusy}
                onClaim={(id) => onClaimTransfer?.(id)} onReturn={(id) => onReturnTransfer?.(id)}
                isAdmin={isAdmin} onConfirmCollection={onConfirmCollection} onPayout={onPayoutTransfer}
                demoMode={demoMode} />
            </div>
          );
        }
        const m = item.msg as Msg;
        if (m.sender === "system") {
          return (
            <div key={m.id}>
              {showTime && (
                <p className="mb-2 text-center"><span className="rounded-full bg-black/[0.04] px-2.5 py-0.5 text-[11px] text-[var(--dim)] num dark:bg-white/10">{timeDividerLabel(m.createdAt, locale)}</span></p>
              )}
              <p className="text-center text-xs text-[var(--dim)] max-md:text-[11px]">{m.body} · {fmtTime(m.createdAt, locale)}</p>
            </div>
          );
        }
        const own = isOwn(m.sender);
        const prevMsg = [...visible.slice(0, i)].reverse().find((x) => x.msg && x.msg.sender !== "system")?.msg;
        const showAvatar = !prevMsg || prevMsg.sender !== m.sender || showTime;
        const orderNo = extractOrderNo(m.body);
        const sticker = m.kind === "image" ? stickerImg(m.imageUrl) : null;
        return (
          <div key={m.id}>
            {showTime && (
              <p className="mb-2 text-center"><span className="rounded-full bg-black/[0.04] px-2.5 py-0.5 text-[11px] text-[var(--dim)] num dark:bg-white/10">{timeDividerLabel(m.createdAt, locale)}</span></p>
            )}
            <div className={`flex items-start gap-2 ${own ? "flex-row-reverse" : ""}`}>
              <span className="w-8 shrink-0">
                {showAvatar && (m.sender === "agent"
                  ? <Avatar name={agentLabel} size={32} />
                  : <img src={mascotMainImg} alt={m.sender === "ai" ? "小聚 AI 客服" : "小聚"} width={32} height={32}
                      className="h-8 w-8 rounded-full object-cover" loading="lazy" />)}
              </span>
              <div className="min-w-0 max-w-[78%] sm:max-w-[72%]">
                {showAvatar && (
                  <p className={`mb-1 text-[11px] text-[var(--dim)] ${own ? "text-right" : ""}`}>
                    {senderName(m)} · {fmtTime(m.createdAt, locale)}
                  </p>
                )}
                {m.recalledAt ? (
                  <p className={`rounded-2xl border border-dashed border-[var(--border)] px-3.5 py-2.5 text-sm italic text-[var(--dim)] ${own ? "rounded-br-md" : "rounded-bl-md"}`}>
                    {own ? "你撤回了一条消息" : "对方撤回了一条消息"}
                  </p>
                ) : m.card ? (
                  <div className="space-y-1.5">
                    {!/^\[(商品|订单)咨询\]/.test(m.body) && (
                      <div className={`whitespace-pre-wrap break-words [overflow-wrap:anywhere] px-3.5 py-2.5 text-sm leading-relaxed ${
                        own
                          ? "rounded-2xl rounded-br-md bg-[var(--accent)]/12 text-[var(--text)]"
                          : "rounded-2xl rounded-bl-md border border-[var(--border)] bg-[var(--surface)] shadow-sm"}`}>
                        {renderTextWithLinks(translations[m.id] ?? m.body)}
                      </div>
                    )}
                    <MessageCardView card={m.card} own={own} />
                  </div>
                ) : m.kind === "file" ? (
                  /* 文件消息卡（v4.1.8）：文件名+大小+下载入口，
                     签名地址附件下发；文件已被清理/撤回后如实
                     明示不可下载，不留死链接。 */
                  <div className={`flex min-w-0 items-center gap-2.5 px-3.5 py-2.5 ${
                    own
                      ? "rounded-2xl rounded-br-md bg-[var(--accent)]/12 text-[var(--text)]"
                      : "rounded-2xl rounded-bl-md border border-[var(--border)] bg-[var(--surface)] shadow-sm"}`}>
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)]/12 text-[var(--accent)]">
                      <Icon name="file" size={19} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium" title={m.fileName}>{m.fileName || m.body}</span>
                      <span className="block text-[11px] text-[var(--dim)] num">{formatFileSize(m.fileSize)}</span>
                    </span>
                    {m.fileUrl ? (
                      <a href={m.fileUrl} download={m.fileName || undefined}
                        aria-label={`${fileLabels?.download ?? "下载文件"}：${m.fileName}`}
                        className="shrink-0 rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white">
                        {fileLabels?.download ?? "下载文件"}
                      </a>
                    ) : (
                      <span className="shrink-0 text-[11px] text-[var(--dim)]">
                        {fileLabels?.unavailable ?? "文件已不可下载"}
                      </span>
                    )}
                  </div>
                ) : m.kind === "image" && m.imageUrl ? (
                  sticker ? (
                    <img src={sticker} alt="小聚表情" width={112} height={112} loading="lazy"
                      className={`h-28 w-28 rounded-2xl bg-white object-cover shadow-sm ${own ? "ml-auto" : ""}`} />
                  ) : (
                    <button className="block overflow-hidden rounded-xl shadow-sm" aria-label="放大查看图片"
                      onClick={() => setLightbox(m.imageUrl)}>
                      <img src={m.imageUrl} alt="聊天图片" loading="lazy"
                        className="max-h-64 w-auto max-w-[min(240px,100%)] object-cover" />
                    </button>
                  )
                ) : (
                  <div
                    onContextMenu={orderNo ? (e) => { e.preventDefault(); copyOrder(orderNo); } : undefined}
                    onTouchStart={orderNo ? () => {
                      if (longPressRef.current) clearTimeout(longPressRef.current);
                      longPressRef.current = setTimeout(() => copyOrder(orderNo), 550);
                    } : undefined}
                    onTouchEnd={() => { if (longPressRef.current) clearTimeout(longPressRef.current); }}
                    onTouchMove={() => { if (longPressRef.current) clearTimeout(longPressRef.current); }}
                    className={`whitespace-pre-wrap break-words [overflow-wrap:anywhere] px-3.5 py-2.5 text-sm leading-relaxed max-md:px-3.5 max-md:py-2 max-md:text-[15px] ${
                      own
                        ? "rounded-2xl rounded-br-md bg-[var(--accent)]/12 text-[var(--text)]"
                        : "rounded-2xl rounded-bl-md border border-[var(--border)] bg-[var(--surface)] shadow-sm"}`}>
                    {m.quotedMessageId != null && (
                      <span className="mb-1.5 block rounded-lg border-l-[3px] border-[var(--accent)]/60 bg-black/[0.04] px-2.5 py-1.5 text-xs leading-relaxed text-[var(--dim)] dark:bg-white/[0.06]">
                        {m.quotedSender === "visitor" ? (visitorName || t.visitor)
                          : m.quotedSender === "ai" ? t.aiAgent : agentLabel}：{m.quotedBody}
                      </span>
                    )}
                    {renderTextWithLinks(translations[m.id] ?? m.body)}
                  </div>
                )}
                {m.sender === "ai" && (
                  <p className={`mt-1 flex flex-wrap items-center gap-1.5 ${own ? "justify-end" : ""}`}>
                    {m.sourceRef.startsWith("触发器") ? (
                      <Pill tone="amber">触发器自动回复</Pill>
                    ) : (
                      <Pill tone="blue">AI 回答</Pill>
                    )}
                    {m.sourceRef && (
                      <span className="text-[11px] text-[var(--dim)]">
                        {m.sourceRef.startsWith("触发器") ? m.sourceRef : `依据：${m.sourceRef}`}
                      </span>
                    )}
                    {/* 客服侧看访客对这条 AI 回答的反馈结果（v4.1.7） */}
                    {perspective !== "visitor" && m.aiFeedback && (
                      <Pill tone={m.aiFeedback === "helpful" ? "green" : "red"}>
                        {m.aiFeedback === "helpful" ? "访客反馈：有帮助" : "访客反馈：没解决"}
                      </Pill>
                    )}
                  </p>
                )}
                {/* AI 回答反馈（v4.1.7）：访客点有帮助/没解决，没解决
                    在 AI 接待中转人工；资格认服务端 aiFeedbackEligible */}
                {perspective === "visitor" && onAiFeedback && aiFeedbackLabels
                  && m.aiFeedbackEligible && !m.recalledAt && (() => {
                    const current = aiFeedbackOverrides[m.id] ?? m.aiFeedback;
                    const btn = (fb: "helpful" | "unhelpful", label: string) => (
                      <button key={fb} aria-pressed={current === fb}
                        aria-label={`${label}：${m.body.slice(0, 20)}`}
                        disabled={aiFeedbackBusyId === m.id}
                        onClick={() => void submitAiFeedback(m, fb)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${current === fb
                          ? "border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]"
                          : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] hover:text-[var(--text)]"}`}>
                        {label}
                      </button>
                    );
                    return (
                      <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {btn("helpful", aiFeedbackLabels.helpful)}
                        {btn("unhelpful", aiFeedbackLabels.unhelpful)}
                      </p>
                    );
                  })()}
                {/* 访客消息命中敏感词：仅客服侧实时标红提醒，不打断访客 */}
                {/* 图片文字提取（v2.8.9，仅客服侧）：无内置 OCR，未启用/
                    未配置如实标注；提取文字供复制核对订单号等信息 */}
                {perspective !== "visitor" && m.sender === "visitor"
                  && m.kind === "image" && !m.recalledAt && (() => {
                    const ocr = ocrOverrides[m.id]
                      ?? { status: m.ocrStatus, text: m.ocrText };
                    if (!ocr.status || ocr.status === "skipped") return null;
                    const label = ocr.status === "done"
                      ? (ocr.text ? `图片文字：${ocr.text}` : "图片文字：未识别到文字")
                      : ocr.status === "pending" ? "图片文字提取中…"
                      : ocr.status === "failed" ? "图片文字提取失败"
                      : ocr.status === "disabled"
                        ? "图片文字未提取（提取未启用）"
                        : "图片文字未提取（OCR 未配置）";
                    return (
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--dim)]">
                        <span className="whitespace-pre-wrap break-words">{label}</span>
                        {ocr.status !== "pending" && ocr.status !== "done" && (
                          <button className="rounded-full bg-[var(--surface2)] px-2 py-0.5 font-medium text-[var(--accent)]"
                            disabled={ocrBusyId === m.id}
                            aria-label="重新提取这张图片的文字"
                            onClick={() => void retryOcr(m)}>
                            {ocrBusyId === m.id ? "提取中…" : "重新提取"}
                          </button>
                        )}
                      </p>
                    );
                  })()}
                {m.sender === "visitor" && m.sensitiveHits && perspective !== "visitor" && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-red-600" role="alert">
                    <span>含敏感词：{m.sensitiveHits}</span>
                  </p>
                )}
                {m.kind === "text" && !m.recalledAt && perspective !== "visitor"
                  && firstUrlInText(m.body) && (
                  <LinkPreviewCard url={firstUrlInText(m.body)} />
                )}
                {orderNo && m.kind !== "image" && m.kind !== "file" && (
                  <p className={`mt-1 flex items-center gap-1.5 text-xs text-[var(--dim)] ${own ? "justify-end" : ""}`}>
                    <span>{t.orderNoLabel} {orderNo}</span>
                    <button className="rounded-full bg-[var(--surface2)] px-2 py-0.5 font-medium text-[var(--accent)]"
                      aria-label={t.copyOrder(orderNo)} onClick={() => copyOrder(orderNo)}>
                      {t.docsCopy}
                    </button>
                  </p>
                )}
                {!m.recalledAt && (onQuote || onRecall || (onTranslate && !own && m.kind === "text")) && (
                  <p className={`mt-1 flex items-center gap-2 text-[11px] text-[var(--dim)] ${own ? "justify-end" : ""}`}>
                    {onQuote && m.deliveryStatus !== "failed" && (
                      <button className="rounded-full px-1.5 py-0.5 font-medium hover:bg-[var(--surface2)] hover:text-[var(--accent)]"
                        aria-label={`引用这条消息：${(m.kind === "image" ? "[图片]" : m.body).slice(0, 20)}`}
                        onClick={() => onQuote({
                          id: m.id,
                          body: (m.kind === "image" ? "[图片]" : m.body).slice(0, 200),
                          senderName: senderName(m),
                        })}>引用</button>
                    )}
                    {onTranslate && translateLabels && !own && m.kind === "text" && (
                      <button className="rounded-full px-1.5 py-0.5 font-medium hover:bg-[var(--surface2)] hover:text-[var(--accent)]"
                        disabled={translatingId === m.id}
                        onClick={() => void toggleTranslate(m)}>
                        {translatingId === m.id ? translateLabels.translating
                          : translations[m.id] ? translateLabels.showOriginal : translateLabels.translate}
                      </button>
                    )}
                    {onRecall
                      && (perspective === "visitor" ? m.sender === "visitor" : m.sender === "agent")
                      && Date.now() - new Date(m.createdAt).getTime() < 5 * 60 * 1000 && (
                      <button className="rounded-full px-1.5 py-0.5 font-medium hover:bg-[var(--surface2)] hover:text-[var(--danger)]"
                        aria-label="撤回这条消息（发送后 5 分钟内）"
                        onClick={() => onRecall(m.id)}>撤回</button>
                    )}
                  </p>
                )}
                {readReceipt && m.id === lastOwnMsgId
                  && readReceipt.peerReadMessageId >= m.id && (
                  <p className="mt-1 text-right text-[11px] text-[var(--dim)]"
                    role="status">{readReceipt.label}</p>
                )}
                {m.deliveryStatus === "failed" && perspective !== "visitor" && (
                  <div className={`mt-1 text-xs ${own ? "text-right" : ""}`} role="alert">
                    <p className={`flex items-center gap-2 font-medium text-red-600 ${own ? "justify-end" : ""}`}>
                      <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-semibold">
                        未送达 · {m.failureLabel || "未知原因"}
                      </span>
                      <span>{m.failureReason || t.sendFail}</span>
                      {onRetry && (
                        <button className="rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 font-semibold text-[var(--danger)]"
                          aria-label={`${t.retrySend}：${m.body.slice(0, 20)}`} onClick={() => onRetry(m.id)}>
                          {t.retrySend}
                        </button>
                      )}
                    </p>
                    {m.failureHint && (
                      <p className="mt-0.5 leading-relaxed text-[var(--dim)]">{m.failureHint}</p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
      {pendingImages.map((p) => (
        <div key={p.id} className="flex flex-row-reverse items-start gap-2">
          <span className="w-8 shrink-0" />
          <div className="relative overflow-hidden rounded-xl shadow-sm">
            <img src={p.url} alt="正在发送的图片" className="max-h-64 w-auto max-w-[240px] object-cover opacity-80" />
            <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-black/55 px-2 py-1.5 text-xs font-medium text-white" role="status">
              {p.status === "sending" ? "发送中…" : (
                <>发送失败
                  <button className="rounded-full bg-white/20 px-2.5 py-0.5 font-semibold" onClick={p.retry}>重发</button>
                </>
              )}
            </span>
          </div>
        </div>
      ))}
      {pendingFiles.map((pf) => (
        <div key={`pf-${pf.id}`} className="flex flex-row-reverse items-start gap-2">
          <span className="w-8 shrink-0" />
          <div className="flex min-w-0 items-center gap-2.5 rounded-2xl rounded-br-md bg-[var(--accent)]/12 px-3.5 py-2.5 opacity-90">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)]/12 text-[var(--accent)]">
              <Icon name="file" size={19} />
            </span>
            <span className="min-w-0">
              <span className="block max-w-[180px] truncate text-sm font-medium">{pf.name}</span>
              <span className="block text-[11px] text-[var(--dim)] num" role="status">
                {formatFileSize(pf.size)} · {pf.status === "sending" ? "发送中…" : "发送失败"}
              </span>
            </span>
            {pf.status === "failed" && (
              <button className="shrink-0 rounded-full bg-[var(--danger-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--danger)]"
                onClick={pf.retry}>重发</button>
            )}
          </div>
        </div>
      ))}
      {lightbox && (
        <div ref={lightboxRef} tabIndex={-1} className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="图片大图"
          onClick={() => setLightbox("")}>
          <img src={lightbox} alt="聊天图片大图" className="max-h-full max-w-full rounded-xl object-contain" />
          <button aria-label="关闭大图" className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-xl text-white">×</button>
        </div>
      )}
    </div>
  );
}

/* 图片/表情发送：本地缩略图先行（发送中/失败重发），服务端落库后刷新聊天流 */
function useImageSender(conversationId: number | null, role: "visitor" | "agent",
  toast: (t: string) => void, invalidate: () => void) {
  const [pending, setPending] = useState<PendingImage[]>([]);
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const seq = useRef(0);
  const sendFile = (file: File) => {
    if (conversationId == null) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
      toast("仅支持 JPG、PNG、WebP、GIF 图片"); return;
    }
    if (file.size > 5 * 1024 * 1024) { toast("图片不能超过 5MB，请换一张较小的图片"); return; }
    const id = ++seq.current;
    const url = URL.createObjectURL(file);
    /* v3.2.5：一次发送一个幂等键，失败重发复用同一键——此前
       重发无键，服务端其实已落库（响应丢失）时会重复发一张
       图、未读再 +1。 */
    const clientMessageId = newClientMessageId();
    const attempt = () => {
      setPending((list) => list.map((x) => x.id === id ? { ...x, status: "sending" as const } : x));
      void (async () => {
        try {
          const { dataBase64, mimeType } = await fileToBase64(file);
          await api.sendImageMessage({
            conversationId, senderRole: role, dataBase64, clientMessageId,
            visitorToken: role === "visitor" ? storedVisitorToken(conversationId) : "",
            mimeType: mimeType as "image/jpeg" | "image/png" | "image/webp" | "image/gif",
          });
          setPending((list) => list.filter((x) => x.id !== id));
          URL.revokeObjectURL(url);
          invalidate();
        } catch (e) {
          setPending((list) => list.map((x) => x.id === id ? { ...x, status: "failed" as const } : x));
          toast(e instanceof Error && e.message ? e.message : "图片发送失败，可点重发");
        }
      })();
    };
    setPending((list) => [...list, { id, url, status: "sending" as const, retry: attempt }]);
    attempt();
  };
  const sendSticker = (key: StickerKey) => {
    if (conversationId == null) return;
    void api.sendImageMessage({
      conversationId, senderRole: role, sticker: key,
      clientMessageId: newClientMessageId(),
      visitorToken: role === "visitor" ? storedVisitorToken(conversationId) : "",
    })
      .then(() => invalidate())
      .catch((e: unknown) => toast(e instanceof Error && e.message ? e.message : "表情发送失败，请重试"));
  };
  /* 文件消息（v4.1.8）：与图片同幂等口径（一次发送一个键、
     失败重发复用）；前端先拦白名单外扩展名与超 5MB，服务端
     再做魔数校验，改扩展名伪装的以服务端拒绝为准。 */
  const sendDocFile = (file: File) => {
    if (conversationId == null) return;
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (!["pdf", "txt", "log", "csv", "doc", "docx", "xls", "xlsx",
      "ppt", "pptx", "zip"].includes(ext)) {
      toast("仅支持 PDF、TXT、LOG、CSV、DOC、DOCX、XLS、XLSX、PPT、PPTX、ZIP 文件");
      return;
    }
    if (file.size > 5 * 1024 * 1024) { toast("文件不能超过 5MB，请换一个较小的文件"); return; }
    if (file.size === 0) { toast("文件为空，请重新选择文件"); return; }
    const id = ++seq.current;
    const clientMessageId = newClientMessageId();
    const attempt = () => {
      setPendingFiles((list) => list.map((x) => x.id === id ? { ...x, status: "sending" as const } : x));
      void (async () => {
        try {
          const { dataBase64 } = await fileToBase64(file);
          await api.sendFileMessage({
            conversationId, senderRole: role, fileName: file.name,
            dataBase64, clientMessageId,
            visitorToken: role === "visitor" ? storedVisitorToken(conversationId) : "",
          });
          setPendingFiles((list) => list.filter((x) => x.id !== id));
          invalidate();
        } catch (e) {
          setPendingFiles((list) => list.map((x) => x.id === id ? { ...x, status: "failed" as const } : x));
          toast(e instanceof Error && e.message ? e.message : "文件发送失败，可点重发");
        }
      })();
    };
    setPendingFiles((list) => [...list,
      { id, name: file.name, size: file.size, status: "sending" as const, retry: attempt }]);
    attempt();
  };
  return { pending, pendingFiles, sendFile, sendDocFile, sendSticker };
}

/* 输入框工具区：桌面工具栏常驻（表情/图片/转账/红包/快捷回复/通话），
   移动端收进「+」抽屉（表情按钮常驻）；转账/红包输金额留言、二次确认后发出，
   未配置支付渠道入口置灰并明示。 */
function ComposerTools({ conversationId, role, peerName, toast, invalidate, imageSender,
  onQuickReply, onCall, disabled = false, payDisabled = false, payHint = "", demoMode = false }: {
  conversationId: number | null; role: "visitor" | "agent"; peerName: string;
  toast: (t: string) => void; invalidate: () => void;
  imageSender: ReturnType<typeof useImageSender>;
  onQuickReply?: () => void; onCall: (type: "voice" | "video") => void;
  // 占用锁定：会话正被其他客服处理时，表情/图片/转账/红包/通话等发送入口全部禁用
  //（fieldset 一并锁住面板内的确认按钮；服务端同样拦截，只是第一层提示）
  disabled?: boolean;
  // v3.5.1：已结束会话只禁用转账/红包（访客发图/文本重开入口保留），
  // 不再点了填完金额才被服务端报错；payHint 明示非接待中发送的去向
  payDisabled?: boolean;
  payHint?: string;
  // v3.9.0：演示会话禁用通话与转账/红包（不生成真实通话/资金记录）
  demoMode?: boolean;
}) {
  const [panel, setPanel] = useState<"none" | "sticker" | "plus" | "transfer" | "redpacket">("none");
  const [amount, setAmount] = useState("");
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [payError, setPayError] = useState("");
  /* v3.2.5：一次确认一个幂等键——确认后响应丢失再点确认
     复用同一键，服务端回原转账，不建第二笔待付款。返回修改
     后重新进入确认页生成新键（金额可能已变）。 */
  const [payRequestId, setPayRequestId] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const docFileRef = useRef<HTMLInputElement>(null);
  const payQ = useQuery({
    queryKey: ["payStatus"], queryFn: () => api.getPayStatus({}),
    refetchInterval: 15000,
  });
  const payConfigured = payQ.data?.configured ?? false;
  const sendTransfer = useMutation({
    mutationFn: (kind: "transfer" | "redpacket") => api.createChatTransfer({
      conversationId: conversationId ?? 0, kind,
      amount: (parseYuanToCents(amount) ?? 0) / 100,
      message: message.trim(), senderRole: role,
      clientRequestId: payRequestId,
      visitorToken: role === "visitor"
        ? storedVisitorToken(conversationId ?? 0) : "",
    }),
    onSuccess: (_r, kind) => {
      toast(kind === "redpacket" ? "红包已发出，等待对方领取" : "转账已发出，等待对方领取");
      setPanel("none"); setAmount(""); setMessage(""); setConfirming(false); setPayError(""); setPayRequestId("");
      invalidate();
    },
    onError: (e) => setPayError(e instanceof Error && e.message ? e.message : "发送失败，请重试"),
  });
  const openPay = (kind: "transfer" | "redpacket") => {
    setPanel(kind); setConfirming(false); setPayError("");
  };
  const validatePay = (kind: "transfer" | "redpacket"): string => {
    if (!amount.trim()) return "请输入大于 0 的金额";
    const cents = parseYuanToCents(amount);
    if (cents == null) return AMOUNT_FORMAT_ERROR;
    if (cents <= 0) return "请输入大于 0 的金额";
    if (kind === "redpacket" && cents > 20000) return "红包单笔上限 200 元，请调整金额";
    if (kind === "transfer" && cents > 500000) return "转账单笔上限 5000 元，请调整金额";
    return "";
  };
  const toolBtn = "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1.5 text-[11px] text-[var(--dim)] transition-colors hover:bg-[var(--surface2)] hover:text-[var(--accent)] disabled:opacity-45 md:min-h-9 md:flex-row md:gap-1 md:px-2.5 md:text-xs";
  const tools: { key: string; label: string; icon: string; disabled?: boolean; onClick: () => void }[] = [
    { key: "sticker", label: "表情", icon: "smile", onClick: () => setPanel(panel === "sticker" ? "none" : "sticker") },
    { key: "image", label: "图片", icon: "image", onClick: () => { setPanel("none"); fileRef.current?.click(); } },
    /* 文件消息（v4.1.8）：发票/合同/日志/表格，访客与客服同入口 */
    { key: "file", label: "文件", icon: "file", onClick: () => { setPanel("none"); docFileRef.current?.click(); } },
    { key: "transfer", label: "转账", icon: "swap", disabled: !payConfigured || payDisabled || demoMode, onClick: () => openPay("transfer") },
    { key: "redpacket", label: "红包", icon: "envelope", disabled: !payConfigured || payDisabled || demoMode, onClick: () => openPay("redpacket") },
    ...(onQuickReply ? [{ key: "quick", label: "快捷回复", icon: "bolt", onClick: () => { setPanel("none"); onQuickReply(); } }] : []),
    { key: "voice", label: "语音通话", icon: "phone", disabled: demoMode, onClick: () => { setPanel("none"); onCall("voice"); } },
    { key: "video", label: "视频通话", icon: "video", disabled: demoMode, onClick: () => { setPanel("none"); onCall("video"); } },
  ];
  const payKind = panel === "transfer" || panel === "redpacket" ? panel : null;
  return (
    <fieldset disabled={disabled} className={`min-w-0 border-0 p-0 m-0 ${disabled ? "opacity-60" : ""}`}>
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden"
        aria-label="选择要发送的图片"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) imageSender.sendFile(f); }} />
      <input ref={docFileRef} type="file" className="hidden"
        accept=".pdf,.txt,.log,.csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip"
        aria-label="选择要发送的文件（PDF、文档、表格或压缩包，不超过 5MB）"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) imageSender.sendDocFile(f); }} />
      {/* 桌面工具栏常驻 */}
      <div className="mb-1.5 hidden flex-wrap items-center gap-0.5 md:flex" role="toolbar" aria-label="聊天工具">
        {tools.map((tool) => (
          <button key={tool.key} className={toolBtn} disabled={tool.disabled} title={tool.label}
            aria-label={tool.disabled && demoMode && (tool.key === "transfer" || tool.key === "redpacket" || tool.key === "voice" || tool.key === "video") ? `${tool.label}（演示会话不能发起通话或发送转账/红包）` : tool.disabled && (tool.key === "transfer" || tool.key === "redpacket") ? (payDisabled ? `${tool.label}（对话已结束，无法发送）` : `${tool.label}（未配置支付渠道，请先在后台配置）`) : tool.label}
            aria-expanded={tool.key === "sticker" ? panel === "sticker" : undefined}
            onClick={tool.onClick}>
            <Icon name={tool.icon} size={18} /><span className="max-xl:hidden">{tool.label}</span>
          </button>
        ))}
        {!payConfigured && !payQ.isLoading && (
          <span className="ml-1 text-[11px] text-[var(--dim)] max-xl:hidden">未配置支付渠道，请先在后台配置</span>
        )}
        {demoMode && (
          <span className="ml-1 text-[11px] text-[var(--dim)]">演示会话不能发起通话或发送转账/红包</span>
        )}
      </div>
      {/* 移动端：表情 + 「+」抽屉 */}
      <div className="mb-1 flex items-center gap-1 md:hidden">
        <button className={toolBtn} aria-label="表情" aria-expanded={panel === "sticker"}
          onClick={() => setPanel(panel === "sticker" ? "none" : "sticker")}>
          <Icon name="smile" size={22} />
        </button>
        <button className={toolBtn} aria-label="更多功能" aria-expanded={panel === "plus"}
          onClick={() => setPanel(panel === "plus" ? "none" : "plus")}>
          <Icon name="plus" size={22} />
        </button>
        {!payConfigured && !payQ.isLoading && (
          <span className="text-[11px] text-[var(--dim)]">未配置支付渠道，请先在后台配置</span>
        )}
      </div>
      {panel === "plus" && (
        <div className="mb-2 grid grid-cols-4 gap-1 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2 md:hidden" role="menu" aria-label="更多功能">
          {tools.filter((tool) => tool.key !== "sticker").map((tool) => (
            <button key={tool.key} className={toolBtn} disabled={tool.disabled}
              aria-label={tool.disabled && demoMode && (tool.key === "transfer" || tool.key === "redpacket" || tool.key === "voice" || tool.key === "video") ? `${tool.label}（演示会话不能发起通话或发送转账/红包）` : tool.disabled && (tool.key === "transfer" || tool.key === "redpacket") ? (payDisabled ? `${tool.label}（对话已结束，无法发送）` : `${tool.label}（未配置支付渠道，请先在后台配置）`) : tool.label}
              onClick={tool.onClick}>
              <Icon name={tool.icon} size={24} />{tool.label}
            </button>
          ))}
        </div>
      )}
      {panel === "sticker" && (
        <div className="mb-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3" role="region" aria-label="小聚表情包">
          <p className="mb-2 flex items-center gap-2 text-xs font-medium text-[var(--dim)]">
            <img src={mascotMainImg} alt="" width={20} height={20} className="h-5 w-5 rounded-full object-cover" />
            小聚表情 · 点一张直接发送
          </p>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {STICKERS.map((sticker) => (
              <button key={sticker.key} aria-label={`发送表情：${sticker.label}`}
                className="flex flex-col items-center gap-1 rounded-xl p-1.5 transition-colors hover:bg-[var(--surface2)] active:bg-[var(--accent)]/10"
                onClick={() => { imageSender.sendSticker(sticker.key); setPanel("none"); }}>
                <img src={sticker.img} alt={`小聚${sticker.label}表情`} width={64} height={64} loading="lazy"
                  className="h-16 w-16 rounded-xl bg-white object-cover" />
                <span className="text-[11px] text-[var(--dim)]">{sticker.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {payKind && (
        <div className="mb-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5" role="region"
          aria-label={payKind === "redpacket" ? "发红包" : "转账"}>
          {payKind === "redpacket" && (
            <img src={redpacketCoverImg} alt="小聚红包封面" className="mb-3 h-28 w-full rounded-xl object-cover object-top" loading="lazy" />
          )}
          <h3 className="text-sm font-bold">{payKind === "redpacket" ? "发红包" : "转账"}给 {peerName}</h3>
          {!payConfigured ? (
            <p className="mt-2 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300" role="alert">
              未配置支付渠道，请先在后台配置
            </p>
          ) : confirming ? (
            <div className="mt-2 space-y-2">
              <p className="text-sm leading-relaxed">
                确认向 <strong>{peerName}</strong> {payKind === "redpacket" ? "发红包" : "转账"}{" "}
                <strong className="num">{yuan(parseYuanToCents(amount) ?? 0)}</strong>
                {message.trim() ? <>，留言「{message.trim()}」</> : null}？
              </p>
              <p className="text-xs text-[var(--dim)]">对方领取后由管理员执行打款；24 小时未领取将自动退回。{payHint}</p>
              {payError && <p className="text-sm text-red-600" role="alert">{payError}</p>}
              <div className="flex gap-2">
                <button className={`${ghostCls} flex-1`} disabled={sendTransfer.isPending} onClick={() => setConfirming(false)}>返回修改</button>
                <button className={`${btnCls} flex-1`} disabled={sendTransfer.isPending}
                  onClick={() => sendTransfer.mutate(payKind)}>
                  {sendTransfer.isPending ? "发送中…" : "确认发送"}
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-2 space-y-2">
              <Field label={payKind === "redpacket" ? "红包金额（元，单笔上限 200 元）" : "转账金额（元，单笔上限 5000 元）"}>
                <input {...FIELDS.createChatTransfer.amount} aria-label={payKind === "redpacket" ? "红包金额" : "转账金额"} inputMode="decimal"
                  className={inputCls} value={amount} placeholder="0.00"
                  onChange={(e) => { setAmount(e.target.value); setPayError(""); }} />
              </Field>
              <Field label="留言（选填）">
                <input {...FIELDS.createChatTransfer.message} aria-label="转账留言" className={inputCls} value={message}
                  placeholder={payKind === "redpacket" ? "恭喜发财，大吉大利" : "转账说明"}
                  onChange={(e) => setMessage(e.target.value)} />
              </Field>
              {payError && <p className="text-sm text-red-600" role="alert">{payError}</p>}
              <div className="flex gap-2">
                <button className={`${ghostCls} flex-1`} onClick={() => setPanel("none")}>取消</button>
                <button className={`${btnCls} flex-1`} onClick={() => {
                  const err = validatePay(payKind);
                  if (err) { setPayError(err); return; }
                  setPayRequestId(newClientMessageId());
                  setConfirming(true);
                }}>下一步</button>
              </div>
            </div>
          )}
        </div>
      )}
    </fieldset>
  );
}

/* ---- 音视频通话（WebRTC 点对点，信令走服务端动作轮询） ----
   发起/来电/接听/拒绝/挂断/静音/摄像头开关/切换前后摄像头；
   60 秒无人接听记为未接听并提示转文字留言；权限被拒明确提示。
   浏览器里麦克风/摄像头受限时如实提示，真机通话效果待真机验证。 */
type CallRequest = { type: "voice" | "video"; nonce: number } | null;
function fmtCallDuration(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}
function CallManager({ conversationId, role, peerName, toast, invalidate, request, autoAccept }: {
  conversationId: number | null; role: "visitor" | "agent"; peerName: string;
  toast: (t: string) => void; invalidate: () => void;
  request: CallRequest; autoAccept?: { callId: number; nonce: number } | null;
}) {
  const [call, setCall] = useState<CallRecord | null>(null);
  const [phase, setPhase] = useState<"idle" | "outgoing" | "incoming" | "active">("idle");
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [elapsed, setElapsed] = useState(0);
  const [waited, setWaited] = useState(0);
  const [error, setError] = useState("");
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const lkRoomRef = useRef<{ disconnect: () => void } | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const cursorRef = useRef(0);
  const iceQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const handledCallRef = useRef(0);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const callRef = useRef(call);
  callRef.current = call;
  /* 访客侧通话鉴权：每次通话动作都带本对话的访客通话令牌；客服侧不带，
     走登录会话鉴权（api 代理自动带 sessionToken）。 */
  const callAuth = () => role === "visitor"
    ? { visitorToken: storedVisitorToken(conversationId ?? 0) } : {};

  const cleanupMedia = () => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    lkRoomRef.current?.disconnect();
    lkRoomRef.current = null;
    iceQueueRef.current = [];
  };
  const finishLocal = (message?: string) => {
    cleanupMedia();
    setCall(null); setPhase("idle"); setMuted(false); setCamOff(false);
    setElapsed(0); setWaited(0); setError("");
    if (message) toast(message);
    invalidate();
  };

  const getMedia = async (type: "voice" | "video"): Promise<MediaStream> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("当前浏览器不支持音视频通话（需要 HTTPS 与麦克风/摄像头权限）");
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: type === "video" ? { facingMode: facing } : false,
      });
    } catch {
      throw new Error(type === "video"
        ? "无法使用摄像头/麦克风：请在浏览器设置中允许访问后重试"
        : "无法使用麦克风：请在浏览器设置中允许访问后重试");
    }
  };
  const setupPeer = (record: CallRecord, stream: MediaStream): RTCPeerConnection => {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });
    pcRef.current = pc;
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    pc.ontrack = (event) => {
      const [remote] = event.streams;
      if (remote && remoteVideoRef.current) remoteVideoRef.current.srcObject = remote;
    };
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        void api.sendCallSignal({
          sessionId: record.id, sender: role, kind: "ice-candidate",
          payload: JSON.stringify(event.candidate.toJSON()), ...callAuth(),
        }).catch(() => { /* 信令失败由状态轮询兜底提示 */ });
      }
    };
    if (localVideoRef.current) localVideoRef.current.srcObject = stream;
    return pc;
  };
  /* LiveKit 通道：服务端配了 LIVEKIT_* 时媒体走 SFU/TURN；未配/失败返回 false 回退 P2P */
  const connectLiveKit = async (record: CallRecord, stream: MediaStream): Promise<boolean> => {
    try {
      const info = await api.getLiveKitToken({ sessionId: record.id, ...callAuth() });
      if (!info.configured) return false;
      const { Room, RoomEvent, Track } = await import("livekit-client");
      const room = new Room({ adaptiveStream: true, dynacast: true });
      lkRoomRef.current = room;
      room.on(RoomEvent.TrackSubscribed, (track) => {
        const el = track.attach();
        if (track.kind === Track.Kind.Video && remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = (el as HTMLVideoElement).srcObject;
        } else {
          el.style.display = "none";
          el.dataset.juzhongLk = "1";
          document.body.appendChild(el);
          void (el as HTMLMediaElement).play?.().catch(() => {});
        }
      });
      room.on(RoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach((el) => el.remove());
      });
      room.on(RoomEvent.Disconnected, () => {
        document.querySelectorAll("[data-juzhong-lk]").forEach((el) => el.remove());
      });
      await room.connect(info.url, info.token);
      for (const track of stream.getTracks()) {
        await room.localParticipant.publishTrack(track, {
          source: track.kind === "video" ? Track.Source.Camera : Track.Source.Microphone,
        });
      }
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      return true;
    } catch {
      lkRoomRef.current?.disconnect();
      lkRoomRef.current = null;
      return false;
    }
  };
  const applySignal = async (kind: string, payload: string, record: CallRecord) => {
    const pc = pcRef.current;
    if (!pc) return;
    try {
      if (kind === "offer") {
        await pc.setRemoteDescription(JSON.parse(payload) as RTCSessionDescriptionInit);
        for (const candidate of iceQueueRef.current) await pc.addIceCandidate(candidate);
        iceQueueRef.current = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await api.sendCallSignal({
          sessionId: record.id, sender: role, kind: "answer",
          payload: JSON.stringify(answer), ...callAuth(),
        });
      } else if (kind === "answer") {
        await pc.setRemoteDescription(JSON.parse(payload) as RTCSessionDescriptionInit);
        for (const candidate of iceQueueRef.current) await pc.addIceCandidate(candidate);
        iceQueueRef.current = [];
      } else if (kind === "ice-candidate") {
        const candidate = JSON.parse(payload) as RTCIceCandidateInit;
        if (pc.remoteDescription) await pc.addIceCandidate(candidate);
        else iceQueueRef.current.push(candidate);
      } else if (kind === "bye") {
        finishLocal("对方已挂断");
      }
    } catch { /* 单条信令异常不中断通话界面 */ }
  };

  const startOutgoing = async (type: "voice" | "video") => {
    if (conversationId == null || phaseRef.current !== "idle") return;
    setError("");
    let stream: MediaStream;
    try {
      stream = await getMedia(type);
    } catch (e) {
      toast(e instanceof Error ? e.message : "无法开启通话");
      return;
    }
    localStreamRef.current = stream;
    try {
      const { call: record } = await api.startCall({
        conversationId, type, callerRole: role, ...callAuth(),
      });
      handledCallRef.current = record.id;
      cursorRef.current = 0;
      setCall(record); setPhase("outgoing"); setWaited(0);
      if (!(await connectLiveKit(record, stream))) {
        const pc = setupPeer(record, stream);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await api.sendCallSignal({
          sessionId: record.id, sender: role, kind: "offer",
          payload: JSON.stringify(offer), ...callAuth(),
        });
      }
      invalidate();
    } catch (e) {
      cleanupMedia();
      toast(e instanceof Error && e.message ? e.message : "发起通话失败，请重试");
    }
  };
  useEffect(() => {
    if (request) void startOutgoing(request.type);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.nonce]);

  const acceptIncoming = async (record: CallRecord) => {
    setError("");
    let stream: MediaStream;
    try {
      stream = await getMedia(record.type);
    } catch (e) {
      setError(e instanceof Error ? e.message : "无法使用麦克风/摄像头");
      return;
    }
    localStreamRef.current = stream;
    try {
      const { call: accepted } = await api.acceptCall({ sessionId: record.id, ...callAuth() });
      handledCallRef.current = record.id;
      cursorRef.current = 0;
      setCall(accepted); setPhase("active");
      if (!(await connectLiveKit(accepted, stream))) setupPeer(accepted, stream);
      invalidate();
    } catch (e) {
      cleanupMedia();
      toast(e instanceof Error && e.message ? e.message : "接听失败，请重试");
      setCall(null); setPhase("idle");
    }
  };
  useEffect(() => {
    if (!autoAccept || phaseRef.current !== "idle") return;
    void api.listCallHistory({ conversationId: conversationId ?? 0, ...callAuth() }).then(({ items }) => {
      const record = items.find((x) => x.id === autoAccept.callId && x.status === "ringing");
      if (record) void acceptIncoming(record);
    }).catch(() => { /* 来电已结束时静默 */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAccept?.nonce]);

  const rejectIncoming = async () => {
    const record = callRef.current;
    setCall(null); setPhase("idle"); setError("");
    if (record) {
      try { await api.rejectCall({ sessionId: record.id, ...callAuth() }); } catch { /* 已结束则忽略 */ }
      handledCallRef.current = record.id;
      invalidate();
    }
  };
  const hangup = async () => {
    const record = callRef.current;
    if (record) {
      void api.sendCallSignal({ sessionId: record.id, sender: role, kind: "bye", payload: "", ...callAuth() })
        .catch(() => { /* 对方靠状态轮询感知挂断 */ });
      try { await api.endCall({ sessionId: record.id, ...callAuth() }); } catch { /* 已结束则忽略 */ }
      handledCallRef.current = record.id;
    }
    finishLocal();
  };

  /* 来电检测：轮询本会话通话记录，对方发起且响铃中则弹出来电窗 */
  useEffect(() => {
    if (conversationId == null) return;
    let stopped = false;
    const tick = async () => {
      if (phaseRef.current !== "idle") return;
      try {
        const { items } = await api.listCallHistory({ conversationId, ...callAuth() });
        if (stopped) return;
        const ringing = items.find((x) => x.status === "ringing"
          && x.callerRole !== role && x.id !== handledCallRef.current);
        if (ringing) {
          setCall(ringing); setPhase("incoming"); setWaited(0); setError("");
          if (role === "agent") playReminderSound();
        }
      } catch { /* 轮询失败下次重试 */ }
    };
    void tick();
    const timer = setInterval(() => void tick(), 2000);
    return () => { stopped = true; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, role]);

  /* 通话中/响铃中：信令增量轮询 + 状态同步（接听/拒绝/结束/未接听） */
  useEffect(() => {
    if (!call || phase === "idle" || phase === "incoming") return;
    let stopped = false;
    const tick = async () => {
      try {
        const result = await api.getCallSignals({
          sessionId: call.id, afterId: cursorRef.current,
          fromRole: role === "agent" ? "visitor" : "agent", ...callAuth(),
        });
        if (stopped) return;
        for (const signal of result.signals) {
          cursorRef.current = Math.max(cursorRef.current, signal.id);
          await applySignal(signal.kind, signal.payload, call);
          if (phaseRef.current === "idle") return;
        }
        const status = result.call.status;
        if (status === "accepted" && phaseRef.current === "outgoing") {
          setCall(result.call); setPhase("active");
        } else if (status === "rejected") {
          handledCallRef.current = call.id;
          finishLocal("对方未接听，可转文字留言");
        } else if (status === "missed") {
          handledCallRef.current = call.id;
          finishLocal("对方未接听，可转文字留言");
        } else if (status === "ended" && phaseRef.current === "active") {
          handledCallRef.current = call.id;
          finishLocal("通话已结束");
        }
      } catch { /* 轮询失败下次重试 */ }
    };
    const timer = setInterval(() => void tick(), 1000);
    void tick();
    return () => { stopped = true; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call?.id, phase]);

  /* 计时：响铃等待时长（60 秒无应答自动记未接听）/ 通话时长 */
  useEffect(() => {
    if (phase === "idle") return;
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      if (phase === "active") setElapsed(seconds);
      else {
        setWaited(seconds);
        if (phase === "outgoing" && seconds >= 60) {
          const record = callRef.current;
          if (record) {
            handledCallRef.current = record.id;
            void api.endCall({ sessionId: record.id, ...callAuth() }).catch(() => { /* 已结束则忽略 */ });
          }
          finishLocal("对方未接听，可转文字留言");
        }
        if (phase === "incoming" && seconds >= 65) {
          if (callRef.current) handledCallRef.current = callRef.current.id;
          setCall(null); setPhase("idle");
          toast("来电等待超时，已关闭来电窗（服务端将记为未接听）");
          invalidate();
        }
      }
    }, 500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, call?.id]);

  useEffect(() => () => cleanupMedia(), []);
  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
  }, [phase]);

  if (!call || phase === "idle") return null;
  const isVideo = call.type === "video";
  const peerDisplay = phase === "incoming" ? call.callerName : peerName;
  const toggleMute = () => {
    const next = !muted;
    localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !next; });
    setMuted(next);
  };
  const toggleCam = () => {
    const next = !camOff;
    localStreamRef.current?.getVideoTracks().forEach((track) => { track.enabled = !next; });
    setCamOff(next);
  };
  const switchCamera = async () => {
    const next = facing === "user" ? "environment" : "user";
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: next }, audio: false,
      });
      const [track] = stream.getVideoTracks();
      if (!track) return;
      const sender = pcRef.current?.getSenders().find((x) => x.track?.kind === "video");
      if (sender) await sender.replaceTrack(track);
      localStreamRef.current?.getVideoTracks().forEach((old) => {
        old.stop(); localStreamRef.current?.removeTrack(old);
      });
      localStreamRef.current?.addTrack(track);
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      setFacing(next); setCamOff(false);
    } catch {
      toast("切换摄像头失败，当前设备可能只有一个摄像头");
    }
  };
  const controlBtn = "flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25";
  return (
    <div className="fixed inset-0 z-[95] flex flex-col overflow-hidden bg-[#0f172a] text-white" role="dialog"
      aria-label={phase === "incoming" ? "来电" : isVideo ? "视频通话" : "语音通话"}>
      <img src={callBgImg} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover opacity-45" />
      {isVideo && phase === "active" && (
        <video ref={remoteVideoRef} autoPlay playsInline aria-label="对方画面"
          className="absolute inset-0 h-full w-full object-cover" />
      )}
      {!isVideo && phase === "active" && (
        <audio ref={remoteVideoRef as React.RefObject<HTMLAudioElement>} autoPlay aria-label="对方声音" className="hidden" />
      )}
      <div className="relative flex flex-1 flex-col items-center px-6 pb-safe pt-safe-offset-6">
        <p className="rounded-full bg-black/35 px-3.5 py-1 text-sm font-medium num" role="status">
          {phase === "active" ? fmtCallDuration(elapsed)
            : phase === "incoming" ? `等待接听 ${waited} 秒`
            : `正在呼叫 ${waited} 秒`}
        </p>
        <img src={mascotMainImg} alt="小聚" width={96} height={96}
          className="mt-8 h-24 w-24 rounded-full border-4 border-white/25 object-cover" />
        <h2 className="mt-4 max-w-full truncate text-2xl font-bold">{peerDisplay}</h2>
        <p className="mt-1.5 text-sm text-white/75">
          {phase === "incoming" ? `邀请你进行${isVideo ? "视频" : "语音"}通话`
            : phase === "outgoing" ? `正在等待对方接听${isVideo ? "视频" : "语音"}通话…`
            : `${isVideo ? "视频" : "语音"}通话中`}
        </p>
        {error && (
          <p className="mt-3 max-w-sm rounded-xl bg-red-500/20 px-3.5 py-2 text-center text-sm text-red-100" role="alert">{error}</p>
        )}
        {isVideo && phase !== "incoming" && (
          <video ref={localVideoRef} autoPlay playsInline muted aria-label="我的画面"
            className="absolute bottom-36 right-4 h-36 w-24 rounded-2xl border border-white/30 bg-black/40 object-cover shadow-xl" />
        )}
        <div className="mt-auto flex items-center gap-4 pb-8">
          {phase === "incoming" ? (
            <>
              <button aria-label="拒绝通话" onClick={() => void rejectIncoming()}
                className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600 text-white shadow-xl transition-transform active:scale-95">
                <Icon name="phone" size={28} />
              </button>
              <button aria-label="接听通话" onClick={() => void acceptIncoming(call)}
                className="flex h-16 w-16 items-center justify-center rounded-full bg-green-600 text-white shadow-xl transition-transform active:scale-95">
                <Icon name={isVideo ? "video" : "phone"} size={28} />
              </button>
            </>
          ) : (
            <>
              <button aria-label={muted ? "取消静音" : "静音"} aria-pressed={muted} onClick={toggleMute} className={controlBtn}>
                <Icon name={muted ? "micOff" : "mic"} size={22} />
              </button>
              {isVideo && (
                <>
                  <button aria-label={camOff ? "开启摄像头" : "关闭摄像头"} aria-pressed={camOff} onClick={toggleCam} className={controlBtn}>
                    <Icon name={camOff ? "camOff" : "video"} size={22} />
                  </button>
                  <button aria-label="切换前后摄像头" onClick={() => void switchCamera()} className={controlBtn}>
                    <Icon name="switchCam" size={22} />
                  </button>
                </>
              )}
              <button aria-label="挂断通话" onClick={() => void hangup()}
                className="flex h-16 w-16 items-center justify-center rounded-full bg-red-600 text-white shadow-xl transition-transform active:scale-95">
                <Icon name="phone" size={28} />
              </button>
            </>
          )}
        </div>
        <p className="pb-2 text-center text-[11px] text-white/70">
          通话经 LiveKit 中继或浏览器点对点连接；麦克风/摄像头受限时将如实提示
        </p>
      </div>
    </div>
  );
}

/* 通话记录（历史）：类型/方向/状态/时长，空状态与加载态齐全 */
function CallHistory({ conversationId }: { conversationId: number }) {
  const q = useQuery({
    queryKey: ["callHistory", conversationId],
    queryFn: () => api.listCallHistory({ conversationId }),
    refetchInterval: 10000,
  });
  const statusLabel: Record<CallRecord["status"], string> = {
    ringing: "响铃中", accepted: "通话中", rejected: "已拒绝", missed: "未接听", ended: "已结束",
  };
  return (
    <div>
      <p className="mb-2 text-xs font-semibold text-[var(--dim)]">通话记录</p>
      {q.isLoading ? <p role="status" className="text-sm text-[var(--dim)]">通话记录加载中…</p>
        : q.isError ? <p role="alert" className="text-sm text-[var(--danger)]">通话记录加载失败。<button className="ml-1 font-medium underline" onClick={() => void q.refetch()}>重试</button></p>
        : (q.data?.items.length ?? 0) === 0
          ? <p className="text-sm text-[var(--dim)]">暂无通话记录，可在会话顶栏发起语音或视频通话。</p>
          : (
            <ul className="space-y-1.5">
              {q.data?.items.slice(0, 6).map((record) => (
                <li key={record.id} className="flex items-center gap-2 rounded-lg bg-[var(--surface2)] px-2.5 py-2 text-xs">
                  <Icon name={record.type === "video" ? "video" : "phone"} size={15} />
                  <span className="min-w-0 flex-1 truncate">
                    {record.type === "video" ? "视频" : "语音"} · {record.callerName} → {record.calleeName}
                  </span>
                  <span className="shrink-0 text-[var(--dim)]">
                    {statusLabel[record.status]}
                    {record.durationSeconds > 0 ? ` · ${fmtCallDuration(record.durationSeconds)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
      {q.data && q.data.total > Math.min(6, q.data.items.length) && (
        <p className="mt-1.5 text-[11px] text-[var(--dim)] num">
          共 {q.data.total} 条通话记录，此处显示最近 {Math.min(6, q.data.items.length)} 条
          {q.data.truncated ? `（响铃/通话中优先回 ${q.data.limit} 条，更早记录在此不可见）` : ""}
        </p>
      )}
    </div>
  );
}

/* AI 会话摘要卡片（会话关闭后出现在客户资料区）：要点 / 待办 / 情绪三段展示，
   接待客服/管理员可编辑保存（updateAiSummary，v4.0.0 非接待客服只读明示）；
   没有摘要时如实显示暂无，可手动补写。 */
function AiSummaryCard({ conv, canEdit, toast, invalidate }: {
  conv: Conv; canEdit: boolean; toast: (t: string) => void; invalidate: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const save = useMutation({
    mutationFn: () => api.updateAiSummary({ conversationId: conv.id, summary: draft }),
    onSuccess: () => { toast("AI 摘要已保存"); setEditing(false); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "摘要保存失败，请重试"),
  });
  // 摘要落库格式为「要点：…\n待办：…\n情绪：…」三行；解析不出三段时整段原样展示
  const sections = ["要点", "待办", "情绪"].map((label) => {
    const line = conv.aiSummary.split("\n").map((l) => l.trim())
      .find((l) => l.startsWith(`${label}：`) || l.startsWith(`${label}:`));
    return { label, text: line ? line.slice(label.length + 1).trim() : "" };
  });
  const parsed = sections.some((s) => s.text);
  return (
    <section aria-label="AI 摘要" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold">AI 摘要</h3>
        <Pill tone="violet">AI 生成</Pill>
        {!canEdit && (
          <span className="ml-auto text-[11px] text-[var(--dim)]">
            由 {conv.assignee} 接待，AI 摘要只有接待客服或管理员可编辑
          </span>
        )}
        {canEdit && !editing && (
          <button className={`${ghostCls} ml-auto !px-2 !py-1 text-xs`}
            onClick={() => { setDraft(conv.aiSummary); setEditing(true); }}>
            {conv.aiSummary ? "编辑摘要" : "补写摘要"}
          </button>
        )}
      </div>
      {editing ? (
        <div className="mt-2 space-y-2">
          <textarea {...FIELDS.updateAiSummary.summary} aria-label="AI 摘要内容"
            className={`${inputCls} resize-none`} rows={4} value={draft}
            placeholder={"要点：…\n待办：…\n情绪：…"}
            onChange={(e) => setDraft(e.target.value)} />
          <div className="flex justify-end gap-2">
            <button className={ghostCls} onClick={() => setEditing(false)}>取消</button>
            <button className={btnCls} disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "保存中…" : "保存摘要"}
            </button>
          </div>
        </div>
      ) : conv.aiSummary ? (
        <>
          {parsed ? (
            <dl className="mt-2 space-y-1.5 text-sm leading-relaxed">
              {sections.filter((s) => s.text).map((s) => (
                <div key={s.label} className="flex gap-2">
                  <dt className="w-10 shrink-0 font-medium text-[var(--dim)]">{s.label}</dt>
                  <dd className="min-w-0 whitespace-pre-wrap break-words">{s.text}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">{conv.aiSummary}</p>
          )}
          {conv.aiSummaryUpdatedAt && (
            <p className="mt-2 text-[11px] text-[var(--dim)] num">更新于 {fmtTime(conv.aiSummaryUpdatedAt)}</p>
          )}
        </>
      ) : (
        <p className="mt-2 text-sm text-[var(--dim)]">暂无 AI 摘要。会话关闭时会自动生成，生成失败时可点「补写摘要」手动填写。</p>
      )}
    </section>
  );
}

/* AI 质检小卡片：是否解决 / 情绪 / 服务评分 / 敏感词命中；无记录显示暂无质检 */
function AiQualityCard({ conversationId }: { conversationId: number }) {
  const q = useQuery({
    queryKey: ["aiQuality", conversationId],
    queryFn: () => api.getAiQuality({ conversationId }),
  });
  const quality = q.data?.quality ?? null;
  const sentimentLabel = quality?.sentiment === "positive" ? "正面"
    : quality?.sentiment === "neutral" ? "中性"
    : quality?.sentiment === "negative" ? "负面" : "未判定";
  const sentimentTone: PillTone = quality?.sentiment === "positive" ? "green"
    : quality?.sentiment === "negative" ? "red" : "gray";
  return (
    <section aria-label="AI 质检" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="flex items-center gap-2">
        <h3 className="text-sm font-semibold">质检</h3>
        <Pill tone="blue">AI 质检</Pill>
      </div>
      {q.isLoading ? (
        <p className="mt-2 text-sm text-[var(--dim)]">正在加载质检…</p>
      ) : q.isError ? (
        <p className="mt-2 text-sm text-[var(--dim)]">
          质检加载失败。<button className="font-medium text-[var(--accent)] underline" onClick={() => void q.refetch()}>重试</button>
        </p>
      ) : !quality ? (
        <p className="mt-2 text-sm text-[var(--dim)]">暂无质检。会话关闭后会自动生成质检结果。</p>
      ) : (
        <dl className="mt-2 space-y-1.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--dim)]">是否解决</dt>
            <dd>{(quality.finalResolved ?? quality.resolved) == null
              ? <Pill tone="gray">未判定</Pill>
              : (quality.finalResolved ?? quality.resolved) ? <Pill tone="green">已解决</Pill> : <Pill tone="amber">未解决</Pill>}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--dim)]">客户情绪</dt>
            <dd><Pill tone={sentimentTone}>{sentimentLabel}</Pill></dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--dim)]">服务评分</dt>
            <dd className="font-semibold num">{(quality.finalScore ?? quality.qualityScore) != null ? `${quality.finalScore ?? quality.qualityScore} / 5` : "未评分"}</dd>
          </div>
          {quality.finalScore != null && quality.qualityScore != null && quality.finalScore !== quality.qualityScore && (
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--dim)]">AI 原分</dt>
              <dd className="text-[var(--dim)] num">{quality.qualityScore} / 5</dd>
            </div>
          )}
          <div className="flex items-start justify-between gap-2">
            <dt className="shrink-0 text-[var(--dim)]">敏感词</dt>
            <dd className="min-w-0 text-right">
              {quality.sensitiveHits
                ? <span className="font-medium text-[var(--danger)]">命中：{quality.sensitiveHits}</span>
                : "无命中"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--dim)]">复核状态</dt>
            <dd>{quality.reviewStatus === "reviewed"
              ? <Pill tone="green">已复核{quality.reviewer ? ` · ${quality.reviewer}` : ""}</Pill>
              : <Pill tone="amber">待复核</Pill>}</dd>
          </div>
          {quality.reviewStatus === "reviewed" && quality.reviewComment && (
            <div className="flex items-start justify-between gap-2">
              <dt className="shrink-0 text-[var(--dim)]">复核评语</dt>
              <dd className="min-w-0 text-right">{quality.reviewComment}</dd>
            </div>
          )}
          {quality.source === "sampled" && (
            <p className="pt-1 text-xs text-[var(--dim)]">
              抽检入队{quality.sampleRule ? `（${quality.sampleRule}）` : ""}{quality.sampledBy ? ` · 抽检人 ${quality.sampledBy}` : ""}
            </p>
          )}
        </dl>
      )}
    </section>
  );
}

/* 交接摘要一屏视图（v2.8.1）：诉求/已尝试/情绪意图/关键信息/待办，
   来源诚实标注（模型生成/本地规则提炼（非 AI 生成）/人工编辑），
   接手客服可编辑并确认，确认人/时间留痕。 */
type HandoffSummaryT = { demand: string; attempted: string; emotionIntent: string; keyInfo: string; todo: string };
const HANDOFF_FIELDS: { key: keyof HandoffSummaryT; label: string }[] = [
  { key: "demand", label: "客户诉求" }, { key: "attempted", label: "已尝试方案" },
  { key: "emotionIntent", label: "情绪/意图" }, { key: "keyInfo", label: "关键信息" },
  { key: "todo", label: "待办" },
];
function handoffSourceLabel(source: string): string {
  return source === "model" ? "模型生成"
    : source === "local_rule" ? "本地规则提炼（非 AI 生成）"
    : source === "manual" ? "人工编辑" : "";
}
function HandoffSummaryView({ conversationId, summary, source, confirmedBy, confirmedAt, toast, invalidate, editable }: {
  conversationId: number; summary: HandoffSummaryT | null; source: string;
  confirmedBy?: string; confirmedAt?: string | null;
  toast: (t: string) => void; invalidate: () => void; editable?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<HandoffSummaryT>(
    summary ?? { demand: "", attempted: "", emotionIntent: "", keyInfo: "", todo: "" });
  const save = useMutation({
    mutationFn: () => api.updateHandoffSummary({ conversationId, summary: form, confirm: true }),
    onSuccess: () => { toast("交接摘要已确认"); setEditing(false); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "保存交接摘要失败"),
  });
  if (!summary && !editing) return null;
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-[var(--dim)]">交接摘要</span>
        {source && <span className="rounded-full bg-[var(--surface2)] px-2 py-0.5 text-xs text-[var(--dim)]">{handoffSourceLabel(source)}</span>}
        {confirmedBy
          ? <span className="text-xs text-[var(--dim)]">已由 {confirmedBy} 确认{confirmedAt ? ` · ${new Date(confirmedAt).toLocaleString()}` : ""}</span>
          : <span className="text-xs text-amber-700 dark:text-amber-300">待接手客服确认</span>}
        {editable && !editing && (
          <button className={`${ghostCls} ml-auto`} onClick={() => { setForm(summary ?? form); setEditing(true); }}>编辑并确认</button>
        )}
        {!editable && !editing && (
          <span className="ml-auto text-xs text-[var(--dim)]">仅当前接待、转接发起人、待接手指定客服/技能组成员或管理员可编辑确认</span>
        )}
      </div>
      {editing ? (
        <div className="mt-2 space-y-2">
          {HANDOFF_FIELDS.map(({ key, label }) => (
            <Field key={key} label={label}>
              <textarea aria-label={`交接摘要${label}`} className={`${inputCls} resize-none`} rows={2}
                value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
            </Field>
          ))}
          <div className="flex justify-end gap-2">
            <button className={ghostCls} onClick={() => setEditing(false)}>取消</button>
            <button className={btnCls} disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "保存中…" : "保存并确认"}
            </button>
          </div>
        </div>
      ) : summary && (
        <dl className="mt-1.5 space-y-1.5 text-sm leading-relaxed">
          {HANDOFF_FIELDS.filter(({ key }) => summary[key]).map(({ key, label }) => (
            <div key={key} className="flex gap-2">
              <dt className="w-20 shrink-0 text-[var(--dim)]">{label}</dt>
              <dd className="min-w-0 whitespace-pre-wrap break-words">{summary[key]}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/* 转接面板：先选目标技能组（组名+成员数），再选组内具体客服或只选组进公共池；
   没有技能组时可直接指定客服。转接原因与一句话摘要必填，待办选填。 */
const TRANSFER_REASONS = ["问题类型不符", "需要更高权限", "客户要求", "需专家处理"] as const;
type TransferCandidate = { agent: Settings["agents"][number]; load: number; blockedReason: string };
function TransferPanel({ conv, skillGroups, groupsLoading, candidates, onClose, toast, invalidate }: {
  conv: Conv; skillGroups: SkillGroup[]; groupsLoading: boolean;
  candidates: TransferCandidate[];
  onClose: () => void; toast: (t: string) => void; invalidate: () => void;
}) {
  const modalRef = useModalFocus(true, onClose);
  const [groupName, setGroupName] = useState("");
  const [agentName, setAgentName] = useState("");
  const [reason, setReason] = useState("");
  const [summary, setSummary] = useState("");
  const [todo, setTodo] = useState("");
  const [error, setError] = useState("");
  const group = skillGroups.find((g) => g.name === groupName);
  const candidateOf = (name: string) => candidates.find((c) => c.agent.name === name);
  /* v3.8.0：候选不列当前接待客服（服务端同口径拒绝
     转回原接待人）；选组时只列组内成员，与服务端
     「组+人须一致」校验对齐。 */
  const agentOptions = (group
    ? group.members.map((name) => candidateOf(name) ?? {
        agent: { name, group: group.name, online: false, account: "", presence: "offline" as const, enabled: true, capacity: 5 },
        load: 0, blockedReason: "离线",
      })
    : candidates).filter(({ agent: a }) =>
      identityKey(a.name) !== identityKey(conv.assignee));
  const submit = useMutation({
    mutationFn: () => api.transferConversation({
      conversationId: conv.id, toGroup: groupName, toAgent: agentName,
      reason, summary: summary.trim(), todo: todo.trim(),
    }),
    onSuccess: () => {
      toast(groupName
        ? `已转接至${groupName}${agentName ? `（${agentName}）` : "公共池"}，等待接手`
        : `已转接给 ${agentName}，等待接手`);
      onClose();
      invalidate();
    },
    onError: (e) => setError(e instanceof Error && e.message ? e.message : "转接失败，请重试"),
  });
  const handleSubmit = () => {
    if (!groupName && !agentName) { setError("请选择目标技能组或目标客服"); return; }
    if (!reason) { setError("请选择转接原因"); return; }
    setError("");
    submit.mutate();
  };
  return (
    <div ref={modalRef} tabIndex={-1} className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-4 sm:items-center"
      role="dialog" aria-modal="true" aria-label="转接会话">
      <div className="scrollthin max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[var(--surface)] p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold">转接会话</h2>
          <button aria-label="关闭转接面板" className="px-2 text-xl leading-none text-[var(--dim)]" onClick={onClose}>×</button>
        </div>
        <p className="mt-1 text-sm text-[var(--dim)]">将 {conv.visitorName} 的会话转给其他技能组或客服，交接信息会随会话一起过去，转接成功会给指定客服（只选组时给组内成员）发站内通知提醒接手。同时选组与客服时只能选组内客服；不能转回当前接待客服。</p>
        <div className="mt-4 space-y-3">
          <Field label="目标技能组">
            {groupsLoading ? (
              <p className="text-sm text-[var(--dim)]">正在加载技能组…</p>
            ) : skillGroups.length === 0 ? (
              <p className="text-sm text-[var(--dim)]">暂无技能组，管理员可在设置「技能组管理」新建；也可以直接指定客服转接。</p>
            ) : (
              <div className="space-y-1.5" role="radiogroup" aria-label="目标技能组">
                <label className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${groupName === "" ? "border-[var(--accent)] bg-[var(--accent)]/5" : "border-[var(--border)]"}`}>
                  <input type="radio" name="transfer-group" aria-label="不选组，直接指定客服" checked={groupName === ""}
                    onChange={() => { setGroupName(""); setAgentName(""); }} />
                  不选组，直接指定客服
                </label>
                {skillGroups.map((g) => (
                  <label key={g.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${groupName === g.name ? "border-[var(--accent)] bg-[var(--accent)]/5" : "border-[var(--border)]"}`}>
                    <input type="radio" name="transfer-group" aria-label={`转接到${g.name}`} checked={groupName === g.name}
                      onChange={() => { setGroupName(g.name); setAgentName(""); }} />
                    <span className="min-w-0 flex-1">
                      <span className="font-medium">{g.name}</span>
                      <span className="text-[var(--dim)]"> · {g.members.length} 位客服</span>
                      {g.questionTypes && <span className="block truncate text-xs text-[var(--dim)]">负责：{g.questionTypes}</span>}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </Field>
          <Field label={group ? "组内客服（不选则进公共池）" : "目标客服"}>
            <select aria-label={group ? "组内客服" : "目标客服"} className={inputCls} value={agentName}
              onChange={(e) => setAgentName(e.target.value)}>
              <option value="">{group ? "只选组，进公共池等待接手" : "请选择客服"}</option>
              {agentOptions.map(({ agent: a, load, blockedReason }) => (
                <option key={a.name} value={a.name} disabled={Boolean(blockedReason)}>
                  {a.name}（{a.presence === "online" ? "在线" : a.presence === "busy" ? "忙碌" : "离线"} · 接待 {load}/{a.capacity}{blockedReason ? ` · ${blockedReason}` : ""}）
                </option>
              ))}
            </select>
            {group && group.members.length === 0 && (
              <p className="mt-1 text-xs text-[var(--dim)]">该组暂无成员（成员表与坐席所属组均无），转接后进公共池，任意客服可接手。</p>
            )}
          </Field>
          <Field label="转接原因（必填）">
            <select aria-label="转接原因" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">请选择转接原因</option>
              {TRANSFER_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          <Field label="一句话摘要（选填，留空自动生成交接摘要）">
            <input {...FIELDS.transferConversation.summary} aria-label="转接摘要" className={inputCls}
              placeholder="留空将自动生成交接摘要（诉求/已尝试/情绪意图/关键信息/待办）"
              value={summary} onChange={(e) => setSummary(e.target.value)} />
          </Field>
          <Field label="待办（选填）">
            <input {...FIELDS.transferConversation.todo} aria-label="转接待办" className={inputCls}
              placeholder="如：接手后先核对订单号再回复"
              value={todo} onChange={(e) => setTodo(e.target.value)} />
          </Field>
          {error && <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-2 text-sm font-medium text-[var(--danger)]">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button className={ghostCls} onClick={onClose}>取消</button>
            <button className={btnCls} disabled={submit.isPending} onClick={handleSubmit}>
              {submit.isPending ? "转接中…" : "确认转接"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- 工作台 ---------------- */
function Workbench({ conversations, settings, currentUser, selected, setSelected, goVisitor, goSettings, goMine, goTickets, goKnowledge, notifications, setNotifications, liveAlert, setLiveAlert, toast, invalidate }: {
  conversations: Conv[]; settings: Settings; currentUser: CurrentUser; selected: number | null;
  setSelected: (id: number | null) => void; goVisitor: () => void; goSettings: () => void; goMine: () => void;
  goTickets: () => void; goKnowledge: () => void;
  notifications: SysNotification[]; setNotifications: (list: SysNotification[]) => void;
  liveAlert: string; setLiveAlert: (v: string) => void;
  toast: (t: string) => void; invalidate: () => void;
}) {
  const { t, locale } = useLocale();
  // 对话筛选刷新恢复：初始值读 localStorage（工作台切页重挂载也恢复），变更同步写回
  const [filterState, setFilterState] = useState<ConvFilterState>(storedConvFilter);
  const filter = filterState.status;
  const channelFilter = filterState.channel;
  const search = filterState.search;
  const updateFilterState = (patch: Partial<ConvFilterState>) => {
    setFilterState((prev) => {
      const next = { ...prev, ...patch };
      persistConvFilter(next);
      return next;
    });
  };
  const setFilter = (next: string) => updateFilterState({ status: next });
  const setChannelFilter = (next: string) => updateFilterState({ channel: next });
  const setSearch = (next: string) => updateFilterState({ search: next });
  const awaitingOnly = filterState.awaitingOnly;
  const convSort = filterState.sort;
  const [showDemo, setShowDemo] = useState(false);
  const [simulateFailure, setSimulateFailure] = useState<"none" | "blocked" | "platform">("none");
  const [acceptAlert, setAcceptAlert] = useState<{ title: string; body: string } | null>(null);
  const acceptRef = useModalFocus(acceptAlert !== null, () => setAcceptAlert(null));
  // 默认视为已连接，只在浏览器发出 offline 事件时才显示断开（沙箱环境 navigator.onLine 不可靠）
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  /* v4.1.4：回复草稿按会话独立保留——此前全工作台只有一个
     draft，切会话即清空（见下方 selected 变化 effect），客服
     给甲写一半长回复、切去看乙的紧急消息，回来草稿全没了，
     只能重打；工单备注早已按工单独立保存，回复草稿漏了。
     只存本页内存（不落 localStorage、不上传服务端：草稿可能
     含客户信息，切到工单/知识页回来仍在，刷新即清、换账号
     登录看不到上一位客服的草稿），最多留 50 个
     会话的草稿、超限淘汰最旧的（当前会话永不淘汰）。 */
  const [draftsByConversation, setDraftsByConversationState] =
    useState<Record<number, string>>(() =>
      agentDraftStore.owner === currentUser.agentName
        ? agentDraftStore.drafts : {});
  const setDraftsByConversation = (
    updater: (prev: Record<number, string>) => Record<number, string>,
  ) => setDraftsByConversationState((prev) => {
    const next = updater(prev);
    agentDraftStore = { owner: currentUser.agentName, drafts: next };
    return next;
  });
  const draft = selected != null ? draftsByConversation[selected] ?? "" : "";
  const setDraftFor = (conversationId: number | null, text: string) => {
    if (conversationId == null) return;
    setDraftsByConversation((prev) => {
      if (!text) {
        if (!(conversationId in prev)) return prev;
        const next = { ...prev };
        delete next[conversationId];
        return next;
      }
      const next = { ...prev, [conversationId]: text };
      const keys = Object.keys(next);
      while (keys.length > 50) {
        const oldest = keys.find((k) => Number(k) !== conversationId);
        if (!oldest) break;
        delete next[Number(oldest)];
        keys.splice(keys.indexOf(oldest), 1);
      }
      return next;
    });
  };
  const setDraft = (text: string) => setDraftFor(selected, text);
  const [showPhrases, setShowPhrases] = useState(false);
  const [personalPhrase, setPersonalPhrase] = useState({ title: "", body: "" });
  const [phraseScope, setPhraseScope] = useState<PhraseScopeFilter>("all");
  const [phraseQuery, setPhraseQuery] = useState("");
  const [showProfile, setShowProfile] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  // 手机端转接摘要默认收起（只露原因+原问题一行），点开看完整摘要；桌面端始终展开
  const [handoffExpanded, setHandoffExpanded] = useState(false);
  // 对话列表分桶（我的/等待中/全部/已暂停/已关闭）与标签筛选：桶存入既有筛选持久化，
  // 标签为本次会话内筛选，点已选标签取消
  const bucket: ConvBucket = (CONV_BUCKETS as readonly string[]).includes(filter)
    ? filter as ConvBucket : "all";
  const [tagFilter, setTagFilter] = useState("");
  const [starredOnly, setStarredOnly] = useState(false);
  /* v4.2.0：只看我关注的会话（个人跟进标记，非接待人
     也可关注，访客新消息站内通知关注者） */
  const [followedOnly, setFollowedOnly] = useState(false);
  // 会话批量操作（v2.2.0）：多选模式 + 批量关闭（二次确认）/打标签；
  // 权限口径与服务端一致：管理员全部，普通客服仅自己接待的会话
  const [batchMode, setBatchMode] = useState(false);
  const [batchSelected, setBatchSelected] = useState<Set<number>>(new Set());
  const [batchTagText, setBatchTagText] = useState("");
  const [batchConfirmClose, setBatchConfirmClose] = useState(false);
  const [batchResult, setBatchResult] = useState("");
  // 按条件导出（v2.8.4，管理员）：状态/渠道/标签/关键词/日期/重点字段
  const [exportForm, setExportForm] = useState({
    status: "", channel: "", tag: "", keyword: "", from: "", to: "", keyField: "", assignee: "",
  });
  const [quote, setQuote] = useState<QuoteTarget | null>(null);
  useEffect(() => { setQuote(null); }, [selected]);
  // 转接面板 / 拒绝转接原因 / AI 建议浮层
  const [showTransfer, setShowTransfer] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [showSuggest, setShowSuggest] = useState(false);
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const touchY = useRef<number | null>(null);
  const composerKb = useKeyboardInset();
  // 音视频通话 / 图片表情 / 聊天转账红包（v1.6.0 前端第二批）
  const [callRequest, setCallRequest] = useState<CallRequest>(null);
  const [autoAcceptCall, setAutoAcceptCall] = useState<{ callId: number; nonce: number } | null>(null);
  const [incomingElsewhere, setIncomingElsewhere] = useState<{ convId: number; call: CallRecord } | null>(null);
  const imageSender = useImageSender(selected, "agent", toast, invalidate);
  const transfersQ = useQuery({
    queryKey: ["chatTransfers", selected], enabled: selected != null,
    queryFn: () => api.listChatTransfers({ conversationId: selected ?? 0 }),
    refetchInterval: 3000, refetchIntervalInBackground: true,
  });
  const claimTransfer = useMutation({
    mutationFn: (id: number) => api.claimChatTransfer({ transferId: id, claimerRole: "agent" }),
    onSuccess: () => { toast("已领取，等待管理员打款"); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "领取失败，请重试"),
  });
  const returnTransfer = useMutation({
    mutationFn: (id: number) => api.returnChatTransfer({ transferId: id, role: "agent" }),
    onSuccess: () => { toast("已退回"); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "退回失败，请重试"),
  });
  const confirmCollection = useMutation({
    mutationFn: (a: { id: number; collectionRef: string }) =>
      api.confirmChatTransferCollection({ transferId: a.id, collectionRef: a.collectionRef }),
    onSuccess: () => { toast("已确认收款，待领取"); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "确认收款失败，请重试"),
  });
  const payoutTransfer = useMutation({
    mutationFn: (a: { id: number; payeeAccount: string }) =>
      api.executeTransferPayout({ transferId: a.id, payeeAccount: a.payeeAccount }),
    onSuccess: (r) => { toast(r.ok ? "打款完成" : r.message); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "打款失败，请重试"),
  });
  /* 全局来电检测（v3.0.7）：服务端一次查询全部响铃中的访客来电
     （当前会话由 CallManager 直接弹），其他会话来电弹全局提示，
     接听时切到该会话再接通。此前只扫列表前 12 条逐个查，靠后/
     被筛选掉的会话来电不弹窗。 */
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      try {
        const { items } = await api.listRingingCalls({});
        if (stopped) return;
        const ringing = items.find((x) => x.conversationId !== selected);
        setIncomingElsewhere((prev) => !ringing ? null
          : prev?.call.id === ringing.id ? prev
          : { convId: ringing.conversationId, call: ringing });
      } catch { /* 查询失败本轮跳过，下轮重试 */ }
    };
    void tick();
    const timer = setInterval(() => void tick(), 4000);
    return () => { stopped = true; clearInterval(timer); };
  }, [selected]);
  /* 桌面三栏宽度：会话列表可拖宽（240–420px，localStorage 持久化，刷新保持）；
     客户档案栏可收起（选择持久化）。无保存偏好时按窗口宽默认：≥1400px 展开档案栏
     （1440 三栏），更窄默认收起（1280 时聊天区不再被挤到 480px 以下）。
     有效列表宽还会按窗口宽钳制；「档案栏展开时聊天区至少 480px」只在 1280px
     及以上视口成立，1024–1215px 视口下不成立（列表最低 240px 时聊天区不足
     480px），该区间不作此保证。 */
  const [listWidth, setListWidth] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem("juzhong-list-width"));
      return Number.isFinite(v) && v >= 240 && v <= 420 ? v : 320;
    } catch { return 320; }
  });
  const [profileOpen, setProfileOpen] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem("juzhong-profile-open");
      if (v === "1") return true;
      if (v === "0") return false;
    } catch { /* 存储不可用时按窗口宽默认 */ }
    return window.innerWidth >= 1400;
  });
  const [viewportW, setViewportW] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setViewportW(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const toggleProfilePanel = () => {
    setProfileOpen((open) => {
      try { localStorage.setItem("juzhong-profile-open", open ? "0" : "1"); } catch { /* 忽略 */ }
      return !open;
    });
  };
  // 侧栏 224px（md 起，--layout-nav-w 令牌；旧值 208 与令牌脱节会把聊天区挤到 480 以下）
  // + 档案栏 288px（lg 起且展开时）之外按 480px 钳制列表宽；
  // 聊天区至少 480px 只在 1280px 及以上视口成立，1024–1215px 视口下不成立
  const sidebarW = viewportW >= 768 ? 224 : 0;
  const profileW = viewportW >= 1024 && profileOpen ? 288 : 0;
  const maxListWidth = Math.max(240, Math.min(420, viewportW - sidebarW - profileW - 480));
  const effectiveListWidth = Math.min(listWidth, maxListWidth);
  const persistListWidth = (w: number) => {
    const next = Math.round(Math.max(240, Math.min(420, w)));
    setListWidth(next);
    try { localStorage.setItem("juzhong-list-width", String(next)); } catch { /* 忽略 */ }
  };
  const [draggingList, setDraggingList] = useState(false);
  const startListDrag = (e: ReactPointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = effectiveListWidth;
    setDraggingList(true);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const onMove = (ev: PointerEvent) => {
      setListWidth(Math.round(Math.max(240, Math.min(maxListWidth, startW + ev.clientX - startX))));
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setDraggingList(false);
      persistListWidth(Math.max(240, Math.min(maxListWidth, startW + ev.clientX - startX)));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  useEffect(() => {
    /* v4.1.4：切会话不再清草稿（按会话保留，回来继续写） */
    setShowMenu(false); setShowProfile(false); setShowPhrases(false);
    setHandoffExpanded(false); setShowTransfer(false); setRejecting(false);
    setRejectReason(""); setShowSuggest(false);
  }, [selected]);
  // 手机端客户抽屉 /「···」菜单打开时锁定背后页面滚动（body + html overflow hidden），关闭后恢复原值；
  // 桌面端客户档案是静态栏，不锁滚动。窗口跨过手机断点时同步上锁/解锁，避免锁残留。
  useEffect(() => {
    if (!showProfile && !showMenu) return;
    const mq = window.matchMedia("(max-width: 767px)");
    const body = document.body;
    const html = document.documentElement;
    const prev = {
      bodyOverflow: body.style.overflow, htmlOverflow: html.style.overflow,
      bodyOverscroll: body.style.overscrollBehavior, htmlOverscroll: html.style.overscrollBehavior,
    };
    let locked = false;
    const apply = () => {
      if (mq.matches && !locked) {
        locked = true;
        body.style.overflow = "hidden";
        html.style.overflow = "hidden";
        body.style.overscrollBehavior = "none";
        html.style.overscrollBehavior = "none";
      } else if (!mq.matches && locked) {
        locked = false;
        body.style.overflow = prev.bodyOverflow;
        html.style.overflow = prev.htmlOverflow;
        body.style.overscrollBehavior = prev.bodyOverscroll;
        html.style.overscrollBehavior = prev.htmlOverscroll;
      }
    };
    apply();
    mq.addEventListener("change", apply);
    return () => {
      mq.removeEventListener("change", apply);
      if (locked) {
        body.style.overflow = prev.bodyOverflow;
        html.style.overflow = prev.htmlOverflow;
        body.style.overscrollBehavior = prev.bodyOverscroll;
        html.style.overscrollBehavior = prev.htmlOverscroll;
      }
    };
  }, [showProfile, showMenu]);
  // 桌面端打开工作台自动选中第一条待接入（没有则第一条），不留半屏空白；手机端保持先看列表。
  // 演示对话默认隐藏，自动选中也只从真实对话里选，避免列表看不见、聊天区却开着演示对话。
  // 刷新恢复的选中对话优先：selected 非空时不重算；只有无选中（含恢复的对话已被
  // 删除而清除、关演示开关清掉选中）时才自动选。手机端返回列表清选中后不自动重选。
  useEffect(() => {
    if (selected == null && conversations.length > 0 && window.matchMedia("(min-width: 768px)").matches) {
      const real = conversations.filter((c) => !c.isDemo);
      const first = real.find((c) => c.status === "waiting") ?? real[0];
      if (first) setSelected(first.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, conversations.length]);
  // 恢复的选中对话若是演示对话，把演示开关打开，让列表里也能看到它（与刷新前一致）；
  // 用户手动关开关时已有逻辑先清选中，不会被这里重新打开
  useEffect(() => {
    if (selected != null && conversations.find((c) => c.id === selected)?.isDemo) setShowDemo(true);
  }, [selected, conversations]);
  const phrasesQ = useQuery({ queryKey: ["phrases"], queryFn: () => api.listPhrases({}) });
  const allPhrases = phrasesQ.data?.items ?? [];
  const visiblePhrases = filterPhrases(allPhrases, phraseScope, phraseQuery);
  // 当前对话打开且页面在前台时 3 秒轮询，后台放宽到 12 秒，切回立即拉取
  const pageVisible = usePageVisible();
  const detailVisible = pageVisible && selected != null;
  const detailQ = useQuery({
    queryKey: ["conversation", selected], enabled: selected != null,
    queryFn: () => getConversationSync(selected ?? 0),
    refetchInterval: messagePollInterval(pageVisible, selected != null),
    refetchIntervalInBackground: true,
  });
  useRefetchOnVisible(detailVisible, () => { if (!detailQ.isFetching) void detailQ.refetch(); });
  const conv = detailQ.data?.conversation ?? conversations.find((c) => c.id === selected) ?? null;
  const messages = detailQ.data?.messages ?? [];
  const latestTransfer = detailQ.data?.latestTransfer ?? null;
  const convEvents = detailQ.data?.events ?? [];
  // 会话占用（v1.7.0 Track 2）：当前打开的会话是否正被其他客服占用；
  // 占用时输入框置灰、发送类入口禁用，抢接走二次确认流程
  const occupancy = conv?.occupancy ?? null;
  const occupiedByOther = conv?.status === "active" && occupancy != null && occupancy.by !== currentUser.agentName;
  /* v4.0.0：标签/备注/置顶/星标/AI 摘要只有接待客服或管理员
     可改（无接待人公共池可整理），与服务端同口径禁用明示，
     非接待客服不再点保存才被拒。 */
  const canEditInternals = !conv || currentUser.role === "admin"
    || !conv.assignee
    || identityKey(conv.assignee) === identityKey(currentUser.agentName);
  const [takeoverPreview, setTakeoverPreview] = useState<{ currentAssignee: string; handledSince: string; handledMinutes: number } | null>(null);
  const takeoverRef = useModalFocus(takeoverPreview !== null, () => setTakeoverPreview(null));
  const [takeoverReason, setTakeoverReason] = useState("");
  const [takeoverBusy, setTakeoverBusy] = useState(false);
  const openTakeover = async () => {
    if (!conv) return;
    setTakeoverBusy(true);
    try {
      const r = await api.takeoverConversation({ conversationId: conv.id, confirmed: false });
      setTakeoverPreview({
        currentAssignee: r.currentAssignee,
        handledSince: r.handledSince ?? conv.handledAt ?? conv.updatedAt,
        handledMinutes: r.handledMinutes,
      });
      setTakeoverReason("");
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : "无法抢接，请重试");
      invalidate();
    } finally { setTakeoverBusy(false); }
  };
  const confirmTakeover = async () => {
    if (!conv) return;
    setTakeoverBusy(true);
    try {
      await api.takeoverConversation({ conversationId: conv.id, confirmed: true, reason: takeoverReason.trim() });
      setTakeoverPreview(null);
      toast("已接手该会话");
      invalidate();
    } catch (e) {
      toast(e instanceof Error && e.message ? e.message : "抢接失败，请重试");
      setTakeoverPreview(null);
      invalidate();
    } finally { setTakeoverBusy(false); }
  };
  // 操作活跃心跳（占用超时判断用）：真实指针/键盘操作才发，节流 60 秒；
  // 列表轮询不算操作，否则「长时间无操作」永远触发不了
  const lastActivityPing = useRef(0);
  useEffect(() => {
    const ping = () => {
      const now = Date.now();
      if (now - lastActivityPing.current < 60000) return;
      lastActivityPing.current = now;
      void api.markActivity({}).catch(() => { /* 心跳失败不打扰工作 */ });
    };
    ping();
    window.addEventListener("pointerdown", ping);
    window.addEventListener("keydown", ping);
    return () => {
      window.removeEventListener("pointerdown", ping);
      window.removeEventListener("keydown", ping);
    };
  }, []);
  // 今日概览条：今日对话 / 等待中 / 待处理工单用 stats 真实数据（全部范围口径），
  // 已暂停用对话列表真实计数（stats 无此项）；没有数据就是 0，不编造
  const overviewQ = useQuery({
    queryKey: ["stats", "all"],
    queryFn: () => api.stats({ range: "all", timeZone: viewerTimeZone() }),
    refetchInterval: 10000,
  });
  /* v1.9.0 全文检索：搜索框输入后防抖 350ms 查服务端 FTS 索引（跨全部
     会话消息/工单/知识库，不再只过滤已加载对话的最近约 4000 字）；
     列表本地过滤照常叠加，两者互不替代。 */
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);
  /* v3.0.6：分桶+标签+星标+待回复+搜索（防抖）+渠道+演示开关
     全部服务端筛选——此前搜索/渠道/演示只在 200 条窗口前端
     过滤，更早会话查不到、演示占窗。 */
  const bucketQ = useQuery({
    queryKey: ["conversations", bucket, tagFilter, starredOnly, followedOnly, awaitingOnly, convSort, debouncedSearch, channelFilter, showDemo],
    queryFn: () => listConversationsSync({ bucket, tag: tagFilter, starredOnly, followedOnly, awaitingOnly, sort: convSort, search: debouncedSearch, channel: channelFilter, includeDemo: showDemo }),
    refetchInterval: messagePollInterval(pageVisible, true),
    refetchIntervalInBackground: true,
  });
  useRefetchOnVisible(pageVisible, () => { if (!bucketQ.isFetching) void bucketQ.refetch(); });
  const globalSearchQ = useQuery({
    queryKey: ["globalSearch", debouncedSearch],
    queryFn: () => api.searchAll({ keyword: debouncedSearch, limit: 20 }),
    enabled: debouncedSearch.length > 0,
    staleTime: 10000,
  });
  // 宏与技能组（转接面板选组用）：全员可读，维护在设置页（管理员）
  const macrosQ = useQuery({ queryKey: ["macros"], queryFn: () => api.listMacros({}) });
  const macros = macrosQ.data?.items ?? [];
  const skillGroupsQ = useQuery({ queryKey: ["skillGroups"], queryFn: () => api.listSkillGroups({}) });
  const skillGroups = skillGroupsQ.data?.items ?? [];
  // 刷新恢复的选中对话若已被删除（详情查不到），清除持久化选中，桌面端再走自动选中，
  // 手机端回到列表；加载中 detailQ.data 为空时不清，避免误清尚未返回的恢复选中
  useEffect(() => {
    if (selected != null && detailQ.data && detailQ.data.conversation == null) setSelected(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, detailQ.data]);

  // 敏感词发送前提醒：服务端命中敏感词且未确认时不发送，弹提醒由客服决定改后重发或确认坚持发送
  const [sensitiveAlert, setSensitiveAlert] = useState<{ hits: string[]; body: string; clientMessageId: string; conversationId: number } | null>(null);
  const sensitiveRef = useModalFocus(sensitiveAlert !== null, () => setSensitiveAlert(null));
  const send = useMutation({
    mutationFn: (v: { body: string; confirmSensitive?: boolean; clientMessageId: string; conversationId: number }) => api.agentSend({
      conversationId: v.conversationId, body: v.body, agentName: currentUser.agentName, simulateFailure,
      confirmSensitive: v.confirmSensitive ?? false,
      quotedMessageId: quote?.id ?? 0,
      clientMessageId: v.clientMessageId,
    }),
    onSuccess: (r, v) => {
      if (r.needConfirm) { setSensitiveAlert({ hits: r.hits, body: v.body, clientMessageId: v.clientMessageId, conversationId: v.conversationId }); return; }
      setSensitiveAlert(null);
      /* v4.1.4：只清发送所在会话的草稿；发送途中切走时，
         新会话里正在写的草稿不能被这次发送成功清掉 */
      setDraftFor(v.conversationId, "");
      if (selected === v.conversationId) setQuote(null);
      if (!r.delivered) toast(`未送达（${r.failureLabel || "未知原因"}）：${r.failureReason}。${r.failureHint}`);
      invalidate();
    },
    onError: (e) => {
      const msg = e instanceof Error && e.message ? e.message : t.sendFail;
      if (msg.startsWith("已被")) setAcceptAlert({ title: t.alreadyAcceptedTitle, body: msg });
      else toast(msg);
      invalidate();
    },
  });
  const retrySend = useMutation({
    mutationFn: (messageId: number) => api.retryMessage({ messageId, simulateFailure }),
    onSuccess: (r) => { toast(r.delivered ? "重发成功，已送达" : `仍未送达（${r.failureLabel || "未知原因"}）：${r.failureReason}。${r.failureHint}`); invalidate(); },
    onError: () => toast(t.sendFail),
  });
  const recall = useMutation({
    mutationFn: (messageId: number) => api.recallMessage({
      messageId, conversationId: selected ?? 0,
    }),
    onSuccess: () => { toast("消息已撤回"); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "撤回失败，请重试"),
  });
  /* v3.4.4：已结束会话重新开启——有原接待人恢复接待中（服务端
     查账号到期/坐席已满与坐席可分配，拒绝弹错），无人接待回
     等待队列，不再造「接待中无人」假状态。 */
  const update = useMutation({
    mutationFn: (args: Parameters<typeof api.updateConversation>[0]) => api.updateConversation(args),
    onSuccess: invalidate,
    onError: (e) => toast(e instanceof Error && e.message ? e.message : t.opFail),
  });
  /* v4.2.0：关注/取消关注会话（个人跟进标记，非接待人
     也可关注；访客新消息站内通知关注者，不抢接待） */
  const setFollow = useMutation({
    mutationFn: (args: { conversationId: number; following: boolean }) =>
      api.setConversationFollow(args),
    onSuccess: (r) => {
      toast(r.following
        ? "已关注该会话，访客发新消息会站内通知你（不改变接待归属）"
        : "已取消关注该会话");
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : t.opFail),
  });
  // 免打扰（v2.7.13）：存服务端本人名下，跨设备生效；只静音提醒
  const dndUntil = settings.dndByAgent[currentUser.agentName];
  const dndActive = Boolean(dndUntil && new Date(dndUntil).getTime() > Date.now());
  const setDnd = useMutation({
    mutationFn: (until: string | null) => api.setDoNotDisturb({ until }),
    onSuccess: (r) => {
      toast(r.dndUntil
        ? `免打扰已开启，到 ${fmtTime(r.dndUntil, locale)} 前不弹来访/新消息提醒（不影响在线与分配）`
        : "免打扰已关闭，提醒恢复");
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "免打扰设置失败，请重试"),
  });
  const autoAssign = useMutation({
    mutationFn: (conversationId: number) => api.autoAssign({ conversationId }),
    onSuccess: (r) => { toast(r.message); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : t.opFail),
  });
  const setMember = useMutation({
    mutationFn: (args: { name: string; level: number }) => api.setMemberLevel(args),
    onSuccess: () => { toast("会员等级已保存"); invalidate(); },
    /* v3.7.1：等级保存失败明示服务端原因，不只弹通用失败 */
    onError: (e) => toast(e instanceof Error && e.message ? e.message : t.opFail),
  });
  const demo = useMutation({
    mutationFn: () => api.loadDemo({}),
    onSuccess: () => { toast(t.demoLoaded); invalidate(); },
    onError: () => toast(t.loadDemoFail),
  });
  const addPersonalPhrase = useMutation({
    mutationFn: () => api.savePhrase({
      title: personalPhrase.title.trim(), body: personalPhrase.body.trim(),
      category: "通用", scope: "personal",
    }),
    onSuccess: () => {
      toast("个人话术已添加，仅你可见");
      setPersonalPhrase({ title: "", body: "" });
      setPhraseScope("personal");
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : t.opFail),
  });
  const exportConversations = useMutation({
    mutationFn: () => api.exportConversationsCsv({
      status: exportForm.status
        ? exportForm.status as "bot" | "waiting" | "active" | "closed" | "snoozed"
        : undefined,
      channel: exportForm.channel, tag: exportForm.tag.trim(),
      /* v3.1.1：接通服务端已有 assignee 筛选——此前导出表单
         无接待客服项，管理员无法只导出某位客服的对话。 */
      assignee: exportForm.assignee,
      keyword: exportForm.keyword.trim(),
      keyField: exportForm.keyField as "" | "phone" | "email" | "orderNo" | "any",
      from: exportForm.from, to: exportForm.to, timeZone: viewerTimeZone(),
    }),
    onSuccess: (r) => {
      downloadCsvFile(r.filename, r.csv);
      toast(r.truncated
        ? `已导出 ${r.count} 条对话（已达 5000 条上限，请缩小条件再导出剩余部分）`
        : `已导出 ${r.count} 条对话`);
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "导出失败，请重试"),
  });
  const toTicketKeyRef = useRef<RequestKeySlot>(null);
  const toTicket = useMutation({
    mutationFn: (c: Conv) => api.saveTicket({
      title: t.ticketTitle(c.visitorName), description: c.lastMessage || t.ticketDescFallback,
      contact: c.contact, priority: "普通", status: "待处理", conversationId: c.id,
      clientRequestId: requestKeyFor(toTicketKeyRef,
        `conv:${c.id}|${c.lastMessage}|${c.contact}`),
    }),
    onSuccess: () => { toTicketKeyRef.current = null; toast(t.ticketCreated); invalidate(); },
    onError: () => toast(t.ticketFail),
  });
  // 会话暂停：15 分钟 / 1 小时 / 明天上午 9 点回流；取消暂停恢复等待中。
  // 到期自动回流由服务端在读取时完成，前端刷新即见。
  const snooze = (c: Conv, choice: string) => {
    if (choice === "cancel") {
      update.mutate({ id: c.id, snoozeUntil: null }, { onSuccess: () => toast("已取消暂停，会话回到等待中") });
      return;
    }
    const until = new Date();
    if (choice === "15m") until.setMinutes(until.getMinutes() + 15);
    else if (choice === "1h") until.setHours(until.getHours() + 1);
    else if (choice === "tomorrow") { until.setDate(until.getDate() + 1); until.setHours(9, 0, 0, 0); }
    else return;
    update.mutate({ id: c.id, snoozeUntil: until.toISOString() }, {
      onSuccess: () => toast(`会话已暂停，${fmtTime(until.toISOString(), locale)} 回流`),
    });
  };
  // 宏一键执行：回复 / 标签 / 指派 / 改状态由服务端依次完成，提示结果摘要
  const runMacro = useMutation({
    mutationFn: (macroId: number) => api.executeMacro({ conversationId: selected ?? 0, macroId }),
    onSuccess: (r) => { toast(r.summary); invalidate(); },
    onError: (e) => { toast(e instanceof Error && e.message ? e.message : "宏执行失败，请重试"); invalidate(); },
  });
  // 交接卡片接手 / 拒绝（拒绝须填原因；v3.4.5 服务端按实际去向
  // 回 fallback：原客服能接才回落接待中，到期/离线/接满回等待队列，
  // 已被他人接待不抢走——提示文案跟实际结果，不假报已回落）
  const acceptTransfer = useMutation({
    mutationFn: (recordId: number) => api.acceptTransfer({ recordId }),
    onSuccess: () => { toast("已接手该会话"); setRejecting(false); invalidate(); },
    onError: (e) => { toast(e instanceof Error && e.message ? e.message : "接手失败，请重试"); invalidate(); },
  });
  const rejectTransfer = useMutation({
    mutationFn: (v: { recordId: number; reason: string }) => api.rejectTransfer(v),
    onSuccess: (r) => { toast(r.fallback === "agent" ? "已拒绝转接，会话回落原客服" : r.fallback === "kept" ? "已拒绝转接，会话仍由当前客服接待" : "已拒绝转接，会话已回到等待队列"); setRejecting(false); setRejectReason(""); invalidate(); },
    onError: (e) => { toast(e instanceof Error && e.message ? e.message : "拒绝失败，请重试"); invalidate(); },
  });
  // AI 建议回复：只填入输入框待客服确认，永不自动发送
  const suggest = useMutation({
    mutationFn: (v: { conversationId: number; draft: string }) =>
      api.suggestReply({ conversationId: v.conversationId, draft: v.draft }),
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "AI 建议生成失败，请手动回复"),
  });
  // AI 润色草稿：成功替换为润色结果待确认，失败保留原文
  const polish = useMutation({
    mutationFn: (v: { text: string; conversationId: number }) =>
      api.polishReply({ text: v.text, conversationId: v.conversationId }),
    onSuccess: (r, v) => {
      /* v4.1.4：润色结果只写回发起会话的草稿——此前写当前
         输入框，润色途中切会话会把甲的回复塞进乙的输入框，
         有误发给乙的风险；切走时明示已存回原会话草稿 */
      if (r.polished) {
        setDraftFor(v.conversationId, r.text);
        toast(selected === v.conversationId
          ? "已润色，请确认后再发送"
          : "已润色并存回原会话草稿，切回该会话可继续发送");
      }
      else toast("润色未成功，已保留原文");
    },
    onError: () => toast("润色未成功，已保留原文"),
  });

  // 工作台扩展 postMessage: channel=juzhong-extension, type=sendMessage
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      // 只认本页内扩展 iframe 发来的消息：父页面/任意网站 postMessage 一律拒绝；
      // 且只能发给当前选中会话，防冒充已登录客服给任意访客发消息。
      const fromExtensionFrame = Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe[data-juzhong-extension="1"]'))
        .some((f) => f.contentWindow === e.source);
      if (!fromExtensionFrame) return;
      const d = e.data as { channel?: string; type?: string; conversationId?: number; text?: string } | null;
      if (d?.channel === "juzhong-extension" && d.type === "sendMessage" && d.text
        && d.conversationId && d.conversationId === selected) {
        void api.agentSend({ conversationId: d.conversationId, body: d.text, agentName: currentUser.agentName, clientMessageId: newClientMessageId() })
          .then(() => { toast(t.extSent); invalidate(); });
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [t, toast, invalidate, selected, currentUser.agentName]);

  // 对话列表默认隐藏演示数据（可开关显示）；筛选计数只统计当前可见行
  //（演示开关 + 搜索都算在内），点哪个筛选，计数就等于列表里看到的行数
  /* v3.0.6 演示/分桶/待回复/标签计数用服务端精确值，窗口外不漏 */
  const demoCount = bucketQ.data?.counts?.demoTotal
    ?? conversations.filter((c) => c.isDemo).length;
  const visibleConversations = conversations.filter((c) => showDemo || !c.isDemo);
  const keyword = search.trim().toLowerCase();
  const searchedVisible = visibleConversations.filter((c) =>
    channelMatches(channelFilter, c.channel) &&
    (!keyword || [c.visitorName, c.lastMessage, c.searchText, c.tags, c.contact, c.channel,
      c.assignee, c.routingGroup, c.sourcePage]
      .some((field) => field.toLowerCase().includes(keyword))));
  // 分桶列表行来自服务端 bucket+tag 筛选，再叠加演示开关/渠道/关键词（与桶计数同口径）；
  // 分桶数据未返回时先用全量列表按同一规则兜底，避免列表闪空
  const inBucket = (c: Conv, b: ConvBucket) => b === "all" ? true
    : b === "mine" ? c.assignee === currentUser.agentName && c.status !== "closed"
    : c.status === b;
  const bucketRows = bucketQ.data?.conversations
    ?? conversations.filter((c) => inBucket(c, bucket) && (!starredOnly || c.starred)
      && (!followedOnly || c.followingByMe)
      && (!awaitingOnly || c.awaitingReply));
  /* 服务端已按搜索/渠道/演示/标签/待回复筛选，行直接展示；
     仅分桶数据未返回的兜底全量行才本地叠加同一规则防闪空。 */
  const filtered = bucketQ.data ? [...bucketRows] : bucketRows.filter((c) =>
    (showDemo || !c.isDemo) && channelMatches(channelFilter, c.channel) &&
    (!awaitingOnly || c.awaitingReply) &&
    (!tagFilter || splitTags(c.tags).some((t) => identityKey(t) === identityKey(tagFilter))) &&
    (!keyword || [c.visitorName, c.lastMessage, c.searchText, c.tags, c.contact, c.channel,
      c.assignee, c.routingGroup, c.sourcePage]
      .some((field) => field.toLowerCase().includes(keyword))));
  if (convSort === "waiting_longest") {
    /* v3.2.7：等待起点同刻再按更新时刻+id 次序键（与服务端
       waiting_longest 窗口序一致），同刻会话次序不漂移。 */
    filtered.sort((a, b) => (Number(b.pinned) - Number(a.pinned))
      || (a.waitingSince && b.waitingSince ? a.waitingSince.localeCompare(b.waitingSince)
        : a.waitingSince ? -1 : b.waitingSince ? 1 : 0)
      || b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id);
  }
  // 待回复计数：真实对话口径（演示不计），与分桶计数同一可见范围
  const awaitingCount = bucketQ.data?.counts?.awaiting
    ?? searchedVisible.filter((c) => c.awaitingReply).length;
  // 每个桶的真实计数：当前可见范围（演示开关 + 渠道 + 关键词）内按桶规则计数
  const bucketCount = (b: ConvBucket) => bucketQ.data?.counts?.buckets?.[b]
    ?? searchedVisible.filter((c) => inBucket(c, b)).length;
  // 标签 chips：从当前可见会话的标签自动汇总（带计数），点选按 tag 筛选，再点取消
  const tagChips = (bucketQ.data?.counts?.tags
    ? Object.entries(bucketQ.data.counts.tags)
    : [...visibleConversations.reduce((map, c) => {
      /* v3.1.3：兜底计数与服务端同口径，VIP/vip 合并一枚 chips */
      const seen = new Set<string>();
      for (const tag of splitTags(c.tags)) {
        const key = identityKey(tag);
        if (seen.has(key)) continue;
        seen.add(key);
        const display = [...map.keys()].find((k) => identityKey(k) === key) ?? tag;
        map.set(display, (map.get(display) ?? 0) + 1);
      }
      return map;
    }, new Map<string, number>()).entries()])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const canBatch = (c: Conv) => currentUser.role === "admin" || c.assignee === currentUser.agentName;
  const batch = useMutation({
    mutationFn: (args: { action: "close" | "addTags" }) => api.batchUpdateConversations({
      ids: [...batchSelected], action: args.action, tags: batchTagText.trim(),
    }),
    onSuccess: (r, args) => {
      const label = args.action === "close" ? "批量关闭" : "批量打标签";
      const failText = r.failed.length
        ? `，${r.failed.length} 个未处理（${r.failed.slice(0, 3).map((f) => `#${f.id} ${f.reason}`).join("；")}${r.failed.length > 3 ? "…" : ""}）`
        : "";
      setBatchResult(`${label}完成：成功 ${r.succeeded.length} 个${failText}`);
      toast(`${label}：成功 ${r.succeeded.length} 个${r.failed.length ? `，失败 ${r.failed.length} 个` : ""}`);
      setBatchSelected(new Set());
      setBatchConfirmClose(false);
      if (args.action === "addTags") setBatchTagText("");
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "批量操作失败，请重试"),
  });
  const exitBatchMode = () => {
    setBatchMode(false); setBatchSelected(new Set());
    setBatchConfirmClose(false); setBatchResult("");
  };
  // 顶栏待接入/AI 计数与侧栏、底栏角标同一口径：只算真实对话，不含演示数据
  /* v3.0.7：顶栏状态计数用服务端全局精确值，窗口外不漏 */
  const counts = (s: string) => bucketQ.data?.counts?.statuses?.[s as "bot" | "waiting" | "active" | "snoozed" | "closed"]
    ?? conversations.filter((c) => !c.isDemo && c.status === s).length;
  // 手机与桌面同一组分桶：我的 / 等待中 / 全部 / 已暂停 / 已关闭（均带真实计数）
  const filterTabs: [ConvBucket, string][] = [
    ["mine", `我的 ${bucketCount("mine")}`],
    ["waiting", `等待中 ${bucketCount("waiting")}`],
    ["all", `全部 ${bucketCount("all")}`],
    ["snoozed", `已暂停 ${bucketCount("snoozed")}`],
    ["closed", `已关闭 ${bucketCount("closed")}`],
  ];

  const me = currentUser.agentName;
  /* v4.1.3：本人接待中打草稿时上报「正在输入」给访客（服务端
     同口径只认当前接待人）；演示/非接待中不报。 */
  useTypingReport(selected, draft,
    Boolean(conv && !conv.isDemo && conv.status === "active"
      && identityKey(conv.assignee) === identityKey(me) && !occupiedByOther));
  /* v4.1.9：打开会话且在前台时上报已读（只认接待人/有接待人
     时的管理员，服务端复核；等待旁观不报、不清队列未读）。 */
  useMarkConversationRead(selected,
    messages[messages.length - 1]?.id ?? 0,
    Boolean(pageVisible && conv && conv.id === selected && !conv.isDemo
      && conv.assignee
      && (identityKey(conv.assignee) === identityKey(me)
        || currentUser.role === "admin")));
  /* v3.8.6：认会话行 memberLevel（普通客服设置里无全表） */
  const convMemberLevel = (c: Conv) => c.memberLevel ?? memberLevelOf(settings, c.visitorName);
  const memberLevelName = (c: Conv) =>
    settings.memberLevelNames[convMemberLevel(c)] ?? settings.memberLevelNames[0] ?? "普通";
  const memberLevel = (c: Conv) => c.memberId
    ? `会员 ${c.memberId} · ${memberLevelName(c)}`
    : convMemberLevel(c) > 0 ? `会员·${memberLevelName(c)}` : memberLevelName(c);
  // 坐席分配候选：按在线状态与当前接待量排序，离线/停用/接满不可选
  /* v2.9.7：接待量用服务端精确计数，窗口外接待不再漏算致误判未接满 */
  const seatLoadOf = (name: string) => bucketQ.data?.counts?.activeLoads?.[name]
    ?? conversations.filter((c) => !c.isDemo && c.status === "active" && c.assignee === name).length;
  const transferCandidates = [...settings.agents].map((a) => {
    const load = seatLoadOf(a.name);
    const blockedReason = !a.enabled ? "已停用" : a.presence === "offline" ? "离线" : load >= a.capacity ? "接待已满" : "";
    return { agent: a, load, blockedReason };
  }).sort((x, y) => {
    const rank = (v: typeof x) => v.blockedReason ? 2 : v.agent.presence === "busy" ? 1 : 0;
    /* v3.2.7：同状态同负载率补姓名次序键，候选次序确定。 */
    return rank(x) - rank(y) || (x.load / x.agent.capacity) - (y.load / y.agent.capacity)
      || x.agent.name.localeCompare(y.agent.name);
  });
  const onlineSeats = settings.agents.filter((a) => a.enabled && a.presence !== "offline").length;
  const mySeat = settings.agents.find((a) => a.name === me);
  const mySeatOffline = !mySeat || mySeat.presence === "offline";
  /* v3.8.2：企业版不限坐席不假报已满（seatLimit 只是名单硬上限展示值） */
  const seatsFullNow = !settings.licence.seatsUnlimited && onlineSeats >= settings.seatLimit;
  /* v3.0.7：累计对话次数用详情下发的服务端精确值，列表兜底行
     （无详情）才按窗口估算。v3.7.3：兜底与服务端同口径——
     强标识（会员标识/联系方式）任一相同即同一客户（身份归一
     比较），都没有才按访客名；此前只认访客名+联系方式，同
     一会员换名回访在列表兜底里少计。 */
  const customerConvCount = (c: Conv) => c.customerConversationCount > 0
    ? c.customerConversationCount
    : conversations.filter((x) => {
      if (x.isDemo) return false;
      const strong = Boolean(c.memberId.trim() || c.contact.trim());
      if (!strong) return identityKey(x.visitorName) === identityKey(c.visitorName);
      return (c.memberId.trim()
          && identityKey(x.memberId) === identityKey(c.memberId))
        || (c.contact.trim()
          && identityKey(x.contact) === identityKey(c.contact));
    }).length;
  const accountBlocked = settings.accountStatus === "expired" || settings.accountStatus === "seatsFull";
  /* 账号/授权状态横幅（v2.7.13）：合并真实授权状态（档位/试用
     剩余/维护到期/域名不符/授权无效）+ 账号状态 + 在线坐席用量。
     严重（授权无效/域名不符/账号到期/坐席已满）红色不可关；临期
     （试用剩 ≤2 天/维护剩 ≤30 天/账号即将到期）黄色；正常绿色
     一行带过且可关本次提醒（状态变化后重新出现）。 */
  const lic = settings.licence;
  const maintenanceDaysLeft = lic.maintenanceUntil
    ? Math.ceil((new Date(lic.maintenanceUntil).getTime() - Date.now()) / 86400000) : null;
  /* v2.8.5 账号状态总览：服务端合并授权/账号/坐席/AI 额度/
     未读通知同一口径，横幅优先用总览，拉不到时回退本地推导。 */
  const accountOverviewQ = useQuery({
    queryKey: ["accountStatusOverview"],
    queryFn: () => api.getAccountStatusOverview({}),
    refetchInterval: 30000,
  });
  const accountOverview = accountOverviewQ.data;
  const bannerSeverityLocal: "critical" | "warn" | "ok" =
    lic.status === "invalid" || lic.status === "domain_mismatch"
      || settings.accountStatus === "expired" || settings.accountStatus === "seatsFull"
      ? "critical"
      : lic.status === "trial_expired" || lic.status === "maintenance_expired"
        || (lic.status === "trial" && lic.trialDaysLeft <= 2)
        || (maintenanceDaysLeft != null && maintenanceDaysLeft >= 0 && maintenanceDaysLeft <= 30)
        || settings.accountStatus === "expiring"
        ? "warn" : "ok";
  const seatUsageText = lic.seatsUnlimited
    ? `在线坐席 ${onlineSeats} 人（不限）`
    : `在线坐席 ${onlineSeats}/${settings.seatLimit}`;
  const accountBannerText = [
    lic.status === "trial" ? `试用版 · 全功能还剩 ${lic.trialDaysLeft} 天`
      : lic.status === "trial_expired" ? "试用已结束 · 当前按标准版范围运行"
      : lic.status === "maintenance_expired" ? `${lic.tierLabel} · 维护期已到期（系统继续可用，在线更新已停止）`
      : lic.status === "domain_mismatch" ? "授权域名不符 · 授权未生效"
      : lic.status === "invalid" ? "授权码无效 · 当前按试用模式运行"
      : `${lic.tierLabel}授权有效${lic.maintenanceUntil ? ` · 维护期至 ${lic.maintenanceUntil.slice(0, 10)}` : ""}`,
    seatUsageText,
    settings.accountStatus === "expired" ? "账号已到期，暂时不能接待新对话"
      : settings.accountStatus === "seatsFull" ? "坐席已满，暂时不能接待新对话"
      : settings.accountStatus === "expiring" ? "账号即将到期，请提前续费" : "",
  ].filter(Boolean).join(" · ");
  const bannerSeverity = accountOverview?.severity ?? bannerSeverityLocal;
  const accountBannerTextFinal = accountOverview
    ? [accountOverview.headline,
       ...accountOverview.hints.filter((h) => h.level === "warn").map((h) => h.text),
       accountOverview.unreadNotices > 0 ? `未读系统通知 ${accountOverview.unreadNotices} 条` : "",
      ].filter(Boolean).join(" · ")
    : accountBannerText;
  const accountBannerCls = bannerSeverity === "critical"
    ? "bg-red-500/10 text-red-700 dark:text-red-300"
    : bannerSeverity === "warn"
      ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
      : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  const [bannerDismissedKey, setBannerDismissedKey] = useState(() => {
    try { return localStorage.getItem("juzhong-banner-dismissed") ?? ""; } catch { return ""; }
  });
  const bannerKey = accountOverview ? `${accountOverview.severity}|${accountOverview.headline}` : `${lic.status}|${settings.accountStatus}|${lic.trialDaysLeft}|${maintenanceDaysLeft ?? ""}`;
  const showAccountBanner = bannerSeverity === "critical" || bannerDismissedKey !== bannerKey;
  const importantUnread = notifications.find((n) => n.important && !n.read);
  // 工作台快捷键：Ctrl/⌘K 搜会话、J/K 上下切换、Esc 关浮层/返回列表（输入中不抢 J/K）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        document.getElementById("conv-search")?.focus();
      } else if (e.key === "Escape") {
        if (showPhrases) setShowPhrases(false);
        else if (showSuggest) setShowSuggest(false);
        else if (showTransfer) setShowTransfer(false);
        else if (showMenu) setShowMenu(false);
        else if (showProfile) setShowProfile(false);
        /* 输入中按 Esc 只失焦（草稿按会话保留，返回列表也不丢） */
        else if (isTypingTarget(e)) (e.target as HTMLElement).blur();
        else if (selected != null) setSelected(null);
      } else if (!isTypingTarget(e) && !e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "j" || e.key === "k")) {
        if (filtered.length === 0) return;
        const idx = filtered.findIndex((c) => c.id === selected);
        const next = e.key === "j"
          ? filtered[Math.min(filtered.length - 1, idx + 1)]
          : filtered[Math.max(0, idx - 1)];
        if (next) setSelected(next.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filtered, selected, setSelected, showPhrases, showSuggest, showTransfer, showMenu, showProfile]);
  const clearConvFilters = () => {
    updateFilterState({ status: "all", channel: "all", search: "", awaitingOnly: false, sort: "recent" });
    setTagFilter(""); setStarredOnly(false); setFollowedOnly(false);
  };
  const handleAccept = (c: Conv) => {
    // 已被他人占用：不直接弹「已被接入」了事，改走抢接二次确认（原处理人 + 已处理时长）
    if (c.status === "active" && c.assignee && c.assignee !== me) {
      void openTakeover();
      return;
    }
    // 已到期 / 坐席已满：明确提示而非悄悄失败
    if (accountBlocked) {
      setAcceptAlert({ title: t.acceptBlockedTitle, body: accountBannerText });
      return;
    }
    update.mutate({ id: c.id, status: "active", assignee: me, intent: "accept" }, {
      onSuccess: () => toast(t.accepted),
      onError: (e) => {
        const msg = e instanceof Error && e.message ? e.message : t.opFail;
        setAcceptAlert({ title: msg.startsWith("已被") ? t.alreadyAcceptedTitle : t.acceptBlockedTitle, body: msg });
        invalidate();
      },
    });
  };

  const profilePanel = conv && (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Avatar name={conv.visitorName} size={44} />
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            <span className="truncate">{conv.visitorName}</span>
            <MemberBadge settings={settings} name={conv.visitorName} memberId={conv.memberId} level={conv.memberLevel} />
          </p>
          <p className="text-xs text-[var(--dim)]">{t.channels[conv.channel] ?? conv.channel} · {conv.contact || t.noContact}</p>
        </div>
      </div>
      <div className="rounded-xl bg-[var(--surface2)] px-3 py-2.5">
        <p className="text-xs font-semibold text-[var(--dim)]">{t.keyInfo}</p>
        <p className="mt-1 text-sm leading-relaxed">
          {t.keyInfoLine(t.channels[conv.channel] ?? conv.channel, memberLevel(conv), fmtTime(conv.updatedAt, locale))}
        </p>
        <p className="text-xs text-[var(--dim)]">{t.convCountLabel(customerConvCount(conv))}{conv.tags ? ` · ${conv.tags}` : ""}</p>
      </div>
      <dl className="space-y-1.5 text-sm">
        <div className="flex justify-between"><dt className="text-[var(--dim)]">{t.pfStatus}</dt><dd style={{ color: statusStyle(conv.status).fg }} className="font-medium">{t.status[conv.status]}</dd></div>
        <div className="flex justify-between"><dt className="text-[var(--dim)]">{t.pfAssignee}</dt><dd className="flex items-center gap-1.5">{conv.assignee || t.pfAiUnassigned}{conv.occupancy && <Pill tone="green">处理中</Pill>}</dd></div>
        <div className="flex justify-between"><dt className="text-[var(--dim)]">{t.pfGroup}</dt><dd>{conv.routingGroup || t.pfNotSet}</dd></div>
        <div className="flex justify-between"><dt className="text-[var(--dim)]">{t.pfSource}</dt><dd className="max-w-[55%] truncate">{conv.sourcePage || "—"}</dd></div>
        <div className="flex justify-between"><dt className="text-[var(--dim)]">{t.pfSatisfaction}</dt><dd>{conv.satisfaction ? `${"★".repeat(conv.satisfaction)} ${conv.satisfaction}/5` : t.pfNotRated}</dd></div>
        {conv.satisfactionComment && (
          <div className="rounded-lg bg-[var(--surface2)] px-3 py-2 text-[13px] leading-relaxed">
            <span className="text-[var(--dim)]">访客留言：</span>{conv.satisfactionComment}
          </div>
        )}
        <div className="flex justify-between"><dt className="text-[var(--dim)]">{t.pfStart}</dt><dd>{fmtTime(conv.createdAt, locale)}</dd></div>
      </dl>
      {/* 分配详情（v2.7.13）：为什么派给当前接待人 */}
      <div className="rounded-xl bg-[var(--surface2)] px-3 py-2.5" aria-label="分配详情">
        <p className="text-xs font-semibold text-[var(--dim)]">分配详情 · 为什么派给他</p>
        {conv.assignee ? (
          <>
            <p className="mt-1 text-sm leading-relaxed">
              <span className="font-semibold">{conv.assignee}</span>
              {conv.assignReason && (
                <span className="ml-2 rounded-full bg-[var(--accent)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                  {ASSIGN_REASON_LABEL[conv.assignReason] ?? conv.assignReason}
                </span>
              )}
            </p>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--dim)]">
              {conv.assignDetail || "暂无分配记录（旧会话或升级前分配），下次分配/转交后这里会写清依据。"}
            </p>
            {conv.assignedAt && (
              <p className="mt-1 text-[11px] text-[var(--dim)] num">分配时间 {fmtTime(conv.assignedAt, locale)}</p>
            )}
            {conv.awaitingReply && conv.waitingSince && (
              <p className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--dim)]">
                <Pill tone={waitingTone(conv.waitingSince)}>待回复</Pill>
                <span className="num">{waitingLabel(conv.waitingSince)}</span>
              </p>
            )}
          </>
        ) : (
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--dim)]">
            尚未分配{conv.routingGroup ? `（指定技能组「${conv.routingGroup}」）` : ""}，点「自动分配」或「接入」后这里会写清派给谁、为什么。
            {conv.awaitingReply && conv.waitingSince ? ` ${waitingLabel(conv.waitingSince)}。` : ""}
          </p>
        )}
      </div>
      <Field label="会员等级">
        {/* v3.7.1：演示会话禁用等级选择——演示里授的等级清演示后仍在，
            同名真实访客会继承演示等级；真实会话/客户名单照常设置 */}
        <select aria-label={`${conv.visitorName}会员等级`} className={inputCls}
          disabled={conv.isDemo}
          value={conv.memberLevel ?? memberLevelOf(settings, conv.visitorName)}
          onChange={(e) => setMember.mutate({ name: conv.visitorName, level: Number(e.target.value) })}>
          {settings.memberLevelNames.map((name, i) => <option key={i} value={i}>{name}</option>)}
        </select>
        {conv.isDemo && (
          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
            演示会话不能设置会员等级：演示里授的等级清演示后仍会留给同名真实客户。请在真实会话或客户名单里设置。
          </p>
        )}
      </Field>
      {conv.memberId && <p className="text-xs text-[var(--dim)]">会员标识：{conv.memberId}</p>}
      <ProfileEditor key={conv.id} conv={conv} canEdit={canEditInternals} onSave={(tags, note) => update.mutate({ id: conv.id, tags, note }, { onSuccess: () => toast(t.profileSaved) })} />
      <CustomerFieldEditor key={`fields-${conv.id}`} conversationId={conv.id}
        settings={settings} toast={toast} invalidate={invalidate} />
      {/* 会话关闭后显示 AI 摘要卡片；质检卡片常驻资料区，无记录显示暂无质检 */}
      {conv.status === "closed" && <AiSummaryCard conv={conv} canEdit={canEditInternals} toast={toast} invalidate={invalidate} />}
      <AiQualityCard conversationId={conv.id} />
      <CallHistory conversationId={conv.id} />
      {/* 会话记录：接入 / 抢接 / 占用释放事件时间线（服务端落库，刷新不丢） */}
      {convEvents.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-medium text-[var(--dim)]">会话记录</p>
          <ul className="space-y-1.5">
            {convEvents.map((e) => (
              <li key={e.id} className="rounded-lg bg-[var(--surface2)] px-3 py-2 text-xs leading-relaxed">
                <span className="font-medium">{e.type === "takeover" ? "抢接" : e.type === "release" ? "占用释放" : "接入"}</span>
                <span className="text-[var(--dim)]"> · {fmtTime(e.createdAt, locale)}</span>
                <span className="mt-0.5 block text-[var(--dim)]">{e.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <InternalNotes conversationId={conv.id} demoMode={conv.isDemo} settings={settings} currentUser={currentUser} toast={toast} invalidate={invalidate} />
      <button className={`${ghostCls} w-full`} disabled={toTicket.isPending} onClick={() => toTicket.mutate(conv)}>{t.toTicket}</button>
      <BlockVisitorPanel conv={conv} toast={toast} invalidate={invalidate} />
      <div>
        <p className="mb-2 text-xs font-medium text-[var(--dim)]">{t.extDemo}</p>
        <iframe title={t.extTitle} data-juzhong-extension="1" sandbox="allow-scripts" className="h-36 w-full rounded-lg border border-[var(--border)] bg-white"
          srcDoc={`<body style="font-family:sans-serif;margin:10px;font-size:13px;color:#1a2233">
            <p style="margin:0 0 8px">${t.extContext(conv.id, conv.visitorName.replace(/[<>&"']/g, ""))}</p>
            <input id="t" value="${t.extDefault}" style="width:100%;padding:7px;border:1px solid #ddd;border-radius:6px;box-sizing:border-box;font-size:16px"/>
            <button onclick="parent.postMessage({channel:'juzhong-extension',type:'sendMessage',conversationId:${conv.id},requestId:'req-1',text:document.getElementById('t').value},'*')"
              style="margin-top:8px;padding:7px 14px;background:#2563eb;color:#fff;border:0;border-radius:6px">${t.extSend}</button></body>`} />
      </div>
    </div>
  );

  return (
    <div className={`flex flex-col md:h-screen ${selected != null ? "h-[100dvh]" : "h-[calc(100dvh-3.75rem-env(safe-area-inset-bottom))]"}`}>
      {/* 手机顶栏：品牌 + 在线状态，打开对话时隐藏（聊天自带顶栏） */}
      <header className={`items-center gap-2.5 border-b border-[var(--border)] bg-[var(--surface)] px-4 pb-2.5 pt-safe md:hidden ${selected != null ? "hidden" : "flex"}`}>
        <span className="relative mt-2.5">
          <Avatar name={me} size={36} />
          <span className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border border-[var(--surface)] ${mySeat?.online ? "bg-green-500" : "bg-gray-400"}`} />
        </span>
        <div className="mt-2.5 min-w-0 flex-1">
          <h1 className="truncate text-[17px] font-bold leading-tight">{settings.brandName}</h1>
          <p className="truncate text-xs text-[var(--dim)]">
            {settings.aiMode === "off" ? t.aiOff : t.aiOnlineNamed(settings.aiName)} · {t.waitingCount(counts("waiting"))}
          </p>
        </div>
        <span className="mt-2.5"><LanguageSwitch /></span>
        {currentUser.role === "admin" && (
          <button aria-label={t.visitorPreview} className="mt-2.5 rounded-full bg-[var(--surface2)] p-2.5 text-[var(--dim)]" onClick={goVisitor}>
            <Icon name="window" size={20} />
          </button>
        )}
      </header>
      <header className="hidden items-center gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-4 pb-3 pt-safe md:flex">
        <div className="pt-3">
          <h1 className="text-lg font-bold leading-tight">{t.wbTitle}</h1>
          <p className="text-xs text-[var(--dim)]">{t.wbSubtitle(counts("waiting"), counts("bot"))}</p>
        </div>
        {currentUser.role === "admin" && <button className={`${ghostCls} ml-auto mt-3`} onClick={goVisitor}>{t.visitorPreview}</button>}
      </header>

      {/* 重要系统通知横幅（未读时显示，知道了=标已读） */}
      {importantUnread && (
        <div role="alert" className={`flex flex-wrap items-center gap-x-3 gap-y-1 bg-red-500/10 px-4 py-2 text-sm text-red-700 dark:text-red-300 ${selected != null ? "max-md:hidden" : ""}`}>
          <span className="min-w-0 flex-1 truncate font-medium">{importantUnread.title}</span>
          <button className="shrink-0 font-semibold underline" onClick={goMine}>{t.bannerView}</button>
          <button className="shrink-0 font-semibold" aria-label={t.bannerDismiss}
            onClick={() => setNotifications(notifications.map((n) => n.id === importantUnread.id ? { ...n, read: true } : n))}>
            {t.bannerDismiss}
          </button>
        </div>
      )}
      {/* 账号/授权状态横幅（v2.7.13）：真实授权+账号+坐席用量合并一条 */}
      {showAccountBanner && (
        <div role={bannerSeverity === "critical" ? "alert" : "status"}
          className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5 text-[13px] font-medium ${accountBannerCls} ${selected != null ? "max-md:hidden" : ""}`}>
          <span className="min-w-0 flex-1">{accountBannerTextFinal}</span>
          {currentUser.role === "admin" && bannerSeverity !== "ok" && (
            <button className="shrink-0 font-semibold underline" onClick={goSettings}>去设置处理</button>
          )}
          {bannerSeverity !== "critical" && (
            <button className="shrink-0 font-semibold" aria-label="关闭本次账号授权提醒"
              onClick={() => {
                setBannerDismissedKey(bannerKey);
                try { localStorage.setItem("juzhong-banner-dismissed", bannerKey); } catch { /* 忽略 */ }
              }}>知道了</button>
          )}
        </div>
      )}
      {seatsFullNow && mySeatOffline && (
        <div role="alert" className={`bg-purple-500/10 px-4 py-2 text-sm font-medium text-purple-700 dark:text-purple-300 ${selected != null ? "max-md:hidden" : ""}`}>
          坐席已满（{onlineSeats}/{settings.seatLimit}）：你当前离线，连不上对话。请管理员将不在岗的客服强制离线腾出坐席后，再到设置里上线。
        </div>
      )}
      {/* 来访 / 新消息提醒 */}
      {liveAlert && (
        <div role="alert" className="flex items-center gap-3 bg-[var(--accent)]/10 px-4 py-2 text-sm font-medium text-[var(--accent)]">
          <span className="min-w-0 flex-1 truncate">{liveAlert}</span>
          <button className="shrink-0" aria-label={t.dismissAlert} onClick={() => setLiveAlert("")}>×</button>
        </div>
      )}

      {/* 今日概览条：今日对话 / 等待中 / 待处理工单来自 stats，已暂停来自对话列表真实计数 */}
      <section aria-label="今日概览"
        className={`grid grid-cols-4 divide-x divide-[var(--border)] border-b border-[var(--border)] bg-[var(--surface)] ${selected != null ? "max-md:hidden" : ""}`}>
        {([
          ["今日对话", overviewQ.data?.todayCount, "var(--info)"],
          ["等待中", overviewQ.data?.waiting, "var(--warning)"],
          ["已暂停", counts("snoozed"), "var(--violet)"],
          ["待处理工单", overviewQ.data?.ticketOpen, "var(--danger)"],
        ] as [string, number | undefined, string][]).map(([label, value, color]) => (
          <div key={label} className="min-w-0 px-3 py-2.5 text-center sm:px-4 sm:text-left">
            <p className="truncate text-[11px] font-medium text-[var(--dim)] sm:text-xs">{label}</p>
            <p className="mt-0.5 text-lg font-bold leading-tight num sm:text-xl" style={{ color }}>
              {overviewQ.isLoading && value == null ? "…"
                : overviewQ.isError && value == null ? "—" : value ?? 0}
            </p>
          </div>
        ))}
      </section>

      <div className="flex min-h-0 flex-1">
        {/* 对话列表 */}
        <section aria-label={t.convList} style={{ "--list-w": `${effectiveListWidth}px` } as CSSProperties}
          className={`w-full shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)] sm:w-[var(--list-w)] ${selected != null ? "hidden sm:flex" : "flex"}`}>
          <div className="space-y-2 border-b border-[var(--border)] p-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold">会话</h2>
              <span className="text-xs text-[var(--dim)] num">{filtered.length} 条</span>
              <span className="ml-auto hidden items-center gap-1 text-[11px] text-[var(--dim)] lg:flex" title="按 Ctrl 或 ⌘ + K 搜索会话">
                <Kbd>Ctrl/⌘ K</Kbd> 搜索
              </span>
            </div>
            <p role="status" className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
              <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${online ? "bg-green-500" : "bg-red-500"}`} />
              {online ? t.connectedLine(counts("waiting")) : t.offlineLine}
            </p>
            <input id="conv-search" aria-label={t.searchConv} className={`${inputCls} max-md:h-10 max-md:rounded-full max-md:border-transparent max-md:bg-[var(--surface2)] max-md:px-4 max-md:text-base`} placeholder={t.searchConvPh} value={search} onChange={(e) => setSearch(e.target.value)} />
            {search.trim() && (
              <div aria-label="全文检索结果" className="rounded-xl border border-[var(--border)] bg-[var(--surface2)]/60 p-2">
                <p role="status" className="px-1 pb-1 text-[11px] font-medium text-[var(--dim)]">
                  全文检索（全部会话消息含图片提取文字 / 工单 / 知识库含别名问法 / 内部备注 / 工单备注）
                  {globalSearchQ.isFetching ? " · 搜索中…"
                    : globalSearchQ.data
                      ? globalSearchQ.data.totalIsExact
                        ? ` · 共 ${globalSearchQ.data.total} 条${globalSearchQ.data.returned < globalSearchQ.data.total ? `，显示相关性靠前 ${globalSearchQ.data.returned} 条` : ""}`
                        : ` · 至少 ${globalSearchQ.data.total} 条（命中较多，仅统计相关性靠前 300 条候选，显示 ${globalSearchQ.data.returned} 条，请加关键词缩小范围）`
                      : globalSearchQ.isError ? " · 搜索失败，请稍后重试" : ""}
                </p>
                {globalSearchQ.data && globalSearchQ.data.items.length === 0 && !globalSearchQ.isFetching && (
                  <p className="px-1 py-2 text-xs text-[var(--dim)]">没有命中「{debouncedSearch}」的消息、工单、知识条目或备注</p>
                )}
                <div className="scrollthin max-h-72 space-y-1 overflow-y-auto">
                  {(globalSearchQ.data?.items ?? []).map((item) => (
                    <button key={`${item.kind}-${item.id}`}
                      onClick={() => {
                        if (item.conversationId != null) setSelected(item.conversationId);
                        else if (item.kind === "ticket" || item.kind === "ticketNote") goTickets();
                        else if (item.kind === "knowledge") goKnowledge();
                      }}
                      className="block w-full rounded-lg bg-[var(--surface)] px-2.5 py-2 text-left transition-colors hover:bg-[var(--surface2)]">
                      <span className="flex items-center gap-1.5 text-xs font-semibold">
                        <span className="shrink-0 rounded bg-[var(--accent)]/10 px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                          {item.kind === "message" ? "消息" : item.kind === "ticket" ? "工单" : item.kind === "note" ? "内部备注" : item.kind === "ticketNote" ? "工单备注" : "知识库"}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{item.title}</span>
                        {item.isDemo && <DemoBadge />}
                        <span className="shrink-0 text-[11px] font-normal text-[var(--dim)] num">{fmtTime(item.createdAt, locale)}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-[var(--dim)]">{item.snippet}</span>
                      <span className="mt-0.5 block text-[11px] text-[var(--dim)]">{item.meta}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {/* 分桶切换：桌面胶囊换行，移动端横向可滚动 */}
            <div className="scrollx-hide -mx-1 flex gap-1.5 overflow-x-auto px-1 md:flex-wrap md:overflow-visible" role="tablist" aria-label="对话分桶">
              {filterTabs.map(([k, label]) => (
                <button key={k} role="tab" aria-selected={bucket === k} onClick={() => setFilter(k)}
                  className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs max-md:min-h-9 max-md:px-3 max-md:text-[13px] ${bucket === k ? "bg-[var(--accent-bg)] font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>{label}</button>
              ))}
            </div>
            {bucketQ.data?.sync?.truncated && (
              <p role="status" className="text-[11px] leading-relaxed text-amber-600 num">
                当前筛选共 {bucketQ.data.total} 个会话，列表待接入/接待中优先显示 {bucketQ.data.limit} 个，更早会话可用搜索/渠道/分桶缩小范围定位。
              </p>
            )}
            {/* 待回复筛选 + 等待时长排序 + 免打扰（v2.7.13 效率包） */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button aria-pressed={awaitingOnly}
                onClick={() => updateFilterState({ awaitingOnly: !awaitingOnly })}
                className={`shrink-0 rounded-full px-2.5 py-1 text-xs max-md:min-h-9 max-md:px-3 max-md:text-[13px] ${awaitingOnly ? "bg-red-600 font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
                待回复 {awaitingCount}{awaitingOnly ? " ×" : ""}
              </button>
              <label className="sr-only" htmlFor="conv-sort">会话排序</label>
              <select id="conv-sort" aria-label="会话排序" value={convSort}
                onChange={(e) => updateFilterState({ sort: e.target.value as "recent" | "waiting_longest" })}
                className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-xs text-[var(--dim)] max-md:min-h-9">
                <option value="recent">最近更新</option>
                <option value="waiting_longest">等待最久</option>
              </select>
              <label className="sr-only" htmlFor="dnd-select">免打扰</label>
              <select id="dnd-select" aria-label="免打扰" value={dndActive ? "on" : ""}
                disabled={setDnd.isPending}
                onChange={(e) => {
                  const v = e.target.value;
                  if (!v) { setDnd.mutate(null); return; }
                  const until = new Date();
                  if (v === "1h") until.setHours(until.getHours() + 1);
                  else { until.setDate(until.getDate() + 1); until.setHours(9, 0, 0, 0); }
                  setDnd.mutate(until.toISOString());
                }}
                className={`ml-auto shrink-0 rounded-full border px-2 py-1 text-xs max-md:min-h-9 ${dndActive ? "border-[var(--violet)] bg-[var(--violet)]/10 font-semibold text-[var(--violet)]" : "border-[var(--border)] bg-[var(--surface2)] text-[var(--dim)]"}`}>
                <option value="">{dndActive ? `免打扰至 ${dndUntil ? fmtTime(dndUntil, locale) : ""}（点此关闭）` : "免打扰：关"}</option>
                {dndActive && <option value="on">免打扰中</option>}
                <option value="1h">免打扰 1 小时</option>
                <option value="tomorrow">免打扰到明天 9 点</option>
              </select>
            </div>
            {awaitingOnly && (
              <p role="status" className="text-[11px] leading-relaxed text-[var(--dim)]">
                待回复 = 最后一封消息是访客发的等待中/接待中会话；已等待时长从首封未回复消息（等待中含转人工时刻）算起。
              </p>
            )}
            {/* 次级筛选收起：日常只露搜索+分桶，渠道/星标/批量/标签/演示点开再用，功能不变 */}
            <details className="group">
              <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg px-1 text-xs font-medium text-[var(--dim)] hover:text-[var(--text)] [&::-webkit-details-marker]:hidden">
                更多筛选
                {(channelFilter !== "all" || starredOnly || followedOnly || tagFilter || batchMode || awaitingOnly || convSort !== "recent") && (
                  <span className="rounded-full bg-[var(--accent)]/10 px-1.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">已启用</span>
                )}
                <span aria-hidden className="ml-auto transition-transform group-open:rotate-180">▾</span>
              </summary>
              <div className="space-y-2 pt-1.5">
            <div className="scrollx-hide -mx-1 flex gap-1.5 overflow-x-auto px-1" role="tablist" aria-label={t.channelFilterAria}>
              {([["all", t.allChannels], ["网站", t.channels["网站"] ?? "网站"], ["微信", t.channelWechat], ["APP", "APP"], ["对话链接", t.channels["对话链接"] ?? "对话链接"]] as [string, string][]).map(([k, label]) => (
                <button key={k} role="tab" aria-selected={channelFilter === k} onClick={() => setChannelFilter(k)}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${channelFilter === k ? "bg-[var(--navy)] font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>{label}</button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <button aria-pressed={starredOnly} onClick={() => setStarredOnly(!starredOnly)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-xs max-md:min-h-9 max-md:px-3 max-md:text-[13px] ${starredOnly ? "bg-amber-700 font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
                ★ 星标{starredOnly ? " ×" : ""}
              </button>
              {/* v4.2.0：我关注的（个人跟进，访客新消息通知我） */}
              <button aria-pressed={followedOnly} onClick={() => setFollowedOnly(!followedOnly)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-xs max-md:min-h-9 max-md:px-3 max-md:text-[13px] ${followedOnly ? "bg-[var(--accent-bg)] font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
                我关注的{bucketQ.data?.counts?.followed ? ` ${bucketQ.data.counts.followed}` : ""}{followedOnly ? " ×" : ""}
              </button>
              <span className="text-[11px] text-[var(--dim)]">置顶会话排在列表最前</span>
              <button aria-pressed={batchMode}
                className={`ml-auto shrink-0 rounded-full px-2.5 py-1 text-xs max-md:min-h-9 max-md:px-3 max-md:text-[13px] ${batchMode ? "bg-[var(--accent-bg)] font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}
                onClick={() => batchMode ? exitBatchMode() : setBatchMode(true)}>
                {batchMode ? "退出批量" : "批量操作"}
              </button>
            </div>
            {batchMode && (
              <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface2)]/60 p-2.5" aria-label="批量操作">
                <p role="status" className="text-xs text-[var(--dim)]">
                  已选 <span className="font-semibold text-[var(--text)] num">{batchSelected.size}</span> 个会话（单批最多 50 个）
                  {currentUser.role !== "admin" && "（只能勾选自己接待的会话）"}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button className={`${ghostCls} !px-2.5 !py-1 text-xs`}
                    onClick={() => setBatchSelected(new Set(filtered.filter(canBatch).slice(0, 50).map((c) => c.id)))}>
                    全选当前列表
                  </button>
                  <button className={`${ghostCls} !px-2.5 !py-1 text-xs`} disabled={batchSelected.size === 0}
                    onClick={() => setBatchSelected(new Set())}>清空选择</button>
                  <button className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-medium text-white disabled:opacity-50"
                    disabled={batchSelected.size === 0 || batch.isPending}
                    onClick={() => setBatchConfirmClose(true)}>
                    批量关闭
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <input aria-label="批量添加标签" maxLength={200} className={`${inputCls} min-w-0 !py-1.5 text-xs`}
                    placeholder="标签，逗号分隔，如 已跟进，待回访"
                    value={batchTagText} onChange={(e) => setBatchTagText(e.target.value)} />
                  <button className={`${btnCls} shrink-0 !px-3 !py-1.5 text-xs`}
                    disabled={batchSelected.size === 0 || !batchTagText.trim() || batch.isPending}
                    onClick={() => batch.mutate({ action: "addTags" })}>
                    {batch.isPending ? "处理中…" : "打标签"}
                  </button>
                </div>
                {batchConfirmClose && (
                  <div role="alert" className="space-y-2 rounded-lg bg-red-50 p-2.5 text-xs leading-relaxed text-red-800 dark:bg-red-500/10 dark:text-red-300">
                    <p>
                      确认关闭选中的 {batchSelected.size} 个会话吗？关闭后访客将收到对话结束提示，
                      会话进入已关闭列表（访客再发消息会重新开启）。请核对勾选无误再确认。
                    </p>
                    <div className="flex gap-1.5">
                      <button className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                        disabled={batch.isPending}
                        onClick={() => batch.mutate({ action: "close" })}>
                        {batch.isPending ? "关闭中…" : `确认关闭 ${batchSelected.size} 个会话`}
                      </button>
                      <button className={`${ghostCls} !px-2.5 !py-1.5 text-xs`}
                        onClick={() => setBatchConfirmClose(false)}>取消</button>
                    </div>
                  </div>
                )}
                {batchResult && <p role="status" className="text-xs leading-relaxed text-[var(--dim)]">{batchResult}</p>}
              </div>
            )}
            {/* 标签筛选：chips 从当前会话标签自动汇总，点选筛选、再点取消 */}
            {tagChips.length > 0 && (
              <div className="scrollx-hide -mx-1 flex gap-1.5 overflow-x-auto px-1" role="group" aria-label="按标签筛选对话">
                {tagChips.map(([tag, count]) => (
                  <button key={tag} aria-pressed={tagFilter === tag}
                    aria-label={tagFilter === tag ? `取消标签筛选 ${tag}` : `按标签 ${tag} 筛选`}
                    onClick={() => setTagFilter(tagFilter === tag ? "" : tag)}
                    className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs ${tagFilter === tag ? "bg-[var(--navy)] font-semibold text-white" : "bg-[var(--accent)]/10 font-medium text-[var(--accent)]"}`}>
                    {tag} <span className="num opacity-70">{count}</span>{tagFilter === tag ? " ×" : ""}
                  </button>
                ))}
              </div>
            )}
            {currentUser.role === "admin" && (
              <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface2)]/60 p-2.5" aria-label="按条件导出对话">
                <p className="text-xs font-semibold">按条件导出对话 CSV</p>
                <div className="grid grid-cols-2 gap-1.5">
                  <select aria-label="导出状态" className={`${inputCls} !py-1.5 text-xs`}
                    value={exportForm.status}
                    onChange={(e) => setExportForm({ ...exportForm, status: e.target.value })}>
                    <option value="">全部状态</option>
                    <option value="bot">AI 接待</option>
                    <option value="waiting">等待中</option>
                    <option value="active">接待中</option>
                    <option value="snoozed">已暂停</option>
                    <option value="closed">已关闭</option>
                  </select>
                  <select aria-label="导出渠道" className={`${inputCls} !py-1.5 text-xs`}
                    value={exportForm.channel}
                    onChange={(e) => setExportForm({ ...exportForm, channel: e.target.value })}>
                    <option value="">全部渠道</option>
                    <option value="网站">网站</option>
                    <option value="微信">微信（公众号/小程序）</option>
                    <option value="公众号">公众号</option>
                    <option value="小程序">小程序</option>
                    <option value="APP">APP</option>
                    <option value="对话链接">对话链接</option>
                  </select>
                  <select aria-label="导出接待客服" className={`${inputCls} !py-1.5 text-xs`}
                    value={exportForm.assignee}
                    onChange={(e) => setExportForm({ ...exportForm, assignee: e.target.value })}>
                    <option value="">全部接待客服</option>
                    {settings.agents.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
                  </select>
                  <input aria-label="导出标签" className={`${inputCls} !py-1.5 text-xs`} placeholder="标签（精确）"
                    value={exportForm.tag}
                    onChange={(e) => setExportForm({ ...exportForm, tag: e.target.value })} />
                  <select aria-label="导出重点字段" className={`${inputCls} !py-1.5 text-xs`}
                    value={exportForm.keyField}
                    onChange={(e) => setExportForm({ ...exportForm, keyField: e.target.value })}>
                    <option value="">重点字段不限</option>
                    <option value="any">有任一重点字段</option>
                    <option value="phone">有手机号</option>
                    <option value="email">有邮箱</option>
                    <option value="orderNo">有订单号</option>
                  </select>
                  <input aria-label="导出关键词" className={`${inputCls} col-span-2 !py-1.5 text-xs`}
                    placeholder="关键词（访客/联系方式/会员标识/标签/渠道/接待客服）"
                    value={exportForm.keyword}
                    onChange={(e) => setExportForm({ ...exportForm, keyword: e.target.value })} />
                  <label className="text-[11px] text-[var(--dim)]">创建起
                    <input aria-label="导出开始日期" type="date" className={`${inputCls} mt-0.5 !py-1.5 text-xs`}
                      value={exportForm.from}
                      onChange={(e) => setExportForm({ ...exportForm, from: e.target.value })} />
                  </label>
                  <label className="text-[11px] text-[var(--dim)]">创建止
                    <input aria-label="导出结束日期" type="date" className={`${inputCls} mt-0.5 !py-1.5 text-xs`}
                      value={exportForm.to}
                      onChange={(e) => setExportForm({ ...exportForm, to: e.target.value })} />
                  </label>
                </div>
                <p className="text-[11px] text-[var(--dim)]">日期按你所在时区计算，结束日含全天。</p>
                <button className={`${btnCls} w-full !py-1.5 text-xs`}
                  disabled={exportConversations.isPending}
                  onClick={() => exportConversations.mutate()}>
                  {exportConversations.isPending ? "导出中…" : "导出 CSV（不含演示对话）"}
                </button>
              </div>
            )}
            {demoCount > 0 && (
              <label className="flex items-center gap-2 text-xs text-[var(--dim)]">
                <input type="checkbox" checked={showDemo} onChange={(e) => {
                  setShowDemo(e.target.checked);
                  // 关掉开关时若正开着演示对话，一并退出，避免列表隐藏、聊天区还留着
                  if (!e.target.checked && conversations.find((c) => c.id === selected)?.isDemo) setSelected(null);
                }} />
                {t.showDemoConv(demoCount)}
              </label>
            )}
              </div>
            </details>
          </div>
          <div className="scrollthin min-h-0 flex-1 overflow-y-auto overscroll-contain"
            onTouchStart={(e) => { touchY.current = e.currentTarget.scrollTop <= 0 ? (e.touches[0]?.clientY ?? null) : null; }}
            onTouchMove={(e) => { if (touchY.current != null) setPull(Math.max(0, Math.min(64, ((e.touches[0]?.clientY ?? touchY.current) - touchY.current) * 0.45))); }}
            onTouchEnd={() => {
              if (pull > 42 && !refreshing) { setRefreshing(true); invalidate(); setTimeout(() => setRefreshing(false), 700); }
              setPull(0); touchY.current = null;
            }}>
            <div aria-hidden className="flex items-end justify-center overflow-hidden text-xs text-[var(--dim)] transition-[height] duration-200 md:hidden"
              style={{ height: refreshing ? 36 : pull }}>
              <span className="pb-2">{refreshing ? t.refreshing : pull > 42 ? t.releaseRefresh : pull > 4 ? t.pullRefresh : ""}</span>
            </div>
            {bucketQ.isLoading && !bucketQ.data ? (
              <SkeletonRows rows={6} label="正在加载对话…" />
            ) : bucketQ.isError && !bucketQ.data ? (
              /* 查询失败不能伪装成「暂无会话」空状态，会误导客服以为没人咨询 */
              <ErrorState text="对话列表加载失败，请检查网络后重试。" onRetry={() => void bucketQ.refetch()} />
            ) : filtered.length === 0 ? (
              <Empty image={emptyChatPng} imageAlt="小聚聊天空状态" text={conversations.length === 0 ? t.noConv
                : awaitingOnly ? "没有待回复的会话，访客消息都已回复。可以关掉「待回复」看全部会话。"
                : followedOnly ? "还没有关注的对话。在会话「更多」里点「关注」即可跟进他人接待的会话，访客发新消息会站内通知你。"
                : starredOnly ? "还没有星标对话。在会话顶部点 ☆ 即可星标，方便回头跟进。"
                : tagFilter ? `没有带「${tagFilter}」标签的对话，点标签可取消筛选。`
                : !showDemo && demoCount > 0 && visibleConversations.length === 0 && !search ? t.noRealConvDemoHidden
                : t.noConvFilter}
                action={conversations.length === 0 ? (
                  <div className="flex gap-2">
                    <button className={btnCls} onClick={goVisitor}>{t.goVisitorTry}</button>
                    {currentUser.role === "admin" && <button className={ghostCls} disabled={demo.isPending} onClick={() => demo.mutate()}>{t.loadDemo}</button>}
                  </div>) : (
                  <button className={ghostCls} onClick={clearConvFilters}>清除筛选，看全部会话</button>
                )} />
            ) : filtered.map((c) => (
              <div key={c.id} className={`flex items-center border-b border-[var(--border)] ${selected === c.id ? "bg-[var(--surface2)]" : ""}`}>
              {batchMode && (
                <label className="shrink-0 cursor-pointer py-3 pl-3 pr-1" title={canBatch(c) ? `选择${c.visitorName}的会话` : "只能操作自己接待的会话"}>
                  <input type="checkbox" aria-label={`选择${c.visitorName}的会话`}
                    className="h-5 w-5 accent-[var(--accent)] disabled:cursor-not-allowed"
                    disabled={!canBatch(c)}
                    checked={batchSelected.has(c.id)}
                    onChange={(e) => setBatchSelected((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(c.id); else next.delete(c.id);
                      return next;
                    })} />
                </label>
              )}
              <button onClick={() => setSelected(c.id)}
                className={`flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition-colors active:bg-[var(--surface2)] sm:items-start sm:px-3.5 sm:py-3`}>
                <span className="relative shrink-0">
                  <Avatar name={c.visitorName} size={48} interactive={false} className="max-md:rounded-[14px]" />
                  {c.unread > 0 && <span className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] font-bold leading-5 text-white num sm:hidden">{c.unread}</span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="truncate text-[15px] font-semibold sm:text-sm">{c.visitorName}</span>
                    <MemberBadge settings={settings} name={c.visitorName} memberId={c.memberId} level={c.memberLevel} />
                    {c.pinned && <span aria-label="已置顶" title="已置顶" className="shrink-0 text-[11px] font-semibold text-[var(--accent)]">置顶</span>}
                    {c.starred && <span aria-label="已星标" title="已星标" className="shrink-0 text-[13px] leading-none text-amber-600 dark:text-amber-400">★</span>}
                    {c.followingByMe && <span aria-label="我已关注" title="我已关注该会话，访客发新消息会通知我" className="shrink-0 rounded bg-[var(--accent)]/10 px-1.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">已关注</span>}
                    {c.priority === "紧急" && <Pill tone="red">紧急</Pill>}
                    {c.priority === "高" && <Pill tone="amber">高优先级</Pill>}
                    <span className="hidden shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium sm:inline" style={{ background: statusStyle(c.status).bg, color: statusStyle(c.status).fg }}>{t.status[c.status]}</span>
                    {c.isDemo && <DemoBadge />}
                    {/* v4.1.4：有未发送草稿的会话在列表明示，客服
                        切走后知道哪条还写了一半没发（只标有草稿、
                        不在列表露草稿正文） */}
                    {draftsByConversation[c.id]?.trim() && (
                      <span aria-label={t.draftBadgeTitle} title={t.draftBadgeTitle}
                        className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">{t.draftBadge}</span>
                    )}
                    <span className="ml-auto shrink-0 text-[11px] text-[var(--dim)] num">{fmtTime(c.updatedAt, locale)}</span>
                  </span>
                  <span className="mt-1 flex items-center gap-1.5 text-[13px] text-[var(--dim)] sm:mt-0.5 sm:text-xs">
                    <span className="shrink-0 rounded bg-[var(--surface2)] px-1.5 py-0.5 text-[11px] font-medium">{t.channels[c.channel] ?? c.channel}</span>
                    <span className="shrink-0 font-medium sm:hidden" style={{ color: statusStyle(c.status).fg }}>{t.status[c.status]}</span>
                    <span className="truncate">{c.lastMessage || t.noMessage}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-[var(--dim)]">
                    {t.keyInfo}：{t.keyInfoLine(t.channels[c.channel] ?? c.channel, memberLevel(c), fmtTime(c.updatedAt, locale))}
                  </span>
                  {(c.keyFields.phone || c.keyFields.email || c.keyFields.orderNo) && (
                    <span className="mt-1 flex flex-wrap items-center gap-1" aria-label="重点字段">
                      {c.keyFields.phone && (
                        <span className="max-w-full truncate rounded bg-[var(--accent)]/10 px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] num">
                          手机 {c.keyFields.phone.length === 11
                            ? `${c.keyFields.phone.slice(0, 3)}****${c.keyFields.phone.slice(7)}`
                            : c.keyFields.phone}
                        </span>
                      )}
                      {c.keyFields.email && (
                        <span className="max-w-full truncate rounded bg-[var(--accent)]/10 px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                          邮箱 {c.keyFields.email}
                        </span>
                      )}
                      {c.keyFields.orderNo && (
                        <span className="max-w-full truncate rounded bg-[var(--accent)]/10 px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] num">
                          订单 {c.keyFields.orderNo}
                        </span>
                      )}
                    </span>
                  )}
                  {c.status === "snoozed" && (
                    <span className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--dim)]">
                      <Pill tone="violet">已暂停</Pill>
                      {c.snoozedUntil && <span className="num">{fmtTime(c.snoozedUntil, locale)} 回流</span>}
                    </span>
                  )}
                  {c.awaitingReply && c.waitingSince && (
                    <span className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--dim)]">
                      <Pill tone={waitingTone(c.waitingSince)}>待回复</Pill>
                      <span className="num">{waitingLabel(c.waitingSince)}</span>
                      {/* v3.4.6：非接待中保留的接待人不是正在接待，
                          禁止显示「接待中」误导（等待/暂停显示已指派） */}
                      {c.assignee && <span>· {c.assignee} {c.status === "active" ? "接待中" : "已指派"}</span>}
                    </span>
                  )}
                  {c.occupancy && c.occupancy.by !== me && (
                    <span className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--dim)]">
                      <Pill tone="blue">{c.occupancy.by} 正在处理</Pill>
                      <span className="num">自 {fmtTime(c.occupancy.since ?? c.updatedAt, locale)} · 已处理 {c.occupancy.minutes} 分钟</span>
                    </span>
                  )}
                </span>
                {c.unread > 0 && <span className="mt-1 hidden shrink-0 rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white num sm:block">{c.unread}</span>}
              </button>
              </div>
            ))}
          </div>
        </section>

        {/* 会话列表拖宽把手（桌面端）：拖动/方向键调整，双击恢复 320px，宽度持久化 */}
        <div role="separator" aria-orientation="vertical" aria-label={t.resizeList}
          aria-valuemin={240} aria-valuemax={maxListWidth} aria-valuenow={effectiveListWidth} tabIndex={0}
          title={t.resizeList}
          onPointerDown={startListDrag}
          onDoubleClick={() => persistListWidth(320)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              persistListWidth(Math.max(240, Math.min(maxListWidth, effectiveListWidth + (e.key === "ArrowRight" ? 16 : -16))));
            } else if (e.key === "Home" || e.key === "End") {
              e.preventDefault();
              persistListWidth(e.key === "Home" ? 240 : maxListWidth);
            }
          }}
          className={`relative z-10 -mx-[3px] hidden w-1.5 shrink-0 cursor-col-resize touch-none outline-none transition-colors hover:bg-[var(--accent)]/40 focus-visible:bg-[var(--accent)]/50 sm:block ${draggingList ? "bg-[var(--accent)]/50" : ""}`} />

        {/* 聊天区 */}
        <section aria-label={t.convContent} className={`relative min-w-0 flex-1 flex-col bg-[var(--bg)] ${selected == null ? "hidden sm:flex" : "flex"}`}>
          {!conv ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-10 text-center">
              <img src={emptyChatPng} alt="小聚聊天空状态" className="h-40 w-full max-w-sm rounded-[var(--radius-lg)] bg-[var(--surface)] object-contain" loading="lazy" />
              <p className="text-sm font-medium">{t.selectConv}</p>
              <ol className="max-w-sm space-y-1 text-left text-[13px] leading-relaxed text-[var(--dim)]">
                <li>1. 在左栏点开一条会话（或按 <Kbd>J</Kbd> / <Kbd>K</Kbd> 切换）</li>
                <li>2. 等待中的会话点「接入」，然后在下方输入框回复</li>
                <li>3. 常用语点「话术」一键填入，客户资料在右栏查看</li>
              </ol>
              {counts("waiting") > 0 && (
                <button className={btnCls} onClick={() => { setFilter("waiting"); const first = conversations.find((c) => c.status === "waiting" && !c.isDemo); if (first) setSelected(first.id); }}>
                  处理等待中的会话（{counts("waiting")}）
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="relative flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 max-md:flex-nowrap max-md:px-2 max-md:pt-safe-offset-2">
                <button className="shrink-0 px-2 py-1 text-2xl leading-none text-[var(--dim)] sm:hidden" onClick={() => setSelected(null)} aria-label={t.backToList}>‹</button>
                <Avatar name={conv.visitorName} size={32} />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    <span className="truncate">{conv.visitorName}</span>
                    <MemberBadge settings={settings} name={conv.visitorName} memberId={conv.memberId} level={conv.memberLevel} />
                    <span className="text-xs font-normal" style={{ color: statusStyle(conv.status).fg }}>{t.status[conv.status]}</span></p>
                  {/* v3.4.6：只有接待中才显示「X 接待」；等待/暂停/AI 中
                      保留的接待人显示已指派，已结束显示曾接待 */}
                  <p className="truncate text-xs text-[var(--dim)]">{t.channels[conv.channel] ?? conv.channel}{conv.assignee ? ` · ${conv.status === "active" ? t.handlingBy(conv.assignee) : conv.status === "closed" ? `${conv.assignee} 曾接待` : `已指派 ${conv.assignee}`}` : ""}{conv.typingVisitor ? ` · ${t.visitorTyping}` : ""}{conv.linkedTickets?.length ? ` · 关联工单 ${conv.linkedTickets.map((x) => `#${x.id} ${x.status}`).join("、")}（状态变更同步访客会话）` : ""}</p>
                </div>
                <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                  {/* v3.5.0：非接待中发起通话即接入该会话（服务端同口径校验归属），已结束禁用不再点了才报错 */}
                  <button aria-label="语音通话" title={conv.isDemo ? "演示会话不能发起通话" : conv.status === "closed" ? "对话已结束，无法发起通话" : conv.status === "active" && conv.assignee === me ? "语音通话" : "语音通话（发起即接入该会话）"} disabled={occupiedByOther || conv.status === "closed" || conv.isDemo}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--accent)] disabled:opacity-45"
                    onClick={() => setCallRequest({ type: "voice", nonce: Date.now() })}>
                    <Icon name="phone" size={17} />
                  </button>
                  <button aria-label="视频通话" title={conv.isDemo ? "演示会话不能发起通话" : conv.status === "closed" ? "对话已结束，无法发起通话" : conv.status === "active" && conv.assignee === me ? "视频通话" : "视频通话（发起即接入该会话）"} disabled={occupiedByOther || conv.status === "closed" || conv.isDemo}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--accent)] disabled:opacity-45"
                    onClick={() => setCallRequest({ type: "video", nonce: Date.now() })}>
                    <Icon name="video" size={17} />
                  </button>
                  {/* v3.7.8：已有待接手转接时等待/AI 中不显示「接入」，
                      只能通过交接卡片接手/拒绝，不能绕过指定客服/技能组抢接；
                      已被他人接待时保留抢接确认入口（服务端同认待接手指定） */}
                  {((conv.status === "waiting" || conv.status === "bot") && !latestTransfer
                    || (conv.status === "active" && conv.assignee && conv.assignee !== me)) && (
                    <button className={`${btnCls} shrink-0 max-md:rounded-full max-md:px-4`}
                      onClick={() => handleAccept(conv)}>
                      {occupiedByOther ? "接手" : t.accept}
                    </button>
                  )}
                  {/* v3.4.7：已有待接手转接时不显示自动分配，避免绕过
                      指定客服/技能组派给别人且待接手记录悬空 */}
                  {(conv.status === "waiting" || conv.status === "bot") && !latestTransfer && (
                    <button className={`${ghostCls} shrink-0 max-md:rounded-full`} disabled={autoAssign.isPending || conv.isDemo}
                      title={conv.isDemo ? "演示会话不能自动分配，请自己接入练习" : "分配成功会给被分配客服发站内通知提醒接待"}
                      onClick={() => autoAssign.mutate(conv.id)}>
                      自动分配{conv.isDemo ? "（演示不可用）" : ""}
                    </button>
                  )}
                                    {/* 次级操作收进「更多」：顶栏只留接入/通话/档案等高频动作，其余一键可达 */}
                  <details className="group relative shrink-0"
                    onKeyDown={(e) => { if (e.key === "Escape") e.currentTarget.open = false; }}>
                    <summary aria-label={t.moreActions} className={`${ghostCls} flex cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden`}>
                      更多 <span aria-hidden className="text-[11px] transition-transform group-open:rotate-180">▾</span>
                    </summary>
                    <div className="absolute right-0 top-full z-[70] mt-1.5 flex w-60 flex-wrap items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-2.5 shadow-xl">
<button aria-label={conv.pinned ? "取消置顶" : "置顶会话"} aria-pressed={conv.pinned}
                    disabled={!canEditInternals}
                    title={!canEditInternals ? `由 ${conv.assignee} 接待，置顶/星标只有接待客服或管理员可修改` : conv.pinned ? "取消置顶" : "置顶会话"}
                    className={`flex h-9 shrink-0 items-center justify-center rounded-full border px-2.5 text-xs font-medium ${conv.pinned ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]" : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}
                    onClick={() => update.mutate({ id: conv.id, pinned: !conv.pinned },
                      { onSuccess: () => toast(conv.pinned ? "已取消置顶" : "会话已置顶") })}>
                    置顶
                  </button>
                  <button aria-label={conv.starred ? "取消星标" : "星标会话"} aria-pressed={conv.starred}
                    disabled={!canEditInternals}
                    title={!canEditInternals ? `由 ${conv.assignee} 接待，置顶/星标只有接待客服或管理员可修改` : conv.starred ? "取消星标" : "星标会话"}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-base ${conv.starred ? "border-amber-400 bg-amber-500/10 text-amber-600 dark:text-amber-400" : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}
                    onClick={() => update.mutate({ id: conv.id, starred: !conv.starred },
                      { onSuccess: () => toast(conv.starred ? "已取消星标" : "会话已星标") })}>
                    {conv.starred ? "★" : "☆"}
                  </button>
                  {/* v4.2.0：关注是个人跟进标记，非接待人也可
                      关注（置顶/星标只有接待客服/管理员可改）；
                      关注者名单同显，访客新消息通知关注者 */}
                  <button aria-label={conv.followingByMe ? "取消关注会话" : "关注会话"}
                    aria-pressed={conv.followingByMe}
                    disabled={conv.isDemo || setFollow.isPending}
                    title={conv.isDemo ? "演示会话不能关注" : conv.followingByMe
                      ? `已关注，访客发新消息会站内通知你${conv.followers.length ? `；关注者：${conv.followers.join("、")}` : ""}`
                      : "关注后访客发新消息会站内通知你，不改变接待归属（非接待人也可关注）"}
                    className={`flex h-9 shrink-0 items-center justify-center rounded-full border px-2.5 text-xs font-medium disabled:opacity-45 ${conv.followingByMe ? "border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]" : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}
                    onClick={() => setFollow.mutate(
                      { conversationId: conv.id, following: !conv.followingByMe })}>
                    {conv.followingByMe ? "已关注" : "关注"}{conv.followers.length > 0 ? ` ${conv.followers.length}` : ""}
                  </button>
                  {conv.status !== "closed" && (
                    <button className={`${ghostCls} shrink-0 max-md:hidden`} disabled={occupiedByOther || conv.isDemo}
                      title={conv.isDemo ? "演示会话不能转接" : undefined} onClick={() => setShowTransfer(true)}>
                      转接
                    </button>
                  )}
                  {/* 宏下拉：一键执行（回复+标签+指派+改状态），执行后提示结果摘要 */}
                  <label className="sr-only" htmlFor="macro-run">执行宏</label>
                  <select id="macro-run" aria-label="执行宏"
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm max-md:hidden" value=""
                    title={conv.isDemo ? "演示会话宏不能指派给其他客服（整宏不执行），指派自己/回复/标签练习可用" : undefined}
                    disabled={occupiedByOther || runMacro.isPending || macros.length === 0}
                    onChange={(e) => { const id = Number(e.target.value); if (id) runMacro.mutate(id); }}>
                    <option value="">{macrosQ.isLoading ? "宏加载中…" : macros.length === 0 ? "暂无宏" : "宏…"}</option>
                    {macros.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                  {/* 会话暂停：15 分钟 / 1 小时 / 明天上午回流；已暂停可取消 */}
                  {conv.status !== "closed" && (
                    <>
                      <label className="sr-only" htmlFor="snooze">暂停会话</label>
                      <select id="snooze" aria-label="暂停会话"
                        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm max-md:hidden" value=""
                        onChange={(e) => { if (e.target.value) snooze(conv, e.target.value); }}>
                        <option value="">{conv.status === "snoozed" ? "已暂停…" : "暂停…"}</option>
                        {conv.status === "snoozed"
                          ? <option value="cancel">取消暂停（回到等待中）</option>
                          : <>
                              <option value="15m">暂停 15 分钟</option>
                              <option value="1h">暂停 1 小时</option>
                              <option value="tomorrow">明天上午回流</option>
                            </>}
                      </select>
                    </>
                  )}
                  {conv.status !== "closed"
                    ? <button className={`${ghostCls} max-md:hidden`} onClick={() => update.mutate({ id: conv.id, status: "closed" })}>{t.endConv}</button>
                    : <button className={`${ghostCls} max-md:hidden`} onClick={() => update.mutate({ id: conv.id, status: conv.assignee ? "active" : "waiting" })}>{t.reopen}</button>}
                  {/* 双向翻译状态入口：未开启/未配置明示，配置后消息下点「翻译」 */}
                  <button className={`${ghostCls} shrink-0 max-xl:hidden`} onClick={() => toast(
                    !settings.translationEnabled ? "双向翻译未开启，消息按原文显示（设置 → 基础与聊天窗口开启）"
                    : !settings.translationConfigured ? "双向翻译已开启但未配置翻译 Webhook，消息按原文显示"
                    : "双向翻译已配置，点消息下方的「翻译」即可互译")}>
                    {!settings.translationEnabled ? "双向翻译（未开启）"
                      : !settings.translationConfigured ? "双向翻译（未配置）" : t.translateEntry}
                  </button>
                                      </div>
                  </details>
                  {/* 客户档案开关：lg 以上收起/展开右侧档案栏；md–lg 打开档案抽屉 */}
                  <button className={`${ghostCls} shrink-0 max-md:hidden`}
                    aria-expanded={viewportW >= 1024 ? profileOpen : showProfile}
                    onClick={() => { if (window.matchMedia("(min-width: 1024px)").matches) toggleProfilePanel(); else setShowProfile(!showProfile); }}>
                    <span className="lg:hidden">{t.customerProfile}</span>
                    <span className="hidden lg:inline">{profileOpen ? t.collapseProfile : t.customerProfile}</span>
                  </button>
                  <button aria-label={t.moreActions} aria-expanded={showMenu} onClick={() => setShowMenu(!showMenu)}
                    className="shrink-0 rounded-full px-2.5 py-1 text-xl leading-none text-[var(--dim)] active:bg-[var(--surface2)] md:hidden">···</button>
                </div>
              </div>
              {/* 占用提示条：会话正被其他客服处理时，顶部常驻处理人、开始时间与接手入口 */}
              {occupiedByOther && occupancy && (
                <div role="status" className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--info)]/10 px-4 py-2 text-sm max-md:px-3.5">
                  <span className="relative shrink-0">
                    <Avatar name={occupancy.by} size={28} interactive={false} />
                    <span aria-hidden className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--surface)] bg-green-500" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{occupancy.by}</span> 正在处理
                    <span className="text-[var(--dim)]">（自 {fmtTime(occupancy.since ?? conv.updatedAt, locale)}，已处理 {occupancy.minutes} 分钟）</span>
                  </span>
                  <Pill tone="green">处理中</Pill>
                  {conv.isDemo ? (
                    <span className="text-xs text-[var(--dim)]">演示会话不能抢接</span>
                  ) : (
                    <button className={btnCls} disabled={takeoverBusy} onClick={() => void openTakeover()}>
                      {takeoverBusy ? "确认中…" : "接手"}
                    </button>
                  )}
                </div>
              )}
              {showMenu && (
                <>
                  {/* 菜单遮罩覆盖全屏（含顶部 56px），层级高于底栏（z-40）与 Toast（z-50），点任意处关闭 */}
                  <button aria-label={t.closeMenu} className="fixed inset-0 z-[60] md:hidden" onClick={() => setShowMenu(false)} />
                  <div role="menu" aria-label={t.convActions} className="scrollthin absolute right-3 top-14 z-[70] max-h-[70dvh] w-56 overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] py-1.5 shadow-xl md:hidden">
                    <button role="menuitem" className="block w-full px-4 py-2.5 text-left text-[15px] active:bg-[var(--surface2)]"
                      onClick={() => { setShowMenu(false); setShowProfile(true); }}>{t.customerProfile}</button>
                    <button role="menuitem" className="block w-full px-4 py-2.5 text-left text-[15px] active:bg-[var(--surface2)]"
                      onClick={() => { setShowMenu(false); toTicket.mutate(conv); }}>{t.toTicketShort}</button>
                    <button role="menuitem" className="block w-full px-4 py-2.5 text-left text-[15px] active:bg-[var(--surface2)]"
                      onClick={() => { setShowMenu(false); toast(
                        !settings.translationEnabled ? "双向翻译未开启，消息按原文显示"
                        : !settings.translationConfigured ? "双向翻译已开启但未配置翻译 Webhook，消息按原文显示"
                        : "双向翻译已配置，点消息下方的「翻译」即可互译"); }}>
                      {!settings.translationEnabled ? "双向翻译（未开启）"
                        : !settings.translationConfigured ? "双向翻译（未配置）" : t.translateEntry}</button>
                    {conv.status !== "closed" && (
                      <button role="menuitem" disabled={conv.isDemo}
                        title={conv.isDemo ? "演示会话不能转接" : undefined}
                        className="block w-full px-4 py-2.5 text-left text-[15px] active:bg-[var(--surface2)] disabled:opacity-45"
                        onClick={() => { setShowMenu(false); setShowTransfer(true); }}>转接给技能组 / 客服…{conv.isDemo ? "（演示会话不能转接）" : ""}</button>
                    )}
                    {conv.status !== "closed" && (
                      <>
                        <p className="px-4 pb-1 pt-2 text-xs text-[var(--dim)]">暂停会话</p>
                        {conv.status === "snoozed" ? (
                          <button role="menuitem" className="block w-full px-4 py-2.5 text-left text-[15px] active:bg-[var(--surface2)]"
                            onClick={() => { setShowMenu(false); snooze(conv, "cancel"); }}>取消暂停（回到等待中）</button>
                        ) : ([
                          ["15m", "暂停 15 分钟"], ["1h", "暂停 1 小时"], ["tomorrow", "明天上午回流"],
                        ] as [string, string][]).map(([value, label]) => (
                          <button key={value} role="menuitem" className="block w-full px-4 py-2.5 text-left text-[15px] active:bg-[var(--surface2)]"
                            onClick={() => { setShowMenu(false); snooze(conv, value); }}>{label}</button>
                        ))}
                      </>
                    )}
                    <p className="px-4 pb-1 pt-2 text-xs text-[var(--dim)]">执行宏</p>
                    {macros.length === 0
                      ? <p className="px-4 py-2 text-sm text-[var(--dim)]">{macrosQ.isLoading ? "宏加载中…" : "暂无宏，管理员可在设置里新建"}</p>
                      : macros.map((m) => (
                        <button key={m.id} role="menuitem" disabled={runMacro.isPending}
                          className="block w-full px-4 py-2.5 text-left text-[15px] active:bg-[var(--surface2)] disabled:opacity-45"
                          onClick={() => { setShowMenu(false); runMacro.mutate(m.id); }}>{m.name}</button>
                      ))}
                    <div className="mt-1.5 border-t border-[var(--border)] pt-1.5">
                      {conv.status !== "closed"
                        ? <button role="menuitem" className="block w-full px-4 py-2.5 text-left text-[15px] text-red-500 active:bg-[var(--surface2)]"
                            onClick={() => { setShowMenu(false); update.mutate({ id: conv.id, status: "closed" }); }}>{t.endConv}</button>
                        : <button role="menuitem" className="block w-full px-4 py-2.5 text-left text-[15px] active:bg-[var(--surface2)]"
                            onClick={() => { setShowMenu(false); update.mutate({ id: conv.id, status: conv.assignee ? "active" : "waiting" }); }}>{t.reopen}</button>}
                    </div>
                  </div>
                </>
              )}
              {showProfile && (
                <div className="lg:hidden">
                  {/* 抽屉遮罩覆盖全屏（含顶部 56px），层级高于底栏（z-40）与 Toast（z-50）：背后列表/消息区不可滑动、底栏不可点，点遮罩关闭 */}
                  <button aria-label={t.closeProfile} className="fixed inset-0 z-[60] bg-black/40 md:hidden" onClick={() => setShowProfile(false)} />
                  <div role="dialog" aria-label={t.customerProfile}
                    className="scrollthin fixed inset-y-0 right-0 z-[70] w-[86%] max-w-sm overflow-y-auto overscroll-contain bg-[var(--surface)] p-4 pb-safe pt-safe-offset-4 shadow-2xl md:static md:w-auto md:max-w-none md:border-b md:border-[var(--border)] md:shadow-none">
                    <div className="mb-3 flex items-center justify-between md:hidden">
                      <span className="font-semibold">{t.customerInfo}</span>
                      <button aria-label={t.close} className="px-2 text-xl leading-none text-[var(--dim)]" onClick={() => setShowProfile(false)}>×</button>
                    </div>
                    {profilePanel}
                  </div>
                </div>
              )}
              {/* 待接手转接交接卡片：接手前先看原因/摘要/待办/客户标签，接手后卡片消失；
                  v3.4.8 已结束会话不显示（关闭已自动取消待接手转接） */}
              {latestTransfer && conv.status !== "closed" && (
                <section aria-label="转接交接卡片" className="shrink-0 border-b border-[var(--border)] bg-[var(--info)]/5 px-4 py-3 max-md:px-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-bold">转接交接</h2>
                    <Pill tone="amber">{latestTransfer.reason}</Pill>
                    <span className="text-xs text-[var(--dim)] num">{fmtTime(latestTransfer.createdAt, locale)}</span>
                  </div>
                  <dl className="mt-2 space-y-1.5 text-sm leading-relaxed">
                    <div className="flex gap-2">
                      <dt className="w-16 shrink-0 text-[var(--dim)]">摘要</dt>
                      <dd className="min-w-0 whitespace-pre-wrap break-words">{latestTransfer.summary}</dd>
                    </div>
                    {latestTransfer.todo && (
                      <div className="flex gap-2">
                        <dt className="w-16 shrink-0 text-[var(--dim)]">待办</dt>
                        <dd className="min-w-0 whitespace-pre-wrap break-words">{latestTransfer.todo}</dd>
                      </div>
                    )}
                    <div className="flex gap-2">
                      <dt className="w-16 shrink-0 text-[var(--dim)]">转接</dt>
                      <dd className="min-w-0 break-words">
                        {latestTransfer.fromAgent || "未指派"} → {latestTransfer.toGroup
                          ? `${latestTransfer.toGroup}${latestTransfer.toAgent ? `（指定客服：${latestTransfer.toAgent}）` : "（公共池）"}`
                          : `客服 ${latestTransfer.toAgent}`}
                      </dd>
                    </div>
                    {latestTransfer.customerTags && (
                      <div className="flex gap-2">
                        <dt className="w-16 shrink-0 text-[var(--dim)]">客户标签</dt>
                        <dd className="flex min-w-0 flex-wrap gap-1.5">
                          {splitTags(latestTransfer.customerTags).map((tag) => (
                            <span key={tag} className="rounded-full bg-[var(--accent)]/10 px-2 py-0.5 text-xs font-medium text-[var(--accent)]">{tag}</span>
                          ))}
                        </dd>
                      </div>
                    )}
                  </dl>
                  <p className="mt-2 text-xs text-[var(--dim)]">待接手期间请通过本卡片接手或拒绝；直接接入、回复、宏、通话与触发器指派不能绕过指定客服或技能组（管理员介入除外）。</p>
                  {/* v3.7.9：交接摘要编辑按钮与服务端口径一致——
                      管理员/发起人/指定客服/技能组成员（成员表或
                      坐席所属组）才可编辑确认，其余客服只读 */}
                  <HandoffSummaryView conversationId={conv.id}
                    summary={latestTransfer.handoffSummary}
                    source={latestTransfer.handoffSummarySource}
                    toast={toast} invalidate={invalidate}
                    editable={currentUser.role === "admin"
                      || me === latestTransfer.fromAgent
                      || me === latestTransfer.toAgent
                      || (!latestTransfer.toAgent && Boolean(latestTransfer.toGroup)
                        && (skillGroups.some((g) => g.name === latestTransfer.toGroup
                          && g.members.includes(me))
                          || mySeat?.group === latestTransfer.toGroup))} />
                  {rejecting ? (
                    <div className="mt-3 space-y-2">
                      <input {...FIELDS.rejectTransfer.reason} aria-label="拒绝转接原因" className={inputCls}
                        placeholder="拒绝原因（必填），原客服可接待时回落、否则回等待队列"
                        value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
                      <div className="flex flex-wrap justify-end gap-2">
                        <button className={ghostCls} onClick={() => setRejecting(false)}>取消</button>
                        <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                          disabled={!rejectReason.trim() || rejectTransfer.isPending}
                          onClick={() => rejectTransfer.mutate({ recordId: latestTransfer.id, reason: rejectReason.trim() })}>
                          {rejectTransfer.isPending ? "拒绝中…" : "确认拒绝"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3">
                      {/* v3.4.7：待接手期间已被其他客服接待时接手会抢走
                          会话，服务端已拒绝；界面同步置灰并说明可拒绝结案 */}
                      {conv.status === "active" && conv.assignee && conv.assignee !== me && (
                        <p className="mb-2 text-xs text-[var(--dim)]">该会话已由 {conv.assignee} 接待，不能直接接手这条转接；如需换人请走抢接确认，或拒绝这条转接结案。</p>
                      )}
                      {conv.isDemo && (
                        <p className="mb-2 text-xs text-[var(--dim)]">演示会话的待接手转接不能接手，请拒绝结案或一键清除演示数据。</p>
                      )}
                      <div className="flex flex-wrap justify-end gap-2">
                        <button className={ghostCls} onClick={() => setRejecting(true)}>拒绝</button>
                        <button className={btnCls} disabled={acceptTransfer.isPending || conv.isDemo
                          || (conv.status === "active" && Boolean(conv.assignee) && conv.assignee !== me)}
                          title={conv.isDemo ? "演示会话的待接手转接不能接手" : undefined}
                          onClick={() => acceptTransfer.mutate(latestTransfer.id)}>
                          {acceptTransfer.isPending ? "接手中…"
                            : conv.isDemo ? "演示不能接手"
                            : conv.status === "active" && conv.assignee && conv.assignee !== me
                              ? `已由 ${conv.assignee} 接待` : "接手"}
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              )}
              {/* 转接摘要只要有记录就可查看，不按对话状态隐藏（bot / 已结束同样能看） */}
              {(conv.handoffReason || conv.handoffSummary) && (
                <section aria-label={t.handoff} className="scrollthin max-h-60 shrink-0 overflow-y-auto border-b border-[var(--border)] bg-[var(--surface2)] px-4 py-3 max-md:px-3.5 max-md:py-2">
                  {/* 手机端折叠条：默认收起只露转接原因+访客原问题一行，点击展开完整摘要，再点收起 */}
                  <button type="button" aria-expanded={handoffExpanded} aria-controls="handoff-summary-details"
                    onClick={() => setHandoffExpanded(!handoffExpanded)}
                    className="flex w-full min-w-0 items-center gap-2 text-left md:hidden">
                    {handoffExpanded ? (
                      <>
                        <span className="shrink-0 text-sm font-bold">{t.handoff}</span>
                        <span className="max-w-[45%] truncate rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">{conv.handoffReason}</span>
                        {conv.handoffAt && <span className="shrink-0 text-xs text-[var(--dim)] num">{fmtTime(conv.handoffAt, locale)}</span>}
                        <span className="ml-auto shrink-0 text-[13px] font-medium text-[var(--accent)]">{t.handoffCollapse} ⌃</span>
                      </>
                    ) : (
                      <>
                        <span className="max-w-[58%] shrink-0 truncate rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">{conv.handoffReason}</span>
                        <span className="min-w-0 flex-1 truncate text-sm">{conv.handoffQuestion || t.visitorNoQuestion}</span>
                        <span className="shrink-0 text-[13px] font-medium text-[var(--accent)]">{t.handoffExpand} ⌄</span>
                      </>
                    )}
                  </button>
                  {/* 桌面端保持原样：标题行 + 完整摘要始终展开 */}
                  <div className="hidden flex-wrap items-center gap-2 md:flex">
                    <h2 className="text-sm font-bold">{t.handoff}</h2>
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">{conv.handoffReason}</span>
                    {conv.handoffAt && <span className="text-xs text-[var(--dim)] num">{fmtTime(conv.handoffAt, locale)}</span>}
                  </div>
                  <dl id="handoff-summary-details" className={`mt-2 space-y-1.5 text-sm leading-relaxed ${handoffExpanded ? "" : "max-md:hidden"}`}>
                    <div className="flex gap-2">
                      <dt className="w-24 shrink-0 text-[var(--dim)] max-md:w-20">{t.handoffQuestion}</dt>
                      <dd className="min-w-0 whitespace-pre-wrap break-words">{conv.handoffQuestion || t.visitorNoQuestion}</dd>
                    </div>
                    <div className="flex gap-2">
                      <dt className="w-24 shrink-0 text-[var(--dim)] max-md:w-20">{t.handoffAnswer}</dt>
                      <dd className="min-w-0 whitespace-pre-wrap break-words">{conv.handoffAiAnswer && conv.handoffAiAnswer !== "未给出答案" ? conv.handoffAiAnswer : t.noAnswer}</dd>
                    </div>
                    <div className="flex gap-2">
                      <dt className="w-24 shrink-0 text-[var(--dim)] max-md:w-20">{t.handoffReason}</dt>
                      <dd className="min-w-0 break-words">{conv.handoffReason}</dd>
                    </div>
                    <div className="flex gap-2">
                      <dt className="w-24 shrink-0 text-[var(--dim)] max-md:w-20">{t.pfGroup}</dt>
                      <dd className="min-w-0 break-words">{conv.routingGroup || t.pfNotSet}</dd>
                    </div>
                  </dl>
                  <div className={handoffExpanded ? "" : "max-md:hidden"}>
                    <HandoffSummaryView conversationId={conv.id}
                      summary={conv.handoffSummary} source={conv.handoffSummarySource}
                      confirmedBy={conv.handoffSummaryConfirmedBy}
                      confirmedAt={conv.handoffSummaryConfirmedAt}
                      toast={toast} invalidate={invalidate}
                      editable={currentUser.role === "admin" || me === conv.assignee} />
                  </div>
                </section>
              )}
              {detailQ.isError && (
                <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--danger-soft)] px-4 py-2 text-sm text-[var(--danger)]">
                  <span className="min-w-0 flex-1">对话内容加载失败，下方可能不是最新消息。</span>
                  <button className="shrink-0 font-semibold underline" onClick={() => void detailQ.refetch()}>重试</button>
                </div>
              )}
              {transfersQ.data?.truncated && (
                <p className="border-b border-[var(--border)] px-4 py-1.5 text-[11px] text-[var(--dim)] num">
                  本会话共 {transfersQ.data.total} 条转账/红包记录，此处优先显示未完结的 {transfersQ.data.limit} 条，更早已完结记录在此不可见
                </p>
              )}
              {detailQ.data?.sync?.messagesTruncated && (
                <p role="status" className="border-b border-[var(--border)] px-4 py-1.5 text-[11px] text-[var(--dim)] num">
                  本会话共 {detailQ.data.sync.messagesTotal} 条消息，此处显示最近 {messages.length} 条，更早消息在此不可见（可用全文搜索查找）。
                </p>
              )}
              <Thread messages={messages} agentLabel={conv.assignee || me} visitorName={conv.visitorName}
                threadKey={conv.id} toast={toast} onRetry={(id) => retrySend.mutate(id)}
                perspective="agent" transfers={transfersQ.data?.items ?? []}
                transferBusy={claimTransfer.isPending || returnTransfer.isPending
                  || confirmCollection.isPending || payoutTransfer.isPending}
                onClaimTransfer={(id) => claimTransfer.mutate(id)}
                onReturnTransfer={(id) => returnTransfer.mutate(id)}
                isAdmin={currentUser.role === "admin"}
                onConfirmCollection={(id, collectionRef) => confirmCollection.mutate({ id, collectionRef })}
                onPayoutTransfer={(id, payeeAccount) => payoutTransfer.mutate({ id, payeeAccount })}
                demoMode={conv.isDemo}
                pendingImages={imageSender.pending} pendingFiles={imageSender.pendingFiles}
                onQuote={(q) => setQuote(q)}
                onRecall={(id) => recall.mutate(id)}
                onTranslate={(messageId) => api.translateMessage({
                  conversationId: conv.id, messageId, targetLocale: locale,
                })}
                translateLabels={{ translate: "翻译", showOriginal: "原文", translating: "翻译中…",
                  disabledMsg: "双向翻译未开启，消息按原文显示",
                  notConfiguredMsg: "双向翻译已开启但未配置翻译 Webhook，消息按原文显示",
                  failedMsg: "翻译失败，消息按原文显示" }}
                readReceipt={{ peerReadMessageId: conv.visitorReadMessageId ?? 0,
                  label: "访客已读" }} />
              <div ref={composerKb.ref} style={composerKb.inset ? { paddingBottom: `calc(${composerKb.inset}px + 0.75rem)` } : undefined}
                className="shrink-0 border-t border-[var(--border)] bg-[var(--surface)] p-3 pb-safe max-md:px-3 max-md:pt-2">
                {/* v3.5.1：非接待中发转账/红包即接入该会话（服务端同口径校验归属），已结束禁用全部发送入口 */}
                <ComposerTools conversationId={conv.id} role="agent" peerName={conv.visitorName}
                  toast={toast} invalidate={invalidate} imageSender={imageSender}
                  demoMode={conv.isDemo}
                  disabled={occupiedByOther || conv.status === "closed"}
                  payHint={conv.status !== "active" ? "发送即接入该会话。" : ""}
                  onQuickReply={() => setShowPhrases(!showPhrases)}
                  onCall={(type) => setCallRequest({ type, nonce: Date.now() })} />
                {/* 占用提示：输入框置灰并说明由谁处理，发送由服务端同样拦截 */}
                {occupiedByOther && occupancy && (
                  <p role="status" className="mb-2 rounded-lg bg-[var(--info)]/10 px-3 py-2 text-[13px] text-[var(--dim)]">
                    该会话正由 <span className="font-semibold text-[var(--text)]">{occupancy.by}</span> 处理，输入框已锁定；如需接手请点会话顶部的「接手」。
                  </p>
                )}
                {showPhrases && (
                  <div className="mb-2 rounded-lg border border-[var(--border)] p-2">
                    {allPhrases.length > 0 && (
                      <div className="mb-1.5 flex flex-wrap items-center gap-2 px-1">
                        <PhraseScopeTabs value={phraseScope} onChange={setPhraseScope} items={allPhrases} ariaLabel={t.phraseScopeAria} />
                        <input aria-label="搜索话术（支持拼音首字母）" className={`${inputCls} min-w-36 flex-1 !py-1.5 text-xs`}
                          placeholder="搜话术：中文或拼音首字母，如 tk"
                          value={phraseQuery} onChange={(e) => setPhraseQuery(e.target.value)} />
                      </div>
                    )}
                    <div className="mb-2 flex flex-wrap gap-2 border-b border-[var(--border)] pb-2">
                      <input {...FIELDS.savePhrase.title} aria-label="个人话术标题" className={`${inputCls} w-32`} placeholder="话术标题"
                        value={personalPhrase.title}
                        onChange={(e) => setPersonalPhrase({ ...personalPhrase, title: e.target.value })} />
                      <input {...FIELDS.savePhrase.body} aria-label="个人话术内容" className={`${inputCls} min-w-40 flex-1`} placeholder="话术内容（仅你可见）"
                        value={personalPhrase.body}
                        onChange={(e) => setPersonalPhrase({ ...personalPhrase, body: e.target.value })} />
                      <button className={btnCls}
                        disabled={!personalPhrase.title.trim() || !personalPhrase.body.trim() || addPersonalPhrase.isPending}
                        onClick={() => addPersonalPhrase.mutate()}>添加个人话术</button>
                    </div>
                    <div className="max-h-44 space-y-1 overflow-y-auto">
                      {allPhrases.length === 0
                        ? <div className="flex flex-wrap items-center gap-2 p-2">
                            <p className="text-sm text-[var(--dim)]">{t.noPhrases}</p>
                            {currentUser.role === "admin" && <StarterButton toast={toast} invalidate={invalidate} className={btnCls} />}
                            {currentUser.role === "admin" && <button className={ghostCls} onClick={goSettings}>{t.goSettingsAdd}</button>}
                          </div>
                        : visiblePhrases.length === 0
                          ? <p className="p-2 text-sm text-[var(--dim)]">{phraseQuery.trim()
                              ? `没有匹配「${phraseQuery.trim()}」的话术，可换中文或拼音首字母试试`
                              : t.noScopedPhrases(phraseScope)}</p>
                          : visiblePhrases.map((p) => (
                            <button key={p.id} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-[var(--surface2)]"
                              onClick={() => { setDraft(fillPhraseVars(p.body, conv, currentUser.agentName)); setShowPhrases(false); }}>
                              <PhraseScopeBadge phrase={p} />
              {p.isDemo && <DemoBadge template />}
                              <span className="min-w-0 truncate"><span className="font-medium">{p.title}</span><span className="text-[var(--dim)]"> · {p.body}</span></span>
                            </button>))}
                    </div>
                  </div>
                )}
                {/* 手机快捷回复：先按团队/个人筛选，再横向滑动 chips，点一下填进输入框；
                    话术为空时给出载入模板 / 去设置添加入口，不留空白条。chips 与筛选 pills 均至少 44px 高 */}
                {!phrasesQ.isLoading && allPhrases.length === 0 ? (
                  <div className="mb-2 flex flex-wrap items-center gap-2 md:hidden">
                    <p className="text-[13px] text-[var(--dim)]">{t.noPhrases}</p>
                    {currentUser.role === "admin" && <StarterButton toast={toast} invalidate={invalidate} label={t.loadPhraseTemplates} className={`${btnCls} min-h-11`} />}
                    {currentUser.role === "admin"
                      ? <button className={`${ghostCls} min-h-11`} onClick={goSettings}>{t.goSettingsAdd}</button>
                      : <span className="text-[13px] text-[var(--dim)]">可在下方添加个人话术</span>}
                  </div>
                ) : allPhrases.length > 0 && (
                  <div className="mb-2 md:hidden">
                    <PhraseScopeTabs large value={phraseScope} onChange={setPhraseScope} items={allPhrases} ariaLabel={t.quickReplyScopeAria} />
                    {visiblePhrases.length === 0
                      ? <p className="pt-2 text-[13px] text-[var(--dim)]">{t.noScopedPhrases(phraseScope)}</p>
                      : (
                        <div className="scrollx-hide -mx-3 mt-2 flex gap-2 overflow-x-auto px-3" aria-label={t.quickReplyAria}>
                          {visiblePhrases.map((p) => (
                            <button key={p.id} onClick={() => setDraft(fillPhraseVars(p.body, conv, currentUser.agentName))}
                              className="min-h-11 shrink-0 rounded-full bg-[var(--surface2)] px-3.5 py-2 text-[13px] text-[var(--text)] active:bg-[var(--accent)]/15">
                              {p.title}{p.scope === "personal" ? t.personalSuffix : ""}
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                )}
                {/* AI 建议浮层：候选回复点选后填入输入框，客服确认后再发送，永不自动发送 */}
                {showSuggest && (
                  <div className="mb-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-sm" role="region" aria-label="AI 建议回复">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">AI 建议</span>
                      <Pill tone="violet">AI 生成</Pill>
                      <button aria-label="关闭 AI 建议" className="ml-auto px-2 text-lg leading-none text-[var(--dim)]"
                        onClick={() => setShowSuggest(false)}>×</button>
                    </div>
                    {suggest.isPending ? (
                      <p className="mt-2 text-sm text-[var(--dim)]">AI 正在结合对话与知识库生成建议…</p>
                    ) : suggest.isError ? (
                      <p className="mt-2 text-sm text-[var(--dim)]">
                        建议生成失败，请手动回复。
                        <button className="ml-2 font-medium text-[var(--accent)] underline" onClick={() => suggest.mutate({ conversationId: selected ?? 0, draft: draft.trim() })}>重试</button>
                      </p>
                    ) : !suggest.data || suggest.data.suggestions.length === 0 ? (
                      <p className="mt-2 text-sm text-[var(--dim)]">暂无可用建议。可以先手动回复，或到知识库补充相关问答后再试。</p>
                    ) : (
                      <>
                        {!suggest.data.aiGenerated && (
                          <p className="mt-2 text-xs text-[var(--dim)]">AI 暂不可用，以下为话术 / 知识库匹配结果。</p>
                        )}
                        <div className="mt-2 space-y-1.5">
                          {suggest.data.suggestions.map((s, i) => (
                            <button key={i} className="block w-full rounded-lg bg-[var(--surface2)] px-3 py-2 text-left text-sm leading-relaxed hover:bg-[var(--accent)]/10"
                              aria-label={`采用 AI 建议 ${i + 1}：${s.text.slice(0, 30)}`}
                              onClick={() => {
                                /* v4.1.4：建议只填回发起会话；切走后
                                   浮层已随切会话关闭，此处再按请求
                                   会话写草稿防串话 */
                                setDraftFor(suggest.variables?.conversationId ?? selected, s.text);
                                setShowSuggest(false);
                              }}>
                              {s.text}
                              {s.sourceRef && <span className="mt-0.5 block text-[11px] text-[var(--dim)]">依据：{s.sourceRef}</span>}
                            </button>
                          ))}
                        </div>
                        <p className="mt-2 text-[11px] text-[var(--dim)]">点选后填入输入框，请确认内容后再发送。</p>
                      </>
                    )}
                  </div>
                )}
                <div className="mb-2 flex flex-wrap items-center gap-1.5" aria-label="常用操作">
                  <button className={`${ghostCls} !px-2.5 !py-1.5 text-xs`} aria-expanded={showPhrases}
                    disabled={occupiedByOther} onClick={() => setShowPhrases(!showPhrases)}>{t.phrases}</button>
                  {/* v4.0.1：演示/已关闭会话 AI 建议只回本地话术/知识、不扣额度；润色不调模型直接禁用明示 */}
                  <button className={`${ghostCls} !px-2.5 !py-1.5 text-xs`} aria-expanded={showSuggest}
                    disabled={occupiedByOther}
                    title={conv.isDemo || conv.status === "closed" ? "演示/已关闭会话不调用 AI 模型、不扣 AI 额度，仅本地话术/知识建议" : undefined}
                    onClick={() => { setShowSuggest(true); suggest.mutate({ conversationId: selected ?? 0, draft: draft.trim() }); }}>
                    AI 建议
                  </button>
                  <button className={`${ghostCls} !px-2.5 !py-1.5 text-xs`}
                    disabled={occupiedByOther || !draft.trim() || polish.isPending || conv.isDemo || conv.status === "closed"}
                    title={conv.isDemo || conv.status === "closed" ? "演示/已关闭会话不调用 AI 模型润色、不扣 AI 额度" : undefined}
                    onClick={() => polish.mutate({ text: draft.trim(), conversationId: selected ?? 0 })}>
                    {polish.isPending ? "润色中…" : "润色"}
                  </button>
                  {conv.status !== "closed" && (
                    <button className={`${ghostCls} !px-2.5 !py-1.5 text-xs`} disabled={occupiedByOther || conv.isDemo}
                      title={conv.isDemo ? "演示会话不能转接" : undefined}
                      onClick={() => setShowTransfer(true)}>转接</button>
                  )}
                  {conv.status !== "closed"
                    ? <button className={`${ghostCls} !px-2.5 !py-1.5 text-xs`} onClick={() => update.mutate({ id: conv.id, status: "closed" })}>{t.endConv}</button>
                    : <button className={`${ghostCls} !px-2.5 !py-1.5 text-xs`} onClick={() => update.mutate({ id: conv.id, status: conv.assignee ? "active" : "waiting" })}>{t.reopen}</button>}
                  <details className="relative ml-auto">
                    <summary className="cursor-pointer list-none px-1 py-1.5 text-xs text-[var(--dim)] [&::-webkit-details-marker]:hidden">{t.simulateSend} ▾</summary>
                    <select id="simulate-failure" aria-label={t.simulateSend}
                      className="absolute bottom-full right-0 z-10 mb-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs shadow-lg"
                      value={simulateFailure} onChange={(e) => setSimulateFailure(e.target.value as typeof simulateFailure)}>
                      <option value="none">{t.simulateNone}</option>
                      <option value="blocked">{t.simulateBlocked}</option>
                      <option value="platform">{t.simulatePlatform}</option>
                    </select>
                  </details>
                </div>
                {quote && <QuoteBar quote={quote} onCancel={() => setQuote(null)} />}
                <div className="flex items-end gap-2">
                  <textarea {...FIELDS.agentSend.body} aria-label={t.replyAria} className={`${inputCls} max-h-28 flex-1 resize-none max-md:h-11 max-md:rounded-full max-md:border-transparent max-md:bg-[var(--surface2)] max-md:px-4 max-md:py-2.5 max-md:text-base`} rows={2} value={draft}
                    placeholder={occupiedByOther && occupancy ? `该会话正由 ${occupancy.by} 处理` : t.replyPh} disabled={occupiedByOther} onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.shiftKey) { e.preventDefault(); /* v3.2.5：发送中回车不重复提交——草稿成功后才清空，此前按住/连按回车以不同幂等键把同一句发多遍（按钮有 isPending 守卫、回车绕过） */ if (draft.trim() && !send.isPending && selected != null) send.mutate({ body: draft.trim(), clientMessageId: newClientMessageId(), conversationId: selected }); } }} />
                  <button className={`${btnCls} max-md:h-11 max-md:shrink-0 max-md:rounded-full max-md:px-5`} disabled={occupiedByOther || !draft.trim() || send.isPending} onClick={() => { if (selected != null) send.mutate({ body: draft.trim(), clientMessageId: newClientMessageId(), conversationId: selected }); }}>{t.send}</button>
                </div>
                <p className="mt-1.5 hidden text-[11px] text-[var(--dim)] md:block">
                  <Kbd>Enter</Kbd> 发送 · <Kbd>Shift + Enter</Kbd> 换行 · <Kbd>J</Kbd>/<Kbd>K</Kbd> 切换会话 · <Kbd>?</Kbd> 全部快捷键
                </p>
              </div>
            </>
          )}
        </section>

        {/* 客户档案栏（lg 以上三栏的右栏，可收起给聊天区让宽） */}
        <aside aria-label={t.profileAria} className={`scrollthin hidden w-[var(--layout-profile-w)] shrink-0 overflow-y-auto border-l border-[var(--border)] bg-[var(--surface)] p-4 ${profileOpen ? "lg:block" : ""}`}>
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-semibold">{t.profileAria}</span>
            <button className={`${ghostCls} !px-2 !py-1 text-xs`} aria-label={t.collapseProfile} onClick={toggleProfilePanel}>
              {t.collapseProfile} ›
            </button>
          </div>
          {conv ? profilePanel : (
            <div className="space-y-2 text-sm leading-relaxed text-[var(--dim)]">
              <p>{t.profileHint}</p>
              <p className="text-[13px]">选中会话后，这里显示客户来源、标签备注、历史会话与 AI 摘要，不用离开聊天区。</p>
            </div>
          )}
        </aside>
        {!profileOpen && (
          <button aria-label={t.customerProfile} title={`${t.customerProfile}（展开右栏）`} onClick={toggleProfilePanel}
            className="hidden w-10 shrink-0 items-start justify-center border-l border-[var(--border)] bg-[var(--surface)] pt-4 text-xs font-medium text-[var(--dim)] hover:text-[var(--text)] lg:flex">
            <span style={{ writingMode: "vertical-rl" }}>‹ {t.customerProfile}</span>
          </button>
        )}
      </div>
      {showTransfer && conv && (
        <TransferPanel conv={conv} skillGroups={skillGroups} groupsLoading={skillGroupsQ.isLoading}
          candidates={transferCandidates}
          onClose={() => setShowTransfer(false)} toast={toast} invalidate={invalidate} />
      )}
      {/* 抢接二次确认：说明原处理人是谁、已处理多久；确认后原客服收系统通知、写抢接事件、访客收转接消息 */}
      {takeoverPreview && conv && (
        <div ref={takeoverRef} tabIndex={-1} className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" role="alertdialog" aria-modal="true" aria-label="抢接确认">
          <div className="w-full max-w-sm rounded-2xl bg-[var(--surface)] p-5 shadow-2xl">
            <h2 className="font-bold">确认接手该会话？</h2>
            <p className="mt-2 text-sm leading-relaxed">
              该会话正由 <span className="font-semibold">{takeoverPreview.currentAssignee}</span> 处理，
              自 {fmtTime(takeoverPreview.handledSince, locale)} 开始，已处理 {takeoverPreview.handledMinutes} 分钟。
            </p>
            <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
              确认后会话转由你处理；{takeoverPreview.currentAssignee} 会收到系统通知，访客会收到「已为您转接至 {currentUser.agentName} 客服」，交接记录写入会话记录。
            </p>
            <label className="mt-3 block text-xs font-medium text-[var(--dim)]" htmlFor="takeover-reason">抢接原因（选填）</label>
            <input id="takeover-reason" {...FIELDS.takeoverConversation.reason} className={`${inputCls} mt-1`} placeholder="如：原客服临时离开，我先接手"
              value={takeoverReason} onChange={(e) => setTakeoverReason(e.target.value)} />
            <div className="mt-4 flex justify-end gap-2">
              <button className={ghostCls} disabled={takeoverBusy} onClick={() => setTakeoverPreview(null)}>取消</button>
              <button className={btnCls} disabled={takeoverBusy} onClick={() => void confirmTakeover()}>
                {takeoverBusy ? "接手中…" : "确认接手"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* 敏感词发送前提醒：可修改后发送，或确认坚持发送（坚持发送会记日志） */}
      {sensitiveAlert && (
        <div ref={sensitiveRef} tabIndex={-1} className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" role="alertdialog" aria-modal="true" aria-label="敏感词提醒">
          <div className="w-full max-w-sm rounded-2xl bg-[var(--surface)] p-5 shadow-2xl">
            <h2 className="font-bold text-[var(--danger)]">消息包含敏感词</h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
              命中敏感词：<span className="font-medium text-[var(--danger)]">{sensitiveAlert.hits.join("、")}</span>
              。请检查后修改再发送，或确认坚持发送（坚持发送将记录日志供质检复核）。
            </p>
            <p className="mt-2 rounded-lg bg-[var(--surface2)] p-2.5 text-sm leading-relaxed">{sensitiveAlert.body}</p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button className={ghostCls} onClick={() => setSensitiveAlert(null)}>修改后发送</button>
              <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white" disabled={send.isPending}
                onClick={() => send.mutate({ body: sensitiveAlert.body, confirmSensitive: true, clientMessageId: sensitiveAlert.clientMessageId, conversationId: sensitiveAlert.conversationId })}>确认坚持发送</button>
            </div>
          </div>
        </div>
      )}
      <CallManager conversationId={selected} role="agent" peerName={conv?.visitorName ?? "访客"}
        toast={toast} invalidate={invalidate} request={callRequest} autoAccept={autoAcceptCall} />
      {incomingElsewhere && incomingElsewhere.convId !== selected && (
        <div className="fixed inset-x-3 top-3 z-[96] mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-[var(--navy)] p-3.5 text-white shadow-2xl" role="alertdialog" aria-label="来电提醒">
          <img src={mascotMainImg} alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-full object-cover" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{incomingElsewhere.call.callerName} 邀请{incomingElsewhere.call.type === "video" ? "视频" : "语音"}通话</span>
            <span className="block text-xs text-white/70">接听将切换到该会话</span>
          </span>
          <button aria-label="拒绝来电" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-600"
            onClick={() => {
              const target = incomingElsewhere;
              setIncomingElsewhere(null);
              void api.rejectCall({ sessionId: target.call.id }).then(() => invalidate()).catch(() => {});
            }}>
            <Icon name="phone" size={20} />
          </button>
          <button aria-label="接听来电" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-green-600"
            onClick={() => {
              const target = incomingElsewhere;
              setIncomingElsewhere(null);
              setSelected(target.convId);
              setAutoAcceptCall({ callId: target.call.id, nonce: Date.now() });
            }}>
            <Icon name={incomingElsewhere.call.type === "video" ? "video" : "phone"} size={20} />
          </button>
        </div>
      )}
      {acceptAlert && (
        <div ref={acceptRef} tabIndex={-1} className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" role="alertdialog" aria-modal="true" aria-label={acceptAlert.title}>
          <div className="w-full max-w-sm rounded-2xl bg-[var(--surface)] p-5 shadow-2xl">
            <h2 className="font-bold">{acceptAlert.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{acceptAlert.body}</p>
            <div className="mt-4 flex justify-end">
              <button className={btnCls} onClick={() => setAcceptAlert(null)}>{t.bannerDismiss}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


/* 内部备注：只对客服可见（访客端永不下发）；输入 @客服姓名 对方收站内通知。
   点姓名 chip 直接插入 @，避免打错名字导致通知发不出。 */
function InternalNotes({ conversationId, demoMode = false, settings, currentUser, toast, invalidate }: {
  conversationId: number; demoMode?: boolean; settings: Settings; currentUser: CurrentUser;
  toast: (t: string) => void; invalidate: () => void;
}) {
  const { locale } = useLocale();
  const [body, setBody] = useState("");
  const q = useQuery({
    queryKey: ["internalNotes", conversationId],
    queryFn: () => api.listInternalNotes({ conversationId }),
    refetchInterval: 10000,
  });
  const add = useMutation({
    mutationFn: () => api.addInternalNote({ conversationId, body: body.trim() }),
    onSuccess: (r) => {
      setBody("");
      toast(r.mentions.length ? `内部备注已保存，已通知 ${r.mentions.join("、")}` : "内部备注已保存");
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "保存失败，请重试"),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteInternalNote({ id }),
    onSuccess: (r) => {
      toast(r.removedNotifications > 0
        ? "内部备注已删除，@提及通知已同步撤下" : "内部备注已删除");
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "删除失败，请重试"),
  });
  const colleagues = settings.agents.filter((a) => a.name !== currentUser.agentName);
  return (
    <section aria-label="内部备注" className="rounded-xl border border-dashed border-[var(--border)] p-3">
      <p className="flex items-center gap-2 text-xs font-semibold text-[var(--dim)]">
        内部备注<Pill tone="gray">访客不可见</Pill>
      </p>
      {demoMode && (
        <p className="mt-1 text-xs text-[var(--dim)]">演示会话备注只作练习，@同事不会发送通知。</p>
      )}
      {q.data?.truncated && (
        <p className="mt-1 text-xs text-amber-600">共 {q.data.total} 条内部备注，仅显示最新 {q.data.limit} 条，更早的备注在此不可见。</p>
      )}
      {q.isLoading ? (
        <p role="status" className="mt-2 text-[13px] text-[var(--dim)]">正在加载内部备注…</p>
      ) : q.isError ? (
        <p role="alert" className="mt-2 text-[13px] text-[var(--danger)]">
          内部备注加载失败。<button className="ml-1 font-medium underline" onClick={() => void q.refetch()}>重试</button>
        </p>
      ) : (q.data?.items.length ?? 0) === 0 ? (
        <p className="mt-2 text-[13px] text-[var(--dim)]">暂无内部备注。记录跟进要点，或 @同事 请他协助。</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {q.data?.items.map((n) => (
            <li key={n.id} className="rounded-lg bg-[var(--surface2)] px-3 py-2 text-[13px] leading-relaxed">
              <span className="font-medium">{n.author}</span>
              <span className="ml-1.5 text-[11px] text-[var(--dim)] num">{fmtTime(n.createdAt, locale)}</span>
              {(currentUser.role === "admin"
                || identityKey(n.author) === identityKey(currentUser.agentName)) && (
                <button aria-label="删除这条内部备注" className="float-right px-1 text-[var(--dim)] hover:text-[var(--danger)]"
                  disabled={del.isPending} onClick={() => del.mutate(n.id)}>×</button>
              )}
              <span className="mt-0.5 block whitespace-pre-wrap break-words">{n.body}</span>
            </li>
          ))}
        </ul>
      )}
      {colleagues.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5" aria-label="提及同事">
          {colleagues.map((a) => (
            <button key={a.name} className="rounded-full bg-[var(--accent)]/10 px-2 py-0.5 text-xs font-medium text-[var(--accent)]"
              onClick={() => setBody((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}@${a.name} `)}>
              @{a.name}
            </button>
          ))}
        </div>
      )}
      <div className="mt-2 flex items-end gap-2">
        <textarea aria-label="内部备注内容" className={`${inputCls} resize-none`} rows={2}
          placeholder={demoMode ? "演示备注练习（@同事不会发送通知）" : "写给同事看的备注，如：@同事 请帮忙核对订单"}
          value={body} onChange={(e) => setBody(e.target.value)} />
        <button className={`${btnCls} shrink-0`} disabled={!body.trim() || add.isPending}
          onClick={() => add.mutate()}>{add.isPending ? "保存中…" : "添加"}</button>
      </div>
    </section>
  );
}

/* 拉黑访客（防骚扰）：两步确认 + 原因 + 时长。优先按会员标识/联系方式拦截，
   两者都没有时按访客名拦截并明确提示误拦风险。解除在设置「访客黑名单」。 */
function BlockVisitorPanel({ conv, toast, invalidate }: {
  conv: Conv; toast: (t: string) => void; invalidate: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [days, setDays] = useState(30);
  const nameOnly = !conv.memberId.trim() && !conv.contact.trim();
  const block = useMutation({
    mutationFn: () => api.blockVisitor({ conversationId: conv.id, reason: reason.trim(), days }),
    onSuccess: (r) => {
      setOpen(false); setReason("");
      toast(r.nameOnly
        ? "已按访客名加入黑名单（同名访客可能被误拦，可在设置里解除）"
        : "已加入黑名单，该访客不能再发起咨询");
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "操作失败，请重试"),
  });
  /* v3.7.1：演示会话不拉黑（会误拦同名真实访客），入口换明示说明 */
  if (conv.isDemo) {
    return (
      <p className="rounded-lg border border-[var(--border)] bg-[var(--surface2)] px-3 py-2 text-xs leading-relaxed text-[var(--dim)]">
        演示会话不能拉黑访客：演示访客不是真实客户，拉黑会误拦同名真实访客。请在真实会话里拉黑。
      </p>
    );
  }
  if (!open) {
    return (
      <button className="w-full rounded-lg border border-[var(--danger)]/40 px-3 py-2 text-sm font-medium text-[var(--danger)]"
        onClick={() => setOpen(true)}>拉黑该访客（防骚扰）</button>
    );
  }
  return (
    <section aria-label="拉黑该访客" className="space-y-2.5 rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/5 p-3">
      <p className="text-sm font-semibold text-[var(--danger)]">拉黑「{conv.visitorName}」？</p>
      <p className="text-[13px] leading-relaxed text-[var(--dim)]">
        {nameOnly
          ? "该访客没有会员标识和联系方式，只能按访客名拦截，同名的其他访客也可能被拦。建议先让对方留下联系方式再拉黑。"
          : `将按${conv.memberId.trim() ? "会员标识" : ""}${conv.memberId.trim() && conv.contact.trim() ? "与" : ""}${conv.contact.trim() ? "联系方式" : ""}拦截；被拦截后不能再发起对话，也不能在本会话发消息。`}
        管理员可在设置「访客黑名单」里解除。
      </p>
      <Field label="拉黑原因（选填，内部可见）">
        <input aria-label="拉黑原因" className={inputCls} placeholder="如：多次辱骂客服"
          value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
      <Field label="拦截时长">
        <select aria-label="拦截时长" className={inputCls} value={days}
          onChange={(e) => setDays(Number(e.target.value))}>
          <option value={7}>7 天</option>
          <option value={30}>30 天</option>
          <option value={90}>90 天</option>
          <option value={0}>长期</option>
        </select>
      </Field>
      <div className="flex gap-2">
        <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          disabled={block.isPending} onClick={() => block.mutate()}>
          {block.isPending ? "处理中…" : "确认拉黑"}
        </button>
        <button className={ghostCls} onClick={() => setOpen(false)}>取消</button>
      </div>
    </section>
  );
}

/* 设置页黑名单管理：查看与解除均仅管理员（v2.5.1） */
function BlocklistSettings({ currentUser, toast, invalidate }: {
  currentUser: CurrentUser; toast: (t: string) => void; invalidate: () => void;
}) {
  const { locale } = useLocale();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  /* v3.0.5：搜索传参服务端全量匹配、窗口 200 条——此前无搜索
     全量下发靠肉眼找，靠后拦截记录难定位解除。 */
  const q = useQuery({
    queryKey: ["blocklist", debouncedSearch],
    queryFn: () => api.listBlocklist({ search: debouncedSearch, limit: 200 }),
  });
  const unblock = useMutation({
    mutationFn: (id: number) => api.unblockVisitor({ id }),
    /* v3.6.5：双键拉黑同组连带解除；同名仍有有效拦截
       （存量无组/另有记录）时明示可能仍被拦截，不假报
       「可重新咨询」。 */
    onSuccess: (r) => {
      toast(r.remainingSameName > 0
        ? `已解除 ${r.removedCount} 条拦截，但同名访客仍有 ${r.remainingSameName} 条有效拦截记录，可能仍被拦截，请逐条解除`
        : r.removedCount > 1
          ? `已连带解除同组 ${r.removedCount} 条拦截，该访客可重新咨询`
          : "已解除拦截，该访客可重新咨询");
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "解除失败，请重试"),
  });
  const typeLabel = { member: "会员标识", contact: "联系方式", name: "访客名" } as const;
  const items = q.data?.items ?? [];
  return (
    <>
    <input type="search" maxLength={80} aria-label="搜索黑名单" className={`${inputCls} mt-1`}
      placeholder="搜索访客名、拦截标识、原因或操作人（服务端全量匹配）"
      value={search} onChange={(e) => setSearch(e.target.value)} />
    {q.isLoading ? (
      <SkeletonRows rows={3} label="正在加载黑名单…" />
    ) : q.isError ? (
      <ErrorState text="黑名单加载失败，请检查网络后重试。" onRetry={() => void q.refetch()} />
    ) : items.length === 0 ? (
      <Empty text={(q.data?.grandTotal ?? 0) > 0
        ? "没有符合条件的拦截记录，换个关键词试试。"
        : "黑名单是空的。在工作台客户档案里点「拉黑该访客」即可拦截骚扰访客，被拦截者不能再发起咨询。"} />
    ) : (
    <>
    {q.data?.truncated && (
      <p className="py-2 text-xs text-amber-600">符合条件共 {q.data.total} 条有效拦截，仅显示最近 {q.data.limit} 条，请搜索缩小范围定位解除（拦截判定不受此限）。</p>
    )}
    <ul className="divide-y divide-[var(--border)]">
      {items.map((item) => (
        <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3">
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
              {item.displayName || item.blockKey}
              <Pill tone={item.keyType === "name" ? "amber" : "red"}>按{typeLabel[item.keyType]}拦截</Pill>
            </span>
            <span className="mt-0.5 block truncate text-xs text-[var(--dim)]">
              {item.blockKey}{item.reason ? ` · ${item.reason}` : ""}
              {item.createdBy ? ` · ${item.createdBy} 操作` : ""}
              {` · ${fmtTime(item.createdAt, locale)}`}
              {item.expiresAt ? ` · ${fmtTime(item.expiresAt, locale)} 到期` : " · 长期"}
            </span>
          </span>
          {currentUser.role === "admin"
            ? <button className={ghostCls} disabled={unblock.isPending} onClick={() => unblock.mutate(item.id)}>{item.groupSize > 1 ? `解除拦截（连带 ${item.groupSize} 条）` : "解除拦截"}</button>
            : <span className="text-xs text-[var(--dim)]">解除需管理员</span>}
        </li>
      ))}
    </ul>
    </>
    )}
    </>
  );
}

/* ---- 客户自定义字段（v2.2.0，专业版）----
   工作台档案与客户详情共用的填写区：按字段类型渲染文本/单选/数字，
   标准版置灰只读（存量值可见），管理员在设置「客户自定义字段」维护定义。 */
type CustomerFieldDef = ApiResponse<typeof api, "listCustomerFieldDefs">["items"][number];
const FIELD_TYPE_LABEL = { text: "文本", select: "单选", number: "数字" } as const;

function CustomerFieldEditor({ conversationId, customerKey, settings, toast, invalidate }: {
  conversationId?: number; customerKey?: string; settings: Settings;
  toast: (t: string) => void; invalidate: () => void;
}) {
  const pro = settings.licence.proFeatures;
  const q = useQuery({
    queryKey: ["customerFieldValues", conversationId ?? customerKey ?? ""],
    queryFn: () => api.getCustomerFieldValues({
      conversationId, customerKey: customerKey ?? "",
    }),
  });
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  // 切换客户/会话必须丢弃未保存草稿，否则上一位客户的填写会串到
  // 下一位客户身上保存（详情面板切换时组件不卸载）
  useEffect(() => { setDraft(null); }, [conversationId, customerKey]);
  const values = draft ?? q.data?.values ?? {};
  const defs = (q.data?.defs ?? []).filter((d) => d.enabled);
  const save = useMutation({
    mutationFn: () => api.setCustomerFieldValues({
      conversationId, customerKey: customerKey ?? "",
      values: defs.map((d) => ({ fieldId: d.id, value: values[String(d.id)] ?? "" })),
    }),
    onSuccess: () => { setDraft(null); toast("客户字段已保存"); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "保存失败，请重试"),
  });
  if (q.isLoading) return <SkeletonRows rows={2} label="正在加载客户字段…" />;
  if (q.isError) {
    return <ErrorState compact text="客户字段加载失败，请检查网络后重试。" onRetry={() => void q.refetch()} />;
  }
  if (defs.length === 0) {
    return (
      <section aria-label="客户自定义字段" className="rounded-xl border border-dashed border-[var(--border)] p-3">
        <p className="text-xs font-semibold text-[var(--dim)]">客户自定义字段</p>
        <p className="mt-1 text-[13px] leading-relaxed text-[var(--dim)]">
          {pro
            ? "尚未定义字段。管理员可在设置「客户自定义字段」里添加（如公司、行业、客户等级），这里即可填写。"
            : "客户自定义字段为专业版功能，升级后管理员可定义字段并在此填写。"}
        </p>
      </section>
    );
  }
  return (
    <section aria-label="客户自定义字段" className="space-y-2.5 rounded-xl border border-[var(--border)] p-3">
      <p className="flex items-center gap-2 text-xs font-semibold text-[var(--dim)]">
        客户自定义字段
        {!pro && <Pill tone="amber">专业版</Pill>}
      </p>
      {!pro && (
        <p className="text-[13px] leading-relaxed text-[var(--dim)]">
          当前档位未包含填写功能，已有值只读展示；升级专业版后可编辑。
        </p>
      )}
      {pro && (
        <p className="text-xs leading-relaxed text-[var(--dim)]">
          访客消息中的手机号 / 邮箱 / 订单号会自动识别填入对应空字段，不覆盖人工填写。
        </p>
      )}
      {defs.map((d) => (
        <Field key={d.id} label={d.name}>
          {d.type === "select" ? (
            <select aria-label={d.name} className={inputCls} disabled={!pro}
              value={values[String(d.id)] ?? ""}
              onChange={(e) => setDraft({ ...values, [String(d.id)]: e.target.value })}>
              <option value="">未填写</option>
              {d.options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : (
            <input aria-label={d.name} className={inputCls} disabled={!pro}
              type={d.type === "number" ? "number" : "text"}
              inputMode={d.type === "number" ? "decimal" : undefined}
              step={d.type === "number" ? "any" : undefined}
              maxLength={d.type === "text" ? 500 : undefined}
              placeholder={d.type === "number" ? "填写数字" : `填写${d.name}`}
              value={values[String(d.id)] ?? ""}
              onChange={(e) => setDraft({ ...values, [String(d.id)]: e.target.value })} />
          )}
        </Field>
      ))}
      {pro && (
        <button className={`${btnCls} w-full`} disabled={draft == null || save.isPending}
          onClick={() => save.mutate()}>
          {save.isPending ? "保存中…" : "保存客户字段"}
        </button>
      )}
    </section>
  );
}

/* 设置页：客户自定义字段定义管理（管理员，专业版置灰） */
function CustomerFieldSettings({ settings, currentUser, toast, invalidate }: {
  settings: Settings; currentUser: CurrentUser;
  toast: (t: string) => void; invalidate: () => void;
}) {
  const pro = settings.licence.proFeatures;
  const isAdmin = currentUser.role === "admin";
  const q = useQuery({ queryKey: ["customerFieldDefs"], queryFn: () => api.listCustomerFieldDefs({}) });
  const [form, setForm] = useState<{ id?: number; name: string; type: "text" | "select" | "number"; optionsText: string; enabled: boolean }>(
    { name: "", type: "text", optionsText: "", enabled: true });
  const [confirmDelete, setConfirmDelete] = useState<CustomerFieldDef | null>(null);
  const [defSearch, setDefSearch] = useState("");
  const save = useMutation({
    mutationFn: () => api.saveCustomerFieldDef({
      id: form.id, name: form.name.trim(), type: form.type,
      options: form.optionsText.split(/[,，、\n]+/).map((x) => x.trim()).filter(Boolean),
      enabled: form.enabled,
    }),
    onSuccess: () => {
      toast(form.id ? "字段已保存" : "字段已添加，工作台客户档案与客户页即可填写");
      setForm({ name: "", type: "text", optionsText: "", enabled: true });
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "保存失败，请重试"),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteCustomerFieldDef({ id }),
    onSuccess: (r) => {
      toast(`字段已删除（同时删除 ${r.deletedValues} 条填写值）`);
      setConfirmDelete(null); invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "删除失败，请重试"),
  });
  if (!isAdmin) return <p className="text-sm text-[var(--dim)]">客户自定义字段仅管理员可维护，普通客服可在工作台客户档案里填写。</p>;
  if (q.isLoading) return <SkeletonRows rows={3} label="正在加载字段定义…" />;
  if (q.isError) return <ErrorState text="字段定义加载失败，请检查网络后重试。" onRetry={() => void q.refetch()} />;
  const allItems = q.data?.items ?? [];
  /* v3.1.1：字段定义全量返回、本地搜索——此前字段一多靠后
     字段难定位编辑/停用/删除。 */
  const items = allItems.filter((d) => configSearchHit(defSearch,
    d.name, FIELD_TYPE_LABEL[d.type], d.options));
  const locked = !pro;
  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed text-[var(--dim)]">
        定义客户档案字段（文本/单选/数字，如公司、行业、年采购额），客服在工作台客户档案与客户管理页填写，
        客户页可按字段筛选。{locked
          ? "当前档位未包含此功能（专业版），以下为只读展示，升级后可维护。"
          : "停用字段后不再展示填写，存量值保留；删除会同时删除全部填写值。"}
      </p>
      {allItems.length > 0 && (
        <input type="search" maxLength={80} aria-label="搜索客户字段" className={inputCls}
          placeholder="搜索字段名 / 类型 / 单选选项（全量匹配）"
          value={defSearch} onChange={(e) => setDefSearch(e.target.value)} />
      )}
      {items.length === 0
        ? <Empty text={defSearch.trim() && allItems.length > 0
            ? "没有符合搜索的客户字段，换个关键词试试。"
            : "还没有自定义字段。在下方添加第一个字段，如「公司」文本、「客户等级」单选、「年采购额」数字。"} />
        : (
          <ul className="divide-y divide-[var(--border)]">
            {items.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {d.name}
                    <Pill tone="blue">{FIELD_TYPE_LABEL[d.type]}</Pill>
                    {!d.enabled && <Pill tone="gray">已停用</Pill>}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-[var(--dim)]">
                    {d.type === "select" ? `选项：${d.options.join("、")}` : "自由填写"}
                    {` · 已填 ${d.valueCount} 位客户`}
                  </span>
                </span>
                <button className={ghostCls} disabled={locked}
                  title={locked ? "专业版功能，升级后可维护" : undefined}
                  onClick={() => setForm({
                    id: d.id, name: d.name, type: d.type,
                    optionsText: d.options.join("，"), enabled: d.enabled,
                  })}>编辑</button>
                <button className={ghostCls} disabled={locked}
                  title={locked ? "专业版功能，升级后可维护" : undefined}
                  onClick={() => setConfirmDelete(d)}>删除</button>
              </li>
            ))}
          </ul>
        )}
      {confirmDelete && (
        <div role="alert" className="space-y-2 rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-500/10 dark:text-red-300">
          <p>确认删除字段「{confirmDelete.name}」吗？{confirmDelete.valueCount} 位客户的填写值将一并删除，不可恢复。只想暂时不用可选「停用」。</p>
          <div className="flex flex-wrap gap-2">
            <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
              disabled={del.isPending} onClick={() => del.mutate(confirmDelete.id)}>
              {del.isPending ? "删除中…" : "确认删除"}
            </button>
            <button className={ghostCls} onClick={() => setConfirmDelete(null)}>取消</button>
          </div>
        </div>
      )}
      {locked && (
        <p role="status" className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          <Pill tone="amber">专业版</Pill>
          当前档位未包含客户自定义字段，以下已置灰只读；升级专业版后可定义与维护。
        </p>
      )}
      <div aria-disabled={locked || undefined}
        className={`grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_120px_minmax(0,1fr)_auto] ${locked ? "opacity-50" : ""}`}>
        <input aria-label="字段名称" className={`${inputCls} min-w-0`} placeholder="字段名称，如 公司" maxLength={30}
          disabled={locked} value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <select aria-label="字段类型" className={inputCls} disabled={locked} value={form.type}
          onChange={(e) => setForm({ ...form, type: e.target.value as typeof form.type })}>
          <option value="text">文本</option>
          <option value="select">单选</option>
          <option value="number">数字</option>
        </select>
        <input aria-label="单选选项" className={`${inputCls} min-w-0`} disabled={locked || form.type !== "select"}
          placeholder={form.type === "select" ? "选项，逗号分隔，如 A级，B级，C级" : "单选时填写选项"}
          value={form.optionsText}
          onChange={(e) => setForm({ ...form, optionsText: e.target.value })} />
        <span className="flex flex-wrap gap-2">
          <button className={btnCls} disabled={locked || !form.name.trim() || save.isPending}
            onClick={() => save.mutate()}>
            {save.isPending ? "保存中…" : form.id ? "保存字段" : "添加字段"}
          </button>
          {form.id && (
            <button className={ghostCls} disabled={locked}
              onClick={() => setForm({ name: "", type: "text", optionsText: "", enabled: true })}>取消编辑</button>
          )}
        </span>
      </div>
      {form.id && (
        <label className="flex items-center gap-2 text-sm text-[var(--dim)]">
          <input type="checkbox" checked={form.enabled} disabled={locked}
            onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
          启用该字段（取消勾选为停用：不再展示填写，存量值保留）
        </label>
      )}
    </div>
  );
}

/* 设置页：工作时间/排班编辑（随设置分组保存）+ 当前状态 */
const WEEKDAY_NAMES = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
/* 按语言文案编辑（v2.8.0）：主字段为简体中文/默认，这里逐语言填
   其余 7 种，留空表示该语言回退默认文案原文（不机翻）。 */
function LocalizedTextEditor({ label, value, onChange, rows = 1 }: {
  label: string;
  value: Partial<Record<VisitorLocale, string>>;
  onChange: (next: Partial<Record<VisitorLocale, string>>) => void;
  rows?: number;
}) {
  const filled = VISITOR_LOCALES.filter((loc) => loc !== "zh-CN" && value[loc]?.trim()).length;
  return (
    <details className="group rounded-xl bg-[var(--surface2)] px-3 py-2">
      <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 text-[13px] font-medium text-[var(--dim)] [&::-webkit-details-marker]:hidden">
        {label}（已配 {filled}/7 种语言，留空回退默认文案）
        <span aria-hidden className="transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="space-y-2 pb-2 pt-1">
        {VISITOR_LOCALES.filter((loc) => loc !== "zh-CN").map((loc) => (
          <Field key={loc} label={`${VISITOR_LOCALE_LABELS[loc]}（${loc}）`}>
            <textarea aria-label={`${label} ${VISITOR_LOCALE_LABELS[loc]}`}
              className={`${inputCls} resize-none`} rows={rows} maxLength={rows > 1 ? 2000 : 300}
              value={value[loc] ?? ""}
              onChange={(e) => onChange({ ...value, [loc]: e.target.value })} />
          </Field>
        ))}
      </div>
    </details>
  );
}

function WorkHoursEditor({ form, setForm }: {
  form: Settings; setForm: (s: Settings) => void;
}) {
  const wh = form.workHours;
  const setWh = (patch: Partial<Settings["workHours"]>) =>
    setForm({ ...form, workHours: { ...wh, ...patch } });
  const setDay = (weekday: number, patch: Partial<Settings["workHours"]["days"][number]>) =>
    setWh({ days: wh.days.map((d) => d.weekday === weekday ? { ...d, ...patch } : d) });
  /* 节假日/调休例外（v4.2.3）：按日期覆盖周排班，旧设置回读可能
     无 exceptions 字段时按空处理。 */
  const exceptions = wh.exceptions ?? [];
  const setException = (i: number,
    patch: Partial<Settings["workHours"]["exceptions"][number]>) =>
    setWh({ exceptions: exceptions.map((e, j) => j === i ? { ...e, ...patch } : e) });
  const statusQ = useQuery({
    queryKey: ["workHoursStatus"], queryFn: () => api.getWorkHoursStatus({}),
    refetchInterval: 60000,
  });
  const st = statusQ.data?.workHours;
  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed text-[var(--dim)]">
        设置工作日时段后，非工作时间访客端会提示并把留言自动生成工单跟进，工作时间内照常接待。
        关闭时全天视为工作时间。单日为一个连续时段，班次归开始日：结束早于开始即跨夜班次
        （如周五 20:00 至 02:00 指周五晚到周六凌晨 2 点，周六凌晨仍算工作时间）；
        开始与结束相同无法判定是 0 小时还是全天，请改填明确时段。
        春节、国庆等停业日与周末调休上班日在下方「节假日/调休例外」按日期添加，
        当天自动覆盖周排班，不用逐日改排班、节后改回。
      </p>
      {statusQ.isLoading && <SkeletonRows rows={1} label="正在加载工作时间状态…" />}
      {statusQ.isError && (
        <ErrorState compact text="工作时间状态加载失败，排班仍可编辑保存。" onRetry={() => void statusQ.refetch()} />
      )}
      {st && (
        <p role="status" className="rounded-xl bg-[var(--surface2)] px-3.5 py-2.5 text-sm">
          {st.enabled
            ? st.inHours
              ? `当前为工作时间（${st.todayLabel}，时区 ${st.timezone}）`
              : `当前不在工作时间（${st.todayLabel}${st.nextOpenLabel ? `，下次工作时间 ${st.nextOpenLabel}` : ""}，时区 ${st.timezone}），访客留言将自动转工单`
            : "工作时间未启用：全天正常接待"}
        </p>
      )}
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={wh.enabled}
          onChange={(e) => setWh({ enabled: e.target.checked })} />
        启用工作时间
      </label>
      <div className={wh.enabled ? "space-y-2" : "space-y-2 opacity-50"}>
        {[1, 2, 3, 4, 5, 6, 0].map((weekday) => {
          const day = wh.days.find((d) => d.weekday === weekday)
            ?? { weekday, enabled: false, start: "09:00", end: "18:00" };
          return (
            <div key={weekday} className="flex flex-wrap items-center gap-2">
              <label className="flex w-20 shrink-0 items-center gap-2 py-1 text-sm font-medium sm:w-24">
                <input type="checkbox" aria-label={`${WEEKDAY_NAMES[weekday]}为工作日`}
                  checked={day.enabled} disabled={!wh.enabled}
                  onChange={(e) => setDay(weekday, { enabled: e.target.checked })} />
                {WEEKDAY_NAMES[weekday]}
              </label>
              <input type="time" aria-label={`${WEEKDAY_NAMES[weekday]}开始时间`}
                className="min-w-[7.25rem] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--text)] disabled:opacity-50 sm:flex-none"
                value={day.start} disabled={!wh.enabled || !day.enabled}
                onChange={(e) => setDay(weekday, { start: e.target.value })} />
              <span className="text-sm text-[var(--dim)]">至</span>
              <input type="time" aria-label={`${WEEKDAY_NAMES[weekday]}结束时间`}
                className="min-w-[7.25rem] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--text)] disabled:opacity-50 sm:flex-none"
                value={day.end} disabled={!wh.enabled || !day.enabled}
                onChange={(e) => setDay(weekday, { end: e.target.value })} />
              {!day.enabled && <span className="text-xs text-[var(--dim)]">休息</span>}
              {day.enabled && day.start > day.end && (
                <span className="text-xs font-medium text-[var(--dim)]">跨夜至次日 {day.end}</span>
              )}
              {day.enabled && day.start === day.end && (
                <span className="text-xs font-medium text-[var(--danger)]">开始与结束不能相同</span>
              )}
            </div>
          );
        })}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="时区（IANA 名称）">
            <input aria-label="工作时间时区" className={inputCls} value={wh.timezone}
              disabled={!wh.enabled} placeholder="Asia/Shanghai"
              onChange={(e) => setWh({ timezone: e.target.value })} />
          </Field>
          <Field label="非工作时间提示语">
            <input aria-label="非工作时间提示语" className={inputCls} value={wh.offHoursMessage}
              disabled={!wh.enabled} maxLength={300}
              onChange={(e) => setWh({ offHoursMessage: e.target.value })} />
          </Field>
        </div>
        <LocalizedTextEditor label="非工作时间提示语按语言"
          value={wh.offHoursMessageByLocale}
          onChange={(next) => setWh({ offHoursMessageByLocale: next })} />
        <div className="space-y-2 rounded-xl border border-[var(--border)] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold">节假日/调休例外（{exceptions.length}/60）</p>
            <button type="button" className={`${ghostCls} ml-auto`}
              disabled={!wh.enabled || exceptions.length >= 60}
              onClick={() => {
                const now = new Date();
                const pad = (n: number) => String(n).padStart(2, "0");
                const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
                setWh({ exceptions: [...exceptions, {
                  date: today, type: "closed" as const, label: "",
                  start: "09:00", end: "18:00",
                }] });
              }}>添加例外日期</button>
          </div>
          <p className="text-xs leading-relaxed text-[var(--dim)]">
            停业：当天不接待，访客留言自动生成工单（前一日跨夜班次仍延续到凌晨结束）。
            调休上班：周排班休息日当天按所填时段接待（可跨夜）。同一天只能一条，
            启用工作时间后生效；访客端会看到停业/调休与下次工作时间。
          </p>
          {exceptions.length === 0 && (
            <p className="text-xs text-[var(--dim)]">暂无例外日期，节假日将按上方周排班接待。</p>
          )}
          {[...exceptions].map((ex, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input type="date" aria-label={`例外日期${i + 1}`}
                className="min-w-[9.5rem] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--text)] disabled:opacity-50"
                value={ex.date} disabled={!wh.enabled}
                onChange={(e) => setException(i, { date: e.target.value })} />
              <select aria-label={`例外类型${i + 1}`}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm disabled:opacity-50"
                value={ex.type} disabled={!wh.enabled}
                onChange={(e) => setException(i, {
                  type: e.target.value as "closed" | "open" })}>
                <option value="closed">停业</option>
                <option value="open">调休上班</option>
              </select>
              <input aria-label={`例外名称${i + 1}`} maxLength={30}
                className="min-w-[7rem] flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm disabled:opacity-50 sm:flex-none"
                placeholder="名称，如春节" value={ex.label} disabled={!wh.enabled}
                onChange={(e) => setException(i, { label: e.target.value })} />
              {ex.type === "open" && (<>
                <input type="time" aria-label={`调休开始时间${i + 1}`}
                  className="min-w-[7.25rem] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm disabled:opacity-50"
                  value={ex.start} disabled={!wh.enabled}
                  onChange={(e) => setException(i, { start: e.target.value })} />
                <span className="text-sm text-[var(--dim)]">至</span>
                <input type="time" aria-label={`调休结束时间${i + 1}`}
                  className="min-w-[7.25rem] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm disabled:opacity-50"
                  value={ex.end} disabled={!wh.enabled}
                  onChange={(e) => setException(i, { end: e.target.value })} />
                {ex.start > ex.end && (
                  <span className="text-xs font-medium text-[var(--dim)]">跨夜至次日 {ex.end}</span>
                )}
                {ex.start === ex.end && (
                  <span className="text-xs font-medium text-[var(--danger)]">开始与结束不能相同</span>
                )}
              </>)}
              {exceptions.some((o, j) => j !== i && o.date === ex.date && ex.date) && (
                <span className="text-xs font-medium text-[var(--danger)]">同一天只能一条例外</span>
              )}
              <button type="button" className={ghostCls} disabled={!wh.enabled}
                aria-label={`删除例外日期${ex.date}`}
                onClick={() => setWh({
                  exceptions: exceptions.filter((_, j) => j !== i) })}>删除</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* 设置页：坐席上下线记录（管理员） */
function PresenceRecords({ currentUser }: { currentUser: CurrentUser }) {
  const { locale } = useLocale();
  const [agent, setAgent] = useState("");
  /* v3.0.9：关键词搜索传参服务端——已移除/改名坐席不在下方
     按钮里，其上下线历史靠搜索定位。 */
  const [presenceSearch, setPresenceSearch] = useState("");
  const q = useQuery({
    queryKey: ["presenceEvents", agent, presenceSearch.trim()],
    queryFn: () => api.listPresenceEvents({ agentName: agent, search: presenceSearch.trim(), limit: 100 }),
    enabled: currentUser.role === "admin",
    refetchInterval: 30000,
  });
  if (currentUser.role !== "admin") {
    return <p className="text-sm text-[var(--dim)]">坐席上下线记录仅管理员可查看。</p>;
  }
  if (q.isLoading) return <SkeletonRows rows={3} label="正在加载上下线记录…" />;
  if (q.isError) return <ErrorState text="上下线记录加载失败，请检查网络后重试。" onRetry={() => void q.refetch()} />;
  const presenceLabel = { online: "在线", busy: "忙碌", offline: "离线", none: "无坐席" } as const;
  const sourceLabel: Record<string, string> = {
    login: "登录上线", manual: "手动切换", logout: "退出登录",
    forced: "管理员强制下线", settings: "设置页调整",
  };
  return (
    <div className="space-y-3">
      {(q.data?.summary.length ?? 0) === 0 && (
        <p className="text-sm text-[var(--dim)]">暂无坐席，添加坐席后这里会汇总每位坐席的今日在岗时长。</p>
      )}
      <div className="flex flex-wrap gap-2">
        {(q.data?.summary ?? []).map((s) => (
          <button key={s.agentName} aria-pressed={agent === s.agentName}
            className={`rounded-xl border px-3 py-2 text-left text-sm ${agent === s.agentName ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] bg-[var(--surface2)]"}`}
            onClick={() => setAgent(agent === s.agentName ? "" : s.agentName)}>
            <span className="flex items-center gap-1.5 font-medium">
              {s.agentName}
              <Pill tone={s.currentPresence === "online" ? "green" : s.currentPresence === "busy" ? "amber" : "gray"}>
                {presenceLabel[s.currentPresence]}
              </Pill>
            </span>
            <span className="mt-0.5 block text-xs text-[var(--dim)] num">
              今日在岗 {Math.floor(s.todayMinutes / 60)} 小时 {s.todayMinutes % 60} 分
              {s.lastChangeAt ? ` · 最近变化 ${fmtTime(s.lastChangeAt, locale)}` : " · 今日无记录"}
            </span>
          </button>
        ))}
      </div>
      <input type="search" maxLength={80} aria-label="搜索上下线记录" className={inputCls}
        placeholder="搜索坐席名 / 来源（login/manual/logout/forced/settings），含已移除坐席"
        value={presenceSearch} onChange={(e) => setPresenceSearch(e.target.value)} />
      {q.data?.truncated && (
        <p className="text-xs text-amber-600">当前筛选共 {q.data.total} 条上下线记录，仅显示最近 {q.data.limit} 条，更早记录可用上方搜索定位（今日在岗时长为全量统计）。</p>
      )}
      {(q.data?.items.length ?? 0) === 0
        ? <Empty text={(presenceSearch.trim() || agent) && (q.data?.grandTotal ?? 0) > 0 ? "没有符合条件的上下线记录，换个坐席或关键词试试。" : "暂无上下线记录。坐席登录、手动切换状态、退出或被强制下线时会自动记录。"} />
        : (
          <ul className="divide-y divide-[var(--border)]">
            {q.data?.items.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <span className="font-medium">{e.agentName}</span>
                <Pill tone={e.presence === "online" ? "green" : e.presence === "busy" ? "amber" : "gray"}>
                  {presenceLabel[e.presence]}
                </Pill>
                <span className="text-xs text-[var(--dim)]">{sourceLabel[e.source] ?? e.source}</span>
                <span className="ml-auto text-xs text-[var(--dim)] num">{fmtTime(e.createdAt, locale)}</span>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}

function ProfileEditor({ conv, canEdit, onSave }: { conv: Conv; canEdit: boolean; onSave: (tags: string, note: string) => void }) {
  const { t } = useLocale();
  const [tags, setTags] = useState(conv.tags);
  const [note, setNote] = useState(conv.note);
  return (
    <div className="space-y-3">
      <Field label={t.tagsLabel}>
        <input {...FIELDS.updateConversation.tags} aria-label={t.tagsAria} className={inputCls} value={tags} disabled={!canEdit} onChange={(e) => setTags(e.target.value)} placeholder={t.tagsPh} />
      </Field>
      <Field label={t.noteLabel}>
        <textarea {...FIELDS.updateConversation.note} aria-label={t.noteLabel} className={`${inputCls} resize-none`} rows={3} value={note} disabled={!canEdit} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {!canEdit && (
        <p className="text-xs text-[var(--dim)]">
          由 {conv.assignee} 接待，标签/备注只有接待客服或管理员可修改
        </p>
      )}
      <button className={btnCls} disabled={!canEdit} onClick={() => onSave(tags, note)}>{t.saveProfile}</button>
    </div>
  );
}

/* ---------------- 嵌入访客窗（/embed.js 的 iframe，/?juzhong-embed=1） ----------------
   客户站点一行 script 的聊天窗本体：全屏铺满 iframe（面板尺寸/圆角/移动端
   全屏由宿主层 embed.js 控制），只渲染访客聊天，不带登录会话（api.ts 已剥离）。
   未读/新消息预览/客服邀请经 postMessage 报给宿主层画角标与气泡；
   宿主命令（open/close/identify/presend/locale/routing…）反向进来。
   默认点开直聊（首次展开才建会话，预载不建，避免每页浏览都产生空会话）；
   data-form="1" 时先填姓名/联系方式表单再开聊（留资模式）。 */
type EmbedParams = {
  parentOrigin: string; source: string; title: string; form: boolean;
  name: string; memberId: string; contact: string; routing: string;
  color: string; presend: string; locale: string;
};
function embedParams(): EmbedParams {
  const q = new URLSearchParams(window.location.search);
  const color = q.get("color") || "";
  return {
    parentOrigin: q.get("parentOrigin") || "",
    source: (q.get("source") || "").slice(0, 500),
    title: (q.get("title") || "").slice(0, 200),
    form: q.get("form") === "1",
    name: (q.get("name") || "").slice(0, 40),
    memberId: (q.get("memberId") || "").slice(0, 80),
    contact: (q.get("contact") || "").slice(0, 80),
    routing: (q.get("routing") || "").slice(0, 30),
    color: /^#[0-9a-fA-F]{6}$/.test(color) ? color : "",
    presend: (q.get("presend") || "").slice(0, 500),
    locale: q.get("locale") || "",
  };
}
function EmbedVisitor() {
  const paramsRef = useRef<EmbedParams | null>(null);
  if (!paramsRef.current) paramsRef.current = embedParams();
  /* 访客窗语言（v2.8.0，8 种）：data-language 优先，其次访客上次
     选择/浏览器语言；工作台文案包仍中英（Thread 等共用组件回退）。 */
  const [visitorLocale, setVisitorLocale] = useState<VisitorLocale>(() =>
    paramsRef.current?.locale
      ? normalizeVisitorLocale(paramsRef.current.locale) : storedVisitorLocale());
  const applyLocale = (value: string) => {
    const next = normalizeVisitorLocale(value);
    saveVisitorLocale(next);
    setVisitorLocale(next);
  };
  useEffect(() => { document.documentElement.lang = visitorLocale; }, [visitorLocale]);
  const baseLocale: Locale = visitorLocale === "en" ? "en" : "zh-CN";
  return (
    <LocaleContext.Provider value={{ locale: baseLocale, t: STRINGS[baseLocale], setLocale: applyLocale }}>
      <EmbedVisitorInner params={paramsRef.current} applyLocale={applyLocale} visitorLocale={visitorLocale} />
    </LocaleContext.Provider>
  );
}
function EmbedVisitorInner({ params, applyLocale, visitorLocale }: {
  params: EmbedParams; applyLocale: (v: string) => void; visitorLocale: VisitorLocale;
}) {
  const { t } = useLocale();
  const vt = VISITOR_STRINGS[visitorLocale];
  const qc = useQueryClient();
  const invalidate = () => { void qc.invalidateQueries(); };
  const [toast, setToast] = useState<{ text: string; kind: ToastKind } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = (text: string) => {
    const kind = toastKindOf(text);
    setToast({ text, kind });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null),
      kind === "error" ? 5500 : kind === "warn" ? 4500 : 3000);
  };
  const configQ = useQuery({ queryKey: ["visitorConfig", visitorLocale],
    queryFn: () => api.getVisitorConfig({ locale: visitorLocale }) });
  const cfg = configQ.data;

  const inFrame = window.parent !== window;
  const [open, setOpen] = useState(!inFrame);
  const openRef = useRef(open);
  openRef.current = open;
  const postParent = (msg: Record<string, unknown>) => {
    if (!inFrame) return;
    window.parent.postMessage({ type: "juzhong-embed", ...msg }, params.parentOrigin || "*");
  };
  const postRef = useRef(postParent);
  postRef.current = postParent;

  const [convId, setConvId] = useState<number | null>(() => {
    const v = localStorage.getItem("visitor-conv");
    return v ? Number(v) : null;
  });
  const [name, setName] = useState(params.name);
  const [contact, setContact] = useState(params.contact);
  const [memberId, setMemberId] = useState(params.memberId);
  const [routing, setRouting] = useState(params.routing);
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>("网站");
  // 渠道级窗口配置（v2.8.2）：标题/主题色按所选渠道，未配回退全局
  const channelCfg = cfg?.channels.find((c) => c.name === channel);
  const color = params.color || channelCfg?.widgetColor
    || cfg?.embed.color || cfg?.widgetColor || "#2563eb";
  const brandName = channelCfg?.windowTitle || cfg?.brandName || "聚众客服";
  const [draft, setDraft] = useState(params.presend);
  const [scheme, setScheme] = useState("light");
  const [quickReplies, setQuickReplies] = useState<{ id: string; label: string; text?: string }[]>([]);
  const [composerActions, setComposerActions] = useState<{ id: string; label: string }[]>([]);
  const [picker, setPicker] = useState<{ type: string; items: string[] } | null>(null);
  const [showLeave, setShowLeave] = useState(false);
  const [leaveText, setLeaveText] = useState("");
  const [rated, setRated] = useState(false);
  const [rateScore, setRateScore] = useState(0);
  const [rateComment, setRateComment] = useState("");
  const [quote, setQuote] = useState<QuoteTarget | null>(null);
  const [callRequest, setCallRequest] = useState<CallRequest>(null);
  const visitorIdRef = useRef(storedVisitorId());
  const [pendingInvite, setPendingInvite] = useState<{ id: number; agentName: string } | null>(null);
  const [pendingCard, setPendingCard] = useState<{ card: MessageCard; text: string; seq: number } | null>(null);
  const pendingCardRef = useRef(pendingCard);
  pendingCardRef.current = pendingCard;
  const inviteSeenRef = useRef(0);

  const imageSender = useImageSender(convId, "visitor", showToast, invalidate);
  const transfersQ = useQuery({
    queryKey: ["chatTransfers", convId], enabled: convId != null,
    queryFn: () => api.listChatTransfers({
      conversationId: convId ?? 0, visitorToken: storedVisitorToken(convId ?? 0),
    }),
    refetchInterval: 3000, refetchIntervalInBackground: true,
  });
  const claimTransfer = useMutation({
    mutationFn: (id: number) => api.claimChatTransfer({
      transferId: id, claimerRole: "visitor", visitorToken: storedVisitorToken(convId ?? 0),
    }),
    onSuccess: () => { showToast("已领取，等待打款到账"); invalidate(); },
    onError: (e) => showToast(e instanceof Error && e.message ? e.message : "领取失败，请重试"),
  });
  const returnTransfer = useMutation({
    mutationFn: (id: number) => api.returnChatTransfer({
      transferId: id, role: "visitor", visitorToken: storedVisitorToken(convId ?? 0),
    }),
    onSuccess: () => { showToast("已退回"); invalidate(); },
    onError: (e) => showToast(e instanceof Error && e.message ? e.message : "退回失败，请重试"),
  });
  const pageVisible = usePageVisible();
  const detailQ = useQuery({
    queryKey: ["conversation", convId], enabled: convId != null,
    queryFn: () => getConversationSync(convId ?? 0, storedVisitorToken(convId ?? 0)),
    refetchInterval: messagePollInterval(pageVisible, open),
    refetchIntervalInBackground: true,
  });
  useRefetchOnVisible(pageVisible && open && convId != null,
    () => { if (!detailQ.isFetching) void detailQ.refetch(); });
  const conv = detailQ.data?.conversation ?? null;
  const messages = detailQ.data?.messages ?? [];
  /* v4.1.3：访客打草稿时上报「正在输入」给客服（凭本对话令牌，
     只报布尔不传内容）；已结束会话不报。 */
  useTypingReport(convId, draft,
    Boolean(conv && conv.status !== "closed"),
    convId != null ? storedVisitorToken(convId) : "");
  /* v4.1.9：访客窗打开且在前台时凭本对话令牌上报已读。 */
  useMarkConversationRead(convId,
    messages[messages.length - 1]?.id ?? 0,
    Boolean(pageVisible && open && conv && !conv.isDemo),
    convId != null ? storedVisitorToken(convId) : "");
  /* v4.0.8：已评价会话被重新开启进入新一轮接待时，本地「已评价」
     标记随状态离开已结束一并复位——此前 rated 只在新建对话时清，
     同一页面重开再结束时服务端已清旧评价、评价入口却被本地标记
     挡住不显示，访客第二次接待还是评不了。 */
  useEffect(() => {
    if (conv && conv.status !== "closed") {
      setRated(false); setRateScore(0); setRateComment("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conv?.status]);
  useEffect(() => {
    if (convId != null && detailQ.isSuccess && detailQ.data.conversation == null) {
      setConvId(null); localStorage.removeItem("visitor-conv"); clearVisitorToken();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailQ.isSuccess, convId]);
  useEffect(() => {
    if (convId == null) return;
    const stored = storedVisitorToken(convId);
    if (stored && !detailQ.isError) return;
    let cancelled = false;
    void api.getVisitorToken({ conversationId: convId, visitorToken: stored })
      .then((r) => {
        if (!cancelled && r.visitorToken) { saveVisitorToken(convId, r.visitorToken); invalidate(); }
      }).catch(() => { /* 凭证丢失静默，发送时明确提示 */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convId, detailQ.isError]);

  /* 未读角标：打开状态下新消息即已读；关闭时累计非访客新消息上报宿主层。
     已读游标落 localStorage，访客离站期间客服回复、回站即见角标；
     首次见到某会话以当前最后一条为基线（欢迎语不算未读）。 */
  const lastSeenRef = useRef<number | null>(null);
  useEffect(() => { lastSeenRef.current = null; }, [convId]);
  useEffect(() => {
    if (convId == null || messages.length === 0) return;
    const lastId = messages[messages.length - 1]?.id ?? 0;
    if (lastSeenRef.current == null) {
      const saved = Number(localStorage.getItem(`juzhong-embed-seen-${convId}`));
      lastSeenRef.current = Number.isInteger(saved) && saved > 0 ? saved : lastId;
      if (!(saved > 0)) {
        try { localStorage.setItem(`juzhong-embed-seen-${convId}`, String(lastId)); } catch { /* 忽略 */ }
      }
    }
    if (open) {
      if (lastId > (lastSeenRef.current ?? 0)) {
        lastSeenRef.current = lastId;
        try { localStorage.setItem(`juzhong-embed-seen-${convId}`, String(lastId)); } catch { /* 忽略 */ }
      }
      postRef.current({ event: "unread", count: 0 });
      return;
    }
    const unseen = messages.filter((m) => m.id > (lastSeenRef.current ?? 0) && m.sender !== "visitor");
    if (unseen.length > 0) {
      const last = unseen[unseen.length - 1];
      postRef.current({
        event: "unread", count: unseen.length, title: brandName,
        preview: last?.kind === "image" ? "[图片]" : (last?.body ?? "").slice(0, 80),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, open, convId]);
  const lastMsgId = useRef(0);
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (last && last.id !== lastMsgId.current) {
      if (lastMsgId.current !== 0 && last.sender !== "visitor") {
        postRef.current({ event: "message:incoming", detail: last.body.slice(0, 40) });
      }
      lastMsgId.current = last.id;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length]);
  const prevAssignee = useRef("");
  useEffect(() => {
    const a = conv?.assignee ?? "";
    if (a && a !== prevAssignee.current) {
      postRef.current({ event: "assignee:change", detail: a });
      postRef.current({ event: "header:change", detail: a });
    }
    prevAssignee.current = a;
  }, [conv?.assignee]);

  const workHoursQ = useQuery({
    queryKey: ["workHoursStatus", visitorLocale],
    queryFn: () => api.getWorkHoursStatus({ locale: visitorLocale }),
    refetchInterval: 60000,
  });
  const wh = workHoursQ.data?.workHours;
  const offHours = Boolean(wh?.enabled && !wh.inHours);
  const offHoursBanner = offHours && wh ? (
    <div role="status" className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm leading-relaxed text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
      <p className="font-semibold">{vt.offHoursTitle}</p>
      <p>{wh.message}</p>
      {visitorLocale === "zh-CN" && (
        <p className="text-xs opacity-80">
          {wh.todayLabel}{wh.nextOpenLabel ? ` · 下次工作时间 ${wh.nextOpenLabel}` : ""}
          {wh.scheduleLabel ? ` · 工作时间：${wh.scheduleLabel}` : ""}
        </p>
      )}
      <p className="text-xs opacity-80">{vt.offHoursHint}</p>
    </div>
  ) : null;

  const start = useMutation({
    mutationFn: () => api.visitorStart({
      visitorName: name.trim() || vt.defaultVisitorName, contact, channel,
      sourcePage: params.source || params.title || "网站嵌入",
      routingGroup: routing, memberId: memberId.trim(), locale: visitorLocale,
      monitorVisitorId: visitorIdRef.current,
      monitorHeartbeatToken: storedHeartbeatToken(),
      ...(pendingCardRef.current
        ? { card: pendingCardRef.current.card, contextNote: pendingCardRef.current.text } : {}),
    }),
    onSuccess: (r) => {
      setConvId(r.id); localStorage.setItem("visitor-conv", String(r.id));
      if (r.visitorToken) saveVisitorToken(r.id, r.visitorToken);
      postRef.current({ event: "conversation:start", detail: String(r.id) });
      postRef.current({ event: "session:started", detail: String(r.id) });
      /* v3.5.2：开场卡片/说明非工作时间已转工单，明示工单号
         （与已有会话留言转工单提示同口径，不让访客以为没人理） */
      if (r.offHours && r.ticketId) showToast(`留言已收到，已生成工单 #${r.ticketId}，工作时间尽快处理`);
      setPendingCard(null);
      invalidate();
    },
    onError: (e) => showToast(e instanceof Error && e.message ? e.message : vt.startFail),
  });
  const startRef = useRef(start);
  startRef.current = start;
  const autoStartedRef = useRef(false);
  /* 点开直聊：首次展开且无存量会话时自动建会话（表单模式除外）。
     预载阶段 open=false，不建会话；渠道全关时不建、界面明示。 */
  useEffect(() => {
    if (!open || params.form || convId != null || !cfg || autoStartedRef.current) return;
    if (cfg.channels.every((c) => !c.enabled)) return;
    autoStartedRef.current = true;
    const enabled = cfg.channels.find((c) => c.enabled)?.name;
    if (enabled) setChannel(enabled);
    startRef.current.mutate();
  }, [open, params.form, convId, cfg]);

  const send = useMutation({
    mutationFn: (v: { body: string; clientMessageId: string; card?: MessageCard }) => api.visitorSend({
      conversationId: convId ?? 0, body: v.body, quotedMessageId: quote?.id ?? 0,
      visitorToken: storedVisitorToken(convId ?? 0),
      clientMessageId: v.clientMessageId,
      ...(v.card ? { card: v.card } : {}),
    }),
    onSuccess: (r, v) => { const body = v.body;
      postRef.current({ event: "message", detail: body.slice(0, 40) });
      setQuote(null); invalidate();
      if (r.offHours && r.ticketId) showToast(`留言已收到，已生成工单 #${r.ticketId}，工作时间尽快处理`);
    },
    onError: (e) => showToast(e instanceof Error && e.message ? e.message : vt.sendFail),
  });
  const recall = useMutation({
    mutationFn: (messageId: number) => api.recallMessage({
      messageId, conversationId: convId ?? 0, visitorToken: storedVisitorToken(convId ?? 0),
    }),
    onSuccess: () => { showToast("消息已撤回"); invalidate(); },
    onError: (e) => showToast(e instanceof Error && e.message ? e.message : "撤回失败，请重试"),
  });
  const doSend = (text: string) => {
    /* v3.5.3 快捷按钮防连点：发送按钮有 isPending 守卫，快捷
       按钮/回车此前绕过——AI 回复未回时连点快捷问题，每次
       新幂等键把同一句发多遍、AI 答多遍、未读叠加。doSend
       统一守卫，三入口同口径。 */
    if (send.isPending) return;
    if (!text.trim()) { showToast(vt.enterMsg); return; }
    if (convId == null) return;
    setDraft("");
    send.mutate({ body: text.trim(), clientMessageId: newClientMessageId() });
  };
  /* 宿主带上下文（v2.8.5）：已有会话直接发卡片，未建会话随
     visitorStart 带入；sendCard 还会打开聊天窗（宿主层处理）。 */
  const pendingCardSeqRef = useRef(0);
  useEffect(() => {
    if (!pendingCard || convId == null || pendingCard.seq === pendingCardSeqRef.current) return;
    pendingCardSeqRef.current = pendingCard.seq;
    send.mutate({ body: pendingCard.text, card: pendingCard.card, clientMessageId: newClientMessageId() });
    setPendingCard(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingCard, convId]);
  const endConv = useMutation({
    mutationFn: () => api.updateConversation({
      id: convId ?? 0, status: "closed", visitorToken: storedVisitorToken(convId ?? 0),
    }),
    onSuccess: () => { postRef.current({ event: "conversation:end", detail: "" }); invalidate(); },
    onError: (e) => showToast(e instanceof Error && e.message ? e.message : vt.opFail),
  });
  const rate = useMutation({
    mutationFn: () => api.updateConversation({
      id: convId ?? 0, satisfaction: rateScore, satisfactionComment: rateComment.trim(),
      visitorToken: storedVisitorToken(convId ?? 0),
    }),
    onSuccess: () => {
      setRated(true); postRef.current({ event: "rating:submitted", detail: "" });
      showToast(vt.thanksRate); invalidate();
    },
    onError: (e) => showToast(e instanceof Error && e.message ? e.message : vt.opFail),
  });
  const leaveKeyRef = useRef<RequestKeySlot>(null);
  const leave = useMutation({
    mutationFn: () => api.saveTicket({
      title: vt.leaveTitle(name.trim() || vt.defaultVisitorName), description: leaveText, contact,
      priority: "普通", status: "待处理", conversationId: convId,
      visitorToken: storedVisitorToken(convId ?? 0),
      clientRequestId: requestKeyFor(leaveKeyRef,
        `leave:${convId}|${leaveText}|${contact}`),
    }),
    onSuccess: () => {
      leaveKeyRef.current = null;
      setShowLeave(false); setLeaveText("");
      postRef.current({ event: "form:submitted", detail: "留言表单" });
      showToast(vt.leaveSubmitted); invalidate();
    },
    onError: () => showToast(vt.leaveFail),
  });
  const respondInvite = useMutation({
    mutationFn: (response: "accepted" | "declined" | "ignored") =>
      api.respondInvite({ inviteId: pendingInvite?.id ?? 0, visitorId: visitorIdRef.current, heartbeatToken: storedHeartbeatToken(), response, locale: visitorLocale }),
    onSuccess: (r, response) => {
      if (response === "accepted" && r.conversationId) {
        /* v3.8.3：接受邀请新建会话时服务端签发 visitorToken，
           必须与 visitorStart 同口径先保存再切会话——此前两处
           访客端都丢弃该令牌，读会话/发消息/续期全因无凭证
           401，接受邀请即进入死会话。复用已有会话时服务端
           回 null，保留本地原令牌不覆盖。 */
        if (r.visitorToken) saveVisitorToken(r.conversationId, r.visitorToken);
        setConvId(r.conversationId);
        localStorage.setItem("visitor-conv", String(r.conversationId));
        setPendingInvite(null);
        postRef.current({ event: "open" });
        setOpen(true);
        postRef.current({ event: "conversation:start", detail: String(r.conversationId) });
        showToast(vt.inviteAccepted); invalidate();
      } else if (response === "declined") { setPendingInvite(null); showToast(vt.inviteDeclined); }
      else { setPendingInvite(null); showToast(vt.inviteIgnored); }
    },
    onError: () => { setPendingInvite(null); showToast(vt.inviteFail); },
  });

  /* 实时访客心跳：上报宿主页面（source/title 由 embed.js 传入），
     客服主动邀请经心跳返回；关闭状态收到邀请上报宿主层弹气泡。 */
  const heartbeatRef = useRef<() => void>(() => {});
  useEffect(() => {
    const sendBeat = async () => {
      try {
        const { device, browser } = detectVisitorDevice();
        const r = await api.visitorHeartbeat({
          visitorId: visitorIdRef.current,
          heartbeatToken: storedHeartbeatToken(),
          visitorName: name,
          url: params.source || window.location.href,
          title: params.title || document.title,
          referrer: document.referrer, device, browser,
        });
        saveHeartbeatToken(r.heartbeatToken);
        if (r.pendingInvite) {
          setPendingInvite(r.pendingInvite);
          if (inviteSeenRef.current !== r.pendingInvite.id) {
            inviteSeenRef.current = r.pendingInvite.id;
            if (!openRef.current) {
              postRef.current({ event: "invite", agentName: r.pendingInvite.agentName });
            }
          }
        } else { setPendingInvite(null); inviteSeenRef.current = 0; }
      } catch (e) {
        // 心跳令牌失效：换新访客标识，下次心跳重新签发，不打扰访客
        if (e instanceof Error && e.message.includes("心跳凭证")) {
          visitorIdRef.current = resetVisitorIdentity();
        }
      }
    };
    heartbeatRef.current = () => { void sendBeat(); };
    void sendBeat();
    const timer = setInterval(() => { void sendBeat(); }, 12000);
    const onVisible = () => { if (document.visibilityState === "visible") void sendBeat(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  /* 宿主命令：只认父窗口、且 origin 与 embed.js 传入的宿主 origin 一致 */
  useEffect(() => {
    postRef.current({ event: "ready" });
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent) return;
      if (params.parentOrigin && e.origin !== params.parentOrigin) return;
      const d = (e.data ?? {}) as Record<string, any>;
      if (d.type !== "juzhong-embed-host") return;
      switch (d.event) {
        case "open": setOpen(true); break;
        case "close": setOpen(false); break;
        case "identify":
          if (d.name) setName(String(d.name).slice(0, 40));
          if (d.id) setMemberId(String(d.id).slice(0, 80));
          break;
        case "reset":
          setConvId(null); localStorage.removeItem("visitor-conv"); clearVisitorToken();
          setName(""); setMemberId(""); setContact(""); setDraft(""); setRated(false); setPendingCard(null);
          autoStartedRef.current = false;
          postRef.current({ event: "unread", count: 0 });
          break;
        case "presend": setDraft(String(d.text || "").slice(0, 500)); break;
        case "locale": applyLocale(String(d.locale || "")); break;
        case "scheme": setScheme(String(d.scheme || "light")); break;
        case "routing": setRouting(String(d.routing || "").slice(0, 30)); break;
        case "quick-reply":
          if (d.reply?.id && d.reply?.label) {
            setQuickReplies((prev) => [...prev.filter((x) => x.id !== d.reply.id), d.reply]);
          }
          break;
        case "composer-action":
          if (d.action?.id && d.action?.label) {
            setComposerActions((prev) => [...prev.filter((x) => x.id !== d.action.id), d.action]);
          }
          break;
        case "picker-data":
          setPicker({ type: String(d.pickerType || ""), items: Array.isArray(d.items) ? d.items.map(String) : [] });
          break;
        case "picker-open": break;
        case "context":
        case "send-card":
          if (d.card && (d.card.type === "product" || d.card.type === "order")) {
            setPendingCard((prev) => ({
              card: d.card as MessageCard,
              text: String(d.text || "").slice(0, 500),
              seq: (prev?.seq ?? 0) + 1,
            }));
            if (d.event === "send-card") setOpen(true);
          }
          break;
        case "heartbeat-now": heartbeatRef.current(); break;
        default: break;
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dark = scheme === "dark";
  const chatKb = useKeyboardInset();
  const noChannel = Boolean(cfg && cfg.channels.every((c) => !c.enabled));
  return (
    <div ref={chatKb.ref} role="dialog" aria-label={vt.chatWindowAria}
      style={chatKb.inset ? { paddingBottom: chatKb.inset } : undefined}
      className={`flex h-[100dvh] w-full flex-col overflow-hidden ${dark ? "bg-[#1c2436] text-white" : "bg-white text-[#1a2233]"}`}>
      <div className="flex shrink-0 items-center gap-2.5 px-4 py-3 text-white max-md:pt-safe-offset-3" style={{ background: color, color: onColor(color) }}>
        <img src={mascotMainImg} alt="小聚" width={34} height={34} className="h-[34px] w-[34px] shrink-0 rounded-full object-cover" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{brandName}</p>
          <p className="text-xs opacity-85">
            {conv?.typingAgent ? vt.agentTyping(conv.typingAgent)
              : conv?.status === "waiting" ? visitorQueueLabel(vt, conv.queueAhead)
              : conv?.status === "active" ? vt.agentHandling(conv.assignee || vt.agentFallback)
              : conv?.status === "closed" ? vt.convEnded
              : vt.aiOnlineNamed(cfg?.aiName ?? "AI 客服")}
          </p>
        </div>
        <VisitorLanguageSelect locale={visitorLocale} dark
          onChange={(loc) => applyLocale(loc)} />
        {convId != null && conv?.status !== "closed" && (
          <>
            <button aria-label={vt.voiceCall} title={vt.voiceCall} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/20"
              onClick={() => setCallRequest({ type: "voice", nonce: Date.now() })}>
              <Icon name="phone" size={17} />
            </button>
            <button aria-label={vt.videoCall} title={vt.videoCall} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/20"
              onClick={() => setCallRequest({ type: "video", nonce: Date.now() })}>
              <Icon name="video" size={17} />
            </button>
          </>
        )}
        <button aria-label={vt.closeChat} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg leading-none hover:bg-white/20"
          onClick={() => { setOpen(false); postRef.current({ event: "close" }); }}>×</button>
      </div>

      <LinkedTicketBanner vt={vt} tickets={conv?.linkedTickets} dark={dark} />
      {configQ.isError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm opacity-70">{vt.loadFail}</p>
          <button className={btnCls} style={{ background: color, color: onColor(color) }} onClick={() => void configQ.refetch()}>{vt.reload}</button>
        </div>
      ) : !cfg ? (
        <p className="flex flex-1 items-center justify-center text-sm opacity-60">{vt.loading}</p>
      ) : convId == null ? (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {offHoursBanner}
          <p className="text-sm leading-relaxed">{cfg.welcome}</p>
          {params.form ? (
            <>
              <Field label={vt.yourName}>
                <input aria-label={vt.yourName} className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder={vt.yourNamePh} />
              </Field>
              <Field label={vt.contactLabel}>
                <input aria-label={vt.contactLabel} className={inputCls} value={contact} onChange={(e) => setContact(e.target.value)} placeholder={vt.contactPh} />
              </Field>
              <Field label={vt.memberIdLabel}>
                <input aria-label={vt.memberIdLabel} className={inputCls} value={memberId} onChange={(e) => setMemberId(e.target.value)} placeholder={vt.memberIdPh} />
              </Field>
              <Field label={vt.channelLabel}>
                <select aria-label={vt.channelLabel} className={inputCls}
                  value={cfg.channels.some((c) => c.enabled && c.name === channel) ? channel : (cfg.channels.find((c) => c.enabled)?.name ?? channel)}
                  onChange={(e) => setChannel(e.target.value as (typeof CHANNELS)[number])}>
                  {cfg.channels.filter((c) => c.enabled).map((c) => <option key={c.name} value={c.name}>{vt.channels[c.name] ?? c.name}</option>)}
                </select>
              </Field>
              {noChannel && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">{vt.noChannel}</p>
              )}
              <button className={`${btnCls} w-full`} style={{ background: color, color: onColor(color) }}
                disabled={start.isPending || noChannel}
                onClick={() => {
                  const enabled = cfg.channels.find((c) => c.enabled)?.name;
                  if (enabled) setChannel(enabled);
                  start.mutate();
                }}>
                {start.isPending ? vt.connecting : vt.startChat}
              </button>
              <button className={`${ghostCls} w-full`} onClick={() => setShowLeave(!showLeave)}>{vt.leaveUs}</button>
            </>
          ) : (
            <p role="status" className="text-sm opacity-60">
              {noChannel ? vt.noChannel : start.isError ? vt.startFail : vt.connecting}
            </p>
          )}
          {!params.form && start.isError && !noChannel && (
            <button className={`${btnCls} w-full`} style={{ background: color, color: onColor(color) }}
              onClick={() => { autoStartedRef.current = false; start.mutate(); }}>{vt.reload}</button>
          )}
        </div>
      ) : (
        <>
          {offHoursBanner && <div className="shrink-0 px-3 pt-3">{offHoursBanner}</div>}
          <Thread messages={messages} agentLabel={conv?.assignee || vt.agentFallback} visitorName={conv?.visitorName ?? name}
            threadKey={convId} toast={showToast} perspective="visitor"
            transfers={transfersQ.data?.items ?? []}
            transferBusy={claimTransfer.isPending || returnTransfer.isPending}
            onClaimTransfer={(id) => claimTransfer.mutate(id)}
            onReturnTransfer={(id) => returnTransfer.mutate(id)}
            pendingImages={imageSender.pending} pendingFiles={imageSender.pendingFiles}
            onQuote={(q) => setQuote(q)}
            onRecall={(id) => recall.mutate(id)}
            onTranslate={(messageId) => api.translateMessage({
              conversationId: convId, messageId, targetLocale: visitorLocale,
              visitorToken: storedVisitorToken(convId),
            })}
            translateLabels={{ translate: vt.translate, showOriginal: vt.showOriginal,
              translating: vt.translating, disabledMsg: vt.translateDisabledMsg,
              notConfiguredMsg: vt.translateNotConfiguredMsg, failedMsg: vt.translateFailedMsg }}
            onAiFeedback={async (messageId, feedback) => {
              const r = await api.submitAiFeedback({
                conversationId: convId, messageId, feedback,
                visitorToken: storedVisitorToken(convId),
              });
              invalidate();
              return r;
            }}
            aiFeedbackLabels={{ helpful: vt.aiHelpful, unhelpful: vt.aiUnhelpful,
              thanks: vt.aiFeedbackThanks, transferred: vt.aiFeedbackTransferred,
              recorded: vt.aiFeedbackRecorded, fail: vt.aiFeedbackFail }}
            fileLabels={{ download: vt.fileDownload, unavailable: vt.fileUnavailable }}
            readReceipt={{ peerReadMessageId: conv?.agentReadMessageId ?? 0,
              label: vt.readReceipt }} />
          <div className={`shrink-0 border-t p-3 pb-safe-offset-3 ${dark ? "border-white/10" : "border-gray-100"}`}>
            {send.isPending && <p role="status" className="mb-2 text-xs opacity-70">{vt.aiReplying(cfg.aiName)}</p>}
            <ComposerTools conversationId={convId} role="visitor" peerName={conv?.status === "active" && conv.assignee ? conv.assignee : vt.agentFallback}
              payDisabled={conv?.status === "closed"}
              payHint={conv && conv.status !== "active" && conv.status !== "closed" ? "当前无人接待，发送后将转人工客服确认处理；非工作时间将自动生成工单。" : ""}
              toast={showToast} invalidate={invalidate} imageSender={imageSender}
              onCall={(type) => setCallRequest({ type, nonce: Date.now() })} />
            <div className="scrollx-hide mb-2 flex flex-nowrap gap-1.5 overflow-x-auto pb-0.5">
              {[...cfg.quickButtons, ...quickReplies.map((q) => q.label)].map((q, i) => (
                <button key={`${q}-${i}`} className="shrink-0 rounded-full border px-2.5 py-1 text-xs disabled:opacity-50" style={{ borderColor: color, color: readableChip(color, dark) }}
                  disabled={send.isPending}
                  onClick={() => doSend(quickReplies.find((x) => x.label === q)?.text ?? q)}>{q}</button>
              ))}
              {composerActions.map((a) => (
                <button key={a.id} className="shrink-0 rounded-full bg-[var(--surface2)] px-2.5 py-1 text-xs text-[var(--dim)]"
                  onClick={() => showToast(t.customAction(a.label))}>{a.label}</button>
              ))}
              {picker?.items.map((item) => (
                <button key={item} className="shrink-0 rounded-full bg-[var(--surface2)] px-2.5 py-1 text-xs text-[var(--dim)]"
                  aria-label={t.pickerAria(picker.type, item)}
                  onClick={() => setDraft(item)}>{picker.type}：{item}</button>
              ))}
            </div>
            {conv?.status === "closed" && !rated && conv.satisfaction == null && (
              <div className="mb-2 space-y-2 rounded-xl bg-[var(--surface2)] p-3">
                <div className="flex items-center gap-1 text-sm" role="radiogroup" aria-label={vt.rateLabel}>
                  <span className="mr-1 text-xs opacity-70">{vt.rateLabel}</span>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} role="radio" aria-checked={rateScore === n} aria-label={vt.rateAria(n)}
                      className={`flex h-9 w-9 items-center justify-center text-xl ${n <= rateScore ? "text-amber-600 dark:text-amber-400" : "text-[var(--dim)]/40"}`}
                      onClick={() => setRateScore(n)}>★</button>
                  ))}
                  {rateScore > 0 && <span className="ml-1 text-xs text-[var(--dim)] num">{rateScore}/5</span>}
                </div>
                <input aria-label={vt.rateCommentPh} className={inputCls} maxLength={300}
                  placeholder={vt.rateCommentPh}
                  value={rateComment} onChange={(e) => setRateComment(e.target.value)} />
                <button className={`${btnCls} w-full`} style={{ background: color, color: onColor(color) }}
                  disabled={rateScore === 0 || rate.isPending} onClick={() => rate.mutate()}>
                  {rate.isPending ? vt.submitting : vt.submitRate}
                </button>
                <p className="text-[11px] opacity-60">本次接待结束后可评价一次；若之后继续留言重新开启对话，旧评价会清除，再次结束时可重新评价。1–2 分低分评价会自动生成跟进工单并通知客服回访处理。</p>
              </div>
            )}
            {quote && <QuoteBar quote={quote} onCancel={() => setQuote(null)} />}
            <div className="flex items-end gap-2">
              <textarea aria-label={vt.inputMsgAria} rows={2}
                className={`${inputCls} max-h-24 flex-1 resize-none ${dark ? "!bg-[#27334d] !text-white" : ""}`}
                value={draft} placeholder={send.isPending ? vt.aiReplyingPh : vt.inputMsgPh}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.shiftKey) { e.preventDefault(); doSend(draft); } }} />
              <button className={btnCls} style={{ background: color, color: onColor(color) }}
                disabled={!draft.trim() || send.isPending} onClick={() => doSend(draft)}>{vt.send}</button>
            </div>
            <div className="mt-2 flex gap-3 text-xs opacity-70">
              <button onClick={() => setShowLeave(!showLeave)}>{vt.leave}</button>
              {conv?.status !== "closed" && <button onClick={() => endConv.mutate()}>{vt.endConv}</button>}
              <button onClick={() => {
                setConvId(null); localStorage.removeItem("visitor-conv"); clearVisitorToken();
                setRated(false); setDraft(""); autoStartedRef.current = false;
              }}>{vt.newConv}</button>
              <button onClick={() => showToast(
                !cfg.translation.enabled ? vt.translateDisabledMsg
                : !cfg.translation.configured ? vt.translateNotConfiguredMsg
                : vt.translate)}>{
                !cfg.translation.enabled ? vt.translateOff
                : !cfg.translation.configured ? vt.translateNotConfigured : vt.translate}</button>
            </div>
          </div>
        </>
      )}
      {showLeave && cfg && (
        <div className={`shrink-0 space-y-2 border-t p-3 ${dark ? "border-white/10" : "border-gray-100"}`}>
          <textarea aria-label={vt.leave} className={`${inputCls} resize-none`} rows={3} value={leaveText}
            placeholder={vt.leavePh} onChange={(e) => setLeaveText(e.target.value)} />
          <button className={`${btnCls} w-full`} style={{ background: color, color: onColor(color) }}
            disabled={!leaveText.trim() || leave.isPending} onClick={() => leave.mutate()}>{vt.submitLeave}</button>
        </div>
      )}
      {pendingInvite && open && (
        <div role="alertdialog" aria-label={vt.inviteTitle}
          className="absolute inset-x-3 bottom-24 z-10 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--text)] shadow-2xl">
          <div className="flex items-start gap-3">
            <img src={mascotMainImg} alt="小聚" width={40} height={40} className="h-10 w-10 shrink-0 rounded-full object-cover" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{vt.inviteTitle}</p>
              <p className="mt-0.5 text-sm leading-relaxed text-[var(--dim)]">{vt.inviteBody(pendingInvite.agentName)}</p>
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            <button className={`${btnCls} flex-1`} style={{ background: color, color: onColor(color) }} disabled={respondInvite.isPending}
              onClick={() => respondInvite.mutate("accepted")}>{vt.inviteAccept}</button>
            <button className={`${ghostCls} flex-1`} disabled={respondInvite.isPending}
              onClick={() => respondInvite.mutate("declined")}>{vt.inviteDecline}</button>
            <button className={`${ghostCls} flex-1`} disabled={respondInvite.isPending}
              onClick={() => respondInvite.mutate("ignored")}>{vt.inviteIgnore}</button>
          </div>
        </div>
      )}
      {toast && (
        <div role={toast.kind === "error" ? "alert" : "status"} className="absolute inset-x-0 bottom-24 z-20 flex justify-center px-4">
          <p className={`rounded-full border-l-4 bg-[#101a2e]/92 px-4 py-2 text-sm text-white shadow-xl ${
            toast.kind === "error" ? "border-red-400" : toast.kind === "warn" ? "border-amber-400"
            : toast.kind === "success" ? "border-emerald-400" : "border-sky-400"}`}>{toast.text}</p>
        </div>
      )}
      <CallManager conversationId={convId} role="visitor" peerName={conv?.assignee || vt.agentFallback}
        toast={showToast} invalidate={invalidate} request={callRequest} />
    </div>
  );
}

/* ---------------- 访客端（模拟官网 + 聊天窗口 + SDK） ---------------- */
function Visitor({ settings, sdk, setSdk, emit, toast, invalidate }: {
  settings: Settings; sdk: SdkState;
  setSdk: (fn: (s: SdkState) => SdkState) => void;
  emit: (name: string, detail?: string) => void;
  toast: (t: string) => void; invalidate: () => void;
}) {
  const { t } = useLocale();
  /* 访客窗语言（v2.8.0）：与 SDK setLocale 同步，聊天窗内可切换；
     模拟官网/事件日志等预览外壳仍随工作台中英。 */
  const visitorLocale = normalizeVisitorLocale(sdk.locale);
  const vt = VISITOR_STRINGS[visitorLocale];
  const [convId, setConvId] = useState<number | null>(() => {
    const v = localStorage.getItem("visitor-conv");
    return v ? Number(v) : null;
  });
  const [name, setName] = useState(sdk.visitorName);
  const [contact, setContact] = useState("");
  const [memberId, setMemberId] = useState("");
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>("网站");
  const [draft, setDraft] = useState("");
  const [showLeave, setShowLeave] = useState(false);
  const [leaveText, setLeaveText] = useState("");
  const [rated, setRated] = useState(false);
  const [rateScore, setRateScore] = useState(0);
  const [rateComment, setRateComment] = useState("");
  const [quote, setQuote] = useState<QuoteTarget | null>(null);
  const [callRequest, setCallRequest] = useState<CallRequest>(null);
  const imageSender = useImageSender(convId, "visitor", toast, invalidate);
  const transfersQ = useQuery({
    queryKey: ["chatTransfers", convId], enabled: convId != null,
    queryFn: () => api.listChatTransfers({
      conversationId: convId ?? 0,
      visitorToken: storedVisitorToken(convId ?? 0),
    }),
    refetchInterval: 3000, refetchIntervalInBackground: true,
  });
  const claimTransfer = useMutation({
    mutationFn: (id: number) => api.claimChatTransfer({
      transferId: id, claimerRole: "visitor",
      visitorToken: storedVisitorToken(convId ?? 0),
    }),
    onSuccess: () => { toast("已领取，等待打款到账"); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "领取失败，请重试"),
  });
  const returnTransfer = useMutation({
    mutationFn: (id: number) => api.returnChatTransfer({
      transferId: id, role: "visitor",
      visitorToken: storedVisitorToken(convId ?? 0),
    }),
    onSuccess: () => { toast("已退回"); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "退回失败，请重试"),
  });
  const chatKb = useKeyboardInset();
  // 聊天窗打开且页面在前台时 3 秒轮询；聊天窗关闭或页面在后台时放宽到
  // 12 秒（仍轮询，未读提醒逻辑不变），切回可见立即拉取
  const pageVisible = usePageVisible();
  const detailVisible = pageVisible && sdk.open && convId != null;
  const detailQ = useQuery({
    queryKey: ["conversation", convId], enabled: convId != null,
    queryFn: () => getConversationSync(convId ?? 0, storedVisitorToken(convId ?? 0)),
    refetchInterval: messagePollInterval(pageVisible, sdk.open),
    refetchIntervalInBackground: true,
  });
  useRefetchOnVisible(detailVisible, () => { if (!detailQ.isFetching) void detailQ.refetch(); });
  /* 实时访客监控心跳（v1.7.0 Track 4）：访客端 SDK 每 12 秒上报一次当前
     页面、停留与来源；本页就是接入了客服代码的模拟官网，打开即被监控页
     看到。心跳失败不打扰访客，下次重试；返回待回应邀请时弹出邀请卡片。 */
  const visitorIdRef = useRef(storedVisitorId());
  const [pendingInvite, setPendingInvite] = useState<{ id: number; agentName: string } | null>(null);
  const inviteSeenRef = useRef(0);
  const respondInvite = useMutation({
    mutationFn: (response: "accepted" | "declined" | "ignored") =>
      api.respondInvite({ inviteId: pendingInvite?.id ?? 0, visitorId: visitorIdRef.current, heartbeatToken: storedHeartbeatToken(), response, locale: visitorLocale }),
    onSuccess: (r, response) => {
      if (response === "accepted" && r.conversationId) {
        /* v3.8.3：同嵌入窗——接受邀请新建会话的 visitorToken
           必须保存，复用已有会话回 null 时保留本地原令牌。 */
        if (r.visitorToken) saveVisitorToken(r.conversationId, r.visitorToken);
        setConvId(r.conversationId);
        localStorage.setItem("visitor-conv", String(r.conversationId));
        setPendingInvite(null);
        window.juzhong?.((jz) => jz.open());
        emit("conversation:start", String(r.conversationId));
        emit("session:started", String(r.conversationId));
        toast(vt.inviteAccepted);
        invalidate();
      } else if (response === "declined") { setPendingInvite(null); toast(vt.inviteDeclined); }
      else { setPendingInvite(null); toast(vt.inviteIgnored); }
    },
    onError: () => { setPendingInvite(null); toast(vt.inviteFail); },
  });
  useEffect(() => {
    const send = async () => {
      try {
        const { device, browser } = detectVisitorDevice();
        const r = await api.visitorHeartbeat({
          visitorId: visitorIdRef.current,
          heartbeatToken: storedHeartbeatToken(),
          visitorName: name || sdk.visitorName,
          url: window.location.href, title: document.title,
          referrer: document.referrer, device, browser,
        });
        saveHeartbeatToken(r.heartbeatToken);
        if (r.pendingInvite) {
          setPendingInvite(r.pendingInvite);
          if (inviteSeenRef.current !== r.pendingInvite.id) {
            inviteSeenRef.current = r.pendingInvite.id;
            emit("invite:received", r.pendingInvite.agentName);
          }
        } else {
          setPendingInvite(null);
          inviteSeenRef.current = 0;
        }
      } catch (e) {
        if (e instanceof Error && e.message.includes("心跳凭证")) {
          visitorIdRef.current = resetVisitorIdentity();
        }
      }
    };
    void send();
    const timer = setInterval(() => { void send(); }, 12000);
    const onVisible = () => { if (document.visibilityState === "visible") void send(); };
    const onNow = () => { void send(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("juzhong:heartbeat-now", onNow);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("juzhong:heartbeat-now", onNow);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, sdk.visitorName]);
  const conv = detailQ.data?.conversation ?? null;
  const messages = detailQ.data?.messages ?? [];
  /* v4.1.3：访客打草稿时上报「正在输入」给客服（凭本对话令牌，
     只报布尔不传内容）；已结束会话不报。 */
  useTypingReport(convId, draft,
    Boolean(conv && conv.status !== "closed"),
    convId != null ? storedVisitorToken(convId) : "");
  /* v4.1.9：访客端预览窗打开且在前台时凭本对话令牌上报已读。 */
  useMarkConversationRead(convId,
    messages[messages.length - 1]?.id ?? 0,
    Boolean(pageVisible && sdk.open && conv && !conv.isDemo),
    convId != null ? storedVisitorToken(convId) : "");
  /* v4.0.8：已评价会话被重新开启进入新一轮接待时，本地「已评价」
     标记随状态离开已结束一并复位——此前 rated 只在新建对话时清，
     同一页面重开再结束时服务端已清旧评价、评价入口却被本地标记
     挡住不显示，访客第二次接待还是评不了。 */
  useEffect(() => {
    if (conv && conv.status !== "closed") {
      setRated(false); setRateScore(0); setRateComment("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conv?.status]);
  // 本地存的对话已被删除/不存在时回到开始咨询表单，不卡在空聊天里
  useEffect(() => {
    if (convId != null && detailQ.isSuccess && detailQ.data.conversation == null) {
      setConvId(null); localStorage.removeItem("visitor-conv"); clearVisitorToken();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailQ.isSuccess, convId]);
  /* 访客令牌：老对话（从未签发）本地没有令牌时补领一次；令牌过期
     （详情拉取失败）时出示原令牌轮换续期。新对话由 visitorStart 签发。 */
  useEffect(() => {
    if (convId == null) return;
    const stored = storedVisitorToken(convId);
    if (stored && !detailQ.isError) return;
    let cancelled = false;
    void api.getVisitorToken({ conversationId: convId, visitorToken: stored })
      .then((r) => {
        if (!cancelled && r.visitorToken) {
          saveVisitorToken(convId, r.visitorToken);
          invalidate();
        }
      }).catch(() => { /* 凭证丢失/对话不存在时静默，发送会明确提示 */ });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convId, detailQ.isError]);
  const prevAssignee = useRef("");
  useEffect(() => {
    const a = conv?.assignee ?? "";
    if (a && a !== prevAssignee.current) { emit("assignee:change", a); emit("header:change", a); }
    prevAssignee.current = a;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conv?.assignee]);
  const lastMsgId = useRef(0);
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (last && last.id !== lastMsgId.current) {
      if (lastMsgId.current !== 0 && last.sender !== "visitor") {
        emit("message:incoming", last.body.slice(0, 40));
        if (!sdk.open) emit("unread", "1");
      }
      lastMsgId.current = last.id;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length]);
  useEffect(() => { if (sdk.presend) setDraft(sdk.presend); }, [sdk.presend]);
  useEffect(() => { if (sdk.visitorName) setName(sdk.visitorName); }, [sdk.visitorName]);

  // 工作时间状态（v2.2.0）：非工作时间横幅提示 + 留言自动转工单
  const workHoursQ = useQuery({
    queryKey: ["workHoursStatus", visitorLocale],
    queryFn: () => api.getWorkHoursStatus({ locale: visitorLocale }),
    refetchInterval: 60000,
  });
  const wh = workHoursQ.data?.workHours;
  const offHours = Boolean(wh?.enabled && !wh.inHours);
  const offHoursBanner = offHours && wh ? (
    <div role="status" className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm leading-relaxed text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
      <p className="font-semibold">{vt.offHoursTitle}</p>
      <p>{wh.message}</p>
      {visitorLocale === "zh-CN" && (
        <p className="text-xs opacity-80">
          {wh.todayLabel}{wh.nextOpenLabel ? ` · 下次工作时间 ${wh.nextOpenLabel}` : ""}
          {wh.scheduleLabel ? ` · 工作时间：${wh.scheduleLabel}` : ""}
        </p>
      )}
      <p className="text-xs opacity-80">{vt.offHoursHint}</p>
    </div>
  ) : null;
  const start = useMutation({
    mutationFn: () => api.visitorStart({
      visitorName: name.trim() || vt.defaultVisitorName, contact, channel,
      sourcePage: t.previewSource, routingGroup: sdk.routing, memberId: memberId.trim(),
      locale: visitorLocale, monitorVisitorId: visitorIdRef.current,
      monitorHeartbeatToken: storedHeartbeatToken(),
      ...(sdk.pendingCard ? { card: sdk.pendingCard.card, contextNote: sdk.pendingCard.text } : {}),
    }),
    onSuccess: (r) => {
      setConvId(r.id); localStorage.setItem("visitor-conv", String(r.id));
      if (r.visitorToken) saveVisitorToken(r.id, r.visitorToken);
      emit("conversation:start", String(r.id)); emit("session:started", String(r.id));
      if (r.offHours && r.ticketId) toast(`留言已收到，已生成工单 #${r.ticketId}，工作时间尽快处理`);
      if (sdk.pendingCard) setSdk((prev) => ({ ...prev, pendingCard: null }));
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : vt.startFail),
  });
  const send = useMutation({
    mutationFn: (v: { body: string; clientMessageId: string; card?: MessageCard }) => api.visitorSend({
      conversationId: convId ?? 0, body: v.body, quotedMessageId: quote?.id ?? 0,
      visitorToken: storedVisitorToken(convId ?? 0),
      clientMessageId: v.clientMessageId,
      ...(v.card ? { card: v.card } : {}),
    }),
    onSuccess: (r, v) => { const body = v.body;
      emit("message", body.slice(0, 40)); setQuote(null); invalidate();
      if (r.offHours && r.ticketId) toast(`留言已收到，已生成工单 #${r.ticketId}，工作时间尽快处理`);
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : vt.sendFail),
  });
  const recall = useMutation({
    mutationFn: (messageId: number) => api.recallMessage({
      messageId, conversationId: convId ?? 0,
      visitorToken: storedVisitorToken(convId ?? 0),
    }),
    onSuccess: () => { toast("消息已撤回"); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "撤回失败，请重试"),
  });
  const doSend = (text: string) => {
    /* v3.5.3 快捷按钮防连点：与嵌入访客窗同口径，发送中
       快捷按钮/回车不重复提交（每次新幂等键会发多遍）。 */
    if (send.isPending) return;
    if (!text.trim()) { toast(vt.enterMsg); return; }
    if (convId == null) return;
    setDraft("");
    send.mutate({ body: text.trim(), clientMessageId: newClientMessageId() });
  };
  /* SDK 带上下文（v2.8.5）：已有会话时 setContext/sendCard 直接
     发卡片消息；未建会话时随 visitorStart 带入（见 start）。 */
  const pendingCardSeqRef = useRef(0);
  useEffect(() => {
    const pending = sdk.pendingCard;
    if (!pending || convId == null || pending.seq === pendingCardSeqRef.current) return;
    pendingCardSeqRef.current = pending.seq;
    send.mutate({ body: pending.text, card: pending.card, clientMessageId: newClientMessageId() });
    setSdk((prev) => prev.pendingCard?.seq === pending.seq ? { ...prev, pendingCard: null } : prev);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sdk.pendingCard, convId]);
  const endConv = useMutation({
    mutationFn: () => api.updateConversation({
      id: convId ?? 0, status: "closed",
      visitorToken: storedVisitorToken(convId ?? 0),
    }),
    onSuccess: () => { emit("conversation:end"); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : vt.opFail),
  });
  const rate = useMutation({
    mutationFn: () => api.updateConversation({
      id: convId ?? 0, satisfaction: rateScore,
      satisfactionComment: rateComment.trim(),
      visitorToken: storedVisitorToken(convId ?? 0),
    }),
    onSuccess: () => { setRated(true); emit("rating:submitted"); toast(vt.thanksRate); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : vt.opFail),
  });
  const leaveKeyRef = useRef<RequestKeySlot>(null);
  const leave = useMutation({
    mutationFn: () => api.saveTicket({
      title: vt.leaveTitle(name.trim() || vt.defaultVisitorName), description: leaveText, contact,
      priority: "普通", status: "待处理", conversationId: convId,
      visitorToken: storedVisitorToken(convId ?? 0),
      clientRequestId: requestKeyFor(leaveKeyRef,
        `leave:${convId}|${leaveText}|${contact}`),
    }),
    onSuccess: () => { leaveKeyRef.current = null; setShowLeave(false); setLeaveText(""); emit("form:submitted", "留言表单"); toast(vt.leaveSubmitted); invalidate(); },
    onError: () => toast(vt.leaveFail),
  });

  const dark = sdk.scheme === "dark";
  return (
    <div className="mx-auto max-w-5xl px-4 pb-10 pt-safe">
      <div className="flex flex-wrap items-start gap-3 pt-5">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold">{t.visitorTitle}</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">{t.visitorSub}</p>
        </div>
        <LanguageSwitch />
      </div>

      <div className="relative mt-4 min-h-[560px] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-sm max-md:min-h-[68dvh]">
        {/* 模拟官网 */}
        <div className="border-b border-[var(--border)] px-6 py-4">
          <p className="text-lg font-bold">{(settings.brandName.replace(/客服.*$/, "") || t.siteFallback) + t.siteSuffix}</p>
          <p className="text-sm text-[var(--dim)]">{t.siteNav}</p>
        </div>
        <div className="relative overflow-hidden px-6 py-10">
          <img src={visitorHero} alt="客服团队在办公室接待客户" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-white/92 via-white/75 to-white/20 dark:from-[#161e30]/95 dark:via-[#161e30]/80 dark:to-[#161e30]/30" />
          <div className="relative">
          <p className="max-w-md text-2xl font-bold leading-snug">{t.siteHero}</p>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-[var(--dim)]">
            {t.siteHeroSub}
          </p>
          <div className="mt-6 flex flex-wrap gap-2 text-xs text-[var(--dim)]">
            <span className="rounded-full bg-[var(--surface2)] px-3 py-1.5">{t.sdkState}：{sdk.state}</span>
            <span className="rounded-full bg-[var(--surface2)] px-3 py-1.5">{t.language}：{sdk.locale}</span>
            <span className="rounded-full bg-[var(--surface2)] px-3 py-1.5">{t.colorScheme}：{sdk.scheme}</span>
            {sdk.routing && <span className="rounded-full bg-[var(--surface2)] px-3 py-1.5">{t.skillGroup}：{sdk.routing}</span>}
            {sdk.visitorId && <span className="rounded-full bg-[var(--surface2)] px-3 py-1.5">{t.visitorIdLabel}：{sdk.visitorId}</span>}
          </div>
          </div>
        </div>

        {/* 聊天窗口 */}
        {sdk.open && (
          <div role="dialog" aria-label={vt.chatWindowAria} ref={chatKb.ref}
            style={chatKb.inset ? { paddingBottom: chatKb.inset } : undefined}
            className={`absolute bottom-24 right-4 flex h-[min(520px,calc(100%-7rem))] w-[min(360px,calc(100%-2rem))] flex-col overflow-hidden rounded-2xl shadow-2xl max-md:fixed max-md:inset-0 max-md:z-50 max-md:h-[100dvh] max-md:w-auto max-md:rounded-none ${dark ? "bg-[#1c2436] text-white" : "bg-white text-[#1a2233]"}`}>
            <div className="flex shrink-0 items-center gap-2.5 px-4 py-3 text-white max-md:pt-safe-offset-3" style={{ background: settings.widgetColor, color: onColor(settings.widgetColor) }}>
              <img src={mascotMainImg} alt="小聚" width={34} height={34} className="h-[34px] w-[34px] shrink-0 rounded-full object-cover" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{settings.brandName}</p>
                <p className="text-xs opacity-85">
                  {conv?.typingAgent ? vt.agentTyping(conv.typingAgent) : conv?.status === "waiting" ? visitorQueueLabel(vt, conv.queueAhead) : conv?.status === "active" ? vt.agentHandling(conv.assignee || vt.agentFallback) : conv?.status === "closed" ? vt.convEnded : vt.aiOnlineNamed(settings.aiName)}
                </p>
              </div>
              <VisitorLanguageSelect locale={visitorLocale} dark
                onChange={(loc) => window.juzhong?.((jz) => jz.setLocale(loc))} />
              {convId != null && conv?.status !== "closed" && (
                <>
                  <button aria-label={vt.voiceCall} title={vt.voiceCall} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/20"
                    onClick={() => setCallRequest({ type: "voice", nonce: Date.now() })}>
                    <Icon name="phone" size={17} />
                  </button>
                  <button aria-label={vt.videoCall} title={vt.videoCall} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/20"
                    onClick={() => setCallRequest({ type: "video", nonce: Date.now() })}>
                    <Icon name="video" size={17} />
                  </button>
                </>
              )}
              <button aria-label={vt.closeChat} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg leading-none hover:bg-white/20"
                onClick={() => window.juzhong?.((jz) => jz.close())}>×</button>
            </div>

            <LinkedTicketBanner vt={vt} tickets={conv?.linkedTickets} dark={dark} />
            {convId == null ? (
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 max-md:space-y-4 max-md:p-6">
                {offHoursBanner}
                <p className="text-sm leading-relaxed max-md:text-base max-md:leading-loose">{pickLocalized(settings.welcomeByLocale, visitorLocale, settings.welcome)}</p>
                <p className="text-xs text-[var(--dim)]">填个称呼就能开始，其余都是选填。</p>
                <Field label={vt.yourName}>
                  <input {...FIELDS.visitorStart.visitorName} aria-label={vt.yourName} className={`${inputCls} max-md:h-11 max-md:rounded-xl max-md:text-base`} value={name} onChange={(e) => setName(e.target.value)} placeholder={vt.yourNamePh} />
                </Field>
                <details className="group">
                  <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 text-[13px] font-medium text-[var(--dim)] [&::-webkit-details-marker]:hidden">
                    选填信息（联系方式 / 会员 / 渠道）
                    <span aria-hidden className="transition-transform group-open:rotate-180">▾</span>
                  </summary>
                  <div className="space-y-3 pt-2">
                <Field label={vt.contactLabel}>
                  <input {...FIELDS.visitorStart.contact} aria-label={vt.contactLabel} className={`${inputCls} max-md:h-11 max-md:rounded-xl max-md:text-base`} value={contact} onChange={(e) => setContact(e.target.value)} placeholder={vt.contactPh} />
                </Field>
                <Field label={vt.memberIdLabel}>
                  <input {...FIELDS.visitorStart.memberId} aria-label={vt.memberIdLabel} className={`${inputCls} max-md:h-11 max-md:rounded-xl max-md:text-base`} value={memberId} onChange={(e) => setMemberId(e.target.value)} placeholder={vt.memberIdPh} />
                </Field>
                <Field label={vt.channelLabel}>
                  <select aria-label={vt.channelLabel} className={`${inputCls} max-md:h-11 max-md:rounded-xl max-md:text-base`}
                    value={settings.channels.some((c) => c.enabled && c.name === channel) ? channel : (settings.channels.find((c) => c.enabled)?.name ?? channel)}
                    onChange={(e) => setChannel(e.target.value as (typeof CHANNELS)[number])}>
                    {settings.channels.filter((c) => c.enabled).map((c) => <option key={c.name} value={c.name}>{vt.channels[c.name] ?? c.name}</option>)}
                  </select>
                </Field>
                  </div>
                </details>
                {settings.channels.every((c) => !c.enabled) && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">{vt.noChannel}</p>
                )}
                <button className={`${btnCls} w-full max-md:rounded-full max-md:py-3 max-md:text-base`}
                  disabled={start.isPending || settings.channels.every((c) => !c.enabled)}
                  onClick={() => { setChannel((settings.channels.find((c) => c.enabled)?.name ?? channel) as (typeof CHANNELS)[number]); start.mutate(); }}>
                  {start.isPending ? vt.connecting : vt.startChat}
                </button>
                <button className={`${ghostCls} w-full max-md:rounded-full max-md:py-3`} onClick={() => setShowLeave(!showLeave)}>{vt.leaveUs}</button>
              </div>
            ) : (
              <>
                {offHoursBanner && <div className="shrink-0 px-3 pt-3">{offHoursBanner}</div>}
                <Thread messages={messages} agentLabel={conv?.assignee || vt.agentFallback} visitorName={conv?.visitorName ?? name}
                  threadKey={convId} toast={toast} perspective="visitor"
                  transfers={transfersQ.data?.items ?? []}
                  transferBusy={claimTransfer.isPending || returnTransfer.isPending}
                  onClaimTransfer={(id) => claimTransfer.mutate(id)}
                  onReturnTransfer={(id) => returnTransfer.mutate(id)}
                  pendingImages={imageSender.pending} pendingFiles={imageSender.pendingFiles}
                  onQuote={(q) => setQuote(q)}
                  onRecall={(id) => recall.mutate(id)}
                  onTranslate={(messageId) => api.translateMessage({
                    conversationId: convId, messageId, targetLocale: visitorLocale,
                    visitorToken: storedVisitorToken(convId),
                  })}
                  translateLabels={{ translate: vt.translate, showOriginal: vt.showOriginal,
                    translating: vt.translating, disabledMsg: vt.translateDisabledMsg,
                    notConfiguredMsg: vt.translateNotConfiguredMsg, failedMsg: vt.translateFailedMsg }}
                  onAiFeedback={async (messageId, feedback) => {
                    const r = await api.submitAiFeedback({
                      conversationId: convId, messageId, feedback,
                      visitorToken: storedVisitorToken(convId),
                    });
                    invalidate();
                    return r;
                  }}
                  aiFeedbackLabels={{ helpful: vt.aiHelpful, unhelpful: vt.aiUnhelpful,
                    thanks: vt.aiFeedbackThanks, transferred: vt.aiFeedbackTransferred,
                    recorded: vt.aiFeedbackRecorded, fail: vt.aiFeedbackFail }}
                  fileLabels={{ download: vt.fileDownload, unavailable: vt.fileUnavailable }}
                  readReceipt={{ peerReadMessageId: conv?.agentReadMessageId ?? 0,
                    label: vt.readReceipt }} />
                <div className={`shrink-0 border-t p-3 pb-safe-offset-3 max-md:px-3.5 ${dark ? "border-white/10" : "border-gray-100"}`}>
                  {send.isPending && <p role="status" className="mb-2 text-xs opacity-70">{vt.aiReplying(settings.aiName)}</p>}
                  <ComposerTools conversationId={convId} role="visitor" peerName={conv?.status === "active" && conv.assignee ? conv.assignee : vt.agentFallback}
              payDisabled={conv?.status === "closed"}
              payHint={conv && conv.status !== "active" && conv.status !== "closed" ? "当前无人接待，发送后将转人工客服确认处理；非工作时间将自动生成工单。" : ""}
                    toast={toast} invalidate={invalidate} imageSender={imageSender}
                    onCall={(type) => setCallRequest({ type, nonce: Date.now() })} />
                  <div className="scrollx-hide mb-2 flex flex-wrap gap-1.5 max-md:-mx-3.5 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-3.5 max-md:pb-0.5">
                    {[...settings.quickButtons, ...sdk.quickReplies.map((q) => q.label)].map((q, i) => (
                      <button key={`${q}-${i}`} className="shrink-0 rounded-full border px-2.5 py-1 text-xs disabled:opacity-50 max-md:px-3.5 max-md:py-2 max-md:text-[13px]" style={{ borderColor: settings.widgetColor, color: readableChip(settings.widgetColor, dark) }}
                        disabled={send.isPending}
                        onClick={() => { emit("message:button-click", q); doSend(sdk.quickReplies.find((x) => x.label === q)?.text ?? q); }}>{q}</button>
                    ))}
                    {sdk.composerActions.map((a) => (
                      <button key={a.id} className="rounded-full bg-[var(--surface2)] px-2.5 py-1 text-xs text-[var(--dim)]"
                        onClick={() => toast(t.customAction(a.label))}>{a.label}</button>
                    ))}
                    {sdk.picker?.items.map((item) => (
                      <button key={item} className="shrink-0 rounded-full bg-[var(--surface2)] px-2.5 py-1 text-xs text-[var(--dim)]"
                        aria-label={t.pickerAria(sdk.picker?.type ?? "", item)}
                        onClick={() => setDraft(item)}>{sdk.picker?.type}：{item}</button>
                    ))}
                  </div>
                  {conv?.status === "closed" && !rated && conv.satisfaction == null && (
                    <div className="mb-2 space-y-2 rounded-xl bg-[var(--surface2)] p-3">
                      <div className="flex items-center gap-1 text-sm" role="radiogroup" aria-label={vt.rateLabel}>
                        <span className="mr-1 text-xs opacity-70">{vt.rateLabel}</span>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button key={n} role="radio" aria-checked={rateScore === n} aria-label={vt.rateAria(n)}
                            className={`flex h-9 w-9 items-center justify-center text-xl ${n <= rateScore ? "text-amber-600 dark:text-amber-400" : "text-[var(--dim)]/40"}`}
                            onClick={() => setRateScore(n)}>★</button>
                        ))}
                        {rateScore > 0 && <span className="ml-1 text-xs text-[var(--dim)] num">{rateScore}/5</span>}
                      </div>
                      <input aria-label={vt.rateCommentPh} className={inputCls} maxLength={300}
                        placeholder={vt.rateCommentPh}
                        value={rateComment} onChange={(e) => setRateComment(e.target.value)} />
                      <button className={`${btnCls} w-full`} disabled={rateScore === 0 || rate.isPending}
                        onClick={() => rate.mutate()}>
                        {rate.isPending ? vt.submitting : vt.submitRate}
                      </button>
                      <p className="text-[11px] opacity-60">本次接待结束后可评价一次；若之后继续留言重新开启对话，旧评价会清除，再次结束时可重新评价。1–2 分低分评价会自动生成跟进工单并通知客服回访处理。</p>
                    </div>
                  )}
                  {quote && <QuoteBar quote={quote} onCancel={() => setQuote(null)} />}
                  <div className="flex items-end gap-2">
                    <textarea {...FIELDS.visitorSend.body} aria-label={vt.inputMsgAria} className={`${inputCls} max-h-24 flex-1 resize-none max-md:h-11 max-md:rounded-full max-md:px-4 max-md:py-2.5 max-md:text-base ${dark ? "!bg-[#27334d] !text-white" : ""}`} rows={2}
                      value={draft} placeholder={send.isPending ? vt.aiReplyingPh : vt.inputMsgPh}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.shiftKey) { e.preventDefault(); doSend(draft); } }} />
                    <button className={`${btnCls} max-md:h-11 max-md:shrink-0 max-md:rounded-full max-md:px-5`} style={{ background: settings.widgetColor, color: onColor(settings.widgetColor) }} disabled={!draft.trim() || send.isPending} onClick={() => doSend(draft)}>{vt.send}</button>
                  </div>
                  <p className="mt-1.5 hidden text-[11px] opacity-60 md:block">Enter 发送 · Shift + Enter 换行</p>
                  <div className="mt-2 flex gap-3 text-xs opacity-70">
                    <button onClick={() => setShowLeave(!showLeave)}>{vt.leave}</button>
                    {conv?.status !== "closed" && <button onClick={() => endConv.mutate()}>{vt.endConv}</button>}
                    <button onClick={() => { setConvId(null); localStorage.removeItem("visitor-conv"); clearVisitorToken(); setRated(false); setDraft(""); }}>{vt.newConv}</button>
                    {/* 双向翻译状态：未开启/未配置明示，配置后消息下点「翻译」 */}
                    <button onClick={() => toast(
                      !settings.translationEnabled ? vt.translateDisabledMsg
                      : !settings.translationConfigured ? vt.translateNotConfiguredMsg
                      : vt.translate)}>{
                      !settings.translationEnabled ? vt.translateOff
                      : !settings.translationConfigured ? vt.translateNotConfigured : vt.translate}</button>
                  </div>
                </div>
              </>
            )}
            {showLeave && (
              <div className={`space-y-2 border-t p-3 ${dark ? "border-white/10" : "border-gray-100"}`}>
                <textarea {...FIELDS.saveTicket.description} aria-label={vt.leave} className={`${inputCls} resize-none`} rows={3} value={leaveText}
                  placeholder={vt.leavePh} onChange={(e) => setLeaveText(e.target.value)} />
                <button className={`${btnCls} w-full`} disabled={!leaveText.trim() || leave.isPending} onClick={() => leave.mutate()}>{vt.submitLeave}</button>
              </div>
            )}
          </div>
        )}

        {/* 悬浮按钮 */}
        <button aria-label={sdk.open ? t.launcherClose : t.launcherOpen}
          className="absolute bottom-5 right-5 flex h-[var(--launcher-size)] w-[var(--launcher-size)] items-center justify-center rounded-full text-2xl text-white shadow-[var(--shadow-lg)] transition-transform hover:-translate-y-0.5"
          style={{ background: settings.widgetColor, color: onColor(settings.widgetColor) }}
          onClick={() => { emit("launcher:click"); window.juzhong?.((jz) => jz.toggle()); }}>
          {sdk.open ? "×" : <Icon name="chat" size={26} />}
        </button>

        {/* 客服主动邀请卡片：心跳返回待回应邀请时弹出，可接受 / 拒绝 / 忽略 */}
        {pendingInvite && (
          <div role="alertdialog" aria-label={vt.inviteTitle}
            className="absolute bottom-24 right-5 z-10 w-[min(320px,calc(100%-2rem))] rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--text)] shadow-2xl">
            <div className="flex items-start gap-3">
              <img src={mascotMainImg} alt="小聚" width={40} height={40} className="h-10 w-10 shrink-0 rounded-full object-cover" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{vt.inviteTitle}</p>
                <p className="mt-0.5 text-sm leading-relaxed text-[var(--dim)]">{vt.inviteBody(pendingInvite.agentName)}</p>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button className={`${btnCls} flex-1`} disabled={respondInvite.isPending}
                onClick={() => respondInvite.mutate("accepted")}>{vt.inviteAccept}</button>
              <button className={`${ghostCls} flex-1`} disabled={respondInvite.isPending}
                onClick={() => respondInvite.mutate("declined")}>{vt.inviteDecline}</button>
              <button className={`${ghostCls} flex-1`} disabled={respondInvite.isPending}
                onClick={() => respondInvite.mutate("ignored")}>{vt.inviteIgnore}</button>
            </div>
          </div>
        )}
      </div>

      {/* SDK 事件日志 */}
      <details className="group mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <summary aria-label={t.eventLog} className="flex min-h-9 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
          <span className="font-semibold">{t.eventLog}</span>
          <span className="text-xs text-[var(--dim)]">{t.eventLogSub}</span>
          <span aria-hidden className="ml-auto text-[var(--dim)] transition-transform group-open:rotate-180">▾</span>
        </summary>
        <div className="mt-2 flex justify-end">
          <button className={ghostCls} onClick={() => setSdk((s) => ({ ...s, log: [] }))}>{t.clear}</button>
        </div>
        {sdk.log.length === 0
          ? <p className="mt-2 text-sm text-[var(--dim)]">{t.noEvents}</p>
          : <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-sm">
              {sdk.log.map((e, i) => (
                <li key={i} className="flex gap-2"><span className="num text-[var(--dim)]">{e.at}</span>
                  <code className="font-medium text-[var(--accent)]">{e.name}</code>
                  <span className="truncate text-[var(--dim)]">{e.detail}</span></li>
              ))}
            </ul>}
      </details>
      <CallManager conversationId={convId} role="visitor" peerName={conv?.assignee || vt.agentFallback}
        toast={toast} invalidate={invalidate} request={callRequest} />
    </div>
  );
}

/* ---- AI 知识闭环（v2.7.12）：未匹配问题工作流 + 历史对话提炼审核 ----
   未匹配问题来自 AI 未命中/低置信/知识库为空的真实访客提问，
   管理员可新建 FAQ、加为别名问法、忽略/找回；历史对话提炼只出
   待审核候选，通过后才入知识库，未配置模型时如实标注本地规则。 */
function KnowledgeLoop({ kbItems, toast, invalidate }: {
  kbItems: Kb[]; toast: (t: string) => void; invalidate: () => void;
}) {
  const [tab, setTab] = useState<"unmatched" | "candidates">("unmatched");
  const [uStatus, setUStatus] = useState<"pending" | "ignored" | "resolved">("pending");
  const [cStatus, setCStatus] = useState<"pending" | "approved" | "rejected">("pending");
  const [uSearch, setUSearch] = useState("");
  const [cSearch, setCSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [uDrafts, setUDrafts] = useState<Record<number, { answer: string; category: string; knowledgeId: string }>>({});
  const [cDrafts, setCDrafts] = useState<Record<number, { question: string; answer: string; category: string }>>({});
  const uq = useQuery({
    queryKey: ["unmatched-questions", uStatus, uSearch.trim()],
    /* v3.0.2：搜索传参服务端全量匹配——此前服务端有 search 却未接
       前端，超 200 条后靠后未匹配问题无从定位处理。 */
    queryFn: () => api.listUnmatchedQuestions({ status: uStatus, search: uSearch.trim() }),
  });
  const cq = useQuery({
    queryKey: ["faq-candidates", cStatus, cSearch.trim()],
    queryFn: () => api.listFaqCandidates({ status: cStatus, search: cSearch.trim() }),
  });
  const errToast = (fallback: string) => (e: unknown) =>
    toast(e instanceof Error && e.message ? e.message : fallback);
  const resolve = useMutation({
    mutationFn: (v: { id: number; mode: "create" | "alias" | "ignore" | "restore" }) => {
      const d = uDrafts[v.id] ?? { answer: "", category: "通用", knowledgeId: "" };
      return api.resolveUnmatchedQuestion({
        id: v.id, mode: v.mode,
        answer: d.answer.trim(), category: d.category.trim() || "通用",
        knowledgeId: d.knowledgeId ? Number(d.knowledgeId) : null,
      });
    },
    onSuccess: (r) => { toast(r.message); invalidate(); },
    onError: errToast("处理失败"),
  });
  const extract = useMutation({
    mutationFn: () => api.extractFaqCandidates({ days: 30 }),
    onSuccess: (r) => {
      setNotice(r.notice);
      toast(`提炼完成：新增候选 ${r.created} 条，更新 ${r.updated} 条，跳过 ${r.skipped} 条`);
      setTab("candidates"); setCStatus("pending");
      invalidate();
    },
    onError: errToast("提炼失败"),
  });
  const review = useMutation({
    mutationFn: (v: { id: number; decision: "approve" | "reject";
      question: string; answer: string; category: string }) =>
      api.reviewFaqCandidate(v),
    onSuccess: (r) => { toast(r.message); invalidate(); },
    onError: errToast("审核失败"),
  });
  const reasonLabel = { no_match: "未命中", low_confidence: "低置信", kb_empty: "知识库为空", ai_unhelpful: "AI 没解决" } as const;
  const tabBtn = (active: boolean) =>
    `rounded-full px-3 py-1.5 text-sm ${active
      ? "bg-[var(--accent-bg)] font-semibold text-white"
      : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`;
  return (
    <section aria-label="AI 知识闭环" className="mt-4 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h2 className="font-semibold">AI 知识闭环</h2>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            AI 答不上来的问题、以及访客反馈「没解决」的 AI 回答原问题自动汇总到这里，补成 FAQ 或问法后下次就能命中；历史对话可提炼候选，审核通过才入知识库。
          </p>
        </div>
        <button className={`${ghostCls} ml-auto`} disabled={extract.isPending}
          onClick={() => extract.mutate()}>
          {extract.isPending ? "提炼中…" : "从近30天对话提炼候选"}
        </button>
      </div>
      {notice && <p className="text-sm text-[var(--dim)]">{notice}</p>}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="知识闭环页签">
        <button role="tab" aria-selected={tab === "unmatched"} className={tabBtn(tab === "unmatched")}
          onClick={() => setTab("unmatched")}>
          未匹配问题{uq.data ? `（待处理 ${uq.data.counts.pending}）` : ""}
        </button>
        <button role="tab" aria-selected={tab === "candidates"} className={tabBtn(tab === "candidates")}
          onClick={() => setTab("candidates")}>
          提炼候选{cq.data ? `（待审核 ${cq.data.counts.pending}）` : ""}
        </button>
      </div>
      {tab === "unmatched" ? (
        <>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="未匹配问题状态">
            {([["pending", "待处理"], ["ignored", "已忽略"], ["resolved", "已解决"]] as const).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={uStatus === k} className={tabBtn(uStatus === k)}
                onClick={() => setUStatus(k)}>{label}</button>
            ))}
          </div>
          <input type="search" maxLength={100} aria-label="搜索未匹配问题" className={inputCls}
            placeholder="搜索问题关键词（服务端全量匹配，不受 200 条窗口限制）"
            value={uSearch} onChange={(e) => setUSearch(e.target.value)} />
          {uq.data?.truncated && (
            <p className="text-xs text-amber-600">当前筛选共 {uq.data.total} 条，仅显示前 {uq.data.limit} 条，可用上方搜索定位靠后的未匹配问题。</p>
          )}
          {uq.isLoading
            ? <p className="text-sm text-[var(--dim)]">加载中…</p>
            : uq.isError
            ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">未匹配问题加载失败，请刷新重试。</p>
            : (uq.data?.items.length ?? 0) === 0
            ? <p className="text-sm text-[var(--dim)]">暂无{uStatus === "pending" ? "待处理" : uStatus === "ignored" ? "已忽略" : "已解决"}的未匹配问题。AI 未命中或低置信的访客问题会出现在这里。</p>
            : uq.data!.items.map((u) => {
              const d = uDrafts[u.id] ?? { answer: "", category: "通用", knowledgeId: "" };
              const setD = (patch: Partial<typeof d>) =>
                setUDrafts((prev) => ({ ...prev, [u.id]: { ...d, ...patch } }));
              return (
                <article key={u.id} className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface2)] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">{u.question}</h3>
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-950 dark:text-amber-300">{reasonLabel[u.reason]}</span>
                    <span className="text-xs text-[var(--dim)] num">出现 {u.count} 次 · 最近 {new Date(u.lastAt).toLocaleString("zh-CN")} · 相关对话 {u.relatedConversationIds.map((id) => `#${id}`).join("、") || "无"}</span>
                  </div>
                  {u.status === "pending" && (
                    <>
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-56 flex-1">
                          <Field label="新建 FAQ 的答案">
                            <textarea aria-label={`为「${u.question}」填写 FAQ 答案`} className={`${inputCls} resize-none`} rows={2}
                              placeholder="填写标准答案后点「新建 FAQ」" value={d.answer}
                              onChange={(e) => setD({ answer: e.target.value })} />
                          </Field>
                        </div>
                        <div className="w-28">
                          <Field label="分类">
                            <input aria-label="FAQ 分类" className={inputCls} value={d.category}
                              onChange={(e) => setD({ category: e.target.value })} />
                          </Field>
                        </div>
                        <button className={btnCls} disabled={resolve.isPending}
                          onClick={() => {
                            if (!d.answer.trim()) { toast("请先填写 FAQ 答案"); return; }
                            resolve.mutate({ id: u.id, mode: "create" });
                          }}>新建 FAQ</button>
                      </div>
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="min-w-56 flex-1">
                          <Field label="或加为已有条目的别名问法">
                            <select aria-label="选择要加问法的知识条目" className={inputCls} value={d.knowledgeId}
                              onChange={(e) => setD({ knowledgeId: e.target.value })}>
                              <option value="">选择知识条目…</option>
                              {kbItems.map((k) => (
                                <option key={k.id} value={k.id} disabled={!k.enabled}>
                                  {k.question}（问法 {k.aliases.length}/5{k.enabled ? "" : "，已停用，启用后才能加问法"}）
                                </option>
                              ))}
                            </select>
                          </Field>
                        </div>
                        <button className={ghostCls} disabled={resolve.isPending}
                          onClick={() => {
                            if (!d.knowledgeId) { toast("请先选择要加问法的知识条目"); return; }
                            resolve.mutate({ id: u.id, mode: "alias" });
                          }}>加为问法</button>
                        <button className={`${ghostCls} ml-auto`} disabled={resolve.isPending}
                          onClick={() => resolve.mutate({ id: u.id, mode: "ignore" })}>忽略</button>
                      </div>
                    </>
                  )}
                  {u.status === "ignored" && (
                    <button className={ghostCls} disabled={resolve.isPending}
                      onClick={() => resolve.mutate({ id: u.id, mode: "restore" })}>找回待处理</button>
                  )}
                  {u.status === "resolved" && (
                    <p className="text-xs text-[var(--dim)]">已处理{u.resolvedKnowledgeId ? `，对应知识条目 #${u.resolvedKnowledgeId}` : ""}；若之后又未命中会自动重新打开。</p>
                  )}
                </article>
              );
            })}
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="提炼候选状态">
            {([["pending", "待审核"], ["approved", "已通过"], ["rejected", "已驳回"]] as const).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={cStatus === k} className={tabBtn(cStatus === k)}
                onClick={() => setCStatus(k)}>{label}</button>
            ))}
          </div>
          <input type="search" maxLength={100} aria-label="搜索提炼候选" className={inputCls}
            placeholder="搜索候选问题/答案/分类（服务端全量匹配，不受 200 条窗口限制）"
            value={cSearch} onChange={(e) => setCSearch(e.target.value)} />
          {cq.data?.truncated && (
            <p className="text-xs text-amber-600">当前筛选共 {cq.data.total} 条候选，仅显示前 {cq.data.limit} 条，可用上方搜索定位靠后的候选。</p>
          )}
          {cq.isLoading
            ? <p className="text-sm text-[var(--dim)]">加载中…</p>
            : cq.isError
            ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">提炼候选加载失败，请刷新重试。</p>
            : (cq.data?.items.length ?? 0) === 0
            ? <p className="text-sm text-[var(--dim)]">暂无{cStatus === "pending" ? "待审核" : cStatus === "approved" ? "已通过" : "已驳回"}候选。点右上角「从近30天对话提炼候选」生成。</p>
            : cq.data!.items.map((c) => {
              const d = cDrafts[c.id] ?? { question: c.question, answer: c.answer, category: c.category };
              const setD = (patch: Partial<typeof d>) =>
                setCDrafts((prev) => ({ ...prev, [c.id]: { ...d, ...patch } }));
              return (
                <article key={c.id} className="space-y-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface2)] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-xs text-[var(--dim)]">
                      {c.sourceType === "model" ? "大模型提炼" : "本地规则提炼（非 AI 生成）"}
                    </span>
                    <span className="text-xs text-[var(--dim)] num">出现 {c.occurrences} 次 · 来源对话 {c.sourceConversationIds.map((id) => `#${id}`).join("、") || "无"}</span>
                    {c.status !== "pending" && (
                      <span className="text-xs text-[var(--dim)]">{c.status === "approved" ? "已通过" : "已驳回"} · {c.reviewedBy}</span>
                    )}
                  </div>
                  {c.status === "pending" ? (
                    <>
                      <Field label="候选问题">
                        <input aria-label="候选问题" className={inputCls} value={d.question}
                          onChange={(e) => setD({ question: e.target.value })} />
                      </Field>
                      <Field label="候选答案">
                        <textarea aria-label="候选答案" className={`${inputCls} resize-none`} rows={3} value={d.answer}
                          onChange={(e) => setD({ answer: e.target.value })} />
                      </Field>
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="w-32">
                          <Field label="分类">
                            <input aria-label="候选分类" className={inputCls} value={d.category}
                              onChange={(e) => setD({ category: e.target.value })} />
                          </Field>
                        </div>
                        <span className="ml-auto flex gap-2">
                          <button className={ghostCls} disabled={review.isPending}
                            onClick={() => review.mutate({ id: c.id, decision: "reject", ...d })}>驳回</button>
                          <button className={btnCls} disabled={review.isPending}
                            onClick={() => {
                              if (!d.question.trim() || !d.answer.trim()) { toast("问题和答案不能为空"); return; }
                              review.mutate({ id: c.id, decision: "approve", ...d });
                            }}>审核通过入知识库</button>
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <h3 className="font-medium">{c.question}</h3>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--dim)]">{c.answer}</p>
                    </>
                  )}
                </article>
              );
            })}
        </>
      )}
    </section>
  );
}

/* ---------------- 知识库 ---------------- */
/* AI 引导流程维护（v2.8.1）：名称/触发关键词/编号步骤，访客消息
   命中关键词时 AI 按编号步骤回复。步骤每行一步，「标题：说明」。 */
function AiFlows({ toast, invalidate }: { toast: (t: string) => void; invalidate: () => void }) {
  const q = useQuery({ queryKey: ["ai-flows"], queryFn: () => api.listAiFlows({}) });
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: "", keywords: "", steps: "", enabled: true, sortOrder: 0 });
  const save = useMutation({
    mutationFn: () => api.saveAiFlow({
      id: editingId ?? undefined, name: form.name.trim(),
      triggerKeywords: form.keywords.split(/[、,，\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 20),
      steps: form.steps.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 20)
        .map((line) => {
          const idx = line.search(/[：:]/);
          return idx > 0
            ? { title: line.slice(0, idx).trim(), body: line.slice(idx + 1).trim() }
            : { title: line, body: "" };
        }),
      enabled: form.enabled, sortOrder: form.sortOrder,
    }),
    onSuccess: () => { toast("引导流程已保存"); setShowForm(false); setEditingId(null); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "保存引导流程失败"),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteAiFlow({ id }),
    onSuccess: () => { toast("引导流程已删除"); invalidate(); },
    onError: () => toast("删除引导流程失败"),
  });
  const items = q.data?.items ?? [];
  const [flowSearch, setFlowSearch] = useState("");
  const visibleFlows = items.filter((f) => configSearchHit(flowSearch,
    f.name, f.triggerKeywords, f.steps.flatMap((s) => [s.title, s.body])));
  return (
    <section aria-label="AI 引导流程" className="mt-4 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div>
          <h2 className="font-semibold">AI 引导流程</h2>
          <p className="mt-0.5 text-sm text-[var(--dim)]">访客消息含触发关键词时，AI 按编号步骤引导操作（如退货、开发票），优先于知识库检索。</p>
        </div>
        <button className={`${btnCls} ml-auto`} onClick={() => {
          setEditingId(null);
          setForm({ name: "", keywords: "", steps: "", enabled: true, sortOrder: 0 });
          setShowForm(true);
        }}>新增流程</button>
      </div>
      {showForm && (
        <form className="space-y-3 rounded-xl border border-[var(--border)] p-3"
          onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Field label="流程名称">
            <input aria-label="流程名称" className={inputCls} value={form.name} required
              placeholder="如：退货引导" onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="触发关键词（用、分隔，访客消息含任一即触发）">
            <input aria-label="触发关键词" className={inputCls} value={form.keywords} required
              placeholder="如：怎么退货、退货流程" onChange={(e) => setForm({ ...form, keywords: e.target.value })} />
          </Field>
          <Field label="编号步骤（每行一步，格式「标题：说明」）">
            <textarea aria-label="编号步骤" className={`${inputCls} resize-none`} rows={4} value={form.steps} required
              placeholder={"打开订单详情：在「我的订单」找到要退的订单\n申请退货：点「申请退货」选原因\n寄回商品：按页面地址寄回并填运单号"}
              onChange={(e) => setForm({ ...form, steps: e.target.value })} />
          </Field>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-28">
              <Field label="排序（小者先）">
                <input aria-label="流程排序" type="number" min={0} max={999} className={inputCls}
                  value={form.sortOrder}
                  onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) || 0 })} />
              </Field>
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" checked={form.enabled}
                onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />启用
            </label>
            <span className="ml-auto flex gap-2">
              <button type="button" className={ghostCls} onClick={() => setShowForm(false)}>取消</button>
              <button type="submit" className={btnCls} disabled={save.isPending}>保存流程</button>
            </span>
          </div>
        </form>
      )}
      {items.length > 0 && (
        <input type="search" maxLength={80} aria-label="搜索引导流程" className={inputCls}
          placeholder="搜索流程名 / 触发关键词 / 步骤（全量匹配）"
          value={flowSearch} onChange={(e) => setFlowSearch(e.target.value)} />
      )}
      {q.isLoading
        ? <p className="text-sm text-[var(--dim)]">正在加载引导流程…</p>
        : items.length === 0
        ? <p className="text-sm text-[var(--dim)]">暂无引导流程。新增后，访客问到触发关键词时 AI 会按编号步骤回复。</p>
        : visibleFlows.length === 0
        ? <p className="text-sm text-[var(--dim)]">没有符合搜索的引导流程，换个关键词试试。</p>
        : visibleFlows.map((f) => (
          <article key={f.id} className="rounded-xl border border-[var(--border)] p-3">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-medium">{f.name}</h3>
              <span className={`rounded-full px-2 py-0.5 text-xs ${f.enabled ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                {f.enabled ? "已启用" : "已停用"}
              </span>
              <span className="text-xs text-[var(--dim)] num">命中 {f.hits} 次</span>
              <span className="ml-auto flex gap-2">
                <button className={ghostCls} onClick={() => {
                  setEditingId(f.id);
                  setForm({ name: f.name, keywords: f.triggerKeywords.join("、"),
                    steps: f.steps.map((s) => s.body ? `${s.title}：${s.body}` : s.title).join("\n"),
                    enabled: f.enabled, sortOrder: f.sortOrder });
                  setShowForm(true);
                }}>编辑</button>
                <ConfirmDelete onConfirm={() => del.mutate(f.id)} />
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--dim)]">触发：{f.triggerKeywords.join("、")}</p>
            <ol className="mt-1.5 list-decimal space-y-0.5 pl-5 text-sm text-[var(--dim)]">
              {f.steps.map((s, i) => <li key={i}>{s.title}{s.body ? `：${s.body}` : ""}</li>)}
            </ol>
          </article>
        ))}
    </section>
  );
}

function Knowledge({ toast, invalidate }: { toast: (t: string) => void; invalidate: () => void }) {
  const { t, locale } = useLocale();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const [cat, setCat] = useState("全部");
  /* v3.0.4：搜索/分类传参服务端全量匹配——此前整库拉回前端
     过滤，知识库越大越慢；分类页签用服务端全量 categories。 */
  const q = useQuery({
    queryKey: ["knowledge", debouncedSearch, cat],
    queryFn: () => api.listKnowledge({
      search: debouncedSearch, ...(cat !== "全部" ? { category: cat } : {}),
    }),
  });
  const [editing, setEditing] = useState<Kb | null>(null);
  const [form, setForm] = useState({ question: "", answer: "", category: "通用", enabled: true, aliases: "", imageUrl: "", imagePreviewUrl: "" });
  const [showForm, setShowForm] = useState(false);
  const save = useMutation({
    mutationFn: () => api.saveKnowledge({ id: editing?.id, question: form.question, answer: form.answer, category: form.category, enabled: form.enabled,
      imageUrl: form.imageUrl,
      aliases: form.aliases.split(/[、,，\n]/).map((a) => a.trim()).filter(Boolean).slice(0, 5) }),
    onSuccess: () => { toast(t.kbSavedToast); setShowForm(false); setEditing(null); invalidate(); },
    /* v3.6.0：保存被拒要明示原因（如问法已在其它条目中），
       此前只弹通用失败，管理员不知道撞的是哪条。 */
    onError: (e) => toast(locale === "en" ? t.kbSaveFail : e instanceof Error && e.message ? e.message : t.kbSaveFail),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteKnowledge({ id }),
    onSuccess: () => { toast(t.kbDeletedToast); invalidate(); },
    onError: (e) => { toast(e instanceof Error && e.message ? e.message : "删除知识条目失败，请重试"); invalidate(); },
  });
  const categories = ["全部", ...(q.data?.categories ?? [])];
  const items = q.data?.items ?? [];
  const toggle = useMutation({
    mutationFn: (k: Kb) => api.saveKnowledge({ id: k.id, question: k.question, answer: k.answer, category: k.category, enabled: !k.enabled }),
    onSuccess: (_r, k) => { toast(k.enabled ? t.kbDisabledToast : t.kbEnabledToast); invalidate(); },
    onError: (e) => toast(locale === "en" ? t.kbOpFail : e instanceof Error && e.message ? e.message : t.kbOpFail),
  });
  /* 导入：网页 URL / 粘贴文本生成草稿，草稿不生效，逐条确认才加入知识库 */
  const [showImport, setShowImport] = useState(false);
  const [importTab, setImportTab] = useState<"url" | "text" | "file" | "csv">("url");
  const [importUrl, setImportUrl] = useState("");
  const [importText, setImportText] = useState("");
  const [importCategory, setImportCategory] = useState("通用");
  const [importError, setImportError] = useState("");
  const [importNotice, setImportNotice] = useState("");
  const [draftSource, setDraftSource] = useState("");
  const [drafts, setDrafts] = useState<{ key: number; question: string; answer: string; category: string }[]>([]);
  const genDrafts = useMutation({
    mutationFn: () => api.previewKnowledgeImport({
      // 文件导入不走这条动作（走 previewKnowledgeFileImport）；这里只在 url/text 页签触发
      source: importTab === "file" || importTab === "csv" ? "url" : importTab, url: importUrl.trim(), text: importText,
      category: importCategory.trim() || "通用",
    }),
    onSuccess: (r) => {
      setDrafts(r.drafts.map((d, i) => ({ ...d, key: Date.now() + i })));
      // 服务端返回的来源/提示是中文原文；英文界面映射已知文案，其余原样（多为网页标题）
      setDraftSource(r.sourceLabel === "粘贴的文档文本" ? t.kbSourcePasted : r.sourceLabel);
      setImportNotice(r.notice ? t.kbImportNoticeLong : ""); setImportError("");
      toast(t.kbDraftsGenerated(r.drafts.length));
    },
    onError: (e) => { setDrafts([]); setImportError(locale === "en" ? t.kbImportFail : e instanceof Error && e.message ? e.message : t.kbImportFail); },
  });
  const startImport = () => {
    if (importTab === "url" && !importUrl.trim()) { setImportError(t.kbNeedUrl); return; }
    if (importTab === "text" && importText.trim().length < 20) { setImportError(t.kbTextTooShort); return; }
    if (importTab === "file") {
      if (!importFile) { setFileError(t.kbNeedFile); return; }
      setFileError("");
      parseFile.mutate();
      return;
    }
    if (importTab === "csv") {
      if (!csvFile) { setFileError(t.kbCsvNeedFile); return; }
      setFileError("");
      importCsv.mutate();
      return;
    }
    setImportError("");
    genDrafts.mutate();
  };
  const confirmDraft = useMutation({
    mutationFn: (d: { key: number; question: string; answer: string; category: string }) =>
      api.saveKnowledge({ question: d.question.trim(), answer: d.answer.trim(), category: d.category.trim() || "通用", enabled: true }),
    onSuccess: (_r, d) => {
      setDrafts((prev) => prev.filter((x) => x.key !== d.key));
      toast(t.kbDraftAdded);
      invalidate();
    },
    onError: (e) => toast(locale === "en" ? t.kbDraftAddFail : e instanceof Error && e.message ? e.message : t.kbDraftAddFail),
  });
  const patchDraft = (key: number, patch: Partial<{ question: string; answer: string; category: string }>) =>
    setDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  /* 文档导入：上传 txt/md/docx/pdf，服务端解析成条目预览（不落库），
     逐条编辑/删除、重复条目可选跳过或覆盖，确认导入后记一条导入记录 */
  type FileEntry = {
    key: number; question: string; answer: string; category: string;
    duplicateOf: { id: number; question: string } | null;
    action: "import" | "skip" | "overwrite";
  };
  const [importFile, setImportFile] = useState<{ name: string; size: number; dataBase64: string } | null>(null);
  const [fileEntries, setFileEntries] = useState<FileEntry[]>([]);
  const [fileNotice, setFileNotice] = useState("");
  const [fileError, setFileError] = useState("");
  const [fileSource, setFileSource] = useState("");
  /* v3.0.8：导入记录关键词搜索传参服务端——此前只有可撤销
     优先 50 批窗口，靠后批次按文件名定位不到撤销入口。 */
  const [importHistorySearch, setImportHistorySearch] = useState("");
  const historyQ = useQuery({
    queryKey: ["knowledge-imports", importHistorySearch.trim()],
    queryFn: () => api.listKnowledgeImports({ search: importHistorySearch.trim() }),
    enabled: showImport,
  });
  const readFileAsBase64 = async (f: File): Promise<string> =>
    (await fileToBase64(f)).dataBase64;
  const parseFile = useMutation({
    mutationFn: () => {
      if (!importFile) throw new Error("nofile");
      return api.previewKnowledgeFileImport({
        fileName: importFile.name, mimeType: "", dataBase64: importFile.dataBase64,
        category: importCategory.trim() || "通用",
      });
    },
    onSuccess: (r) => {
      setFileEntries(r.entries.map((e, i) => ({ ...e, key: Date.now() + i, action: e.duplicateOf ? "skip" as const : "import" as const })));
      setFileSource(r.fileName);
      setFileNotice(r.notice);
      setFileError("");
      toast(t.kbFileParsed(r.entries.length, r.fileName));
    },
    onError: (e) => {
      setFileEntries([]);
      setFileError(locale === "en" ? t.kbFileParseFail : e instanceof Error && e.message ? e.message : t.kbFileParseFail);
    },
  });
  const confirmFileImport = useMutation({
    mutationFn: () => api.confirmKnowledgeFileImport({
      fileName: fileSource,
      items: fileEntries.map((e) => ({
        question: e.question.trim(), answer: e.answer.trim(),
        category: e.category.trim() || "通用", action: e.action, duplicateOfId: e.duplicateOf?.id ?? null,
      })),
    }),
    onSuccess: (r) => {
      setFileEntries([]); setImportFile(null); setFileSource(""); setFileNotice("");
      toast(t.kbImportDone(r.imported, r.skipped, r.overwritten));
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : t.kbImportFail),
  });
  const patchFileEntry = (key: number, patch: Partial<FileEntry>) =>
    setFileEntries((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  /* 整批撤销（v2.3.0）：两步确认（iframe 里不能用 confirm），服务端删本批
     新增、还原被覆盖条目，导入后人工改过/已删的保留并如实计数 */
  const [undoArmingId, setUndoArmingId] = useState<number | null>(null);
  useEffect(() => {
    if (undoArmingId === null) return;
    const timer = setTimeout(() => setUndoArmingId(null), 4000);
    return () => clearTimeout(timer);
  }, [undoArmingId]);
  const undoImport = useMutation({
    mutationFn: (importId: number) => api.undoKnowledgeImport({ importId }),
    onSuccess: (r) => {
      setUndoArmingId(null);
      toast(t.kbUndoDone(r.removed, r.restored, r.keptEdited, r.alreadyGone));
      invalidate();
    },
    onError: (e) => {
      setUndoArmingId(null);
      toast(locale === "en" ? t.kbUndoFail : e instanceof Error && e.message ? e.message : t.kbUndoFail);
    },
  });
  /* v3.2.8 知识库 CSV 往返：导出整库（不含演示）+ 整份导回，
     此前知识库无导出入口、文档导入封顶 50 条导不回整库。 */
  const [csvFile, setCsvFile] = useState<{ name: string; size: number; text: string } | null>(null);
  const [csvMode, setCsvMode] = useState<"skip" | "overwrite">("skip");
  const exportCsv = useMutation({
    mutationFn: () => api.exportKnowledgeCsv({}),
    onSuccess: (r) => {
      downloadCsvFile(r.filename, r.csv);
      toast(t.kbExportDone(r.count, r.truncated, r.imageCount));
    },
    onError: () => toast(t.kbExportFail),
  });
  const importCsv = useMutation({
    mutationFn: () => {
      if (!csvFile) throw new Error("nocsv");
      return api.importKnowledgeCsv({
        fileName: csvFile.name, csv: csvFile.text, mode: csvMode,
      });
    },
    onSuccess: (r) => {
      setCsvFile(null);
      toast(t.kbCsvImportDone(r.imported, r.skipped, r.overwritten, r.invalid));
      invalidate();
    },
    onError: (e) => setFileError(locale === "en" ? t.kbImportFail
      : e instanceof Error && e.message ? e.message : t.kbImportFail),
  });
  return (
    <div className="mx-auto max-w-4xl px-4 pb-10 pt-safe">
      <div className="flex flex-wrap items-center gap-3 pt-5">
        <div>
          <h1 className="text-xl font-bold">{t.kbTitle}</h1>
          {/* v3.2.8：条数改全库口径——此前用筛选后 items.length，
              搜索/分类后副标题误报「共 N 条」与全库总数对不上 */}
          <p className="mt-1 text-sm text-[var(--dim)]">{t.kbSubtitle(q.data?.grandTotal ?? q.data?.items.length ?? 0)}</p>
        </div>
        <span className="ml-auto flex flex-wrap gap-2">
          <button className={ghostCls} disabled={exportCsv.isPending}
            onClick={() => exportCsv.mutate()}>
            {exportCsv.isPending ? t.kbExporting : t.kbExportCsv}
          </button>
          <button className={ghostCls} aria-expanded={showImport} onClick={() => setShowImport((v) => !v)}>{t.kbImport}</button>
          <button className={btnCls} onClick={() => { setEditing(null); setForm({ question: "", answer: "", category: "通用", enabled: true, aliases: "", imageUrl: "", imagePreviewUrl: "" }); setShowForm(true); }}>{t.kbAdd}</button>
        </span>
      </div>
      <KnowledgeLoop kbItems={q.data?.items ?? []} toast={toast} invalidate={invalidate} />
      <AiFlows toast={toast} invalidate={invalidate} />
      {showImport && (
        <section aria-label={t.kbImportTitle} className="mt-4 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div>
            <h2 className="font-semibold">{t.kbImportTitle}</h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{t.kbImportDesc}</p>
          </div>
          <div className="flex gap-1.5" role="tablist" aria-label={t.kbImportMethod}>
            {([["url", t.kbImportUrlTab], ["text", t.kbImportTextTab], ["file", t.kbImportFileTab], ["csv", t.kbImportCsvTab]] as const).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={importTab === k} onClick={() => { setImportTab(k); setImportError(""); setFileError(""); }}
                className={`rounded-full px-3 py-1.5 text-sm ${importTab === k ? "bg-[var(--accent-bg)] font-semibold text-white" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}>{label}</button>
            ))}
          </div>
          {importTab === "url" ? (
            <Field label={t.kbImportUrlLabel}>
              <input {...FIELDS.previewKnowledgeImport.url} type="url" aria-label={t.kbImportUrlLabel} className={inputCls}
                placeholder="https://example.com/help" value={importUrl} onChange={(e) => setImportUrl(e.target.value)} />
            </Field>
          ) : importTab === "text" ? (
            <Field label={t.kbImportTextLabel}>
              <textarea {...FIELDS.previewKnowledgeImport.text} aria-label={t.kbImportTextLabel} className={`${inputCls} resize-none`} rows={8}
                placeholder={t.kbImportTextPh} value={importText} onChange={(e) => setImportText(e.target.value)} />
            </Field>
          ) : importTab === "csv" ? (
            <>
              <Field label={t.kbImportFileLabel}>
                <span className="flex flex-wrap items-center gap-3">
                  <label className={ghostCls}>
                    {t.kbChooseFile}
                    <input type="file" accept=".csv,text/csv" className="hidden"
                      aria-label={t.kbImportCsvTab} onChange={async (e) => {
                        const f = e.target.files?.[0]; e.target.value = "";
                        if (!f) return;
                        if (f.size > 8 * 1024 * 1024) { setFileError(t.kbCsvTooBig); return; }
                        try {
                          setCsvFile({ name: f.name, size: f.size, text: await f.text() });
                          setFileError("");
                        } catch { setFileError(t.kbFileParseFail); }
                      }} />
                  </label>
                  <span className="text-sm text-[var(--dim)]">
                    {csvFile ? `${csvFile.name}（${(csvFile.size / 1024).toFixed(0)} KB）` : t.kbNoFile}
                  </span>
                  <select aria-label={t.kbCsvModeSkip} className={`${inputCls} max-w-60`}
                    value={csvMode}
                    onChange={(e) => setCsvMode(e.target.value as "skip" | "overwrite")}>
                    <option value="skip">{t.kbCsvModeSkip}</option>
                    <option value="overwrite">{t.kbCsvModeOverwrite}</option>
                  </select>
                </span>
              </Field>
              <p className="text-xs leading-relaxed text-[var(--dim)]">{t.kbImportCsvHint}</p>
            </>
          ) : (
            <>
              <Field label={t.kbImportFileLabel}>
                <span className="flex flex-wrap items-center gap-3">
                  <label className={ghostCls}>
                    {t.kbChooseFile}
                    <input type="file" accept=".txt,.md,.docx,.pdf" className="hidden" onChange={async (e) => {
                      const f = e.target.files?.[0]; e.target.value = "";
                      if (!f) return;
                      if (f.size > 2 * 1024 * 1024) { setFileError(t.kbFileTooBig(+(f.size / 1024 / 1024).toFixed(1))); return; }
                      try {
                        const dataBase64 = await readFileAsBase64(f);
                        setImportFile({ name: f.name, size: f.size, dataBase64 });
                        setFileError("");
                      } catch { setFileError(t.kbFileParseFail); }
                    }} />
                  </label>
                  <span className="text-sm text-[var(--dim)]">
                    {importFile ? `${importFile.name}（${(importFile.size / 1024).toFixed(0)} KB）` : t.kbNoFile}
                  </span>
                </span>
              </Field>
              <p className="text-xs leading-relaxed text-[var(--dim)]">{t.kbImportFileHint}</p>
            </>
          )}
          {importTab === "url" && <p className="text-xs text-[var(--dim)]">{t.kbImportUrlHint}</p>}
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-40">
              <Field label={t.kbDraftCategory}>
                <input {...FIELDS.previewKnowledgeImport.category} aria-label={t.kbDraftCategory} className={inputCls}
                  value={importCategory} onChange={(e) => setImportCategory(e.target.value)} />
              </Field>
            </div>
            <button className={`${btnCls} ml-auto`} disabled={importTab === "file" ? parseFile.isPending : importTab === "csv" ? importCsv.isPending : genDrafts.isPending} onClick={startImport}>
              {importTab === "file" ? (parseFile.isPending ? t.kbParsing : t.kbParseFile)
                : importTab === "csv" ? (importCsv.isPending ? t.kbImporting : t.kbCsvImportBtn)
                : (genDrafts.isPending ? t.kbGenerating : t.kbGenDrafts)}
            </button>
          </div>
          {(importTab === "file" || importTab === "csv") && fileError && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{fileError}</p>
          )}
          {importTab === "file" && fileNotice && <p className="text-sm text-[var(--dim)]">{fileNotice}</p>}
          {importTab === "file" && fileEntries.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">{t.kbFileEntriesPending(fileEntries.length, fileSource)}</h3>
              {fileEntries.map((d, i) => (
                <article key={d.key} className="space-y-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface2)] p-3">
                  {d.duplicateOf && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-950 dark:text-amber-300">{t.kbDuplicateBadge}</span>
                      <span className="text-xs text-[var(--dim)]">{t.kbDuplicateOf(d.duplicateOf.question)}</span>
                      <span className="ml-auto flex gap-1.5" role="group" aria-label={t.kbDuplicateBadge}>
                        <button onClick={() => patchFileEntry(d.key, { action: "skip" })}
                          className={`rounded-full px-3 py-1 text-xs ${d.action === "skip" ? "bg-[var(--accent-bg)] font-semibold text-white" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}>{t.kbDupSkip}</button>
                        <button onClick={() => patchFileEntry(d.key, { action: "overwrite" })}
                          className={`rounded-full px-3 py-1 text-xs ${d.action === "overwrite" ? "bg-[var(--accent-bg)] font-semibold text-white" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}>{t.kbDupOverwrite}</button>
                      </span>
                    </div>
                  )}
                  <Field label={t.kbFileEntryQuestion(i + 1)}>
                    <input aria-label={t.kbFileEntryQuestion(i + 1)} className={inputCls}
                      value={d.question} onChange={(e) => patchFileEntry(d.key, { question: e.target.value })} />
                  </Field>
                  <Field label={t.kbFileEntryAnswer(i + 1)}>
                    <textarea aria-label={t.kbFileEntryAnswer(i + 1)} className={`${inputCls} resize-none`} rows={3}
                      value={d.answer} onChange={(e) => patchFileEntry(d.key, { answer: e.target.value })} />
                  </Field>
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="w-36">
                      <Field label={t.kbDraftCategoryItem(i + 1)}>
                        <input aria-label={t.kbDraftCategoryItem(i + 1)} className={inputCls}
                          value={d.category} onChange={(e) => patchFileEntry(d.key, { category: e.target.value })} />
                      </Field>
                    </div>
                    <span className="ml-auto flex gap-2">
                      <button className={ghostCls} onClick={() => setFileEntries((prev) => prev.filter((x) => x.key !== d.key))}>{t.kbDiscard}</button>
                    </span>
                  </div>
                </article>
              ))}
              <div className="flex justify-end">
                <button className={btnCls} disabled={confirmFileImport.isPending} onClick={() => {
                  if (fileEntries.some((e) => e.action !== "skip" && (!e.question.trim() || !e.answer.trim()))) { toast(t.kbNeedQa); return; }
                  confirmFileImport.mutate();
                }}>
                  {confirmFileImport.isPending ? t.kbImporting : t.kbConfirmImport(fileEntries.length)}
                </button>
              </div>
            </div>
          )}
          {(importTab === "file" || importTab === "csv") && (
            <div className="border-t border-[var(--border)] pt-3">
              <h3 className="text-sm font-semibold">{t.kbImportHistory}</h3>
              <input type="search" maxLength={80} aria-label="搜索导入记录" className={`${inputCls} mt-2`}
                placeholder="搜文件名或操作人（服务端全量匹配）"
                value={importHistorySearch} onChange={(e) => setImportHistorySearch(e.target.value)} />
              {historyQ.isLoading
                ? <p className="mt-2 text-sm text-[var(--dim)]">{t.kbHistoryLoading}</p>
                : historyQ.isError
                ? <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">{t.kbUndoFail}</p>
                : (historyQ.data?.items.length ?? 0) === 0
                ? <p className="mt-2 text-sm text-[var(--dim)]">{importHistorySearch.trim() && (historyQ.data?.grandTotal ?? 0) > 0 ? "没有符合搜索的导入记录，换个文件名或操作人试试。" : t.kbImportHistoryEmpty}</p>
                : (
                  <>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">{t.kbUndoImportHint}</p>
                  {historyQ.data?.truncated && (
                    <p className="mt-1 text-xs text-amber-600">当前筛选共 {historyQ.data.total} 批导入记录，可撤销批次优先显示 {historyQ.data.limit} 批，其余更早批次在此不可见，可用上方搜索定位。</p>
                  )}
                  <ul className="mt-2 space-y-2">
                    {historyQ.data!.items.map((h) => (
                      <li key={h.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm leading-relaxed text-[var(--dim)]">
                        <span>
                          {t.kbImportHistoryItem(h.fileName, h.totalEntries, h.imported, h.skipped, h.overwritten, h.operator)}
                          <span className="text-xs"> · {new Date(h.createdAt).toLocaleString(locale === "en" ? "en-US" : "zh-CN")}</span>
                        </span>
                        {h.undoneAt
                          ? <span className="rounded-full bg-[var(--surface2)] px-2 py-0.5 text-xs">{t.kbUndoneBadge(h.undoneBy, h.undoRemoved, h.undoRestored, h.undoKept)}</span>
                          : h.canUndo
                          ? (undoArmingId === h.id
                            ? <button className="rounded-lg bg-red-600 px-3 py-1 text-xs font-medium text-white"
                                disabled={undoImport.isPending}
                                onClick={() => undoImport.mutate(h.id)}>{t.kbUndoImportConfirm}</button>
                            : <button className={`${ghostCls} px-3 py-1 text-xs`}
                                disabled={undoImport.isPending}
                                onClick={() => setUndoArmingId(h.id)}>{t.kbUndoImport}</button>)
                          : h.legacyNoSnapshot
                          ? <span className="text-xs">{t.kbLegacyNoUndo}</span>
                          : null}
                      </li>
                    ))}
                  </ul>
                  </>
                )}
            </div>
          )}
          {importError && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{importError}</p>
          )}
          {importNotice && <p className="text-sm text-[var(--dim)]">{importNotice}</p>}
          {drafts.length > 0 && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">{t.kbDraftsPending(drafts.length, draftSource)}</h3>
              {drafts.map((d, i) => (
                <article key={d.key} className="space-y-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface2)] p-3">
                  <Field label={t.kbDraftQuestion(i + 1)}>
                    <input {...FIELDS.saveKnowledge.question} aria-label={t.kbDraftQuestion(i + 1)} className={inputCls}
                      value={d.question} onChange={(e) => patchDraft(d.key, { question: e.target.value })} />
                  </Field>
                  <Field label={t.kbDraftAnswer(i + 1)}>
                    <textarea {...FIELDS.saveKnowledge.answer} aria-label={t.kbDraftAnswer(i + 1)} className={`${inputCls} resize-none`} rows={3}
                      value={d.answer} onChange={(e) => patchDraft(d.key, { answer: e.target.value })} />
                  </Field>
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="w-36">
                      <Field label={t.kbDraftCategoryItem(i + 1)}>
                        <input {...FIELDS.saveKnowledge.category} aria-label={t.kbDraftCategoryItem(i + 1)} className={inputCls}
                          value={d.category} onChange={(e) => patchDraft(d.key, { category: e.target.value })} />
                      </Field>
                    </div>
                    <span className="ml-auto flex gap-2">
                      <button className={ghostCls} onClick={() => setDrafts((prev) => prev.filter((x) => x.key !== d.key))}>{t.kbDiscard}</button>
                      <button className={btnCls} disabled={confirmDraft.isPending}
                        onClick={() => {
                          if (!d.question.trim() || !d.answer.trim()) { toast(t.kbNeedQa); return; }
                          confirmDraft.mutate(d);
                        }}>{t.kbConfirmAdd}</button>
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
      <input aria-label={t.kbSearchAria} maxLength={100} className={`${inputCls} mt-4`} placeholder={t.kbSearchPh} value={search} onChange={(e) => setSearch(e.target.value)} />
      {categories.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label={t.kbCategoryFilter}>
          {categories.map((c) => (
            <button key={c} role="tab" aria-selected={cat === c} onClick={() => setCat(c)}
              className={`rounded-full px-3 py-1.5 text-sm ${cat === c ? "bg-[var(--accent-bg)] font-semibold text-white" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}>{c === "全部" ? t.allLabel : c}</button>
          ))}
        </div>
      )}
      {showForm && (
        <form className="mt-4 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
          onSubmit={(e) => { e.preventDefault(); if (!form.question.trim() || !form.answer.trim()) { toast(t.kbNeedQa); return; } save.mutate(); }}>
          <Field label={t.kbQuestion}><input {...FIELDS.saveKnowledge.question} aria-label={t.kbQuestion} className={inputCls} value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} placeholder={t.kbQuestionPh} required /></Field>
          <Field label={t.kbAnswer}><textarea {...FIELDS.saveKnowledge.answer} aria-label={t.kbAnswer} className={`${inputCls} resize-none`} rows={3} value={form.answer} onChange={(e) => setForm({ ...form, answer: e.target.value })} required /></Field>
          <Field label="别名问法（最多 5 条，用、分隔；问题与别名问法全库不能与其它条目重复）"><input aria-label="别名问法" className={inputCls} value={form.aliases} onChange={(e) => setForm({ ...form, aliases: e.target.value })} placeholder="如：怎么退货、退货流程" /></Field>
          <Field label="图片附件（AI 命中本条作答时主动发出，JPG/PNG/WebP/GIF ≤5MB）">
            <span className="flex flex-wrap items-center gap-3">
              {form.imagePreviewUrl
                ? <img src={form.imagePreviewUrl} alt="FAQ 图片附件预览" className="h-16 w-16 rounded-lg border border-[var(--border)] object-cover" />
                : <span className="text-sm text-[var(--dim)]">暂无图片附件</span>}
              <label className={ghostCls}>
                {form.imageUrl ? "更换图片" : "上传图片"}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden"
                  aria-label="上传 FAQ 图片附件" onChange={async (e) => {
                    const file = e.target.files?.[0]; e.target.value = "";
                    if (!file) return;
                    try {
                      const { dataBase64, mimeType } = await fileToBase64(file);
                      const r = await api.uploadKnowledgeImage({ dataBase64,
                        mimeType: mimeType as "image/jpeg" | "image/png" | "image/webp" | "image/gif" });
                      setForm((prev) => ({ ...prev, imageUrl: r.imageUrl, imagePreviewUrl: r.imagePreviewUrl }));
                      toast("图片附件已上传，保存本条后生效");
                    } catch (err) {
                      toast(err instanceof Error && err.message ? err.message : "图片上传失败");
                    }
                  }} />
              </label>
              {form.imageUrl && (
                <button type="button" className={ghostCls}
                  onClick={() => setForm({ ...form, imageUrl: "", imagePreviewUrl: "" })}>移除附件</button>
              )}
            </span>
          </Field>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-40"><Field label={t.kbCategory}><input {...FIELDS.saveKnowledge.category} aria-label={t.kbCategory} className={inputCls} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></Field></div>
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />{t.kbEnable}
            </label>
            <div className="ml-auto flex gap-2">
              <button type="button" className={ghostCls} onClick={() => setShowForm(false)}>{t.cancel}</button>
              <button type="submit" className={btnCls} disabled={save.isPending}>{t.save}</button>
            </div>
          </div>
        </form>
      )}
      <div className="mt-4 space-y-2">
        {q.isLoading
          ? <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]"><SkeletonRows rows={5} label={t.kbLoading} /></div>
          : q.isError
          ? <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]"><ErrorState text="知识库加载失败，请检查网络后重试。" onRetry={() => void q.refetch()} /></div>
          : items.length === 0
          ? <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
              <Empty image={emptyKnowledgeImg} imageAlt="在图书馆查阅书籍" text={(q.data?.grandTotal ?? 0) === 0 ? t.kbEmpty : t.kbNoMatch}
                action={(q.data?.grandTotal ?? 0) === 0 ? <StarterButton toast={toast} invalidate={invalidate} /> : undefined} />
            </div>
          : items.map((k) => (
            <article key={k.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">{k.question}</h2>
                <span className="rounded-full bg-[var(--surface2)] px-2 py-0.5 text-xs text-[var(--dim)]">{k.category}</span>
                {k.isDemo && <DemoBadge template />}
                <span className={`rounded-full px-2 py-0.5 text-xs ${k.enabled ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>{k.enabled ? t.kbEnabledBadge : t.kbDisabledBadge}</span>
                <span className="text-xs text-[var(--dim)] num">{t.kbHits(k.hits)}</span>
                <span className="ml-auto flex flex-wrap gap-2">
                  <button className={ghostCls} onClick={() => toggle.mutate(k)}>{k.enabled ? t.kbDisable : t.kbEnable}</button>
                  <button className={ghostCls} onClick={() => { setEditing(k); setForm({ question: k.question, answer: k.answer, category: k.category, enabled: k.enabled, aliases: k.aliases.join("、"), imageUrl: k.imageUrl, imagePreviewUrl: k.imagePreviewUrl }); setShowForm(true); }}>{t.edit}</button>
                  <ConfirmDelete onConfirm={() => del.mutate(k.id)} />
                </span>
              </div>
              {k.aliases.length > 0 && <p className="mt-1 text-xs text-[var(--dim)]">别名问法：{k.aliases.join("、")}</p>}
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[var(--dim)]">{k.answer}</p>
              {k.imageUrl && (
                <p className="mt-2 flex items-center gap-2 text-xs text-[var(--dim)]">
                  {k.imagePreviewUrl && <img src={k.imagePreviewUrl} alt="FAQ 图片附件" className="h-12 w-12 rounded-lg border border-[var(--border)] object-cover" />}
                  <span>图片附件：AI 命中本条作答时主动发出</span>
                </p>
              )}
            </article>))}
      </div>
    </div>
  );
}

/* ---------------- 工单 ---------------- */
const TICKET_FLOW: Ticket["status"][] = ["待处理", "处理中", "已解决", "已关闭"];
const TICKET_EVENT_LABEL: Record<Ticket["events"][number]["type"], string> = {
  create: "创建", claim: "认领", transfer: "转交", status: "状态变更", note: "备注",
};
function Tickets({ settings, currentUser, toast, invalidate }: { settings: Settings; currentUser: CurrentUser; toast: (t: string) => void; invalidate: () => void }) {
  const { t: str } = useLocale();
  // 当前登录客服以会话账号为准（与工作台接待口径一致）
  const currentAgent = currentUser.agentName;
  const [filter, setFilter] = useState("全部");
  const [showDemo, setShowDemo] = useState(false);
  const [search, setSearch] = useState("");
  /* v3.0.1：筛选/搜索/演示开关下推服务端——此前只在 300 窗口
     内过滤，更早工单筛选/搜索查不到。 */
  const q = useQuery({
    queryKey: ["tickets", filter, search.trim(), showDemo],
    queryFn: () => api.listTickets({
      ...(filter !== "全部" ? { status: filter as Ticket["status"] } : {}),
      search: search.trim(), includeDemo: showDemo,
    }),
  });
  const [editing, setEditing] = useState<Ticket | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  // 备注草稿按工单独立保存，切换展开其他工单不会清空正在输入的备注
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [form, setForm] = useState({ title: "", description: "", contact: "", priority: "普通" as Ticket["priority"], status: "待处理" as Ticket["status"] });
  const errToast = (fallback: string) => (e: unknown) => toast(e instanceof Error && e.message ? e.message : fallback);
  // v2.8.3 工单负责人权限口径（与服务端一致）：管理员/负责人/未认领可处理
  const canHandleTicket = (t: Ticket) => currentUser.role === "admin"
    || !t.owner || t.owner === currentAgent;
  const saveKeyRef = useRef<RequestKeySlot>(null);
  const save = useMutation({
    mutationFn: () => api.saveTicket({ id: editing?.id, ...form, conversationId: editing?.conversationId ?? null, agentName: currentAgent,
      ...(editing ? {} : { clientRequestId: requestKeyFor(saveKeyRef,
        `ticket:${form.title}|${form.description}|${form.contact}|${form.priority}|${form.status}`) }) }),
    onSuccess: () => { saveKeyRef.current = null; toast("工单已保存"); setShowForm(false); setEditing(null); invalidate(); },
    onError: errToast("保存失败"),
  });
  const del = useMutation({ mutationFn: (id: number) => api.deleteTicket({ id }), onSuccess: () => { toast("工单已删除"); invalidate(); }, onError: (e) => { toast(e instanceof Error && e.message ? e.message : "删除工单失败，请重试"); invalidate(); } });
  /* v3.3.6 工单 CSV 往返（管理员）：此前工单无导出/导入入口，
     换服务器/备份/迁入旧工单只能拷库或手抄。导出按当前筛选/
     搜索/演示开关；导回整份重试自动跳过已导入，不重复建单。 */
  const [ticketCsv, setTicketCsv] = useState<{ name: string; size: number; text: string } | null>(null);
  const exportTickets = useMutation({
    mutationFn: () => api.exportTicketsCsv({
      ...(filter !== "全部" ? { status: filter as Ticket["status"] } : {}),
      search: search.trim(), includeDemo: showDemo,
    }),
    onSuccess: (r) => {
      downloadCsvFile(r.filename, r.csv);
      toast(r.truncated
        ? `已导出 ${r.count} 张工单（已达 5000 张上限，请缩小筛选再导出剩余部分）`
        : `已导出 ${r.count} 张工单`);
    },
    onError: errToast("导出失败，请重试"),
  });
  const importTickets = useMutation({
    mutationFn: () => {
      if (!ticketCsv) throw new Error("请先选择工单 CSV 文件");
      return api.importTicketsCsv({ csv: ticketCsv.text });
    },
    onSuccess: (r) => {
      setTicketCsv(null);
      toast(`工单导入完成：新增 ${r.imported} 张`
        + (r.skipped ? `，已存在跳过 ${r.skipped} 张` : "")
        + (r.invalid ? `，无效行 ${r.invalid} 行` : "")
        + (r.ownerCleared ? `，负责人不在团队中或账号已停用改为未认领 ${r.ownerCleared} 张` : ""));
      invalidate();
    },
    onError: errToast("导入失败，请重试"),
  });
  const claim = useMutation({
    mutationFn: (t: Ticket) => api.claimTicket({ id: t.id, agentName: currentAgent }),
    onSuccess: () => { toast("已认领，你是这张工单的负责人"); invalidate(); },
    onError: (e) => { errToast("认领失败")(e); invalidate(); },
  });
  const transfer = useMutation({
    mutationFn: (v: { t: Ticket; toAgent: string }) => api.transferTicket({ id: v.t.id, agentName: currentAgent, toAgent: v.toAgent }),
    onSuccess: (_r, v) => { toast(`已转交给 ${v.toAgent}，已发站内通知提醒处理`); invalidate(); },
    onError: (e) => { errToast("转交失败")(e); invalidate(); },
  });
  const addNote = useMutation({
    mutationFn: (v: { ticket: Ticket; body: string }) => api.addTicketNote({ id: v.ticket.id, agentName: currentAgent, body: v.body }),
    onSuccess: (_r, v) => {
      toast("备注已添加");
      setNoteDrafts((prev) => ({ ...prev, [v.ticket.id]: "" }));
      invalidate();
    },
    onError: errToast("备注添加失败"),
  });
  const priRank: Record<string, number> = { 紧急: 0, 高: 1, 普通: 2, 低: 3 };
  const demoCount = q.data?.demoTotal
    ?? (q.data?.items ?? []).filter((t) => t.isDemo).length;
  /* v3.0.9：搜索只走服务端——此前前端再用未 trim、大小写敏感
     的 includes 二次过滤，服务端 lower 匹配到的工单（如搜大写
     英文/带空格）会被前端误杀、误报没有符合筛选的工单。 */
  const items = (q.data?.items ?? [])
    .filter((t) => (showDemo || !t.isDemo) && (filter === "全部" || t.status === filter))
    .sort((a, b) => {
      const openA = a.status === "待处理" || a.status === "处理中" ? 0 : 1;
      const openB = b.status === "待处理" || b.status === "处理中" ? 0 : 1;
      /* v3.2.7：同优先级同更新时刻补 id 次序键（与服务端窗口序一致）。 */
      return openA - openB || (priRank[a.priority] ?? 2) - (priRank[b.priority] ?? 2)
        || b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id;
    });
  const quickStatus = useMutation({
    mutationFn: (t: Ticket & { next: Ticket["status"] }) =>
      api.updateTicketStatus({ id: t.id, status: t.next, agentName: currentAgent }),
    onSuccess: (_r, t) => { toast(`工单已改为「${t.next}」`); invalidate(); },
    onError: (e) => { errToast("操作失败")(e); invalidate(); },
  });
  const priStyle: Record<string, { fg: string; bg: string }> = { 低: { fg: "var(--dim)", bg: "var(--surface2)" }, 普通: { fg: "var(--info)", bg: "var(--info-soft)" }, 高: { fg: "var(--warning)", bg: "var(--warning-soft)" }, 紧急: { fg: "var(--danger)", bg: "var(--danger-soft)" } };
  return (
    <div className="mx-auto max-w-4xl px-4 pb-10 pt-safe">
      <div className="flex flex-wrap items-center gap-3 pt-5">
        <div>
          <h1 className="text-xl font-bold">{str.navTickets}</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">{str.ticketsSubtitle}</p>
        </div>
        <span className="ml-auto flex flex-wrap gap-2">
          {currentUser.role === "admin" && (
            <>
              <button className={ghostCls} disabled={exportTickets.isPending}
                onClick={() => exportTickets.mutate()}>
                {exportTickets.isPending ? "导出中…" : "导出 CSV"}
              </button>
              <label className={`${ghostCls} cursor-pointer`}>
                导入 CSV
                <input type="file" accept=".csv,text/csv" className="hidden"
                  aria-label="选择工单导入文件" onChange={async (e) => {
                    const f = e.target.files?.[0]; e.target.value = "";
                    if (!f) return;
                    if (f.size > 8 * 1024 * 1024) { toast("工单文件超过 8MB，请拆分后分次导入"); return; }
                    try {
                      setTicketCsv({ name: f.name, size: f.size, text: await f.text() });
                    } catch { toast("文件读取失败，请重新选择"); }
                  }} />
              </label>
            </>
          )}
          <button className={btnCls} onClick={() => { setEditing(null); setForm({ title: "", description: "", contact: "", priority: "普通", status: "待处理" }); setShowForm(true); }}>新建工单</button>
        </span>
      </div>
      {ticketCsv && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface2)]/60 px-3 py-2.5" role="status">
          <p className="text-sm">
            待导入 {ticketCsv.name}（{(ticketCsv.size / 1024).toFixed(0)} KB）：
            与已有工单全字段相同的自动跳过，负责人不在团队中或账号已停用改为未认领，
            工单编号/关联对话不认、SLA 按导入时刻重算。
          </p>
          <span className="ml-auto flex gap-2">
            <button className={ghostCls} onClick={() => setTicketCsv(null)}>取消</button>
            <button className={btnCls} disabled={importTickets.isPending}
              onClick={() => importTickets.mutate()}>
              {importTickets.isPending ? "导入中…" : "开始导入"}
            </button>
          </span>
        </div>
      )}
      <input aria-label="搜索工单" className={`${inputCls} mt-4`} placeholder="搜索标题 / 描述 / 联系方式 / 负责人" value={search} onChange={(e) => setSearch(e.target.value)} />
      <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">关联对话的工单状态变更（处理中/已解决/已关闭）会同步到访客会话，访客在聊天窗能看到工单进度（只报工单号与状态，不带标题、负责人与处理备注）；演示工单与低分评价内部跟进工单不回流访客。</p>
      {demoCount > 0 && (
        <label className="mt-3 flex items-center gap-2 text-sm text-[var(--dim)]">
          <input type="checkbox" checked={showDemo} onChange={(e) => setShowDemo(e.target.checked)} />
          显示演示工单（{demoCount} 条，默认隐藏且不计入统计）
        </label>
      )}
      {q.data?.truncated && (
        <p role="status" className="mt-3 rounded-xl bg-amber-500/10 px-3 py-2 text-sm leading-relaxed text-amber-800 dark:text-amber-200">
          当前筛选/搜索共匹配 {q.data.total} 张工单，列表待处理/处理中优先显示 {q.data.limit} 张（待处理/处理中共 {q.data.openTotal} 张，已解决/已关闭不计）；
          筛选与搜索已在服务端全量匹配，更早的匹配工单在此不可见，可缩小筛选范围查看。
        </p>
      )}
      {q.data?.eventsTruncated && (
        <p role="status" className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
          本页工单处理记录较多，每张工单时间线仅保留最近 100 条，更早记录未显示。
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="工单状态筛选">
        {["全部", "待处理", "处理中", "已解决", "已关闭"].map((s) => (
          <button key={s} role="tab" aria-selected={filter === s} onClick={() => setFilter(s)}
            className={`rounded-full px-3 py-1.5 text-sm ${filter === s ? "bg-[var(--accent-bg)] font-semibold text-white" : "bg-[var(--surface)] text-[var(--dim)] border border-[var(--border)]"}`}>{s}</button>
        ))}
      </div>
      {showForm && (
        <form className="mt-4 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
          onSubmit={(e) => { e.preventDefault(); if (!form.title.trim()) { toast("请填写工单标题"); return; } save.mutate(); }}>
          <Field label="标题"><input {...FIELDS.saveTicket.title} aria-label="工单标题" className={inputCls} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></Field>
          <Field label="描述"><textarea {...FIELDS.saveTicket.description} aria-label="工单描述" className={`${inputCls} resize-none`} rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="联系方式"><input {...FIELDS.saveTicket.contact} aria-label="工单联系方式" className={inputCls} value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} /></Field>
            <Field label="优先级">
              <select aria-label="优先级" className={inputCls} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Ticket["priority"] })}>
                {["低", "普通", "高", "紧急"].map((p) => <option key={p}>{p}</option>)}
              </select>
            </Field>
            <Field label="状态（只能向前流转，不可回退）">
              <select aria-label="工单状态" className={inputCls} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as Ticket["status"] })}>
                {TICKET_FLOW.filter((p) => !editing || TICKET_FLOW.indexOf(p) >= TICKET_FLOW.indexOf(editing.status))
                  .map((p) => <option key={p}>{p}</option>)}
              </select>
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className={ghostCls} onClick={() => setShowForm(false)}>取消</button>
            <button type="submit" className={btnCls} disabled={save.isPending}>保存工单</button>
          </div>
        </form>
      )}
      <div className="mt-4 space-y-2">
        {q.isLoading
          ? <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]"><SkeletonRows rows={5} label="正在加载工单…" /></div>
          : q.isError
          ? <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]"><ErrorState text="工单加载失败，请检查网络后重试。" onRetry={() => void q.refetch()} /></div>
          : items.length === 0
          ? <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]"><Empty image={emptyTicketPng} imageAlt="小聚工单空状态" text={(q.data?.items.length ?? 0) === 0 ? "暂无工单。访客留言会自动生成工单，也可点右上角新建。" : demoCount > 0 && !showDemo && items.length === 0 && (q.data?.items ?? []).every((t) => t.isDemo) ? "暂无真实工单，演示工单已默认隐藏，勾选上方「显示演示工单」可查看。" : "没有符合筛选的工单。"} /></div>
          : items.map((t) => (
            <article key={t.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded px-1.5 py-0.5 text-xs font-semibold" style={{ background: (priStyle[t.priority] ?? { fg: "var(--info)", bg: "var(--info-soft)" }).bg, color: (priStyle[t.priority] ?? { fg: "var(--info)", bg: "var(--info-soft)" }).fg }}>{t.priority}</span>
                <h2 className="font-semibold">{t.title}</h2>
                {t.source === "off_hours" && <Pill tone="violet">非工作时间留言</Pill>}
                {t.source === "low_rating" && <Pill tone="red">低分评价跟进</Pill>}
                {t.isDemo && <DemoBadge />}
                <label className="sr-only" htmlFor={`ticket-status-${t.id}`}>工单状态</label>
                <select id={`ticket-status-${t.id}`} aria-label={`修改工单状态 ${t.title}`}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-xs disabled:opacity-60"
                  disabled={t.status === "已关闭" || quickStatus.isPending || !canHandleTicket(t)}
                  title="状态只能按待处理→处理中→已解决→已关闭向前流转，不可回退"
                  value={t.status} onChange={(e) => quickStatus.mutate({ ...t, next: e.target.value as Ticket["status"] })}>
                  {TICKET_FLOW.filter((x) => TICKET_FLOW.indexOf(x) >= TICKET_FLOW.indexOf(t.status))
                    .map((x) => <option key={x}>{x}</option>)}
                </select>
                <span className="ml-auto flex flex-wrap gap-2">
                  <button className={ghostCls} aria-expanded={expandedId === t.id}
                    onClick={() => setExpandedId(expandedId === t.id ? null : t.id)}>
                    {expandedId === t.id ? "收起详情" : `详情${t.events.length ? ` · 处理记录 ${t.events.length}` : ""}`}
                  </button>
                  {canHandleTicket(t) && <button className={ghostCls} onClick={() => { setEditing(t); setForm({ title: t.title, description: t.description, contact: t.contact, priority: t.priority, status: t.status }); setShowForm(true); }}>编辑</button>}
                  {currentUser.role === "admin" && <ConfirmDelete onConfirm={() => del.mutate(t.id)} />}
                </span>
              </div>
              {t.description && <p className="mt-2 whitespace-pre-wrap text-sm text-[var(--dim)]">{t.description}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                {!t.owner ? (
                  <>
                    <span className="text-[var(--dim)]">负责人：未认领</span>
                    {t.status !== "已关闭" && (
                      <button className={btnCls} disabled={claim.isPending}
                        aria-label={`认领工单 ${t.title}`} onClick={() => claim.mutate(t)}>
                        认领
                      </button>
                    )}
                  </>
                ) : t.owner === currentAgent ? (
                  <>
                    <span>负责人：<strong>{t.owner}</strong>（我）</span>
                    {t.status !== "已关闭" && settings.agents.some((a) => a.name !== currentAgent) && (
                      <>
                        <label className="sr-only" htmlFor={`ticket-transfer-${t.id}`}>转交给其他客服</label>
                        <select id={`ticket-transfer-${t.id}`} aria-label={`转交工单 ${t.title} 给其他客服`}
                          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm disabled:opacity-50"
                          disabled={transfer.isPending || t.isDemo} value=""
                          title={t.isDemo ? "演示工单不能转交，请自己认领练习" : "转交成功会给对方发站内通知提醒处理"}
                          onChange={(e) => { if (e.target.value) transfer.mutate({ t, toAgent: e.target.value }); }}>
                          <option value="">{t.isDemo ? "演示工单不能转交" : "转交给…"}</option>
                          {settings.agents.filter((a) => a.name !== currentAgent)
                            .map((a) => <option key={a.name} value={a.name}>{a.name}{a.group ? `（${a.group}）` : ""}</option>)}
                        </select>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <span className="rounded-full bg-[var(--surface2)] px-2.5 py-1 text-xs font-medium text-[var(--dim)]">
                      已被 {t.owner} 认领
                    </span>
                    {currentUser.role === "admin" && t.status !== "已关闭" && settings.agents.some((a) => a.name !== t.owner) && (
                      <>
                        <label className="sr-only" htmlFor={`ticket-transfer-${t.id}`}>转交给其他客服</label>
                        <select id={`ticket-transfer-${t.id}`} aria-label={`转交工单 ${t.title} 给其他客服`}
                          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm disabled:opacity-50"
                          disabled={transfer.isPending || t.isDemo} value=""
                          title={t.isDemo ? "演示工单不能转交，请自己认领练习" : "转交成功会给对方发站内通知提醒处理"}
                          onChange={(e) => { if (e.target.value) transfer.mutate({ t, toAgent: e.target.value }); }}>
                          <option value="">{t.isDemo ? "演示工单不能转交" : "管理员转交给…"}</option>
                          {settings.agents.filter((a) => a.name !== t.owner)
                            .map((a) => <option key={a.name} value={a.name}>{a.name}{a.group ? `（${a.group}）` : ""}</option>)}
                        </select>
                      </>
                    )}
                  </>
                )}
              </div>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--dim)]">
                <SlaPill ticket={t} />
                {ticketSlaDue(t)
                  ? <span className="num">{ticketSlaDue(t)?.label} {fmtTime(ticketSlaDue(t)?.at ?? "")}</span>
                  : <span>无 SLA 到期时间</span>}
              </p>
              <p className="mt-2 text-xs text-[var(--dim)]">{t.contact && `联系方式 ${t.contact} · `}创建于 {fmtTime(t.createdAt)}{t.conversationId ? ` · 来自对话 #${t.conversationId}` : ""}</p>
              {expandedId === t.id && (
                <div className="mt-4 border-t border-[var(--border)] pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold">SLA</h3>
                    <SlaPill ticket={t} />
                  </div>
                  <dl className="mt-2 grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-3">
                    <div className="rounded-lg bg-[var(--surface2)] px-3 py-2">
                      <dt className="text-xs text-[var(--dim)]">首次响应到期</dt>
                      <dd className="mt-0.5 font-medium num">{t.slaFirstResponseDueAt ? fmtTime(t.slaFirstResponseDueAt) : "未设置"}</dd>
                    </div>
                    <div className="rounded-lg bg-[var(--surface2)] px-3 py-2">
                      <dt className="text-xs text-[var(--dim)]">解决到期</dt>
                      <dd className="mt-0.5 font-medium num">{t.slaResolveDueAt ? fmtTime(t.slaResolveDueAt) : "未设置"}</dd>
                    </div>
                    <div className="rounded-lg bg-[var(--surface2)] px-3 py-2">
                      <dt className="text-xs text-[var(--dim)]">首次响应时间</dt>
                      <dd className="mt-0.5 font-medium num">{t.slaFirstResponseAt ? fmtTime(t.slaFirstResponseAt) : "尚未响应"}</dd>
                    </div>
                  </dl>
                  <p className="mt-1.5 text-xs text-[var(--dim)]">首次响应以客服在关联对话的首次人工回复为准（文本、图片、表情与宏回复均算）；认领、转交、状态变更与备注是内部动作，不算首次响应。</p>
                  <h3 className="mt-4 text-sm font-semibold">处理记录</h3>
                  {t.events.length === 0 ? (
                    <p className="mt-2 text-sm text-[var(--dim)]">暂无处理记录。认领、转交、状态变更和备注都会记在这里。</p>
                  ) : (
                    <ol className="relative ml-1.5 mt-3 space-y-4 border-l border-[var(--border)] pl-5">
                      {t.events.map((e) => (
                        <li key={e.id} className="relative">
                          <span aria-hidden className="absolute -left-[25px] top-1.5 h-2 w-2 rounded-full bg-[var(--accent)]" />
                          <p className="text-sm">
                            <span className="mr-1.5 rounded bg-[var(--surface2)] px-1.5 py-0.5 text-xs font-medium text-[var(--dim)]">{TICKET_EVENT_LABEL[e.type]}</span>
                            <strong>{e.operator || "客服"}</strong>
                            <span className="ml-2 text-xs text-[var(--dim)]">{fmtTime(e.createdAt)}</span>
                          </p>
                          <p className="mt-0.5 whitespace-pre-wrap text-sm text-[var(--dim)]">{e.detail}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                  {canHandleTicket(t) ? (
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <input {...FIELDS.addTicketNote.body} aria-label={`给工单 ${t.title} 添加备注`}
                      className={inputCls} placeholder="添加备注，如：已电话联系客户，等待回复"
                      value={noteDrafts[t.id] ?? ""}
                      onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); const body = (noteDrafts[t.id] ?? "").trim(); if (body) addNote.mutate({ ticket: t, body }); else toast("请先填写备注内容"); } }} />
                    <button className={`${btnCls} shrink-0`} disabled={addNote.isPending}
                      onClick={() => { const body = (noteDrafts[t.id] ?? "").trim(); if (!body) { toast("请先填写备注内容"); return; } addNote.mutate({ ticket: t, body }); }}>
                      添加备注
                    </button>
                  </div>
                  ) : (
                    <p className="mt-4 text-sm text-[var(--dim)]">已被 {t.owner} 认领，只有负责人或管理员可以备注与处理这张工单。</p>
                  )}
                </div>
              )}
            </article>))}
      </div>
    </div>
  );
}

/* 客户时间线：按联系方式或会员 ID 汇总会话 / 工单 / 评价事件，时间倒序 */
const TIMELINE_TYPE_LABEL: Record<string, string> = {
  conversation_created: "发起对话",
  conversation_closed: "对话结束",
  conversation_rated: "满意度评价",
  ticket_created: "创建工单",
  ticket_status: "工单状态",
  ticket_claim: "工单认领",
  ticket_transfer: "工单转交",
  ticket_note: "工单备注",
};
function CustomerTimeline({ customerKey }: { customerKey: string }) {
  const { locale } = useLocale();
  const q = useQuery({
    queryKey: ["customerTimeline", customerKey],
    queryFn: () => api.getCustomerTimeline({ customerKey }),
    enabled: customerKey !== "",
  });
  if (!customerKey) {
    return <p className="text-sm text-[var(--dim)]">该客户暂无联系方式或会员标识，无法汇总时间线。访客留下联系方式后，这里会按时间倒序展示其会话、工单与评价。</p>;
  }
  if (q.isLoading) return <SkeletonRows rows={2} label="正在加载时间线…" />;
  if (q.isError) {
    return <ErrorState compact text="时间线加载失败，请检查网络后重试。" onRetry={() => void q.refetch()} />;
  }
  const events = q.data?.events ?? [];
  if (events.length === 0) return <p className="text-sm text-[var(--dim)]">暂无时间线事件。</p>;
  return (
    <>
    {q.data?.truncated && (
      <p className="mb-2 text-[11px] text-[var(--dim)] num">
        共 {q.data.total} 条时间线事件，此处显示最近 {q.data.limit} 条，更早事件在此不可见
      </p>
    )}
    <ol className="relative ml-1.5 space-y-3 border-l border-[var(--border)] pl-5">
      {events.map((e, i) => (
        <li key={`${e.at}-${i}`} className="relative">
          <span aria-hidden className="absolute -left-[25px] top-1.5 h-2 w-2 rounded-full bg-[var(--accent)]" />
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <Pill tone={e.type.startsWith("ticket") ? "amber" : e.type === "conversation_rated" ? "green" : "blue"}>
              {TIMELINE_TYPE_LABEL[e.type] ?? e.type}
            </Pill>
            <span className="min-w-0 break-words">{e.summary}</span>
            <span className="text-xs text-[var(--dim)] num">{fmtTime(e.at, locale)}</span>
          </p>
        </li>
      ))}
    </ol>
    </>
  );
}

/* ---------------- 客户 ----------------
   客户管理（v2.2.0）：服务端按客户标识聚合（会员标识 > 联系方式 > 访客名），
   列表/搜索/按自定义字段筛选（专业版）/详情画像（历史会话、工单、
   满意度、标签、字段填写）。 */
function Customers({ settings, currentUser, open, toast, invalidate }: {
  settings: Settings; currentUser: CurrentUser; open: (id: number) => void;
  toast: (t: string) => void; invalidate: () => void;
}) {
  const { t, locale } = useLocale();
  const pro = settings.licence.proFeatures;
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const [fieldId, setFieldId] = useState(0);
  const [fieldValue, setFieldValue] = useState("");
  const [debouncedFieldValue, setDebouncedFieldValue] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedFieldValue(fieldValue.trim()), 300);
    return () => clearTimeout(timer);
  }, [fieldValue]);
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const defsQ = useQuery({ queryKey: ["customerFieldDefs"], queryFn: () => api.listCustomerFieldDefs({}) });
  const defs = (defsQ.data?.items ?? []).filter((d) => d.enabled);
  const filterDef = defs.find((d) => d.id === fieldId);
  const listQ = useQuery({
    queryKey: ["customers", debouncedSearch, fieldId, debouncedFieldValue],
    queryFn: () => api.listCustomers({
      search: debouncedSearch, fieldId, fieldValue: debouncedFieldValue, limit: 200,
    }),
  });
  const setMember = useMutation({
    mutationFn: (args: { name: string; level: number }) => api.setMemberLevel(args),
    onSuccess: () => { toast("会员等级已保存"); invalidate(); },
    /* v3.7.1：等级保存失败明示服务端原因，不只弹通用失败 */
    onError: (e) => toast(e instanceof Error && e.message ? e.message : t.opFail),
  });
  /* v3.3.7 客户名单 CSV 往返（管理员）：此前客户名单无导出/
     导入入口，回访名单/迁 CRM/批量改等级字段标签只能逐个手
     抄手改。导出按当前搜索/字段筛选；导回只更新已有客户档
     案（等级/标签追加/字段值），无对话客户不建假客户。 */
  const errToast = (fallback: string) => (e: unknown) => toast(e instanceof Error && e.message ? e.message : fallback);
  const [customerCsv, setCustomerCsv] = useState<{ name: string; size: number; text: string } | null>(null);
  const exportCustomers = useMutation({
    mutationFn: () => api.exportCustomersCsv({
      search: debouncedSearch, fieldId, fieldValue: debouncedFieldValue,
    }),
    onSuccess: (r) => {
      downloadCsvFile(r.filename, r.csv);
      toast(r.truncated
        ? `已导出 ${r.count} 位客户（已达 5000 位上限，请缩小筛选再导出剩余部分）`
        : `已导出 ${r.count} 位客户`);
    },
    onError: errToast("导出失败，请重试"),
  });
  const importCustomers = useMutation({
    mutationFn: () => {
      if (!customerCsv) throw new Error("请先选择客户 CSV 文件");
      return api.importCustomersCsv({ csv: customerCsv.text });
    },
    onSuccess: (r) => {
      setCustomerCsv(null);
      toast(`客户档案导入完成：更新 ${r.updated} 位`
        + (r.unchanged ? `，无变化 ${r.unchanged} 位` : "")
        + (r.notFound ? `，无对话未建档跳过 ${r.notFound} 位` : "")
        + (r.invalid ? `，无效/重名无法定位 ${r.invalid} 行` : "")
        + (r.fieldValuesSkipped ? `，标准版字段值跳过 ${r.fieldValuesSkipped} 个` : ""));
      invalidate();
    },
    onError: errToast("导入失败，请重试"),
  });
  const rows = listQ.data?.items ?? [];
  return (
    <div className="mx-auto max-w-4xl px-4 pb-10 pt-safe">
      <div className="flex flex-wrap items-start gap-3 pt-5">
        <div className="min-w-0">
        <h1 className="text-xl font-bold">{t.navCustomers}</h1>
        <p className="mt-1 text-sm text-[var(--dim)]">
          按会员标识 / 联系方式聚合客户（手机号 +86/分隔/全角半角/零宽写法视为同一号码，会员标识与访客名大小写/全角半角/零宽不敏感；都没有时按访客名，同名可能合并）。点「详情画像」看历史会话、工单、满意度与标签。
        </p>
        </div>
        {currentUser.role === "admin" && (
          <span className="ml-auto flex shrink-0 flex-wrap gap-2">
            <button className={ghostCls} disabled={exportCustomers.isPending}
              onClick={() => exportCustomers.mutate()}>
              {exportCustomers.isPending ? "导出中…" : "导出 CSV"}
            </button>
            <label className={`${ghostCls} cursor-pointer`}>
              导入 CSV
              <input type="file" accept=".csv,text/csv" className="hidden"
                aria-label="选择客户导入文件" onChange={async (e) => {
                  const f = e.target.files?.[0]; e.target.value = "";
                  if (!f) return;
                  if (f.size > 8 * 1024 * 1024) { toast("客户文件超过 8MB，请拆分后分次导入"); return; }
                  try {
                    setCustomerCsv({ name: f.name, size: f.size, text: await f.text() });
                  } catch { toast("文件读取失败，请重新选择"); }
                }} />
            </label>
          </span>
        )}
      </div>
      {customerCsv && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface2)]/60 px-3 py-2.5" role="status">
          <p className="text-sm">
            待导入 {customerCsv.name}（{(customerCsv.size / 1024).toFixed(0)} KB）：
            按会员标识/联系方式/姓名定位已有客户，只更新会员等级、标签（追加合并）与自定义字段值；
            会话数/满意度等统计列不认，无对话的客户不建假客户、如实计数跳过。
          </p>
          <span className="ml-auto flex gap-2">
            <button className={ghostCls} onClick={() => setCustomerCsv(null)}>取消</button>
            <button className={btnCls} disabled={importCustomers.isPending}
              onClick={() => importCustomers.mutate()}>
              {importCustomers.isPending ? "导入中…" : "开始导入"}
            </button>
          </span>
        </div>
      )}
      <input type="search" maxLength={80} aria-label={t.custSearchAria} className={`${inputCls} mt-4`} placeholder="搜索姓名、联系方式、会员标识、标签或字段值"
        value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
          按字段筛选
          <select aria-label="按自定义字段筛选" disabled={!pro || defs.length === 0}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--text)] disabled:opacity-50"
            value={fieldId}
            onChange={(e) => { setFieldId(Number(e.target.value)); setFieldValue(""); }}>
            <option value={0}>全部字段</option>
            {defs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        {filterDef?.type === "select" ? (
          <select aria-label="字段筛选值" disabled={!pro}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--text)] disabled:opacity-50"
            value={fieldValue} onChange={(e) => setFieldValue(e.target.value)}>
            <option value="">全部选项</option>
            {filterDef.options.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        ) : filterDef ? (
          <input aria-label="字段筛选值" disabled={!pro}
            className="w-44 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--text)] disabled:opacity-50"
            placeholder={filterDef.type === "number" ? "输入数字精确匹配" : "输入文字包含匹配"}
            value={fieldValue} onChange={(e) => setFieldValue(e.target.value)} />
        ) : null}
        {!pro && (
          <span className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
            <Pill tone="amber">专业版</Pill>按自定义字段筛选为专业版功能，当前档位已置灰
          </span>
        )}
        {pro && defs.length === 0 && (
          <span className="text-xs text-[var(--dim)]">管理员在设置「客户自定义字段」定义字段后可按字段筛选</span>
        )}
        {listQ.data && (
          <span role="status" className="ml-auto text-xs text-[var(--dim)] num">
            共 {listQ.data.total} 位客户{listQ.data.truncated ? `（已显示前 ${listQ.data.limit} 位，请搜索缩小范围）` : ""}
          </span>
        )}
      </div>
      <div className="mt-4 space-y-2">
        {listQ.isLoading ? (
          <SkeletonRows rows={5} label="正在加载客户…" />
        ) : listQ.isError ? (
          <ErrorState text="客户列表加载失败，请检查网络后重试。" onRetry={() => void listQ.refetch()} />
        ) : rows.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
            <Empty image={emptyCustomerPng} imageAlt="小聚客户空状态"
              text={debouncedSearch || fieldValue ? "没有符合条件的客户，换个关键词或清除字段筛选试试。" : t.custEmpty} />
          </div>
        ) : rows.map((r) => (
          <div key={r.customerKey}
            className="flex w-full flex-wrap items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left">
            <Avatar name={r.name} size={42} />
            <button onClick={() => open(r.latestConversationId)} className="min-w-0 flex-1 basis-[40%] text-left max-md:basis-[calc(100%-54px)]" aria-label={`打开${r.name}的对话`}>
              <span className="flex flex-wrap items-center gap-2 font-semibold">
                <span className="truncate">{r.name}</span>
                <MemberBadge settings={settings} name={r.name} memberId={r.memberId} level={r.memberLevel} />
              </span>
              <span className="block truncate text-xs text-[var(--dim)]">
                {t.channels[r.channel] ?? r.channel} · {r.contact || t.noContact}
                {r.memberId ? ` · 会员标识 ${r.memberId}` : ""}
                {r.tags.length ? ` · 标签 ${r.tags.join("、")}` : ""}
              </span>
              {Object.keys(r.fieldValues).length > 0 && (
                <span className="mt-1 flex flex-wrap gap-1">
                  {Object.entries(r.fieldValues).map(([fid, v]) => (
                    <span key={fid} className="rounded-full bg-[var(--accent)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                      {defs.find((d) => String(d.id) === fid)?.name ?? "字段"}：{v}
                    </span>
                  ))}
                </span>
              )}
            </button>
            <label className="flex shrink-0 items-center gap-1.5 text-xs text-[var(--dim)]">
              会员等级
              <select aria-label={`${r.name}会员等级`} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--text)]"
                value={r.memberLevel}
                onChange={(e) => setMember.mutate({ name: r.name, level: Number(e.target.value) })}>
                {settings.memberLevelNames.map((name, i) => <option key={i} value={i}>{name}</option>)}
              </select>
            </label>
            <span className="flex shrink-0 flex-col items-end gap-1 text-right text-xs text-[var(--dim)]">
              <span className="flex items-center gap-1.5">
                <span className="rounded px-1.5 py-0.5 text-[11px] font-medium" style={{ background: statusStyle(r.latestStatus).bg, color: statusStyle(r.latestStatus).fg }}>{t.status[r.latestStatus]}</span>
                {r.unread > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white num">{r.unread}</span>}
              </span>
              <span className="num">{t.custConvs(r.conversationCount)} · {fmtTime(r.lastActiveAt, locale)}</span>
              {r.avgSatisfaction != null && (
                <span className="text-amber-500 num">满意度 {r.avgSatisfaction}/5（{r.satisfactionCount} 次评价）</span>
              )}
            </span>
            <button className={`${ghostCls} shrink-0`} aria-expanded={detailKey === r.customerKey}
              aria-label={`查看${r.name}的详情画像`}
              onClick={() => setDetailKey(detailKey === r.customerKey ? null : r.customerKey)}>
              {detailKey === r.customerKey ? "收起详情" : "详情画像"}
            </button>
            {detailKey === r.customerKey && (
              <CustomerProfilePanel customerKey={r.customerKey} settings={settings}
                open={open} toast={toast} invalidate={invalidate} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* 客户详情画像：统计 + 字段填写 + 历史会话/工单/满意度 + 时间线 */
function CustomerProfilePanel({ customerKey, settings, open, toast, invalidate }: {
  customerKey: string; settings: Settings; open: (id: number) => void;
  toast: (t: string) => void; invalidate: () => void;
}) {
  const { t, locale } = useLocale();
  const q = useQuery({
    queryKey: ["customerProfile", customerKey],
    queryFn: () => api.getCustomerProfile({ customerKey }),
  });
  if (q.isLoading) {
    return <div className="w-full basis-full border-t border-[var(--border)] pt-3"><SkeletonRows rows={3} label="正在加载客户画像…" /></div>;
  }
  if (q.isError || !q.data?.customer) {
    return (
      <div className="w-full basis-full border-t border-[var(--border)] pt-3">
        <ErrorState text="客户画像加载失败，请重试。" onRetry={() => void q.refetch()} />
      </div>
    );
  }
  const c = q.data.customer;
  const rated = q.data.conversations.filter((x) => x.satisfaction != null);
  return (
    <div className="w-full basis-full space-y-4 border-t border-[var(--border)] pt-3">
      <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
        {([
          ["历史会话", `${c.conversationCount} 次`],
          ["工单", `${q.data.ticketCount} 个（待处理 ${q.data.openTicketCount}）`],
          ["满意度", c.avgSatisfaction != null ? `${c.avgSatisfaction}/5 · ${c.satisfactionCount} 次` : "暂无评价"],
          ["首次咨询", fmtTime(c.firstSeenAt, locale)],
        ] as [string, string][]).map(([label, value]) => (
          <div key={label} className="rounded-xl bg-[var(--surface2)] px-2 py-2.5">
            <p className="text-[11px] font-medium text-[var(--dim)]">{label}</p>
            <p className="mt-0.5 truncate text-sm font-semibold num" title={value}>{value}</p>
          </div>
        ))}
      </div>
      {c.tags.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-xs font-semibold text-[var(--dim)]">标签</span>
          {c.tags.map((tag) => (
            <span key={tag} className="rounded-full bg-[var(--accent)]/10 px-2 py-0.5 text-xs font-medium text-[var(--accent)]">{tag}</span>
          ))}
        </p>
      )}
      <CustomerFieldEditor key={customerKey} customerKey={customerKey} settings={settings}
        toast={toast} invalidate={invalidate} />
      <div>
        <h3 className="mb-2 text-sm font-semibold">历史会话
          {q.data.conversationsTruncated && (
            <span className="ml-2 text-[11px] font-normal text-[var(--dim)] num">
              共 {c.conversationCount} 次，等待/接待中优先显示 50 次
            </span>
          )}
        </h3>
        {q.data.conversations.length === 0
          ? <p className="text-sm text-[var(--dim)]">暂无历史会话。</p>
          : (
            <ul className="space-y-1.5">
              {q.data.conversations.map((conv) => (
                <li key={conv.id}>
                  <button onClick={() => open(conv.id)}
                    className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-[var(--surface2)] px-3 py-2 text-left text-sm hover:bg-[var(--surface)]">
                    <span className="rounded px-1.5 py-0.5 text-[11px] font-medium" style={{ background: statusStyle(conv.status).bg, color: statusStyle(conv.status).fg }}>
                      {t.status[conv.status]}
                    </span>
                    <span>{t.channels[conv.channel] ?? conv.channel}</span>
                    {conv.assignee && <span className="text-[var(--dim)]">接待 {conv.assignee}</span>}
                    {conv.tags && <span className="truncate text-xs text-[var(--dim)]">{conv.tags}</span>}
                    {conv.satisfaction != null && <span className="text-amber-500">{"★".repeat(conv.satisfaction)}</span>}
                    <span className="ml-auto text-xs text-[var(--dim)] num">{fmtTime(conv.updatedAt, locale)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
      </div>
      <div>
        <h3 className="mb-2 text-sm font-semibold">关联工单
          {q.data.ticketsTruncated && (
            <span className="ml-2 text-[11px] font-normal text-[var(--dim)] num">
              共 {q.data.ticketCount} 个，未关闭优先显示 50 个
            </span>
          )}
        </h3>
        {q.data.tickets.length === 0
          ? <p className="text-sm text-[var(--dim)]">暂无关联工单。</p>
          : (
            <ul className="space-y-1.5">
              {q.data.tickets.map((ticket) => (
                <li key={ticket.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate font-medium">{ticket.title}</span>
                  {ticket.source === "off_hours" && <Pill tone="violet">非工作时间留言</Pill>}
                  {ticket.source === "low_rating" && <Pill tone="red">低分评价跟进</Pill>}
                  <Pill tone={ticket.status === "已关闭" || ticket.status === "已解决" ? "gray" : "amber"}>{ticket.status}</Pill>
                  <span className="text-xs text-[var(--dim)]">{ticket.priority}优先级{ticket.owner ? ` · ${ticket.owner}` : " · 未认领"}</span>
                  <span className="text-xs text-[var(--dim)] num">{fmtTime(ticket.updatedAt, locale)}</span>
                </li>
              ))}
            </ul>
          )}
      </div>
      {rated.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold">满意度评价</h3>
          <ul className="space-y-1.5">
            {rated.map((conv) => (
              <li key={conv.id} className="rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm">
                <span className="text-amber-500">{"★".repeat(conv.satisfaction ?? 0)}</span>
                <span className="ml-1.5 num">{conv.satisfaction}/5</span>
                {conv.satisfactionComment && <span className="ml-2">「{conv.satisfactionComment}」</span>}
                <span className="ml-2 text-xs text-[var(--dim)] num">{fmtTime(conv.updatedAt, locale)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <h3 className="mb-2 text-sm font-semibold">时间线</h3>
        <CustomerTimeline customerKey={c.contact || c.memberId} />
      </div>
    </div>
  );
}

/* ---------------- 实时访客监控 ---------------- */
/* 访客时间线事件文案：服务端只存类型与原始详情（页面标题/客服名/对话号），
   展示文案由这里按类型拼，不把展示文案写进库。 */
function visitorEventLabel(type: string, detail: string, t: ReturnType<typeof useLocale>["t"]): string {
  switch (type) {
    case "page_view": return t.vmEventPageView(detail);
    case "invite_sent": return t.vmEventInviteSent(detail);
    case "invite_accepted": return t.vmEventInviteAccepted(detail);
    case "invite_declined": return t.vmEventInviteDeclined(detail);
    case "invite_ignored": return t.vmEventInviteIgnored(detail);
    case "invite_expired": return t.vmEventInviteExpired(detail);
    case "conversation_started": return t.vmEventConvStarted(detail);
    case "left": return t.vmEventLeft(detail);
    default: return detail;
  }
}
function VisitorMonitor({ toast, invalidate, openConversation }: {
  toast: (t: string) => void; invalidate: () => void;
  openConversation: (id: number) => void;
}) {
  const { t } = useLocale();
  const pageVisible = usePageVisible();
  const [filter, setFilter] = useState<"all" | "unchatted">("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const [sort, setSort] = useState<"stay" | "recent">("stay");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSnap, setSelectedSnap] = useState<VisitorItem | null>(null);
  const historyRef = useModalFocus(selectedSnap !== null, () => { setSelectedId(null); setSelectedSnap(null); });
  /* v3.0.5：搜索/未对话筛选/排序传参服务端全量匹配，窗口 200
     条——此前全量在线访客每轮询整表下发前端过滤排序。在线与
     未对话计数为服务端全局口径，搜索不缩水。 */
  const visitorsQ = useQuery({
    queryKey: ["visitors", filter, debouncedSearch, sort],
    queryFn: () => api.listVisitors({
      search: debouncedSearch, filter, sort, limit: 200,
    }),
    refetchInterval: messagePollInterval(pageVisible, true),
    refetchIntervalInBackground: true,
  });
  useRefetchOnVisible(pageVisible, () => { if (!visitorsQ.isFetching) void visitorsQ.refetch(); });
  const visitors = visitorsQ.data?.visitors ?? [];
  const onlineCount = visitorsQ.data?.onlineCount ?? visitors.length;
  const unchattedCount = visitorsQ.data?.unchattedCount ?? visitors.filter((v) => !v.hasConversation).length;
  const shown = visitors;
  const invite = useMutation({
    mutationFn: (visitorId: string) => api.inviteVisitor({ visitorId }),
    onSuccess: (r) => {
      toast(r.alreadyInvited ? t.vmInviteAlready : t.vmInviteSent);
      invalidate();
      void visitorsQ.refetch();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : t.vmInviteFail),
  });
  // 访客离开后仍保留详情（快照 + 时间线可查历史），不因列表消失而闪退
  const selected = visitors.find((v) => v.visitorId === selectedId) ?? selectedSnap;
  const historyQ = useQuery({
    queryKey: ["visitorHistory", selected?.visitorId], enabled: selected != null,
    queryFn: () => api.getVisitorHistory({ visitorId: selected?.visitorId ?? "" }),
    refetchInterval: 10000, refetchIntervalInBackground: true,
  });
  const sourceLabel = (v: VisitorItem) => v.sourceType === "direct" ? t.vmSourceDirect
    : v.sourceType === "search" ? t.vmSourceSearch : t.vmSourceExternal(v.referrerDomain);
  const openDetail = (v: VisitorItem) => { setSelectedId(v.visitorId); setSelectedSnap(v); };
  return (
    <div className="mx-auto max-w-5xl px-4 pb-10 pt-safe">
      <div className="pt-5">
        <h1 className="text-xl font-bold">{t.vmTitle}</h1>
        <p className="mt-1 text-sm text-[var(--dim)]">{t.vmSub}</p>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-full bg-[var(--surface2)] px-3 py-1.5"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-green-500" />{t.vmOnline(onlineCount)}</span>
        <span className="rounded-full bg-[var(--surface2)] px-3 py-1.5">{t.vmUnchatted(unchattedCount)}</span>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5" role="tablist" aria-label={t.vmTitle}>
          {([["all", t.vmFilterAll], ["unchatted", t.vmFilterUnchatted]] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)}
              className={`rounded-full px-2.5 py-1 text-xs ${filter === k ? "bg-[var(--accent-bg)] font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>{label}</button>
          ))}
        </div>
        <input aria-label={t.vmSearchPh} maxLength={80} className={`${inputCls} w-56 max-md:w-full`} value={search}
          onChange={(e) => setSearch(e.target.value)} placeholder={t.vmSearchPh} />
        <select aria-label={t.vmSortStay} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-sm"
          value={sort} onChange={(e) => setSort(e.target.value as "stay" | "recent")}>
          <option value="stay">{t.vmSortStay}</option>
          <option value="recent">{t.vmSortRecent}</option>
        </select>
      </div>
      {visitorsQ.data?.truncated && (
        <p role="status" className="mt-3 text-xs text-amber-600">
          符合条件共 {visitorsQ.data.total} 位在线访客，仅显示前 {visitorsQ.data.limit} 位，请搜索或切换筛选缩小范围。
        </p>
      )}
      {visitorsQ.isError ? (
        <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <ErrorState text={t.vmLoadFail} onRetry={() => void visitorsQ.refetch()} />
        </div>
      ) : visitorsQ.isPending ? (
        <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <SkeletonRows rows={4} label={t.loading} />
        </div>
      ) : shown.length === 0 ? (
        <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <Empty image={mascotMainImg} imageAlt="小聚"
            text={onlineCount > 0
              ? "没有符合条件的在线访客，换个关键词或切换筛选试试。"
              : t.vmEmpty} />
        </div>
      ) : (
        <div className="mt-4 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          {shown.map((v) => (
            <div key={v.visitorId} role="button" tabIndex={0}
              onClick={() => openDetail(v)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) openDetail(v); }}
              className="flex min-h-14 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--border)] px-4 py-3 text-sm last:border-b-0 hover:bg-[var(--surface2)]">
              <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-green-500" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium">{v.name || t.defaultVisitorName}</span>
                  {v.hasConversation
                    ? <Pill tone="blue">{t.vmChatted}</Pill>
                    : <Pill tone="amber">{t.vmUnchattedBadge}</Pill>}
                  {v.pendingInvite && <Pill tone="gray">{t.vmInvited}</Pill>}
                </span>
                <span className="block truncate text-[var(--dim)]">{v.currentTitle || v.currentUrl}</span>
                <span className="block truncate text-xs text-[var(--dim)]">{v.currentUrl}</span>
                <span className="block truncate text-xs text-[var(--dim)]">
                  {t.vmStaying(fmtDuration(v.staySeconds, t))} · {t.vmTotal(fmtDuration(v.totalSeconds, t))} · {sourceLabel(v)} · {(v.device === "mobile" ? t.vmDeviceMobile : t.vmDeviceDesktop)}{v.browser ? ` ${v.browser}` : ""}{v.region ? ` · ${v.region}` : ""}
                </span>
              </span>
              <span className="flex shrink-0 gap-2" onClick={(e) => e.stopPropagation()}>
                {v.hasConversation && v.conversationId != null && (
                  <button className={ghostCls} onClick={() => openConversation(v.conversationId as number)}>{t.vmGoChat}</button>
                )}
                {/* v3.5.7：关联会话已结束的访客可再邀约（此前聊完
                    还在线也邀不回来）；进行中对话不重复邀约。 */}
                {(!v.hasConversation || v.conversationStatus === "closed") && (v.pendingInvite ? (
                  <button className={ghostCls} disabled>{t.vmInvited}</button>
                ) : (
                  <button className={btnCls} disabled={invite.isPending && invite.variables === v.visitorId}
                    onClick={() => invite.mutate(v.visitorId)}>{t.vmInvite}</button>
                ))}
              </span>
            </div>
          ))}
        </div>
      )}
      {selected && (
        <div ref={historyRef} tabIndex={-1} className="fixed inset-0 z-[85] flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={t.vmHistory}>
          <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-[var(--surface)] p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-base font-bold">{selected.name || t.defaultVisitorName}</h2>
                <p className="mt-0.5 text-xs text-[var(--dim)]">
                  {historyQ.data?.visitor.online ? t.vmOnlineNow : t.vmOfflineNow}
                  {historyQ.data ? ` · ${t.vmVisitCount(historyQ.data.visitor.visitCount)}` : ""}
                </p>
              </div>
              <button aria-label={t.close} className="shrink-0 rounded-lg px-2 py-1 text-lg text-[var(--dim)] hover:bg-[var(--surface2)]" onClick={() => { setSelectedId(null); setSelectedSnap(null); }}>×</button>
            </div>
            <div className="mt-3 space-y-1 text-sm">
              <p className="truncate"><span className="text-[var(--dim)]">当前页面：</span>{selected.currentTitle || selected.currentUrl}</p>
              <p className="truncate text-xs text-[var(--dim)]">{selected.currentUrl}</p>
              <p><span className="text-[var(--dim)]">来源：</span>{sourceLabel(selected)}{selected.referrerDomain && selected.sourceType !== "direct" ? `（${selected.referrerDomain}）` : ""}</p>
              <p><span className="text-[var(--dim)]">设备：</span>{(selected.device === "mobile" ? t.vmDeviceMobile : t.vmDeviceDesktop)}{selected.browser ? ` · ${selected.browser}` : ""}{selected.region ? ` · ${selected.region}` : ""}</p>
              <p><span className="text-[var(--dim)]">停留：</span>{t.vmStaying(fmtDuration(selected.staySeconds, t))} · {t.vmTotal(fmtDuration(selected.totalSeconds, t))}</p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {selected.hasConversation && selected.conversationId != null && (
                <button className={btnCls} onClick={() => { setSelectedId(null); setSelectedSnap(null); openConversation(selected.conversationId as number); }}>{t.vmGoChat}</button>
              )}
              {(!selected.hasConversation || selected.conversationStatus === "closed") && !selected.pendingInvite && (
                <button className={btnCls} disabled={invite.isPending} onClick={() => invite.mutate(selected.visitorId)}>{t.vmInvite}</button>
              )}
              {(!selected.hasConversation || selected.conversationStatus === "closed") && selected.pendingInvite && (
                <button className={ghostCls} disabled>{t.vmInvited}</button>
              )}
            </div>
            <h3 className="mb-2 mt-5 text-sm font-semibold">{t.vmHistory}</h3>
            {historyQ.data?.eventsTruncated && (
              <p className="mb-2 text-xs text-amber-600">共 {historyQ.data.eventsTotal} 条访问记录，仅显示最近 {historyQ.data.eventsLimit} 条（访问次数为全量统计）。</p>
            )}
            {historyQ.isPending ? (
              <p className="text-sm text-[var(--dim)]">{t.loading}</p>
            ) : (historyQ.data?.events.length ?? 0) === 0 ? (
              <p className="text-sm text-[var(--dim)]">{t.vmHistoryEmpty}</p>
            ) : (
              <ol className="space-y-2">
                {historyQ.data?.events.map((e) => (
                  <li key={e.id} className="flex gap-3 text-sm">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--accent)]" />
                    <span className="min-w-0 flex-1">
                      <span className="block">{visitorEventLabel(e.type, e.detail, t)}</span>
                      <span className="text-xs text-[var(--dim)]">{fmtTime(e.createdAt)}</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- 数据统计 ---------------- */
type StatsRange = "7d" | "30d" | "all";
function fmtDuration(seconds: number | null, t: ReturnType<typeof useLocale>["t"]): string {
  if (seconds == null) return t.noData;
  if (seconds < 60) return t.durSeconds(Math.round(seconds * 10) / 10);
  if (seconds < 3600) {
    const m = Math.floor(seconds / 60), sec = Math.round(seconds % 60);
    return sec ? t.durMinSec(m, sec) : t.durMinutes(m);
  }
  return t.durHours(Math.round((seconds / 3600) * 10) / 10);
}
function Stats({ currentUser }: { currentUser: CurrentUser }) {
  const { t } = useLocale();
  const STATS_RANGES: { key: StatsRange; label: string }[] = [
    { key: "7d", label: t.range7d }, { key: "30d", label: t.range30d }, { key: "all", label: t.rangeAll },
  ];
  const [range, setRange] = useState<StatsRange>("7d");
  const q = useQuery({
    queryKey: ["stats", range],
    queryFn: () => api.stats({ range, timeZone: viewerTimeZone() }),
    refetchInterval: 10000,
    // 切换时间范围时保留上一档数据，只更新数字与趋势图，不整页闪烁重载
    placeholderData: keepPreviousData,
  });
  // AI 洞察：高频问题 / 知识缺口 / AI 独立解决率 / 平均评分 / 情绪分布（真实数据，无数据为空状态）
  const insightsQ = useQuery({
    queryKey: ["aiInsights"], queryFn: () => api.getAiInsights({}), refetchInterval: 10000,
  });
  /* v2.7.4 图表库懒加载：recharts 只在打开统计页时下载，不再进首屏包 */
  const [charts, setCharts] = useState<typeof import("recharts") | null>(null);
  useEffect(() => {
    let alive = true;
    void import("recharts").then((m) => { if (alive) setCharts(m); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const s = q.data;
  const rangeLabel = STATS_RANGES.find((r) => r.key === range)?.label ?? t.range7d;
  const rangeSwitch = (
    <div className="flex rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1" role="group" aria-label={t.statsRangeAria}>
      {STATS_RANGES.map((r) => (
        <button key={r.key} aria-pressed={range === r.key} onClick={() => setRange(r.key)}
          className={`min-h-9 rounded-lg px-3 text-sm ${range === r.key ? "bg-[var(--accent-bg)] font-semibold text-[var(--on-accent)]" : "text-[var(--dim)]"}`}>
          {r.label}
        </button>
      ))}
    </div>
  );
  if (!s) return (
    <div className="mx-auto max-w-5xl px-4 pb-10 pt-safe">
      <div className="flex flex-wrap items-center gap-3 pt-5">
        <div>
          <h1 className="text-xl font-bold">{t.statsTitle}</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">{t.statsSubtitle}{currentUser.role !== "admin" ? "（仅显示你的数据）" : ""}</p>
        </div>
        <div className="ml-auto">{rangeSwitch}</div>
      </div>
      {q.isError
        ? <ErrorState text={t.statsLoadFail} onRetry={() => void q.refetch()} />
        : <SkeletonRows rows={6} label={t.statsLoading} />}
    </div>
  );
  // 核心指标卡：本期值 + 上期值 + 环比（百分比与绝对差值）+ 分母/样本数
  type Comparison = (typeof s.comparisons)[keyof typeof s.comparisons];
  const fmtInt = (n: number | null) => n == null ? "—" : String(Math.round(n));
  const fmtPct = (n: number | null) => n == null ? "—" : `${n}%`;
  const cards: { label: string; value: string; cmp: Comparison; fmt: (n: number | null) => string; deltaUnit: string }[] = [
    { label: t.cardToday, value: String(s.todayCount), cmp: s.comparisons.todayCount, fmt: fmtInt, deltaUnit: "" },
    { label: t.cardTotal, value: String(s.total), cmp: s.comparisons.total, fmt: fmtInt, deltaUnit: "" },
    { label: t.cardWaiting, value: String(s.waiting), cmp: s.comparisons.waiting, fmt: fmtInt, deltaUnit: "" },
    { label: t.cardBot, value: String(s.bot), cmp: s.comparisons.bot, fmt: fmtInt, deltaUnit: "" },
    { label: t.cardActive, value: String(s.active), cmp: s.comparisons.active, fmt: fmtInt, deltaUnit: "" },
    /* v3.7.2 状态卡补已暂停，五状态之和=对话总量 */
    { label: t.cardSnoozed, value: String(s.snoozed), cmp: s.comparisons.snoozed, fmt: fmtInt, deltaUnit: "" },
    { label: t.cardClosed, value: String(s.closed), cmp: s.comparisons.closed, fmt: fmtInt, deltaUnit: "" },
    { label: t.cardMessages, value: String(s.messageTotal), cmp: s.comparisons.messageTotal, fmt: fmtInt, deltaUnit: "" },
    { label: t.cardFirstResponse, value: fmtDuration(s.avgFirstResponseSeconds, t), cmp: s.comparisons.avgFirstResponseSeconds, fmt: (n) => fmtDuration(n, t), deltaUnit: "" },
    { label: t.cardHandoffRate, value: `${s.handoffRate}%`, cmp: s.comparisons.handoffRate, fmt: fmtPct, deltaUnit: ` ${t.ppUnit}` },
    { label: t.cardAiResolved, value: `${s.aiResolvedRate}%`, cmp: s.comparisons.aiResolvedRate, fmt: fmtPct, deltaUnit: ` ${t.ppUnit}` },
    { label: t.cardSatisfaction, value: s.satisfactionCount ? t.satisfactionValue(s.satisfactionAvg, s.satisfactionCount) : t.noRating, cmp: s.comparisons.satisfactionAvg, fmt: (n) => n == null ? t.noRating : `${n} / 5`, deltaUnit: "" },
    { label: t.cardOpenTickets, value: String(s.ticketOpen), cmp: s.comparisons.ticketOpen, fmt: fmtInt, deltaUnit: "" },
  ];
  const signed = (n: number) => `${n > 0 ? "+" : ""}${n}`;
  const deltaText = (card: (typeof cards)[number]): string => {
    const { delta, deltaPct, previous, prevSample } = card.cmp;
    // prevSample 为 null = 没有上期（全部范围）；上期存在但指标无值 = 上期暂无数据
    if (prevSample == null) return t.noPrevCompare;
    if (previous == null || delta == null) return t.prevNoData;
    const arrow = delta > 0 ? "▲ " : delta < 0 ? "▼ " : "";
    const abs = card.label === t.cardFirstResponse
      ? `${delta > 0 ? "+" : delta < 0 ? "-" : ""}${fmtDuration(Math.abs(delta), t)}`
      : `${signed(delta)}${card.deltaUnit}`;
    if (deltaPct == null) return `${arrow}${abs}（${t.prevZeroPct}）`;
    return `${arrow}${signed(deltaPct)}%（${abs}）`;
  };
  return (
    <div className="mx-auto max-w-5xl px-4 pb-10 pt-safe">
      <div className="flex flex-wrap items-center gap-3 pt-5">
        <div>
          <h1 className="text-xl font-bold">{t.statsTitle}</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">{t.statsSubtitle}{currentUser.role !== "admin" ? "（仅显示你的数据）" : ""}</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {q.isFetching && <span role="status" className="text-xs text-[var(--dim)]">{t.statsLoading}</span>}
          {rangeSwitch}
          <button className={ghostCls} onClick={() => void q.refetch()}>{t.refreshStats}</button>
        </div>
      </div>
      {s.total === 0 && (
        <p className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm text-[var(--dim)]">
          {range === "all" ? t.statsEmptyAll : t.statsEmptyRange(rangeLabel)}
          {t.statsEmptyHint}
        </p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {cards.map((card) => (
          <div key={card.label} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <p className="text-xs text-[var(--dim)]">{card.label}</p>
            <p className="mt-1 text-2xl font-bold num">{card.value}</p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)] num">
              {t.prevPeriod} {card.cmp.prevSample == null ? "—" : card.fmt(card.cmp.previous)}
              {" · "}{t.momLabel} {deltaText(card)}
            </p>
            <p className="text-xs leading-relaxed text-[var(--dim)] num">
              {t.sampleLabel(card.cmp.sample, card.cmp.prevSample)}
            </p>
          </div>
        ))}
        {/* SLA 达成率卡片：已解决工单在解决到期前完成的占比（真实数据，无样本显示暂无数据） */}
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="flex items-center gap-2 text-xs text-[var(--dim)]">
            SLA 达成率
            {s.slaResolveRate != null && (
              <Pill tone={s.slaResolveRate >= 90 ? "green" : s.slaResolveRate >= 70 ? "amber" : "red"}>
                {s.slaResolveRate >= 90 ? "达标" : s.slaResolveRate >= 70 ? "临界" : "未达标"}
              </Pill>
            )}
          </p>
          <p className="mt-1 text-2xl font-bold num">
            {s.slaResolveRate != null ? `${s.slaResolveRate}%` : t.noData}
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)] num">
            已解决样本 {s.slaResolvedCount} 张 · 逾期未解决 {s.slaOverdueOpen} 张
          </p>
          <p className="text-xs leading-relaxed text-[var(--dim)]">按工单解决到期时间统计，演示工单不计入。</p>
        </div>
        {/* 通话统计卡片：本期对话内的音视频通话总量与已接通/未接听/已拒绝（真实记录） */}
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="flex items-center gap-2 text-xs text-[var(--dim)]">
            音视频通话
            {s.callsMissed > 0 && <Pill tone="amber">未接听 {s.callsMissed}</Pill>}
            {s.callsRejected > 0 && <Pill tone="red">已拒绝 {s.callsRejected}</Pill>}
          </p>
          <p className="mt-1 text-2xl font-bold num">{s.callsTotal}</p>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)] num">
            已接通 {s.callsConnected} 次 · 未接听 {s.callsMissed} 次 · 已拒绝 {s.callsRejected} 次 · 接通率 {s.callsTotal > 0 ? `${Math.round((s.callsConnected / s.callsTotal) * 100)}%` : "—"}
          </p>
          <p className="text-xs leading-relaxed text-[var(--dim)]">按本期对话内的通话记录统计，接通只算已接听/已结束，响铃中、拒接与 60 秒无人接听都不算接通。</p>
        </div>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[var(--dim)]">
        {t.statsNote(rangeLabel, s.firstResponseCount, s.handoffCount, s.total)}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">{t.statsCompareNote}</p>
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section aria-label={t.trendAria(rangeLabel)} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="mb-3 font-semibold">{range === "all" ? t.trendAll : t.trendRange(rangeLabel)}</h2>
          <div className="h-56">
            {charts ? (
              <charts.ResponsiveContainer width="100%" height="100%">
                <charts.BarChart data={s.trend}>
                  <charts.CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <charts.XAxis dataKey="day" tick={{ fontSize: 12 }} interval="preserveStartEnd" minTickGap={24} />
                  <charts.YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <charts.Tooltip />
                  <charts.Bar dataKey="count" name={t.trendSeries} fill="#2563eb" radius={[6, 6, 0, 0]} />
                </charts.BarChart>
              </charts.ResponsiveContainer>
            ) : <div className="flex h-full items-center justify-center text-sm text-[var(--dim)]" role="status">图表加载中…</div>}
          </div>
        </section>
        <section aria-label={t.channelDist} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="mb-3 font-semibold">{t.channelDist}</h2>
          {s.byChannel.length === 0 ? <Empty image={emptyStatsPng} imageAlt="小聚数据空状态" text={t.noData} /> : (
            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <div className="h-52 w-52 shrink-0">
                {charts ? (
                  <charts.ResponsiveContainer width="100%" height="100%">
                    <charts.PieChart>
                      <charts.Pie data={s.byChannel} dataKey="value" nameKey="name" innerRadius={48} outerRadius={82} paddingAngle={2}>
                        {s.byChannel.map((c, i) => <charts.Cell key={c.name} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                      </charts.Pie>
                      <charts.Tooltip />
                    </charts.PieChart>
                  </charts.ResponsiveContainer>
                ) : <div className="flex h-full items-center justify-center text-sm text-[var(--dim)]" role="status">图表加载中…</div>}
              </div>
              <ul className="space-y-2 text-sm">
                {s.byChannel.map((c, i) => (
                  <li key={c.name} className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                    {t.channels[c.name] ?? c.name}<span className="num text-[var(--dim)]">{c.value}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
      <section aria-label="会员统计" className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="mb-3 font-semibold">会员统计</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-[var(--surface2)] p-3">
            <p className="text-xs text-[var(--dim)]">会员总数</p>
            <p className="mt-1 text-2xl font-bold num">{s.memberStats.totalMembers}</p>
          </div>
          <div className="rounded-xl bg-[var(--surface2)] p-3">
            <p className="text-xs text-[var(--dim)]">会员对话占比（{rangeLabel}）</p>
            <p className="mt-1 text-2xl font-bold num">{s.memberStats.memberConvRate}%</p>
            <p className="text-xs text-[var(--dim)] num">会员对话 {s.memberStats.memberConvs} / {s.total}</p>
          </div>
          <div className="rounded-xl bg-[var(--surface2)] p-3 max-sm:col-span-2">
            <p className="text-xs text-[var(--dim)]">各等级人数（到访客户）</p>
            <ul className="mt-1 space-y-0.5 text-sm num">
              {s.memberStats.byLevel.map((lv) => (
                <li key={lv.level} className="flex justify-between"><span>{lv.name}</span><span className="font-semibold">{lv.count}</span></li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">会员总数与各等级人数按到访客户统计：管理员看全部到访客户，普通客服只看自己接待过的客户，未到访的等级名单不计入；会员对话为带会员标识或等级高于普通的对话，按所选范围统计。演示数据不计入。</p>
      </section>
      {/* AI 洞察：全部按真实数据计算，没有数据时显示空状态，不编造数字 */}
      <section aria-label="AI 洞察" className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">AI 洞察</h2>
          <Pill tone="violet">AI 数据</Pill>
          <button className={`${ghostCls} ml-auto !px-2.5 !py-1.5 text-xs`} onClick={() => void insightsQ.refetch()}>刷新洞察</button>
        </div>
        {insightsQ.isLoading ? (
          <p className="py-6 text-center text-sm text-[var(--dim)]">正在加载 AI 洞察…</p>
        ) : insightsQ.isError || !insightsQ.data ? (
          <p className="py-6 text-center text-sm text-[var(--dim)]">
            AI 洞察加载失败。<button className="font-medium text-[var(--accent)] underline" onClick={() => void insightsQ.refetch()}>重试</button>
          </p>
        ) : (() => {
          const ins = insightsQ.data;
          const sentimentTotal = ins.sentimentDistribution.positive
            + ins.sentimentDistribution.neutral + ins.sentimentDistribution.negative;
          return (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <p className="text-xs text-[var(--dim)]">AI 独立解决率</p>
                  <p className="mt-1 text-2xl font-bold num">{ins.closedCount ? `${ins.aiResolvedRate}%` : t.noData}</p>
                  <p className="text-xs text-[var(--dim)] num">AI 独立解决 {ins.aiResolvedCount} / 团队已结束 {ins.closedCount}（未转人工、无人接待才算）</p>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <p className="text-xs text-[var(--dim)]">平均服务评分</p>
                  <p className="mt-1 text-2xl font-bold num">{ins.qualityCount ? `${ins.avgQualityScore} / 5` : t.noData}</p>
                  <p className="text-xs text-[var(--dim)] num">质检样本 {ins.qualityCount} 个会话</p>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <p className="text-xs text-[var(--dim)]">AI 回答有帮助率</p>
                  <p className="mt-1 text-2xl font-bold num">{ins.aiFeedback.total ? `${ins.aiFeedback.helpfulRate}%` : t.noData}</p>
                  <p className="text-xs text-[var(--dim)] num">访客反馈有帮助 {ins.aiFeedback.helpful} · 没解决 {ins.aiFeedback.unhelpful}（没解决自动转人工并进知识缺口待处理）</p>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3 max-sm:col-span-2">
                  <p className="text-xs text-[var(--dim)]">客户情绪分布</p>
                  {sentimentTotal === 0 ? (
                    <p className="mt-1 text-sm text-[var(--dim)]">暂无情绪数据</p>
                  ) : (
                    <ul className="mt-1.5 space-y-1 text-sm num">
                      <li className="flex items-center justify-between"><Pill tone="green">正面</Pill><span className="font-semibold">{ins.sentimentDistribution.positive}</span></li>
                      <li className="flex items-center justify-between"><Pill tone="gray">中性</Pill><span className="font-semibold">{ins.sentimentDistribution.neutral}</span></li>
                      <li className="flex items-center justify-between"><Pill tone="red">负面</Pill><span className="font-semibold">{ins.sentimentDistribution.negative}</span></li>
                    </ul>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-sm font-semibold">高频问题排行</h3>
                  {ins.topQuestions.length === 0 ? (
                    <p className="text-sm text-[var(--dim)]">暂无高频问题。访客提问命中知识库后，这里会按命中次数排行。</p>
                  ) : (
                    <ol className="space-y-1.5">
                      {ins.topQuestions.map((item, i) => (
                        <li key={item.id} className="flex items-center gap-2.5 rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm">
                          <span className="w-5 shrink-0 text-[var(--dim)] num">{i + 1}</span>
                          <span className="min-w-0 flex-1 truncate">{item.question}</span>
                          <span className="shrink-0 rounded-full bg-[var(--surface)] px-2 py-0.5 text-xs text-[var(--dim)]">{item.category}</span>
                          <span className="shrink-0 font-semibold num">{item.hits} 次</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-semibold">知识缺口（AI 答不上来的问题）</h3>
                  {ins.knowledgeGaps.length === 0 ? (
                    <p className="text-sm text-[var(--dim)]">暂无知识缺口。AI 答不上来转人工的问题会出现在这里，可据此补充知识库。</p>
                  ) : (
                    <ol className="space-y-1.5">
                      {ins.knowledgeGaps.map((gap, i) => (
                        <li key={`${gap.question}-${i}`} className="flex items-center gap-2.5 rounded-lg bg-[var(--warning)]/10 px-3 py-2 text-sm">
                          <span className="min-w-0 flex-1 truncate">{gap.question}</span>
                          <Pill tone="amber">{gap.count} 次</Pill>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </section>
      <section aria-label={t.agentRankingAria} className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="mb-3 font-semibold">{t.agentRanking}</h2>
        {s.byAgent.length === 0 ? <p className="text-sm text-[var(--dim)]">{t.noAgentRecords}</p> : (
          <ul className="space-y-2">
            {s.byAgent.map((a, i) => (
              <li key={a.name} className="flex items-center gap-3 text-sm">
                <span className="w-6 text-[var(--dim)] num">{i + 1}</span><Avatar name={a.name} size={28} interactive={false} />
                <span className="font-medium">{a.name}</span>
                <span className="ml-auto num text-[var(--dim)]">{t.agentConvs(a.value)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ---------------- 质检中心（v1.7.0 Track 5） ----------------
   质检队列（AI 打分待复核 + 抽检入队）/ 服务评分报表 / 敏感词库。
   仅管理员可见（导航已按角色过滤）。AI 未评分时留空不编造；
   复核分覆盖最终分，AI 原分保留；复核人/时间/评语留痕。 */
type QaQueueItem = ApiResponse<typeof api, "listQaQueue">["items"][number];
type QaRule = ApiResponse<typeof api, "listQaSampleRules">["rules"][number];
function QualityCenter({ currentUser, toast, invalidate, openConversation }: {
  currentUser: CurrentUser; toast: (t: string) => void; invalidate: () => void;
  openConversation: (id: number) => void;
}) {
  const [tab, setTab] = useState<"queue" | "report" | "words">("queue");
  const isAdmin = currentUser.role === "admin";

  /* ---------- 质检队列 ---------- */
  const [qStatus, setQStatus] = useState<"all" | "pending_review" | "reviewed">("pending_review");
  const [qAgent, setQAgent] = useState("");
  const [qGroup, setQGroup] = useState("");
  /* v3.0.8：质检队列关键词搜索传参服务端——此前只能按状态/
     客服/技能组筛，靠后待复核按访客/敏感词/会话号无从定位。 */
  const [qSearch, setQSearch] = useState("");
  const queueQ = useQuery({
    queryKey: ["qaQueue", qStatus, qAgent, qGroup, qSearch.trim()],
    queryFn: () => api.listQaQueue({ status: qStatus, agent: qAgent, group: qGroup, search: qSearch.trim() }),
    refetchInterval: 10000,
  });
  const queue = queueQ.data?.items ?? [];
  const counts = queueQ.data?.counts ?? { pending: 0, reviewed: 0, total: 0 };
  const groupsQ = useQuery({ queryKey: ["skillGroups"], queryFn: () => api.listSkillGroups({}) });
  const skillGroups = groupsQ.data?.items ?? [];
  // 客服下拉不过滤：取全量队列的接待人，避免筛选中途下拉收窄
  const agentsQ = useQuery({
    queryKey: ["qaQueue", "all", "", ""],
    queryFn: () => api.listQaQueue({ status: "all" }),
    refetchInterval: 10000,
  });
  /* v2.9.7：客服下拉用服务端全量名单，不再只含最近 500 条窗口 */
  const agentNames = agentsQ.data?.agents?.length
    ? agentsQ.data.agents
    : [...new Set((agentsQ.data?.items ?? []).map((x) => x.assignee).filter(Boolean))].sort();
  const rulesQ = useQuery({ queryKey: ["qaSampleRules"], queryFn: () => api.listQaSampleRules({}) });
  const rules = rulesQ.data?.rules ?? [];
  const [ruleSearch, setRuleSearch] = useState("");
  const visibleRules = rules.filter((r) => configSearchHit(ruleSearch,
    r.name, r.agentName, r.tag, r.createdBy));
  const [ruleName, setRuleName] = useState("");
  const [ruleType, setRuleType] = useState<QaRule["type"]>("random");
  const [ruleRatio, setRuleRatio] = useState(10);
  const [ruleAgent, setRuleAgent] = useState("");
  const [ruleTag, setRuleTag] = useState("");
  const [manualConvId, setManualConvId] = useState("");
  const saveRule = useMutation({
    mutationFn: () => api.saveQaSampleRule({
      name: ruleName.trim(), type: ruleType, ratio: ruleRatio, agentName: ruleAgent.trim(), tag: ruleTag.trim(),
    }),
    onSuccess: () => {
      toast("抽检规则已保存");
      setRuleName(""); setRuleAgent(""); setRuleTag(""); setRuleRatio(10);
      void rulesQ.refetch();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "保存规则失败"),
  });
  const deleteRule = useMutation({
    mutationFn: (id: number) => api.deleteQaSampleRule({ id }),
    onSuccess: () => { toast("规则已删除"); void rulesQ.refetch(); },
    /* v3.6.1：删除被拒明示服务端原因，不只弹通用失败 */
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "删除规则失败"),
  });
  const runSampling = useMutation({
    mutationFn: (ruleId?: number) => api.runQaSampling(ruleId ? { ruleId } : {}),
    onSuccess: (r) => { toast(r.message); invalidate(); void queueQ.refetch(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "执行抽检失败"),
  });
  const manualSample = useMutation({
    mutationFn: () => api.sampleConversation({ conversationId: Number(manualConvId) }),
    onSuccess: (r) => {
      toast(r.already ? "该会话已在质检队列中" : "已抽检进入质检队列");
      setManualConvId(""); invalidate(); void queueQ.refetch();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "手动抽检失败"),
  });
  // 复核表单：同意 AI 分（AI 未评分时不可选）或修正分数 + 是否解决 + 评语（必填）
  const [reviewingId, setReviewingId] = useState<number | null>(null);
  const [reviewAgree, setReviewAgree] = useState(true);
  const [reviewScore, setReviewScore] = useState(5);
  const [reviewResolved, setReviewResolved] = useState<"" | "yes" | "no">("");
  const [reviewComment, setReviewComment] = useState("");
  const reviewing = queue.find((x) => x.conversationId === reviewingId) ?? null;
  const startReview = (item: QaQueueItem) => {
    setReviewingId(item.conversationId);
    setReviewAgree(item.qualityScore != null);
    setReviewScore(item.qualityScore ?? 5);
    setReviewResolved("");
    setReviewComment("");
  };
  const submitReview = useMutation({
    mutationFn: () => api.reviewQuality({
      conversationId: reviewingId ?? 0,
      agree: reviewAgree,
      ...(reviewAgree ? {} : { finalScore: reviewScore }),
      ...(reviewResolved ? { finalResolved: reviewResolved === "yes" } : {}),
      comment: reviewComment.trim(),
    }),
    onSuccess: (r) => {
      toast(`已复核，最终评分 ${r.finalScore ?? "未评分"} 分`);
      setReviewingId(null); setReviewComment("");
      invalidate(); void queueQ.refetch();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "复核失败"),
  });

  /* ---------- 服务评分报表 ---------- */
  const [repAgent, setRepAgent] = useState("");
  const [repGroup, setRepGroup] = useState("");
  const [repFrom, setRepFrom] = useState("");
  const [repTo, setRepTo] = useState("");
  const reportQ = useQuery({
    queryKey: ["qualityReport", repAgent, repGroup, repFrom, repTo],
    queryFn: () => api.getQualityReport({ agent: repAgent, group: repGroup, from: repFrom, to: repTo, timeZone: viewerTimeZone() }),
    refetchInterval: 10000,
  });
  const rep = reportQ.data;
  const exportCsv = useMutation({
    mutationFn: () => api.exportQualityReportCsv({ agent: repAgent, group: repGroup, from: repFrom, to: repTo, timeZone: viewerTimeZone() }),
    onSuccess: (r) => {
      const blob = new Blob([r.csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = r.filename;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast(`已导出 ${r.count} 条质检记录`);
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "导出失败，请重试"),
  });
  const distMax = rep ? Math.max(1, ...([1, 2, 3, 4, 5] as const).map((s) => rep.overall.distribution[s])) : 1;

  /* ---------- 敏感词库 ---------- */
  const [wordSearch, setWordSearch] = useState("");
  const [debouncedWordSearch, setDebouncedWordSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedWordSearch(wordSearch.trim()), 300);
    return () => clearTimeout(timer);
  }, [wordSearch]);
  /* v3.0.5：搜索传参服务端全量匹配、窗口 500 个——此前无搜索
     全量下发靠肉眼找，靠后敏感词难定位停用/删除。 */
  const wordsQ = useQuery({
    queryKey: ["sensitiveWords", debouncedWordSearch],
    queryFn: () => api.listSensitiveWords({ search: debouncedWordSearch, limit: 500 }),
  });
  const words = wordsQ.data?.words ?? [];
  const [newWord, setNewWord] = useState("");
  const [newCategory, setNewCategory] = useState("违规");
  const saveWord = useMutation({
    mutationFn: () => api.saveSensitiveWord({ word: newWord.trim(), category: newCategory.trim() || "违规" }),
    onSuccess: () => { toast("敏感词已添加"); setNewWord(""); void wordsQ.refetch(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "添加失败"),
  });
  const toggleWord = useMutation({
    mutationFn: (v: { id: number; enabled: boolean }) => api.setSensitiveWordEnabled(v),
    onSuccess: () => void wordsQ.refetch(),
    onError: () => toast("操作失败"),
  });
  const deleteWord = useMutation({
    mutationFn: (id: number) => api.deleteSensitiveWord({ id }),
    onSuccess: () => { toast("敏感词已删除"); void wordsQ.refetch(); },
    onError: () => toast("删除失败"),
  });
  /* v3.0.3：敏感词命中日志接通界面——服务端 listSensitiveLogs 此前
     无前端入口，管理员只能看到报表计数、查不到命中明细。 */
  const [logSearch, setLogSearch] = useState("");
  const logsQ = useQuery({
    queryKey: ["sensitiveLogs", logSearch.trim()],
    queryFn: () => api.listSensitiveLogs({ search: logSearch.trim() }),
    enabled: tab === "words",
  });
  const sensitiveActionLabel: Record<string, string> = {
    flagged: "访客命中标红", warned: "客服发送前提醒",
    confirmed_send: "客服确认坚持发送", masked: "已打码发送",
  };

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-5xl px-4 pb-10 pt-safe">
        <p className="px-6 py-16 text-center text-sm text-[var(--dim)]">质检中心仅管理员可见。</p>
      </div>
    );
  }
  const scoreText = (s: number | null) => s == null ? "未评分" : `${s} / 5`;
  return (
    <div className="mx-auto max-w-5xl px-4 pb-10 pt-safe">
      <div className="flex flex-wrap items-center gap-3 pt-5">
        <div>
          <h1 className="text-xl font-bold">质检中心</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">AI 全量打分打底，人工复核定稿；敏感词规则匹配，不依赖大模型。</p>
        </div>
      </div>
      <div className="mt-4 flex gap-2" role="tablist" aria-label="质检中心">
        {(["queue", "report", "words"] as const).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`rounded-lg px-3 py-2 text-sm ${tab === k ? "bg-[var(--accent-bg)] font-semibold text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}>
            {k === "queue" ? `质检队列（待复核 ${counts.pending}）` : k === "report" ? "服务评分报表" : "敏感词库"}
          </button>
        ))}
      </div>

      {tab === "queue" && (
        <div className="mt-4 space-y-4">
          {/* 抽检规则：随机比例 / 指定客服 / 指定标签，只抽进行中会话 */}
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="font-semibold">抽检规则</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">只针对进行中会话（未关闭），命中会话进入质检队列；已在队列的不重复抽检。规则名不可重复；指定客服须为团队成员（打错字保存会被拒绝）；指定标签只填一个，不要带逗号或空格。</p>
            {rules.length > 0 && (
              <input type="search" maxLength={80} aria-label="搜索抽检规则" className={`${inputCls} mt-2`}
                placeholder="搜索规则名 / 指定客服 / 标签（全量匹配）"
                value={ruleSearch} onChange={(e) => setRuleSearch(e.target.value)} />
            )}
            {rules.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--dim)]">暂无抽检规则。先建一条规则，例如随机抽检 10%。</p>
            ) : visibleRules.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--dim)]">没有符合搜索的抽检规则，换个关键词试试。</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {visibleRules.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] px-3 py-2 text-sm">
                    <span className="font-medium">{r.name}</span>
                    <Pill tone="blue">{r.type === "random" ? `随机 ${r.ratio}%` : r.type === "agent" ? `指定客服 ${r.agentName}` : `指定标签 ${r.tag}`}</Pill>
                    {!r.enabled && <Pill tone="gray">已停用</Pill>}
                    <span className="ml-auto flex gap-2">
                      <button className={ghostCls} disabled={!r.enabled || runSampling.isPending}
                        onClick={() => runSampling.mutate(r.id)}>执行抽检</button>
                      <ConfirmDelete label="删除" onConfirm={() => deleteRule.mutate(r.id)} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <Field label="规则名称"><input {...FIELDS.saveQaSampleRule.name} className={inputCls} value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="如：随机抽检 10%" /></Field>
              <Field label="规则类型">
                <select className={inputCls} value={ruleType} onChange={(e) => setRuleType(e.target.value as QaRule["type"])}>
                  <option value="random">随机比例</option>
                  <option value="agent">指定客服</option>
                  <option value="tag">指定标签</option>
                </select>
              </Field>
              {ruleType === "random" && (
                <Field label="抽检比例 %"><input {...FIELDS.saveQaSampleRule.ratio} className={inputCls} value={ruleRatio}
                  onChange={(e) => setRuleRatio(Math.max(1, Math.min(100, Number(e.target.value) || 10)))} /></Field>
              )}
              {ruleType === "agent" && (
                <Field label="客服姓名"><input {...FIELDS.saveQaSampleRule.agentName} className={inputCls} value={ruleAgent} onChange={(e) => setRuleAgent(e.target.value)} placeholder="如：客服小李" /></Field>
              )}
              {ruleType === "tag" && (
                <Field label="标签"><input {...FIELDS.saveQaSampleRule.tag} className={inputCls} value={ruleTag} onChange={(e) => setRuleTag(e.target.value)} placeholder="如：投诉" /></Field>
              )}
              <button className={btnCls} disabled={!ruleName.trim() || (ruleType === "agent" && !ruleAgent.trim()) || (ruleType === "tag" && !ruleTag.trim()) || saveRule.isPending} onClick={() => saveRule.mutate()}>保存规则</button>
              <button className={ghostCls} disabled={runSampling.isPending || !rules.some((r) => r.enabled)}
                onClick={() => runSampling.mutate(undefined)}>执行全部启用规则</button>
            </div>
            <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-[var(--border)] pt-3">
              <Field label="手动抽检（真实会话 ID，演示会话不能抽检）"><input {...FIELDS.sampleConversation.conversationId} className={inputCls} inputMode="numeric" value={manualConvId}
                onChange={(e) => setManualConvId(e.target.value.replace(/[^0-9]/g, ""))} placeholder="如：12" /></Field>
              <button className={ghostCls} disabled={!manualConvId || manualSample.isPending} onClick={() => manualSample.mutate()}>手动抽检</button>
            </div>
          </section>

          {/* 质检队列 */}
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">质检队列</h2>
              <span className="text-sm text-[var(--dim)]">共 {counts.total} 条 · 待复核 {counts.pending} · 已复核 {counts.reviewed}</span>
              <span className="ml-auto flex flex-wrap gap-2">
                <input type="search" maxLength={80} aria-label="搜索质检队列" className={inputCls}
                  placeholder="搜访客/敏感词/标签/会话号（服务端全量匹配）"
                  value={qSearch} onChange={(e) => setQSearch(e.target.value)} />
                <select className={inputCls} aria-label="复核状态" value={qStatus}
                  onChange={(e) => setQStatus(e.target.value as typeof qStatus)}>
                  <option value="pending_review">待复核</option>
                  <option value="reviewed">已复核</option>
                  <option value="all">全部</option>
                </select>
                <select className={inputCls} aria-label="客服" value={qAgent} onChange={(e) => setQAgent(e.target.value)}>
                  <option value="">全部客服</option>
                  {agentNames.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <select className={inputCls} aria-label="技能组" value={qGroup} onChange={(e) => setQGroup(e.target.value)}>
                  <option value="">全部技能组</option>
                  {skillGroups.map((g) => <option key={g.id} value={g.name}>{g.name}</option>)}
                </select>
                <button className={ghostCls} onClick={() => void queueQ.refetch()}>刷新</button>
              </span>
            </div>
            {queueQ.data?.truncated && (
              <p role="status" className="mt-2 text-xs text-amber-600 num">
                当前筛选共 {queueQ.data.total} 条，列表待复核优先显示 {queueQ.data.limit} 条，更早已复核记录在此不可见（可按上方搜索/客服/技能组缩小范围）。
              </p>
            )}
            {queueQ.isLoading ? (
              <p className="py-8 text-center text-sm text-[var(--dim)]">正在加载质检队列…</p>
            ) : queueQ.isError ? (
              <p className="py-8 text-center text-sm text-[var(--dim)]">加载失败。<button className="font-medium text-[var(--accent)] underline" onClick={() => void queueQ.refetch()}>重试</button></p>
            ) : queue.length === 0 ? (
              <Empty text={qSearch.trim() ? "没有符合搜索的质检记录，换个关键词试试。" : "暂无质检记录。会话关闭后自动生成质检，或用上方规则抽检进行中会话。"} />
            ) : (
              <ul className="mt-3 space-y-2">
                {queue.map((item) => (
                  <li key={item.conversationId} className="rounded-xl border border-[var(--border)] px-3 py-3">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <button className="font-semibold text-[var(--accent)]" onClick={() => openConversation(item.conversationId)}>
                        #{item.conversationId} {item.visitorName}
                      </button>
                      <span className="text-[var(--dim)]">{item.assignee || "未指派"}{item.routingGroup ? ` · ${item.routingGroup}` : ""}</span>
                      <Pill tone={item.source === "sampled" ? "blue" : "gray"}>{item.source === "sampled" ? "抽检" : "关闭自动"}</Pill>
                      {item.source === "sampled" && item.sampleRule && <span className="text-xs text-[var(--dim)]">{item.sampleRule}{item.sampledBy ? ` · ${item.sampledBy}` : ""}</span>}
                      <span className="ml-auto flex items-center gap-2">
                        {item.reviewStatus === "reviewed" ? <Pill tone="green">已复核</Pill> : <Pill tone="amber">待复核</Pill>}
                        <button className={ghostCls} onClick={() => startReview(item)}>
                          {item.reviewStatus === "reviewed" ? "重新复核" : "复核"}
                        </button>
                      </span>
                    </div>
                    <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-[var(--dim)]">
                      <span>AI 评分：<span className="font-medium text-[var(--text)] num">{scoreText(item.qualityScore)}</span></span>
                      <span>最终评分：<span className="font-medium text-[var(--text)] num">{scoreText(item.finalScore)}</span></span>
                      <span>是否解决：{(item.finalResolved ?? item.resolved) == null ? "未判定" : (item.finalResolved ?? item.resolved) ? "已解决" : "未解决"}</span>
                      {item.sensitiveHits && <span className="font-medium text-[var(--danger)]">敏感词：{item.sensitiveHits}</span>}
                      {item.tags && <span>标签：{item.tags}</span>}
                      <span>{fmtTime(item.createdAt, "zh-CN")}</span>
                    </dl>
                    {item.reviewStatus === "reviewed" && (
                      <p className="mt-1.5 text-sm text-[var(--dim)]">复核：{item.reviewer}{item.reviewedAt ? ` · ${fmtTime(item.reviewedAt, "zh-CN")}` : ""}{item.reviewComment ? ` · 「${item.reviewComment}」` : ""}</p>
                    )}
                    {reviewingId === item.conversationId && reviewing && (
                      <div className="mt-3 rounded-xl bg-[var(--surface2)] p-3">
                        <p className="text-sm font-medium">复核 #{item.conversationId} {item.visitorName}</p>
                        {item.qualityScore != null ? (
                          <label className="mt-2 flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={reviewAgree} onChange={(e) => setReviewAgree(e.target.checked)} />
                            同意 AI 评分（{item.qualityScore} / 5{item.resolved != null ? ` · ${item.resolved ? "已解决" : "未解决"}` : ""}）
                          </label>
                        ) : (
                          <p className="mt-2 text-sm text-[var(--dim)]">AI 未评分（模型未配置），请填写修正分数。</p>
                        )}
                        {!reviewAgree && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Field label="修正分数">
                              <select className={inputCls} value={reviewScore} onChange={(e) => setReviewScore(Number(e.target.value))}>
                                {[1, 2, 3, 4, 5].map((s) => <option key={s} value={s}>{s} 分</option>)}
                              </select>
                            </Field>
                          </div>
                        )}
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Field label="是否解决">
                            <select className={inputCls} value={reviewResolved} onChange={(e) => setReviewResolved(e.target.value as typeof reviewResolved)}>
                              <option value="">保持 AI 判定</option>
                              <option value="yes">已解决</option>
                              <option value="no">未解决</option>
                            </select>
                          </Field>
                          <Field label="复核评语（必填）">
                            <input {...FIELDS.reviewQuality.comment} className={`${inputCls} w-64 max-w-full`} value={reviewComment}
                              onChange={(e) => setReviewComment(e.target.value)} placeholder="如：回复切题但未确认客户是否满意" />
                          </Field>
                        </div>
                        <div className="mt-3 flex gap-2">
                          <button className={btnCls} disabled={!reviewComment.trim() || submitReview.isPending}
                            onClick={() => submitReview.mutate()}>提交复核</button>
                          <button className={ghostCls} onClick={() => setReviewingId(null)}>取消</button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {tab === "report" && (
        <div className="mt-4 space-y-4">
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-end gap-2">
              <Field label="客服">
                <select className={inputCls} value={repAgent} onChange={(e) => setRepAgent(e.target.value)}>
                  <option value="">全部客服</option>
                  {agentNames.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </Field>
              <Field label="技能组">
                <select className={inputCls} value={repGroup} onChange={(e) => setRepGroup(e.target.value)}>
                  <option value="">全部技能组</option>
                  {skillGroups.map((g) => <option key={g.id} value={g.name}>{g.name}</option>)}
                </select>
              </Field>
              <Field label="开始日期"><input className={inputCls} type="date" value={repFrom} onChange={(e) => setRepFrom(e.target.value)} /></Field>
              <Field label="结束日期"><input className={inputCls} type="date" value={repTo} onChange={(e) => setRepTo(e.target.value)} /></Field>
              <button className={ghostCls} onClick={() => void reportQ.refetch()}>刷新</button>
              <button className={btnCls} disabled={exportCsv.isPending || !rep || rep.overall.total === 0}
                onClick={() => exportCsv.mutate()}>导出 CSV</button>
              <span className="text-xs text-[var(--dim)]">日期按你所在时区计算，结束日含全天</span>
            </div>
            {reportQ.isLoading ? (
              <p className="py-8 text-center text-sm text-[var(--dim)]">正在加载报表…</p>
            ) : reportQ.isError || !rep ? (
              <p className="py-8 text-center text-sm text-[var(--dim)]">加载失败。<button className="font-medium text-[var(--accent)] underline" onClick={() => void reportQ.refetch()}>重试</button></p>
            ) : rep.overall.total === 0 ? (
              <Empty text="暂无质检数据。会话关闭后自动生成质检，或在质检队列里抽检进行中会话。" />
            ) : (
              <>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-[var(--border)] p-3">
                    <p className="text-xs text-[var(--dim)]">质检会话</p>
                    <p className="mt-1 text-2xl font-bold num">{rep.overall.total}</p>
                    <p className="text-xs text-[var(--dim)]">已复核 {rep.overall.reviewed} · 待复核 {rep.overall.pending}</p>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] p-3">
                    <p className="text-xs text-[var(--dim)]">平均分</p>
                    <p className="mt-1 text-2xl font-bold num">{rep.overall.avgScore == null ? "—" : `${rep.overall.avgScore} / 5`}</p>
                    <p className="text-xs text-[var(--dim)]">最终分口径（复核分覆盖 AI 分）</p>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] p-3">
                    <p className="text-xs text-[var(--dim)]">解决率</p>
                    <p className="mt-1 text-2xl font-bold num">{rep.overall.resolvedRate == null ? "—" : `${rep.overall.resolvedRate}%`}</p>
                    <p className="text-xs text-[var(--dim)]">已解决 {rep.overall.resolvedCount} / {rep.overall.resolvedTotal}</p>
                  </div>
                  <div className="rounded-xl border border-[var(--border)] p-3">
                    <p className="text-xs text-[var(--dim)]">敏感词命中</p>
                    <p className="mt-1 text-2xl font-bold num">{rep.overall.sensitiveHitCount}</p>
                    <p className="text-xs text-[var(--dim)]">命中日志条数</p>
                  </div>
                </div>
                <div className="mt-4">
                  <h3 className="text-sm font-semibold">评分分布</h3>
                  <ul className="mt-2 space-y-1.5">
                    {([5, 4, 3, 2, 1] as const).map((s) => (
                      <li key={s} className="flex items-center gap-2 text-sm">
                        <span className="w-8 shrink-0 text-[var(--dim)] num">{s} 分</span>
                        <span className="h-3 flex-1 overflow-hidden rounded-full bg-[var(--surface2)]">
                          <span className="block h-full rounded-full bg-[var(--accent)]"
                            style={{ width: `${Math.round((rep.overall.distribution[s] / distMax) * 100)}%` }} />
                        </span>
                        <span className="w-8 shrink-0 text-right num">{rep.overall.distribution[s]}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  <div>
                    <h3 className="text-sm font-semibold">按客服</h3>
                    <div className="jz-table-wrap mt-2 rounded-xl border border-[var(--border)]">
                      <table className="w-full text-left text-sm">
                        <thead><tr className="text-xs text-[var(--dim)]">
                          <th className="px-3 py-2 font-medium">客服</th><th className="px-3 py-2 font-medium">会话</th>
                          <th className="px-3 py-2 font-medium">平均分</th><th className="px-3 py-2 font-medium">解决率</th>
                          <th className="px-3 py-2 font-medium">敏感词</th>
                        </tr></thead>
                        <tbody>
                          {rep.byAgent.map((r) => (
                            <tr key={r.name} className="border-t border-[var(--border)]">
                              <td className="px-3 py-2">{r.name}</td>
                              <td className="px-3 py-2 num">{r.total}</td>
                              <td className="px-3 py-2 num">{r.avgScore == null ? "—" : `${r.avgScore} / 5`}</td>
                              <td className="px-3 py-2 num">{r.resolvedRate == null ? "—" : `${r.resolvedRate}%`}</td>
                              <td className="px-3 py-2 num">{r.sensitiveHitCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold">按技能组</h3>
                    <div className="jz-table-wrap mt-2 rounded-xl border border-[var(--border)]">
                      <table className="w-full text-left text-sm">
                        <thead><tr className="text-xs text-[var(--dim)]">
                          <th className="px-3 py-2 font-medium">技能组</th><th className="px-3 py-2 font-medium">会话</th>
                          <th className="px-3 py-2 font-medium">平均分</th><th className="px-3 py-2 font-medium">解决率</th>
                          <th className="px-3 py-2 font-medium">敏感词</th>
                        </tr></thead>
                        <tbody>
                          {rep.byGroup.map((r) => (
                            <tr key={r.name} className="border-t border-[var(--border)]">
                              <td className="px-3 py-2">{r.name}</td>
                              <td className="px-3 py-2 num">{r.total}</td>
                              <td className="px-3 py-2 num">{r.avgScore == null ? "—" : `${r.avgScore} / 5`}</td>
                              <td className="px-3 py-2 num">{r.resolvedRate == null ? "—" : `${r.resolvedRate}%`}</td>
                              <td className="px-3 py-2 num">{r.sensitiveHitCount}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {tab === "words" && (
        <div className="mt-4 space-y-4">
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="font-semibold">敏感词库</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">规则匹配，不依赖大模型；客服发送前命中会弹提醒，访客消息命中在客服侧标红并记日志。全部停用即不再检测；把词库删空才会回落内置词表。</p>
            <input type="search" maxLength={80} aria-label="搜索敏感词" className={`${inputCls} mt-3`}
              placeholder="搜索敏感词、分类或添加人（服务端全量匹配）"
              value={wordSearch} onChange={(e) => setWordSearch(e.target.value)} />
            {wordsQ.data?.truncated && (
              <p className="mt-1 text-xs text-amber-600">符合条件共 {wordsQ.data.total} 个敏感词，仅显示前 {wordsQ.data.limit} 个，请搜索缩小范围定位停用/删除（命中检测不受此限）。</p>
            )}
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <Field label="敏感词"><input {...FIELDS.saveSensitiveWord.word} className={inputCls} value={newWord} onChange={(e) => setNewWord(e.target.value)}
                placeholder="如：加私人微信" /></Field>
              <Field label="分类"><input {...FIELDS.saveSensitiveWord.category} className={inputCls} value={newCategory} onChange={(e) => setNewCategory(e.target.value)} /></Field>
              <button className={btnCls} disabled={!newWord.trim() || saveWord.isPending} onClick={() => saveWord.mutate()}>添加敏感词</button>
              <button className={ghostCls} onClick={() => void wordsQ.refetch()}>刷新</button>
            </div>
            {wordsQ.isLoading ? (
              <p className="py-8 text-center text-sm text-[var(--dim)]">正在加载敏感词库…</p>
            ) : words.length === 0 ? (
              <Empty text={(wordsQ.data?.grandTotal ?? 0) > 0
                ? "没有符合条件的敏感词，换个关键词试试。"
                : "敏感词库为空，命中检测将回落内置词表。"} />
            ) : (
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {words.map((w) => (
                  <li key={w.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] px-3 py-2 text-sm">
                    <span className="font-medium">{w.word}</span>
                    <Pill tone="gray">{w.category}</Pill>
                    {!w.enabled && <Pill tone="gray">已停用</Pill>}
                    <span className="ml-auto flex gap-2">
                      <button className={ghostCls} onClick={() => toggleWord.mutate({ id: w.id, enabled: !w.enabled })}>
                        {w.enabled ? "停用" : "启用"}
                      </button>
                      <ConfirmDelete label="删除" onConfirm={() => deleteWord.mutate(w.id)} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="font-semibold">命中日志</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">访客/客服消息命中敏感词的明细（命中词、处理方式、操作人、所属会话），最新在前。</p>
            <input aria-label="搜索命中日志" className={`${inputCls} mt-3`} maxLength={80}
              placeholder="搜索命中词或操作人（服务端全量匹配）"
              value={logSearch} onChange={(e) => setLogSearch(e.target.value)} />
            {logsQ.data?.truncated && (
              <p className="mt-1 text-xs text-amber-600">符合条件共 {logsQ.data.total} 条命中日志，仅显示最近 {logsQ.data.limit} 条，请搜索缩小范围。</p>
            )}
            {logsQ.isLoading ? (
              <p className="py-8 text-center text-sm text-[var(--dim)]">正在加载命中日志…</p>
            ) : logsQ.isError ? (
              <ErrorState text="命中日志加载失败，请重试。" onRetry={() => void logsQ.refetch()} />
            ) : (logsQ.data?.logs.length ?? 0) === 0 ? (
              <Empty text={logSearch.trim() ? "没有符合条件的命中日志，换个关键词试试。" : "暂无敏感词命中日志。"} />
            ) : (
              <ul className="mt-3 divide-y divide-[var(--border)]">
                {(logsQ.data?.logs ?? []).map((l) => (
                  <li key={l.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-2.5 text-sm">
                    <span className="font-medium text-[var(--danger)]">{l.word}</span>
                    <Pill tone="gray">{l.sender === "visitor" ? "访客" : "客服"}</Pill>
                    <span className="min-w-0 flex-1 text-[var(--dim)]">
                      {sensitiveActionLabel[l.action] ?? l.action}
                      {l.operator ? ` · 操作人 ${l.operator}` : ""} · 会话 #{l.conversationId}
                    </span>
                    <span className="shrink-0 text-xs text-[var(--dim)] num">{fmtTime(l.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

/* ---------------- 开发文档 ---------------- */
function Code({ children, toast }: { children: string; toast?: (t: string) => void }) {
  const { t } = useLocale();
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <pre className="scrollthin overflow-x-auto rounded-xl bg-[#101a2e] p-4 text-[13px] leading-relaxed text-[#dbe7ff]">{children}</pre>
      <button aria-label={t.docsCopyAria} className="absolute right-2 top-2 rounded-md bg-white/10 px-2 py-1 text-xs text-white"
        onClick={() => {
          const done = () => { setCopied(true); setTimeout(() => setCopied(false), 1500); };
          if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(children).then(done, () => toast?.(t.docsCopyFail));
          } else toast?.(t.docsCopyUnsupported);
        }}>
        {copied ? t.docsCopied : t.docsCopy}
      </button>
    </div>
  );
}
function DocsTable({ head, rows }: { head: [string, string]; rows: [string, string][] }) {
  return (
    <div className="mt-3 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <table className="w-full table-fixed text-left text-sm">
        <thead><tr className="border-b border-[var(--border)] text-[var(--dim)]"><th className="w-2/5 px-4 py-2 font-medium">{head[0]}</th><th className="px-4 py-2 font-medium">{head[1]}</th></tr></thead>
        <tbody>
          {rows.map(([a, b]) => (
            <tr key={a} className="border-b border-[var(--border)] last:border-0">
              <td className="break-words px-4 py-2 align-top"><code className="break-all text-[var(--accent)]">{a}</code></td>
              <td className="break-words px-4 py-2 align-top text-[var(--dim)]">{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Docs({ settings, sdk, goVisitor, toast }: { settings: Settings; sdk: SdkState; goVisitor: () => void; toast: (t: string) => void }) {
  const { t } = useLocale();
  const call = (fn: (jz: Jz) => void) => window.juzhong?.(fn);
  const playground: [string, () => void][] = [
    ["jz.open()", () => call((jz) => jz.open())],
    ["jz.close()", () => call((jz) => jz.close())],
    ["jz.toggle()", () => call((jz) => jz.toggle())],
    [t.docsPlayIdentify, () => call((jz) => jz.identify({ id: "user-1001", profile: { name: "张小明" } }))],
    ["jz.reset()", () => call((jz) => jz.reset())],
    ["setLocale en", () => call((jz) => jz.setLocale("en"))],
    ["setLocale zh-CN", () => call((jz) => jz.setLocale("zh-CN"))],
    [t.docsPlayDark, () => call((jz) => jz.setColorScheme("dark"))],
    [t.docsPlayLight, () => call((jz) => jz.setColorScheme("light"))],
    [t.docsPlayRouting, () => call((jz) => jz.setRouting("售后组"))],
    ["registerQuickReply", () => call((jz) => jz.registerQuickReply({ id: "order", label: "查订单", text: "我想查一下订单状态" }))],
    ["registerComposerAction", () => call((jz) => jz.registerComposerAction({ id: "coupon", label: "领优惠券" }))],
    ["setPresend", () => call((jz) => jz.setPresend({ text: "您好，我想咨询一下…" }))],
    ["setPickerData + openPicker", () => call((jz) => { jz.setPickerData("订单", ["订单A", "订单B"]); jz.openPicker("订单"); })],
  ];
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 pb-12 pt-safe">
      <div className="pt-5">
        <img src={docsBannerImg} alt="开发者在笔记本电脑上编写代码" className="mb-4 h-44 w-full rounded-2xl object-cover" loading="lazy" />
        <h1 className="text-xl font-bold">{t.navDocs}</h1>
        <p className="mt-1 text-sm text-[var(--dim)]">{t.docsVersion}</p>
        <p className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm leading-relaxed text-[var(--dim)]">
          {t.docsIntroBefore}<strong className="text-[var(--text)]">聚众客服</strong>{t.docsIntroMid}<code>window.juzhong</code> / <code>window.juzhongLink</code>{t.docsIntroAfter}
        </p>
        <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
          <h2 className="text-sm font-bold">{t.docsChangelogTitle}</h2>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed text-[var(--dim)]">
            {t.docsChangelog.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </div>
      </div>

      <section aria-label={t.docsS1Title}>
        <h2 className="mb-2 text-lg font-bold">{t.docsS1Title}</h2>
        <p className="mb-2 text-sm text-[var(--dim)]">{t.docsS1Body}</p>
        <Code toast={toast}>{t.docsSnippet.replace("__ORIGIN__", window.location.origin).replace("__CHANNEL_ID__", settings.channelId)}</Code>
        <p className="mt-2 text-sm text-[var(--dim)]">{t.docsS1Note}</p>
      </section>

      <section aria-label={t.docsS2Title}>
        <h2 className="mb-2 text-lg font-bold">{t.docsS2Title}</h2>
        <p className="mb-2 text-sm text-[var(--dim)]">{t.docsS2Body}</p>
        <Code toast={toast}>{t.docsSdkExample}</Code>
        <DocsTable head={[t.docsCmdHeadCmd, t.docsCmdHeadDesc]} rows={t.docsCommandRows} />
        <h3 className="mb-2 mt-5 font-bold">{t.docsEventsTitle}</h3>
        <p className="text-sm text-[var(--dim)]">{t.docsEventsIntro}</p>
        <DocsTable head={[t.docsEventHeadEvent, t.docsEventHeadDetail]} rows={t.docsEventRows} />
      </section>

      <section aria-label={t.docsPlayTitle} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <h2 className="font-bold">{t.docsPlayTitle}</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {t.docsPlayStatus(sdk.state, sdk.open)}<button className="mx-1 font-medium text-[var(--accent)] underline" onClick={goVisitor}>{t.navVisitor}</button>{t.docsPlayAfter}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {playground.map(([label, fn]) => (
            <button key={label} className={ghostCls} onClick={() => { fn(); toast(t.docsPlayToast(label)); }}>{label}</button>
          ))}
        </div>
      </section>

      <section aria-label={t.docsS3Title}>
        <h2 className="mb-2 text-lg font-bold">{t.docsS3Title}</h2>
        {t.docsS3Body.map((para) => (
          <p key={para} className="mb-2 text-sm leading-relaxed text-[var(--dim)]">{para}</p>
        ))}
        <Code toast={toast}>{t.docsLinkExample}</Code>
      </section>

      <section aria-label={t.docsS4Title}>
        <h2 className="mb-2 text-lg font-bold">{t.docsS4Title}</h2>
        <p className="mb-2 text-sm text-[var(--dim)]">{t.docsS4Body}</p>
        <Code toast={toast}>{t.docsExtensionExample}</Code>
      </section>

      <section aria-label={t.docsS5Title}>
        <h2 className="mb-2 text-lg font-bold">{t.docsS5Title}</h2>
        <p className="mb-2 text-sm text-[var(--dim)]">{t.docsS5Body}</p>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-[var(--dim)]">
          {t.docsHttpBullets.map((line) => <li key={line}>{line}</li>)}
        </ul>
        <div className="mt-3">
          <Code toast={toast}>{t.docsHttpExample}</Code>
        </div>
      </section>

      <section aria-label={t.docsS6Title}>
        <h2 className="mb-2 text-lg font-bold">{t.docsS6Title}</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-[var(--dim)]">
          {t.docsBoundaryBullets.map((line) => <li key={line}>{line}</li>)}
        </ul>
      </section>

      <section aria-label={t.docsS7Title}>
        <h2 className="mb-2 text-lg font-bold">{t.docsS7Title}</h2>
        {t.docsS7Body.map((para) => (
          <p key={para} className="mb-2 text-sm leading-relaxed text-[var(--dim)]">{para}</p>
        ))}
        <Code toast={toast}>{t.docsWechatExample}</Code>
      </section>

      <section aria-label="访客窗新能力（1.6.0）">
        <h2 className="mb-2 text-lg font-bold">8. 访客窗新能力（1.6.0）</h2>
        <div className="mb-3 grid gap-3 sm:grid-cols-2">
          <img src={guideAiImg} alt="小聚 AI 客服引导图" className="h-44 w-full rounded-2xl bg-white object-contain" loading="lazy" />
          <img src={guideTransferImg} alt="小聚资金流转引导图" className="h-44 w-full rounded-2xl bg-white object-contain" loading="lazy" />
        </div>
        <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--dim)]">
          <li>聊天窗新增小聚表情包（12 张原创表情图片）、图片消息（JPG/PNG/WebP/GIF，最大 5MB，点开放大），访客与客服两端互通。</li>
          <li>会话顶栏新增语音通话与视频通话（WebRTC 点对点，信令经服务端轮询）：来电弹窗、接听/拒绝、静音、摄像头开关与前后摄像头切换、挂断后留系统消息；60 秒无人接听记为未接听并提示转文字留言。</li>
          <li>通话需要浏览器授予麦克风/摄像头权限（HTTPS 环境）；权限被拒或浏览器受限时会如实提示。真机通话效果待真机验证，接入方请在目标设备与浏览器上实测后再对外开通。</li>
          <li>聊天内可发转账与红包（红包单笔上限 200 元、转账单笔上限 5000 元），卡片状态就地更新（待领取/已领取/已退回/已过期）。</li>
          <li>支付需自备商户号：管理员在「交易资金 → 支付配置」填微信支付/支付宝商户号与密钥（密钥永不回显），并在商户平台开通相应转账权限；未配置时入口置灰并提示「未配置支付渠道，请先在后台配置」，系统只提供接线和记录、不碰资金。</li>
          <li>SDK 契约不变：window.juzhong / window.juzhongLink / juzhong:ready 与既有命令、事件保持原样，新能力在聊天窗内直接可用，无需改接入代码。</li>
          <li>带上下文咨询（v2.8.5）：商品页/订单页把卡片带进对话，客服与 AI 一眼看到访客在问什么。嵌入站点可用 data-context-card 传 JSON，或运行时调用 jz.setContext(card)（未建会话作首条上下文、已建会话直接发卡）/ jz.sendCard(card, "这款有货吗？")（打开聊天并发送）。商品卡：{"{type:'product',title,priceCents（整数分）,imageUrl,url,sku,stockLabel,attributes:[{label,value}]}"}；订单卡：{"{type:'order',orderNo,title,amountCents,statusLabel,logisticsLabel,items:[{name,qty,priceCents}],url}"}。链接只认 http/https，服务端校验后落库。</li>
        </ul>
      </section>

    </div>
  );
}

/* ---------------- 交易资金（v1.6.0） ----------------
   交易记录 / 售后单（退款全额·部分与扣款）/ 资金账本 / 支付配置。
   管理员可操作资金；普通客服只能查看记录、提交售后申请。
   支付渠道未配置时明确显示「未配置」，绝不假装打款成功；
   密钥保存后永不回显。系统只提供接线和记录、不碰资金。 */
const TX_STATUS_META: Record<Transaction["status"], { label: string; tone: PillTone }> = {
  paid: { label: "已支付", tone: "blue" },
  refunded: { label: "已退款", tone: "green" },
  partially_refunded: { label: "部分退款", tone: "amber" },
  deducted: { label: "已扣款", tone: "gray" },
};
const AFTERSALE_STATUS_META: Record<AfterSale["status"], { label: string; tone: PillTone }> = {
  pending: { label: "待处理", tone: "amber" },
  processing: { label: "处理中", tone: "blue" },
  completed: { label: "已完成", tone: "green" },
  failed: { label: "失败", tone: "red" },
};
const LEDGER_TYPE_LABEL: Record<LedgerItem["refType"], string> = {
  transfer: "转账", redpacket: "红包", refund: "退款", deduction: "扣款",
};
function Funds({ currentUser, toast, invalidate }: {
  currentUser: CurrentUser; toast: (t: string) => void; invalidate: () => void;
}) {
  const { locale } = useLocale();
  const isAdmin = currentUser.role === "admin";
  const [tab, setTab] = useState<"tx" | "after" | "ledger" | "pay">("tx");
  const [ledgerStatus, setLedgerStatus] = useState("");
  const [ledgerType, setLedgerType] = useState("");
  const [txStatus, setTxStatus] = useState("");
  const [txSearch, setTxSearch] = useState("");
  const [afterStatus, setAfterStatus] = useState("");
  /* v3.0.9：售后/账本关键词搜索传参服务端（订单号/凭证号核账） */
  const [afterSearch, setAfterSearch] = useState("");
  const [fundsLedgerSearch, setFundsLedgerSearch] = useState("");
  /* 无筛选订单供售后下拉/订单信息关联（可退优先窗口）；列表展示走
     带筛选查询，避免筛选把下拉与售后单的订单信息一并滤掉。 */
  const txQ = useQuery({ queryKey: ["transactions"], queryFn: () => api.listTransactions({}), refetchInterval: 10000 });
  /* v3.0.2：订单搜索/状态、售后状态筛选传参服务端——此前服务端
     有筛选却未接前端，超 500 条后更早已退款订单/已完成售后单查不到。 */
  const txListQ = useQuery({
    queryKey: ["transactions", txStatus, txSearch.trim()],
    queryFn: () => api.listTransactions({
      ...(txStatus ? { status: txStatus as Transaction["status"] } : {}),
      search: txSearch.trim(),
    }),
    refetchInterval: 10000,
  });
  const afterQ = useQuery({
    queryKey: ["afterSales", afterStatus, afterSearch.trim()],
    queryFn: () => api.listAfterSales({
      ...(afterStatus ? { status: afterStatus as AfterSale["status"] } : {}),
      search: afterSearch.trim(),
    }),
    refetchInterval: 10000,
  });
  /* v3.0.1：账本筛选下推服务端——此前拉无筛选 1000 窗口再前端
     过滤，窗口被其他状态/类型占满时筛选误报暂无记录（导出却有）。 */
  const ledgerQ = useQuery({
    queryKey: ["ledger", ledgerStatus, ledgerType, fundsLedgerSearch.trim()],
    queryFn: () => api.listLedger({
      ...(ledgerStatus ? { status: ledgerStatus as LedgerItem["status"] } : {}),
      ...(ledgerType ? { refType: ledgerType as LedgerItem["refType"] } : {}),
      search: fundsLedgerSearch.trim(),
    }),
    refetchInterval: 10000,
  });
  const payQ = useQuery({ queryKey: ["payConfig"], queryFn: () => api.getPayConfig({}) });
  /* 资金汇总（v2.0.0 getFundsSummary，预聚合全量口径，不受列表截断） */
  const [summaryRange, setSummaryRange] = useState<"all" | "7d" | "30d">("all");
  const summaryFrom = summaryRange === "all" ? ""
    : new Date(Date.now() - (summaryRange === "7d" ? 7 : 30) * 86400000).toISOString();
  const summaryQ = useQuery({
    queryKey: ["fundsSummary", summaryRange],
    queryFn: () => api.getFundsSummary({ from: summaryFrom, to: "", timeZone: viewerTimeZone() }),
    refetchInterval: 10000,
  });
  const transactions = txQ.data?.items ?? [];
  const visibleTransactions = txListQ.data?.items ?? [];
  const afterSales = afterQ.data?.items ?? [];
  const ledgerItems = ledgerQ.data?.items ?? [];
  const txById = new Map(transactions.map((x) => [x.id, x]));

  /* 新增订单（仅管理员） */
  const [txForm, setTxForm] = useState({ orderNo: "", sellerName: "", buyerName: "", productName: "", amount: "" });
  const [txError, setTxError] = useState("");
  const txKeyRef = useRef<RequestKeySlot>(null);
  const createTx = useMutation({
    mutationFn: () => api.createTransaction({
      orderNo: txForm.orderNo.trim(), sellerName: txForm.sellerName.trim(),
      buyerName: txForm.buyerName.trim(), productName: txForm.productName.trim(),
      amountCents: parseYuanToCents(txForm.amount) ?? 0,
      clientRequestId: requestKeyFor(txKeyRef,
        `tx:${txForm.orderNo.trim()}|${txForm.sellerName.trim()}|${txForm.buyerName.trim()}|${txForm.productName.trim()}|${txForm.amount.trim()}`),
    }),
    onSuccess: () => {
      txKeyRef.current = null;
      toast("订单已新增");
      setTxForm({ orderNo: "", sellerName: "", buyerName: "", productName: "", amount: "" });
      setTxError(""); invalidate();
    },
    onError: (e) => setTxError(e instanceof Error && e.message ? e.message : "新增订单失败，请重试"),
  });
  const submitTx = () => {
    if (!txForm.sellerName.trim()) { setTxError("请填写出售方"); return; }
    if (!txForm.buyerName.trim()) { setTxError("请填写购买方"); return; }
    if (!txForm.productName.trim()) { setTxError("请填写商品"); return; }
    if (!txForm.amount.trim()) { setTxError("请输入大于 0 的订单金额"); return; }
    const txCents = parseYuanToCents(txForm.amount);
    if (txCents == null) { setTxError(AMOUNT_FORMAT_ERROR); return; }
    if (txCents <= 0) { setTxError("请输入大于 0 的订单金额"); return; }
    setTxError(""); createTx.mutate();
  };

  /* 售后申请（管理员与普通客服均可提交；大额超 1000 元二次确认） */
  const [afterForm, setAfterForm] = useState({ transactionId: 0, type: "refund" as "refund" | "deduction", amount: "", reason: "" });
  const [afterError, setAfterError] = useState("");
  const [needConfirm, setNeedConfirm] = useState(false);
  const afterKeyRef = useRef<RequestKeySlot>(null);
  const createAfter = useMutation({
    mutationFn: (confirmed: boolean) => api.createAfterSale({
      transactionId: afterForm.transactionId, type: afterForm.type,
      amountCents: parseYuanToCents(afterForm.amount) ?? 0,
      reason: afterForm.reason.trim(), confirmed,
      /* 二次确认与重试是同一次提交意图，confirmed 不进签名 */
      clientRequestId: requestKeyFor(afterKeyRef,
        `after:${afterForm.transactionId}|${afterForm.type}|${afterForm.amount.trim()}|${afterForm.reason.trim()}`),
    }),
    onSuccess: (r) => {
      if (r.needConfirm) { setNeedConfirm(true); setAfterError(r.message); return; }
      afterKeyRef.current = null;
      toast(r.message);
      setAfterForm({ transactionId: 0, type: "refund", amount: "", reason: "" });
      setAfterError(""); setNeedConfirm(false); invalidate();
    },
    onError: (e) => setAfterError(e instanceof Error && e.message ? e.message : "提交售后申请失败，请重试"),
  });
  const submitAfter = (confirmed = false) => {
    if (!afterForm.transactionId) { setAfterError("请选择订单"); return; }
    if (!afterForm.amount.trim()) { setAfterError("请输入大于 0 的金额"); return; }
    const afterCents = parseYuanToCents(afterForm.amount);
    if (afterCents == null) { setAfterError(AMOUNT_FORMAT_ERROR); return; }
    if (afterCents <= 0) { setAfterError("请输入大于 0 的金额"); return; }
    if (!afterForm.reason.trim()) { setAfterError("请填写售后原因"); return; }
    if (afterCents > 100000 && !confirmed) {
      setNeedConfirm(true);
      setAfterError(`单笔${afterForm.type === "refund" ? "退款" : "扣款"} ${yuan(afterCents)} 超过 1000 元，请二次确认后提交`);
      return;
    }
    setAfterError(""); createAfter.mutate(confirmed);
  };
  const selectedTx = txById.get(afterForm.transactionId);

  /* 售后打款 / 凭证确认（仅管理员） */
  const [payeeAccounts, setPayeeAccounts] = useState<Record<number, string>>({});
  const [vouchers, setVouchers] = useState<Record<number, string>>({});
  const payout = useMutation({
    mutationFn: (afterSaleId: number) => api.executeAfterSalePayout({
      afterSaleId, payeeAccount: (payeeAccounts[afterSaleId] ?? "").trim(),
    }),
    onSuccess: (r) => { toast(r.message); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "打款失败，请重试"),
  });
  const confirmVoucher = useMutation({
    mutationFn: (afterSaleId: number) => api.confirmAfterSaleVoucher({
      afterSaleId, voucherNo: (vouchers[afterSaleId] ?? "").trim(),
    }),
    onSuccess: () => { toast("已凭凭证确认完成"); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "确认失败，请重试"),
  });

  /* 账本筛选已下推服务端（见 ledgerQ），此处直接展示返回窗口 */
  const visibleLedger = ledgerItems;
  const exportCsv = useMutation({
    mutationFn: () => api.exportLedgerCsv({
      ...(ledgerStatus ? { status: ledgerStatus as LedgerItem["status"] } : {}),
      ...(ledgerType ? { refType: ledgerType as LedgerItem["refType"] } : {}),
      /* v3.0.9：导出与列表同搜索口径，核账文件与界面一致 */
      search: fundsLedgerSearch.trim(),
    }),
    onSuccess: (r) => {
      const blob = new Blob([r.csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = r.filename;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast(`已导出 ${r.count} 条账本记录`);
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "导出失败，请重试"),
  });

  /* 本地资金对账自检（v2.7.5，仅管理员）：只查本系统一致性，
     渠道账单对账需商户资质，未配置如实说明不伪造 */
  type ReconcileResult = ApiResponse<typeof api, "reconcileFunds">;
  const [reconcileResult, setReconcileResult] = useState<ReconcileResult | null>(null);
  const reconcile = useMutation({
    mutationFn: () => api.reconcileFunds({}),
    onSuccess: (r) => {
      setReconcileResult(r);
      toast(r.ok ? "对账完成：未发现不一致" : `对账发现 ${r.issueCount} 项不一致，请查看明细`);
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "对账失败，请重试"),
  });

  /* 支付配置（仅管理员保存；密钥永不回显） */
  const [payForms, setPayForms] = useState<Record<"wechat" | "alipay", { merchantId: string; apiKey: string }>>({
    wechat: { merchantId: "", apiKey: "" }, alipay: { merchantId: "", apiKey: "" },
  });
  const [payErrors, setPayErrors] = useState<Record<string, string>>({});
  const savePay = useMutation({
    mutationFn: (provider: "wechat" | "alipay" | "none") => api.savePayConfig(provider === "none"
      ? { provider, merchantId: "", apiKey: "" }
      : { provider, merchantId: payForms[provider].merchantId.trim(), apiKey: payForms[provider].apiKey.trim() }),
    onSuccess: (_r, provider) => {
      toast(provider === "none" ? "支付渠道已关闭" : "支付配置已保存，需用真实商户号与资质开通后才能打款");
      if (provider !== "none") {
        setPayForms((prev) => ({ ...prev, [provider]: { merchantId: "", apiKey: "" } }));
      }
      setPayErrors({}); invalidate();
    },
    onError: (e, provider) => setPayErrors({
      [provider]: e instanceof Error && e.message ? e.message : "保存失败，请重试",
    }),
  });

  const tabs: { key: typeof tab; label: string }[] = [
    { key: "tx", label: "交易记录" }, { key: "after", label: "售后单" },
    { key: "ledger", label: "资金账本" }, { key: "pay", label: "支付配置" },
  ];
  const loadingText = (label: string) => <SkeletonRows rows={4} label={`${label}加载中…`} />;
  const errorText = (label: string, retry: () => void) => (
    <ErrorState text={`${label}加载失败，请稍后重试。`} onRetry={retry} />
  );
  return (
    <div className="mx-auto max-w-5xl px-4 pb-12 pt-safe">
      <div className="flex flex-wrap items-start gap-3 pt-5">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold">交易资金</h1>
          <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
            {isAdmin
              ? "订单、售后退款/扣款与资金账本统一管理；打款走已配置的支付渠道。"
              : "可查看交易与售后记录、提交售后申请；资金操作由管理员执行。"}
          </p>
        </div>
        <img src={guideTransferImg} alt="小聚资金流转引导图" className="hidden h-20 w-32 shrink-0 rounded-2xl object-cover sm:block" loading="lazy" />
      </div>
      <section aria-label="资金汇总" className="mt-4 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
        <div className="flex flex-wrap items-center gap-2 px-4 pt-4">
          <h2 className="min-w-0 flex-1 font-semibold">资金汇总</h2>
          {([["all", "全部"], ["7d", "近 7 天"], ["30d", "近 30 天"]] as const).map(([key, label]) => (
            <button key={key} aria-pressed={summaryRange === key} onClick={() => setSummaryRange(key)}
              className={`min-h-9 rounded-full px-3 py-1.5 text-xs ${summaryRange === key ? "bg-[var(--accent-bg)] font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
              {label}
            </button>
          ))}
        </div>
        {summaryQ.isLoading ? loadingText("资金汇总")
          : summaryQ.isError ? errorText("资金汇总", () => void summaryQ.refetch())
          : !summaryQ.data || (summaryQ.data.totals.transactionCount === 0
              && summaryQ.data.afterSales.length === 0 && summaryQ.data.ledger.length === 0
              && summaryQ.data.chatTransfers.length === 0)
            ? <Empty image={emptyStatsPng} imageAlt="小聚数据空状态" text="该范围内暂无资金数据。新增订单、售后、转账或红包后，汇总会出现在这里。" />
            : (() => {
              const d = summaryQ.data;
              const txLabel = (v: string) => TX_STATUS_META[v as Transaction["status"]]?.label ?? v;
              const afterLabel = (v: string) => AFTERSALE_STATUS_META[v as AfterSale["status"]]?.label ?? v;
              const ledgerLabel = (v: string) => LEDGER_TYPE_LABEL[v as LedgerItem["refType"]] ?? v;
              const chatStatus: Record<string, string> = {
                awaiting_payment: "待付款", pending: "待领取", claimed: "已领取", returned: "已退回",
                expired: "已过期", paid: "已支付", failed: "失败",
              };
              const cards: { title: string; headline: string; sub: string; rows: string[] }[] = [
                {
                  title: "订单",
                  headline: yuan(d.totals.transactionAmountCents),
                  sub: `共 ${d.totals.transactionCount} 笔`,
                  rows: d.transactions.map((x) => `${txLabel(x.status)} ${x.count} 笔 · ${yuan(x.amountCents)}`),
                },
                {
                  title: "售后（已完成）",
                  headline: yuan(d.totals.afterSaleCompletedCents),
                  sub: `共 ${d.afterSales.reduce((a, x) => a + x.count, 0)} 单`,
                  rows: d.afterSales.map((x) => `${x.type === "refund" ? "退款" : x.type === "deduction" ? "扣款" : x.type}·${afterLabel(x.status)} ${x.count} 单 · ${yuan(x.amountCents)}`),
                },
                {
                  title: "账本（已完成）",
                  headline: `入 ${yuan(d.totals.ledgerInCompletedCents)} / 出 ${yuan(d.totals.ledgerOutCompletedCents)}`,
                  sub: `共 ${d.ledger.reduce((a, x) => a + x.count, 0)} 条`,
                  rows: d.ledger.map((x) => `${ledgerLabel(x.refType)}·${x.direction === "in" ? "入账" : "出账"}·${afterLabel(x.status)} ${x.count} 条 · ${yuan(x.amountCents)}`),
                },
                {
                  title: "聊天转账/红包（已支付）",
                  headline: yuan(d.totals.chatTransferPaidCents),
                  sub: `共 ${d.chatTransfers.reduce((a, x) => a + x.count, 0)} 笔`,
                  rows: d.chatTransfers.map((x) => `${x.kind === "redpacket" ? "红包" : "转账"}·${chatStatus[x.status] ?? x.status} ${x.count} 笔 · ${yuan(x.amountCents)}`),
                },
              ];
              return (
                <div className="grid gap-3 p-4 sm:grid-cols-2">
                  {cards.map((card) => (
                    <div key={card.title} className="rounded-xl bg-[var(--surface2)] p-3.5">
                      <p className="text-xs text-[var(--dim)]">{card.title} · {card.sub}</p>
                      <p className="num mt-1 text-lg font-bold">{card.headline}</p>
                      {card.rows.length === 0
                        ? <p className="mt-1.5 text-xs text-[var(--dim)]">暂无记录</p>
                        : <ul className="mt-1.5 space-y-0.5 text-xs leading-relaxed text-[var(--dim)]">
                            {card.rows.map((row) => <li key={row}>{row}</li>)}
                          </ul>}
                    </div>
                  ))}
                </div>
              );
            })()}
      </section>
      {isAdmin && (
        <section aria-label="本地资金对账" className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">本地资金对账</h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--dim)]">
                核对订单、售后单、账本与聊天转账之间的一致性（缺账本、孤儿账本、状态不一致、凭证重复、处理中超时等）。
              </p>
            </div>
            <button className={btnCls} disabled={reconcile.isPending} onClick={() => reconcile.mutate()}>
              {reconcile.isPending ? "对账中…" : "开始对账"}
            </button>
          </div>
          {reconcileResult && (
            <div className="mt-3">
              <p className="text-sm" role="status">
                {reconcileResult.ok
                  ? `✓ 未发现不一致（订单 ${reconcileResult.counts.transactions}、售后 ${reconcileResult.counts.afterSales}、账本 ${reconcileResult.counts.ledger}、聊天转账 ${reconcileResult.counts.chatTransfers}）`
                  : `发现 ${reconcileResult.issueCount} 项不一致${reconcileResult.truncated ? "（仅列前 200 项）" : ""}：`}
              </p>
              {!reconcileResult.ok && (
                <ul className="mt-2 space-y-1.5">
                  {reconcileResult.issues.map((issue, i) => (
                    <li key={`${issue.kind}-${issue.refId}-${i}`}
                      className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${issue.severity === "error" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
                      {issue.message}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">{reconcileResult.note}</p>
            </div>
          )}
        </section>
      )}
      <div className="scrollx-hide mt-4 flex gap-1.5 overflow-x-auto" role="tablist" aria-label="交易资金分区">
        {tabs.map((item) => (
          <button key={item.key} role="tab" aria-selected={tab === item.key} onClick={() => setTab(item.key)}
            className={`min-h-11 shrink-0 rounded-full px-4 py-2 text-sm ${tab === item.key ? "bg-[var(--accent-bg)] font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
            {item.label}
          </button>
        ))}
      </div>

      {tab === "tx" && (
        <section aria-label="交易记录" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <input type="search" maxLength={80} aria-label="搜索订单" className={`${inputCls} min-w-52 flex-1`}
              placeholder="搜索订单号/出售方/购买方/商品（服务端全量匹配）"
              value={txSearch} onChange={(e) => setTxSearch(e.target.value)} />
            <select aria-label="订单状态筛选" className={`${inputCls} w-auto`} value={txStatus}
              onChange={(e) => setTxStatus(e.target.value)}>
              <option value="">全部状态</option>
              <option value="paid">已支付</option>
              <option value="partially_refunded">部分退款</option>
              <option value="refunded">已退款</option>
              <option value="deducted">已扣款</option>
            </select>
          </div>
          {txListQ.data?.truncated && (
            <p className="text-xs text-amber-600">当前筛选共 {txListQ.data.total} 笔订单，已支付/部分退款优先显示 {txListQ.data.limit} 笔，可用上方搜索/状态筛选定位更早订单（资金汇总为全量口径）。</p>
          )}
          {isAdmin && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <h2 className="font-semibold">新增订单</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="出售方"><input {...FIELDS.createTransaction.sellerName} aria-label="出售方" className={inputCls} value={txForm.sellerName}
                  onChange={(e) => setTxForm({ ...txForm, sellerName: e.target.value })} placeholder="出售方名称" /></Field>
                <Field label="购买方"><input {...FIELDS.createTransaction.buyerName} aria-label="购买方" className={inputCls} value={txForm.buyerName}
                  onChange={(e) => setTxForm({ ...txForm, buyerName: e.target.value })} placeholder="购买方名称" /></Field>
                <Field label="商品"><input {...FIELDS.createTransaction.productName} aria-label="商品" className={inputCls} value={txForm.productName}
                  onChange={(e) => setTxForm({ ...txForm, productName: e.target.value })} placeholder="商品名称" /></Field>
                <Field label="金额（元）"><input aria-label="订单金额" inputMode="decimal" className={inputCls} value={txForm.amount}
                  onChange={(e) => setTxForm({ ...txForm, amount: e.target.value })} placeholder="0.00" /></Field>
                <Field label="订单号（选填，留空自动生成；大小写/空格/全角半角/零宽不敏感防重）"><input {...FIELDS.createTransaction.orderNo} aria-label="订单号" className={inputCls} value={txForm.orderNo}
                  onChange={(e) => setTxForm({ ...txForm, orderNo: e.target.value })} placeholder="自动生成" /></Field>
              </div>
              {txError && <p className="mt-2 text-sm text-red-600" role="alert">{txError}</p>}
              <button className={`${btnCls} mt-3`} disabled={createTx.isPending} onClick={submitTx}>
                {createTx.isPending ? "新增中…" : "新增订单"}
              </button>
            </div>
          )}
          <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
            {txListQ.isLoading ? loadingText("交易记录")
              : txListQ.isError ? errorText("交易记录", () => void txListQ.refetch())
              : visibleTransactions.length === 0
                ? <Empty image={emptyStatsPng} imageAlt="小聚数据空状态" text={txSearch.trim() || txStatus ? "没有符合筛选的订单，换个关键词或清除状态筛选试试。" : "暂无交易记录。新增订单后，售后退款与扣款都从这里发起。"} />
                : (
                  <ul>
                    {visibleTransactions.map((tx, i) => {
                      const meta = TX_STATUS_META[tx.status];
                      return (
                        <li key={tx.id} className={`px-4 py-3.5 ${i > 0 ? "border-t border-[var(--border)]" : ""}`}>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="min-w-0 flex-1 truncate font-medium">{tx.productName}</span>
                            <span className="font-semibold num">{yuan(tx.amountCents)}</span>
                            <Pill tone={meta.tone}>{meta.label}</Pill>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
                            订单号 {tx.orderNo} · 出售方 {tx.sellerName} · 购买方 {tx.buyerName} · {fmtTime(tx.createdAt, locale)}
                          </p>
                          {/* v3.5.9 已全额退款订单禁用售后入口（服务端同口径拒绝，防重复退款） */}
                          <button className="mt-2 text-xs font-medium text-[var(--accent)] disabled:cursor-not-allowed disabled:text-[var(--dim)]"
                            disabled={tx.status === "refunded"}
                            onClick={() => { setAfterForm({ ...afterForm, transactionId: tx.id }); setTab("after"); }}>
                            {tx.status === "refunded" ? "已全额退款，不能再提交售后" : "为此订单提交售后"}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
          </div>
        </section>
      )}

      {tab === "after" && (
        <section aria-label="售后单" className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="售后状态筛选" className={`${inputCls} w-auto`} value={afterStatus}
              onChange={(e) => setAfterStatus(e.target.value)}>
              <option value="">全部状态</option>
              <option value="pending">待处理</option>
              <option value="processing">处理中</option>
              <option value="completed">已完成</option>
              <option value="failed">失败</option>
            </select>
            <input type="search" maxLength={80} aria-label="搜索售后单" className={`${inputCls} min-w-52 flex-1`}
              placeholder="搜索订单号 / 商品 / 买卖方 / 原因 / 凭证号 / 渠道交易号"
              value={afterSearch} onChange={(e) => setAfterSearch(e.target.value)} />
            <span className="text-xs text-[var(--dim)]">状态与搜索走服务端全量匹配，不受下方窗口限制。</span>
          </div>
          {afterQ.data?.truncated && (
            <p className="text-xs text-amber-600">当前筛选共 {afterQ.data.total} 张售后单，待处理/处理中优先显示 {afterQ.data.limit} 张，可用上方状态/关键词搜索定位更早售后单（资金汇总为全量口径）。</p>
          )}
          {txQ.data?.truncated && (
            <p className="text-xs text-amber-600">订单下拉含已支付/部分退款优先的 {txQ.data.limit} 笔订单（共 {txQ.data.total} 笔），更早的已退款/已扣款订单暂不能在此选单建售后。</p>
          )}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="font-semibold">{isAdmin ? "创建售后单" : "提交售后申请"}</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="订单">
                <select aria-label="选择订单" className={inputCls} value={afterForm.transactionId}
                  onChange={(e) => setAfterForm({ ...afterForm, transactionId: Number(e.target.value) })}>
                  <option value={0}>请选择订单</option>
                  {transactions.map((tx) => (
                    <option key={tx.id} value={tx.id} disabled={tx.status === "refunded"}>
                      {tx.orderNo} · {tx.productName} · {yuan(tx.amountCents)}{tx.status === "refunded" ? "（已全额退款）" : ""}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="类型">
                <select aria-label="售后类型" className={inputCls} value={afterForm.type}
                  onChange={(e) => setAfterForm({ ...afterForm, type: e.target.value as "refund" | "deduction" })}>
                  <option value="refund">退款（全额/部分）</option>
                  <option value="deduction">扣款</option>
                </select>
              </Field>
              <Field label="金额（元）">
                <span className="flex gap-2">
                  <input aria-label="售后金额" inputMode="decimal" className={inputCls} value={afterForm.amount}
                    onChange={(e) => { setAfterForm({ ...afterForm, amount: e.target.value }); setNeedConfirm(false); }} placeholder="0.00" />
                  {selectedTx && (
                    <button className={`${ghostCls} shrink-0`}
                      onClick={() => setAfterForm({ ...afterForm, amount: centsText(selectedTx.amountCents) })}>
                      全额
                    </button>
                  )}
                </span>
              </Field>
              <Field label="原因（必填）">
                <input {...FIELDS.createAfterSale.reason} aria-label="售后原因" className={inputCls} value={afterForm.reason}
                  onChange={(e) => setAfterForm({ ...afterForm, reason: e.target.value })} placeholder="如商品破损、未按约交付" />
              </Field>
            </div>
            {afterError && <p className="mt-2 text-sm text-red-600" role="alert">{afterError}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {needConfirm ? (
                <>
                  <button className={ghostCls} onClick={() => { setNeedConfirm(false); setAfterError(""); }}>返回修改</button>
                  <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                    disabled={createAfter.isPending} onClick={() => submitAfter(true)}>
                    {createAfter.isPending ? "提交中…" : "确认大额提交"}
                  </button>
                </>
              ) : (
                <button className={btnCls} disabled={createAfter.isPending} onClick={() => submitAfter(false)}>
                  {createAfter.isPending ? "提交中…" : isAdmin ? "创建售后单" : "提交售后申请"}
                </button>
              )}
            </div>
            <p className="mt-2 text-xs text-[var(--dim)]">单笔超过 1000 元需二次确认；金额不得超过订单剩余可退/可扣金额；历史已退款/部分退款/已扣款订单在本系统无已完成售后单记录历史金额时不能再建售后单（防重复退款，服务端同口径拒绝）。金额按元填、最多两位小数，可带 ¥ 与千分位（如 ¥1,234.56），全角数字同样识别。</p>
          </div>
          <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
            {afterQ.isLoading ? loadingText("售后单")
              : afterQ.isError ? errorText("售后单", () => void afterQ.refetch())
              : afterSales.length === 0
                ? <Empty image={emptyTicketPng} imageAlt="小聚工单空状态" text={(afterStatus || afterSearch.trim()) && (afterQ.data?.grandTotal ?? 0) > 0 ? "没有符合条件的售后单，换个状态或关键词试试。" : "暂无售后单。订单出现退款或扣款需求时，可在上方提交。"} />
                : (
                  <ul>
                    {afterSales.map((item, i) => {
                      const meta = AFTERSALE_STATUS_META[item.status];
                      const tx = txById.get(item.transactionId);
                      const steps = ["待处理", "处理中", item.status === "failed" ? "失败" : "已完成"];
                      const stepIndex = item.status === "pending" ? 0 : item.status === "processing" ? 1 : 2;
                      return (
                        <li key={item.id} className={`px-4 py-3.5 ${i > 0 ? "border-t border-[var(--border)]" : ""}`}>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{item.type === "refund" ? "退款" : "扣款"} <span className="num">{yuan(item.amountCents)}</span></span>
                            <Pill tone={meta.tone}>{meta.label}</Pill>
                            <span className="ml-auto text-xs text-[var(--dim)] num">{fmtTime(item.createdAt, locale)}</span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
                            {tx ? `订单 ${tx.orderNo} · ${tx.productName} · 出售方 ${tx.sellerName} · 购买方 ${tx.buyerName}` : `订单 #${item.transactionId}`}
                            {" "}· 原因：{item.reason} · 操作人 {item.operator || "—"}
                          </p>
                          <ol className="mt-2.5 flex items-center gap-1.5" aria-label={`售后状态：${meta.label}`}>
                            {steps.map((step, stepIdx) => (
                              <li key={step} className="flex items-center gap-1.5">
                                <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                  stepIdx <= stepIndex
                                    ? item.status === "failed" && stepIdx === 2 ? "bg-red-500/12 text-red-600" : "bg-[var(--accent)]/12 text-[var(--accent)]"
                                    : "bg-[var(--surface2)] text-[var(--dim)]"}`}>{step}</span>
                                {stepIdx < steps.length - 1 && <span aria-hidden className="h-px w-4 bg-[var(--border)]" />}
                              </li>
                            ))}
                            <span className="ml-1 text-[11px] text-[var(--dim)] num">更新 {fmtTime(item.updatedAt, locale)}</span>
                          </ol>
                          {item.voucherNo && <p className="mt-1.5 text-xs text-[var(--dim)]">打款凭证号：{item.voucherNo}</p>}
                          {item.providerRef && <p className="mt-1.5 text-xs text-[var(--dim)]">渠道交易号：{item.providerRef}</p>}
                          {item.failureReason && <p className="mt-1.5 text-xs text-red-600" role="alert">{item.failureReason}</p>}
                          {isAdmin && item.status !== "completed" && (
                            <div className="mt-3 grid gap-2 sm:grid-cols-2">
                              <span className="flex gap-2">
                                <input {...FIELDS.executeAfterSalePayout.payeeAccount} aria-label={`售后单 ${item.id} 收款账号`} className={inputCls}
                                  placeholder="收款账号（支付宝账号/微信 openid）"
                                  value={payeeAccounts[item.id] ?? ""}
                                  onChange={(e) => setPayeeAccounts({ ...payeeAccounts, [item.id]: e.target.value })} />
                                <button className={`${btnCls} shrink-0`} disabled={payout.isPending}
                                  onClick={() => payout.mutate(item.id)}>
                                  {payout.isPending ? "打款中…" : "执行打款"}
                                </button>
                              </span>
                              <span className="flex gap-2">
                                <input {...FIELDS.confirmAfterSaleVoucher.voucherNo} aria-label={`售后单 ${item.id} 打款凭证号`} className={inputCls}
                                  placeholder="已在渠道后台打款的凭证号（大小写/空格/全角半角/零宽不敏感）"
                                  value={vouchers[item.id] ?? ""}
                                  onChange={(e) => setVouchers({ ...vouchers, [item.id]: e.target.value })} />
                                <button className={`${ghostCls} shrink-0`}
                                  disabled={confirmVoucher.isPending || !(vouchers[item.id] ?? "").trim()}
                                  onClick={() => confirmVoucher.mutate(item.id)}>
                                  凭凭证确认完成
                                </button>
                              </span>
                            </div>
                          )}
                          {!isAdmin && item.status !== "completed" && (
                            <p className="mt-2 text-xs text-[var(--dim)]">等待管理员执行打款或确认完成。</p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
          </div>
        </section>
      )}

      {tab === "ledger" && (
        <section aria-label="资金账本" className="mt-4 space-y-4">
          {ledgerQ.data?.truncated && (
            <p className="text-xs text-amber-600">当前筛选共 {ledgerQ.data.total} 条账本记录，待处理/处理中优先显示 {ledgerQ.data.limit} 条，更早的已完成记录可用上方关键词搜索定位，导出与当前筛选同口径（资金汇总为全量口径）。</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="账本状态筛选" className={`${inputCls} w-auto`} value={ledgerStatus}
              onChange={(e) => setLedgerStatus(e.target.value)}>
              <option value="">全部状态</option>
              <option value="pending">待处理</option>
              <option value="processing">处理中</option>
              <option value="completed">已完成</option>
              <option value="failed">失败</option>
            </select>
            <select aria-label="账本类型筛选" className={`${inputCls} w-auto`} value={ledgerType}
              onChange={(e) => setLedgerType(e.target.value)}>
              <option value="">全部类型</option>
              <option value="transfer">转账</option>
              <option value="redpacket">红包</option>
              <option value="refund">退款</option>
              <option value="deduction">扣款</option>
            </select>
            <input type="search" maxLength={80} aria-label="搜索资金账本" className={`${inputCls} min-w-52 flex-1`}
              placeholder="搜索原因 / 操作人 / 账本号 / 关联号"
              value={fundsLedgerSearch} onChange={(e) => setFundsLedgerSearch(e.target.value)} />
            {isAdmin
              ? <button className={`${btnCls} ml-auto`} disabled={exportCsv.isPending} onClick={() => exportCsv.mutate()}>
                  {exportCsv.isPending ? "导出中…" : "导出 CSV"}
                </button>
              : <span className="ml-auto text-xs text-[var(--dim)]">账本导出仅管理员可操作</span>}
          </div>
          <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
            {ledgerQ.isLoading ? loadingText("资金账本")
              : ledgerQ.isError ? errorText("资金账本", () => void ledgerQ.refetch())
              : visibleLedger.length === 0
                ? <Empty image={emptyStatsPng} imageAlt="小聚数据空状态" text={(ledgerStatus || ledgerType || fundsLedgerSearch.trim()) && (ledgerQ.data?.grandTotal ?? 0) > 0 ? "没有符合条件的账本记录，换个筛选或关键词试试。" : "暂无资金变动。转账、红包、退款与扣款都会在这里留账。"} />
                : (
                  <ul>
                    {visibleLedger.map((item, i) => {
                      const meta = AFTERSALE_STATUS_META[item.status];
                      return (
                        <li key={item.id} className={`px-4 py-3 ${i > 0 ? "border-t border-[var(--border)]" : ""}`}>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{LEDGER_TYPE_LABEL[item.refType]}</span>
                            <Pill tone={item.direction === "in" ? "blue" : "gray"}>{item.direction === "in" ? "入账" : "出账"}</Pill>
                            <span className="font-semibold num">{yuan(item.amountCents)}</span>
                            <Pill tone={meta.tone}>{meta.label}</Pill>
                            <span className="ml-auto text-xs text-[var(--dim)] num">{fmtTime(item.createdAt, locale)}</span>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
                            发起人 {item.operator || "—"} · 原因：{item.reason || "—"} · 关联 #{item.refId}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
          </div>
        </section>
      )}

      {tab === "pay" && (
        <section aria-label="支付配置" className="mt-4 space-y-4">
          {payQ.isLoading ? loadingText("支付配置")
            : payQ.isError ? errorText("支付配置", () => void payQ.refetch())
            : (
              <>
                {(["wechat", "alipay"] as const).map((provider) => {
                  const active = payQ.data?.provider === provider && payQ.data.configured;
                  const name = provider === "wechat" ? "微信支付" : "支付宝";
                  return (
                    <div key={provider} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-semibold">{name}</h2>
                        <Pill tone={active ? "green" : "gray"}>{active ? "已配置" : "未配置"}</Pill>
                        {active && payQ.data?.merchantIdMasked && (
                          <span className="text-xs text-[var(--dim)]">商户号 {payQ.data.merchantIdMasked}</span>
                        )}
                      </div>
                      {isAdmin ? (
                        <>
                          <div className="mt-3 grid gap-3 sm:grid-cols-2">
                            <Field label={provider === "wechat" ? "商户号（mchid）" : "应用 AppID"}>
                              <input {...FIELDS.savePayConfig.merchantId} aria-label={`${name}商户号`} className={inputCls}
                                value={payForms[provider].merchantId}
                                placeholder={active ? "留空保存将报错，请重新填写完整商户号" : provider === "wechat" ? "微信支付商户号" : "支付宝应用 AppID"}
                                onChange={(e) => setPayForms({ ...payForms, [provider]: { ...payForms[provider], merchantId: e.target.value } })} />
                            </Field>
                            <Field label={provider === "wechat" ? "密钥配置（JSON，保存后不回显）" : "应用私钥（保存后不回显）"}>
                              <input aria-label={`${name}密钥`} type="password" autoComplete="off" className={inputCls}
                                value={payForms[provider].apiKey}
                                placeholder={active ? "已保存密钥，留空保留原密钥" : "填写密钥"}
                                onChange={(e) => setPayForms({ ...payForms, [provider]: { ...payForms[provider], apiKey: e.target.value } })} />
                            </Field>
                          </div>
                          <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
                            {provider === "wechat"
                              ? "密钥填 JSON：{\"appId\":\"应用ID\",\"serialNo\":\"商户证书序列号\",\"privateKey\":\"商户私钥 PEM\"}。"
                              : "密钥填支付宝应用 RSA 私钥（PKCS8 PEM 或 base64）。"}
                            需用真实商户号与资质开通商家转账/单笔转账权限；系统只提供接线和记录、不碰资金。
                          </p>
                          {payErrors[provider] && <p className="mt-2 text-sm text-red-600" role="alert">{payErrors[provider]}</p>}
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button className={btnCls} disabled={savePay.isPending} onClick={() => savePay.mutate(provider)}>
                              {savePay.isPending ? "保存中…" : `保存${name}配置`}
                            </button>
                            {active && (
                              <button className={ghostCls} disabled={savePay.isPending} onClick={() => savePay.mutate("none")}>
                                关闭支付渠道
                              </button>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="mt-2 text-sm text-[var(--dim)]">
                          {active ? "支付渠道已配置，资金操作由管理员执行。" : "未配置支付渠道，请联系管理员在后台配置。"}
                        </p>
                      )}
                    </div>
                  );
                })}
                <p className="rounded-xl bg-[var(--surface2)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--dim)]">
                  保存配置不等于开通打款：还需在微信支付/支付宝商户平台用真实商户号与资质开通相应转账权限。
                  未配置时聊天转账/红包入口置灰，售后打款会明确报错，系统不会假装钱已到账。
                </p>
              </>
            )}
        </section>
      )}
    </div>
  );
}

/* ---------------- 设置 ---------------- */
type SettingsGroupKey = "embed" | "licence" | "basic" | "security" | "channels" | "team" | "skillGroups" | "accounts" | "quickLogin" | "members" | "sla" | "macros" | "triggers" | "tools" | "phrases" | "demo" | "update" | "blocklist" | "customerFields" | "workHours";
const SETTINGS_GROUPS: { key: SettingsGroupKey; label: string }[] = [
  { key: "basic", label: "基础与聊天窗口" },
  { key: "embed", label: "网站嵌入" },
  { key: "security", label: "个人 · 账号与安全" },
  { key: "channels", label: "接入渠道" },
  { key: "team", label: "团队成员与坐席" },
  { key: "skillGroups", label: "技能组管理" },
  { key: "accounts", label: "成员管理" },
  { key: "quickLogin", label: "快捷登录" },
  { key: "members", label: "会员等级" },
  { key: "sla", label: "工单 SLA" },
  { key: "macros", label: "宏管理" },
  { key: "triggers", label: "触发器自动化" },
  { key: "tools", label: "AI HTTP 工具" },
  { key: "demo", label: "演示数据" },
  { key: "phrases", label: "快捷话术" },
  { key: "customerFields", label: "客户自定义字段" },
  { key: "workHours", label: "工作时间/排班" },
  { key: "blocklist", label: "访客黑名单" },
  { key: "licence", label: "授权与版本" },
  { key: "update", label: "检查更新" },
];


/* 授权与版本（v2.1.0）：档位/坐席/域名/维护到期只读展示，管理员粘贴
   授权码录入；坐席上限由授权决定，设置页不再可改。 */
function LicencePanel({ settings, toast, invalidate }: {
  settings: Settings; toast: (t: string) => void; invalidate: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const lic = settings.licence;
  const activate = useMutation({
    mutationFn: () => api.activateLicence({ code: code.trim() }),
    onSuccess: (r) => { toast(r.message); setCode(""); setError(""); invalidate(); },
    onError: (e) => setError(e instanceof Error && e.message ? e.message : "授权录入失败，请核对授权码"),
  });
  const remove = useMutation({
    mutationFn: () => api.removeLicence({}),
    onSuccess: (r) => { toast(r.message); invalidate(); },
    onError: (e) => setError(e instanceof Error && e.message ? e.message : "移除失败，请重试"),
  });
  const row = (label: string, value: string) => (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--surface2)] px-3.5 py-2.5">
      <span className="w-24 shrink-0 text-sm font-medium">{label}</span>
      <span className="min-w-0 flex-1 text-sm text-[var(--dim)]">{value}</span>
    </div>
  );
  return (
    <div className="space-y-2.5">
      <p role="status" className={`rounded-xl px-3 py-2 text-sm font-medium ${
        lic.status === "active" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
        : lic.status === "trial" ? "bg-blue-500/10 text-blue-700 dark:text-blue-300"
        : "bg-amber-500/10 text-amber-700 dark:text-amber-300"}`}>{lic.message}</p>
      {row("当前档位", lic.tierLabel)}
      {lic.customer ? row("授权客户", lic.customer) : null}
      {row("坐席上限", lic.seatsUnlimited ? "不限（由授权决定）" : `${lic.seatLimit} 个（由授权决定，只读）`)}
      {lic.domain ? row("绑定域名", lic.domain) : null}
      {lic.maintenanceUntil ? row("维护到期", lic.maintenanceUntil.slice(0, 10) + (lic.maintenanceActive ? "" : "（已到期，停在线更新）")) : null}
      {lic.status === "trial" || lic.status === "trial_expired"
        ? row("试用剩余", lic.status === "trial" ? `${lic.trialDaysLeft} 天（全功能）` : "已结束") : null}
      <p className="text-sm text-[var(--dim)]">
        专业版功能：技能组转接、语音/视频通话、红包转账与交易资金、自动化触发器、实时访客监控、AI 质检与洞察、客户自定义字段（定义/填写/按字段筛选）。客户列表与详情画像、工作时间/排班、会话批量操作全档位可用。
        {lic.proFeatures ? "当前档位已包含。" : "当前档位未包含，入口已置灰，升级专业版后可用。"}
      </p>
      <Field label="录入授权码">
        <textarea aria-label="授权码" className={inputCls} rows={3} value={code}
          placeholder="粘贴销售方签发的授权码（JZKF1.…）"
          onChange={(e) => setCode(e.target.value)} />
      </Field>
      {error ? <p role="alert" className="text-sm font-medium text-[var(--danger)]">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button className={btnCls} disabled={!code.trim() || activate.isPending}
          onClick={() => { setError(""); activate.mutate(); }}>
          {activate.isPending ? "校验中…" : "录入并生效"}
        </button>
        {settings.hasLicenceCode ? (
          <button className={ghostCls} disabled={remove.isPending} onClick={() => remove.mutate()}>
            移除授权码
          </button>
        ) : null}
      </div>
      <AiQuotaPanel toast={toast} invalidate={invalidate} />
    </div>
  );
}


/* AI 额度面板（v2.8.5）：99 元/1 万条、299 元/3.5 万条、699 元/9 万条；
   客户付款后管理员人工确认发放（在线支付未开通不假装自动到账），
   自备模型可切回不扣费。流水含发放/扣减/退回/调整。 */
function AiQuotaPanel({ toast, invalidate }: {
  toast: (t: string) => void; invalidate: () => void;
}) {
  /* v3.0.8：额度流水关键词搜索传参服务端核账——此前只回最近
     50 条、界面只显示 10 条，靠后发放/付款凭证无从定位。 */
  const [ledgerSearch, setLedgerSearch] = useState("");
  const q = useQuery({ queryKey: ["aiQuota", ledgerSearch.trim()],
    queryFn: () => api.getAiQuota({ search: ledgerSearch.trim() }) });
  const [paymentRef, setPaymentRef] = useState("");
  const [adjustDelta, setAdjustDelta] = useState("");
  const [adjustNote, setAdjustNote] = useState("");
  const refresh = () => { void q.refetch(); invalidate(); };
  const grantKeyRef = useRef<RequestKeySlot>(null);
  const grant = useMutation({
    mutationFn: (packCode: "pack99" | "pack299" | "pack699") =>
      api.grantAiQuotaPack({ packCode, paymentRef: paymentRef.trim(),
        clientRequestId: requestKeyFor(grantKeyRef,
          `grant:${packCode}|${paymentRef.trim()}`) }),
    onSuccess: (r) => { grantKeyRef.current = null; toast(`额度已入账，余额 ${r.quota.balance} 条`); setPaymentRef(""); refresh(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "发放失败，请重试"),
  });
  const adjustKeyRef = useRef<RequestKeySlot>(null);
  const adjust = useMutation({
    mutationFn: () => api.adjustAiQuota({ delta: Number(adjustDelta), note: adjustNote.trim(),
      clientRequestId: requestKeyFor(adjustKeyRef,
        `adjust:${adjustDelta.trim()}|${adjustNote.trim()}`) }),
    onSuccess: (r) => { adjustKeyRef.current = null; toast(`已调整，余额 ${r.quota.balance} 条`); setAdjustDelta(""); setAdjustNote(""); refresh(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "调整失败，请重试"),
  });
  const setMode = useMutation({
    mutationFn: (mode: "own_model" | "pack") => api.setAiQuotaMode({ mode }),
    onSuccess: (r) => {
      toast(r.quota.mode === "pack" ? "已切到额度扣减模式" : "已切到自备模型（不扣额度）");
      refresh();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "切换失败，请重试"),
  });
  const quota = q.data?.quota;
  return (
    <div className="mt-4 space-y-2.5 border-t border-[var(--border)] pt-4">
      <h3 className="text-sm font-semibold">AI 额度</h3>
      <p className="text-sm leading-relaxed text-[var(--dim)]">
        额度包：99 元/1 万条、299 元/3.5 万条、699 元/9 万条。1 条 = 1 次真实大模型调用
        （AI 回复/摘要/质检/辅助回复等）；本地规则、FAQ 原文直发与模型失败不扣。
        自备大模型接口不收额度费。客户付款后在此人工确认发放，在线支付未开通。
      </p>
      {quota ? (
        <>
          <div className={`rounded-xl px-3 py-2 text-sm font-medium ${
            quota.exhausted ? "bg-red-500/10 text-red-700 dark:text-red-300"
            : quota.lowBalance ? "bg-amber-500/12 text-amber-800 dark:text-amber-200"
            : "bg-[var(--surface2)]"}`} role="status">
            {quota.mode === "pack"
              ? `额度扣减中 · 余额 ${quota.balance} 条（累计发放 ${quota.totalGranted}、已用 ${quota.totalUsed}）${quota.exhausted ? " · 已用完，AI 已降级" : quota.lowBalance ? " · 余额不足请补充" : ""}`
              : `自备模型 · 不扣额度（累计模型调用 ${quota.totalUsed} 次，余额 ${quota.balance} 条未启用）`}
          </div>
          <Field label="付款凭证号（防重复入账，可选；大小写/空格/全角半角/零宽不敏感）">
            <input aria-label="付款凭证号" className={inputCls} maxLength={80}
              placeholder="如微信/支付宝交易号" value={paymentRef}
              onChange={(e) => setPaymentRef(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            {quota.packs.map((pack) => (
              <button key={pack.code} className={btnCls} disabled={grant.isPending}
                onClick={() => grant.mutate(pack.code as "pack99" | "pack299" | "pack699")}>
                发放{pack.name} {pack.priceCents / 100} 元/{pack.credits} 条
              </button>
            ))}
            <button className={ghostCls} disabled={setMode.isPending}
              onClick={() => setMode.mutate(quota.mode === "pack" ? "own_model" : "pack")}>
              {quota.mode === "pack" ? "切到自备模型（不扣费）" : "切到额度扣减"}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <input aria-label="调整条数" className={inputCls + " w-32"} type="number"
              placeholder="调整条数 ±" value={adjustDelta}
              onChange={(e) => setAdjustDelta(e.target.value)} />
            <input aria-label="调整原因" className={inputCls + " min-w-40 flex-1"}
              placeholder="调整原因（必填，记流水）" value={adjustNote}
              onChange={(e) => setAdjustNote(e.target.value)} />
            <button className={ghostCls}
              disabled={!Number(adjustDelta) || !adjustNote.trim() || adjust.isPending}
              onClick={() => adjust.mutate()}>调整余额</button>
          </div>
          <input type="search" maxLength={80} aria-label="搜索额度流水" className={inputCls}
            placeholder="搜额度流水：备注/操作人/付款凭证号（服务端全量匹配）"
            value={ledgerSearch} onChange={(e) => setLedgerSearch(e.target.value)} />
          {q.data && q.data.ledgerTotal > Math.min(10, q.data.ledger.length) && (
            <p className="text-xs text-amber-600">当前筛选共 {q.data.ledgerTotal} 条额度流水，仅显示最近 {Math.min(10, q.data.ledger.length)} 条，更早流水在此不可见，可用上方搜索定位（余额为全量口径）。</p>
          )}
          {q.data && q.data.ledger.length === 0 && ledgerSearch.trim() && q.data.ledgerGrandTotal > 0 && (
            <p className="text-xs text-[var(--dim)]">没有符合搜索的额度流水，换个备注、操作人或付款凭证号试试。</p>
          )}
          {(q.data?.ledger.length ?? 0) > 0 && (
            <ul className="space-y-1 text-[13px] text-[var(--dim)]" aria-label="AI 额度流水">
              {q.data?.ledger.slice(0, 10).map((r) => (
                <li key={r.id} className="flex flex-wrap gap-x-2 rounded-lg bg-[var(--surface2)] px-2.5 py-1.5">
                  <span className="font-medium text-[var(--text)] num">{r.delta > 0 ? `+${r.delta}` : r.delta} 条</span>
                  <span>余额 {r.balanceAfter}</span>
                  <span>{r.note || r.kind}</span>
                  {r.operator && <span>· {r.operator}</span>}
                  <span className="num">{r.createdAt.slice(0, 16).replace("T", " ")}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="text-sm text-[var(--dim)]">{q.isError ? "AI 额度读取失败，请刷新重试" : "加载中…"}</p>
      )}
    </div>
  );
}

/* 账号与安全（个人）：改手机号/邮箱/登录密码前先验证当前密码（服务端复验）。
   密码只存哈希；改密码后其他设备会话失效。 */
type SecurityOp = "phone" | "email" | "password" | "twoFactorOff";
const SECURITY_OP_LABEL: Record<SecurityOp, string> = {
  phone: "修改手机号", email: "修改邮箱", password: "修改登录密码", twoFactorOff: "关闭双重认证",
};
function AccountSecurity({ settings, currentUser, toast, invalidate }: {
  settings: Settings; currentUser: CurrentUser; toast: (t: string) => void; invalidate: () => void;
}) {
  const [op, setOp] = useState<SecurityOp | null>(null);
  const opRef = useModalFocus(op !== null, () => setOp(null));
  const [step, setStep] = useState<"verify" | "edit">("verify");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [verifiedPassword, setVerifiedPassword] = useState("");
  const [phoneValue, setPhoneValue] = useState("");
  const [emailValue, setEmailValue] = useState("");
  const [error, setError] = useState("");
  const [twoFactorNotice, setTwoFactorNotice] = useState("");
  const close = () => {
    setOp(null); setPassword(""); setNewPassword(""); setConfirmPassword("");
    setVerifiedPassword(""); setPhoneValue(""); setEmailValue(""); setError("");
  };
  const openOp = (next: SecurityOp) => {
    setOp(next); setError(""); setPassword(""); setNewPassword(""); setConfirmPassword("");
    setPhoneValue(settings.accountPhone); setEmailValue(settings.accountEmail);
    setStep("verify");
  };
  const fail = (e: unknown) => setError(e instanceof Error && e.message ? e.message : "操作失败，请重试");
  const verify = useMutation({
    mutationFn: () => api.verifyAccountPassword({ password }),
    onSuccess: (r) => {
      if (!r.ok) { setError("密码错误，请重试"); return; }
      setError("");
      if (op === "twoFactorOff") disableTwoFactor.mutate(password);
      else { setVerifiedPassword(password); setPassword(""); setStep("edit"); }
    },
    onError: fail,
  });
  const saveEdit = useMutation({
    mutationFn: async () => {
      if (op === "phone") return api.changeAccountPhone({ currentPassword: verifiedPassword, phone: phoneValue.trim() });
      if (op === "email") return api.changeAccountEmail({ currentPassword: verifiedPassword, email: emailValue.trim() });
      return api.changeAccountPassword({ currentPassword: verifiedPassword, newPassword, confirmPassword });
    },
    onSuccess: () => {
      toast(op === "phone" ? "手机号已保存" : op === "email" ? "邮箱已保存" : "登录密码已修改，其他设备已下线");
      close(); invalidate();
    },
    onError: fail,
  });
  const disableTwoFactor = useMutation({
    mutationFn: (currentPassword: string) => api.setTwoFactorEnabled({ enabled: false, currentPassword }),
    onSuccess: (r) => { toast(r.message); setTwoFactorNotice(""); close(); invalidate(); },
    onError: fail,
  });
  const enableTwoFactor = useMutation({
    mutationFn: () => api.setTwoFactorEnabled({ enabled: true, currentPassword: "" }),
    onSuccess: (r) => { setTwoFactorNotice(r.message); toast(r.message); invalidate(); },
    onError: (e) => setTwoFactorNotice(e instanceof Error && e.message ? e.message : "双重认证暂不可用"),
  });
  const submitEdit = () => {
    if (op === "phone" && !/^(?:\+86|0086|86)?1[3-9]\d{9}$/.test(foldFullWidth(phoneValue).replace(/[\s\-().]/g, ""))) { setError("请输入正确的 11 位手机号"); return; }
    if (op === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue.trim())) { setError("请输入正确的邮箱地址"); return; }
    if (op === "password") {
      if (newPassword.length < 8) { setError("新密码至少 8 位，请重新输入"); return; }
      if (newPassword !== confirmPassword) { setError("两次输入的新密码不一致，请重新输入"); return; }
    }
    setError(""); saveEdit.mutate();
  };
  const busy = verify.isPending || saveEdit.isPending || disableTwoFactor.isPending;
  const row = (label: string, value: string, actionLabel?: string, action?: () => void) => (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--surface2)] px-3.5 py-3">
      <span className="w-24 shrink-0 text-sm font-medium">{label}</span>
      <span className="min-w-0 flex-1 truncate text-sm text-[var(--dim)]">{value}</span>
      {actionLabel && action && <button className={ghostCls} onClick={action}>{actionLabel}</button>}
    </div>
  );
  return (
    <div className="space-y-2.5">
      <p className="text-sm leading-relaxed text-[var(--dim)]">
        修改手机号、邮箱或登录密码前，需先输入当前密码验证身份。密码只以哈希形式存放在服务端，
        改密码后其他设备上的登录会失效。
      </p>
      {row("登录账号", currentUser.username)}
      {row("姓名 / 角色", `${currentUser.name} · ${currentUser.role === "admin" ? "管理员" : "普通客服"}`)}
      {row("手机号", settings.accountPhone || "未绑定", settings.accountPhone ? "修改手机号" : "绑定手机号", () => openOp("phone"))}
      {row("邮箱", settings.accountEmail || "未绑定", settings.accountEmail ? "修改邮箱" : "绑定邮箱", () => openOp("email"))}
      {row("登录密码", "已设置", "修改密码", () => openOp("password"))}
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--surface2)] px-3.5 py-3">
        <span className="w-24 shrink-0 text-sm font-medium">双重认证</span>
        <span className="min-w-0 flex-1 text-sm text-[var(--dim)]">
          {settings.twoFactorEnabled ? "已开启" : "已关闭"} · 登录二次验证尚未开通
        </span>
        <button role="switch" aria-checked={settings.twoFactorEnabled} aria-label="双重认证开关"
          disabled={enableTwoFactor.isPending}
          onClick={() => settings.twoFactorEnabled ? openOp("twoFactorOff") : enableTwoFactor.mutate()}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${settings.twoFactorEnabled ? "bg-[var(--accent)]" : "bg-gray-300 dark:bg-gray-600"}`}>
          <span aria-hidden className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${settings.twoFactorEnabled ? "left-[22px]" : "left-0.5"}`} />
        </button>
      </div>
      {twoFactorNotice && <p role="alert" className="rounded-xl bg-amber-500/10 px-3.5 py-2.5 text-sm text-amber-800 dark:text-amber-200">{twoFactorNotice}</p>}
      {op && (
        <div ref={opRef} tabIndex={-1} className="fixed inset-0 z-[85] flex items-end justify-center bg-black/40 p-4 sm:items-center"
          role="dialog" aria-modal="true" aria-label={step === "verify" ? "身份验证" : SECURITY_OP_LABEL[op]}>
          <div className="w-full max-w-md space-y-4 rounded-3xl bg-[var(--surface)] p-6 shadow-2xl">
            {step === "verify" ? (
              <>
                <div>
                  <h2 className="text-lg font-bold">身份验证</h2>
                  <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
                    为确认是本人操作，{SECURITY_OP_LABEL[op]}前请输入当前密码。
                  </p>
                </div>
                <AuthField label="当前密码">
                  <input {...FIELDS.verifyAccountPassword.password} aria-label="当前密码" type="password"
                    autoComplete="current-password" className={authInputCls} value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && password) verify.mutate(); }} />
                </AuthField>
                {error && <p role="alert" className="rounded-xl bg-red-500/10 px-3.5 py-2.5 text-sm font-medium text-red-700 dark:text-red-300">{error}</p>}
                <div className="flex flex-wrap justify-end gap-2">
                  <button className={ghostCls} disabled={busy} onClick={close}>取消</button>
                  <button className={btnCls} disabled={!password || busy} onClick={() => verify.mutate()}>
                    {busy ? "验证中…" : "验证身份"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div>
                  <h2 className="text-lg font-bold">{SECURITY_OP_LABEL[op]}</h2>
                  <p className="mt-1 text-sm text-[var(--dim)]">身份验证已通过，可以修改。</p>
                </div>
                {op === "phone" && (
                  <AuthField label="新手机号">
                    <input {...FIELDS.changeAccountPhone.phone} aria-label="新手机号" inputMode="tel"
                      autoComplete="tel" className={authInputCls} value={phoneValue}
                      onChange={(e) => setPhoneValue(e.target.value)} placeholder="手机号，可带 +86" />
                  </AuthField>
                )}
                {op === "email" && (
                  <AuthField label="新邮箱">
                    <input {...FIELDS.changeAccountEmail.email} aria-label="新邮箱" type="email"
                      autoComplete="email" className={authInputCls} value={emailValue}
                      onChange={(e) => setEmailValue(e.target.value)} placeholder="name@example.com" />
                  </AuthField>
                )}
                {op === "password" && (
                  <>
                    <AuthField label="新密码（至少 8 位）">
                      <input {...FIELDS.changeAccountPassword.newPassword} aria-label="新密码" type="password"
                        autoComplete="new-password" className={authInputCls} value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)} />
                    </AuthField>
                    <AuthField label="确认新密码">
                      <input {...FIELDS.changeAccountPassword.confirmPassword} aria-label="确认新密码" type="password"
                        autoComplete="new-password" className={authInputCls} value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) submitEdit(); }} />
                    </AuthField>
                  </>
                )}
                {error && <p role="alert" className="rounded-xl bg-red-500/10 px-3.5 py-2.5 text-sm font-medium text-red-700 dark:text-red-300">{error}</p>}
                <div className="flex flex-wrap justify-end gap-2">
                  <button className={ghostCls} disabled={busy} onClick={close}>取消</button>
                  <button className={btnCls} disabled={busy} onClick={submitEdit}>
                    {saveEdit.isPending ? "保存中…" : op === "phone" ? "保存手机号" : op === "email" ? "保存邮箱" : "保存新密码"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* 普通客服的「账号与安全」独立页（设置页仅管理员可见，个人安全所有人可改） */
function AccountSecurityPage({ settings, currentUser, toast, invalidate }: {
  settings: Settings; currentUser: CurrentUser; toast: (t: string) => void; invalidate: () => void;
}) {
  return (
    <div className="mx-auto max-w-2xl px-4 pb-12 pt-safe">
      <div className="pt-5">
        <h1 className="text-xl font-bold">账号与安全</h1>
        <p className="mt-1 text-sm text-[var(--dim)]">绑定手机号/邮箱、修改登录密码都在这里，敏感操作先验证身份。</p>
      </div>
      <section aria-label="账号与安全" className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
        <AccountSecurity settings={settings} currentUser={currentUser} toast={toast} invalidate={invalidate} />
      </section>
    </div>
  );
}

/* ---------------- 成员管理（管理员） ----------------
   添加成员、改角色、重置密码（踢下线）、停用/启用、移除、强制下线，
   全部真实改库立即生效；操作记录真实落库。 */
type AccountItem = ApiResponse<typeof api, "listAccounts">["items"][number];
function randomPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((b) => chars[b % chars.length]).join("");
}
const PRESENCE_LABEL: Record<AccountItem["presence"], string> = {
  online: "在线", busy: "忙碌", offline: "离线", none: "无坐席",
};
function AccountManagement({ settings, currentUser, toast, invalidate }: {
  settings: Settings; currentUser: CurrentUser; toast: (t: string) => void; invalidate: () => void;
}) {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  /* v3.0.4：成员搜索传参服务端——此前全量成员拉回前端过滤；
     成员总数/默认管理员警告用服务端全局口径，搜索不藏警告。 */
  const accountsQ = useQuery({
    queryKey: ["accounts", debouncedSearch],
    queryFn: () => api.listAccounts({ search: debouncedSearch }),
  });
  const [eventSearch, setEventSearch] = useState("");
  const eventsQ = useQuery({
    queryKey: ["accountEvents", eventSearch.trim()],
    queryFn: () => api.listAccountEvents({ search: eventSearch.trim() }),
  });
  const [modal, setModal] = useState<
    | { kind: "add" } | { kind: "edit"; item: AccountItem }
    | { kind: "reset"; item: AccountItem } | { kind: "remove"; item: AccountItem } | null
  >(null);
  const [form, setForm] = useState({ account: "", name: "", role: "agent" as "admin" | "agent", password: "", phone: "", email: "" });
  const [modalError, setModalError] = useState("");
  const memberModalRef = useModalFocus(modal !== null, () => setModal(null));
  const items = accountsQ.data?.items ?? [];
  const visible = items;
  const defaultAdminPending = accountsQ.data?.defaultAdminPending ?? false;
  const openModal = (next: typeof modal) => {
    setModal(next); setModalError("");
    if (next?.kind === "add") setForm({ account: "", name: "", role: "agent", password: randomPassword(), phone: "", email: "" });
    if (next?.kind === "edit") setForm({
      account: next.item.username, name: next.item.name, role: next.item.role,
      password: "", phone: next.item.phone, email: next.item.email,
    });
    if (next?.kind === "reset") setForm({ account: "", name: next.item.name, role: next.item.role, password: randomPassword(), phone: "", email: "" });
  };
  const closeModal = () => { setModal(null); setModalError(""); };
  const failModal = (e: unknown) => setModalError(e instanceof Error && e.message ? e.message : "操作失败，请重试");
  const done = (message: string) => { toast(message); closeModal(); invalidate(); };
  const create = useMutation({
    mutationFn: () => api.createAccount({
      account: form.account.trim(), name: form.name.trim(), role: form.role, password: form.password,
    }),
    onSuccess: () => done(`成员 ${form.name.trim()} 已添加，首次登录需修改初始密码`),
    onError: failModal,
  });
  const update = useMutation({
    mutationFn: (item: AccountItem) => api.updateAccount({
      id: item.id, name: form.name.trim(), role: form.role, phone: form.phone.trim(), email: form.email.trim(),
    }),
    onSuccess: () => done("成员资料已保存"),
    onError: failModal,
  });
  const reset = useMutation({
    mutationFn: (item: AccountItem) => api.resetAccountPassword({ id: item.id, password: form.password }),
    onSuccess: (_r, item) => done(`已重置 ${item.name} 的密码，该成员已被踢下线，需用新密码重新登录`),
    onError: failModal,
  });
  const remove = useMutation({
    mutationFn: (item: AccountItem) => api.deleteAccount({ id: item.id }),
    onSuccess: (_r, item) => done(`成员 ${item.name} 已移除，该账号已无法登录`),
    onError: failModal,
  });
  const setEnabled = useMutation({
    mutationFn: (item: AccountItem) => api.setAccountEnabled({ id: item.id, enabled: !item.enabled }),
    onSuccess: (_r, item) => { toast(item.enabled ? `已停用 ${item.name}，该账号立刻无法登录，当前接待/待接手转接/未完工单已释放回公共队列` : `已启用 ${item.name}，可重新登录接待（停用时已释放的归属不自动恢复）`); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "操作失败，请重试"),
  });
  const forceOffline = useMutation({
    mutationFn: (item: AccountItem) => api.forceOfflineAccount({ id: item.id }),
    onSuccess: (_r, item) => { toast(`已强制下线 ${item.name}，坐席已腾出`); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "操作失败，请重试"),
  });
  const busy = create.isPending || update.isPending || reset.isPending || remove.isPending;
  const submitModal = () => {
    setModalError("");
    if (!modal) return;
    if (modal.kind === "add") {
      if (!/^(?:\+86|0086|86)?1[3-9]\d{9}$/.test(foldFullWidth(form.account).replace(/[\s\-().]/g, "")) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(foldFullWidth(form.account).trim())) {
        setModalError("登录账号请填手机号或邮箱"); return;
      }
      if (!form.name.trim()) { setModalError("请填写姓名"); return; }
      if (form.password.length < 6) { setModalError("初始密码至少 6 位"); return; }
      create.mutate();
    } else if (modal.kind === "edit") {
      if (!form.name.trim()) { setModalError("请填写姓名"); return; }
      update.mutate(modal.item);
    } else if (modal.kind === "reset") {
      if (form.password.length < 6) { setModalError("新密码至少 6 位"); return; }
      reset.mutate(modal.item);
    } else if (modal.kind === "remove") {
      remove.mutate(modal.item);
    }
  };
  const copyPassword = () => {
    void copyText(form.password).then((ok) => toast(ok ? "密码已复制" : "复制失败，请长按手动复制"));
  };
  const passwordField = (label: string) => (
    <AuthField label={label}>
      <span className="flex gap-2">
        <input {...FIELDS.createAccount.password} aria-label={label} className={authInputCls} value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <button type="button" className={`${ghostCls} shrink-0`}
          onClick={() => setForm({ ...form, password: randomPassword() })}>生成随机密码</button>
        <button type="button" className={`${ghostCls} shrink-0`} onClick={copyPassword}>复制</button>
      </span>
    </AuthField>
  );
  const badge = (text: string, cls: string) => (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${cls}`}>{text}</span>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm leading-relaxed text-[var(--dim)]">
          管理员可添加成员、切换角色、重置密码、停用或移除成员；普通客服只能接待对话、处理工单、看自己的数据。停用成员立即无法登录，其当前接待会话、待接手转接与未完工单自动释放回公共队列由其他客服接手（坐席/技能组等配置保留，重新启用可继续工作、已释放归属不自动恢复）；停用成员也不能再被指派新会话或工单。已停用的管理员可直接降为普通客服；唯一启用的管理员受保护，不能降级或停用。
          {accountsQ.data && (
            <span className="mt-0.5 block">
              成员 {accountsQ.data.memberCount} 人{debouncedSearch ? `（搜索匹配 ${accountsQ.data.total} 人）` : ""} · 坐席已用 <span className="font-semibold text-[var(--text)] num">
                {accountsQ.data.seatsUnlimited
                  ? `${accountsQ.data.onlineSeats} 人（不限）`
                  : `${accountsQ.data.onlineSeats}/${accountsQ.data.seatLimit}`}</span>
              {!accountsQ.data.seatsUnlimited
                && accountsQ.data.onlineSeats >= accountsQ.data.seatLimit
                ? "，坐席已满，可强制下线不在岗成员腾位" : ""}
            </span>
          )}
        </p>
        <button className={`${btnCls} shrink-0`} onClick={() => openModal({ kind: "add" })}>添加成员</button>
      </div>
      {defaultAdminPending && (
        <p role="alert" className="rounded-xl bg-red-500/10 px-3.5 py-2.5 text-sm font-medium leading-relaxed text-red-700 dark:text-red-300">
          默认管理员 admin 的默认密码尚未修改。请用 admin 登录后立即修改默认密码，避免他人冒用。
        </p>
      )}
      <input aria-label="搜索成员" maxLength={80} className={`${authInputCls} max-w-sm`} placeholder="搜索姓名 / 登录账号 / 手机号（可带 +86）/ 邮箱"
        value={search} onChange={(e) => setSearch(e.target.value)} />
      {accountsQ.isLoading ? (
        <p className="py-6 text-center text-sm text-[var(--dim)]">正在加载成员…</p>
      ) : accountsQ.isError ? (
        <p role="alert" className="rounded-xl bg-red-500/10 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300">
          成员列表加载失败
          <button className="ml-2 font-semibold underline" onClick={() => void accountsQ.refetch()}>重试</button>
        </p>
      ) : visible.length === 0 ? (
        <p className="py-6 text-center text-sm text-[var(--dim)]">没有符合条件的成员</p>
      ) : (
        <ul className="space-y-2.5">
          {visible.map((a) => {
            const isSelf = a.id === currentUser.id;
            return (
              <li key={a.id} className={`rounded-2xl border border-[var(--border)] p-3.5 sm:p-4 ${a.enabled ? "" : "opacity-65"}`}>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="relative shrink-0">
                    <Avatar name={a.agentName} size={42} />
                    <span aria-hidden className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[var(--surface)] ${
                      a.presence === "online" ? "bg-green-500" : a.presence === "busy" ? "bg-amber-500" : "bg-gray-400"}`} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 font-semibold">
                      <span className="truncate">{a.name}</span>
                      {badge(a.role === "admin" ? "管理员" : "普通客服",
                        a.role === "admin" ? "bg-[var(--accent)]/12 text-[var(--accent)]" : "bg-[var(--surface2)] text-[var(--dim)]")}
                      {a.authProvider && badge(a.authProvider === "wechat" ? "微信快捷登录" : "QQ 快捷登录",
                        a.authProvider === "wechat"
                          ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                          : "bg-sky-500/12 text-sky-700 dark:text-sky-300")}
                      {badge(PRESENCE_LABEL[a.presence] + (a.loggedIn ? " · 已登录" : ""),
                        a.presence === "online" ? "bg-green-500/12 text-green-700 dark:text-green-300"
                          : a.presence === "busy" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                          : "bg-gray-500/12 text-gray-500")}
                      {!a.enabled && badge("已停用", "bg-red-500/12 text-red-600")}
                      {a.mustChangePassword && badge("初始密码未改", "bg-amber-500/15 text-amber-700 dark:text-amber-300")}
                      {a.locked && badge("已锁定", "bg-red-500/12 text-red-600")}
                      {isSelf && badge("我", "bg-[var(--surface2)] text-[var(--dim)]")}
                    </p>
                    <p className="mt-0.5 truncate text-[13px] text-[var(--dim)]">
                      {a.username}
                      {a.phone && a.phone !== a.username ? ` · ${a.phone}` : ""}
                      {a.email && a.email !== a.username ? ` · ${a.email}` : ""}
                      {a.lastLoginAt ? ` · 最近登录 ${fmtTime(a.lastLoginAt)}` : " · 尚未登录"}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button className={ghostCls} onClick={() => openModal({ kind: "edit", item: a })}>编辑 / 角色</button>
                  <button className={ghostCls} onClick={() => openModal({ kind: "reset", item: a })}>重置密码</button>
                  {(a.loggedIn || a.presence !== "offline") && (
                    <button className={ghostCls} disabled={isSelf || forceOffline.isPending}
                      title={isSelf ? "不能强制下线自己" : undefined}
                      onClick={() => forceOffline.mutate(a)}>强制下线</button>
                  )}
                  <button className={ghostCls} disabled={isSelf || setEnabled.isPending}
                    title={isSelf ? "不能停用自己的账号" : undefined}
                    onClick={() => setEnabled.mutate(a)}>
                    {a.enabled ? "停用" : "启用"}
                  </button>
                  <button className="rounded-lg border border-red-200 bg-[var(--surface)] px-3 py-2 text-sm font-medium text-red-600 disabled:opacity-50 dark:border-red-500/30"
                    disabled={isSelf} title={isSelf ? "不能删除自己的账号" : undefined}
                    onClick={() => openModal({ kind: "remove", item: a })}>移除成员</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <VerifyServiceConfig settings={settings} toast={toast} invalidate={invalidate} />

      <div>
        <h3 className="text-sm font-bold">操作记录</h3>
        <input aria-label="搜索操作记录" className={`${inputCls} mt-2`} maxLength={80}
          placeholder="搜索操作人、对象、动作或详情（服务端全量匹配）"
          value={eventSearch} onChange={(e) => setEventSearch(e.target.value)} />
        {eventsQ.data?.truncated && (
          <p className="mt-1 text-xs text-amber-600">符合条件共 {eventsQ.data.total} 条操作记录，仅显示最近 {eventsQ.data.limit} 条，请搜索缩小范围。</p>
        )}
        {eventsQ.isLoading ? (
          <p className="mt-2 text-sm text-[var(--dim)]">正在加载操作记录…</p>
        ) : (eventsQ.data?.items.length ?? 0) === 0 ? (
          <p className="mt-2 text-sm text-[var(--dim)]">{eventSearch.trim() ? "没有符合条件的操作记录，换个关键词试试。" : "暂无成员操作记录，添加/重置/停用等操作会记在这里。"}</p>
        ) : (
          <ul className="mt-2 divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)]">
            {(eventsQ.data?.items ?? []).map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3.5 py-2.5 text-sm">
                <span className="font-semibold">{e.action}</span>
                <span className="min-w-0 flex-1 text-[var(--dim)]">
                  {e.actor} → {e.target}{e.detail ? ` · ${e.detail}` : ""}
                </span>
                <span className="shrink-0 text-xs text-[var(--dim)] num">{fmtTime(e.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {modal && (
        <div ref={memberModalRef} tabIndex={-1} className="fixed inset-0 z-[85] flex items-end justify-center bg-black/40 p-4 sm:items-center"
          role="dialog" aria-modal="true"
          aria-label={modal.kind === "add" ? "添加成员" : modal.kind === "edit" ? "编辑成员" : modal.kind === "reset" ? "重置密码" : "移除成员"}>
          <div className="max-h-[92dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-3xl bg-[var(--surface)] p-6 shadow-2xl">
            <div>
              <h2 className="text-lg font-bold">
                {modal.kind === "add" ? "添加成员"
                  : modal.kind === "edit" ? `编辑成员 · ${modal.item.name}`
                  : modal.kind === "reset" ? `重置密码 · ${modal.item.name}`
                  : `移除成员 · ${modal.item.name}`}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
                {modal.kind === "add" && "填登录账号（手机号或邮箱）、姓名、角色和初始密码。成员首次登录会被要求修改初始密码。"}
                {modal.kind === "edit" && "可改姓名、角色与绑定的手机号/邮箱。至少保留一个启用的管理员。"}
                {modal.kind === "reset" && "重置后该成员会被踢下线，需用新密码重新登录，并会被要求再次修改密码。"}
                {modal.kind === "remove" && "移除后该账号立刻无法登录，坐席同步移除；其接待中的未结束会话回等待队列、待接手转接解除指定、未完工单负责人清空，技能组成员与触发器指派等一并清理（已结束会话保留原名）。此操作不可恢复，请确认。"}
              </p>
            </div>
            {modal.kind === "add" && (
              <>
                <AuthField label="登录账号（手机号或邮箱）">
                  <input {...FIELDS.createAccount.account} aria-label="登录账号" className={authInputCls} placeholder="手机号或邮箱"
                    value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })} />
                </AuthField>
                <AuthField label="姓名">
                  <input {...FIELDS.createAccount.name} aria-label="成员姓名" className={authInputCls} placeholder="接待时显示的姓名"
                    value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </AuthField>
                <AuthField label="角色">
                  <select aria-label="成员角色" className={authInputCls} value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value as "admin" | "agent" })}>
                    <option value="agent">普通客服（接待对话、处理工单、看自己的数据）</option>
                    <option value="admin">管理员（账号、知识库、设置、数据、工单全管）</option>
                  </select>
                </AuthField>
                {passwordField("初始密码（至少 6 位）")}
              </>
            )}
            {modal.kind === "edit" && (
              <>
                <AuthField label="姓名">
                  <input {...FIELDS.updateAccount.name} aria-label="成员姓名" className={authInputCls} value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </AuthField>
                <p className="text-xs text-[var(--dim)]">改名会自动同步接待会话、工单负责人、技能组成员、系统通知已读、抽检规则与未结转账/红包收发人，已读通知不会因改名重新变未读，待领取转账改名后仍可本人领取。</p>
                <AuthField label="角色">
                  <select aria-label="成员角色" className={authInputCls} value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value as "admin" | "agent" })}>
                    <option value="agent">普通客服</option>
                    <option value="admin">管理员</option>
                  </select>
                </AuthField>
                <AuthField label="绑定手机号">
                  <input {...FIELDS.updateAccount.phone} aria-label="绑定手机号" inputMode="tel" className={authInputCls} placeholder="手机号，可带 +86，可留空"
                    value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                </AuthField>
                <AuthField label="绑定邮箱">
                  <input {...FIELDS.updateAccount.email} aria-label="绑定邮箱" type="email" className={authInputCls} placeholder="name@example.com，可留空"
                    value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </AuthField>
              </>
            )}
            {modal.kind === "reset" && passwordField("新密码（至少 6 位）")}
            {modalError && (
              <p role="alert" className="rounded-xl bg-red-500/10 px-3.5 py-2.5 text-sm font-medium text-red-700 dark:text-red-300">{modalError}</p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button className={ghostCls} disabled={busy} onClick={closeModal}>取消</button>
              <button disabled={busy} onClick={submitModal}
                className={modal.kind === "remove"
                  ? "rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                  : btnCls}>
                {busy ? "处理中…"
                  : modal.kind === "add" ? "添加成员"
                  : modal.kind === "edit" ? "保存"
                  : modal.kind === "reset" ? "重置并踢下线"
                  : "确认移除，不可恢复"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* 验证码发送服务配置：短信/邮箱 HTTP 接口，配置后无需改代码即可真实发送；
   未配置时登录页明确提示不可用。Token 只存服务端，回读不显示明文。 */
function VerifyServiceConfig({ settings, toast, invalidate }: {
  settings: Settings; toast: (t: string) => void; invalidate: () => void;
}) {
  const [form, setForm] = useState({
    verifySmsUrl: settings.verifySmsUrl, verifySmsToken: "",
    verifySmsTemplateId: settings.verifySmsTemplateId, verifySmsSignName: settings.verifySmsSignName,
    verifyEmailProvider: settings.verifyEmailProvider, verifyEmailUrl: settings.verifyEmailUrl,
    verifyEmailToken: "", verifyEmailFrom: settings.verifyEmailFrom,
  });
  const save = useMutation({
    mutationFn: () => api.saveSettings({ settings: { ...settings, ...form } }),
    onSuccess: () => {
      toast("验证码发送服务配置已保存");
      setForm((f) => ({ ...f, verifySmsToken: "", verifyEmailToken: "" }));
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "保存失败，请重试"),
  });
  const smsConfigured = Boolean(settings.verifySmsUrl.trim());
  const emailConfigured = settings.verifyEmailProvider === "resend"
    ? Boolean(settings.hasVerifyEmailToken && settings.verifyEmailFrom.trim())
    : Boolean(settings.verifyEmailUrl.trim());
  const statusBadge = (ok: boolean) => (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
      ok ? "bg-green-500/12 text-green-700 dark:text-green-300" : "bg-amber-500/15 text-amber-700 dark:text-amber-300"}`}>
      {ok ? "已配置" : "未配置"}
    </span>
  );
  return (
    <div className="space-y-3 rounded-2xl bg-[var(--surface2)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-bold">验证码发送服务</h3>
        <span className="text-xs text-[var(--dim)]">短信</span>{statusBadge(smsConfigured)}
        <span className="text-xs text-[var(--dim)]">邮箱</span>{statusBadge(emailConfigured)}
      </div>
      <p className="text-[13px] leading-relaxed text-[var(--dim)]">
        验证码登录、注册验码、找回密码都走这里配置的发送接口：服务端生成 6 位验证码存库（10 分钟过期、最多试 5 次），
        再调用你的短信/邮箱服务发送。未配置时明确提示不可用，不会假装发送成功。
        短信接口收到 POST JSON：{"{ phone, code, purpose, templateId, signName, content }"}；
        邮箱通用接口收到 {"{ email, code, purpose, subject, content }"}；填了 Token 会带 Authorization: Bearer。
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <AuthField label="短信发送接口地址">
          <input {...FIELDS.saveSettings.settings.verifySmsUrl} aria-label="短信发送接口地址" className={authInputCls} placeholder="https://your-sms-gateway.example/send"
            value={form.verifySmsUrl} onChange={(e) => setForm({ ...form, verifySmsUrl: e.target.value })} />
        </AuthField>
        <AuthField label="短信接口 Token">
          <input {...FIELDS.saveSettings.settings.verifySmsToken} aria-label="短信接口 Token" type="password" className={authInputCls}
            placeholder={settings.hasVerifySmsToken ? "已保存，留空不修改" : "可选"}
            value={form.verifySmsToken} onChange={(e) => setForm({ ...form, verifySmsToken: e.target.value })} />
        </AuthField>
        <AuthField label="短信模板 ID">
          <input {...FIELDS.saveSettings.settings.verifySmsTemplateId} aria-label="短信模板 ID" className={authInputCls} placeholder="服务商模板编号，可留空"
            value={form.verifySmsTemplateId} onChange={(e) => setForm({ ...form, verifySmsTemplateId: e.target.value })} />
        </AuthField>
        <AuthField label="短信签名">
          <input {...FIELDS.saveSettings.settings.verifySmsSignName} aria-label="短信签名" className={authInputCls} placeholder="如：聚众客服，可留空"
            value={form.verifySmsSignName} onChange={(e) => setForm({ ...form, verifySmsSignName: e.target.value })} />
        </AuthField>
        <AuthField label="邮箱发送方式">
          <select aria-label="邮箱发送方式" className={authInputCls} value={form.verifyEmailProvider}
            onChange={(e) => setForm({ ...form, verifyEmailProvider: e.target.value as Settings["verifyEmailProvider"] })}>
            <option value="webhook">通用 HTTP 接口</option>
            <option value="resend">Resend 官方接口</option>
          </select>
        </AuthField>
        {form.verifyEmailProvider === "webhook" ? (
          <AuthField label="邮箱发送接口地址">
            <input {...FIELDS.saveSettings.settings.verifyEmailUrl} aria-label="邮箱发送接口地址" className={authInputCls} placeholder="https://your-mail-gateway.example/send"
              value={form.verifyEmailUrl} onChange={(e) => setForm({ ...form, verifyEmailUrl: e.target.value })} />
          </AuthField>
        ) : (
          <AuthField label="发件人邮箱（Resend 已验证域名）">
            <input {...FIELDS.saveSettings.settings.verifyEmailFrom} aria-label="发件人邮箱" className={authInputCls} placeholder="no-reply@your-domain.com"
              value={form.verifyEmailFrom} onChange={(e) => setForm({ ...form, verifyEmailFrom: e.target.value })} />
          </AuthField>
        )}
        <AuthField label="邮箱接口 Token / API Key">
          <input {...FIELDS.saveSettings.settings.verifyEmailToken} aria-label="邮箱接口 Token" type="password" className={authInputCls}
            placeholder={settings.hasVerifyEmailToken ? "已保存，留空不修改" : "可选（Resend 必填）"}
            value={form.verifyEmailToken} onChange={(e) => setForm({ ...form, verifyEmailToken: e.target.value })} />
        </AuthField>
      </div>
      <button className={btnCls} disabled={save.isPending} onClick={() => save.mutate()}>
        {save.isPending ? "保存中…" : "保存发送服务配置"}
      </button>
    </div>
  );
}

/* 快捷登录设置（管理员）：微信 / QQ 分别开关（即时生效）与凭证配置（保存本组）。
   关闭的渠道不在登录页显示；开启但凭证未配齐时登录页点击会明确提示未配置。
   AppSecret / AppKey 只存服务端，回读只显示是否已保存。 */
function QuickLoginSettings({ form, setForm, settings, header, toast, invalidate }: {
  form: Settings; setForm: (s: Settings) => void; settings: Settings; header: ReactNode;
  toast: (t: string) => void; invalidate: () => void;
}) {
  const toggle = useMutation({
    mutationFn: (args: { provider: QuickLoginProvider; enabled: boolean }) => api.setQuickLoginEnabled(args),
    onSuccess: (r) => { toast(r.message); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "开关保存失败，请重试"),
  });
  const wechatConfigured = Boolean(settings.wechatAppId.trim() && settings.hasWechatSecret && settings.wechatRedirectUri.trim());
  const qqConfigured = Boolean(settings.qqAppId.trim() && settings.hasQqAppKey && settings.qqRedirectUri.trim());
  const statusBadge = (ok: boolean, okText: string, noText: string) => (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
      ok ? "bg-green-500/12 text-green-700 dark:text-green-300" : "bg-amber-500/15 text-amber-700 dark:text-amber-300"}`}>
      {ok ? okText : noText}
    </span>
  );
  const channelHeader = (
    provider: QuickLoginProvider, name: string, desc: string, enabled: boolean, configured: boolean,
  ) => (
    <div className="flex flex-wrap items-center gap-3">
      <QuickLoginIcon provider={provider} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-1.5 font-semibold">
          {name}快捷登录
          {statusBadge(enabled, "已开启", "已关闭")}
          {statusBadge(configured, "已配置", "未配置")}
        </p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--dim)]">{desc}</p>
      </div>
      <button role="switch" aria-checked={enabled} aria-label={`${name}快捷登录开关`}
        disabled={toggle.isPending}
        onClick={() => toggle.mutate({ provider, enabled: !enabled })}
        className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${
          enabled ? "bg-[var(--accent)]" : "bg-gray-300 dark:bg-gray-600"}`}>
        <span aria-hidden className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${enabled ? "left-[22px]" : "left-0.5"}`} />
      </button>
    </div>
  );
  return (
    <section id="settings-quickLogin" aria-label="快捷登录" className="scroll-mt-16 space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
      {header}
      <p className="text-sm leading-relaxed text-[var(--dim)]">
        开关即时生效：关闭的渠道不会出现在登录页。凭证改完点「保存本组」；
        渠道开启但凭证未配齐时，登录页点击图标会提示未配置。
      </p>
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-[var(--surface2)] p-4">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 font-semibold">
            开放注册
            {statusBadge(form.allowOpenRegistration, "已开启", "已关闭（推荐）")}
          </p>
          <p className="mt-0.5 text-[13px] leading-relaxed text-[var(--dim)]">
            关闭时陌生人不能自助注册为客服，微信/QQ 首次快捷登录也不会自动开通成员，
            请在成员管理中建号；开启后注册/首次快捷登录即开通普通客服。改完点「保存本组」生效。
          </p>
        </div>
        <button role="switch" aria-checked={form.allowOpenRegistration}
          aria-label="开放注册开关"
          onClick={() => setForm({ ...form, allowOpenRegistration: !form.allowOpenRegistration })}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
            form.allowOpenRegistration ? "bg-[var(--accent)]" : "bg-gray-300 dark:bg-gray-600"}`}>
          <span aria-hidden className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${form.allowOpenRegistration ? "left-[22px]" : "left-0.5"}`} />
        </button>
      </div>

      <div className="space-y-3 rounded-2xl bg-[var(--surface2)] p-4">
        {channelHeader("wechat", "微信",
          "复用微信开放平台网站应用配置，登录页点击图标后扫码授权。",
          settings.quickLoginWechatEnabled, wechatConfigured)}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="微信开放平台 AppID">
            <input {...FIELDS.saveSettings.settings.wechatAppId} aria-label="微信开放平台 AppID" className={inputCls}
              value={form.wechatAppId} placeholder="wx…"
              onChange={(e) => setForm({ ...form, wechatAppId: e.target.value })} />
          </Field>
          <Field label="微信开放平台 AppSecret">
            <input {...FIELDS.saveSettings.settings.wechatAppSecret} aria-label="微信开放平台 AppSecret" type="password" className={inputCls}
              value={form.wechatAppSecret} placeholder={form.hasWechatSecret ? "已保存，留空不修改" : ""}
              onChange={(e) => setForm({ ...form, wechatAppSecret: e.target.value })} />
          </Field>
        </div>
        <Field label="微信授权回调 redirect_uri">
          <input {...FIELDS.saveSettings.settings.wechatRedirectUri} aria-label="微信授权回调 redirect_uri" className={inputCls}
            value={form.wechatRedirectUri} placeholder="https://your-domain.com/"
            onChange={(e) => setForm({ ...form, wechatRedirectUri: e.target.value })} />
        </Field>
        <p className="text-xs leading-relaxed text-[var(--dim)]">
          先在微信开放平台注册并审核通过网站应用、填好授权回调域，再填这里。回调地址指向本系统登录页时，
          扫码授权后会自动完成登录；AppSecret 只存服务端，不下发前端。
        </p>
      </div>

      <div className="space-y-3 rounded-2xl bg-[var(--surface2)] p-4">
        {channelHeader("qq", "QQ",
          "使用 QQ 互联网站应用配置，登录页点击图标后跳转 QQ 授权。",
          settings.quickLoginQqEnabled, qqConfigured)}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="QQ 互联 AppID">
            <input {...FIELDS.saveSettings.settings.qqAppId} aria-label="QQ 互联 AppID" className={inputCls}
              value={form.qqAppId} placeholder="QQ 互联网站应用 AppID"
              onChange={(e) => setForm({ ...form, qqAppId: e.target.value })} />
          </Field>
          <Field label="QQ 互联 AppKey">
            <input {...FIELDS.saveSettings.settings.qqAppKey} aria-label="QQ 互联 AppKey" type="password" className={inputCls}
              value={form.qqAppKey} placeholder={form.hasQqAppKey ? "已保存，留空不修改" : ""}
              onChange={(e) => setForm({ ...form, qqAppKey: e.target.value })} />
          </Field>
        </div>
        <Field label="QQ 回调地址 redirect_uri">
          <input {...FIELDS.saveSettings.settings.qqRedirectUri} aria-label="QQ 回调地址 redirect_uri" className={inputCls}
            value={form.qqRedirectUri} placeholder="https://your-domain.com/"
            onChange={(e) => setForm({ ...form, qqRedirectUri: e.target.value })} />
        </Field>
        <p className="text-xs leading-relaxed text-[var(--dim)]">
          先在 QQ 互联创建并审核通过网站应用，回调地址与这里保持一致，并指向本系统登录页，
          授权后会自动完成登录；AppKey 只存服务端，不下发前端。
        </p>
      </div>
    </section>
  );
}

/* 宏管理（仅管理员）：新建/编辑/删除宏，工作台会话操作区一键执行。
   字段为空表示不执行该步（回复 / 追加标签 / 指派给 / 改为状态）。 */
const MACRO_STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "不改状态" },
  { value: "bot", label: "AI 接待" },
  { value: "waiting", label: "等待中" },
  { value: "active", label: "接待中" },
  { value: "snoozed", label: "已暂停" },
  { value: "closed", label: "已关闭" },
];
function MacroSettings({ settings, toast, invalidate }: {
  settings: Settings; toast: (t: string) => void; invalidate: () => void;
}) {
  const q = useQuery({ queryKey: ["macros"], queryFn: () => api.listMacros({}) });
  const items = q.data?.items ?? [];
  const [macroSearch, setMacroSearch] = useState("");
  const visibleMacros = items.filter((m) => configSearchHit(macroSearch,
    m.name, m.replyBody, m.addTags, m.assignee));
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ name: "", replyBody: "", addTags: "", assignee: "", setStatus: "" });
  const resetForm = () => {
    setEditingId(null);
    setForm({ name: "", replyBody: "", addTags: "", assignee: "", setStatus: "" });
  };
  const save = useMutation({
    mutationFn: async () => editingId != null
      ? await api.updateMacro({ id: editingId, ...form, setStatus: form.setStatus as "" | "bot" | "waiting" | "active" | "closed" | "snoozed" })
      : await api.createMacro({ ...form, setStatus: form.setStatus as "" | "bot" | "waiting" | "active" | "closed" | "snoozed" }),
    onSuccess: () => { toast(editingId != null ? "宏已保存" : "宏已新建，工作台可一键执行"); resetForm(); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "宏保存失败，请重试"),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteMacro({ id }),
    onSuccess: () => { toast("宏已删除"); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "宏删除失败，请重试"),
  });
  const statusLabel = (v: string) => MACRO_STATUS_OPTIONS.find((o) => o.value === v)?.label ?? v;
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--dim)]">宏是「一键多步操作」：执行时依次发送回复、追加标签、指派客服、改状态，宏指派他人成功会给新接待人发站内通知提醒接待，留空的步骤不执行；至少填一步、名称不能与已有宏重复、指派客服须是团队成员。仅管理员可维护，全员可在工作台执行。回复{TEMPLATE_VAR_HINT}；含未知占位（如 {"{订单号}"}）的宏执行时整宏拒绝、不发送，需要手填的内容请改用快捷话术。</p>
      <form className="space-y-3 rounded-xl bg-[var(--surface2)] p-3"
        onSubmit={(e) => { e.preventDefault(); if (!form.name.trim()) { toast("请填写宏名称"); return; }
          if (!form.replyBody.trim() && !form.addTags.trim() && !form.assignee && !form.setStatus) {
            toast("宏至少要有一个可执行步骤：请填写回复内容、追加标签、指派客服或改为状态中的至少一项"); return;
          } save.mutate(); }}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="宏名称（必填）">
            <input {...FIELDS.createMacro.name} aria-label="宏名称" className={inputCls}
              placeholder="如：退款安抚并转售后" value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="追加标签（逗号分隔）">
            <input {...FIELDS.createMacro.addTags} aria-label="宏追加标签" className={inputCls}
              placeholder="如：退款,重点跟进" value={form.addTags}
              onChange={(e) => setForm({ ...form, addTags: e.target.value })} />
          </Field>
        </div>
        <Field label="回复内容（执行时以客服身份发送）">
          <textarea {...FIELDS.createMacro.replyBody} aria-label="宏回复内容" className={`${inputCls} resize-none`} rows={2}
            placeholder="如：您好{访客}，我是{客服}，已收到您的退款申请，我们马上为您核实处理。"
            value={form.replyBody} onChange={(e) => setForm({ ...form, replyBody: e.target.value })} />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="指派给">
            <select aria-label="宏指派给" className={inputCls} value={form.assignee}
              onChange={(e) => setForm({ ...form, assignee: e.target.value })}>
              <option value="">不指派</option>
              {/* 存量宏指派人不在坐席名单（如只有账号的成员）时保留
                  当前值选项，编辑保存不静默清掉指派（v3.4.2） */}
              {form.assignee && !settings.agents.some((a) => a.name === form.assignee)
                && <option value={form.assignee}>{form.assignee}（当前指派）</option>}
              {settings.agents.map((a) => <option key={a.name} value={a.name}>{a.name}{a.group ? `（${a.group}）` : ""}</option>)}
            </select>
          </Field>
          <Field label="改为状态">
            <select aria-label="宏改为状态" className={inputCls} value={form.setStatus}
              onChange={(e) => setForm({ ...form, setStatus: e.target.value })}>
              {MACRO_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          {editingId != null && <button type="button" className={ghostCls} onClick={resetForm}>取消编辑</button>}
          <button type="submit" className={btnCls} disabled={save.isPending}>
            {save.isPending ? "保存中…" : editingId != null ? "保存宏" : "新建宏"}
          </button>
        </div>
      </form>
      {items.length > 0 && (
        <input type="search" maxLength={80} aria-label="搜索宏" className={inputCls}
          placeholder="搜索宏名 / 回复内容 / 标签 / 指派客服（全量匹配）"
          value={macroSearch} onChange={(e) => setMacroSearch(e.target.value)} />
      )}
      {q.isLoading ? (
        <p className="py-4 text-center text-sm text-[var(--dim)]">正在加载宏…</p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-6 text-center text-sm text-[var(--dim)]">
          暂无宏。在上方新建第一个宏，工作台会话操作区会出现「宏」下拉一键执行。
        </p>
      ) : visibleMacros.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-6 text-center text-sm text-[var(--dim)]">
          没有符合搜索的宏，换个关键词试试。
        </p>
      ) : (
        <ul className="space-y-1.5">
          {visibleMacros.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm">
              <span className="font-medium">{m.name}</span>
              {m.replyBody && <span className="min-w-0 max-w-full truncate text-[var(--dim)] max-sm:basis-full">回复：{m.replyBody}</span>}
              {m.addTags && <Pill tone="blue">标签 {m.addTags}</Pill>}
              {m.assignee && <Pill tone="gray">指派 {m.assignee}</Pill>}
              {m.setStatus && <Pill tone="violet">改为{statusLabel(m.setStatus)}</Pill>}
              <span className="ml-auto flex gap-2">
                <button className={ghostCls} onClick={() => {
                  setEditingId(m.id);
                  setForm({ name: m.name, replyBody: m.replyBody, addTags: m.addTags, assignee: m.assignee, setStatus: m.setStatus });
                }}>编辑</button>
                <ConfirmDelete onConfirm={() => del.mutate(m.id)} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* 触发器自动化（管理员维护规则，普通客服只读规则与日志）：
   三段式：触发事件 → 条件判断（满足全部/任一）→ 执行动作（多步有序）。
   规则按列表顺序执行；每条规则每次触发写执行日志，可筛选、可清空。 */
type TriggerRule = ApiResponse<typeof api, "listTriggerRules">["items"][number];
type TriggerCondition = TriggerRule["conditions"][number];
type TriggerAction = TriggerRule["actions"][number];
type TriggerEvent = TriggerRule["events"][number];
const TRIGGER_EVENT_OPTIONS: { value: TriggerEvent; label: string }[] = [
  { value: "message_received", label: "收到访客消息" },
  { value: "conversation_created", label: "新会话创建" },
  { value: "handoff", label: "转人工" },
  { value: "wait_timeout", label: "等待超时" },
];
const TRIGGER_COND_TYPES: { value: TriggerCondition["type"]; label: string }[] = [
  { value: "keyword", label: "访客消息含关键词" },
  { value: "channel", label: "会话来源渠道" },
  { value: "tag", label: "客户标签" },
  { value: "customer_type", label: "首次会话 / 老客户" },
  { value: "wait_minutes", label: "等待时长超过" },
  { value: "status", label: "会话状态" },
  { value: "source_page", label: "来源页面含文字" },
];
const TRIGGER_ACTION_TYPES: { value: TriggerAction["type"]; label: string }[] = [
  { value: "auto_reply", label: "自动回复" },
  { value: "add_tags", label: "打标签" },
  { value: "assign_agent", label: "指派给指定客服" },
  { value: "assign_group", label: "指派给技能组" },
  { value: "transfer_group", label: "转组" },
  { value: "create_ticket", label: "建工单" },
  { value: "set_priority", label: "设置优先级" },
  { value: "internal_note", label: "发内部提醒" },
];
const TRIGGER_CHANNELS = ["网站", "公众号", "小程序", "APP", "对话链接"];
const TRIGGER_STATUSES: { value: string; label: string }[] = [
  { value: "bot", label: "AI 接待" }, { value: "waiting", label: "等待中" },
  { value: "active", label: "接待中" }, { value: "snoozed", label: "已暂停" },
  { value: "closed", label: "已关闭" },
];
const TRIGGER_PRIORITIES = ["低", "普通", "高", "紧急"] as const;
function triggerCondLabel(c: TriggerCondition): string {
  switch (c.type) {
    case "keyword": return `消息含关键词「${c.keywords.join(" / ") || "（未填）"}」`;
    case "channel": return `渠道为 ${c.channels.join(" / ")}`;
    case "tag": return `客户标签含 ${c.tags.join(" / ") || "（未填）"}`;
    case "customer_type": return c.value === "first" ? "首次会话" : "老客户";
    case "wait_minutes": return `等待超过 ${c.minutes} 分钟`;
    case "status": return `会话状态为 ${c.statuses.join(" / ")}`;
    case "source_page": return `来源页面含「${c.contains}」`;
  }
}
function triggerActionLabel(a: TriggerAction): string {
  switch (a.type) {
    case "auto_reply": {
      const body = a.body ?? "";
      const langs = Object.values(a.bodiesByLocale ?? {}).filter((v) => v?.trim()).length;
      return `自动回复「${body.slice(0, 30)}${body.length > 30 ? "…" : ""}」${langs ? `（另配 ${langs} 种语言）` : ""}`;
    }
    case "add_tags": return `打标签 ${a.tags.join("、")}`;
    case "assign_agent": return `指派给 ${a.agent}`;
    case "assign_group": return `指派给技能组 ${a.group}`;
    case "transfer_group": return `转组至 ${a.group}`;
    case "create_ticket": return `建工单「${a.title}」（${a.priority}）`;
    case "set_priority": return `设优先级为 ${a.priority}`;
    case "internal_note": return `内部提醒「${a.text.slice(0, 30)}${a.text.length > 30 ? "…" : ""}」`;
  }
}
function TriggerSettings({ settings, isAdmin, toast, invalidate }: {
  settings: Settings; isAdmin: boolean; toast: (t: string) => void; invalidate: () => void;
}) {
  const { locale } = useLocale();
  const rulesQ = useQuery({ queryKey: ["triggerRules"], queryFn: () => api.listTriggerRules({}) });
  const groupsQ = useQuery({ queryKey: ["skillGroups"], queryFn: () => api.listSkillGroups({}) });
  const rules = rulesQ.data?.items ?? [];
  const [ruleSearch, setRuleSearch] = useState("");
  /* 保留原始下标：上移/下移禁用判定按全量顺序，不受搜索影响 */
  const visibleRules = rules.map((r, idx) => ({ r, idx })).filter(({ r }) =>
    configSearchHit(ruleSearch, r.name,
      r.conditions.map(triggerCondLabel), r.actions.map(triggerActionLabel)));
  const groups = groupsQ.data?.items ?? [];
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<{
    name: string; enabled: boolean; matchMode: "all" | "any";
    events: TriggerEvent[]; conditions: TriggerCondition[]; actions: TriggerAction[];
  }>({
    name: "", enabled: true, matchMode: "all", events: ["message_received"],
    conditions: [{ type: "keyword", keywords: [] }], actions: [{ type: "auto_reply", body: "", bodiesByLocale: {} }],
  });
  const resetForm = () => {
    setEditingId(null);
    setForm({
      name: "", enabled: true, matchMode: "all", events: ["message_received"],
      conditions: [{ type: "keyword", keywords: [] }], actions: [{ type: "auto_reply", body: "", bodiesByLocale: {} }],
    });
  };
  const [logRuleId, setLogRuleId] = useState<number | "">("");
  const [logStatus, setLogStatus] = useState<"" | "success" | "partial" | "failed">("");
  /* v3.0.8：执行日志关键词搜索传参服务端——规则下拉只有现存
     规则，已删规则日志与按会话号/失败明细查日志此前无从定位。 */
  const [logSearch, setLogSearch] = useState("");
  const logsQ = useQuery({
    queryKey: ["triggerLogs", logRuleId, logStatus, logSearch.trim()],
    queryFn: () => api.listTriggerLogs({
      ...(logRuleId === "" ? {} : { ruleId: logRuleId }),
      ...(logStatus === "" ? {} : { status: logStatus }),
      search: logSearch.trim(),
      limit: 100,
    }),
  });
  const logs = logsQ.data?.items ?? [];
  const errToast = (fallback: string) => (e: unknown) =>
    toast(e instanceof Error && e.message ? e.message : fallback);
  const validateForm = (): string => {
    if (!form.name.trim()) return "请填写规则名称";
    if (form.events.length === 0) return "请至少勾选一个触发事件";
    if (form.conditions.length === 0) return "请至少添加一个触发条件";
    if (form.actions.length === 0) return "请至少添加一个执行动作";
    for (const c of form.conditions) {
      if (c.type === "keyword" && c.keywords.length === 0) return "关键词条件请填写至少一个关键词";
      if (c.type === "tag" && c.tags.length === 0) return "标签条件请填写至少一个标签";
      if (c.type === "channel" && c.channels.length === 0) return "渠道条件请至少勾选一个渠道";
      if (c.type === "status" && c.statuses.length === 0) return "状态条件请至少勾选一个状态";
      if (c.type === "wait_minutes" && !(c.minutes >= 1)) return "等待时长请填写大于 0 的分钟数";
      if (c.type === "source_page" && !c.contains.trim()) return "来源页面条件请填写文字";
    }
    for (const a of form.actions) {
      if (a.type === "auto_reply" && !a.body.trim()) return "自动回复请填写回复内容";
      if (a.type === "add_tags" && a.tags.length === 0) return "打标签请填写至少一个标签";
      if (a.type === "assign_agent" && !a.agent) return "指派客服请选择一位客服";
      if ((a.type === "assign_group" || a.type === "transfer_group") && !a.group) return "请选择目标技能组";
      if (a.type === "create_ticket" && !a.title.trim()) return "建工单请填写工单标题";
      if (a.type === "internal_note" && !a.text.trim()) return "内部提醒请填写提醒内容";
    }
    return "";
  };
  const save = useMutation({
    mutationFn: async () => {
      const err = validateForm();
      if (err) throw new Error(err);
      return editingId != null
        ? await api.updateTriggerRule({ id: editingId, ...form })
        : await api.createTriggerRule({ ...form });
    },
    onSuccess: () => { toast(editingId != null ? "触发器规则已保存" : "触发器规则已新建"); resetForm(); invalidate(); },
    onError: errToast("触发器规则保存失败，请重试"),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteTriggerRule({ id }),
    onSuccess: () => { toast("触发器规则已删除，执行日志保留"); invalidate(); },
    onError: errToast("触发器规则删除失败，请重试"),
  });
  const move = useMutation({
    mutationFn: (v: { id: number; direction: "up" | "down" }) => api.moveTriggerRule(v),
    onSuccess: () => invalidate(),
    onError: errToast("调整顺序失败，请重试"),
  });
  const toggle = useMutation({
    mutationFn: (r: TriggerRule) => api.updateTriggerRule({ ...r, enabled: !r.enabled }),
    onSuccess: () => { toast("触发器规则状态已更新"); invalidate(); },
    onError: errToast("切换启用状态失败，请重试"),
  });
  const clearLogs = useMutation({
    mutationFn: () => api.clearTriggerLogs({ ...(logRuleId === "" ? {} : { ruleId: logRuleId }) }),
    onSuccess: (r) => { toast(`已清空 ${r.deleted} 条执行日志`); invalidate(); },
    onError: errToast("清空日志失败，请重试"),
  });
  const setCond = (i: number, next: TriggerCondition) =>
    setForm({ ...form, conditions: form.conditions.map((c, j) => (j === i ? next : c)) });
  const setAction = (i: number, next: TriggerAction) =>
    setForm({ ...form, actions: form.actions.map((a, j) => (j === i ? next : a)) });
  const toggleEvent = (ev: TriggerEvent) =>
    setForm({ ...form, events: form.events.includes(ev) ? form.events.filter((e) => e !== ev) : [...form.events, ev] });
  const condEditor = (c: TriggerCondition, i: number) => {
    const typeSel = (
      <select aria-label="条件类型" className={inputCls} value={c.type}
        onChange={(e) => {
          const t = e.target.value as TriggerCondition["type"];
          const next: TriggerCondition = t === "keyword" ? { type: "keyword", keywords: [] }
            : t === "channel" ? { type: "channel", channels: [] }
            : t === "tag" ? { type: "tag", tags: [] }
            : t === "customer_type" ? { type: "customer_type", value: "first" }
            : t === "wait_minutes" ? { type: "wait_minutes", minutes: 5 }
            : t === "status" ? { type: "status", statuses: [] }
            : { type: "source_page", contains: "" };
          setCond(i, next);
        }}>
        {TRIGGER_COND_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
    const csv = (v: string) => v.split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean);
    return (
      <div key={i} className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
        <div className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-xs font-medium text-[var(--dim)]">条件 {i + 1}</span>
          <span className="min-w-0 flex-1">{typeSel}</span>
          <button type="button" className={ghostCls} onClick={() =>
            setForm({ ...form, conditions: form.conditions.filter((_, j) => j !== i) })}>删除</button>
        </div>
        {c.type === "keyword" && (
          <input aria-label="关键词（逗号分隔）" className={inputCls} placeholder="如：退款,退货（访客消息包含任一关键词即命中）"
            value={c.keywords.join(",")} onChange={(e) => setCond(i, { type: "keyword", keywords: csv(e.target.value) })} />
        )}
        {c.type === "channel" && (
          <div className="flex flex-wrap gap-3">
            {TRIGGER_CHANNELS.map((ch) => (
              <label key={ch} className="flex items-center gap-1 text-sm">
                <input type="checkbox" checked={c.channels.includes(ch as never)}
                  onChange={(e) => setCond(i, { type: "channel", channels: e.target.checked ? [...c.channels, ch as never] : c.channels.filter((x) => x !== ch) })} />
                {ch}
              </label>
            ))}
          </div>
        )}
        {c.type === "tag" && (
          <input aria-label="客户标签（逗号分隔）" className={inputCls} placeholder="如：VIP,重点客户（会话带有任一标签即命中）"
            value={c.tags.join(",")} onChange={(e) => setCond(i, { type: "tag", tags: csv(e.target.value) })} />
        )}
        {c.type === "customer_type" && (
          <>
            <select aria-label="首次会话或老客户" className={inputCls} value={c.value}
              onChange={(e) => setCond(i, { type: "customer_type", value: e.target.value as "first" | "returning" })}>
              <option value="first">首次会话（该客户第一次来）</option>
              <option value="returning">老客户（该客户以前来过）</option>
            </select>
            {/* v3.7.3：判定口径明示——强标识任一相同即老客户，
                演示会话不算以前来过 */}
            <p className="text-xs leading-relaxed text-[var(--dim)]">
              按客户标识判定：会员标识或联系方式任一与以前的真实会话相同即老客户（换访客名也算）；都没有时按同渠道同访客名判定。演示会话不算以前来过。
            </p>
          </>
        )}
        {c.type === "wait_minutes" && (
          <label className="flex items-center gap-2 text-sm">
            等待超过
            <input aria-label="等待分钟数" type="number" min={1} max={1440} className={`${inputCls} w-24`}
              value={c.minutes} onChange={(e) => setCond(i, { type: "wait_minutes", minutes: Number(e.target.value) || 1 })} />
            分钟（仅「等待超时」事件有效）
          </label>
        )}
        {c.type === "status" && (
          <div className="flex flex-wrap gap-3">
            {TRIGGER_STATUSES.map((s) => (
              <label key={s.value} className="flex items-center gap-1 text-sm">
                <input type="checkbox" checked={c.statuses.includes(s.value as never)}
                  onChange={(e) => setCond(i, { type: "status", statuses: e.target.checked ? [...c.statuses, s.value as never] : c.statuses.filter((x) => x !== s.value) })} />
                {s.label}
              </label>
            ))}
          </div>
        )}
        {c.type === "source_page" && (
          <input aria-label="来源页面含文字" className={inputCls} placeholder="如：/pricing（访客来源页面包含该文字即命中）"
            value={c.contains} onChange={(e) => setCond(i, { type: "source_page", contains: e.target.value })} />
        )}
      </div>
    );
  };
  const actionEditor = (a: TriggerAction, i: number) => {
    const typeSel = (
      <select aria-label="动作类型" className={inputCls} value={a.type}
        onChange={(e) => {
          const t = e.target.value as TriggerAction["type"];
          const next: TriggerAction = t === "auto_reply" ? { type: "auto_reply", body: "", bodiesByLocale: {} }
            : t === "add_tags" ? { type: "add_tags", tags: [] }
            : t === "assign_agent" ? { type: "assign_agent", agent: "" }
            : t === "assign_group" ? { type: "assign_group", group: "" }
            : t === "transfer_group" ? { type: "transfer_group", group: "" }
            : t === "create_ticket" ? { type: "create_ticket", title: "", priority: "普通", description: "" }
            : t === "set_priority" ? { type: "set_priority", priority: "普通" }
            : { type: "internal_note", text: "" };
          setAction(i, next);
        }}>
        {TRIGGER_ACTION_TYPES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
    const csv = (v: string) => v.split(/[,，、\s]+/).map((x) => x.trim()).filter(Boolean);
    return (
      <div key={i} className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5">
        <div className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-xs font-medium text-[var(--dim)]">动作 {i + 1}</span>
          <span className="min-w-0 flex-1">{typeSel}</span>
          <button type="button" className={ghostCls} onClick={() =>
            setForm({ ...form, actions: form.actions.filter((_, j) => j !== i) })}>删除</button>
        </div>
        {a.type === "auto_reply" && (
          <div className="space-y-2">
            <textarea aria-label="自动回复内容" className={`${inputCls} resize-none`} rows={2}
              placeholder="默认/中文回复，如：您好{访客}，退款申请已收到，我们会在 1 个工作日内为您处理。可用变量 {访客} {客服} {渠道} {对话号}，含未知占位时不发送并记失败日志。发送后会标注为触发器自动回复。"
              value={a.body} onChange={(e) => setAction(i, { ...a, body: e.target.value })} />
            <LocalizedTextEditor label="自动回复按语言" rows={2} value={a.bodiesByLocale}
              onChange={(next) => setAction(i, { ...a, bodiesByLocale: next })} />
          </div>
        )}
        {a.type === "add_tags" && (
          <input aria-label="追加标签（逗号分隔）" className={inputCls} placeholder="如：退款,待跟进"
            value={a.tags.join(",")} onChange={(e) => setAction(i, { type: "add_tags", tags: csv(e.target.value) })} />
        )}
        {a.type === "assign_agent" && (
          <select aria-label="指派客服" className={inputCls} value={a.agent}
            onChange={(e) => setAction(i, { type: "assign_agent", agent: e.target.value })}>
            <option value="">请选择客服</option>
            {settings.agents.map((ag) => <option key={ag.name} value={ag.name}>{ag.name}{ag.group ? `（${ag.group}）` : ""}</option>)}
          </select>
        )}
        {(a.type === "assign_group" || a.type === "transfer_group") && (
          <select aria-label="目标技能组" className={inputCls} value={a.group}
            onChange={(e) => setAction(i, { type: a.type, group: e.target.value } as TriggerAction)}>
            <option value="">请选择技能组</option>
            {groups.map((g) => <option key={g.id} value={g.name}>{g.name}</option>)}
          </select>
        )}
        {a.type === "create_ticket" && (
          <div className="space-y-2">
            <input aria-label="工单标题" className={inputCls} placeholder="如：退款跟进-{访客}（可用 {访客} {客服} {渠道} {对话号} {消息} 占位）"
              value={a.title} onChange={(e) => setAction(i, { ...a, title: e.target.value })} />
            <div className="flex gap-2">
              <select aria-label="工单优先级" className={inputCls} value={a.priority}
                onChange={(e) => setAction(i, { ...a, priority: e.target.value as typeof TRIGGER_PRIORITIES[number] })}>
                {TRIGGER_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <input aria-label="工单描述（可选）" className={`${inputCls} flex-1`} placeholder="工单描述（可选，留空自动写触发器来源）"
                value={a.description} onChange={(e) => setAction(i, { ...a, description: e.target.value })} />
            </div>
          </div>
        )}
        {a.type === "set_priority" && (
          <select aria-label="会话优先级" className={inputCls} value={a.priority}
            onChange={(e) => setAction(i, { type: "set_priority", priority: e.target.value as typeof TRIGGER_PRIORITIES[number] })}>
            {TRIGGER_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        )}
        {a.type === "internal_note" && (
          <input aria-label="内部提醒内容" className={inputCls} placeholder="如：{访客} 等待已超过 10 分钟，请尽快接入（可用 {访客} {客服} {渠道} {对话号}，只记会话备注，访客看不到）"
            value={a.text} onChange={(e) => setAction(i, { type: "internal_note", text: e.target.value })} />
        )}
      </div>
    );
  };
  const logStatusMeta: Record<string, { label: string; tone: PillTone }> = {
    success: { label: "全部成功", tone: "green" },
    partial: { label: "部分成功", tone: "amber" },
    failed: { label: "全部失败", tone: "red" },
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-[var(--dim)]">
        触发器是「触发事件 → 条件判断 → 执行动作」三段式自动化：事件发生时按顺序检查每条启用的规则，
        条件命中就依次执行动作并写执行日志。自动回复会标注为「触发器自动回复」，不与 AI 回复混淆；
        同一条规则在同一次事件里只触发一次，自动回复本身不再触发规则。演示会话不触发任何规则
        （含等待超时），不会给演示客户自动回复、指派或建工单。仅管理员可维护规则，
        普通客服可查看规则与执行日志。
      </p>
      {isAdmin ? (
        <form className="space-y-3 rounded-xl bg-[var(--surface2)] p-3"
          onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="规则名称（必填）">
              <input {...FIELDS.createTriggerRule.name} aria-label="规则名称" className={inputCls}
                placeholder="如：退款关键词自动回复并打标签" value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="条件组合方式">
              <select aria-label="条件组合方式" className={inputCls} value={form.matchMode}
                onChange={(e) => setForm({ ...form, matchMode: e.target.value as "all" | "any" })}>
                <option value="all">满足全部条件</option>
                <option value="any">满足任一条件</option>
              </select>
            </Field>
          </div>
          <Field label="触发事件（至少勾选一个）">
            <div className="flex flex-wrap gap-3">
              {TRIGGER_EVENT_OPTIONS.map((o) => (
                <label key={o.value} className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={form.events.includes(o.value)}
                    onChange={() => toggleEvent(o.value)} />
                  {o.label}
                </label>
              ))}
            </div>
          </Field>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">触发条件</span>
              <button type="button" className={ghostCls} onClick={() =>
                setForm({ ...form, conditions: [...form.conditions, { type: "keyword", keywords: [] }] })}>+ 添加条件</button>
            </div>
            {form.conditions.map((c, i) => condEditor(c, i))}
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">执行动作（按顺序执行）</span>
              <button type="button" className={ghostCls} onClick={() =>
                setForm({ ...form, actions: [...form.actions, { type: "auto_reply", body: "", bodiesByLocale: {} }] })}>+ 添加动作</button>
            </div>
            {form.actions.map((a, i) => actionEditor(a, i))}
          </div>
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={form.enabled}
                onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
              启用这条规则
            </label>
            <span className="flex gap-2">
              {editingId != null && <button type="button" className={ghostCls} onClick={resetForm}>取消编辑</button>}
              <button type="submit" className={btnCls} disabled={save.isPending}>
                {save.isPending ? "保存中…" : editingId != null ? "保存规则" : "新建规则"}
              </button>
            </span>
          </div>
        </form>
      ) : (
        <p className="text-sm text-[var(--dim)]">触发器规则仅管理员可维护，普通客服可查看规则与执行日志。</p>
      )}
      {rules.length > 0 && (
        <input type="search" maxLength={80} aria-label="搜索触发器规则" className={inputCls}
          placeholder="搜索规则名 / 条件 / 动作（全量匹配，执行顺序不变）"
          value={ruleSearch} onChange={(e) => setRuleSearch(e.target.value)} />
      )}
      {rulesQ.isLoading ? (
        <p className="py-4 text-center text-sm text-[var(--dim)]">正在加载触发器规则…</p>
      ) : rules.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-6 text-center text-sm text-[var(--dim)]">
          暂无触发器规则。{isAdmin ? "在上方新建第一条规则，例如：访客消息含「退款」时自动回复并打标签。" : ""}
        </p>
      ) : visibleRules.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-6 text-center text-sm text-[var(--dim)]">
          没有符合搜索的触发器规则，换个关键词试试。
        </p>
      ) : (
        <ul className="space-y-1.5">
          {visibleRules.map(({ r, idx }) => (
            <li key={r.id} className="space-y-1 rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{r.name}</span>
                {r.enabled ? <Pill tone="green">启用</Pill> : <Pill tone="gray">已停用</Pill>}
                <span className="text-[var(--dim)]">事件：{r.events.map((e) => TRIGGER_EVENT_OPTIONS.find((o) => o.value === e)?.label ?? e).join(" / ")}</span>
                <span className="text-[var(--dim)]">{r.matchMode === "all" ? "满足全部" : "满足任一"}</span>
                {isAdmin && (
                  <span className="ml-auto flex gap-1.5">
                    <button className={ghostCls} disabled={idx === 0 || move.isPending}
                      onClick={() => move.mutate({ id: r.id, direction: "up" })} aria-label="上移">↑</button>
                    <button className={ghostCls} disabled={idx === rules.length - 1 || move.isPending}
                      onClick={() => move.mutate({ id: r.id, direction: "down" })} aria-label="下移">↓</button>
                    <button className={ghostCls} onClick={() => toggle.mutate(r)}>
                      {r.enabled ? "停用" : "启用"}
                    </button>
                    <button className={ghostCls} onClick={() => {
                      setEditingId(r.id);
                      setForm({
                        name: r.name, enabled: r.enabled, matchMode: r.matchMode,
                        events: [...r.events], conditions: JSON.parse(JSON.stringify(r.conditions)),
                        actions: JSON.parse(JSON.stringify(r.actions)),
                      });
                    }}>编辑</button>
                    <ConfirmDelete onConfirm={() => del.mutate(r.id)} />
                  </span>
                )}
              </span>
              <span className="block text-[var(--dim)]">条件：{r.conditions.map(triggerCondLabel).join("；") || "（无）"}</span>
              <span className="block text-[var(--dim)]">动作：{r.actions.map(triggerActionLabel).join(" → ") || "（无）"}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2 border-t border-[var(--border)] pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">执行日志</span>
          <input type="search" maxLength={80} aria-label="搜索执行日志" className={inputCls}
            placeholder="搜规则名/会话号/命中与动作明细（服务端全量匹配）"
            value={logSearch} onChange={(e) => setLogSearch(e.target.value)} />
          <select aria-label="按规则筛选日志" className={inputCls} value={logRuleId}
            onChange={(e) => setLogRuleId(e.target.value === "" ? "" : Number(e.target.value))}>
            <option value="">全部规则</option>
            {rules.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <select aria-label="按结果筛选日志" className={inputCls} value={logStatus}
            onChange={(e) => setLogStatus(e.target.value as "" | "success" | "partial" | "failed")}>
            <option value="">全部结果</option>
            <option value="success">全部成功</option>
            <option value="partial">部分成功</option>
            <option value="failed">全部失败</option>
          </select>
          {isAdmin && <ConfirmDelete label="清空日志" onConfirm={() => clearLogs.mutate()} />}
        </div>
        {logsQ.data?.truncated && (
          <p className="text-xs text-amber-600">当前筛选共 {logsQ.data.total} 条执行日志，仅显示最新 {logsQ.data.limit} 条，更早的日志在此不可见（可按上方搜索/规则/结果缩小范围）。</p>
        )}
        {logsQ.isLoading ? (
          <p className="py-4 text-center text-sm text-[var(--dim)]">正在加载执行日志…</p>
        ) : logs.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-6 text-center text-sm text-[var(--dim)]">
            暂无执行日志。规则触发后，这里会记录时间、会话、命中条件与每个动作的成功/失败。
          </p>
        ) : (
          <ul className="space-y-1.5">
            {logs.map((l) => (
              <li key={l.id} className="space-y-1 rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm">
                <span className="flex flex-wrap items-center gap-2">
                  <Pill tone={logStatusMeta[l.status]?.tone ?? "gray"}>{logStatusMeta[l.status]?.label ?? l.status}</Pill>
                  <span className="font-medium">{l.ruleName}</span>
                  <span className="text-[var(--dim)]">会话 #{l.conversationId} · {l.eventLabel}</span>
                  <span className="ml-auto text-xs text-[var(--dim)] num">{fmtTime(l.createdAt, locale)}</span>
                </span>
                {l.matchedConditions && <span className="block text-[var(--dim)]">命中：{l.matchedConditions}</span>}
                {l.actions.map((a, i) => (
                  <span key={i} className="block text-[var(--dim)]">
                    {a.ok ? "✓" : "✗"} {triggerActionLabel({ type: a.type } as TriggerAction)} — {a.detail}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* 技能组管理（仅管理员）：新建/编辑/删除组（组名、负责的问题类型），组内添加/移除客服成员。
   转接面板按组选人；删组只删成员关系，不删会话数据。 */
function SkillGroupSettings({ settings, toast, invalidate }: {
  settings: Settings; toast: (t: string) => void; invalidate: () => void;
}) {
  const q = useQuery({ queryKey: ["skillGroups"], queryFn: () => api.listSkillGroups({}) });
  const items = q.data?.items ?? [];
  const [groupSearch, setGroupSearch] = useState("");
  const visibleGroups = items.filter((g) => configSearchHit(groupSearch,
    g.name, g.questionTypes, g.description, g.members));
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ name: "", questionTypes: "", description: "" });
  const [memberPick, setMemberPick] = useState<Record<number, string>>({});
  const resetForm = () => { setEditingId(null); setForm({ name: "", questionTypes: "", description: "" }); };
  const errToast = (fallback: string) => (e: unknown) =>
    toast(e instanceof Error && e.message ? e.message : fallback);
  const save = useMutation({
    mutationFn: async () => editingId != null
      ? await api.updateSkillGroup({ id: editingId, ...form })
      : await api.createSkillGroup({ ...form }),
    onSuccess: () => { toast(editingId != null ? "技能组已保存" : "技能组已新建"); resetForm(); invalidate(); },
    onError: errToast("技能组保存失败，请重试"),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteSkillGroup({ id }),
    onSuccess: () => { toast("技能组已删除：指定该组的未结束会话/待接手转接/渠道/坐席已清空，触发器相关动作已移除，会话数据未受影响"); invalidate(); },
    onError: errToast("技能组删除失败，请重试"),
  });
  const addMember = useMutation({
    mutationFn: (v: { groupId: number; agentName: string }) => api.addGroupMember(v),
    onSuccess: (_r, v) => { toast(`已把 ${v.agentName} 加入技能组`); invalidate(); },
    onError: errToast("添加成员失败，请重试"),
  });
  const removeMember = useMutation({
    mutationFn: (v: { groupId: number; agentName: string }) => api.removeGroupMember(v),
    onSuccess: (_r, v) => { toast(`已把 ${v.agentName} 移出技能组`); invalidate(); },
    onError: errToast("移除成员失败，请重试"),
  });
  return (
    <div className="space-y-3">
      <p className="text-sm text-[var(--dim)]">按问题类型分工：售前、售后、技术、投诉等。转接时先选组再选组内客服，或只选组进公共池。仅管理员可维护。成员名单含成员表与坐席所属组为该组的客服（自动分配与转接接手同一口径），移出成员会一并清坐席所属组。改组名会自动同步会话指定组、待接手转接、触发器与渠道指定组，不会让组外客服误接。删组会清空未结束会话指定组、待接手转接目标组（进公共池）、渠道指定组与坐席所属组，并移除触发器里指派/转到该组的动作（规则无动作时自动停用）；已结束会话保留原组名。</p>
      <form className="space-y-3 rounded-xl bg-[var(--surface2)] p-3"
        onSubmit={(e) => { e.preventDefault(); if (!form.name.trim()) { toast("请填写技能组名称"); return; } save.mutate(); }}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="组名（必填）">
            <input {...FIELDS.createSkillGroup.name} aria-label="技能组名称" className={inputCls}
              placeholder="如：售后组" value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="负责的问题类型">
            <input {...FIELDS.createSkillGroup.questionTypes} aria-label="技能组负责的问题类型" className={inputCls}
              placeholder="如：退款、退货、物流" value={form.questionTypes}
              onChange={(e) => setForm({ ...form, questionTypes: e.target.value })} />
          </Field>
        </div>
        <Field label="说明（选填）">
          <input {...FIELDS.createSkillGroup.description} aria-label="技能组说明" className={inputCls}
            placeholder="如：处理订单售后与退款审核" value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        <div className="flex justify-end gap-2">
          {editingId != null && <button type="button" className={ghostCls} onClick={resetForm}>取消编辑</button>}
          <button type="submit" className={btnCls} disabled={save.isPending}>
            {save.isPending ? "保存中…" : editingId != null ? "保存技能组" : "新建技能组"}
          </button>
        </div>
      </form>
      {items.length > 0 && (
        <input type="search" maxLength={80} aria-label="搜索技能组" className={inputCls}
          placeholder="搜索组名 / 问题类型 / 说明 / 成员（全量匹配）"
          value={groupSearch} onChange={(e) => setGroupSearch(e.target.value)} />
      )}
      {q.isLoading ? (
        <p className="py-4 text-center text-sm text-[var(--dim)]">正在加载技能组…</p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-6 text-center text-sm text-[var(--dim)]">
          暂无技能组。在上方新建第一个组（如售前组、售后组），再把客服加入组内，转接时即可按组选人。
        </p>
      ) : visibleGroups.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-6 text-center text-sm text-[var(--dim)]">
          没有符合搜索的技能组，换个关键词试试。
        </p>
      ) : (
        <ul className="space-y-2">
          {visibleGroups.map((g) => {
            const candidates = settings.agents.filter((a) => !g.members.includes(a.name));
            const pick = memberPick[g.id] ?? "";
            return (
              <li key={g.id} className="rounded-xl border border-[var(--border)] p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{g.name}</span>
                  <Pill tone="blue">{g.members.length} 位客服</Pill>
                  {g.questionTypes && <span className="text-xs text-[var(--dim)]">负责：{g.questionTypes}</span>}
                  <span className="ml-auto flex gap-2">
                    <button className={ghostCls} onClick={() => {
                      setEditingId(g.id);
                      setForm({ name: g.name, questionTypes: g.questionTypes, description: g.description });
                    }}>编辑</button>
                    <ConfirmDelete onConfirm={() => del.mutate(g.id)} />
                  </span>
                </div>
                {g.description && <p className="mt-1 text-sm text-[var(--dim)]">{g.description}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {g.members.length === 0
                    ? <span className="text-sm text-[var(--dim)]">组内暂无客服（成员表与坐席所属组均无），转接到该组时进公共池。</span>
                    : g.members.map((name) => (
                      <span key={name} className="inline-flex items-center gap-1 rounded-full bg-[var(--surface2)] py-0.5 pl-2.5 pr-1 text-xs font-medium">
                        {name}
                        <button aria-label={`把 ${name} 移出 ${g.name}`} title={`移出 ${g.name}`}
                          className="rounded-full px-1.5 py-0.5 text-[var(--dim)] hover:text-[var(--danger)]"
                          disabled={removeMember.isPending}
                          onClick={() => removeMember.mutate({ groupId: g.id, agentName: name })}>×</button>
                      </span>
                    ))}
                </div>
                {candidates.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <label className="sr-only" htmlFor={`group-member-${g.id}`}>选择要加入{g.name}的客服</label>
                    <select id={`group-member-${g.id}`} aria-label={`选择要加入${g.name}的客服`}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm"
                      value={pick} onChange={(e) => setMemberPick({ ...memberPick, [g.id]: e.target.value })}>
                      <option value="">选择客服加入…</option>
                      {candidates.map((a) => <option key={a.name} value={a.name}>{a.name}{a.group ? `（${a.group}）` : ""}</option>)}
                    </select>
                    <button className={ghostCls} disabled={!pick || addMember.isPending}
                      onClick={() => { if (pick) addMember.mutate({ groupId: g.id, agentName: pick }); }}>
                      添加成员
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* 会话占用一览（管理端，v1.7.0 Track 2）：谁在处理哪个会话、接手时间、
   已处理时长、处理人在线状态与最后操作时间；10 秒轮询，占用过期自动消失 */
function OccupancyOverview() {
  const { t, locale } = useLocale();
  const q = useQuery({
    queryKey: ["occupancy"], queryFn: () => api.listOccupancy({}),
    refetchInterval: 10000,
  });
  /* v3.1.1：占用一览全量返回、本地关键词搜索——此前占用一多
     只能肉眼逐条找某位客服/访客的占用。 */
  const [occSearch, setOccSearch] = useState("");
  const allItems = q.data?.items ?? [];
  const items = allItems.filter((it) => configSearchHit(occSearch,
    it.visitorName, it.assignee, it.channel, String(it.conversationId)));
  return (
    <div className="rounded-xl border border-[var(--border)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">会话占用一览</h3>
        {q.data && <span className="text-xs text-[var(--dim)]">占用超时 {q.data.timeoutMinutes} 分钟 · 离线或超时无操作自动释放回等待队列 · 演示会话不计入占用</span>}
        <button className={`${ghostCls} ml-auto !px-2 !py-1 text-xs`} disabled={q.isFetching} onClick={() => void q.refetch()}>刷新</button>
      </div>
      {allItems.length > 0 && (
        <input type="search" maxLength={80} aria-label="搜索会话占用" className={`${inputCls} mt-2`}
          placeholder="搜索访客 / 处理人 / 渠道 / 会话号（全量匹配）"
          value={occSearch} onChange={(e) => setOccSearch(e.target.value)} />
      )}
      {q.isLoading ? (
        <p className="mt-2 text-sm text-[var(--dim)]">正在加载占用情况…</p>
      ) : q.isError ? (
        <p className="mt-2 text-sm text-[var(--dim)]">占用情况加载失败，稍后重试。</p>
      ) : items.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">{occSearch.trim() && allItems.length > 0
          ? "没有符合搜索的会话占用，换个关键词试试。" : "当前没有进行中的会话占用。"}</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {items.map((it) => (
            <li key={it.conversationId} className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm">
              <Avatar name={it.visitorName} size={28} interactive={false} />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{it.visitorName}</span>
                <span className="text-[var(--dim)]"> · {t.channels[it.channel] ?? it.channel}</span>
              </span>
              <span className="flex items-center gap-1.5">
                <Avatar name={it.assignee} size={24} interactive={false} />
                <span className="font-medium">{it.assignee}</span>
                <Pill tone={it.occupantPresence === "offline" ? "gray" : it.occupantPresence === "busy" ? "amber" : "green"}>
                  {it.occupantPresence === "online" ? "在线" : it.occupantPresence === "busy" ? "忙碌" : "离线"}
                </Pill>
              </span>
              <span className="text-xs text-[var(--dim)] num">
                自 {it.handledSince ? fmtTime(it.handledSince, locale) : "—"} · 已处理 {it.handledMinutes} 分钟
                {it.idleMinutes != null && ` · ${it.idleMinutes} 分钟无操作`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* 网站嵌入（/embed.js 一行接入）：样式选择 + 实时预览 + 嵌入代码复制。
   预览按 embed.js 的量测参数等比缩小渲染（钮 56/胶囊 52、面板 380×600、
   圆角 18、距边默认 20），点预览悬浮按钮可展开/收起对话框示意；
   真实效果以客户站点加载 /embed.js 为准。 */
function embedSnippet(settings: Settings): string {
  const e = settings.embed;
  const color = e.color || settings.widgetColor;
  const attrs = [
    `src="${window.location.origin}/embed.js"`,
    `data-channel-id="${settings.channelId}"`,
    `data-style="${e.style}"`,
    `data-position="${e.position}"`,
    `data-color="${color}"`,
  ];
  if (e.style !== "circle") attrs.push(`data-label="${e.label}"`);
  if (e.offsetX !== 20) attrs.push(`data-offset-x="${e.offsetX}"`);
  if (e.offsetY !== 20) attrs.push(`data-offset-y="${e.offsetY}"`);
  // 主动邀请非默认才写进代码（默认 30 秒/默认文案由 embed.js 烘焙值生效）
  if (e.proactiveDelaySec !== 30) attrs.push(`data-proactive-delay="${e.proactiveDelaySec}"`);
  if (e.proactiveText !== "您好，有什么可以帮您？") {
    const esc = e.proactiveText.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    attrs.push(`data-proactive-text="${esc}"`);
  }
  return `<script ${attrs.join(" ")}></script>`;
}
function EmbedLauncherPreview({ embed, color, open, badge }: {
  embed: Settings["embed"]; color: string; open?: boolean; badge?: number;
}) {
  const icon = open
    ? <span aria-hidden className="text-lg leading-none">×</span>
    : <Icon name="chat" size={embed.style === "circle" ? 26 : 22} />;
  return (
    <span className="relative inline-flex">
      <span className={`flex items-center justify-center gap-2 text-white shadow-lg ${
        embed.style === "circle" ? "h-14 w-14 rounded-full"
        : embed.style === "pill" ? "h-[52px] rounded-full px-[22px] text-[15px] font-semibold"
        : "h-14 rounded-[18px] px-[18px] text-[15px] font-semibold"}`}
        style={{ background: color, color: onColor(color) }}>
        {icon}
        {embed.style !== "circle" && <span>{open ? "收起" : embed.label}</span>}
      </span>
      {badge != null && badge > 0 && !open && (
        <span aria-hidden className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-red-600 px-1 text-xs font-bold text-white">
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </span>
  );
}
function EmbedSettings({ form, setForm, toast, header }: {
  form: Settings; setForm: (s: Settings) => void; toast: (t: string) => void; header: ReactNode;
}) {
  const e = form.embed;
  const color = e.color || form.widgetColor;
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewProactiveDismissed, setPreviewProactiveDismissed] = useState(false);
  useEffect(() => { setPreviewProactiveDismissed(false); }, [e.proactiveDelaySec, e.proactiveText]);
  const [copied, setCopied] = useState(false);
  const snippet = embedSnippet(form);
  const patch = (p: Partial<Settings["embed"]>) => setForm({ ...form, embed: { ...e, ...p } });
  const styleOptions: { key: Settings["embed"]["style"]; label: string; hint: string }[] = [
    { key: "circle", label: "圆形按钮", hint: "56px 圆钮，仅图标" },
    { key: "pill", label: "胶囊按钮", hint: "图标 + 文案，长胶囊" },
    { key: "icon-text", label: "图标 + 文字", hint: "圆角方钮，图标 + 文案" },
  ];
  const side = e.position === "bottom-left" ? "left" : "right";
  return (
    <section id="settings-embed" aria-label="网站嵌入" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
      {header}
      <p className="text-sm leading-relaxed text-[var(--dim)]">
        把下面一行代码贴到客户网站任意页面（&lt;/body&gt; 前即可），页面右下角（或左下角）会出现悬浮客服按钮，
        点击展开悬浮对话框，访客直接聊天；有新消息时按钮显示未读角标，手机上展开为全屏。
        样式在这里选好保存后，客户站点刷新即生效，无需改代码；单站也可用 data-* 属性覆盖（见开发文档）。
      </p>
      <div className="relative">
        <pre className="scrollthin overflow-x-auto rounded-xl bg-[#101a2e] p-4 pr-20 text-[13px] leading-relaxed text-[#dbe7ff]">{snippet}</pre>
        <button aria-label="复制嵌入代码" className="absolute right-2 top-2 rounded-md bg-white/10 px-2.5 py-1.5 text-xs text-white"
          onClick={() => void copyText(snippet).then((ok) => {
            if (ok) { setCopied(true); setTimeout(() => setCopied(false), 1500); toast("嵌入代码已复制"); }
            else toast("复制失败，请长按手动复制");
          })}>
          {copied ? "已复制" : "复制代码"}
        </button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <Field label="悬浮按钮样式">
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="悬浮按钮样式">
              {styleOptions.map((o) => (
                <button key={o.key} type="button" role="radio" aria-checked={e.style === o.key}
                  aria-label={o.label}
                  className={`flex flex-col items-center gap-2 rounded-xl border px-2 py-3 text-sm ${
                    e.style === o.key
                      ? "border-[var(--accent)] bg-[var(--accent)]/8 font-semibold"
                      : "border-[var(--border)] hover:bg-[var(--surface2)]"}`}
                  onClick={() => patch({ style: o.key })}>
                  <EmbedLauncherPreview embed={{ ...e, style: o.key }} color={color} />
                  <span>{o.label}</span>
                  <span className="text-[11px] font-normal text-[var(--dim)]">{o.hint}</span>
                </button>
              ))}
            </div>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="位置">
              <select aria-label="悬浮按钮位置" className={inputCls} value={e.position}
                onChange={(ev) => patch({ position: ev.target.value as Settings["embed"]["position"] })}>
                <option value="bottom-right">右下角</option>
                <option value="bottom-left">左下角</option>
              </select>
            </Field>
            <Field label="按钮文案（胶囊/图标+文字）">
              <input aria-label="悬浮按钮文案" className={inputCls} maxLength={12} value={e.label}
                onChange={(ev) => patch({ label: ev.target.value })} placeholder="在线客服" />
            </Field>
            <Field label="主题色">
              <span className="flex items-center gap-2">
                <input aria-label="悬浮按钮主题色" type="color"
                  className="h-9 w-14 cursor-pointer rounded border border-[var(--border)]"
                  value={color} onChange={(ev) => patch({ color: ev.target.value })} />
                <code className="text-sm text-[var(--dim)]">{color}</code>
              </span>
            </Field>
            <Field label="主题色来源">
              <label className="flex items-center gap-2 pt-2 text-sm">
                <input type="checkbox" aria-label="跟随窗口主题色" checked={!e.color}
                  onChange={(ev) => patch({ color: ev.target.checked ? "" : form.widgetColor })} />
                跟随窗口主题色
              </label>
            </Field>
            <Field label="距左右边（px）">
              <input aria-label="悬浮按钮距左右边" type="number" min={0} max={80} className={inputCls}
                value={e.offsetX}
                onChange={(ev) => patch({ offsetX: Math.max(0, Math.min(80, Number(ev.target.value) || 0)) })} />
            </Field>
            <Field label="距底边（px）">
              <input aria-label="悬浮按钮距底边" type="number" min={0} max={80} className={inputCls}
                value={e.offsetY}
                onChange={(ev) => patch({ offsetY: Math.max(0, Math.min(80, Number(ev.target.value) || 0)) })} />
            </Field>
            <Field label="主动邀请延迟（秒，0=关闭）">
              <input aria-label="主动邀请延迟秒数" type="number" min={0} max={600} className={inputCls}
                value={e.proactiveDelaySec}
                onChange={(ev) => patch({ proactiveDelaySec: Math.max(0, Math.min(600, Math.round(Number(ev.target.value) || 0))) })} />
            </Field>
            <Field label="主动邀请文案（≤60 字）">
              <input aria-label="主动邀请文案" className={inputCls} maxLength={60} value={e.proactiveText}
                onChange={(ev) => patch({ proactiveText: ev.target.value })} placeholder="您好，有什么可以帮您？" />
            </Field>
          </div>
          <Field label="允许嵌入的站点域名白名单（一行一个，留空=任意站点）">
            <textarea aria-label="嵌入域名白名单" className={inputCls} rows={3}
              value={(e.allowedOrigins ?? []).join("\n")}
              onChange={(ev) => patch({
                allowedOrigins: ev.target.value.split(/\s+/).map((s) => s.trim()).filter(Boolean).slice(0, 20),
              })}
              placeholder={"https://www.example.com\nhttps://shop.example.com"} />
          </Field>
          <p className="text-xs leading-relaxed text-[var(--dim)]">
            填了白名单后，只有这些站点能把客服窗嵌进页面，其他站点框入会被浏览器拦截，
            防冒充客服；客户站点域名变更时记得同步更新。格式为完整 origin（协议+域名，不带路径）。
          </p>
          <p className="text-xs leading-relaxed text-[var(--dim)]">
            对话框宽 380px、高最高 600px、圆角 18px；屏幕宽 ≤640px 时展开全屏。
            渠道 ID 在「基础与聊天窗口」里改，改完重新复制代码。
            主动邀请：访客停留达到延迟且未打开过聊天、未关闭过气泡时弹一次气泡，
            点击打开聊天，关闭后本会话不再弹；延迟设 0 关闭。
          </p>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-medium text-[var(--dim)]">实时预览（点悬浮按钮展开/收起）</p>
          <div className="relative h-[340px] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface2)]"
            aria-label="悬浮客服预览">
            <div className="border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5">
              <p className="text-sm font-bold">客户网站</p>
              <p className="text-[11px] text-[var(--dim)]">首页 · 产品 · 关于我们</p>
            </div>
            <div className="space-y-2 p-4" aria-hidden>
              <div className="h-3 w-2/3 rounded bg-[var(--border)]" />
              <div className="h-3 w-1/2 rounded bg-[var(--border)]" />
              <div className="h-3 w-3/5 rounded bg-[var(--border)]" />
            </div>
            {previewOpen && (
              <div className="absolute flex w-[min(280px,calc(100%-24px))] flex-col overflow-hidden rounded-[18px] bg-white shadow-2xl"
                style={{
                  [side]: Math.min(e.offsetX, 24), bottom: Math.min(e.offsetY, 24) + 68,
                  height: 236,
                } as CSSProperties}>
                <div className="flex shrink-0 items-center gap-2 px-3.5 py-2.5 text-white" style={{ background: color, color: onColor(color) }}>
                  <img src={mascotMainImg} alt="" width={26} height={26} className="h-[26px] w-[26px] rounded-full object-cover" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold">{form.brandName}</span>
                    <span className="block text-[11px] opacity-85">{form.aiName}在线</span>
                  </span>
                  <button aria-label="收起预览对话框" className="rounded-full px-1.5 text-base leading-none hover:bg-white/20"
                    onClick={() => setPreviewOpen(false)}>×</button>
                </div>
                <div className="min-h-0 flex-1 space-y-2 overflow-hidden p-3">
                  <p className="max-w-[85%] rounded-2xl rounded-bl-md border border-gray-100 bg-white px-3 py-2 text-[13px] leading-relaxed text-[#1a2233] shadow-sm">
                    {form.welcome}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {form.quickButtons.slice(0, 3).map((q) => (
                      <span key={q} className="rounded-full border px-2.5 py-1 text-[11px]" style={{ borderColor: color, color: readableChip(color, false) }}>{q}</span>
                    ))}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2 border-t border-gray-100 p-2.5">
                  <span className="flex-1 rounded-lg border border-gray-200 px-3 py-2 text-[13px] text-gray-500">输入消息…</span>
                  <span className="rounded-lg px-3 py-2 text-[13px] font-medium text-white" style={{ background: color, color: onColor(color) }}>发送</span>
                </div>
              </div>
            )}
            {!previewOpen && e.proactiveDelaySec > 0 && !previewProactiveDismissed && (
              <div className="absolute max-w-[240px] rounded-[14px] border border-black/5 bg-white py-2.5 pl-3.5 pr-8 text-left shadow-xl"
                style={{ [side]: Math.min(e.offsetX, 24), bottom: Math.min(e.offsetY, 24) + 68 } as CSSProperties}
                aria-label="主动邀请气泡预览">
                <p className="text-[13px] font-semibold text-[#1a2233]">{form.brandName}</p>
                <p className="text-[13px] leading-relaxed text-slate-600">{e.proactiveText || "您好，有什么可以帮您？"}</p>
                <button type="button" aria-label="关闭主动邀请预览"
                  className="absolute right-1.5 top-1 px-1 text-base leading-none text-slate-400"
                  onClick={() => setPreviewProactiveDismissed(true)}>×</button>
              </div>
            )}
            <button type="button" aria-label={previewOpen ? "收起预览" : "展开预览"}
              aria-expanded={previewOpen}
              className="absolute"
              style={{ [side]: Math.min(e.offsetX, 24), bottom: Math.min(e.offsetY, 24) } as CSSProperties}
              onClick={() => setPreviewOpen(!previewOpen)}>
              <EmbedLauncherPreview embed={e} color={color} open={previewOpen} badge={2} />
            </button>
          </div>
          <p className="mt-1.5 text-xs text-[var(--dim)]">角标数字为未读示意；保存本组后客户站点刷新生效。</p>
        </div>
      </div>
    </section>
  );
}

function SettingsView({ settings, currentUser, toast, invalidate, onDirtyChange }: {
  settings: Settings; currentUser: CurrentUser; toast: (t: string) => void; invalidate: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { t: str } = useLocale();
  const [form, setForm] = useState<Settings>(settings);
  const [quickText, setQuickText] = useState(settings.quickButtons.join("，"));
  /* baseline = 服务端已保存的设置。各分组独立保存：保存某组时只把该组字段
     叠到 baseline 上提交，其他分组的未保存修改留在表单里、不被顺带保存；
     服务端设置刷新时，未改动的分组同步新值，有未保存修改的分组保留本地编辑。 */
  const [baseline, setBaseline] = useState<Settings>(settings);
  const baselineRef = useRef(baseline);
  baselineRef.current = baseline;
  const quickTextRef = useRef(quickText);
  quickTextRef.current = quickText;
  const parsedQuick = (text: string) => text.split(/[，,]/).map((s) => s.trim()).filter(Boolean).slice(0, 8);
  // 分组字段快照（JSON 比较判脏）：工具凭据只看「是否填了新值」，hasAuth 不是用户可编辑项
  const groupSnapshot = (s: Settings, group: SettingsGroupKey, quick: string, isForm = false): string => {
    switch (group) {
      case "basic": return JSON.stringify({
        brandName: s.brandName, aiName: s.aiName, channelId: s.channelId, widgetColor: s.widgetColor,
        welcome: s.welcome, offlineMessage: s.offlineMessage, aiMode: s.aiMode,
        welcomeByLocale: s.welcomeByLocale, offlineByLocale: s.offlineByLocale,
        translationEnabled: s.translationEnabled,
        translationWebhookUrl: s.translationWebhookUrl,
        translationWebhookToken: isForm && s.translationWebhookToken ? "•" : "",
        intentAutoTag: s.intentAutoTag,
        sensitiveMode: s.sensitiveMode,
        conversationRetentionDays: s.conversationRetentionDays,
        attachmentRetentionDays: s.attachmentRetentionDays,
        idleAutoCloseMinutes: s.idleAutoCloseMinutes,
        accountStatus: s.accountStatus, notifyVisit: s.notifyVisit, notifyMessage: s.notifyMessage,
        soundReminder: s.soundReminder,
        quickButtons: isForm ? parsedQuick(quick) : s.quickButtons,
      });
      case "embed": return JSON.stringify(s.embed);
      case "channels": return JSON.stringify({
        channels: s.channels,
        wechatKfEnabled: s.wechatKfEnabled, wechatKfCorpId: s.wechatKfCorpId,
        wechatKfOpenKfid: s.wechatKfOpenKfid,
        wechatKfSecret: isForm && s.wechatKfSecret ? "•" : "",
        wechatKfToken: isForm && s.wechatKfToken ? "•" : "",
        wechatKfEncodingAesKey: isForm && s.wechatKfEncodingAesKey ? "•" : "",
        pushCallbackEnabled: s.pushCallbackEnabled,
        pushCallbackUrl: s.pushCallbackUrl,
        pushCallbackToken: isForm && s.pushCallbackToken ? "•" : "",
        ocrEnabled: s.ocrEnabled, ocrWebhookUrl: s.ocrWebhookUrl,
        ocrWebhookToken: isForm && s.ocrWebhookToken ? "•" : "",
      });
      case "team": return JSON.stringify({
        agents: s.agents, seatLimit: s.seatLimit, assignStrategy: s.assignStrategy,
        queueEnabled: s.queueEnabled, returningCustomerFirst: s.returningCustomerFirst,
        occupancyTimeoutMinutes: s.occupancyTimeoutMinutes,
      });
      case "quickLogin": return JSON.stringify({
        wechatAppId: s.wechatAppId, wechatRedirectUri: s.wechatRedirectUri,
        wechatAppSecret: isForm && s.wechatAppSecret ? "•" : "",
        qqAppId: s.qqAppId, qqRedirectUri: s.qqRedirectUri,
        qqAppKey: isForm && s.qqAppKey ? "•" : "",
      });
      case "members": return JSON.stringify(s.memberLevelNames);
      case "workHours": return JSON.stringify(s.workHours);
      case "sla": return JSON.stringify(s.sla);
      case "tools": return JSON.stringify({ httpTools: s.httpTools.map((t) => ({ ...t, authValue: t.authValue ? "•" : "", hasAuth: undefined })), mcpServers: s.mcpServers.map((t) => ({ ...t, authValue: t.authValue ? "•" : "", hasAuth: undefined })) });
      default: return "";
    }
  };
  useEffect(() => {
    const prevBaseline = baselineRef.current;
    if (JSON.stringify(settings) === JSON.stringify(prevBaseline)) return;
    setForm((prev) => {
      const next = { ...prev };
      const clean = (g: SettingsGroupKey) =>
        groupSnapshot(prev, g, quickTextRef.current, true) === groupSnapshot(prevBaseline, g, "");
      if (clean("basic")) {
        next.brandName = settings.brandName; next.aiName = settings.aiName;
        next.channelId = settings.channelId; next.widgetColor = settings.widgetColor;
        next.welcome = settings.welcome; next.offlineMessage = settings.offlineMessage;
        next.welcomeByLocale = settings.welcomeByLocale;
        next.offlineByLocale = settings.offlineByLocale;
        next.translationEnabled = settings.translationEnabled;
        next.translationWebhookUrl = settings.translationWebhookUrl;
        next.hasTranslationWebhookToken = settings.hasTranslationWebhookToken;
        next.translationConfigured = settings.translationConfigured;
        next.translationWebhookToken = "";
        next.aiMode = settings.aiMode; next.intentAutoTag = settings.intentAutoTag;
        next.sensitiveMode = settings.sensitiveMode;
        next.conversationRetentionDays = settings.conversationRetentionDays;
        next.attachmentRetentionDays = settings.attachmentRetentionDays;
        next.idleAutoCloseMinutes = settings.idleAutoCloseMinutes;
        next.accountStatus = settings.accountStatus;
        next.notifyVisit = settings.notifyVisit; next.notifyMessage = settings.notifyMessage;
        next.soundReminder = settings.soundReminder;
      }
      next.quickLoginWechatEnabled = settings.quickLoginWechatEnabled;
      next.quickLoginQqEnabled = settings.quickLoginQqEnabled;
      if (clean("quickLogin")) {
        next.wechatAppId = settings.wechatAppId; next.wechatRedirectUri = settings.wechatRedirectUri;
        next.hasWechatSecret = settings.hasWechatSecret; next.wechatAppSecret = "";
        next.qqAppId = settings.qqAppId; next.qqRedirectUri = settings.qqRedirectUri;
        next.hasQqAppKey = settings.hasQqAppKey; next.qqAppKey = "";
      }
      if (clean("embed")) next.embed = settings.embed;
      if (clean("channels")) {
        next.channels = settings.channels;
        next.wechatKfEnabled = settings.wechatKfEnabled;
        next.wechatKfCorpId = settings.wechatKfCorpId;
        next.wechatKfOpenKfid = settings.wechatKfOpenKfid;
        next.hasWechatKfSecret = settings.hasWechatKfSecret; next.wechatKfSecret = "";
        next.hasWechatKfToken = settings.hasWechatKfToken; next.wechatKfToken = "";
        next.hasWechatKfEncodingAesKey = settings.hasWechatKfEncodingAesKey;
        next.wechatKfEncodingAesKey = "";
        next.pushCallbackEnabled = settings.pushCallbackEnabled;
        next.pushCallbackUrl = settings.pushCallbackUrl;
        next.hasPushCallbackToken = settings.hasPushCallbackToken;
        next.pushCallbackConfigured = settings.pushCallbackConfigured;
        next.pushCallbackToken = "";
        next.ocrEnabled = settings.ocrEnabled;
        next.ocrWebhookUrl = settings.ocrWebhookUrl;
        next.hasOcrWebhookToken = settings.hasOcrWebhookToken;
        next.ocrConfigured = settings.ocrConfigured;
        next.ocrWebhookToken = "";
      }
      if (clean("team")) {
        next.agents = settings.agents; next.seatLimit = settings.seatLimit;
        next.assignStrategy = settings.assignStrategy; next.queueEnabled = settings.queueEnabled;
        next.returningCustomerFirst = settings.returningCustomerFirst;
        next.occupancyTimeoutMinutes = settings.occupancyTimeoutMinutes;
      }
      if (clean("members")) next.memberLevelNames = settings.memberLevelNames;
      if (clean("workHours")) next.workHours = settings.workHours;
      if (clean("sla")) next.sla = settings.sla;
      if (clean("tools")) { next.httpTools = settings.httpTools; next.mcpServers = settings.mcpServers; }
      return next;
    });
    setQuickText((prev) =>
      JSON.stringify(parsedQuick(prev)) === JSON.stringify(prevBaseline.quickButtons)
        ? settings.quickButtons.join("，") : prev);
    setBaseline(settings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  const phrasesQ = useQuery({ queryKey: ["phrases"], queryFn: () => api.listPhrases({}) });
  // 坐席当前接待量：接待中（active）的真实对话按接待客服计数
  const seatConvsQ = useQuery({ queryKey: ["conversations"], queryFn: () => listConversationsSync({}) });
  /* v3.0.8：用服务端精确接待量 counts.activeLoads——此前只数
     200 条窗口，靠后接待中会话漏算、设置页误报未接满（工作台
     转接候选 v2.9.7 已改精确口径，设置页漏改）。 */
  const seatLoad = (name: string) => seatConvsQ.data?.counts?.activeLoads?.[name]
    ?? (seatConvsQ.data?.conversations ?? [])
      .filter((c) => !c.isDemo && c.status === "active" && c.assignee === name).length;
  const allPhrases = phrasesQ.data?.items ?? [];
  const [phraseScopeFilter, setPhraseScopeFilter] = useState<PhraseScopeFilter>("all");
  const [phraseQuery, setPhraseQuery] = useState("");
  const visiblePhrases = filterPhrases(allPhrases, phraseScopeFilter, phraseQuery);
  const [phraseImportText, setPhraseImportText] = useState("");
  const [phraseImportScope, setPhraseImportScope] = useState<PhraseScope>("personal");
  const [phraseForm, setPhraseForm] = useState<{ title: string; body: string; category: string; scope: PhraseScope }>({ title: "", body: "", category: "通用", scope: "team" });
  const [editingPhrase, setEditingPhrase] = useState<number | null>(null);

  const dirty: Record<SettingsGroupKey, boolean> = {
    basic: groupSnapshot(form, "basic", quickText, true) !== groupSnapshot(baseline, "basic", ""),
    embed: groupSnapshot(form, "embed", "") !== groupSnapshot(baseline, "embed", ""),
    channels: groupSnapshot(form, "channels", "") !== groupSnapshot(baseline, "channels", ""),
    team: groupSnapshot(form, "team", "") !== groupSnapshot(baseline, "team", ""),
    tools: groupSnapshot(form, "tools", "") !== groupSnapshot(baseline, "tools", ""),
    phrases: editingPhrase != null || Boolean(phraseForm.title.trim() || phraseForm.body.trim()),
    demo: false,
    security: false,
    accounts: false,
    quickLogin: groupSnapshot(form, "quickLogin", "", true) !== groupSnapshot(baseline, "quickLogin", ""),
    members: groupSnapshot(form, "members", "") !== groupSnapshot(baseline, "members", ""),
    sla: groupSnapshot(form, "sla", "") !== groupSnapshot(baseline, "sla", ""),
    skillGroups: false,
    macros: false,
    triggers: false,
    update: false,
    blocklist: false,
    licence: false,
    customerFields: false,
    workHours: groupSnapshot(form, "workHours", "") !== groupSnapshot(baseline, "workHours", ""),
  };
  const dirtyGroups = SETTINGS_GROUPS.filter((g) => dirty[g.key]);
  const anyDirty = dirtyGroups.length > 0;
  // 未保存提示：同步给 App（离开设置页时拦截确认）+ 浏览器刷新/关闭时原生提示
  useEffect(() => {
    onDirtyChange(anyDirty);
    return () => onDirtyChange(false);
  }, [anyDirty, onDirtyChange]);
  useEffect(() => {
    if (!anyDirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [anyDirty]);

  // 分组导航：点击滚动定位，滚动时高亮当前分组
  const [activeGroup, setActiveGroup] = useState<SettingsGroupKey>("basic");
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const key = entry.target.id.replace("settings-", "") as SettingsGroupKey;
          if (SETTINGS_GROUPS.some((g) => g.key === key)) setActiveGroup(key);
        }
      }
    }, { rootMargin: "-25% 0px -65% 0px" });
    for (const g of SETTINGS_GROUPS) {
      const el = document.getElementById(`settings-${g.key}`);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, []);
  const scrollToGroup = (key: SettingsGroupKey) => {
    setActiveGroup(key);
    document.getElementById(`settings-${key}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const saveGroup = useMutation({
    mutationFn: (group: SettingsGroupKey) => {
      // 只叠加本组字段到已保存设置上，其他分组的未保存修改不进本次保存
      const payload: Settings = { ...baseline };
      if (group === "basic") {
        payload.brandName = form.brandName; payload.aiName = form.aiName;
        payload.channelId = form.channelId; payload.widgetColor = form.widgetColor;
        payload.welcome = form.welcome; payload.offlineMessage = form.offlineMessage;
        payload.welcomeByLocale = form.welcomeByLocale;
        payload.offlineByLocale = form.offlineByLocale;
        payload.translationEnabled = form.translationEnabled;
        payload.translationWebhookUrl = form.translationWebhookUrl;
        payload.translationWebhookToken = form.translationWebhookToken;
        payload.aiMode = form.aiMode; payload.intentAutoTag = form.intentAutoTag;
        payload.sensitiveMode = form.sensitiveMode;
        payload.conversationRetentionDays = form.conversationRetentionDays;
        payload.attachmentRetentionDays = form.attachmentRetentionDays;
        payload.idleAutoCloseMinutes = form.idleAutoCloseMinutes;
        payload.quickButtons = parsedQuick(quickText);
        payload.accountStatus = form.accountStatus;
        payload.notifyVisit = form.notifyVisit; payload.notifyMessage = form.notifyMessage;
        payload.soundReminder = form.soundReminder;
      } else if (group === "quickLogin") {
        payload.wechatAppId = form.wechatAppId; payload.wechatRedirectUri = form.wechatRedirectUri;
        payload.wechatAppSecret = form.wechatAppSecret;
        payload.qqAppId = form.qqAppId; payload.qqRedirectUri = form.qqRedirectUri;
        payload.qqAppKey = form.qqAppKey;
      } else if (group === "embed") payload.embed = form.embed;
      else if (group === "channels") {
        payload.channels = form.channels;
        payload.wechatKfEnabled = form.wechatKfEnabled;
        payload.wechatKfCorpId = form.wechatKfCorpId;
        payload.wechatKfOpenKfid = form.wechatKfOpenKfid;
        payload.wechatKfSecret = form.wechatKfSecret;
        payload.wechatKfToken = form.wechatKfToken;
        payload.wechatKfEncodingAesKey = form.wechatKfEncodingAesKey;
        payload.pushCallbackEnabled = form.pushCallbackEnabled;
        payload.pushCallbackUrl = form.pushCallbackUrl;
        payload.pushCallbackToken = form.pushCallbackToken;
        payload.ocrEnabled = form.ocrEnabled;
        payload.ocrWebhookUrl = form.ocrWebhookUrl;
        payload.ocrWebhookToken = form.ocrWebhookToken;
      }
      else if (group === "team") {
        payload.agents = form.agents; payload.seatLimit = form.seatLimit;
        payload.assignStrategy = form.assignStrategy; payload.queueEnabled = form.queueEnabled;
        payload.returningCustomerFirst = form.returningCustomerFirst;
        payload.occupancyTimeoutMinutes = form.occupancyTimeoutMinutes;
      } else if (group === "members") payload.memberLevelNames = form.memberLevelNames;
      else if (group === "workHours") payload.workHours = form.workHours;
      else if (group === "sla") payload.sla = form.sla;
      else if (group === "tools") { payload.httpTools = form.httpTools; payload.mcpServers = form.mcpServers; }
      return api.saveSettings({ settings: payload });
    },
    onSuccess: (_r, group) => {
      toast(`「${SETTINGS_GROUPS.find((g) => g.key === group)?.label ?? ""}」已保存`);
      if (group === "basic") {
        // 翻译 token 已落库，表单清空明文（服务端回读只给 has 标记）
        setForm((prev) => ({
          ...prev,
          hasTranslationWebhookToken: prev.hasTranslationWebhookToken || Boolean(prev.translationWebhookToken),
          translationConfigured: Boolean(prev.translationWebhookUrl.trim()),
          translationWebhookToken: "",
        }));
      }
      if (group === "quickLogin") {
        // AppSecret / AppKey 已落库，表单清空明文（服务端回读只给 has 标记）
        setForm((prev) => ({
          ...prev,
          hasWechatSecret: prev.hasWechatSecret || Boolean(prev.wechatAppSecret), wechatAppSecret: "",
          hasQqAppKey: prev.hasQqAppKey || Boolean(prev.qqAppKey), qqAppKey: "",
        }));
      }
      if (group === "channels") {
        setForm((prev) => ({
          ...prev,
          hasWechatKfSecret: prev.hasWechatKfSecret || Boolean(prev.wechatKfSecret),
          wechatKfSecret: "",
          hasWechatKfToken: prev.hasWechatKfToken || Boolean(prev.wechatKfToken),
          wechatKfToken: "",
          hasWechatKfEncodingAesKey: prev.hasWechatKfEncodingAesKey
            || Boolean(prev.wechatKfEncodingAesKey),
          wechatKfEncodingAesKey: "",
          hasPushCallbackToken: prev.hasPushCallbackToken
            || Boolean(prev.pushCallbackToken),
          pushCallbackConfigured: prev.pushCallbackEnabled
            && Boolean(prev.pushCallbackUrl.trim()),
          pushCallbackToken: "",
          hasOcrWebhookToken: prev.hasOcrWebhookToken
            || Boolean(prev.ocrWebhookToken),
          ocrConfigured: prev.ocrEnabled && Boolean(prev.ocrWebhookUrl.trim()),
          ocrWebhookToken: "",
        }));
      }
      if (group === "tools") {
        // 凭据已落库，表单里清空明文（服务端回读只给 hasAuth），避免保存后仍显示未保存
        setForm((prev) => ({
          ...prev,
          httpTools: prev.httpTools.map((t) => ({ ...t, hasAuth: t.hasAuth || Boolean(t.authValue), authValue: "" })),
          mcpServers: prev.mcpServers.map((t) => ({ ...t, hasAuth: t.hasAuth || Boolean(t.authValue), authValue: "" })),
        }));
      }
      invalidate();
    },
    onError: (e) => {
      const msg = e instanceof Error && e.message ? e.message : "保存失败，请检查填写内容";
      toast(msg);
      // v2.7.4 修订号冲突：拉最新设置刷新基线，避免拿旧修订号反复保存失败
      if (msg.includes("已被其他管理员修改")) invalidate();
    },
  });
  const handleSaveGroup = (group: SettingsGroupKey) => {
    if (group === "basic") {
      if (!form.brandName.trim()) { toast("客服名称不能为空"); return; }
      if (!form.aiName.trim()) { toast("AI 客服名字不能为空"); return; }
      if (![form.conversationRetentionDays, form.attachmentRetentionDays]
        .every((d) => Number.isInteger(d) && d >= 0 && d <= 3650)) {
        toast("保留天数需为 0–3650 的整数（0=永久保留）"); return;
      }
      if (!Number.isInteger(form.idleAutoCloseMinutes)
        || form.idleAutoCloseMinutes < 0 || form.idleAutoCloseMinutes > 10080) {
        toast("闲置自动结束需为 0–10080 的整数分钟（0=关闭）"); return;
      }
      if (!/^#[0-9a-fA-F]{6}$/.test(form.widgetColor.trim())) {
        toast("窗口主题色不合法，请用取色器选择（如 #2563eb）"); return;
      }
      { const quick = parsedQuick(quickText);
        if (new Set(quick.map((q) => q.toLowerCase())).size !== quick.length) {
          toast("快捷按钮有重复，请删除重复项后再保存"); return;
        } }
      if (form.translationWebhookUrl.trim()
        && !form.translationWebhookUrl.trim().startsWith("https://")) {
        toast("翻译 Webhook 请填写公网 https 地址（或留空表示未配置，消息按原文显示）"); return;
      }
    }
    if (group === "quickLogin") {
      if (form.wechatRedirectUri.trim() && !form.wechatRedirectUri.trim().startsWith("https://")) {
        toast("微信授权回调 redirect_uri 请填写 https 地址"); return;
      }
      if (form.qqRedirectUri.trim() && !form.qqRedirectUri.trim().startsWith("https://")) {
        toast("QQ 回调地址请填写 https 地址"); return;
      }
    }
    if (group === "embed" && !form.embed.label.trim()) { toast("悬浮按钮文案不能为空"); return; }
    if (group === "embed" && form.embed.color && !/^#[0-9a-fA-F]{6}$/.test(form.embed.color)) {
      toast("悬浮按钮主题色不合法，请用取色器选择"); return;
    }
    if (group === "embed" && !(form.embed.proactiveDelaySec >= 0 && form.embed.proactiveDelaySec <= 600)) {
      toast("主动邀请延迟需为 0–600 秒（0=关闭）"); return;
    }
    if (group === "embed" && form.embed.proactiveText.length > 60) {
      toast("主动邀请文案最多 60 字"); return;
    }
        if (group === "channels" && form.channels.every((c) => !c.enabled)) { toast("至少启用一个接入渠道"); return; }
    if (group === "channels" && form.channels.some((c) => c.widgetColor.trim() && !/^#[0-9a-fA-F]{6}$/.test(c.widgetColor.trim()))) {
      toast("渠道窗口主题色不合法，请填写 #RRGGBB 颜色或留空跟随全局"); return;
    }
    if (group === "team" && (form.agents.length === 0 || form.agents.some((a) => !a.name.trim()))) {
      toast("至少保留一位客服，且姓名不能为空"); return;
    }
    if (group === "team") {
      const onlineSeats = form.agents.filter((a) => a.enabled && a.presence !== "offline").length;
      if (!form.licence.seatsUnlimited && onlineSeats > form.seatLimit) {
        toast(`坐席已满：当前在线 ${onlineSeats} 人，已超过坐席上限 ${form.seatLimit} 个，请先将不在岗的客服强制离线再上线`);
        return;
      }
      if (!(form.occupancyTimeoutMinutes >= 1 && form.occupancyTimeoutMinutes <= 120)) {
        toast("占用超时需为 1–120 分钟"); return;
      }
    }
    if (group === "workHours") {
      const exs = form.workHours.exceptions ?? [];
      if (exs.some((e) => !/^\d{4}-\d{2}-\d{2}$/.test(e.date))) {
        toast("节假日例外日期未填写完整，请选择日期或删除该条"); return;
      }
      if (new Set(exs.map((e) => e.date)).size !== exs.length) {
        toast("节假日例外同一天只能设置一条停业或调休，请删除重复项后再保存"); return;
      }
      if (exs.some((e) => e.type === "open" && e.start === e.end)) {
        toast("调休上班时段开始与结束时间不能相同（跨夜请填次日结束时间）"); return;
      }
    }
    if (group === "workHours" && form.workHours.enabled) {
      if (!form.workHours.timezone.trim()) { toast("请填写工作时间时区，如 Asia/Shanghai"); return; }
      if (form.workHours.days.some((d) => d.enabled && d.start === d.end)) {
        toast("工作时段开始与结束时间不能相同（跨夜班次请填次日结束时间，如 20:00–02:00）"); return;
      }
      if (!form.workHours.days.some((d) => d.enabled)) {
        toast("至少设置一个工作日，或关闭工作时间"); return;
      }
    }
    if (group === "members" && form.memberLevelNames.some((n) => !n.trim())) {
      toast("会员等级名称不能为空"); return;
    }
    if (group === "members"
      && new Set(form.memberLevelNames.map((n) => n.trim().toLowerCase())).size
        !== form.memberLevelNames.length) {
      toast("会员等级名称重复，请改名后再保存"); return;
    }
    if (group === "sla" && (["低", "普通", "高", "紧急"] as const).some((p) => {
      const cfg = form.sla[p];
      return !(cfg.firstResponseHours >= 0.1 && cfg.firstResponseHours <= 720
        && cfg.resolveHours >= 0.1 && cfg.resolveHours <= 2160);
    })) {
      toast("SLA 时限需为正数：首次响应 0.1–720 小时，解决 0.1–2160 小时"); return;
    }
    if (group === "sla" && (["低", "普通", "高", "紧急"] as const).some((p) =>
      form.sla[p].firstResponseHours > form.sla[p].resolveHours)) {
      toast("SLA 首次响应时限不能大于解决时限，请调整后再保存"); return;
    }
    if (group === "tools" && form.httpTools.some((t) => !t.name.trim() || (t.enabled && !t.url.startsWith("https://")))) {
      toast("AI 工具名称不能为空，启用的工具需填公网 https 地址"); return;
    }
    if (group === "tools" && form.mcpServers.some((t) => !t.name.trim() || (t.enabled && !t.url.startsWith("https://")))) {
      toast("MCP 服务器名称不能为空，启用的需填公网 https 地址（仅远程 HTTP MCP，不支持本地 stdio）"); return;
    }
    saveGroup.mutate(group);
  };
  const groupHeader = (group: SettingsGroupKey, title: string, withSave = true) => (
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="font-bold">{title}</h2>
      {dirty[group] && (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
          <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-amber-500" />{str.unsaved}
        </span>
      )}
      {withSave && (
        <button className={`${btnCls} ml-auto`} aria-label={`保存${title}分组`}
          disabled={!dirty[group] || saveGroup.isPending} onClick={() => handleSaveGroup(group)}>
          {saveGroup.isPending && saveGroup.variables === group ? "保存中…" : "保存本组"}
        </button>
      )}
    </div>
  );

  const savePhrase = useMutation({
    mutationFn: () => api.savePhrase({ id: editingPhrase ?? undefined, ...phraseForm }),
    onSuccess: () => {
      toast(editingPhrase ? "话术已保存" : phraseForm.scope === "personal" ? "个人话术已添加，仅你可见" : "团队话术已添加，全员可见");
      setPhraseScopeFilter(phraseForm.scope);
      setPhraseForm({ title: "", body: "", category: "通用", scope: "team" }); setEditingPhrase(null); invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "保存失败，请重试"),
  });
  const importPhrases = useMutation({
    /* v3.2.3：服务端单批上限 200 条不变，前端自动分批顺序提交，
       导出上限 2000 条的话术 CSV 可整份导回，不再解析封顶静默
       丢弃 200 条之后的话术；半途失败明示已落库条数，整份重试
       靠服务端标题+分类+内容去重跳过已导入（v3.6.7，同标题
       同内容不同分类是两条不互吞），不会重复建。 */
    mutationFn: async () => {
      const items = parsePhraseImport(phraseImportText);
      let added = 0, skipped = 0;
      for (let i = 0; i < items.length; i += 200) {
        try {
          const r = await api.importPhrases({
            scope: phraseImportScope, items: items.slice(i, i + 200),
          });
          added += r.added; skipped += r.skipped;
        } catch (e) {
          const msg = e instanceof Error && e.message ? e.message : "导入失败";
          throw new Error(added || skipped
            ? `已处理 ${added + skipped} 条后失败：${msg}。可整份重试，已导入的会自动跳过`
            : msg);
        }
      }
      return { added, skipped };
    },
    onSuccess: (r) => {
      toast(`话术导入完成：新增 ${r.added} 条${r.skipped ? `，重复跳过 ${r.skipped} 条` : ""}`);
      setPhraseImportText("");
      setPhraseScopeFilter(phraseImportScope);
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "导入失败，请重试"),
  });
  const exportPhrases = useMutation({
    mutationFn: () => api.exportPhrases({ scope: phraseScopeFilter }),
    onSuccess: (r) => {
      downloadCsvFile(r.filename, r.csv);
      toast(r.truncated
        ? `已导出 ${r.count} 条话术（已达 2000 条上限）`
        : `已导出 ${r.count} 条话术`);
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "导出失败，请重试"),
  });
  const delPhrase = useMutation({
    mutationFn: (id: number) => api.deletePhrase({ id }), onSuccess: invalidate,
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "删除失败，请重试"),
  });
  const demo = useMutation({ mutationFn: () => api.loadDemo({}), onSuccess: () => { toast("演示数据已载入"); invalidate(); } });
  const demoQ = useQuery({ queryKey: ["demoSummary"], queryFn: () => api.demoSummary({}) });
  const demoCounts = demoQ.data;
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);
  const [clearDemoResult, setClearDemoResult] = useState("");
  const clearDemo = useMutation({
    mutationFn: () => api.clearDemo({}),
    onSuccess: (r) => {
      /* v3.3.9：含转账/通话记录的演示对话保账保留，须明示
         未清完，不能报「已清除全部」误导正式上线前清理。 */
      const keptNote = r.skippedConversations > 0
        ? `另有 ${r.skippedConversations} 条演示对话含聊天转账/通话记录，已保留保账未清除。`
        : "";
      const text = r.total > 0
        ? `已清除演示数据：对话 ${r.conversations} 条、工单 ${r.tickets} 条、模板问答 ${r.knowledge} 条、模板话术 ${r.phrases} 条，真实数据未受影响。${keptNote}`
        : keptNote || "当前没有演示数据，无需清除。";
      setClearDemoResult(text);
      toast(text);
      setConfirmClearDemo(false);
      invalidate();
    },
    onError: () => { setClearDemoResult("清除失败，请重试。"); toast("清除失败，请重试"); },
  });
  return (
    <div className="mx-auto max-w-5xl px-4 pb-12 pt-safe">
      <div className="flex items-start gap-4 pt-5">
        <div className="min-w-0 flex-1">
        <h1 className="text-xl font-bold">{str.navSettings}</h1>
        <p className="mt-1 text-sm text-[var(--dim)]">{str.settingsSubtitle}</p>
        {anyDirty && (
          <p role="status" className="mt-2 text-sm font-medium text-amber-700 dark:text-amber-300">
            有 {dirtyGroups.length} 个分组未保存：{dirtyGroups.map((g) => g.label).join("、")}。点各分组的「保存本组」保存，离开本页会先提醒。
          </p>
        )}
        </div>
        <img src={settingsPhotoImg} alt="客服用手机回复客户消息" className="hidden h-24 w-32 shrink-0 rounded-2xl object-cover sm:block" loading="lazy" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[190px_minmax(0,1fr)] lg:items-start">
        {/* 分组导航：桌面左侧竖排吸顶，手机顶部横滑吸顶；未保存分组带黄点 */}
        <nav aria-label={str.settingsNavAria}
          className="scrollx-hide sticky top-0 z-30 -mx-4 flex gap-1.5 overflow-x-auto bg-[var(--bg)] px-4 py-2 lg:top-5 lg:mx-0 lg:flex-col lg:overflow-visible lg:bg-transparent lg:p-0">
          {SETTINGS_GROUPS.map((g) => (
            <button key={g.key} aria-current={activeGroup === g.key} onClick={() => scrollToGroup(g.key)}
              className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm lg:w-full ${
                activeGroup === g.key
                  ? "bg-[var(--accent-bg)] font-semibold text-[var(--on-accent)]"
                  : "bg-[var(--surface)] text-[var(--dim)] lg:bg-transparent lg:hover:bg-[var(--surface2)]"}`}>
              <span className="flex-1">{g.label}</span>
              {dirty[g.key] && <span role="img" aria-label={str.unsaved} title={str.unsaved} className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />}
            </button>
          ))}
        </nav>

        <div className="min-w-0 space-y-4">
      <section id="settings-basic" aria-label="基础与聊天窗口" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("basic", "基础与聊天窗口")}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="客服名称（窗口标题）"><input {...FIELDS.saveSettings.settings.brandName} aria-label="客服名称" className={inputCls} value={form.brandName} onChange={(e) => setForm({ ...form, brandName: e.target.value })} /></Field>
          <Field label="AI 客服名字"><input {...FIELDS.saveSettings.settings.aiName} aria-label="AI 客服名字" className={inputCls} value={form.aiName} onChange={(e) => setForm({ ...form, aiName: e.target.value })} /></Field>
          <Field label="渠道 ID（接入代码 data-channel-id）"><input {...FIELDS.saveSettings.settings.channelId} aria-label="渠道 ID" className={inputCls} value={form.channelId} onChange={(e) => setForm({ ...form, channelId: e.target.value })} /></Field>
          <Field label="窗口主题色">
            <span className="flex items-center gap-2">
              <input aria-label="窗口主题色" type="color" className="h-9 w-14 cursor-pointer rounded border border-[var(--border)]" value={form.widgetColor} onChange={(e) => setForm({ ...form, widgetColor: e.target.value })} />
              <code className="text-sm text-[var(--dim)]">{form.widgetColor}</code>
            </span>
          </Field>
        </div>
        <Field label="欢迎语（简体中文/默认）"><textarea {...FIELDS.saveSettings.settings.welcome} aria-label="欢迎语" className={`${inputCls} resize-none`} rows={2} value={form.welcome} onChange={(e) => setForm({ ...form, welcome: e.target.value })} /></Field>
        <LocalizedTextEditor label="欢迎语按语言" value={form.welcomeByLocale}
          onChange={(next) => setForm({ ...form, welcomeByLocale: next })} />
        <Field label="离线提示（简体中文/默认）"><textarea {...FIELDS.saveSettings.settings.offlineMessage} aria-label="离线提示" className={`${inputCls} resize-none`} rows={2} value={form.offlineMessage} onChange={(e) => setForm({ ...form, offlineMessage: e.target.value })} /></Field>
        <LocalizedTextEditor label="离线提示按语言" value={form.offlineByLocale}
          onChange={(next) => setForm({ ...form, offlineByLocale: next })} />
        <div className="space-y-2 rounded-xl bg-[var(--surface2)] px-3 py-2.5">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={form.translationEnabled} aria-label="双向翻译开关"
              onChange={(e) => setForm({ ...form, translationEnabled: e.target.checked })} />
            双向翻译（消息互译）
          </label>
          <p role="status" className="text-xs leading-relaxed text-[var(--dim)]">
            {!form.translationEnabled
              ? "当前未开启：访客窗与工作台消息按原文显示，翻译入口明示未开启。"
              : form.translationWebhookUrl.trim()
                ? "已开启且已配置翻译 Webhook：消息下点「翻译」真实互译，失败如实提示并显示原文。"
                : "已开启但未配置翻译 Webhook：消息按原文显示，翻译入口明示未配置，不编造译文。"}
          </p>
          <Field label="翻译 Webhook 地址（公网 https，自备服务）">
            <input aria-label="翻译 Webhook 地址" className={inputCls} value={form.translationWebhookUrl}
              placeholder="https://your-service.example.com/translate"
              onChange={(e) => setForm({ ...form, translationWebhookUrl: e.target.value })} />
          </Field>
          <Field label={`翻译 Webhook Token（选填，Bearer）${form.hasTranslationWebhookToken ? "，已保存，留空不改" : ""}`}>
            <input aria-label="翻译 Webhook Token" type="password" className={inputCls}
              value={form.translationWebhookToken} autoComplete="off"
              placeholder={form.hasTranslationWebhookToken ? "已保存（留空不改）" : "选填"}
              onChange={(e) => setForm({ ...form, translationWebhookToken: e.target.value })} />
          </Field>
          <p className="text-xs leading-relaxed text-[var(--dim)]">
            接口约定：POST JSON {"{text, sourceLocale, targetLocale}"}，返回 JSON {"{translatedText}"}；
            地址须公网 https，token 加密存服务端、不下发前端。访客翻译与发起通话按低频敏感动作限流（默认每 IP 30 次/分钟，与建会话同桶），防刷翻译服务与响铃弹窗；客服翻译/发起通话不受影响。
          </p>
        </div>
        <Field label="快捷按钮（逗号分隔，最多 8 个）"><input aria-label="快捷按钮" className={inputCls} value={quickText} onChange={(e) => setQuickText(e.target.value)} /></Field>
        <Field label="AI 接待方式">
          <select aria-label="AI 接待方式" className={inputCls} value={form.aiMode} onChange={(e) => setForm({ ...form, aiMode: e.target.value as Settings["aiMode"] })}>
            <option value="always">始终接待（答不了转人工）</option>
            <option value="offline">仅客服离线时接待</option>
            <option value="off">关闭 AI，全部转人工</option>
          </select>
          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
            访客投诉或明确要求人工（含英文/繁体/日文等说法）会先给知识答案（如有）再转人工队列，不会只回政策就停在 AI 接待；普通咨询仍由 AI 按知识库回答。
          </p>
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.intentAutoTag} aria-label="访客意图自动打标"
            onChange={(e) => setForm({ ...form, intentAutoTag: e.target.checked })} />
          访客意图自动打标（访客消息命中退款/物流/发票等关键词时，会话自动加「意图:退款」等标签，可在列表按标签筛选）
        </label>
        <Field label="敏感词处理模式">
          <select aria-label="敏感词处理模式" className={inputCls} value={form.sensitiveMode}
            onChange={(e) => setForm({ ...form, sensitiveMode: e.target.value as Settings["sensitiveMode"] })}>
            <option value="confirm">提醒确认（访客命中标红、客服命中弹确认可坚持发送）</option>
            <option value="mask">打码发送（命中词替换为 *** 后发送，不再弹确认，命中仍记日志）</option>
          </select>
        </Field>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <Field label="对话保持期（天）">
              <input aria-label="对话保持期天数" type="number" min={0} max={3650} className={inputCls}
                value={form.conversationRetentionDays}
                onChange={(e) => setForm({ ...form, conversationRetentionDays: Math.max(0, Math.min(3650, Math.floor(Number(e.target.value) || 0))) })} />
            </Field>
          </div>
          <div className="w-44">
            <Field label="附件保留期（天）">
              <input aria-label="附件保留期天数" type="number" min={0} max={3650} className={inputCls}
                value={form.attachmentRetentionDays}
                onChange={(e) => setForm({ ...form, attachmentRetentionDays: Math.max(0, Math.min(3650, Math.floor(Number(e.target.value) || 0))) })} />
            </Field>
          </div>
          <div className="w-44">
            <Field label="闲置自动结束（分钟）">
              <input aria-label="闲置自动结束分钟数" type="number" min={0} max={10080} className={inputCls}
                value={form.idleAutoCloseMinutes}
                onChange={(e) => setForm({ ...form, idleAutoCloseMinutes: Math.max(0, Math.min(10080, Math.floor(Number(e.target.value) || 0))) })} />
            </Field>
          </div>
          <button type="button" className={ghostCls}
            onClick={() => {
              void api.cleanupExpiredData({})
                .then((r) => toast(`清理完成：附件 ${r.attachmentsRemoved} 个、对话 ${r.conversationsRemoved} 条${r.conversationsSkipped ? `，含转账/通话跳过 ${r.conversationsSkipped} 条` : ""}`))
                .catch((e) => toast(e instanceof Error && e.message ? e.message : "清理失败"));
            }}>
            立即按保留策略清理
          </button>
        </div>
        <p className="text-xs leading-relaxed text-[var(--dim)]">
          0=永久保留（默认）。对话保持期只清理已结束且超期未更新的对话（含聊天转账或通话记录的跳过保账，关联工单保留）；
          附件保留期清理聊天图片与聊天文件（v4.1.8 文件消息同口径），消息留占位，头像与知识库图片不受影响。保存后每小时自动清理，也可点上方按钮立即执行（按已保存的设置）。
          闲置自动结束 0=关闭（默认）：填分钟数后，客服/AI 已回复且超过该时长无新消息的会话自动结束并释放接待容量（访客最后留言未回复、已暂停的会话不自动结束），访客再发消息可重新开启。
        </p>
        <Field label="账号状态（工作台顶部状态条）">
          <select aria-label="账号状态" className={inputCls} value={form.accountStatus}
            onChange={(e) => setForm({ ...form, accountStatus: e.target.value as Settings["accountStatus"] })}>
            <option value="trial">体验中</option>
            <option value="expiring">即将到期</option>
            <option value="expired">已到期</option>
            <option value="seatsFull">坐席已满</option>
          </select>
        </Field>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.notifyVisit} aria-label="来访提醒"
              onChange={(e) => setForm({ ...form, notifyVisit: e.target.checked })} />
            来访提醒（访客来访时工作台顶部提醒）
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.notifyMessage} aria-label="发消息提醒"
              onChange={(e) => setForm({ ...form, notifyMessage: e.target.checked })} />
            发消息提醒（访客发新消息时工作台顶部提醒）
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.soundReminder} aria-label="声音提醒"
              onChange={(e) => setForm({ ...form, soundReminder: e.target.checked })} />
            声音提醒（新访客或新消息时响一声）
          </label>
          <button type="button" className={ghostCls} onClick={() => playReminderSound()}>试听提示音</button>
        </div>
        <p className="text-xs leading-relaxed text-[var(--dim)]">
          提醒为应用内横幅加提示音，不含真实推送通知（真实推送当前未提供）。
          每位客服可在工作台会话列表上方单独开「免打扰」（1 小时/到明天 9 点），只静音本人提醒，不影响在线状态与自动分配。
          浏览器自动播放限制：需先在页面上点过一次，提示音才能出声。
        </p>
      </section>

      <EmbedSettings form={form} setForm={setForm} toast={toast}
        header={groupHeader("embed", "网站嵌入（一行代码）")} />

      <section id="settings-security" aria-label="个人账号与安全" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("security", "个人 · 账号与安全", false)}
        <AccountSecurity settings={settings} currentUser={currentUser} toast={toast} invalidate={invalidate} />
      </section>

      <section id="settings-channels" aria-label="接入渠道" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("channels", "接入渠道")}
        <p className="text-xs leading-relaxed text-[var(--dim)]">
          每渠道可单独设窗口标题/主题色、欢迎语/离线提示、AI 模式与分配技能组；留空或「跟随全局」时用基础设置里的全局值。停用某渠道后该渠道不能再新建会话（服务端拦截，旧嵌入页与直调接口同样拒绝），已开始的会话可继续聊完；至少保留一个渠道启用。渠道分配技能组、AI 接待模式与嵌入域名白名单是内部配置，不下发访客公开配置；访客读自己的对话也不下发优先级、指定技能组、客服未读数、暂停/接待时刻等内部字段。
        </p>
        <div className="space-y-2">
          {form.channels.map((c, i) => {
            const patchChannel = (patch: Partial<Settings["channels"][number]>) =>
              setForm({ ...form, channels: form.channels.map((x, j) => j === i ? { ...x, ...patch } : x) });
            return (
              <div key={c.name} className={`space-y-2 rounded-xl border border-[var(--border)] p-3 ${c.enabled ? "" : "opacity-60"}`}>
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={c.enabled} aria-label={`启用${c.name}渠道`}
                    onChange={(e) => patchChannel({ enabled: e.target.checked })} />
                  {c.name}
                </label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <Field label="窗口标题（空=品牌名）">
                    <input aria-label={`${c.name}窗口标题`} className={inputCls} value={c.windowTitle}
                      onChange={(e) => patchChannel({ windowTitle: e.target.value })} />
                  </Field>
                  <Field label="窗口主题色（空=全局）">
                    <input aria-label={`${c.name}窗口主题色`} className={inputCls} value={c.widgetColor}
                      placeholder="#2563eb"
                      onChange={(e) => patchChannel({ widgetColor: e.target.value })} />
                  </Field>
                  <Field label="AI 模式">
                    <select aria-label={`${c.name}AI模式`} className={inputCls} value={c.aiMode}
                      onChange={(e) => patchChannel({ aiMode: e.target.value as Settings["channels"][number]["aiMode"] })}>
                      <option value="inherit">跟随全局</option>
                      <option value="always">始终 AI 先接待</option>
                      <option value="offline">客服在线转人工</option>
                      <option value="off">关闭 AI（全人工）</option>
                    </select>
                  </Field>
                  <Field label="分配技能组（须已建组，空=不指定）">
                    <input aria-label={`${c.name}分配技能组`} className={inputCls} value={c.assignGroup}
                      placeholder="如 售后组"
                      onChange={(e) => patchChannel({ assignGroup: e.target.value })} />
                  </Field>
                  <Field label="欢迎语（空=全局）">
                    <input aria-label={`${c.name}欢迎语`} className={inputCls} value={c.welcome}
                      onChange={(e) => patchChannel({ welcome: e.target.value })} />
                  </Field>
                  <Field label="离线提示（空=全局）">
                    <input aria-label={`${c.name}离线提示`} className={inputCls} value={c.offlineMessage}
                      onChange={(e) => patchChannel({ offlineMessage: e.target.value })} />
                  </Field>
                </div>
              </div>
            );
          })}
        </div>
        <div className="space-y-2 rounded-xl border border-[var(--border)] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold">微信客服渠道（企业微信）</h3>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              form.wechatKfEnabled && form.wechatKfCorpId && form.wechatKfOpenKfid
                && (form.hasWechatKfSecret || form.wechatKfSecret)
                && (form.hasWechatKfToken || form.wechatKfToken)
                && (form.hasWechatKfEncodingAesKey || form.wechatKfEncodingAesKey)
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "bg-gray-500/15 text-gray-500"}`}>
              {form.wechatKfEnabled && form.wechatKfCorpId && form.wechatKfOpenKfid
                && (form.hasWechatKfSecret || form.wechatKfSecret)
                && (form.hasWechatKfToken || form.wechatKfToken)
                && (form.hasWechatKfEncodingAesKey || form.wechatKfEncodingAesKey)
                ? "凭据已填齐（未验证连通）" : "未配置"}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--dim)]">
            接口先行：需企业微信资质，在企业微信后台开通微信客服后填齐下方凭据，
            并把回调地址设为 {`${window.location.origin}/wechat-kf/callback`} 完成验证。
            未配置时不会收发微信客服消息，不假装接通；消息与工作台会话打通为后续增量。
            密钥加密存服务端、回读不显示，留空表示不改已存值。
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.wechatKfEnabled} aria-label="启用微信客服渠道"
              onChange={(e) => setForm({ ...form, wechatKfEnabled: e.target.checked })} />
            启用微信客服渠道
          </label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Field label="企业ID（CorpID）">
              <input aria-label="微信客服企业ID" className={inputCls} value={form.wechatKfCorpId}
                onChange={(e) => setForm({ ...form, wechatKfCorpId: e.target.value })} />
            </Field>
            <Field label="客服账号ID（open_kfid）">
              <input aria-label="微信客服账号ID" className={inputCls} value={form.wechatKfOpenKfid}
                onChange={(e) => setForm({ ...form, wechatKfOpenKfid: e.target.value })} />
            </Field>
            <Field label={`微信客服 Secret${form.hasWechatKfSecret ? "（已保存）" : ""}`}>
              <input aria-label="微信客服Secret" type="password" className={inputCls} value={form.wechatKfSecret}
                placeholder={form.hasWechatKfSecret ? "已保存，留空不改" : ""}
                onChange={(e) => setForm({ ...form, wechatKfSecret: e.target.value })} />
            </Field>
            <Field label={`回调 Token${form.hasWechatKfToken ? "（已保存）" : ""}`}>
              <input aria-label="微信客服回调Token" type="password" className={inputCls} value={form.wechatKfToken}
                placeholder={form.hasWechatKfToken ? "已保存，留空不改" : ""}
                onChange={(e) => setForm({ ...form, wechatKfToken: e.target.value })} />
            </Field>
            <Field label={`回调 EncodingAESKey${form.hasWechatKfEncodingAesKey ? "（已保存）" : ""}`}>
              <input aria-label="微信客服EncodingAESKey" type="password" className={inputCls} value={form.wechatKfEncodingAesKey}
                placeholder={form.hasWechatKfEncodingAesKey ? "已保存，留空不改" : ""}
                onChange={(e) => setForm({ ...form, wechatKfEncodingAesKey: e.target.value })} />
            </Field>
          </div>
          <button type="button" className={ghostCls}
            onClick={() => {
              void api.testWechatKfConnection({})
                .then((r) => toast(r.message))
                .catch((e) => toast(e instanceof Error && e.message ? e.message : "测试连接失败"));
            }}>
            测试连接（真实换取 access_token）
          </button>
        </div>
        <div className="space-y-2 rounded-xl border border-[var(--border)] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold">APP 离线推送回调</h3>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              form.pushCallbackEnabled && form.pushCallbackUrl.trim()
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "bg-gray-500/15 text-gray-500"}`}>
              {!form.pushCallbackEnabled ? "未启用"
                : form.pushCallbackUrl.trim() ? "已配置（连通性以测试为准）" : "未配置"}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--dim)]">
            接口先行：本系统不直连 APNs/FCM/厂商推送、未发布原生 SDK 包。APP 按接入文档
            （仓库 docs/APP-SDK与离线推送.md）用访客接口接入；启用并填写你自备推送服务的
            回调地址后，客服/AI 新消息会发一条 HMAC 签名回调，由你的推送服务转发到各
            推送通道。未启用/未填地址时不发送回调。Token 加密存服务端、回读不显示，
            留空表示不改已存值。
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.pushCallbackEnabled} aria-label="启用离线推送回调"
              onChange={(e) => setForm({ ...form, pushCallbackEnabled: e.target.checked })} />
            启用离线推送回调
          </label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Field label="回调地址（公网 https）">
              <input aria-label="离线推送回调地址" className={inputCls} value={form.pushCallbackUrl}
                placeholder="https://push.example.com/juzhong-callback"
                onChange={(e) => setForm({ ...form, pushCallbackUrl: e.target.value })} />
            </Field>
            <Field label={`回调签名 Token${form.hasPushCallbackToken ? "（已保存）" : ""}`}>
              <input aria-label="离线推送回调Token" type="password" className={inputCls}
                value={form.pushCallbackToken}
                placeholder={form.hasPushCallbackToken ? "已保存，留空不改" : "建议填写，用于验签"}
                onChange={(e) => setForm({ ...form, pushCallbackToken: e.target.value })} />
            </Field>
          </div>
          <button type="button" className={ghostCls}
            onClick={() => {
              void api.testPushCallback({})
                .then((r) => toast(r.message))
                .catch((e) => toast(e instanceof Error && e.message ? e.message : "测试回调失败"));
            }}>
            测试回调（真实发送一条 push_test）
          </button>
        </div>
        <div className="space-y-2 rounded-xl border border-[var(--border)] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold">图片文字提取（OCR）</h3>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              form.ocrEnabled && form.ocrWebhookUrl.trim()
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "bg-gray-500/15 text-gray-500"}`}>
              {!form.ocrEnabled ? "未启用"
                : form.ocrWebhookUrl.trim() ? "已配置（连通性以提取结果为准）" : "未配置"}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--dim)]">
            规则先行：本系统无内置 OCR 引擎。启用并填写你自备 OCR 服务的 Webhook 地址后，
            访客发的图片会发往该服务提取文字（POST imageBase64，回 {"{text}"}），提取文字
            显示在工作台图片下方，并参与全文搜索与手机号/邮箱/订单号自动识别。未启用/
            未填地址时不提取、图片照常收发；已成功提取的文字不会因停用、未配置或
            重新提取失败被清掉，只有成功重新提取才覆盖。访客发真实图片按低频敏感动作限流（默认每 IP 30 次/分钟，与建会话同桶），防刷磁盘与 OCR 成本；表情与客服发图不受影响。Token 加密存服务端、回读不显示，留空不改。
          </p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.ocrEnabled} aria-label="启用图片文字提取"
              onChange={(e) => setForm({ ...form, ocrEnabled: e.target.checked })} />
            启用图片文字提取
          </label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Field label="OCR Webhook 地址（公网 https）">
              <input aria-label="OCR Webhook地址" className={inputCls} value={form.ocrWebhookUrl}
                placeholder="https://ocr.example.com/extract"
                onChange={(e) => setForm({ ...form, ocrWebhookUrl: e.target.value })} />
            </Field>
            <Field label={`OCR Token${form.hasOcrWebhookToken ? "（已保存）" : ""}`}>
              <input aria-label="OCR Token" type="password" className={inputCls}
                value={form.ocrWebhookToken}
                placeholder={form.hasOcrWebhookToken ? "已保存，留空不改" : ""}
                onChange={(e) => setForm({ ...form, ocrWebhookToken: e.target.value })} />
            </Field>
          </div>
        </div>
      </section>

      <section id="settings-team" aria-label="团队成员与坐席" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("team", "团队成员与坐席")}
        {(() => {
          const onlineSeats = form.agents.filter((a) => a.enabled && a.presence !== "offline").length;
          const seatsFull = !form.licence.seatsUnlimited && onlineSeats >= form.seatLimit;
          return (
            <div className="space-y-2">
              <p className="text-sm">
                坐席已用 <span className="font-bold num">{form.licence.seatsUnlimited
                  ? `${onlineSeats} 人（不限）` : `${onlineSeats}/${form.seatLimit}`}</span>
                <span className="text-[var(--dim)]">（坐席是同一时间能在线接待的人数，账号可开很多个不受限；切到离线就不占坐席）</span>
              </p>
              {seatsFull && (
                <p role="alert" className="rounded-xl bg-purple-500/10 px-3 py-2 text-sm font-medium text-purple-700 dark:text-purple-300">
                  坐席已满：新客服能登录工作台但连不上对话。可将不在岗的客服「强制离线」腾出坐席，或升级授权档位增加坐席。
                </p>
              )}
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-36">
                  <Field label="坐席上限（授权决定）">
                    <input aria-label="坐席上限" type="text" readOnly className={`${inputCls} opacity-70`}
                      value={form.licence.seatsUnlimited ? "不限" : form.seatLimit} />
                  </Field>
                </div>
                <div className="w-44">
                  <Field label="占用超时（分钟）">
                    <input aria-label="占用超时分钟数" type="number" min={1} max={120} className={inputCls} value={form.occupancyTimeoutMinutes}
                      onChange={(e) => setForm({ ...form, occupancyTimeoutMinutes: Math.max(1, Math.min(120, Number(e.target.value) || 10)) })} />
                  </Field>
                </div>
                <p className="pb-2 text-xs text-[var(--dim)]">接待客服离线或超过此时长无操作，占用自动释放、会话回等待队列；自动分配与即时指派也不再派新对话给超时无操作的客服（待接手转接仍可指定，待其回来接手）。</p>
                <div className="w-52">
                  <Field label="分配策略">
                    <select aria-label="分配策略" className={inputCls} value={form.assignStrategy}
                      onChange={(e) => setForm({ ...form, assignStrategy: e.target.value as Settings["assignStrategy"] })}>
                      <option value="round_robin">轮流分配（按最大接待数比例摊）</option>
                      <option value="priority">优先分配（按名单顺序派）</option>
                    </select>
                  </Field>
                </div>
                <label className="flex items-center gap-2 pb-2 text-sm">
                  <input type="checkbox" checked={form.queueEnabled} aria-label="排队开关"
                    onChange={(e) => setForm({ ...form, queueEnabled: e.target.checked })} />
                  排队（接满不再派单，多余客户排队等待）
                </label>
                <label className="flex items-center gap-2 pb-2 text-sm">
                  <input type="checkbox" checked={form.returningCustomerFirst} aria-label="回头客分配开关"
                    onChange={(e) => setForm({ ...form, returningCustomerFirst: e.target.checked })} />
                  回头客优先派给上次客服
                </label>
                {/* v3.7.5：回头客判定口径明示——认会员标识/联系方式，
                    同名不同会员不算、演示会话不算上次接待。 */}
                <p className="pb-2 text-xs text-[var(--dim)]">同一客户认会员标识或联系方式（换访客名也算回头客）；同名但会员标识/联系方式不同不算，演示会话不算上次接待。上次客服不在线或已接满时照常按分配策略派单。</p>
              </div>
            </div>
          );
        })()}
        {form.agents.map((a, i) => {
          const load = seatLoad(a.name);
          const patch = (patchAgent: Partial<Settings["agents"][number]>) =>
            setForm({ ...form, agents: form.agents.map((x, j) => j === i ? { ...x, ...patchAgent } : x) });
          return (
          <div key={i} className={`space-y-2 rounded-xl border border-[var(--border)] p-3 ${a.enabled ? "" : "opacity-60"}`}>
            <div className="flex flex-wrap items-center gap-2">
              <Avatar name={a.name} size={34} />
              <span className="font-semibold">{a.name}</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                !a.enabled ? "bg-gray-500/15 text-gray-500"
                : a.presence === "online" ? "bg-green-500/15 text-green-700 dark:text-green-300"
                : a.presence === "busy" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "bg-gray-500/15 text-gray-500"}`}>
                {!a.enabled ? "已停用" : a.presence === "online" ? "在线" : a.presence === "busy" ? "忙碌" : "离线"}
              </span>
              <span className="text-xs text-[var(--dim)] num">当前接待 {load}/{a.capacity}</span>
              <span className="ml-auto flex flex-wrap gap-2">
                {a.enabled && a.presence !== "offline" && (
                  <button className={ghostCls} aria-label={`强制离线${a.name}`}
                    onClick={() => { patch({ presence: "offline", online: false }); toast(`已将 ${a.name} 强制离线，点「保存本组」生效`); }}>
                    强制离线
                  </button>
                )}
                <button className={ghostCls} aria-label={`${a.enabled ? "停用" : "启用"}坐席${a.name}`}
                  onClick={() => patch({ enabled: !a.enabled, online: !a.enabled && a.presence !== "offline" })}>
                  {a.enabled ? "停用坐席" : "启用坐席"}
                </button>
                <button className={ghostCls} disabled={form.agents.length <= 1}
                  onClick={() => { if (form.agents.length <= 1) { toast("至少保留一位客服"); return; } setForm({ ...form, agents: form.agents.filter((_, j) => j !== i) }); }}>移除</button>
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <Field label="姓名"><input aria-label={`客服${i + 1}姓名`} className={inputCls} value={a.name}
                onChange={(e) => patch({ name: e.target.value })} /></Field>
              <Field label="账号"><input aria-label={`客服${i + 1}账号`} className={inputCls} value={a.account} placeholder="登录账号"
                onChange={(e) => patch({ account: e.target.value })} /></Field>
              <Field label="技能组"><input aria-label={`客服${i + 1}技能组`} className={inputCls} value={a.group} placeholder="技能组"
                onChange={(e) => patch({ group: e.target.value })} /></Field>
              <Field label="在线状态">
                <select aria-label={`${a.name}在线状态`} className={inputCls} value={a.presence}
                  onChange={(e) => {
                    const presence = e.target.value as Settings["agents"][number]["presence"];
                    patch({ presence, online: a.enabled && presence !== "offline" });
                  }}>
                  <option value="online">在线</option>
                  <option value="busy">忙碌</option>
                  <option value="offline">离线</option>
                </select>
              </Field>
              <Field label="最大接待数">
                <input aria-label={`${a.name}最大接待数`} type="number" min={1} max={50} className={inputCls} value={a.capacity}
                  onChange={(e) => patch({ capacity: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })} />
              </Field>
            </div>
          </div>
          );
        })}
        <button className={ghostCls}
          onClick={() => setForm({ ...form, agents: [...form.agents, {
            name: "新客服", group: "售前组", online: false, account: "", presence: "offline", enabled: true, capacity: 5,
          }] })}>新增坐席</button>
        <p className="text-xs leading-relaxed text-[var(--dim)]">
          新增账号不受坐席数限制，新坐席默认离线不占坐席；上线时若坐席已满会明确提示。企业版不限坐席（在线人数不设上限，坐席名单最多 500 人），标准版/专业版按授权坐席数（含超席加购）计在线人数。自动分配与即时指派按在线状态、最近操作与当前接待量选人，离线、停用、接满或超过占用超时无操作的坐席不再被分配新对话（待接手转接仍可指定无操作客服，待其回来接手）。坐席改名保存时自动同步账号姓名与会话接待人、工单负责人、技能组成员、宏/触发器指派等全部归属（一次只改一位、不要同时增删其他坐席）；仍有账号或正在接待/负责工单的坐席不能直接移除，请到「成员管理」移除成员（自动清理归属），纯坐席先转交或处理完其归属再移除。
        </p>
        <OccupancyOverview />
      </section>

      <section id="settings-skillGroups" aria-label="技能组管理" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("skillGroups", "技能组管理", false)}
        {currentUser.role === "admin"
          ? <SkillGroupSettings settings={settings} toast={toast} invalidate={invalidate} />
          : <p className="text-sm text-[var(--dim)]">技能组管理仅管理员可用。</p>}
      </section>

      <section id="settings-accounts" aria-label="成员管理" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("accounts", "成员管理", false)}
        <AccountManagement settings={settings} currentUser={currentUser} toast={toast} invalidate={invalidate} />
      </section>

      <QuickLoginSettings form={form} setForm={setForm} settings={settings}
        header={groupHeader("quickLogin", "快捷登录")} toast={toast} invalidate={invalidate} />

      <section id="settings-members" aria-label="会员等级" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("members", "会员等级")}
        <p className="text-sm text-[var(--dim)]">四个会员等级的名称可改；客户的等级在客户页或客户档案里手动设置，会员客户在对话列表与档案中有会员标识。</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {form.memberLevelNames.map((name, i) => (
            <Field key={i} label={`等级 ${i + 1} 名称`}>
              <input aria-label={`会员等级${i + 1}名称`} className={inputCls} value={name}
                onChange={(e) => setForm({ ...form, memberLevelNames: form.memberLevelNames.map((x, j) => j === i ? e.target.value : x) })} />
            </Field>
          ))}
        </div>
      </section>

      <section id="settings-sla" aria-label="工单 SLA 配置" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("sla", "工单 SLA")}
        <p className="text-sm text-[var(--dim)]">按优先级设置首次响应与解决时限（小时）。新建工单时按此计算到期时间，工单列表以正常 / 临期 / 逾期胶囊提示；改完点「保存本组」后对新工单生效，已有工单的到期时间不变。</p>
        <div className="space-y-2">
          {(["低", "普通", "高", "紧急"] as const).map((p) => (
            <div key={p} className="grid grid-cols-[64px_1fr_1fr] items-end gap-3 max-sm:grid-cols-[52px_1fr_1fr]">
              <span className="pb-2.5 text-sm font-semibold">{p}优先级</span>
              <Field label="首次响应（小时）">
                <input aria-label={`${p}优先级首次响应时限（小时）`} type="number" min={0.1} max={720} step={0.5}
                  className={inputCls} value={form.sla[p].firstResponseHours}
                  onChange={(e) => setForm({ ...form, sla: { ...form.sla, [p]: { ...form.sla[p], firstResponseHours: Number(e.target.value) } } })} />
              </Field>
              <Field label="解决（小时）">
                <input aria-label={`${p}优先级解决时限（小时）`} type="number" min={0.1} max={2160} step={0.5}
                  className={inputCls} value={form.sla[p].resolveHours}
                  onChange={(e) => setForm({ ...form, sla: { ...form.sla, [p]: { ...form.sla[p], resolveHours: Number(e.target.value) } } })} />
              </Field>
            </div>
          ))}
        </div>
      </section>

      <section id="settings-macros" aria-label="宏管理" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("macros", "宏管理", false)}
        {currentUser.role === "admin"
          ? <MacroSettings settings={settings} toast={toast} invalidate={invalidate} />
          : <p className="text-sm text-[var(--dim)]">宏管理仅管理员可用，普通客服可在工作台执行宏。</p>}
      </section>

      <section id="settings-triggers" aria-label="触发器自动化" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("triggers", "触发器自动化", false)}
        <TriggerSettings settings={settings} isAdmin={currentUser.role === "admin"} toast={toast} invalidate={invalidate} />
      </section>

      <HttpTools form={form} setForm={setForm} toast={toast} header={groupHeader("tools", "AI HTTP 工具")} />

      <section id="settings-demo" aria-label="演示数据" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("demo", "演示数据", false)}
        <p className="text-sm text-[var(--dim)]">
          {demoCounts
            ? demoCounts.total > 0
              ? `当前有演示对话 ${demoCounts.conversations} 条、演示工单 ${demoCounts.tickets} 条、模板问答 ${demoCounts.knowledge} 条、模板话术 ${demoCounts.phrases} 条。演示数据不计入数据统计与客户汇总，工单列表默认隐藏；你改过内容的模板会转为自己的数据，不会被清除（问答加别名问法/挂图片、话术转为个人也算改过；仅启停不算）。`
              : "当前没有演示数据。载入演示数据或常用模板后，这里可以一键清除。"
            : "正在统计演示数据…"}
        </p>
        <div>
          <button className={ghostCls} disabled={demo.isPending} onClick={() => demo.mutate()}>载入演示数据</button>
        </div>
        {confirmClearDemo ? (
          <div role="alert" className="space-y-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">
            <p>确认清除全部演示数据吗？只删除带演示标记的对话、工单、模板问答与话术，不动真实数据，删除后不可恢复。</p>
            <div className="flex flex-wrap gap-2">
              <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                disabled={clearDemo.isPending} onClick={() => clearDemo.mutate()}>
                {clearDemo.isPending ? "清除中…" : "确认清除演示数据"}
              </button>
              <button className={ghostCls} disabled={clearDemo.isPending} onClick={() => setConfirmClearDemo(false)}>取消</button>
            </div>
          </div>
        ) : (
          <button className={ghostCls} disabled={!demoCounts || demoCounts.total === 0 || clearDemo.isPending}
            onClick={() => { setClearDemoResult(""); setConfirmClearDemo(true); }}>
            一键清除演示数据
          </button>
        )}
        {clearDemoResult && <p role="status" className="text-sm text-[var(--dim)]">{clearDemoResult}</p>}
      </section>

      <section id="settings-phrases" aria-label="快捷话术管理" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("phrases", "快捷话术", false)}
        <p className="text-xs text-[var(--dim)]">团队话术全员可见，个人话术仅你（{currentUser.agentName}）可见；话术添加/编辑即时保存，不用点分组保存。{TEMPLATE_VAR_HINT}，未知占位（如 {"{订单号}"}）插入后留在草稿里手填。</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[130px_100px_170px_1fr_auto]">
          <input {...FIELDS.savePhrase.title} aria-label="话术标题" className={inputCls} placeholder="标题" value={phraseForm.title} onChange={(e) => setPhraseForm({ ...phraseForm, title: e.target.value })} />
          <input {...FIELDS.savePhrase.category} aria-label="话术分类" className={inputCls} placeholder="分类" value={phraseForm.category} onChange={(e) => setPhraseForm({ ...phraseForm, category: e.target.value })} />
          <select aria-label="话术范围" className={inputCls} value={phraseForm.scope}
            onChange={(e) => setPhraseForm({ ...phraseForm, scope: e.target.value as PhraseScope })}>
            <option value="team">团队话术（全员可见）</option>
            <option value="personal">个人话术（仅我可见）</option>
          </select>
          <input {...FIELDS.savePhrase.body} aria-label="话术内容" className={inputCls} placeholder="话术内容" value={phraseForm.body} onChange={(e) => setPhraseForm({ ...phraseForm, body: e.target.value })} />
          <span className="flex gap-2">
            <button className={btnCls} disabled={!phraseForm.title.trim() || !phraseForm.body.trim() || savePhrase.isPending} onClick={() => savePhrase.mutate()}>{editingPhrase ? "保存话术" : "添加话术"}</button>
            {editingPhrase && <button className={ghostCls} onClick={() => { setEditingPhrase(null); setPhraseForm({ title: "", body: "", category: "通用", scope: "team" }); }}>取消</button>}
          </span>
        </div>
        {allPhrases.length === 0 && <StarterButton toast={toast} invalidate={invalidate} className={ghostCls} />}
        <div className="flex flex-wrap items-center gap-2">
          {allPhrases.length > 0 && (
            <PhraseScopeTabs value={phraseScopeFilter} onChange={setPhraseScopeFilter} items={allPhrases} ariaLabel="话术列表范围筛选" />
          )}
          <input aria-label="搜索话术（支持拼音首字母）" className={`${inputCls} min-w-44 flex-1`}
            placeholder="搜话术：中文或拼音首字母，如 tk 找「退款」"
            value={phraseQuery} onChange={(e) => setPhraseQuery(e.target.value)} />
          <button className={ghostCls} disabled={exportPhrases.isPending || allPhrases.length === 0}
            onClick={() => exportPhrases.mutate()}>
            {exportPhrases.isPending ? "导出中…" : "导出话术 CSV"}
          </button>
        </div>
        <details className="rounded-xl border border-[var(--border)] bg-[var(--surface2)]/60 p-3">
          <summary className="cursor-pointer list-none text-sm font-medium [&::-webkit-details-marker]:hidden">
            批量导入话术 <span aria-hidden className="text-[11px] text-[var(--dim)]">▾</span>
          </summary>
          <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
            每行一条：标题|分类|内容（也可省略分类写 标题|内容，或粘贴导出的 CSV，内容含换行/竖线也能原样导回）。
            超过 200 条自动分批导入，与已有话术重复的自动跳过；团队话术仅管理员可导入。
          </p>
          <textarea aria-label="批量导入话术内容" rows={5}
            className={`${inputCls} mt-2 w-full resize-y`}
            placeholder={"退款安抚|售后|您好，退款会在 1-3 个工作日内原路退回，请留意到账通知。\n物流查询|物流|您好，您的包裹正在配送中，我帮您确认最新进度。"}
            value={phraseImportText}
            onChange={(e) => setPhraseImportText(e.target.value)} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select aria-label="导入话术范围" className={inputCls}
              value={phraseImportScope}
              onChange={(e) => setPhraseImportScope(e.target.value as PhraseScope)}>
              <option value="personal">导入为个人话术（仅我可见）</option>
              <option value="team">导入为团队话术（全员可见，管理员）</option>
            </select>
            <label className={`${ghostCls} cursor-pointer`}>
              选择文件
              <input type="file" accept=".csv,.txt,text/csv,text/plain" className="hidden"
                aria-label="选择话术导入文件"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  /* v3.2.3：此前文件只取前 20 万字静默截断，导出
                     2000 条话术的 CSV 选文件导回会丢后半份且无
                     提示；上限放宽到覆盖整份导出（约 430 万字），
                     超限明示拆分，不再截断冒充全量。 */
                  if (file.size > 8 * 1024 * 1024) {
                    toast("话术文件超过 8MB，请拆分后分次导入");
                  } else {
                    void file.text().then((text) => setPhraseImportText(text));
                  }
                  e.target.value = "";
                }} />
            </label>
            <button className={btnCls}
              disabled={importPhrases.isPending || parsePhraseImport(phraseImportText).length === 0}
              onClick={() => importPhrases.mutate()}>
              {importPhrases.isPending
                ? "导入中…"
                : `导入 ${parsePhraseImport(phraseImportText).length} 条话术`}
            </button>
          </div>
        </details>
        <ul className="space-y-1.5">
          {visiblePhrases.map((p: Phrase) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--surface2)] px-3 py-2 text-sm">
              <span className="font-medium">{p.title}</span>
              <PhraseScopeBadge phrase={p} />
              <span className="shrink-0 rounded-full bg-[var(--surface)] px-2 py-0.5 text-xs text-[var(--dim)]">{p.category}</span>
              <span className="min-w-0 flex-1 truncate text-[var(--dim)] max-sm:basis-full">{p.body}</span>
              <button className={ghostCls} onClick={() => { setEditingPhrase(p.id); setPhraseForm({ title: p.title, body: p.body, category: p.category, scope: p.scope }); }}>编辑</button>
              <ConfirmDelete onConfirm={() => delPhrase.mutate(p.id)} />
            </li>
          ))}
          {allPhrases.length === 0 && <li className="text-sm text-[var(--dim)]">暂无话术，添加后工作台回复时可一键插入。</li>}
          {allPhrases.length > 0 && visiblePhrases.length === 0 && (
            <li className="text-sm text-[var(--dim)]">{phraseQuery.trim()
              ? `没有匹配「${phraseQuery.trim()}」的话术，可换中文或拼音首字母试试。`
              : `暂无${PHRASE_SCOPE_LABEL[phraseScopeFilter === "personal" ? "personal" : "team"]}，在上方新建时把范围选为${phraseScopeFilter === "personal" ? "「个人话术」" : "「团队话术」"}即可。`}</li>
          )}
        </ul>
      </section>

      <section id="settings-customerFields" aria-label="客户自定义字段" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("customerFields", "客户自定义字段", false)}
        <CustomerFieldSettings settings={settings} currentUser={currentUser} toast={toast} invalidate={invalidate} />
      </section>

      <section id="settings-workHours" aria-label="工作时间/排班" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("workHours", "工作时间/排班")}
        <WorkHoursEditor form={form} setForm={setForm} />
        <div className="border-t border-[var(--border)] pt-3">
          <h3 className="mb-2 text-sm font-semibold">坐席上下线记录</h3>
          <PresenceRecords currentUser={currentUser} />
        </div>
      </section>

      <section id="settings-blocklist" aria-label="访客黑名单" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("blocklist", "访客黑名单", false)}
        <p className="text-sm text-[var(--dim)]">被拦截的访客不能再发起对话或继续发消息，访客侧只看到统一提示。在工作台客户档案里拉黑；解除拦截仅管理员，同一次拉黑的会员标识与联系方式两条记录解除时连带整组解除。</p>
        <BlocklistSettings currentUser={currentUser} toast={toast} invalidate={invalidate} />
      </section>

      <section id="settings-licence" aria-label="授权与版本" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("licence", "授权与版本", false)}
        <LicencePanel settings={settings} toast={toast} invalidate={invalidate} />
      </section>

      <section id="settings-update" aria-label="检查更新" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("update", "检查更新", false)}
        <UpdatePanel settings={settings} toast={toast} invalidate={invalidate} showServerConfig />
      </section>
        </div>
      </div>
    </div>
  );
}

type HttpTool = Settings["httpTools"][number];
type McpServerT = Settings["mcpServers"][number];
function HttpTools({ form, setForm, toast, header }: { form: Settings; setForm: (s: Settings) => void; toast: (t: string) => void; header: ReactNode }) {
  const [testResult, setTestResult] = useState("");
  const test = useMutation({
    mutationFn: (tool: HttpTool) => api.testHttpTool({
      tool, args: {},
      customer: { customer_id: "demo", customer_unique_id: "demo", customer_name: "测试访客", customer_tel: "", customer_email: "" },
    }),
    onSuccess: (r) => setTestResult(r.ok ? `成功 HTTP ${r.status}${r.truncated ? "（已按 3000 字符截断）" : ""}：${r.body.slice(0, 500)}` : `失败：${r.error || `HTTP ${r.status}`}`),
    onError: () => setTestResult("测试调用失败"),
  });
  const updateTool = (i: number, patch: Partial<HttpTool>) =>
    setForm({ ...form, httpTools: form.httpTools.map((t, j) => j === i ? { ...t, ...patch } : t) });
  const [mcpTestResult, setMcpTestResult] = useState("");
  const testMcp = useMutation({
    mutationFn: (server: McpServerT) => api.testMcpServer({ server }),
    onSuccess: (r) => setMcpTestResult(r.ok
      ? `连接成功，工具 ${r.tools.length} 个：${r.tools.map((t) => `${t.name}${t.params.length ? `(${t.params.map((p) => p.name).join(", ")})` : ""}`).join("、") || "（服务器未提供工具）"}`
      : r.configured ? `连接失败：${r.error}` : r.error),
    onError: () => setMcpTestResult("MCP 测试连接失败"),
  });
  const updateMcp = (i: number, patch: Partial<McpServerT>) =>
    setForm({ ...form, mcpServers: form.mcpServers.map((t, j) => j === i ? { ...t, ...patch } : t) });
  return (
    <section id="settings-tools" aria-label="AI HTTP 工具" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
      {header}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-[var(--dim)]">13 秒超时 · 3000 字符截断 · 1MB 上限 · 参数 ≤10 · 最多 20 个</span>
        <button className={`${ghostCls} ml-auto`} disabled={form.httpTools.length >= 20}
          onClick={() => setForm({ ...form, httpTools: [...form.httpTools, {
            id: `tool-${Date.now()}`, name: "查订单", description: "", url: "https://", method: "POST",
            authType: "none", authValue: "", hasAuth: false, enabled: true,
            params: [{ name: "order_no", type: "string", source: "ai", systemVar: "", description: "订单号" }],
          }] })}>添加工具</button>
      </div>
      {form.httpTools.length === 0 && <p className="text-sm text-[var(--dim)]">暂无工具。添加后 AI 可调用你的公网接口查订单、查库存等，规则见开发文档第 5 节。</p>}
      {form.httpTools.map((t, i) => (
        <div key={t.id} className="space-y-2 rounded-xl border border-[var(--border)] p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Field label="工具名称"><input aria-label="工具名称" className={inputCls} value={t.name} onChange={(e) => updateTool(i, { name: e.target.value })} /></Field>
            <Field label="接口地址（公网 https）"><input aria-label="接口地址" className={inputCls} value={t.url} onChange={(e) => updateTool(i, { url: e.target.value })} /></Field>
            <Field label="请求方法">
              <select aria-label="请求方法" className={inputCls} value={t.method} onChange={(e) => updateTool(i, { method: e.target.value as HttpTool["method"] })}>
                {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => <option key={m}>{m}</option>)}
              </select>
            </Field>
            <Field label="认证方式">
              <select aria-label="认证方式" className={inputCls} value={t.authType} onChange={(e) => updateTool(i, { authType: e.target.value as HttpTool["authType"] })}>
                <option value="none">无认证</option><option value="apiKey">API Key（X-API-Key）</option><option value="bearer">Bearer Token</option>
              </select>
            </Field>
          </div>
          {t.authType !== "none" && (
            <Field label="凭据"><input aria-label="工具凭据" type="password" placeholder={t.hasAuth ? "已保存，留空不修改" : ""} className={inputCls} value={t.authValue} onChange={(e) => updateTool(i, { authValue: e.target.value })} /></Field>
          )}
          <div>
            <p className="mb-1 text-xs font-medium text-[var(--dim)]">参数（{t.params.length}/10，类型 string/number/boolean/array）</p>
            <div className="space-y-1.5">
              {t.params.map((p, j) => (
                <div key={j} className="flex flex-wrap gap-1.5">
                  <input aria-label={`参数${j + 1}名称`} className={`${inputCls} !w-32`} value={p.name} placeholder="参数名"
                    onChange={(e) => updateTool(i, { params: t.params.map((x, k) => k === j ? { ...x, name: e.target.value } : x) })} />
                  <select aria-label={`参数${j + 1}类型`} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm" value={p.type}
                    onChange={(e) => updateTool(i, { params: t.params.map((x, k) => k === j ? { ...x, type: e.target.value as typeof p.type } : x) })}>
                    {["string", "number", "boolean", "array"].map((x) => <option key={x}>{x}</option>)}
                  </select>
                  <select aria-label={`参数${j + 1}来源`} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm" value={p.source}
                    onChange={(e) => updateTool(i, { params: t.params.map((x, k) => k === j ? { ...x, source: e.target.value as typeof p.source } : x) })}>
                    <option value="ai">AI 参数</option><option value="system">系统变量</option>
                  </select>
                  {p.source === "system" && (
                    <select aria-label={`参数${j + 1}系统变量`} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm" value={p.systemVar}
                      onChange={(e) => updateTool(i, { params: t.params.map((x, k) => k === j ? { ...x, systemVar: e.target.value } : x) })}>
                      <option value="">选择变量</option>
                      {["customer_id", "customer_unique_id", "customer_name", "customer_tel", "customer_email"].map((x) => <option key={x}>{x}</option>)}
                    </select>
                  )}
                  <button className={ghostCls} onClick={() => updateTool(i, { params: t.params.filter((_, k) => k !== j) })}>删参数</button>
                </div>
              ))}
            </div>
            <button className={`${ghostCls} mt-2`} disabled={t.params.length >= 10}
              onClick={() => updateTool(i, { params: [...t.params, { name: "", type: "string", source: "ai", systemVar: "", description: "" }] })}>添加参数</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" checked={t.enabled} aria-label={`启用工具${t.name}`} onChange={(e) => updateTool(i, { enabled: e.target.checked })} />启用
            </label>
            <button className={ghostCls} disabled={test.isPending} onClick={() => { if (!t.url.startsWith("https://")) { toast("请先填写公网 https 接口地址"); return; } test.mutate(t); }}>测试调用</button>
            <button className={ghostCls} onClick={() => setForm({ ...form, httpTools: form.httpTools.filter((_, j) => j !== i) })}>删除工具</button>
          </div>
        </div>
      ))}
      {testResult && <p role="status" className="whitespace-pre-wrap break-words rounded-lg bg-[var(--surface2)] p-3 text-sm">{testResult}</p>}
      <div className="border-t border-[var(--border)] pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">MCP 工具接入（远程 HTTP）</h3>
          <span className="text-xs text-[var(--dim)]">最多 10 个 · 8 秒超时 · 凭据加密存服务端不回读</span>
          <button className={`${ghostCls} ml-auto`} disabled={form.mcpServers.length >= 10}
            onClick={() => setForm({ ...form, mcpServers: [...form.mcpServers, {
              id: `mcp-${Date.now()}`, name: "我的 MCP 服务", description: "", url: "https://",
              authType: "none", authValue: "", hasAuth: false, enabled: true,
            }] })}>添加 MCP 服务器</button>
        </div>
        <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
          填写远程 MCP 服务器的公网 https 地址后，AI 可调用它提供的工具查实时数据（握手后拉工具清单，5 分钟缓存）。
          未配置/未启用时不会调用、不假装已接入；仅支持远程 Streamable HTTP MCP，不支持本地 stdio 进程。
        </p>
        {form.mcpServers.length === 0 && (
          <p className="mt-2 text-sm text-[var(--dim)]">暂未配置 MCP 服务器（未配置状态，AI 只用知识库与上方 HTTP 工具）。</p>
        )}
        <div className="mt-2 space-y-2">
          {form.mcpServers.map((srv, i) => (
            <div key={srv.id} className="space-y-2 rounded-xl border border-[var(--border)] p-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Field label="服务器名称"><input aria-label="MCP 服务器名称" className={inputCls} value={srv.name}
                  onChange={(e) => updateMcp(i, { name: e.target.value })} /></Field>
                <Field label="远程 MCP 地址（公网 https）"><input aria-label="MCP 地址" className={inputCls} value={srv.url}
                  onChange={(e) => updateMcp(i, { url: e.target.value })} /></Field>
                <Field label="说明（选填）"><input aria-label="MCP 说明" className={inputCls} value={srv.description}
                  onChange={(e) => updateMcp(i, { description: e.target.value })} /></Field>
                <Field label="认证方式">
                  <select aria-label="MCP 认证方式" className={inputCls} value={srv.authType}
                    onChange={(e) => updateMcp(i, { authType: e.target.value as McpServerT["authType"] })}>
                    <option value="none">无认证</option><option value="bearer">Bearer 令牌</option>
                  </select>
                </Field>
              </div>
              {srv.authType !== "none" && (
                <Field label="Bearer 令牌凭据"><input aria-label="MCP 凭据" type="password"
                  placeholder={srv.hasAuth ? "已保存，留空不修改" : ""} className={inputCls} value={srv.authValue}
                  onChange={(e) => updateMcp(i, { authValue: e.target.value })} /></Field>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" checked={srv.enabled} aria-label={`启用 MCP ${srv.name}`}
                    onChange={(e) => updateMcp(i, { enabled: e.target.checked })} />启用
                </label>
                <button className={ghostCls} disabled={testMcp.isPending}
                  onClick={() => testMcp.mutate(srv)}>测试连接（拉工具清单）</button>
                <button className={ghostCls}
                  onClick={() => setForm({ ...form, mcpServers: form.mcpServers.filter((_, j) => j !== i) })}>删除服务器</button>
              </div>
            </div>
          ))}
        </div>
        {mcpTestResult && <p role="status" className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-[var(--surface2)] p-3 text-sm">{mcpTestResult}</p>}
      </div>
      <p className="text-xs text-[var(--dim)]">改完记得点本组右上角「保存本组」。</p>
    </section>
  );
}
