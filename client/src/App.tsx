import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { fileToBase64 } from "@hatch/space-sdk/client";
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
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, type ApiResponse, storedSessionToken, saveSessionToken, clearSessionToken } from "./api";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { LanguageSwitch, LocaleContext, LOCALE_STORAGE_KEY, STRINGS, normalizeLocale, storedLocale, useLocale, type Locale } from "./i18n";
const FIELDS = actionFields<typeof Actions>();

type Settings = ApiResponse<typeof api, "getSettings">["settings"];
type Conv = ApiResponse<typeof api, "listConversations">["conversations"][number];
type Msg = ApiResponse<typeof api, "getConversation">["messages"][number];
type Kb = ApiResponse<typeof api, "listKnowledge">["items"][number];
type Phrase = ApiResponse<typeof api, "listPhrases">["items"][number];
type Ticket = ApiResponse<typeof api, "listTickets">["items"][number];
type Macro = ApiResponse<typeof api, "listMacros">["items"][number];
type SkillGroup = ApiResponse<typeof api, "listSkillGroups">["items"][number];
type LatestTransfer = NonNullable<ApiResponse<typeof api, "getConversation">["latestTransfer"]>;
type View = "workbench" | "visitor" | "knowledge" | "tickets" | "customers" | "stats" | "docs" | "settings" | "mine" | "login" | "account" | "funds";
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
function yuan(cents: number): string { return `¥${(cents / 100).toFixed(2)}`; }
type CurrentUser = NonNullable<ApiResponse<typeof api, "getSession">["user"]>;

const STATUS_COLOR: Record<string, string> = { bot: "#16a34a", waiting: "#f59e0b", active: "#2563eb", closed: "#94a3b8", snoozed: "#7c3aed" };
const CHANNELS = ["网站", "公众号", "小程序", "APP", "对话链接"] as const;
const PIE_COLORS = ["#2563eb", "#16a34a", "#f59e0b", "#8b5cf6", "#ec4899"];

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
type ConvFilterState = { status: string; channel: string; search: string };
function storedConvFilter(): ConvFilterState {
  try {
    const raw = localStorage.getItem(CONV_FILTER_STORAGE_KEY);
    if (!raw) return { status: "all", channel: "all", search: "" };
    // 旧版存的是纯状态字符串，新版存 JSON（状态+渠道+关键词），两种都认
    if ((CONV_FILTERS as readonly string[]).includes(raw)) return { status: raw, channel: "all", search: "" };
    const parsed = JSON.parse(raw) as Partial<ConvFilterState>;
    return {
      status: parsed.status && (CONV_FILTERS as readonly string[]).includes(parsed.status) ? parsed.status : "all",
      channel: parsed.channel && (CHANNEL_FILTERS as readonly string[]).includes(parsed.channel) ? parsed.channel : "all",
      search: typeof parsed.search === "string" ? parsed.search.slice(0, 100) : "",
    };
  } catch { return { status: "all", channel: "all", search: "" }; }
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

/* 系统通知中心：系统自带示例通知（自有文案），已读/清空状态存 localStorage；
   仅应用内提醒，不做真实推送。重要通知未读时在工作台顶部横幅提示。 */
type SysNotification = { id: string; title: string; body: string; at: string; important: boolean; read: boolean };
const NOTIFICATIONS_STORAGE_KEY = "juzhong-notifications-v1";
const SEED_NOTIFICATIONS: SysNotification[] = [
  { id: "n-update", title: "版本更新：通知中心与账号状态提示上线", body: "「我的」页新增系统通知入口，重要通知会在工作台顶部横幅提醒；账号状态可在设置中查看与切换。", at: "今天", important: true, read: false },
  { id: "n-maintain", title: "维护提醒：本周日凌晨短时维护", body: "本周日 02:00–02:30 进行例行维护，期间消息可能延迟送达，请提前安排接待。", at: "昨天", important: true, read: false },
  { id: "n-tips", title: "使用小提示：对话可按渠道筛选", body: "对话列表现在可按网站 / 微信 / APP / 对话链接筛选，并可搜索访客名或消息内容，筛选条件刷新后保持。", at: "3 天前", important: false, read: false },
];
function storedNotifications(): SysNotification[] {
  try {
    const raw = localStorage.getItem(NOTIFICATIONS_STORAGE_KEY);
    if (raw == null) return SEED_NOTIFICATIONS;
    const parsed = JSON.parse(raw) as SysNotification[];
    return Array.isArray(parsed) ? parsed.filter((n) => n && typeof n.id === "string") : SEED_NOTIFICATIONS;
  } catch { return SEED_NOTIFICATIONS; }
}
function persistNotifications(list: SysNotification[]) {
  try { localStorage.setItem(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(list)); } catch { /* 存储不可用时仅本次生效 */ }
}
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
const AvatarContext = createContext<{ urls: Record<string, string>; openEditor: (name: string) => void }>({
  urls: {}, openEditor: () => {},
});
function defaultAvatarPhoto(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_PHOTOS[hash % AVATAR_PHOTOS.length] as string;
}
function Avatar({ name, size = 36, className = "", kind }: {
  name: string; size?: number; className?: string; kind?: "ai";
}) {
  const { t } = useLocale();
  const { urls, openEditor } = useContext(AvatarContext);
  const [failedSrc, setFailedSrc] = useState("");
  const src = urls[name] ?? (kind === "ai" ? avatarAi : defaultAvatarPhoto(name));
  const hues = [210, 150, 30, 270, 340, 180];
  const hue = hues[(name.charCodeAt(0) || 0) % hues.length] ?? 210;
  const open = (e: { stopPropagation: () => void; preventDefault: () => void }) => {
    e.stopPropagation(); e.preventDefault(); openEditor(name);
  };
  return (
    <span role="button" tabIndex={0} title={`更换${name}的头像`} aria-label={`${name}的头像，点击更换或删除`}
      onClick={open}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") open(e); }}
      className={`relative inline-flex shrink-0 cursor-pointer overflow-hidden rounded-full ${className}`}
      style={{ width: size, height: size }}>
      {failedSrc === src ? (
        <span aria-hidden className="flex h-full w-full items-center justify-center font-semibold text-white"
          style={{ background: `hsl(${hue} 60% 45%)`, fontSize: size * 0.42 }}>
          {name.slice(0, 1) || t.visitor.slice(0, 1)}
        </span>
      ) : (
        <img src={src} alt={`${name}的头像`} width={size} height={size}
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
function MemberBadge({ settings, name, memberId }: { settings: Settings; name: string; memberId?: string }) {
  const level = settings.memberLevels[name] ?? 0;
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
const inputCls = "w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm max-md:text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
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
const btnCls = "rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--on-accent)] disabled:opacity-50";
const ghostCls = "rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] disabled:opacity-50";
function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="mb-1 block text-xs font-medium text-[var(--dim)]">{label}</span>{children}</label>;
}
function Empty({ text, action, image, imageAlt }: { text: string; action?: ReactNode; image?: string; imageAlt?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center text-sm text-[var(--dim)]">
      {image && <img src={image} alt={imageAlt ?? ""} className="h-40 w-full max-w-sm rounded-2xl bg-white object-contain" loading="lazy" />}
      <p>{text}</p>{action}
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
          className={`rounded-full text-xs ${large ? "min-h-11 px-3.5 py-2" : "px-2.5 py-1"} ${value === k ? "bg-[var(--accent)] font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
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
  return <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">{template ? t.template : t.demo}</span>;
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
      <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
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
  on: (event: string, handler: (detail: unknown) => void) => void;
  off: (event: string, handler: (detail: unknown) => void) => void;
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
  log: SdkEvent[];
};

export function App() {
  const qc = useQueryClient();
  const [view, setView] = useState<View>("workbench");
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
  const isAdmin = currentUser?.role === "admin";
  useEffect(() => {
    if (sessionToken && sessionQ.isSuccess && !sessionQ.data.user) {
      clearSessionToken();
      setSessionToken("");
    }
  }, [sessionToken, sessionQ.isSuccess, sessionQ.data]);
  // 普通客服打不开管理页面：误入时回到工作台
  useEffect(() => {
    if (currentUser?.role === "agent"
      && ["visitor", "knowledge", "customers", "docs", "settings", "login"].includes(view)) {
      setView("workbench");
    }
  }, [currentUser, view]);
  // 设置页未保存拦截：有未保存分组时切页先确认，避免修改静默丢失
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [pendingNav, setPendingNav] = useState<View | null>(null);
  const navigate = (next: View) => {
    if (next !== view && view === "settings" && settingsDirty) setPendingNav(next);
    else setView(next);
  };
  // 选中对话刷新恢复：初始值读 localStorage，每次变更同步写回（返回列表则清除）
  const [selectedConv, setSelectedConvState] = useState<number | null>(storedSelectedConv);
  const setSelectedConv = (id: number | null) => { persistSelectedConv(id); setSelectedConvState(id); };
  const [toast, setToast] = useState("");
  const [notifications, setNotificationsState] = useState<SysNotification[]>(storedNotifications);
  const setNotifications = (list: SysNotification[]) => { persistNotifications(list); setNotificationsState(list); };
  const unreadNotifications = notifications.filter((n) => !n.read).length;
  const ticketsQ = useQuery({ queryKey: ["tickets"], queryFn: () => api.listTickets({}), refetchInterval: 10000, enabled: authed });
  const openTicketCount = (ticketsQ.data?.items ?? []).filter((x) => !x.isDemo && (x.status === "待处理" || x.status === "处理中")).length;
  const settingsQ = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings({}), enabled: authed });
  // 对话列表只在工作台可见：不在工作台或页面在后台时放宽轮询，切回立即拉取
  const pageVisible = usePageVisible();
  const convListVisible = pageVisible && view === "workbench";
  const convsQ = useQuery({
    queryKey: ["conversations"], queryFn: () => api.listConversations({}), enabled: authed,
    refetchInterval: messagePollInterval(pageVisible, view === "workbench"),
    refetchIntervalInBackground: true,
  });
  useRefetchOnVisible(convListVisible, () => { if (!convsQ.isFetching) void convsQ.refetch(); });
  const settings = settingsQ.data?.settings;
  const conversations = convsQ.data?.conversations ?? [];
  // 统一口径：待接入数与未读数都只算真实对话（演示数据不进角标/侧栏计数）
  const waitingCount = conversations.filter((c) => c.status === "waiting" && !c.isDemo).length;
  const unreadTotal = conversations.filter((c) => !c.isDemo).reduce((a, c) => a + c.unread, 0);
  // 手机底栏「对话」角标取未读与待接入的较大值：待接入即使未读为 0 也要露角标
  const chatBadge = Math.max(unreadTotal, waitingCount);
  const [sdk, setSdk] = useState<SdkState>(() => ({
    open: false, state: "idle", locale: storedLocale(), scheme: "light", routing: "",
    visitorName: "", visitorId: "", presend: "", quickReplies: [], composerActions: [], picker: null, log: [],
  }));
  const locale = normalizeLocale(sdk.locale);
  const t = STRINGS[locale];
  // 来访 / 发消息提醒（设置开关控制，应用内横幅）：在应用层对比轮询结果，
  // 客服不在工作台时新访客/新消息也会记下，回到工作台顶部显示；首次加载不提醒
  const [liveAlert, setLiveAlert] = useState("");
  const prevConvsRef = useRef<Map<number, { unread: number }> | null>(null);
  useEffect(() => {
    // 对话列表首次加载完成前不对比，避免把存量对话误报为新访客
    if (!settings || !convsQ.isSuccess) return;
    const prev = prevConvsRef.current;
    const next = new Map(conversations.map((c) => [c.id, { unread: c.unread }]));
    if (prev) {
      for (const c of conversations) {
        if (c.isDemo) continue;
        const before = prev.get(c.id);
        if (!before && settings.notifyVisit) {
          setLiveAlert(t.visitAlert(c.visitorName, t.channels[c.channel] ?? c.channel));
          if (settings.soundReminder) playReminderSound();
          break;
        }
        if (before && c.unread > before.unread && settings.notifyMessage) {
          setLiveAlert(t.messageAlert(c.visitorName));
          if (settings.soundReminder) playReminderSound();
          break;
        }
      }
    }
    prevConvsRef.current = next;
  }, [conversations, settings, t, convsQ.isSuccess]);

  /* setLocale（SDK 与界面切换共用）：只支持 zh-CN / en，其余回退中文；选择持久化，刷新保持 */
  const applyLocale = (value: string) => {
    const next = normalizeLocale(value);
    try { localStorage.setItem(LOCALE_STORAGE_KEY, next); } catch { /* 存储不可用时仅本次生效 */ }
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
      reset: () => { setSdk((s) => ({ ...s, visitorId: "", visitorName: "", presend: "" })); emitRef.current("user:reset"); },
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
    setToast(t);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 3000);
  };
  const invalidate = () => { void qc.invalidateQueries(); };
  const handleLogin = (token: string, remember: boolean) => {
    saveSessionToken(token, remember);
    setSessionToken(token);
    setView("workbench");
    void qc.invalidateQueries();
  };
  const logout = useMutation({
    mutationFn: () => api.logout({}),
    onSettled: () => {
      clearSessionToken();
      setSessionToken("");
      setSelectedConv(null);
      setSettingsDirty(false);
      setView("workbench");
      qc.clear();
    },
  });
  // 头像操作：点击各处头像打开，上传更换（本地图片）或删除恢复默认照片
  const [avatarEditName, setAvatarEditName] = useState<string | null>(null);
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

  const nav: { key: View; label: string; icon: string; dot?: boolean }[] = [
    { key: "workbench", label: t.navWorkbench, icon: "chat", dot: chatBadge > 0 },
    { key: "visitor", label: t.navVisitor, icon: "window" },
    { key: "knowledge", label: t.navKnowledge, icon: "book" },
    { key: "tickets", label: t.navTickets, icon: "ticket", dot: openTicketCount > 0 },
    { key: "customers", label: t.navCustomers, icon: "users" },
    { key: "funds", label: "交易资金", icon: "wallet" },
    { key: "stats", label: t.navStats, icon: "chart" },
    { key: "docs", label: t.navDocs, icon: "code" },
    { key: "settings", label: t.navSettings, icon: "gear" },
  ];
  // 手机底栏只放 5 个高频入口，其余收进「我的」，跟手机 App 一样
  // 未读提示统一小红点：对话 / 工单 / 我的同一式样，不再混用数字角标
  const visibleNav = isAdmin ? nav : nav.filter((n) => ["workbench", "tickets", "funds", "stats"].includes(n.key));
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
  const mobileActive: View = ["visitor", "knowledge", "docs", "settings", "login", "account", "funds"].includes(view) ? "mine" : view;
  const chatOpenMobile = view === "workbench" && selectedConv != null;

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
    <AvatarContext.Provider value={{ urls: settings?.avatarUrls ?? {}, openEditor: setAvatarEditName }}>
    <div className="flex min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {/* 桌面侧栏 */}
      <aside className="sticky top-0 hidden h-screen w-52 shrink-0 flex-col bg-[var(--navy)] text-white md:flex">
        <div className="px-5 pb-2 pt-safe">
          <div className="pt-5 text-lg font-bold">{settings?.brandName ?? "聚众客服"}</div>
          <div className="mt-1 flex items-center gap-1.5 text-xs text-white/60">
            <span className="inline-block h-2 w-2 rounded-full bg-green-400" />
            {settings?.aiMode === "off" ? t.aiOff : t.aiOnline} · {t.waitingCount(waitingCount)}
          </div>
        </div>
        <nav className="mt-4 flex-1 space-y-1 px-3" aria-label={t.mainNav}>
          {visibleNav.map((n) => (
            <button key={n.key} onClick={() => navigate(n.key)} aria-current={view === n.key}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm ${view === n.key ? "bg-white/15 font-semibold" : "text-white/70 hover:bg-white/10"}`}>
              <Icon name={n.icon} size={19} />{n.label}
              {n.dot ? <span aria-hidden className="ml-auto h-2 w-2 shrink-0 rounded-full bg-red-500" /> : null}
            </button>
          ))}
        </nav>
        <div className="px-3 pb-2">
          <button onClick={() => navigate("mine")} aria-current={view === "mine"}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm ${view === "mine" ? "bg-white/15 font-semibold" : "text-white/70 hover:bg-white/10"}`}>
            <Icon name="user" size={19} />{t.sysNotifications}
            {unreadNotifications > 0 ? <span aria-hidden className="ml-auto h-2 w-2 shrink-0 rounded-full bg-red-500" /> : null}
          </button>
          {isAdmin && (
            <button onClick={() => navigate("login")} aria-current={view === "login"}
              className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm ${view === "login" ? "bg-white/15 font-semibold" : "text-white/70 hover:bg-white/10"}`}>
              <Icon name="bolt" size={19} />{t.wechatLogin}
            </button>
          )}
          <div className="mt-2 flex items-center gap-2.5 rounded-lg bg-white/10 px-3 py-2.5">
            <Avatar name={currentUser.agentName} size={32} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{currentUser.name}</span>
              <span className="block truncate text-[11px] text-white/60">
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
        <div className="px-5 pb-5">
          <LanguageSwitch dark />
          <p className="mt-3 text-[11px] leading-relaxed text-white/40">{t.tagline}</p>
        </div>
      </aside>

      <main className={`min-w-0 flex-1 md:pb-0 ${view === "workbench" ? "" : "pb-20"}`}>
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
            notifications={notifications} setNotifications={setNotifications}
            liveAlert={liveAlert} setLiveAlert={setLiveAlert}
            toast={showToast} invalidate={invalidate} />
        ) : view === "visitor" ? (
          <Visitor settings={settings} sdk={sdk} setSdk={setSdk} emit={emit} toast={showToast} invalidate={invalidate} />
        ) : view === "knowledge" ? (
          <Knowledge toast={showToast} invalidate={invalidate} />
        ) : view === "tickets" ? (
          <Tickets settings={settings} currentUser={currentUser} toast={showToast} invalidate={invalidate} />
        ) : view === "customers" ? (
          <Customers settings={settings} conversations={conversations} toast={showToast} invalidate={invalidate} open={(id) => { setSelectedConv(id); navigate("workbench"); }} />
        ) : view === "funds" ? (
          <Funds currentUser={currentUser} toast={showToast} invalidate={invalidate} />
        ) : view === "stats" ? (
          <Stats currentUser={currentUser} />
        ) : view === "docs" ? (
          <Docs settings={settings} sdk={sdk} goVisitor={() => navigate("visitor")} toast={showToast} />
        ) : view === "login" ? (
          <WeChatLogin settings={settings} goSettings={() => navigate("settings")} toast={showToast} />
        ) : view === "mine" ? (
          <Mine settings={settings} conversations={conversations} currentUser={currentUser} go={navigate} toast={showToast} invalidate={invalidate}
            notifications={notifications} setNotifications={setNotifications} onLogout={() => logout.mutate()} />
        ) : view === "account" ? (
          <AccountSecurityPage settings={settings} currentUser={currentUser} toast={showToast} invalidate={invalidate} />
        ) : (
          <SettingsView settings={settings} currentUser={currentUser} toast={showToast} invalidate={invalidate} onDirtyChange={setSettingsDirty} />
        )}
      </main>

      {/* 手机底栏：5 个入口；打开对话时隐藏，聊天全屏 */}
      {!chatOpenMobile && (
        <nav aria-label={t.mainNav} className={`fixed inset-x-0 bottom-0 z-40 grid ${mobileNav.length === 5 ? "grid-cols-5" : "grid-cols-4"} border-t border-[var(--border)] bg-[var(--surface)] pb-safe md:hidden`}>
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
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" role="alertdialog"
          aria-label={t.unsavedLeaveTitle}>
          <div className="w-full max-w-sm rounded-2xl bg-[var(--surface)] p-5 shadow-2xl">
            <h2 className="font-bold">{t.unsavedLeaveTitle}</h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{t.unsavedLeaveBody}</p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button className={ghostCls} onClick={() => setPendingNav(null)}>{t.unsavedStay}</button>
              <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white"
                onClick={() => { const target = pendingNav; setPendingNav(null); setSettingsDirty(false); setView(target); }}>
                {t.unsavedLeave}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Toast 层级（z-50）低于抽屉/菜单遮罩（z-60）与抽屉本体（z-70），且不拦截点按，不会盖住抽屉关闭按钮 */}
      {toast && <div role="status" className="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[var(--navy)] px-4 py-2 text-sm text-white shadow-lg md:bottom-8">{toast}</div>}
      {/* 头像操作弹窗：上传更换 / 删除恢复默认 */}
      {avatarEditName && (
        <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/40 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={`${avatarEditName}的头像操作`}>
          <div className="w-full max-w-sm rounded-2xl bg-[var(--surface)] p-5 shadow-2xl">
            <div className="flex items-center gap-3">
              <Avatar name={avatarEditName} size={52} />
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
const authInputCls = "h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm max-md:text-base text-[var(--text)] outline-none transition focus:border-[var(--accent)] focus:ring-4 focus:ring-[var(--accent)]/15";
function AuthField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium text-[var(--text)]">{label}</span>
      {children}
    </label>
  );
}
type QuickLoginProvider = "wechat" | "qq";
const QUICK_LOGIN_STATE_KEY = "juzhong-quick-login-state";
function QuickLoginIcon({ provider }: { provider: QuickLoginProvider }) {
  if (provider === "wechat") {
    return (
      <svg aria-hidden viewBox="0 0 48 48" className="h-12 w-12 drop-shadow-sm">
        <circle cx="24" cy="24" r="23" fill="#07c160" />
        <path fill="#fff" d="M19.7 13.5c-6.2 0-11.2 4.2-11.2 9.4 0 3 1.7 5.6 4.3 7.2l-1 3.5 3.8-2c1.2.5 2.6.7 4.1.7.7 0 1.4-.1 2.1-.2-.3-.8-.4-1.7-.4-2.6 0-5 4.7-9 10.4-9 .5 0 1 0 1.5.1-1.7-4.1-7-7.1-13.6-7.1Z" />
        <circle cx="15.7" cy="22.2" r="1.45" fill="#07c160" />
        <circle cx="23.8" cy="22.2" r="1.45" fill="#07c160" />
        <path fill="#fff" d="M31.8 23.2c-4.9 0-8.8 3.3-8.8 7.3 0 2.3 1.3 4.4 3.4 5.6l-.8 2.7 3-1.6c.9.4 2 .6 3.2.6 4.9 0 8.8-3.3 8.8-7.3s-3.9-7.3-8.8-7.3Z" />
        <circle cx="28.6" cy="29.8" r="1.15" fill="#07c160" />
        <circle cx="35" cy="29.8" r="1.15" fill="#07c160" />
      </svg>
    );
  }
  return (
    <svg aria-hidden viewBox="0 0 48 48" className="h-12 w-12 drop-shadow-sm">
      <circle cx="24" cy="24" r="23" fill="#12b7f5" />
      <path fill="#1f2937" d="M24 8.5c6.8 0 11.5 5.3 11.5 13 0 4.5-1.4 8.2-3.8 10.7 1.7.5 3 1.7 3.7 3.4.3.8-.3 1.6-1.1 1.5-1.7-.2-3.2-.8-4.4-1.8-1.7.8-3.7 1.2-5.9 1.2s-4.2-.4-5.9-1.2c-1.2 1-2.7 1.6-4.4 1.8-.8.1-1.4-.7-1.1-1.5.7-1.7 2-2.9 3.7-3.4-2.4-2.5-3.8-6.2-3.8-10.7 0-7.7 4.7-13 11.5-13Z" />
      <ellipse cx="24" cy="27.5" rx="7.2" ry="9" fill="#fff" />
      <circle cx="19.8" cy="19" r="1.55" fill="#fff" />
      <circle cx="28.2" cy="19" r="1.55" fill="#fff" />
      <path fill="#f59e0b" d="M21.8 22.2h4.4l-2.2 2.5-2.2-2.5Z" />
      <path fill="#ef4444" d="M16.8 25.2c2.2 1.3 4.6 2 7.2 2s5-.7 7.2-2l-1.1 3.4c-1.9.9-4 1.3-6.1 1.3s-4.2-.4-6.1-1.3l-1.1-3.4Z" />
    </svg>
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
          onKeyDown={(e) => { if (e.key === "Enter" && onEnter) onEnter(); }} />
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
          className="h-11 shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm font-medium text-[var(--accent)] disabled:opacity-50"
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
      <div className="mx-auto grid min-h-screen w-full max-w-6xl items-center gap-8 px-4 py-6 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:py-10">
        {/* 桌面品牌区 */}
        <section aria-label={brandName} className="relative hidden h-[660px] overflow-hidden rounded-[28px] lg:block">
          <img src={visitorHero} alt="客服人员佩戴耳机接待客户" className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-[var(--navy)]/72" />
          <div className="relative flex h-full flex-col justify-between p-9 text-white">
            <div>
              <p className="text-2xl font-bold">{brandName}</p>
              <p className="mt-1 text-sm text-white/70">{t.tagline}</p>
            </div>
            <ul className="space-y-3.5 text-[15px] font-medium">
              {[t.loginBrandLine1, t.loginBrandLine2, t.loginBrandLine3].map((line) => (
                <li key={line} className="flex items-center gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15">
                    <Icon name="bolt" size={15} />
                  </span>{line}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 登录卡片 */}
        <section aria-label={title} className="mx-auto w-full max-w-[460px] rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[0_18px_50px_rgba(22,35,63,0.12)] sm:p-8">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-lg font-bold lg:hidden">{brandName}</p>
              <h1 className="mt-1 text-[26px] font-bold leading-tight">{title}</h1>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">{subtitle}</p>
            </div>
            <LanguageSwitch />
          </div>
          <img src={visitorHero} alt="客服人员佩戴耳机接待客户"
            className="mt-5 h-28 w-full rounded-2xl object-cover lg:hidden" />

          {mode === "login" && (
            <div className="mt-6 grid grid-cols-2 rounded-full bg-[var(--surface2)] p-1" role="tablist" aria-label={t.loginSubmit}>
              {([["password", t.loginTabPassword], ["code", t.loginTabCode]] as const).map(([k, label]) => (
                <button key={k} role="tab" aria-selected={tab === k}
                  className={`h-9 rounded-full text-sm transition ${tab === k ? "bg-[var(--surface)] font-semibold shadow-sm" : "text-[var(--dim)]"}`}
                  onClick={() => { setTab(k); setError(""); setNotice(""); }}>
                  {label}
                </button>
              ))}
            </div>
          )}

          {error && (
            <p role="alert" className="mt-5 rounded-xl bg-red-500/10 px-3.5 py-2.5 text-sm font-medium leading-relaxed text-red-700 dark:text-red-300">{error}</p>
          )}
          {notice && (
            <p role="status" className="mt-5 rounded-xl bg-emerald-500/10 px-3.5 py-2.5 text-sm font-medium leading-relaxed text-emerald-700 dark:text-emerald-300">{notice}</p>
          )}
          {mode === "login" && status?.defaultPasswordActive && (
            <p role="alert" className="mt-5 rounded-xl bg-amber-500/12 px-3.5 py-2.5 text-sm leading-relaxed text-amber-800 dark:text-amber-200">
              {t.loginDefaultHint}
            </p>
          )}

          <div className="mt-6 space-y-4">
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
                  onKeyDown={(e) => { if (e.key === "Enter" && mode === "login" && tab === "password") void submitPassword(); }} />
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
                  className="h-11 w-full rounded-xl bg-[var(--accent)] text-[15px] font-semibold text-[var(--on-accent)] shadow-sm transition hover:brightness-110 disabled:opacity-50"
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
                    <div className="mt-3 flex items-start justify-center gap-8">
                      {status.quickLoginWechatEnabled && (
                        <button type="button" aria-label={t.quickLoginWechat} disabled={busy || statusLoading}
                          className="group flex w-16 flex-col items-center gap-1.5 rounded-2xl py-1 text-sm font-medium text-[var(--text)] outline-none transition hover:bg-[var(--surface2)] focus-visible:ring-4 focus-visible:ring-emerald-500/20 disabled:opacity-50"
                          onClick={() => startQuickLogin("wechat")}>
                          <QuickLoginIcon provider="wechat" />
                          <span>{t.quickLoginWechatName}</span>
                        </button>
                      )}
                      {status.quickLoginQqEnabled && (
                        <button type="button" aria-label={t.quickLoginQq} disabled={busy || statusLoading}
                          className="group flex w-16 flex-col items-center gap-1.5 rounded-2xl py-1 text-sm font-medium text-[var(--text)] outline-none transition hover:bg-[var(--surface2)] focus-visible:ring-4 focus-visible:ring-sky-500/20 disabled:opacity-50"
                          onClick={() => startQuickLogin("qq")}>
                          <QuickLoginIcon provider="qq" />
                          <span>{t.quickLoginQqName}</span>
                        </button>
                      )}
                    </div>
                    {quickProvider === "wechat" && status.wechatConfigured && (
                      <div className="mt-4 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface2)] p-4">
                        <div id="login-wechat-qr" className="mx-auto flex min-h-[260px] items-center justify-center overflow-hidden rounded-xl bg-white" />
                        <p className="text-center text-sm font-medium">{t.wechatScanTip}</p>
                        <AuthField label={t.wechatCodeLabel}>
                          <input {...FIELDS.quickLogin.code} aria-label={t.wechatCodeLabel} className={authInputCls} value={quickCode}
                            onChange={(e) => setQuickCode(e.target.value)} />
                        </AuthField>
                        <button type="button" disabled={busy}
                          className="h-11 w-full rounded-xl bg-[#07c160] text-[15px] font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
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
                  className="h-11 w-full rounded-xl bg-[var(--accent)] text-[15px] font-semibold text-[var(--on-accent)] shadow-sm transition hover:brightness-110 disabled:opacity-50"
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
                  className="h-11 w-full rounded-xl bg-[var(--accent)] text-[15px] font-semibold text-[var(--on-accent)] shadow-sm transition hover:brightness-110 disabled:opacity-50"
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
                  className="h-11 w-full rounded-xl bg-[var(--accent)] text-[15px] font-semibold text-[var(--on-accent)] shadow-sm transition hover:brightness-110 disabled:opacity-50"
                  onClick={() => void submitForgot()}>
                  {busy ? t.forgotSubmitting : t.forgotSubmit}
                </button>
              </>
            )}
          </div>

          <p className="mt-6 text-center text-sm text-[var(--dim)]">
            {mode === "login" ? (
              <>{t.loginNoAccount}
                <button type="button" className="ml-1 font-semibold text-[var(--accent)]"
                  onClick={() => switchMode("register")}>{t.loginRegister}</button>
              </>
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
              onKeyDown={(e) => { if (e.key === "Enter") void submit(); }} />
          </AuthField>
          <button type="button" disabled={busy}
            className="h-11 w-full rounded-xl bg-[var(--accent)] text-[15px] font-semibold text-[var(--on-accent)] shadow-sm transition hover:brightness-110 disabled:opacity-50"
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
  const [state] = useState(() => Math.random().toString(36).slice(2, 12));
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
                    ? "border-[var(--accent)] bg-[var(--accent)] font-medium text-[var(--on-accent)]"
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
              开启后，有新版时系统只在无进行中对话且凌晨 03:00–05:00 才自动安装；默认关闭，只下载、不自动装，等管理员点“立即更新”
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
function Mine({ settings, currentUser, go, toast, invalidate, notifications, setNotifications, onLogout }: {
  settings: Settings; conversations: Conv[]; currentUser: CurrentUser; go: (v: View) => void;
  toast: (t: string) => void; invalidate: () => void;
  notifications: SysNotification[]; setNotifications: (list: SysNotification[]) => void;
  onLogout: () => void;
}) {
  const [showNotifications, setShowNotifications] = useState(false);
  const unreadNotifications = notifications.filter((n) => !n.read).length;
  const { t } = useLocale();
  const me = settings.agents.find((a) => a.name === currentUser.agentName);
  // 今日接待/待处理工单按服务端真实记录计算（演示数据不计入），口径见卡片小字
  const summaryQ = useQuery({
    queryKey: ["mySummary"],
    queryFn: () => api.mySummary({ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai" }),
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
    { key: "tickets", label: t.navTickets, icon: "ticket", hint: t.hintTickets },
    { key: "customers", label: t.navCustomers, icon: "users", hint: t.hintCustomers },
    { key: "funds", label: "交易资金", icon: "wallet", hint: "订单、售后退款/扣款与资金账本" },
    { key: "stats", label: t.navStats, icon: "chart", hint: t.hintStats },
    { key: "knowledge", label: t.navKnowledge, icon: "book", hint: t.hintKnowledge },
    { key: "visitor", label: t.visitorPreview, icon: "window", hint: t.hintVisitor },
    { key: "docs", label: t.navDocs, icon: "code", hint: t.hintDocs },
    { key: "settings", label: t.navSettings, icon: "gear", hint: t.hintSettings },
    { key: "account", label: t.accountSecurity, icon: "user", hint: "手机号 / 邮箱 / 登录密码" },
    { key: "login", label: t.wechatLogin, icon: "bolt", hint: t.wechatLoginHint },
  ];
  const menu = currentUser.role === "admin" ? allMenu
    : allMenu.filter((m) => ["workbench", "tickets", "funds", "stats", "account"].includes(m.key));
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
                          {n.important && <span className="shrink-0 rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-600">{t.notificationImportant}</span>}
                          <span className="shrink-0 text-xs text-[var(--dim)]">{n.at}</span>
                        </span>
                        <span className="mt-1 block text-sm leading-relaxed text-[var(--dim)]">{n.body}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button className={ghostCls} disabled={unreadNotifications === 0}
                    onClick={() => setNotifications(notifications.map((n) => ({ ...n, read: true })))}>{t.markAllRead}</button>
                  <button className={ghostCls} onClick={() => setNotifications([])}>{t.clearNotifications}</button>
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

const THREAD_PAGE = 30;
type PendingImage = { id: number; url: string; status: "sending" | "failed"; retry: () => void };
const TRANSFER_STATUS_META: Record<ChatTransfer["status"], { label: string; tone: PillTone }> = {
  pending: { label: "待领取", tone: "amber" },
  claimed: { label: "已领取 · 待打款", tone: "blue" },
  returned: { label: "已退回", tone: "gray" },
  expired: { label: "已过期", tone: "gray" },
  paid: { label: "已完成", tone: "green" },
  failed: { label: "打款失败", tone: "red" },
};
/* 聊天内转账/红包卡片：状态就地更新，领取/退回按钮在卡片上 */
function TransferCard({ transfer, myRole, busy, onClaim, onReturn }: {
  transfer: ChatTransfer; myRole: "visitor" | "agent"; busy: boolean;
  onClaim: (id: number) => void; onReturn: (id: number) => void;
}) {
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
          {transfer.status === "pending" && (
            <div className="mt-3 flex gap-2">
              {!mine && (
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
          {transfer.status === "claimed" && (
            <p className="mt-2 text-xs text-[var(--dim)]">已领取，等待管理员执行打款到账。</p>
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
function Thread({ messages, agentLabel, threadKey, toast, onRetry, perspective = "agent",
  visitorName = "", transfers = [], transferBusy = false, onClaimTransfer, onReturnTransfer,
  pendingImages = [] }: {
  messages: Msg[]; agentLabel: string; threadKey?: number | null;
  toast?: (t: string) => void; onRetry?: (messageId: number) => void;
  perspective?: "agent" | "visitor"; visitorName?: string;
  transfers?: ChatTransfer[]; transferBusy?: boolean;
  onClaimTransfer?: (id: number) => void; onReturnTransfer?: (id: number) => void;
  pendingImages?: PendingImage[];
}) {
  const { t, locale } = useLocale();
  const ref = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState(THREAD_PAGE);
  const [lightbox, setLightbox] = useState("");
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
    !(transfers.length > 0 && /^(转账|红包) ¥[\d.]+ 待领取/.test(m.body)));
  type FlowItem = { at: number; msg?: Msg; transfer?: ChatTransfer };
  const flow: FlowItem[] = [
    ...flowMessages.map((m) => ({ at: new Date(m.createdAt).getTime(), msg: m })),
    ...transfers.map((tr) => ({ at: new Date(tr.createdAt).getTime(), transfer: tr })),
  ].sort((a, b) => a.at - b.at);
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
  }, [flow.length, threadKey, pendingImages.length]);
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
                onClaim={(id) => onClaimTransfer?.(id)} onReturn={(id) => onReturnTransfer?.(id)} />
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
                {m.kind === "image" && m.imageUrl ? (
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
                    className={`whitespace-pre-wrap break-words px-3.5 py-2.5 text-sm leading-relaxed max-md:px-3.5 max-md:py-2 max-md:text-[15px] ${
                      own
                        ? "rounded-2xl rounded-br-md bg-[var(--accent)]/12 text-[var(--text)]"
                        : "rounded-2xl rounded-bl-md border border-[var(--border)] bg-[var(--surface)] shadow-sm"}`}>
                    {m.body}
                  </div>
                )}
                {m.sender === "ai" && (
                  <p className={`mt-1 flex flex-wrap items-center gap-1.5 ${own ? "justify-end" : ""}`}>
                    <Pill tone="blue">AI 回答</Pill>
                    {m.sourceRef && <span className="text-[11px] text-[var(--dim)]">依据：{m.sourceRef}</span>}
                  </p>
                )}
                {orderNo && m.kind !== "image" && (
                  <p className={`mt-1 flex items-center gap-1.5 text-xs text-[var(--dim)] ${own ? "justify-end" : ""}`}>
                    <span>{t.orderNoLabel} {orderNo}</span>
                    <button className="rounded-full bg-[var(--surface2)] px-2 py-0.5 font-medium text-[var(--accent)]"
                      aria-label={t.copyOrder(orderNo)} onClick={() => copyOrder(orderNo)}>
                      {t.docsCopy}
                    </button>
                  </p>
                )}
                {m.deliveryStatus === "failed" && (
                  <p className={`mt-1 flex items-center gap-2 text-xs font-medium text-red-600 ${own ? "justify-end" : ""}`} role="alert">
                    <span>{t.notDelivered(m.failureReason || t.sendFail)}</span>
                    {onRetry && (
                      <button className="rounded-full bg-red-500/10 px-2.5 py-0.5 font-semibold text-red-600"
                        aria-label={`${t.retrySend}：${m.body.slice(0, 20)}`} onClick={() => onRetry(m.id)}>
                        {t.retrySend}
                      </button>
                    )}
                  </p>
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
      {lightbox && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4" role="dialog" aria-label="图片大图"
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
  const seq = useRef(0);
  const sendFile = (file: File) => {
    if (conversationId == null) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
      toast("仅支持 JPG、PNG、WebP、GIF 图片"); return;
    }
    if (file.size > 5 * 1024 * 1024) { toast("图片不能超过 5MB，请换一张较小的图片"); return; }
    const id = ++seq.current;
    const url = URL.createObjectURL(file);
    const attempt = () => {
      setPending((list) => list.map((x) => x.id === id ? { ...x, status: "sending" as const } : x));
      void (async () => {
        try {
          const { dataBase64, mimeType } = await fileToBase64(file);
          await api.sendImageMessage({
            conversationId, senderRole: role, dataBase64,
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
    void api.sendImageMessage({ conversationId, senderRole: role, sticker: key })
      .then(() => invalidate())
      .catch((e: unknown) => toast(e instanceof Error && e.message ? e.message : "表情发送失败，请重试"));
  };
  return { pending, sendFile, sendSticker };
}

/* 输入框工具区：桌面工具栏常驻（表情/图片/转账/红包/快捷回复/通话），
   移动端收进「+」抽屉（表情按钮常驻）；转账/红包输金额留言、二次确认后发出，
   未配置支付渠道入口置灰并明示。 */
function ComposerTools({ conversationId, role, peerName, toast, invalidate, imageSender,
  onQuickReply, onCall }: {
  conversationId: number | null; role: "visitor" | "agent"; peerName: string;
  toast: (t: string) => void; invalidate: () => void;
  imageSender: ReturnType<typeof useImageSender>;
  onQuickReply?: () => void; onCall: (type: "voice" | "video") => void;
}) {
  const [panel, setPanel] = useState<"none" | "sticker" | "plus" | "transfer" | "redpacket">("none");
  const [amount, setAmount] = useState("");
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [payError, setPayError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const payQ = useQuery({
    queryKey: ["payStatus"], queryFn: () => api.getPayStatus({}),
    refetchInterval: 15000,
  });
  const payConfigured = payQ.data?.configured ?? false;
  const sendTransfer = useMutation({
    mutationFn: (kind: "transfer" | "redpacket") => api.createChatTransfer({
      conversationId: conversationId ?? 0, kind,
      amount: Number(amount), message: message.trim(), senderRole: role,
    }),
    onSuccess: (_r, kind) => {
      toast(kind === "redpacket" ? "红包已发出，等待对方领取" : "转账已发出，等待对方领取");
      setPanel("none"); setAmount(""); setMessage(""); setConfirming(false); setPayError("");
      invalidate();
    },
    onError: (e) => setPayError(e instanceof Error && e.message ? e.message : "发送失败，请重试"),
  });
  const openPay = (kind: "transfer" | "redpacket") => {
    setPanel(kind); setConfirming(false); setPayError("");
  };
  const validatePay = (kind: "transfer" | "redpacket"): string => {
    const value = Number(amount);
    if (!amount.trim() || !Number.isFinite(value) || value <= 0) return "请输入大于 0 的金额";
    if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) return "金额最多保留两位小数";
    if (kind === "redpacket" && value > 200) return "红包单笔上限 200 元，请调整金额";
    if (kind === "transfer" && value > 5000) return "转账单笔上限 5000 元，请调整金额";
    return "";
  };
  const toolBtn = "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1.5 text-[11px] text-[var(--dim)] transition-colors hover:bg-[var(--surface2)] hover:text-[var(--accent)] disabled:opacity-45 md:min-h-9 md:flex-row md:gap-1 md:px-2.5 md:text-xs";
  const tools: { key: string; label: string; icon: string; disabled?: boolean; onClick: () => void }[] = [
    { key: "sticker", label: "表情", icon: "smile", onClick: () => setPanel(panel === "sticker" ? "none" : "sticker") },
    { key: "image", label: "图片", icon: "image", onClick: () => { setPanel("none"); fileRef.current?.click(); } },
    { key: "transfer", label: "转账", icon: "swap", disabled: !payConfigured, onClick: () => openPay("transfer") },
    { key: "redpacket", label: "红包", icon: "envelope", disabled: !payConfigured, onClick: () => openPay("redpacket") },
    ...(onQuickReply ? [{ key: "quick", label: "快捷回复", icon: "bolt", onClick: () => { setPanel("none"); onQuickReply(); } }] : []),
    { key: "voice", label: "语音通话", icon: "phone", onClick: () => { setPanel("none"); onCall("voice"); } },
    { key: "video", label: "视频通话", icon: "video", onClick: () => { setPanel("none"); onCall("video"); } },
  ];
  const payKind = panel === "transfer" || panel === "redpacket" ? panel : null;
  return (
    <div>
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden"
        aria-label="选择要发送的图片"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) imageSender.sendFile(f); }} />
      {/* 桌面工具栏常驻 */}
      <div className="mb-1.5 hidden flex-wrap items-center gap-0.5 md:flex" role="toolbar" aria-label="聊天工具">
        {tools.map((tool) => (
          <button key={tool.key} className={toolBtn} disabled={tool.disabled} title={tool.label}
            aria-label={tool.disabled ? `${tool.label}（未配置支付渠道，请先在后台配置）` : tool.label}
            aria-expanded={tool.key === "sticker" ? panel === "sticker" : undefined}
            onClick={tool.onClick}>
            <Icon name={tool.icon} size={18} /><span className="max-xl:hidden">{tool.label}</span>
          </button>
        ))}
        {!payConfigured && !payQ.isLoading && (
          <span className="ml-1 text-[11px] text-[var(--dim)] max-xl:hidden">未配置支付渠道，请先在后台配置</span>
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
              aria-label={tool.disabled ? `${tool.label}（未配置支付渠道，请先在后台配置）` : tool.label}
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
                <strong className="num">¥{Number(amount).toFixed(2)}</strong>
                {message.trim() ? <>，留言「{message.trim()}」</> : null}？
              </p>
              <p className="text-xs text-[var(--dim)]">对方领取后由管理员执行打款；24 小时未领取将自动退回。</p>
              {payError && <p className="text-sm text-red-600" role="alert">{payError}</p>}
              <div className="flex gap-2">
                <button className={`${ghostCls} flex-1`} onClick={() => setConfirming(false)}>返回修改</button>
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
                  setConfirming(true);
                }}>下一步</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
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

  const cleanupMedia = () => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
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
          payload: JSON.stringify(event.candidate.toJSON()),
        }).catch(() => { /* 信令失败由状态轮询兜底提示 */ });
      }
    };
    if (localVideoRef.current) localVideoRef.current.srcObject = stream;
    return pc;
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
          payload: JSON.stringify(answer),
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
        conversationId, type, callerRole: role,
      });
      handledCallRef.current = record.id;
      cursorRef.current = 0;
      setCall(record); setPhase("outgoing"); setWaited(0);
      const pc = setupPeer(record, stream);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await api.sendCallSignal({
        sessionId: record.id, sender: role, kind: "offer",
        payload: JSON.stringify(offer),
      });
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
      const { call: accepted } = await api.acceptCall({ sessionId: record.id });
      handledCallRef.current = record.id;
      cursorRef.current = 0;
      setCall(accepted); setPhase("active");
      setupPeer(accepted, stream);
      invalidate();
    } catch (e) {
      cleanupMedia();
      toast(e instanceof Error && e.message ? e.message : "接听失败，请重试");
      setCall(null); setPhase("idle");
    }
  };
  useEffect(() => {
    if (!autoAccept || phaseRef.current !== "idle") return;
    void api.listCallHistory({ conversationId: conversationId ?? 0 }).then(({ items }) => {
      const record = items.find((x) => x.id === autoAccept.callId && x.status === "ringing");
      if (record) void acceptIncoming(record);
    }).catch(() => { /* 来电已结束时静默 */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAccept?.nonce]);

  const rejectIncoming = async () => {
    const record = callRef.current;
    setCall(null); setPhase("idle"); setError("");
    if (record) {
      try { await api.rejectCall({ sessionId: record.id }); } catch { /* 已结束则忽略 */ }
      handledCallRef.current = record.id;
      invalidate();
    }
  };
  const hangup = async () => {
    const record = callRef.current;
    if (record) {
      void api.sendCallSignal({ sessionId: record.id, sender: role, kind: "bye", payload: "" })
        .catch(() => { /* 对方靠状态轮询感知挂断 */ });
      try { await api.endCall({ sessionId: record.id }); } catch { /* 已结束则忽略 */ }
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
        const { items } = await api.listCallHistory({ conversationId });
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
          fromRole: role === "agent" ? "visitor" : "agent",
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
            void api.endCall({ sessionId: record.id }).catch(() => { /* 已结束则忽略 */ });
          }
          finishLocal("对方未接听，可转文字留言");
        }
        if (phase === "incoming" && seconds >= 65) {
          if (callRef.current) handledCallRef.current = callRef.current.id;
          setCall(null); setPhase("idle");
          toast("未接来电已记为未接听");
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
        <p className="pb-2 text-center text-[11px] text-white/50">
          通话经浏览器点对点连接；麦克风/摄像头受限时将如实提示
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
      {q.isLoading ? <p className="text-sm text-[var(--dim)]">通话记录加载中…</p>
        : q.isError ? <p className="text-sm text-[var(--dim)]">通话记录加载失败，请稍后重试。</p>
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
    </div>
  );
}

/* AI 会话摘要卡片（会话关闭后出现在客户资料区）：要点 / 待办 / 情绪三段展示，
   客服可编辑保存（updateAiSummary）；没有摘要时如实显示暂无，可手动补写。 */
function AiSummaryCard({ conv, toast, invalidate }: {
  conv: Conv; toast: (t: string) => void; invalidate: () => void;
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
        {!editing && (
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
            <dd>{quality.resolved == null
              ? <Pill tone="gray">未判定</Pill>
              : quality.resolved ? <Pill tone="green">已解决</Pill> : <Pill tone="amber">未解决</Pill>}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--dim)]">客户情绪</dt>
            <dd><Pill tone={sentimentTone}>{sentimentLabel}</Pill></dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--dim)]">服务评分</dt>
            <dd className="font-semibold num">{quality.qualityScore != null ? `${quality.qualityScore} / 5` : "未评分"}</dd>
          </div>
          <div className="flex items-start justify-between gap-2">
            <dt className="shrink-0 text-[var(--dim)]">敏感词</dt>
            <dd className="min-w-0 text-right">
              {quality.sensitiveHits
                ? <span className="font-medium text-[var(--danger)]">命中：{quality.sensitiveHits}</span>
                : "无命中"}
            </dd>
          </div>
        </dl>
      )}
    </section>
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
  const [groupName, setGroupName] = useState("");
  const [agentName, setAgentName] = useState("");
  const [reason, setReason] = useState("");
  const [summary, setSummary] = useState("");
  const [todo, setTodo] = useState("");
  const [error, setError] = useState("");
  const group = skillGroups.find((g) => g.name === groupName);
  const candidateOf = (name: string) => candidates.find((c) => c.agent.name === name);
  const agentOptions = group
    ? group.members.map((name) => candidateOf(name) ?? {
        agent: { name, group: group.name, online: false, account: "", presence: "offline" as const, enabled: true, capacity: 5 },
        load: 0, blockedReason: "离线",
      })
    : candidates;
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
    if (!summary.trim()) { setError("请填写一句话摘要，让接手客服快速了解情况"); return; }
    setError("");
    submit.mutate();
  };
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-4 sm:items-center"
      role="dialog" aria-modal="true" aria-label="转接会话">
      <div className="scrollthin max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-2xl bg-[var(--surface)] p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold">转接会话</h2>
          <button aria-label="关闭转接面板" className="px-2 text-xl leading-none text-[var(--dim)]" onClick={onClose}>×</button>
        </div>
        <p className="mt-1 text-sm text-[var(--dim)]">将 {conv.visitorName} 的会话转给其他技能组或客服，交接信息会随会话一起过去。</p>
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
              <p className="mt-1 text-xs text-[var(--dim)]">该组暂无成员，转接后进公共池，任意客服可接手。</p>
            )}
          </Field>
          <Field label="转接原因（必填）">
            <select aria-label="转接原因" className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)}>
              <option value="">请选择转接原因</option>
              {TRANSFER_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          <Field label="一句话摘要（必填）">
            <input {...FIELDS.transferConversation.summary} aria-label="转接摘要" className={inputCls}
              placeholder="如：客户要退已拆封商品，需售后确认政策"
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
function Workbench({ conversations, settings, currentUser, selected, setSelected, goVisitor, goSettings, goMine, notifications, setNotifications, liveAlert, setLiveAlert, toast, invalidate }: {
  conversations: Conv[]; settings: Settings; currentUser: CurrentUser; selected: number | null;
  setSelected: (id: number | null) => void; goVisitor: () => void; goSettings: () => void; goMine: () => void;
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
  const [showDemo, setShowDemo] = useState(false);
  const [simulateFailure, setSimulateFailure] = useState<"none" | "blocked" | "platform">("none");
  const [acceptAlert, setAcceptAlert] = useState<{ title: string; body: string } | null>(null);
  // 默认视为已连接，只在浏览器发出 offline 事件时才显示断开（沙箱环境 navigator.onLine 不可靠）
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  const [draft, setDraft] = useState("");
  const [showPhrases, setShowPhrases] = useState(false);
  const [personalPhrase, setPersonalPhrase] = useState({ title: "", body: "" });
  const [phraseScope, setPhraseScope] = useState<PhraseScopeFilter>("all");
  const [showProfile, setShowProfile] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  // 手机端转接摘要默认收起（只露原因+原问题一行），点开看完整摘要；桌面端始终展开
  const [handoffExpanded, setHandoffExpanded] = useState(false);
  // 对话列表分桶（我的/等待中/全部/已暂停/已关闭）与标签筛选：桶存入既有筛选持久化，
  // 标签为本次会话内筛选，点已选标签取消
  const bucket: ConvBucket = (CONV_BUCKETS as readonly string[]).includes(filter)
    ? filter as ConvBucket : "all";
  const [tagFilter, setTagFilter] = useState("");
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
  /* 全局来电检测：扫描最近真实会话的响铃中通话（当前会话由 CallManager 直接弹），
     其他会话来电先弹全局提示，接听时切到该会话再接通 */
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      const candidates = conversations.filter((c) => !c.isDemo && c.status !== "closed" && c.id !== selected).slice(0, 12);
      for (const candidate of candidates) {
        try {
          const { items } = await api.listCallHistory({ conversationId: candidate.id });
          const ringing = items.find((x) => x.status === "ringing" && x.callerRole === "visitor");
          if (ringing && !stopped) {
            setIncomingElsewhere((prev) => prev?.call.id === ringing.id ? prev : { convId: candidate.id, call: ringing });
            return;
          }
        } catch { /* 单个会话查询失败不影响其余检测 */ }
      }
      if (!stopped) setIncomingElsewhere(null);
    };
    void tick();
    const timer = setInterval(() => void tick(), 4000);
    return () => { stopped = true; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations.length, selected]);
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
  // 侧栏 208px（md 起）+ 档案栏 288px（lg 起且展开时）之外按 480px 钳制列表宽；
  // 聊天区至少 480px 只在 1280px 及以上视口成立，1024–1215px 视口下不成立
  const sidebarW = viewportW >= 768 ? 208 : 0;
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
    setShowMenu(false); setShowProfile(false); setDraft(""); setShowPhrases(false);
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
  const visiblePhrases = filterPhrasesByScope(allPhrases, phraseScope);
  // 当前对话打开且页面在前台时 3 秒轮询，后台放宽到 12 秒，切回立即拉取
  const pageVisible = usePageVisible();
  const detailVisible = pageVisible && selected != null;
  const detailQ = useQuery({
    queryKey: ["conversation", selected], enabled: selected != null,
    queryFn: () => api.getConversation({ id: selected ?? 0 }),
    refetchInterval: messagePollInterval(pageVisible, selected != null),
    refetchIntervalInBackground: true,
  });
  useRefetchOnVisible(detailVisible, () => { if (!detailQ.isFetching) void detailQ.refetch(); });
  const conv = detailQ.data?.conversation ?? conversations.find((c) => c.id === selected) ?? null;
  const messages = detailQ.data?.messages ?? [];
  const latestTransfer = detailQ.data?.latestTransfer ?? null;
  // 今日概览条：今日对话 / 等待中 / 待处理工单用 stats 真实数据（全部范围口径），
  // 已暂停用对话列表真实计数（stats 无此项）；没有数据就是 0，不编造
  const overviewQ = useQuery({
    queryKey: ["stats", "all"],
    queryFn: () => api.stats({ range: "all", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai" }),
    refetchInterval: 10000,
  });
  // 分桶列表：bucket + tag 走服务端筛选，渠道/关键词/演示开关在前端叠加（与计数同口径）
  const bucketQ = useQuery({
    queryKey: ["conversations", bucket, tagFilter],
    queryFn: () => api.listConversations({ bucket, tag: tagFilter }),
    refetchInterval: messagePollInterval(pageVisible, true),
    refetchIntervalInBackground: true,
  });
  useRefetchOnVisible(pageVisible, () => { if (!bucketQ.isFetching) void bucketQ.refetch(); });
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

  const send = useMutation({
    mutationFn: (body: string) => api.agentSend({
      conversationId: selected ?? 0, body, agentName: currentUser.agentName, simulateFailure,
    }),
    onSuccess: (r) => {
      setDraft("");
      if (!r.delivered) toast(t.notDelivered(r.failureReason));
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
    onSuccess: (r) => { toast(r.delivered ? t.accepted : t.notDelivered(r.failureReason)); invalidate(); },
    onError: () => toast(t.sendFail),
  });
  const update = useMutation({
    mutationFn: (args: Parameters<typeof api.updateConversation>[0]) => api.updateConversation(args),
    onSuccess: invalidate,
    onError: (e) => toast(e instanceof Error && e.message ? e.message : t.opFail),
  });
  const autoAssign = useMutation({
    mutationFn: (conversationId: number) => api.autoAssign({ conversationId }),
    onSuccess: (r) => { toast(r.message); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : t.opFail),
  });
  const setMember = useMutation({
    mutationFn: (args: { name: string; level: number }) => api.setMemberLevel(args),
    onSuccess: () => { toast("会员等级已保存"); invalidate(); },
    onError: () => toast(t.opFail),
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
  const toTicket = useMutation({
    mutationFn: (c: Conv) => api.saveTicket({
      title: t.ticketTitle(c.visitorName), description: c.lastMessage || t.ticketDescFallback,
      contact: c.contact, priority: "普通", status: "待处理", conversationId: c.id,
    }),
    onSuccess: () => { toast(t.ticketCreated); invalidate(); },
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
  // 交接卡片接手 / 拒绝（拒绝须填原因，服务端自动回落原客服）
  const acceptTransfer = useMutation({
    mutationFn: (recordId: number) => api.acceptTransfer({ recordId }),
    onSuccess: () => { toast("已接手该会话"); setRejecting(false); invalidate(); },
    onError: (e) => { toast(e instanceof Error && e.message ? e.message : "接手失败，请重试"); invalidate(); },
  });
  const rejectTransfer = useMutation({
    mutationFn: (v: { recordId: number; reason: string }) => api.rejectTransfer(v),
    onSuccess: () => { toast("已拒绝转接，会话回落原客服"); setRejecting(false); setRejectReason(""); invalidate(); },
    onError: (e) => { toast(e instanceof Error && e.message ? e.message : "拒绝失败，请重试"); invalidate(); },
  });
  // AI 建议回复：只填入输入框待客服确认，永不自动发送
  const suggest = useMutation({
    mutationFn: () => api.suggestReply({ conversationId: selected ?? 0, draft: draft.trim() }),
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "AI 建议生成失败，请手动回复"),
  });
  // AI 润色草稿：成功替换为润色结果待确认，失败保留原文
  const polish = useMutation({
    mutationFn: (text: string) => api.polishReply({ text }),
    onSuccess: (r) => {
      if (r.polished) { setDraft(r.text); toast("已润色，请确认后再发送"); }
      else toast("润色未成功，已保留原文");
    },
    onError: () => toast("润色未成功，已保留原文"),
  });

  // 工作台扩展 postMessage: channel=juzhong-extension, type=sendMessage
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { channel?: string; type?: string; conversationId?: number; text?: string } | null;
      if (d?.channel === "juzhong-extension" && d.type === "sendMessage" && d.text && d.conversationId) {
        void api.agentSend({ conversationId: d.conversationId, body: d.text, agentName: currentUser.agentName })
          .then(() => { toast(t.extSent); invalidate(); });
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [t, toast, invalidate]);

  // 对话列表默认隐藏演示数据（可开关显示）；筛选计数只统计当前可见行
  //（演示开关 + 搜索都算在内），点哪个筛选，计数就等于列表里看到的行数
  const demoCount = conversations.filter((c) => c.isDemo).length;
  const visibleConversations = conversations.filter((c) => showDemo || !c.isDemo);
  const keyword = search.trim().toLowerCase();
  const searchedVisible = visibleConversations.filter((c) =>
    channelMatches(channelFilter, c.channel) &&
    (!keyword || [c.visitorName, c.lastMessage, c.searchText, c.tags, c.contact, c.channel]
      .some((field) => field.toLowerCase().includes(keyword))));
  // 分桶列表行来自服务端 bucket+tag 筛选，再叠加演示开关/渠道/关键词（与桶计数同口径）；
  // 分桶数据未返回时先用全量列表按同一规则兜底，避免列表闪空
  const inBucket = (c: Conv, b: ConvBucket) => b === "all" ? true
    : b === "mine" ? c.assignee === currentUser.agentName && c.status !== "closed"
    : c.status === b;
  const bucketRows = bucketQ.data?.conversations ?? conversations.filter((c) => inBucket(c, bucket));
  const filtered = bucketRows.filter((c) =>
    (showDemo || !c.isDemo) && channelMatches(channelFilter, c.channel) &&
    (!tagFilter || splitTags(c.tags).includes(tagFilter)) &&
    (!keyword || [c.visitorName, c.lastMessage, c.searchText, c.tags, c.contact, c.channel]
      .some((field) => field.toLowerCase().includes(keyword))));
  // 每个桶的真实计数：当前可见范围（演示开关 + 渠道 + 关键词）内按桶规则计数
  const bucketCount = (b: ConvBucket) => searchedVisible.filter((c) => inBucket(c, b)).length;
  // 标签 chips：从当前可见会话的标签自动汇总（带计数），点选按 tag 筛选，再点取消
  const tagChips = [...visibleConversations.reduce((map, c) => {
    for (const tag of splitTags(c.tags)) map.set(tag, (map.get(tag) ?? 0) + 1);
    return map;
  }, new Map<string, number>()).entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  // 顶栏待接入/AI 计数与侧栏、底栏角标同一口径：只算真实对话，不含演示数据
  const counts = (s: string) => conversations.filter((c) => !c.isDemo && c.status === s).length;
  // 手机与桌面同一组分桶：我的 / 等待中 / 全部 / 已暂停 / 已关闭（均带真实计数）
  const filterTabs: [ConvBucket, string][] = [
    ["mine", `我的 ${bucketCount("mine")}`],
    ["waiting", `等待中 ${bucketCount("waiting")}`],
    ["all", `全部 ${bucketCount("all")}`],
    ["snoozed", `已暂停 ${bucketCount("snoozed")}`],
    ["closed", `已关闭 ${bucketCount("closed")}`],
  ];

  const me = currentUser.agentName;
  const memberLevelName = (c: Conv) =>
    settings.memberLevelNames[settings.memberLevels[c.visitorName] ?? 0] ?? settings.memberLevelNames[0] ?? "普通";
  const memberLevel = (c: Conv) => c.memberId
    ? `会员 ${c.memberId} · ${memberLevelName(c)}`
    : (settings.memberLevels[c.visitorName] ?? 0) > 0 ? `会员·${memberLevelName(c)}` : memberLevelName(c);
  // 坐席分配候选：按在线状态与当前接待量排序，离线/停用/接满不可选
  const seatLoadOf = (name: string) => conversations
    .filter((c) => !c.isDemo && c.status === "active" && c.assignee === name).length;
  const transferCandidates = [...settings.agents].map((a) => {
    const load = seatLoadOf(a.name);
    const blockedReason = !a.enabled ? "已停用" : a.presence === "offline" ? "离线" : load >= a.capacity ? "接待已满" : "";
    return { agent: a, load, blockedReason };
  }).sort((x, y) => {
    const rank = (v: typeof x) => v.blockedReason ? 2 : v.agent.presence === "busy" ? 1 : 0;
    return rank(x) - rank(y) || (x.load / x.agent.capacity) - (y.load / y.agent.capacity);
  });
  const onlineSeats = settings.agents.filter((a) => a.enabled && a.presence !== "offline").length;
  const mySeat = settings.agents.find((a) => a.name === me);
  const mySeatOffline = !mySeat || mySeat.presence === "offline";
  const seatsFullNow = onlineSeats >= settings.seatLimit;
  const customerConvCount = (c: Conv) => conversations.filter((x) =>
    !x.isDemo && x.visitorName === c.visitorName && (c.contact ? x.contact === c.contact : true)).length;
  const accountBlocked = settings.accountStatus === "expired" || settings.accountStatus === "seatsFull";
  const accountBannerText = settings.accountStatus === "expired" ? t.accountExpired
    : settings.accountStatus === "seatsFull" ? t.accountSeatsFull
    : settings.accountStatus === "expiring" ? t.accountExpiring : t.accountTrial;
  const accountBannerCls = settings.accountStatus === "expired"
    ? "bg-red-500/10 text-red-700 dark:text-red-300"
    : settings.accountStatus === "seatsFull"
      ? "bg-purple-500/10 text-purple-700 dark:text-purple-300"
      : settings.accountStatus === "expiring"
        ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
        : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  const importantUnread = notifications.find((n) => n.important && !n.read);
  const handleAccept = (c: Conv) => {
    // 已被他人接入：弹出明确提示，不静默抢走
    if (c.status === "active" && c.assignee && c.assignee !== me) {
      setAcceptAlert({ title: t.alreadyAcceptedTitle, body: `已被 ${c.assignee} 接入` });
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
            <MemberBadge settings={settings} name={conv.visitorName} memberId={conv.memberId} />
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
        <div className="flex justify-between"><dt className="text-[var(--dim)]">{t.pfStatus}</dt><dd style={{ color: STATUS_COLOR[conv.status] }} className="font-medium">{t.status[conv.status]}</dd></div>
        <div className="flex justify-between"><dt className="text-[var(--dim)]">{t.pfAssignee}</dt><dd>{conv.assignee || t.pfAiUnassigned}</dd></div>
        <div className="flex justify-between"><dt className="text-[var(--dim)]">{t.pfGroup}</dt><dd>{conv.routingGroup || t.pfNotSet}</dd></div>
        <div className="flex justify-between"><dt className="text-[var(--dim)]">{t.pfSource}</dt><dd className="max-w-[55%] truncate">{conv.sourcePage || "—"}</dd></div>
        <div className="flex justify-between"><dt className="text-[var(--dim)]">{t.pfSatisfaction}</dt><dd>{conv.satisfaction ? `${"★".repeat(conv.satisfaction)} ${conv.satisfaction}/5` : t.pfNotRated}</dd></div>
        <div className="flex justify-between"><dt className="text-[var(--dim)]">{t.pfStart}</dt><dd>{fmtTime(conv.createdAt, locale)}</dd></div>
      </dl>
      <Field label="会员等级">
        <select aria-label={`${conv.visitorName}会员等级`} className={inputCls}
          value={settings.memberLevels[conv.visitorName] ?? 0}
          onChange={(e) => setMember.mutate({ name: conv.visitorName, level: Number(e.target.value) })}>
          {settings.memberLevelNames.map((name, i) => <option key={i} value={i}>{name}</option>)}
        </select>
      </Field>
      {conv.memberId && <p className="text-xs text-[var(--dim)]">会员标识：{conv.memberId}</p>}
      <ProfileEditor key={conv.id} conv={conv} onSave={(tags, note) => update.mutate({ id: conv.id, tags, note }, { onSuccess: () => toast(t.profileSaved) })} />
      {/* 会话关闭后显示 AI 摘要卡片；质检卡片常驻资料区，无记录显示暂无质检 */}
      {conv.status === "closed" && <AiSummaryCard conv={conv} toast={toast} invalidate={invalidate} />}
      <AiQualityCard conversationId={conv.id} />
      <CallHistory conversationId={conv.id} />
      <button className={`${ghostCls} w-full`} disabled={toTicket.isPending} onClick={() => toTicket.mutate(conv)}>{t.toTicket}</button>
      <div>
        <p className="mb-2 text-xs font-medium text-[var(--dim)]">{t.extDemo}</p>
        <iframe title={t.extTitle} sandbox="allow-scripts" className="h-36 w-full rounded-lg border border-[var(--border)] bg-white"
          srcDoc={`<body style="font-family:sans-serif;margin:10px;font-size:13px;color:#1a2233">
            <p style="margin:0 0 8px">${t.extContext(conv.id, conv.visitorName.replace(/[<>&"']/g, ""))}</p>
            <input id="t" value="${t.extDefault}" style="width:100%;padding:7px;border:1px solid #ddd;border-radius:6px;box-sizing:border-box;font-size:16px"/>
            <button onclick="parent.postMessage({channel:'juzhong-extension',type:'sendMessage',conversationId:${conv.id},requestId:'req-1',text:document.getElementById('t').value},'*')"
              style="margin-top:8px;padding:7px 14px;background:#2563eb;color:#fff;border:0;border-radius:6px">${t.extSend}</button></body>`} />
      </div>
    </div>
  );

  return (
    <div className={`flex flex-col md:h-screen ${selected != null ? "h-[100dvh]" : "h-[calc(100dvh-3.75rem)]"}`}>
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
      {/* 账号状态条 */}
      <div role="status" className={`px-4 py-1.5 text-[13px] font-medium ${accountBannerCls} ${selected != null ? "max-md:hidden" : ""}`}>
        {accountBannerText}
      </div>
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
              {overviewQ.isLoading && value == null ? "…" : value ?? 0}
            </p>
          </div>
        ))}
      </section>

      <div className="flex min-h-0 flex-1">
        {/* 对话列表 */}
        <section aria-label={t.convList} style={{ "--list-w": `${effectiveListWidth}px` } as CSSProperties}
          className={`w-full shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)] sm:w-[var(--list-w)] ${selected != null ? "hidden sm:flex" : "flex"}`}>
          <div className="space-y-2 border-b border-[var(--border)] p-3">
            <p role="status" className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
              <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${online ? "bg-green-500" : "bg-red-500"}`} />
              {online ? t.connectedLine(counts("waiting")) : t.offlineLine}
            </p>
            <input aria-label={t.searchConv} className={`${inputCls} max-md:h-10 max-md:rounded-full max-md:border-transparent max-md:bg-[var(--surface2)] max-md:px-4 max-md:text-base`} placeholder={t.searchConvPh} value={search} onChange={(e) => setSearch(e.target.value)} />
            {/* 分桶切换：桌面胶囊换行，移动端横向可滚动 */}
            <div className="scrollx-hide -mx-1 flex gap-1.5 overflow-x-auto px-1 md:flex-wrap md:overflow-visible" role="tablist" aria-label="对话分桶">
              {filterTabs.map(([k, label]) => (
                <button key={k} role="tab" aria-selected={bucket === k} onClick={() => setFilter(k)}
                  className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-xs max-md:min-h-9 max-md:px-3 max-md:text-[13px] ${bucket === k ? "bg-[var(--accent)] font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>{label}</button>
              ))}
            </div>
            <div className="scrollx-hide -mx-1 flex gap-1.5 overflow-x-auto px-1" role="tablist" aria-label={t.channelFilterAria}>
              {([["all", t.allChannels], ["网站", t.channels["网站"] ?? "网站"], ["微信", t.channelWechat], ["APP", "APP"], ["对话链接", t.channels["对话链接"] ?? "对话链接"]] as [string, string][]).map(([k, label]) => (
                <button key={k} role="tab" aria-selected={channelFilter === k} onClick={() => setChannelFilter(k)}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${channelFilter === k ? "bg-[var(--navy)] font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>{label}</button>
              ))}
            </div>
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
              <p className="px-4 py-10 text-center text-sm text-[var(--dim)]">正在加载对话…</p>
            ) : filtered.length === 0 ? (
              <Empty image={emptyChatPng} imageAlt="小聚聊天空状态" text={conversations.length === 0 ? t.noConv
                : tagFilter ? `没有带「${tagFilter}」标签的对话，点标签可取消筛选。`
                : !showDemo && demoCount > 0 && visibleConversations.length === 0 && !search ? t.noRealConvDemoHidden
                : t.noConvFilter}
                action={conversations.length === 0 ? (
                  <div className="flex gap-2">
                    <button className={btnCls} onClick={goVisitor}>{t.goVisitorTry}</button>
                    {currentUser.role === "admin" && <button className={ghostCls} disabled={demo.isPending} onClick={() => demo.mutate()}>{t.loadDemo}</button>}
                  </div>) : undefined} />
            ) : filtered.map((c) => (
              <button key={c.id} onClick={() => setSelected(c.id)}
                className={`flex w-full items-center gap-3 border-b border-[var(--border)] px-4 py-3 text-left transition-colors active:bg-[var(--surface2)] sm:items-start sm:px-3.5 sm:py-3 ${selected === c.id ? "bg-[var(--surface2)]" : ""}`}>
                <span className="relative shrink-0">
                  <Avatar name={c.visitorName} size={48} className="max-md:rounded-[14px]" />
                  {c.unread > 0 && <span className="absolute -right-1.5 -top-1.5 min-w-5 rounded-full bg-red-500 px-1 text-center text-[11px] font-bold leading-5 text-white num sm:hidden">{c.unread}</span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="truncate text-[15px] font-semibold sm:text-sm">{c.visitorName}</span>
                    <MemberBadge settings={settings} name={c.visitorName} memberId={c.memberId} />
                    <span className="hidden shrink-0 rounded px-1 text-[10px] font-medium text-white sm:inline" style={{ background: STATUS_COLOR[c.status] }}>{t.status[c.status]}</span>
                    {c.isDemo && <DemoBadge />}
                    <span className="ml-auto shrink-0 text-[11px] text-[var(--dim)] num">{fmtTime(c.updatedAt, locale)}</span>
                  </span>
                  <span className="mt-1 flex items-center gap-1.5 text-[13px] text-[var(--dim)] sm:mt-0.5 sm:text-xs">
                    <span className="shrink-0 rounded bg-[var(--surface2)] px-1.5 py-0.5 text-[10px] font-medium">{t.channels[c.channel] ?? c.channel}</span>
                    <span className="shrink-0 font-medium sm:hidden" style={{ color: STATUS_COLOR[c.status] }}>{t.status[c.status]}</span>
                    <span className="truncate">{c.lastMessage || t.noMessage}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-[var(--dim)]">
                    {t.keyInfo}：{t.keyInfoLine(t.channels[c.channel] ?? c.channel, memberLevel(c), fmtTime(c.updatedAt, locale))}
                  </span>
                  {c.status === "snoozed" && (
                    <span className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--dim)]">
                      <Pill tone="violet">已暂停</Pill>
                      {c.snoozedUntil && <span className="num">{fmtTime(c.snoozedUntil, locale)} 回流</span>}
                    </span>
                  )}
                </span>
                {c.unread > 0 && <span className="mt-1 hidden shrink-0 rounded-full bg-red-500 px-1.5 text-[11px] font-bold text-white num sm:block">{c.unread}</span>}
              </button>
            ))}
          </div>
        </section>

        {/* 会话列表拖宽把手（桌面端）：拖动/方向键调整，双击恢复 320px，宽度持久化 */}
        <div role="separator" aria-orientation="vertical" aria-label={t.resizeList}
          aria-valuemin={240} aria-valuemax={420} aria-valuenow={effectiveListWidth} tabIndex={0}
          title={t.resizeList}
          onPointerDown={startListDrag}
          onDoubleClick={() => persistListWidth(320)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              persistListWidth(Math.max(240, Math.min(maxListWidth, effectiveListWidth + (e.key === "ArrowRight" ? 16 : -16))));
            }
          }}
          className={`relative z-10 -mx-[3px] hidden w-1.5 shrink-0 cursor-col-resize touch-none outline-none transition-colors hover:bg-[var(--accent)]/40 focus-visible:bg-[var(--accent)]/50 sm:block ${draggingList ? "bg-[var(--accent)]/50" : ""}`} />

        {/* 聊天区 */}
        <section aria-label={t.convContent} className={`relative min-w-0 flex-1 flex-col bg-[var(--bg)] ${selected == null ? "hidden sm:flex" : "flex"}`}>
          {!conv ? (
            <Empty image={emptyChatPng} imageAlt="小聚聊天空状态" text={t.selectConv} />
          ) : (
            <>
              <div className="relative flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 max-md:flex-nowrap max-md:px-2 max-md:pt-safe-offset-2">
                <button className="shrink-0 px-2 py-1 text-2xl leading-none text-[var(--dim)] sm:hidden" onClick={() => setSelected(null)} aria-label={t.backToList}>‹</button>
                <Avatar name={conv.visitorName} size={32} />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    <span className="truncate">{conv.visitorName}</span>
                    <MemberBadge settings={settings} name={conv.visitorName} memberId={conv.memberId} />
                    <span className="text-xs font-normal" style={{ color: STATUS_COLOR[conv.status] }}>{t.status[conv.status]}</span></p>
                  <p className="truncate text-xs text-[var(--dim)]">{t.channels[conv.channel] ?? conv.channel}{conv.assignee ? ` · ${t.handlingBy(conv.assignee)}` : ""}</p>
                </div>
                <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                  <button aria-label="语音通话" title="语音通话"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--accent)]"
                    onClick={() => setCallRequest({ type: "voice", nonce: Date.now() })}>
                    <Icon name="phone" size={17} />
                  </button>
                  <button aria-label="视频通话" title="视频通话"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--accent)]"
                    onClick={() => setCallRequest({ type: "video", nonce: Date.now() })}>
                    <Icon name="video" size={17} />
                  </button>
                  {(conv.status === "waiting" || conv.status === "bot" || (conv.status === "active" && conv.assignee && conv.assignee !== me)) && (
                    <button className={`${btnCls} shrink-0 max-md:rounded-full max-md:px-4`}
                      onClick={() => handleAccept(conv)}>
                      {t.accept}
                    </button>
                  )}
                  {(conv.status === "waiting" || conv.status === "bot") && (
                    <button className={`${ghostCls} shrink-0 max-md:rounded-full`} disabled={autoAssign.isPending}
                      onClick={() => autoAssign.mutate(conv.id)}>
                      自动分配
                    </button>
                  )}
                  {conv.status !== "closed" && (
                    <button className={`${ghostCls} shrink-0 max-md:hidden`} onClick={() => setShowTransfer(true)}>
                      转接
                    </button>
                  )}
                  {/* 宏下拉：一键执行（回复+标签+指派+改状态），执行后提示结果摘要 */}
                  <label className="sr-only" htmlFor="macro-run">执行宏</label>
                  <select id="macro-run" aria-label="执行宏"
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm max-md:hidden" value=""
                    disabled={runMacro.isPending || macros.length === 0}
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
                    : <button className={`${ghostCls} max-md:hidden`} onClick={() => update.mutate({ id: conv.id, status: "active" })}>{t.reopen}</button>}
                  {/* 双向翻译入口（尚未开通，点击明确提示，不谎称已接通） */}
                  <button className={`${ghostCls} shrink-0 max-xl:hidden`} onClick={() => toast(t.translateSoon)}>{t.translateEntry}</button>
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
                      onClick={() => { setShowMenu(false); toast(t.translateSoon); }}>{t.translateEntry}</button>
                    {conv.status !== "closed" && (
                      <button role="menuitem" className="block w-full px-4 py-2.5 text-left text-[15px] active:bg-[var(--surface2)]"
                        onClick={() => { setShowMenu(false); setShowTransfer(true); }}>转接给技能组 / 客服…</button>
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
                            onClick={() => { setShowMenu(false); update.mutate({ id: conv.id, status: "active" }); }}>{t.reopen}</button>}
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
              {/* 待接手转接交接卡片：接手前先看原因/摘要/待办/客户标签，接手后卡片消失 */}
              {latestTransfer && (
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
                  {rejecting ? (
                    <div className="mt-3 space-y-2">
                      <input {...FIELDS.rejectTransfer.reason} aria-label="拒绝转接原因" className={inputCls}
                        placeholder="拒绝原因（必填），会话将回落原客服"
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
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      <button className={ghostCls} onClick={() => setRejecting(true)}>拒绝</button>
                      <button className={btnCls} disabled={acceptTransfer.isPending}
                        onClick={() => acceptTransfer.mutate(latestTransfer.id)}>
                        {acceptTransfer.isPending ? "接手中…" : "接手"}
                      </button>
                    </div>
                  )}
                </section>
              )}
              {/* 转接摘要只要有记录就可查看，不按对话状态隐藏（bot / 已结束同样能看） */}
              {conv.handoffReason && (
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
                </section>
              )}
              <Thread messages={messages} agentLabel={conv.assignee || me} visitorName={conv.visitorName}
                threadKey={conv.id} toast={toast} onRetry={(id) => retrySend.mutate(id)}
                perspective="agent" transfers={transfersQ.data?.items ?? []}
                transferBusy={claimTransfer.isPending || returnTransfer.isPending}
                onClaimTransfer={(id) => claimTransfer.mutate(id)}
                onReturnTransfer={(id) => returnTransfer.mutate(id)}
                pendingImages={imageSender.pending} />
              <div ref={composerKb.ref} style={composerKb.inset ? { paddingBottom: `calc(${composerKb.inset}px + 0.75rem)` } : undefined}
                className="shrink-0 border-t border-[var(--border)] bg-[var(--surface)] p-3 pb-safe max-md:px-3 max-md:pt-2">
                <ComposerTools conversationId={conv.id} role="agent" peerName={conv.visitorName}
                  toast={toast} invalidate={invalidate} imageSender={imageSender}
                  onQuickReply={() => setShowPhrases(!showPhrases)}
                  onCall={(type) => setCallRequest({ type, nonce: Date.now() })} />
                {showPhrases && (
                  <div className="mb-2 rounded-lg border border-[var(--border)] p-2">
                    {allPhrases.length > 0 && (
                      <div className="mb-1.5 px-1">
                        <PhraseScopeTabs value={phraseScope} onChange={setPhraseScope} items={allPhrases} ariaLabel={t.phraseScopeAria} />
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
                          ? <p className="p-2 text-sm text-[var(--dim)]">{t.noScopedPhrases(phraseScope)}</p>
                          : visiblePhrases.map((p) => (
                            <button key={p.id} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-[var(--surface2)]"
                              onClick={() => { setDraft(p.body); setShowPhrases(false); }}>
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
                            <button key={p.id} onClick={() => setDraft(p.body)}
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
                        <button className="ml-2 font-medium text-[var(--accent)] underline" onClick={() => suggest.mutate()}>重试</button>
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
                              onClick={() => { setDraft(s.text); setShowSuggest(false); }}>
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
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <button className={`${ghostCls} !px-2.5 !py-1.5 text-xs`} aria-expanded={showSuggest}
                    onClick={() => { setShowSuggest(true); suggest.mutate(); }}>
                    AI 建议
                  </button>
                  <button className={`${ghostCls} !px-2.5 !py-1.5 text-xs`}
                    disabled={!draft.trim() || polish.isPending}
                    onClick={() => polish.mutate(draft.trim())}>
                    {polish.isPending ? "润色中…" : "润色"}
                  </button>
                  <label className="text-xs text-[var(--dim)]" htmlFor="simulate-failure">{t.simulateSend}</label>
                  <select id="simulate-failure" aria-label={t.simulateSend}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs"
                    value={simulateFailure} onChange={(e) => setSimulateFailure(e.target.value as typeof simulateFailure)}>
                    <option value="none">{t.simulateNone}</option>
                    <option value="blocked">{t.simulateBlocked}</option>
                    <option value="platform">{t.simulatePlatform}</option>
                  </select>
                </div>
                <div className="flex items-end gap-2">
                  <button className={`${ghostCls} max-md:hidden`} onClick={() => setShowPhrases(!showPhrases)} aria-expanded={showPhrases}>{t.phrases}</button>
                  <textarea {...FIELDS.agentSend.body} aria-label={t.replyAria} className={`${inputCls} max-h-28 flex-1 resize-none max-md:h-11 max-md:rounded-full max-md:border-transparent max-md:bg-[var(--surface2)] max-md:px-4 max-md:py-2.5 max-md:text-base`} rows={2} value={draft}
                    placeholder={t.replyPh} onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (draft.trim()) send.mutate(draft.trim()); } }} />
                  <button className={`${btnCls} max-md:h-11 max-md:shrink-0 max-md:rounded-full max-md:px-5`} disabled={!draft.trim() || send.isPending} onClick={() => send.mutate(draft.trim())}>{t.send}</button>
                </div>
              </div>
            </>
          )}
        </section>

        {/* 客户档案栏（lg 以上三栏的右栏，可收起给聊天区让宽） */}
        <aside aria-label={t.profileAria} className={`hidden w-72 shrink-0 overflow-y-auto border-l border-[var(--border)] bg-[var(--surface)] p-4 ${profileOpen ? "lg:block" : ""}`}>
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-semibold">{t.profileAria}</span>
            <button className={`${ghostCls} !px-2 !py-1 text-xs`} aria-label={t.collapseProfile} onClick={toggleProfilePanel}>
              {t.collapseProfile} ›
            </button>
          </div>
          {conv ? profilePanel : <p className="text-sm text-[var(--dim)]">{t.profileHint}</p>}
        </aside>
      </div>
      {showTransfer && conv && (
        <TransferPanel conv={conv} skillGroups={skillGroups} groupsLoading={skillGroupsQ.isLoading}
          candidates={transferCandidates}
          onClose={() => setShowTransfer(false)} toast={toast} invalidate={invalidate} />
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
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4" role="alertdialog" aria-label={acceptAlert.title}>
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

function ProfileEditor({ conv, onSave }: { conv: Conv; onSave: (tags: string, note: string) => void }) {
  const { t } = useLocale();
  const [tags, setTags] = useState(conv.tags);
  const [note, setNote] = useState(conv.note);
  return (
    <div className="space-y-3">
      <Field label={t.tagsLabel}>
        <input {...FIELDS.updateConversation.tags} aria-label={t.tagsAria} className={inputCls} value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t.tagsPh} />
      </Field>
      <Field label={t.noteLabel}>
        <textarea {...FIELDS.updateConversation.note} aria-label={t.noteLabel} className={`${inputCls} resize-none`} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <button className={btnCls} onClick={() => onSave(tags, note)}>{t.saveProfile}</button>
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
  const [callRequest, setCallRequest] = useState<CallRequest>(null);
  const imageSender = useImageSender(convId, "visitor", toast, invalidate);
  const transfersQ = useQuery({
    queryKey: ["chatTransfers", convId], enabled: convId != null,
    queryFn: () => api.listChatTransfers({ conversationId: convId ?? 0 }),
    refetchInterval: 3000, refetchIntervalInBackground: true,
  });
  const claimTransfer = useMutation({
    mutationFn: (id: number) => api.claimChatTransfer({ transferId: id, claimerRole: "visitor" }),
    onSuccess: () => { toast("已领取，等待打款到账"); invalidate(); },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "领取失败，请重试"),
  });
  const returnTransfer = useMutation({
    mutationFn: (id: number) => api.returnChatTransfer({ transferId: id, role: "visitor" }),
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
    queryFn: () => api.getConversation({ id: convId ?? 0 }),
    refetchInterval: messagePollInterval(pageVisible, sdk.open),
    refetchIntervalInBackground: true,
  });
  useRefetchOnVisible(detailVisible, () => { if (!detailQ.isFetching) void detailQ.refetch(); });
  const conv = detailQ.data?.conversation ?? null;
  const messages = detailQ.data?.messages ?? [];
  // 本地存的对话已被删除/不存在时回到开始咨询表单，不卡在空聊天里
  useEffect(() => {
    if (convId != null && detailQ.isSuccess && detailQ.data.conversation == null) {
      setConvId(null); localStorage.removeItem("visitor-conv");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailQ.isSuccess, convId]);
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

  const start = useMutation({
    mutationFn: () => api.visitorStart({
      visitorName: name.trim() || t.defaultVisitorName, contact, channel,
      sourcePage: t.previewSource, routingGroup: sdk.routing, memberId: memberId.trim(),
    }),
    onSuccess: (r) => {
      setConvId(r.id); localStorage.setItem("visitor-conv", String(r.id));
      emit("conversation:start", String(r.id)); emit("session:started", String(r.id)); invalidate();
    },
    onError: () => toast(t.startFail),
  });
  const send = useMutation({
    mutationFn: (body: string) => api.visitorSend({ conversationId: convId ?? 0, body }),
    onSuccess: (_r, body) => { emit("message", body.slice(0, 40)); invalidate(); },
    onError: () => toast(t.sendFail),
  });
  const doSend = (text: string) => {
    if (!text.trim()) { toast(t.enterMsg); return; }
    if (convId == null) return;
    setDraft("");
    send.mutate(text.trim());
  };
  const endConv = useMutation({
    mutationFn: () => api.updateConversation({ id: convId ?? 0, status: "closed" }),
    onSuccess: () => { emit("conversation:end"); invalidate(); },
  });
  const rate = useMutation({
    mutationFn: (n: number) => api.updateConversation({ id: convId ?? 0, satisfaction: n }),
    onSuccess: () => { setRated(true); emit("rating:submitted"); toast(t.thanksRate); invalidate(); },
  });
  const leave = useMutation({
    mutationFn: () => api.saveTicket({
      title: t.leaveTitle(name.trim() || t.defaultVisitorName), description: leaveText, contact,
      priority: "普通", status: "待处理", conversationId: convId,
    }),
    onSuccess: () => { setShowLeave(false); setLeaveText(""); emit("form:submitted", "留言表单"); toast(t.leaveSubmitted); invalidate(); },
    onError: () => toast(t.leaveFail),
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
          <div role="dialog" aria-label={t.chatWindowAria} ref={chatKb.ref}
            style={chatKb.inset ? { paddingBottom: chatKb.inset } : undefined}
            className={`absolute bottom-24 right-4 flex h-[min(520px,calc(100%-7rem))] w-[min(360px,calc(100%-2rem))] flex-col overflow-hidden rounded-2xl shadow-2xl max-md:fixed max-md:inset-0 max-md:z-50 max-md:h-[100dvh] max-md:w-auto max-md:rounded-none ${dark ? "bg-[#1c2436] text-white" : "bg-white text-[#1a2233]"}`}>
            <div className="flex shrink-0 items-center gap-2.5 px-4 py-3 text-white max-md:pt-safe-offset-3" style={{ background: settings.widgetColor }}>
              <img src={mascotMainImg} alt="小聚" width={34} height={34} className="h-[34px] w-[34px] shrink-0 rounded-full object-cover" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{settings.brandName}</p>
                <p className="text-xs text-white/80">
                  {conv?.status === "waiting" ? t.transferring : conv?.status === "active" ? t.agentHandling(conv.assignee || t.agentFallback) : conv?.status === "closed" ? t.convEnded : t.aiOnlineNamed(settings.aiName)}
                </p>
              </div>
              {convId != null && (
                <>
                  <button aria-label="语音通话" title="语音通话" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/20"
                    onClick={() => setCallRequest({ type: "voice", nonce: Date.now() })}>
                    <Icon name="phone" size={17} />
                  </button>
                  <button aria-label="视频通话" title="视频通话" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-white/20"
                    onClick={() => setCallRequest({ type: "video", nonce: Date.now() })}>
                    <Icon name="video" size={17} />
                  </button>
                </>
              )}
              <button aria-label={t.closeChat} className="rounded-full px-2 py-1 text-lg leading-none hover:bg-white/20"
                onClick={() => window.juzhong?.((jz) => jz.close())}>×</button>
            </div>

            {convId == null ? (
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 max-md:space-y-4 max-md:p-6">
                <p className="text-sm leading-relaxed max-md:text-base max-md:leading-loose">{settings.welcome}</p>
                <Field label={t.yourName}>
                  <input {...FIELDS.visitorStart.visitorName} aria-label={t.yourName} className={`${inputCls} max-md:h-11 max-md:rounded-xl max-md:text-base`} value={name} onChange={(e) => setName(e.target.value)} placeholder={t.yourNamePh} />
                </Field>
                <Field label={t.contactLabel}>
                  <input {...FIELDS.visitorStart.contact} aria-label={t.contactLabel} className={`${inputCls} max-md:h-11 max-md:rounded-xl max-md:text-base`} value={contact} onChange={(e) => setContact(e.target.value)} placeholder={t.contactPh} />
                </Field>
                <Field label="会员标识（选填）">
                  <input {...FIELDS.visitorStart.memberId} aria-label="会员标识" className={`${inputCls} max-md:h-11 max-md:rounded-xl max-md:text-base`} value={memberId} onChange={(e) => setMemberId(e.target.value)} placeholder="如会员号，客服侧会显示会员标识" />
                </Field>
                <Field label={t.channelLabel}>
                  <select aria-label={t.channelLabel} className={`${inputCls} max-md:h-11 max-md:rounded-xl max-md:text-base`}
                    value={settings.channels.some((c) => c.enabled && c.name === channel) ? channel : (settings.channels.find((c) => c.enabled)?.name ?? channel)}
                    onChange={(e) => setChannel(e.target.value as (typeof CHANNELS)[number])}>
                    {settings.channels.filter((c) => c.enabled).map((c) => <option key={c.name} value={c.name}>{t.channels[c.name] ?? c.name}</option>)}
                  </select>
                </Field>
                {settings.channels.every((c) => !c.enabled) && (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">{t.noChannel}</p>
                )}
                <button className={`${btnCls} w-full max-md:rounded-full max-md:py-3 max-md:text-base`}
                  disabled={start.isPending || settings.channels.every((c) => !c.enabled)}
                  onClick={() => { setChannel((settings.channels.find((c) => c.enabled)?.name ?? channel) as (typeof CHANNELS)[number]); start.mutate(); }}>
                  {start.isPending ? t.connecting : t.startChat}
                </button>
                <button className={`${ghostCls} w-full max-md:rounded-full max-md:py-3`} onClick={() => setShowLeave(!showLeave)}>{t.leaveUs}</button>
              </div>
            ) : (
              <>
                <Thread messages={messages} agentLabel={conv?.assignee || t.agentFallback} visitorName={conv?.visitorName ?? name}
                  threadKey={convId} toast={toast} perspective="visitor"
                  transfers={transfersQ.data?.items ?? []}
                  transferBusy={claimTransfer.isPending || returnTransfer.isPending}
                  onClaimTransfer={(id) => claimTransfer.mutate(id)}
                  onReturnTransfer={(id) => returnTransfer.mutate(id)}
                  pendingImages={imageSender.pending} />
                <div className={`shrink-0 border-t p-3 pb-safe-offset-3 max-md:px-3.5 ${dark ? "border-white/10" : "border-gray-100"}`}>
                  {send.isPending && <p role="status" className="mb-2 text-xs opacity-70">{t.aiReplying(settings.aiName)}</p>}
                  <ComposerTools conversationId={convId} role="visitor" peerName={conv?.assignee || t.agentFallback}
                    toast={toast} invalidate={invalidate} imageSender={imageSender}
                    onCall={(type) => setCallRequest({ type, nonce: Date.now() })} />
                  <div className="scrollx-hide mb-2 flex flex-wrap gap-1.5 max-md:-mx-3.5 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-3.5 max-md:pb-0.5">
                    {[...settings.quickButtons, ...sdk.quickReplies.map((q) => q.label)].map((q, i) => (
                      <button key={`${q}-${i}`} className="shrink-0 rounded-full border px-2.5 py-1 text-xs max-md:px-3.5 max-md:py-2 max-md:text-[13px]" style={{ borderColor: settings.widgetColor, color: settings.widgetColor }}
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
                    <div className="mb-2 flex items-center gap-1 text-sm">
                      <span className="mr-1 text-xs opacity-70">{t.rateLabel}</span>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button key={n} aria-label={t.rateAria(n)} className="px-0.5 text-lg text-amber-400" onClick={() => rate.mutate(n)}>★</button>
                      ))}
                    </div>
                  )}
                  <div className="flex items-end gap-2">
                    <textarea {...FIELDS.visitorSend.body} aria-label={t.inputMsgAria} className={`${inputCls} max-h-24 flex-1 resize-none max-md:h-11 max-md:rounded-full max-md:px-4 max-md:py-2.5 max-md:text-base ${dark ? "!bg-[#27334d] !text-white" : ""}`} rows={2}
                      value={draft} placeholder={send.isPending ? t.aiReplyingPh : t.inputMsgPh}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); doSend(draft); } }} />
                    <button className={`${btnCls} max-md:h-11 max-md:shrink-0 max-md:rounded-full max-md:px-5`} style={{ background: settings.widgetColor }} disabled={!draft.trim() || send.isPending} onClick={() => doSend(draft)}>{t.send}</button>
                  </div>
                  <div className="mt-2 flex gap-3 text-xs opacity-70">
                    <button onClick={() => setShowLeave(!showLeave)}>{t.leave}</button>
                    {conv?.status !== "closed" && <button onClick={() => endConv.mutate()}>{t.endConv}</button>}
                    <button onClick={() => { setConvId(null); localStorage.removeItem("visitor-conv"); setRated(false); setDraft(""); }}>{t.newConv}</button>
                    {/* 双向翻译入口（尚未开通，点击明确提示） */}
                    <button onClick={() => toast(t.translateSoon)}>{t.translateEntry}</button>
                  </div>
                </div>
              </>
            )}
            {showLeave && (
              <div className={`space-y-2 border-t p-3 ${dark ? "border-white/10" : "border-gray-100"}`}>
                <textarea {...FIELDS.saveTicket.description} aria-label={t.leave} className={`${inputCls} resize-none`} rows={3} value={leaveText}
                  placeholder={t.leavePh} onChange={(e) => setLeaveText(e.target.value)} />
                <button className={`${btnCls} w-full`} disabled={!leaveText.trim() || leave.isPending} onClick={() => leave.mutate()}>{t.submitLeave}</button>
              </div>
            )}
          </div>
        )}

        {/* 悬浮按钮 */}
        <button aria-label={sdk.open ? t.launcherClose : t.launcherOpen}
          className="absolute bottom-5 right-5 flex h-14 w-14 items-center justify-center rounded-full text-2xl text-white shadow-xl"
          style={{ background: settings.widgetColor }}
          onClick={() => { emit("launcher:click"); window.juzhong?.((jz) => jz.toggle()); }}>
          {sdk.open ? "×" : <Icon name="chat" size={26} />}
        </button>
      </div>

      {/* SDK 事件日志 */}
      <section aria-label={t.eventLog} className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold">{t.eventLog}</h2>
          <span className="text-xs text-[var(--dim)]">{t.eventLogSub}</span>
          <button className={`${ghostCls} ml-auto`} onClick={() => setSdk((s) => ({ ...s, log: [] }))}>{t.clear}</button>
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
      </section>
      <CallManager conversationId={convId} role="visitor" peerName={conv?.assignee || t.agentFallback}
        toast={toast} invalidate={invalidate} request={callRequest} />
    </div>
  );
}

/* ---------------- 知识库 ---------------- */
function Knowledge({ toast, invalidate }: { toast: (t: string) => void; invalidate: () => void }) {
  const { t, locale } = useLocale();
  const q = useQuery({ queryKey: ["knowledge"], queryFn: () => api.listKnowledge({}) });
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("全部");
  const [editing, setEditing] = useState<Kb | null>(null);
  const [form, setForm] = useState({ question: "", answer: "", category: "通用", enabled: true });
  const [showForm, setShowForm] = useState(false);
  const save = useMutation({
    mutationFn: () => api.saveKnowledge({ id: editing?.id, ...form }),
    onSuccess: () => { toast(t.kbSavedToast); setShowForm(false); setEditing(null); invalidate(); },
    onError: () => toast(t.kbSaveFail),
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteKnowledge({ id }),
    onSuccess: () => { toast(t.kbDeletedToast); invalidate(); },
  });
  const categories = ["全部", ...new Set((q.data?.items ?? []).map((k) => k.category))];
  const items = (q.data?.items ?? []).filter((k) =>
    (cat === "全部" || k.category === cat) &&
    (!search || k.question.includes(search) || k.answer.includes(search) || k.category.includes(search)));
  const toggle = useMutation({
    mutationFn: (k: Kb) => api.saveKnowledge({ id: k.id, question: k.question, answer: k.answer, category: k.category, enabled: !k.enabled }),
    onSuccess: (_r, k) => { toast(k.enabled ? t.kbDisabledToast : t.kbEnabledToast); invalidate(); },
    onError: () => toast(t.kbOpFail),
  });
  /* 导入：网页 URL / 粘贴文本生成草稿，草稿不生效，逐条确认才加入知识库 */
  const [showImport, setShowImport] = useState(false);
  const [importTab, setImportTab] = useState<"url" | "text">("url");
  const [importUrl, setImportUrl] = useState("");
  const [importText, setImportText] = useState("");
  const [importCategory, setImportCategory] = useState("通用");
  const [importError, setImportError] = useState("");
  const [importNotice, setImportNotice] = useState("");
  const [draftSource, setDraftSource] = useState("");
  const [drafts, setDrafts] = useState<{ key: number; question: string; answer: string; category: string }[]>([]);
  const genDrafts = useMutation({
    mutationFn: () => api.previewKnowledgeImport({
      source: importTab, url: importUrl.trim(), text: importText,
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
  return (
    <div className="mx-auto max-w-4xl px-4 pb-10 pt-safe">
      <div className="flex flex-wrap items-center gap-3 pt-5">
        <div>
          <h1 className="text-xl font-bold">{t.kbTitle}</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">{t.kbSubtitle(q.data?.items.length ?? 0)}</p>
        </div>
        <span className="ml-auto flex gap-2">
          <button className={ghostCls} aria-expanded={showImport} onClick={() => setShowImport((v) => !v)}>{t.kbImport}</button>
          <button className={btnCls} onClick={() => { setEditing(null); setForm({ question: "", answer: "", category: "通用", enabled: true }); setShowForm(true); }}>{t.kbAdd}</button>
        </span>
      </div>
      {showImport && (
        <section aria-label={t.kbImportTitle} className="mt-4 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div>
            <h2 className="font-semibold">{t.kbImportTitle}</h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{t.kbImportDesc}</p>
          </div>
          <div className="flex gap-1.5" role="tablist" aria-label={t.kbImportMethod}>
            {([["url", t.kbImportUrlTab], ["text", t.kbImportTextTab]] as const).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={importTab === k} onClick={() => { setImportTab(k); setImportError(""); }}
                className={`rounded-full px-3 py-1.5 text-sm ${importTab === k ? "bg-[var(--accent)] font-semibold text-white" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}>{label}</button>
            ))}
          </div>
          {importTab === "url" ? (
            <Field label={t.kbImportUrlLabel}>
              <input {...FIELDS.previewKnowledgeImport.url} type="url" aria-label={t.kbImportUrlLabel} className={inputCls}
                placeholder="https://example.com/help" value={importUrl} onChange={(e) => setImportUrl(e.target.value)} />
            </Field>
          ) : (
            <Field label={t.kbImportTextLabel}>
              <textarea {...FIELDS.previewKnowledgeImport.text} aria-label={t.kbImportTextLabel} className={`${inputCls} resize-none`} rows={8}
                placeholder={t.kbImportTextPh} value={importText} onChange={(e) => setImportText(e.target.value)} />
            </Field>
          )}
          {importTab === "url" && <p className="text-xs text-[var(--dim)]">{t.kbImportUrlHint}</p>}
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-40">
              <Field label={t.kbDraftCategory}>
                <input {...FIELDS.previewKnowledgeImport.category} aria-label={t.kbDraftCategory} className={inputCls}
                  value={importCategory} onChange={(e) => setImportCategory(e.target.value)} />
              </Field>
            </div>
            <button className={`${btnCls} ml-auto`} disabled={genDrafts.isPending} onClick={startImport}>
              {genDrafts.isPending ? t.kbGenerating : t.kbGenDrafts}
            </button>
          </div>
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
      <input aria-label={t.kbSearchAria} className={`${inputCls} mt-4`} placeholder={t.kbSearchPh} value={search} onChange={(e) => setSearch(e.target.value)} />
      {categories.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label={t.kbCategoryFilter}>
          {categories.map((c) => (
            <button key={c} role="tab" aria-selected={cat === c} onClick={() => setCat(c)}
              className={`rounded-full px-3 py-1.5 text-sm ${cat === c ? "bg-[var(--accent)] font-semibold text-white" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}>{c === "全部" ? t.allLabel : c}</button>
          ))}
        </div>
      )}
      {showForm && (
        <form className="mt-4 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
          onSubmit={(e) => { e.preventDefault(); if (!form.question.trim() || !form.answer.trim()) { toast(t.kbNeedQa); return; } save.mutate(); }}>
          <Field label={t.kbQuestion}><input {...FIELDS.saveKnowledge.question} aria-label={t.kbQuestion} className={inputCls} value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} placeholder={t.kbQuestionPh} required /></Field>
          <Field label={t.kbAnswer}><textarea {...FIELDS.saveKnowledge.answer} aria-label={t.kbAnswer} className={`${inputCls} resize-none`} rows={3} value={form.answer} onChange={(e) => setForm({ ...form, answer: e.target.value })} required /></Field>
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
          ? <p className="py-10 text-center text-sm text-[var(--dim)]">{t.kbLoading}</p>
          : items.length === 0
          ? <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
              <Empty image={emptyKnowledgeImg} imageAlt="在图书馆查阅书籍" text={(q.data?.items.length ?? 0) === 0 ? t.kbEmpty : t.kbNoMatch}
                action={(q.data?.items.length ?? 0) === 0 ? <StarterButton toast={toast} invalidate={invalidate} /> : undefined} />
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
                  <button className={ghostCls} onClick={() => { setEditing(k); setForm({ question: k.question, answer: k.answer, category: k.category, enabled: k.enabled }); setShowForm(true); }}>{t.edit}</button>
                  <ConfirmDelete onConfirm={() => del.mutate(k.id)} />
                </span>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[var(--dim)]">{k.answer}</p>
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
  const q = useQuery({ queryKey: ["tickets"], queryFn: () => api.listTickets({}) });
  // 当前登录客服以会话账号为准（与工作台接待口径一致）
  const currentAgent = currentUser.agentName;
  const [filter, setFilter] = useState("全部");
  const [showDemo, setShowDemo] = useState(false);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Ticket | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  // 备注草稿按工单独立保存，切换展开其他工单不会清空正在输入的备注
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});
  const [form, setForm] = useState({ title: "", description: "", contact: "", priority: "普通" as Ticket["priority"], status: "待处理" as Ticket["status"] });
  const errToast = (fallback: string) => (e: unknown) => toast(e instanceof Error && e.message ? e.message : fallback);
  const save = useMutation({
    mutationFn: () => api.saveTicket({ id: editing?.id, ...form, conversationId: editing?.conversationId ?? null, agentName: currentAgent }),
    onSuccess: () => { toast("工单已保存"); setShowForm(false); setEditing(null); invalidate(); },
    onError: errToast("保存失败"),
  });
  const del = useMutation({ mutationFn: (id: number) => api.deleteTicket({ id }), onSuccess: () => { toast("工单已删除"); invalidate(); } });
  const claim = useMutation({
    mutationFn: (t: Ticket) => api.claimTicket({ id: t.id, agentName: currentAgent }),
    onSuccess: () => { toast("已认领，你是这张工单的负责人"); invalidate(); },
    onError: (e) => { errToast("认领失败")(e); invalidate(); },
  });
  const transfer = useMutation({
    mutationFn: (v: { t: Ticket; toAgent: string }) => api.transferTicket({ id: v.t.id, agentName: currentAgent, toAgent: v.toAgent }),
    onSuccess: (_r, v) => { toast(`已转交给 ${v.toAgent}`); invalidate(); },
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
  const demoCount = (q.data?.items ?? []).filter((t) => t.isDemo).length;
  const items = (q.data?.items ?? [])
    .filter((t) => (showDemo || !t.isDemo) && (filter === "全部" || t.status === filter) &&
      (!search || t.title.includes(search) || t.description.includes(search) || t.contact.includes(search) || t.owner.includes(search)))
    .sort((a, b) => {
      const openA = a.status === "待处理" || a.status === "处理中" ? 0 : 1;
      const openB = b.status === "待处理" || b.status === "处理中" ? 0 : 1;
      return openA - openB || (priRank[a.priority] ?? 2) - (priRank[b.priority] ?? 2) || b.updatedAt.localeCompare(a.updatedAt);
    });
  const quickStatus = useMutation({
    mutationFn: (t: Ticket & { next: Ticket["status"] }) =>
      api.updateTicketStatus({ id: t.id, status: t.next, agentName: currentAgent }),
    onSuccess: (_r, t) => { toast(`工单已改为「${t.next}」`); invalidate(); },
    onError: (e) => { errToast("操作失败")(e); invalidate(); },
  });
  const priColor: Record<string, string> = { 低: "#94a3b8", 普通: "#2563eb", 高: "#f59e0b", 紧急: "#dc2626" };
  return (
    <div className="mx-auto max-w-4xl px-4 pb-10 pt-safe">
      <div className="flex flex-wrap items-center gap-3 pt-5">
        <div>
          <h1 className="text-xl font-bold">{str.navTickets}</h1>
          <p className="mt-1 text-sm text-[var(--dim)]">{str.ticketsSubtitle}</p>
        </div>
        <button className={`${btnCls} ml-auto`} onClick={() => { setEditing(null); setForm({ title: "", description: "", contact: "", priority: "普通", status: "待处理" }); setShowForm(true); }}>新建工单</button>
      </div>
      <input aria-label="搜索工单" className={`${inputCls} mt-4`} placeholder="搜索标题 / 描述 / 联系方式 / 负责人" value={search} onChange={(e) => setSearch(e.target.value)} />
      {demoCount > 0 && (
        <label className="mt-3 flex items-center gap-2 text-sm text-[var(--dim)]">
          <input type="checkbox" checked={showDemo} onChange={(e) => setShowDemo(e.target.checked)} />
          显示演示工单（{demoCount} 条，默认隐藏且不计入统计）
        </label>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="工单状态筛选">
        {["全部", "待处理", "处理中", "已解决", "已关闭"].map((s) => (
          <button key={s} role="tab" aria-selected={filter === s} onClick={() => setFilter(s)}
            className={`rounded-full px-3 py-1.5 text-sm ${filter === s ? "bg-[var(--accent)] font-semibold text-white" : "bg-[var(--surface)] text-[var(--dim)] border border-[var(--border)]"}`}>{s}</button>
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
          ? <p className="py-10 text-center text-sm text-[var(--dim)]">正在加载工单…</p>
          : items.length === 0
          ? <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]"><Empty image={emptyTicketPng} imageAlt="小聚工单空状态" text={(q.data?.items.length ?? 0) === 0 ? "暂无工单。访客留言会自动生成工单，也可点右上角新建。" : demoCount > 0 && !showDemo && items.length === 0 && (q.data?.items ?? []).every((t) => t.isDemo) ? "暂无真实工单，演示工单已默认隐藏，勾选上方「显示演示工单」可查看。" : "没有符合筛选的工单。"} /></div>
          : items.map((t) => (
            <article key={t.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded px-1.5 py-0.5 text-xs font-semibold text-white" style={{ background: priColor[t.priority] }}>{t.priority}</span>
                <h2 className="font-semibold">{t.title}</h2>
                {t.isDemo && <DemoBadge />}
                <label className="sr-only" htmlFor={`ticket-status-${t.id}`}>工单状态</label>
                <select id={`ticket-status-${t.id}`} aria-label={`修改工单状态 ${t.title}`}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface2)] px-2 py-1 text-xs disabled:opacity-60"
                  disabled={t.status === "已关闭" || quickStatus.isPending}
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
                  <button className={ghostCls} onClick={() => { setEditing(t); setForm({ title: t.title, description: t.description, contact: t.contact, priority: t.priority, status: t.status }); setShowForm(true); }}>编辑</button>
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
                          disabled={transfer.isPending} value=""
                          onChange={(e) => { if (e.target.value) transfer.mutate({ t, toAgent: e.target.value }); }}>
                          <option value="">转交给…</option>
                          {settings.agents.filter((a) => a.name !== currentAgent)
                            .map((a) => <option key={a.name} value={a.name}>{a.name}{a.group ? `（${a.group}）` : ""}</option>)}
                        </select>
                      </>
                    )}
                  </>
                ) : (
                  <span className="rounded-full bg-[var(--surface2)] px-2.5 py-1 text-xs font-medium text-[var(--dim)]">
                    已被 {t.owner} 认领
                  </span>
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
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <input {...FIELDS.addTicketNote.body} aria-label={`给工单 ${t.title} 添加备注`}
                      className={inputCls} placeholder="添加备注，如：已电话联系客户，等待回复"
                      value={noteDrafts[t.id] ?? ""}
                      onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const body = (noteDrafts[t.id] ?? "").trim(); if (body) addNote.mutate({ ticket: t, body }); else toast("请先填写备注内容"); } }} />
                    <button className={`${btnCls} shrink-0`} disabled={addNote.isPending}
                      onClick={() => { const body = (noteDrafts[t.id] ?? "").trim(); if (!body) { toast("请先填写备注内容"); return; } addNote.mutate({ ticket: t, body }); }}>
                      添加备注
                    </button>
                  </div>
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
  if (q.isLoading) return <p className="text-sm text-[var(--dim)]">正在加载时间线…</p>;
  if (q.isError) {
    return (
      <p className="text-sm text-[var(--dim)]">
        时间线加载失败。<button className="font-medium text-[var(--accent)] underline" onClick={() => void q.refetch()}>重试</button>
      </p>
    );
  }
  const events = q.data?.events ?? [];
  if (events.length === 0) return <p className="text-sm text-[var(--dim)]">暂无时间线事件。</p>;
  return (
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
  );
}

/* ---------------- 客户 ---------------- */
function Customers({ settings, conversations, open, toast, invalidate }: {
  settings: Settings; conversations: Conv[]; open: (id: number) => void;
  toast: (t: string) => void; invalidate: () => void;
}) {
  const { t, locale } = useLocale();
  const [search, setSearch] = useState("");
  const [timelineKey, setTimelineKey] = useState<string | null>(null);
  const setMember = useMutation({
    mutationFn: (args: { name: string; level: number }) => api.setMemberLevel(args),
    onSuccess: () => { toast("会员等级已保存"); invalidate(); },
    onError: () => toast(t.opFail),
  });
  const byName = useMemo(() => {
    const map = new Map<string, Conv[]>();
    for (const c of conversations) {
      if (c.isDemo) continue;
      const key = c.contact ? `${c.visitorName}|${c.contact}` : c.visitorName;
      const arr = map.get(key) ?? [];
      arr.push(c);
      map.set(key, arr);
    }
    return [...map.entries()].map(([key, list]) => ({
      key, name: (list[0] as Conv).visitorName, list, latest: list[0] as Conv,
      unread: list.reduce((a, c) => a + c.unread, 0),
    }));
  }, [conversations]);
  const rows = byName.filter((r) => !search || r.name.includes(search) || r.latest.tags.includes(search) || r.latest.contact.includes(search));
  return (
    <div className="mx-auto max-w-4xl px-4 pb-10 pt-safe">
      <div className="pt-5">
        <h1 className="text-xl font-bold">{t.navCustomers}</h1>
        <p className="mt-1 text-sm text-[var(--dim)]">{t.customersSubtitle}</p>
      </div>
      <input aria-label={t.custSearchAria} className={`${inputCls} mt-4`} placeholder={t.custSearchPh} value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="mt-4 space-y-2">
        {rows.length === 0
          ? <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]"><Empty image={emptyCustomerPng} imageAlt="小聚客户空状态" text={t.custEmpty} /></div>
          : rows.map((r) => (
            <div key={r.key}
              className="flex w-full flex-wrap items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left">
              <Avatar name={r.name} size={42} />
              <button onClick={() => open(r.latest.id)} className="min-w-[130px] flex-1 basis-[40%] text-left" aria-label={`打开${r.name}的对话`}>
                <span className="flex flex-wrap items-center gap-2 font-semibold">
                  <span className="truncate">{r.name}</span>
                  <MemberBadge settings={settings} name={r.name} memberId={r.latest.memberId} />
                </span>
                <span className="block truncate text-xs text-[var(--dim)]">
                  {t.channels[r.latest.channel] ?? r.latest.channel} · {r.latest.contact || t.noContact}{r.latest.memberId ? ` · 会员标识 ${r.latest.memberId}` : ""}{r.latest.tags ? ` · ${t.custTags(r.latest.tags)}` : ""}
                </span>
              </button>
              <label className="flex shrink-0 items-center gap-1.5 text-xs text-[var(--dim)]">
                会员等级
                <select aria-label={`${r.name}会员等级`} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--text)]"
                  value={settings.memberLevels[r.name] ?? 0}
                  onChange={(e) => setMember.mutate({ name: r.name, level: Number(e.target.value) })}>
                  {settings.memberLevelNames.map((name, i) => <option key={i} value={i}>{name}</option>)}
                </select>
              </label>
              <span className="flex shrink-0 flex-col items-end gap-1 text-right text-xs text-[var(--dim)]">
                <span className="flex items-center gap-1.5">
                  <span className="rounded px-1.5 py-0.5 text-[10px] font-medium text-white" style={{ background: STATUS_COLOR[r.latest.status] }}>{t.status[r.latest.status]}</span>
                  {r.unread > 0 && <span className="rounded-full bg-red-500 px-1.5 text-[11px] font-bold text-white num">{r.unread}</span>}
                </span>
                <span className="num">{t.custConvs(r.list.length)} · {fmtTime(r.latest.updatedAt, locale)}</span>
                {r.latest.satisfaction != null && <span className="text-amber-500">{"★".repeat(r.latest.satisfaction)}</span>}
              </span>
              <button className={`${ghostCls} shrink-0`} aria-expanded={timelineKey === r.key}
                aria-label={`查看${r.name}的时间线`}
                onClick={() => setTimelineKey(timelineKey === r.key ? null : r.key)}>
                {timelineKey === r.key ? "收起时间线" : "时间线"}
              </button>
              {timelineKey === r.key && (
                <div className="w-full basis-full border-t border-[var(--border)] pt-3">
                  <h3 className="mb-2 text-sm font-semibold">{r.name} · 时间线</h3>
                  <CustomerTimeline customerKey={r.latest.contact || r.latest.memberId} />
                </div>
              )}
            </div>))}
      </div>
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
    queryFn: () => api.stats({ range, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai" }),
    refetchInterval: 10000,
    // 切换时间范围时保留上一档数据，只更新数字与趋势图，不整页闪烁重载
    placeholderData: keepPreviousData,
  });
  // AI 洞察：高频问题 / 知识缺口 / AI 独立解决率 / 平均评分 / 情绪分布（真实数据，无数据为空状态）
  const insightsQ = useQuery({
    queryKey: ["aiInsights"], queryFn: () => api.getAiInsights({}), refetchInterval: 10000,
  });
  const s = q.data;
  const rangeLabel = STATS_RANGES.find((r) => r.key === range)?.label ?? t.range7d;
  const rangeSwitch = (
    <div className="flex rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1" role="group" aria-label={t.statsRangeAria}>
      {STATS_RANGES.map((r) => (
        <button key={r.key} aria-pressed={range === r.key} onClick={() => setRange(r.key)}
          className={`min-h-9 rounded-lg px-3 text-sm ${range === r.key ? "bg-[var(--accent)] font-semibold text-[var(--on-accent)]" : "text-[var(--dim)]"}`}>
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
        ? <div className="px-6 py-16 text-center"><p className="text-sm text-[var(--dim)]">{t.statsLoadFail}</p>
            <button className={`${btnCls} mt-4`} onClick={() => void q.refetch()}>{t.retry}</button></div>
        : <p className="px-6 py-16 text-center text-sm text-[var(--dim)]">{t.statsLoading}</p>}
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
        {/* 通话统计卡片：本期对话内的音视频通话总量与未接听数（真实记录） */}
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="flex items-center gap-2 text-xs text-[var(--dim)]">
            音视频通话
            {s.callsMissed > 0 && <Pill tone="amber">未接听 {s.callsMissed}</Pill>}
          </p>
          <p className="mt-1 text-2xl font-bold num">{s.callsTotal}</p>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--dim)] num">
            未接听 {s.callsMissed} 次 · 接通率 {s.callsTotal > 0 ? `${Math.round(((s.callsTotal - s.callsMissed) / s.callsTotal) * 100)}%` : "—"}
          </p>
          <p className="text-xs leading-relaxed text-[var(--dim)]">按本期对话内的通话记录统计，60 秒无人接听记为未接听。</p>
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
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={s.trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="day" tick={{ fontSize: 12 }} interval="preserveStartEnd" minTickGap={24} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" name={t.trendSeries} fill="#2563eb" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section aria-label={t.channelDist} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="mb-3 font-semibold">{t.channelDist}</h2>
          {s.byChannel.length === 0 ? <Empty image={emptyStatsPng} imageAlt="小聚数据空状态" text={t.noData} /> : (
            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <div className="h-52 w-52 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={s.byChannel} dataKey="value" nameKey="name" innerRadius={48} outerRadius={82} paddingAngle={2}>
                      {s.byChannel.map((c, i) => <Cell key={c.name} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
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
            <p className="text-xs text-[var(--dim)]">各等级人数</p>
            <ul className="mt-1 space-y-0.5 text-sm num">
              {s.memberStats.byLevel.map((lv) => (
                <li key={lv.level} className="flex justify-between"><span>{lv.name}</span><span className="font-semibold">{lv.count}</span></li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">会员为等级高于普通等级或带会员标识的客户；演示数据不计入。</p>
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
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <p className="text-xs text-[var(--dim)]">AI 独立解决率</p>
                  <p className="mt-1 text-2xl font-bold num">{ins.closedCount ? `${ins.aiResolvedRate}%` : t.noData}</p>
                  <p className="text-xs text-[var(--dim)] num">AI 独立解决 {ins.aiResolvedCount} / 已关闭 {ins.closedCount}</p>
                </div>
                <div className="rounded-xl bg-[var(--surface2)] p-3">
                  <p className="text-xs text-[var(--dim)]">平均服务评分</p>
                  <p className="mt-1 text-2xl font-bold num">{ins.qualityCount ? `${ins.avgQualityScore} / 5` : t.noData}</p>
                  <p className="text-xs text-[var(--dim)] num">质检样本 {ins.qualityCount} 个会话</p>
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
                <span className="w-6 text-[var(--dim)] num">{i + 1}</span><Avatar name={a.name} size={28} />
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
        <Code toast={toast}>{t.docsSnippet.replace("__CHANNEL_ID__", settings.channelId)}</Code>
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
  const txQ = useQuery({ queryKey: ["transactions"], queryFn: () => api.listTransactions({}), refetchInterval: 10000 });
  const afterQ = useQuery({ queryKey: ["afterSales"], queryFn: () => api.listAfterSales({}), refetchInterval: 10000 });
  const ledgerQ = useQuery({ queryKey: ["ledger"], queryFn: () => api.listLedger({}), refetchInterval: 10000 });
  const payQ = useQuery({ queryKey: ["payConfig"], queryFn: () => api.getPayConfig({}) });
  const transactions = txQ.data?.items ?? [];
  const afterSales = afterQ.data?.items ?? [];
  const ledgerItems = ledgerQ.data?.items ?? [];
  const txById = new Map(transactions.map((x) => [x.id, x]));

  /* 新增订单（仅管理员） */
  const [txForm, setTxForm] = useState({ orderNo: "", sellerName: "", buyerName: "", productName: "", amount: "" });
  const [txError, setTxError] = useState("");
  const createTx = useMutation({
    mutationFn: () => api.createTransaction({
      orderNo: txForm.orderNo.trim(), sellerName: txForm.sellerName.trim(),
      buyerName: txForm.buyerName.trim(), productName: txForm.productName.trim(),
      amountCents: Math.round(Number(txForm.amount) * 100),
    }),
    onSuccess: () => {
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
    const value = Number(txForm.amount);
    if (!txForm.amount.trim() || !Number.isFinite(value) || value <= 0) { setTxError("请输入大于 0 的订单金额"); return; }
    if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) { setTxError("金额最多保留两位小数"); return; }
    setTxError(""); createTx.mutate();
  };

  /* 售后申请（管理员与普通客服均可提交；大额超 1000 元二次确认） */
  const [afterForm, setAfterForm] = useState({ transactionId: 0, type: "refund" as "refund" | "deduction", amount: "", reason: "" });
  const [afterError, setAfterError] = useState("");
  const [needConfirm, setNeedConfirm] = useState(false);
  const createAfter = useMutation({
    mutationFn: (confirmed: boolean) => api.createAfterSale({
      transactionId: afterForm.transactionId, type: afterForm.type,
      amountCents: Math.round(Number(afterForm.amount) * 100),
      reason: afterForm.reason.trim(), confirmed,
    }),
    onSuccess: (r) => {
      if (r.needConfirm) { setNeedConfirm(true); setAfterError(r.message); return; }
      toast(r.message);
      setAfterForm({ transactionId: 0, type: "refund", amount: "", reason: "" });
      setAfterError(""); setNeedConfirm(false); invalidate();
    },
    onError: (e) => setAfterError(e instanceof Error && e.message ? e.message : "提交售后申请失败，请重试"),
  });
  const submitAfter = (confirmed = false) => {
    if (!afterForm.transactionId) { setAfterError("请选择订单"); return; }
    const value = Number(afterForm.amount);
    if (!afterForm.amount.trim() || !Number.isFinite(value) || value <= 0) { setAfterError("请输入大于 0 的金额"); return; }
    if (Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) { setAfterError("金额最多保留两位小数"); return; }
    if (!afterForm.reason.trim()) { setAfterError("请填写售后原因"); return; }
    if (value > 1000 && !confirmed) {
      setNeedConfirm(true);
      setAfterError(`单笔${afterForm.type === "refund" ? "退款" : "扣款"} ¥${value.toFixed(2)} 超过 1000 元，请二次确认后提交`);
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

  /* 账本筛选与导出 */
  const [ledgerStatus, setLedgerStatus] = useState("");
  const [ledgerType, setLedgerType] = useState("");
  const visibleLedger = ledgerItems.filter((x) =>
    (!ledgerStatus || x.status === ledgerStatus) && (!ledgerType || x.refType === ledgerType));
  const exportCsv = useMutation({
    mutationFn: () => api.exportLedgerCsv({
      ...(ledgerStatus ? { status: ledgerStatus as LedgerItem["status"] } : {}),
      ...(ledgerType ? { refType: ledgerType as LedgerItem["refType"] } : {}),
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
  const loadingText = (label: string) => <p className="px-4 py-10 text-center text-sm text-[var(--dim)]">{label}加载中…</p>;
  const errorText = (label: string, retry: () => void) => (
    <div className="px-4 py-10 text-center text-sm text-[var(--dim)]">
      <p>{label}加载失败，请稍后重试。</p>
      <button className={`${btnCls} mt-3`} onClick={retry}>重新加载</button>
    </div>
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
      <div className="scrollx-hide mt-4 flex gap-1.5 overflow-x-auto" role="tablist" aria-label="交易资金分区">
        {tabs.map((item) => (
          <button key={item.key} role="tab" aria-selected={tab === item.key} onClick={() => setTab(item.key)}
            className={`min-h-11 shrink-0 rounded-full px-4 py-2 text-sm ${tab === item.key ? "bg-[var(--accent)] font-semibold text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
            {item.label}
          </button>
        ))}
      </div>

      {tab === "tx" && (
        <section aria-label="交易记录" className="mt-4 space-y-4">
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
                <Field label="订单号（选填，留空自动生成）"><input {...FIELDS.createTransaction.orderNo} aria-label="订单号" className={inputCls} value={txForm.orderNo}
                  onChange={(e) => setTxForm({ ...txForm, orderNo: e.target.value })} placeholder="自动生成" /></Field>
              </div>
              {txError && <p className="mt-2 text-sm text-red-600" role="alert">{txError}</p>}
              <button className={`${btnCls} mt-3`} disabled={createTx.isPending} onClick={submitTx}>
                {createTx.isPending ? "新增中…" : "新增订单"}
              </button>
            </div>
          )}
          <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
            {txQ.isLoading ? loadingText("交易记录")
              : txQ.isError ? errorText("交易记录", () => void txQ.refetch())
              : transactions.length === 0
                ? <Empty image={emptyStatsPng} imageAlt="小聚数据空状态" text="暂无交易记录。新增订单后，售后退款与扣款都从这里发起。" />
                : (
                  <ul>
                    {transactions.map((tx, i) => {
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
                          <button className="mt-2 text-xs font-medium text-[var(--accent)]"
                            onClick={() => { setAfterForm({ ...afterForm, transactionId: tx.id }); setTab("after"); }}>
                            为此订单提交售后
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
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <h2 className="font-semibold">{isAdmin ? "创建售后单" : "提交售后申请"}</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="订单">
                <select aria-label="选择订单" className={inputCls} value={afterForm.transactionId}
                  onChange={(e) => setAfterForm({ ...afterForm, transactionId: Number(e.target.value) })}>
                  <option value={0}>请选择订单</option>
                  {transactions.map((tx) => (
                    <option key={tx.id} value={tx.id}>{tx.orderNo} · {tx.productName} · {yuan(tx.amountCents)}</option>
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
                      onClick={() => setAfterForm({ ...afterForm, amount: (selectedTx.amountCents / 100).toFixed(2) })}>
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
            <p className="mt-2 text-xs text-[var(--dim)]">单笔超过 1000 元需二次确认；金额不得超过订单剩余可退/可扣金额。</p>
          </div>
          <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
            {afterQ.isLoading ? loadingText("售后单")
              : afterQ.isError ? errorText("售后单", () => void afterQ.refetch())
              : afterSales.length === 0
                ? <Empty image={emptyTicketPng} imageAlt="小聚工单空状态" text="暂无售后单。订单出现退款或扣款需求时，可在上方提交。" />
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
                                  placeholder="已在渠道后台打款的凭证号"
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
                ? <Empty image={emptyStatsPng} imageAlt="小聚数据空状态" text="暂无资金变动。转账、红包、退款与扣款都会在这里留账。" />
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
type SettingsGroupKey = "basic" | "security" | "channels" | "team" | "skillGroups" | "accounts" | "quickLogin" | "members" | "sla" | "macros" | "tools" | "phrases" | "demo" | "update";
const SETTINGS_GROUPS: { key: SettingsGroupKey; label: string }[] = [
  { key: "basic", label: "基础与聊天窗口" },
  { key: "security", label: "个人 · 账号与安全" },
  { key: "channels", label: "接入渠道" },
  { key: "team", label: "团队成员与坐席" },
  { key: "skillGroups", label: "技能组管理" },
  { key: "accounts", label: "成员管理" },
  { key: "quickLogin", label: "快捷登录" },
  { key: "members", label: "会员等级" },
  { key: "sla", label: "工单 SLA" },
  { key: "macros", label: "宏管理" },
  { key: "tools", label: "AI HTTP 工具" },
  { key: "demo", label: "演示数据" },
  { key: "phrases", label: "快捷话术" },
  { key: "update", label: "检查更新" },
];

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
    if (op === "phone" && !/^1[3-9]\d{9}$/.test(phoneValue.trim())) { setError("请输入正确的 11 位手机号"); return; }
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
        <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/40 p-4 sm:items-center"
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
                    onKeyDown={(e) => { if (e.key === "Enter" && password) verify.mutate(); }} />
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
                      onChange={(e) => setPhoneValue(e.target.value)} placeholder="11 位手机号" />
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
                        onKeyDown={(e) => { if (e.key === "Enter") submitEdit(); }} />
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
  const accountsQ = useQuery({ queryKey: ["accounts"], queryFn: () => api.listAccounts({}) });
  const eventsQ = useQuery({ queryKey: ["accountEvents"], queryFn: () => api.listAccountEvents({}) });
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<
    | { kind: "add" } | { kind: "edit"; item: AccountItem }
    | { kind: "reset"; item: AccountItem } | { kind: "remove"; item: AccountItem } | null
  >(null);
  const [form, setForm] = useState({ account: "", name: "", role: "agent" as "admin" | "agent", password: "", phone: "", email: "" });
  const [modalError, setModalError] = useState("");
  const items = accountsQ.data?.items ?? [];
  const keyword = search.trim().toLowerCase();
  const visible = items.filter((a) => !keyword
    || [a.name, a.username, a.phone, a.email, a.authProvider === "wechat" ? "微信" : a.authProvider === "qq" ? "QQ" : ""].some((f) => f.toLowerCase().includes(keyword)));
  const defaultAdminPending = items.some((a) => a.username === "admin" && a.mustChangePassword);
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
    onSuccess: (_r, item) => { toast(item.enabled ? `已停用 ${item.name}，该账号立刻无法登录` : `已启用 ${item.name}`); invalidate(); },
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
      if (!/^1[3-9]\d{9}$/.test(form.account.trim()) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.account.trim())) {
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
          管理员可添加成员、切换角色、重置密码、停用或移除成员；普通客服只能接待对话、处理工单、看自己的数据。
          {accountsQ.data && (
            <span className="mt-0.5 block">
              成员 {items.length} 人 · 坐席已用 <span className="font-semibold text-[var(--text)] num">
                {accountsQ.data.onlineSeats}/{accountsQ.data.seatLimit}</span>
              {accountsQ.data.onlineSeats >= accountsQ.data.seatLimit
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
      <input aria-label="搜索成员" className={`${authInputCls} max-w-sm`} placeholder="搜索姓名 / 登录账号 / 手机号"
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
        {eventsQ.isLoading ? (
          <p className="mt-2 text-sm text-[var(--dim)]">正在加载操作记录…</p>
        ) : (eventsQ.data?.items.length ?? 0) === 0 ? (
          <p className="mt-2 text-sm text-[var(--dim)]">暂无成员操作记录，添加/重置/停用等操作会记在这里。</p>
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
        <div className="fixed inset-0 z-[85] flex items-end justify-center bg-black/40 p-4 sm:items-center"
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
                {modal.kind === "remove" && "移除后该账号立刻无法登录，坐席同步移除。此操作不可恢复，请确认。"}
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
                <AuthField label="角色">
                  <select aria-label="成员角色" className={authInputCls} value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value as "admin" | "agent" })}>
                    <option value="agent">普通客服</option>
                    <option value="admin">管理员</option>
                  </select>
                </AuthField>
                <AuthField label="绑定手机号">
                  <input {...FIELDS.updateAccount.phone} aria-label="绑定手机号" inputMode="tel" className={authInputCls} placeholder="11 位手机号，可留空"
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
        渠道开启但凭证未配齐时，登录页点击图标会提示未配置。第三方首次登录会自动在成员管理中
        建一条普通客服成员（可改名、改角色），并遵守坐席上限与角色权限。
      </p>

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
      <p className="text-sm text-[var(--dim)]">宏是「一键多步操作」：执行时依次发送回复、追加标签、指派客服、改状态，留空的步骤不执行。仅管理员可维护，全员可在工作台执行。</p>
      <form className="space-y-3 rounded-xl bg-[var(--surface2)] p-3"
        onSubmit={(e) => { e.preventDefault(); if (!form.name.trim()) { toast("请填写宏名称"); return; } save.mutate(); }}>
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
            placeholder="如：您好，已收到您的退款申请，我们马上为您核实处理。"
            value={form.replyBody} onChange={(e) => setForm({ ...form, replyBody: e.target.value })} />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="指派给">
            <select aria-label="宏指派给" className={inputCls} value={form.assignee}
              onChange={(e) => setForm({ ...form, assignee: e.target.value })}>
              <option value="">不指派</option>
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
      {q.isLoading ? (
        <p className="py-4 text-center text-sm text-[var(--dim)]">正在加载宏…</p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-6 text-center text-sm text-[var(--dim)]">
          暂无宏。在上方新建第一个宏，工作台会话操作区会出现「宏」下拉一键执行。
        </p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((m) => (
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

/* 技能组管理（仅管理员）：新建/编辑/删除组（组名、负责的问题类型），组内添加/移除客服成员。
   转接面板按组选人；删组只删成员关系，不删会话数据。 */
function SkillGroupSettings({ settings, toast, invalidate }: {
  settings: Settings; toast: (t: string) => void; invalidate: () => void;
}) {
  const q = useQuery({ queryKey: ["skillGroups"], queryFn: () => api.listSkillGroups({}) });
  const items = q.data?.items ?? [];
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
    onSuccess: () => { toast("技能组已删除，会话数据未受影响"); invalidate(); },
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
      <p className="text-sm text-[var(--dim)]">按问题类型分工：售前、售后、技术、投诉等。转接时先选组再选组内客服，或只选组进公共池。仅管理员可维护。</p>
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
      {q.isLoading ? (
        <p className="py-4 text-center text-sm text-[var(--dim)]">正在加载技能组…</p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--border)] px-4 py-6 text-center text-sm text-[var(--dim)]">
          暂无技能组。在上方新建第一个组（如售前组、售后组），再把客服加入组内，转接时即可按组选人。
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((g) => {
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
                    ? <span className="text-sm text-[var(--dim)]">组内暂无客服，转接到该组时进公共池。</span>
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
        accountStatus: s.accountStatus, notifyVisit: s.notifyVisit, notifyMessage: s.notifyMessage,
        soundReminder: s.soundReminder,
        quickButtons: isForm ? parsedQuick(quick) : s.quickButtons,
      });
      case "channels": return JSON.stringify(s.channels);
      case "team": return JSON.stringify({
        agents: s.agents, seatLimit: s.seatLimit, assignStrategy: s.assignStrategy,
        queueEnabled: s.queueEnabled, returningCustomerFirst: s.returningCustomerFirst,
      });
      case "quickLogin": return JSON.stringify({
        wechatAppId: s.wechatAppId, wechatRedirectUri: s.wechatRedirectUri,
        wechatAppSecret: isForm && s.wechatAppSecret ? "•" : "",
        qqAppId: s.qqAppId, qqRedirectUri: s.qqRedirectUri,
        qqAppKey: isForm && s.qqAppKey ? "•" : "",
      });
      case "members": return JSON.stringify(s.memberLevelNames);
      case "sla": return JSON.stringify(s.sla);
      case "tools": return JSON.stringify(s.httpTools.map((t) => ({ ...t, authValue: t.authValue ? "•" : "", hasAuth: undefined })));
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
        next.aiMode = settings.aiMode;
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
      if (clean("channels")) next.channels = settings.channels;
      if (clean("team")) {
        next.agents = settings.agents; next.seatLimit = settings.seatLimit;
        next.assignStrategy = settings.assignStrategy; next.queueEnabled = settings.queueEnabled;
        next.returningCustomerFirst = settings.returningCustomerFirst;
      }
      if (clean("members")) next.memberLevelNames = settings.memberLevelNames;
      if (clean("sla")) next.sla = settings.sla;
      if (clean("tools")) next.httpTools = settings.httpTools;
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
  const seatConvsQ = useQuery({ queryKey: ["conversations"], queryFn: () => api.listConversations({}) });
  const seatLoad = (name: string) => (seatConvsQ.data?.conversations ?? [])
    .filter((c) => !c.isDemo && c.status === "active" && c.assignee === name).length;
  const allPhrases = phrasesQ.data?.items ?? [];
  const [phraseScopeFilter, setPhraseScopeFilter] = useState<PhraseScopeFilter>("all");
  const visiblePhrases = filterPhrasesByScope(allPhrases, phraseScopeFilter);
  const [phraseForm, setPhraseForm] = useState<{ title: string; body: string; category: string; scope: PhraseScope }>({ title: "", body: "", category: "通用", scope: "team" });
  const [editingPhrase, setEditingPhrase] = useState<number | null>(null);

  const dirty: Record<SettingsGroupKey, boolean> = {
    basic: groupSnapshot(form, "basic", quickText, true) !== groupSnapshot(baseline, "basic", ""),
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
    update: false,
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
        payload.aiMode = form.aiMode; payload.quickButtons = parsedQuick(quickText);
        payload.accountStatus = form.accountStatus;
        payload.notifyVisit = form.notifyVisit; payload.notifyMessage = form.notifyMessage;
        payload.soundReminder = form.soundReminder;
      } else if (group === "quickLogin") {
        payload.wechatAppId = form.wechatAppId; payload.wechatRedirectUri = form.wechatRedirectUri;
        payload.wechatAppSecret = form.wechatAppSecret;
        payload.qqAppId = form.qqAppId; payload.qqRedirectUri = form.qqRedirectUri;
        payload.qqAppKey = form.qqAppKey;
      } else if (group === "channels") payload.channels = form.channels;
      else if (group === "team") {
        payload.agents = form.agents; payload.seatLimit = form.seatLimit;
        payload.assignStrategy = form.assignStrategy; payload.queueEnabled = form.queueEnabled;
        payload.returningCustomerFirst = form.returningCustomerFirst;
      } else if (group === "members") payload.memberLevelNames = form.memberLevelNames;
      else if (group === "sla") payload.sla = form.sla;
      else if (group === "tools") payload.httpTools = form.httpTools;
      return api.saveSettings({ settings: payload });
    },
    onSuccess: (_r, group) => {
      toast(`「${SETTINGS_GROUPS.find((g) => g.key === group)?.label ?? ""}」已保存`);
      if (group === "quickLogin") {
        // AppSecret / AppKey 已落库，表单清空明文（服务端回读只给 has 标记）
        setForm((prev) => ({
          ...prev,
          hasWechatSecret: prev.hasWechatSecret || Boolean(prev.wechatAppSecret), wechatAppSecret: "",
          hasQqAppKey: prev.hasQqAppKey || Boolean(prev.qqAppKey), qqAppKey: "",
        }));
      }
      if (group === "tools") {
        // 凭据已落库，表单里清空明文（服务端回读只给 hasAuth），避免保存后仍显示未保存
        setForm((prev) => ({
          ...prev,
          httpTools: prev.httpTools.map((t) => ({ ...t, hasAuth: t.hasAuth || Boolean(t.authValue), authValue: "" })),
        }));
      }
      invalidate();
    },
    onError: (e) => toast(e instanceof Error && e.message ? e.message : "保存失败，请检查填写内容"),
  });
  const handleSaveGroup = (group: SettingsGroupKey) => {
    if (group === "basic") {
      if (!form.brandName.trim()) { toast("客服名称不能为空"); return; }
      if (!form.aiName.trim()) { toast("AI 客服名字不能为空"); return; }
    }
    if (group === "quickLogin") {
      if (form.wechatRedirectUri.trim() && !form.wechatRedirectUri.trim().startsWith("https://")) {
        toast("微信授权回调 redirect_uri 请填写 https 地址"); return;
      }
      if (form.qqRedirectUri.trim() && !form.qqRedirectUri.trim().startsWith("https://")) {
        toast("QQ 回调地址请填写 https 地址"); return;
      }
    }
    if (group === "channels" && form.channels.every((c) => !c.enabled)) { toast("至少启用一个接入渠道"); return; }
    if (group === "team" && (form.agents.length === 0 || form.agents.some((a) => !a.name.trim()))) {
      toast("至少保留一位客服，且姓名不能为空"); return;
    }
    if (group === "team") {
      const onlineSeats = form.agents.filter((a) => a.enabled && a.presence !== "offline").length;
      if (onlineSeats > form.seatLimit) {
        toast(`坐席已满：当前在线 ${onlineSeats} 人，已超过坐席上限 ${form.seatLimit} 个，请先将不在岗的客服强制离线再上线`);
        return;
      }
    }
    if (group === "members" && form.memberLevelNames.some((n) => !n.trim())) {
      toast("会员等级名称不能为空"); return;
    }
    if (group === "sla" && (["低", "普通", "高", "紧急"] as const).some((p) => {
      const cfg = form.sla[p];
      return !(cfg.firstResponseHours >= 0.1 && cfg.firstResponseHours <= 720
        && cfg.resolveHours >= 0.1 && cfg.resolveHours <= 2160);
    })) {
      toast("SLA 时限需为正数：首次响应 0.1–720 小时，解决 0.1–2160 小时"); return;
    }
    if (group === "tools" && form.httpTools.some((t) => !t.name.trim() || (t.enabled && !t.url.startsWith("https://")))) {
      toast("AI 工具名称不能为空，启用的工具需填公网 https 地址"); return;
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
      const text = r.total > 0
        ? `已清除演示数据：对话 ${r.conversations} 条、工单 ${r.tickets} 条、模板问答 ${r.knowledge} 条、模板话术 ${r.phrases} 条，真实数据未受影响。`
        : "当前没有演示数据，无需清除。";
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
                  ? "bg-[var(--accent)] font-semibold text-[var(--on-accent)]"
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
        <Field label="欢迎语"><textarea {...FIELDS.saveSettings.settings.welcome} aria-label="欢迎语" className={`${inputCls} resize-none`} rows={2} value={form.welcome} onChange={(e) => setForm({ ...form, welcome: e.target.value })} /></Field>
        <Field label="离线提示"><textarea {...FIELDS.saveSettings.settings.offlineMessage} aria-label="离线提示" className={`${inputCls} resize-none`} rows={2} value={form.offlineMessage} onChange={(e) => setForm({ ...form, offlineMessage: e.target.value })} /></Field>
        <Field label="快捷按钮（逗号分隔，最多 8 个）"><input aria-label="快捷按钮" className={inputCls} value={quickText} onChange={(e) => setQuickText(e.target.value)} /></Field>
        <Field label="AI 接待方式">
          <select aria-label="AI 接待方式" className={inputCls} value={form.aiMode} onChange={(e) => setForm({ ...form, aiMode: e.target.value as Settings["aiMode"] })}>
            <option value="always">始终接待（答不了转人工）</option>
            <option value="offline">仅客服离线时接待</option>
            <option value="off">关闭 AI，全部转人工</option>
          </select>
        </Field>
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
          浏览器自动播放限制：需先在页面上点过一次，提示音才能出声。
        </p>
      </section>

      <section id="settings-security" aria-label="个人账号与安全" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("security", "个人 · 账号与安全", false)}
        <AccountSecurity settings={settings} currentUser={currentUser} toast={toast} invalidate={invalidate} />
      </section>

      <section id="settings-channels" aria-label="接入渠道" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("channels", "接入渠道")}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {form.channels.map((c, i) => (
            <label key={c.name} className="flex items-center gap-2 rounded-lg bg-[var(--surface2)] px-3 py-2.5 text-sm">
              <input type="checkbox" checked={c.enabled} aria-label={`启用${c.name}渠道`}
                onChange={(e) => setForm({ ...form, channels: form.channels.map((x, j) => j === i ? { ...x, enabled: e.target.checked } : x) })} />
              {c.name}
            </label>
          ))}
        </div>
      </section>

      <section id="settings-team" aria-label="团队成员与坐席" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("team", "团队成员与坐席")}
        {(() => {
          const onlineSeats = form.agents.filter((a) => a.enabled && a.presence !== "offline").length;
          const seatsFull = onlineSeats >= form.seatLimit;
          return (
            <div className="space-y-2">
              <p className="text-sm">
                坐席已用 <span className="font-bold num">{onlineSeats}/{form.seatLimit}</span>
                <span className="text-[var(--dim)]">（坐席是同一时间能在线接待的人数，账号可开很多个不受限；切到离线就不占坐席）</span>
              </p>
              {seatsFull && (
                <p role="alert" className="rounded-xl bg-purple-500/10 px-3 py-2 text-sm font-medium text-purple-700 dark:text-purple-300">
                  坐席已满：新客服能登录工作台但连不上对话。可将不在岗的客服「强制离线」腾出坐席，或调高坐席上限。
                </p>
              )}
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-36">
                  <Field label="坐席上限">
                    <input aria-label="坐席上限" type="number" min={1} max={50} className={inputCls} value={form.seatLimit}
                      onChange={(e) => setForm({ ...form, seatLimit: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })} />
                  </Field>
                </div>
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
          新增账号不受坐席数限制，新坐席默认离线不占坐席；上线时若坐席已满会明确提示。转接与自动分配按在线状态与当前接待量选人，离线、停用或接满的坐席不再被分配新对话。
        </p>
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

      <HttpTools form={form} setForm={setForm} toast={toast} header={groupHeader("tools", "AI HTTP 工具")} />

      <section id="settings-demo" aria-label="演示数据" className="scroll-mt-16 space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 lg:scroll-mt-5">
        {groupHeader("demo", "演示数据", false)}
        <p className="text-sm text-[var(--dim)]">
          {demoCounts
            ? demoCounts.total > 0
              ? `当前有演示对话 ${demoCounts.conversations} 条、演示工单 ${demoCounts.tickets} 条、模板问答 ${demoCounts.knowledge} 条、模板话术 ${demoCounts.phrases} 条。演示数据不计入数据统计与客户汇总，工单列表默认隐藏；你改过内容的模板会转为自己的数据，不会被清除。`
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
        <p className="text-xs text-[var(--dim)]">团队话术全员可见，个人话术仅你（{currentUser.agentName}）可见；话术添加/编辑即时保存，不用点分组保存。</p>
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
        {allPhrases.length > 0 && (
          <PhraseScopeTabs value={phraseScopeFilter} onChange={setPhraseScopeFilter} items={allPhrases} ariaLabel="话术列表范围筛选" />
        )}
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
            <li className="text-sm text-[var(--dim)]">暂无{PHRASE_SCOPE_LABEL[phraseScopeFilter === "personal" ? "personal" : "team"]}，在上方新建时把范围选为{phraseScopeFilter === "personal" ? "「个人话术」" : "「团队话术」"}即可。</li>
          )}
        </ul>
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
      <p className="text-xs text-[var(--dim)]">改完记得点本组右上角「保存本组」。</p>
    </section>
  );
}
