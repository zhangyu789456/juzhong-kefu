// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. `createActionClient` returns a proxy that POSTs `{action, args}`
// to `./actions` and returns the typed response.
//
// `import type { Actions }` is type-only by design: the client bundle never
// pulls in any server runtime (bun:sqlite, file APIs, etc.). With
// `verbatimModuleSyntax: true`, dropping `type` is a compile error.

import type { Actions } from "../../server/src/actions";
import { createActionClient, type ApiResponse } from "./sdk-client";

/* 登录会话令牌：记住登录时存 localStorage（刷新/重开保持），
   不记住时存 sessionStorage（关标签页失效）。每次动作请求自动带上，
   服务端校验会话与角色；公开动作（访客端等）会忽略多余字段。 */
export const SESSION_STORAGE_KEY = "juzhong-session-token";

export function storedSessionToken(): string {
  try {
    return localStorage.getItem(SESSION_STORAGE_KEY)
      ?? sessionStorage.getItem(SESSION_STORAGE_KEY) ?? "";
  } catch { return ""; }
}
export function saveSessionToken(token: string, remember: boolean) {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    (remember ? localStorage : sessionStorage).setItem(SESSION_STORAGE_KEY, token);
  } catch { /* 存储不可用时本次会话仍可用（内存状态） */ }
}
export function clearSessionToken() {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch { /* 忽略 */ }
}

/* 访客通话令牌：visitorStart 签发、与对话绑定，明文只在签发时返回一次。
   与对话 id 一起存在 localStorage（同一浏览器多标签页共享），只随对话
   创建/清除而写入/清除；通话动作（发起/信令/接听/拒绝/挂断/拉取）访客侧
   每次调用都带上，服务端校验令牌与对话的绑定关系与有效期。 */
const VISITOR_TOKEN_STORAGE_KEY = "juzhong-visitor-token";

export function storedVisitorToken(conversationId: number): string {
  try {
    const raw = localStorage.getItem(VISITOR_TOKEN_STORAGE_KEY);
    if (!raw) return "";
    const parsed = JSON.parse(raw) as { conversationId?: unknown; token?: unknown };
    return parsed.conversationId === conversationId && typeof parsed.token === "string"
      ? parsed.token : "";
  } catch { return ""; }
}
export function saveVisitorToken(conversationId: number, token: string) {
  try {
    localStorage.setItem(VISITOR_TOKEN_STORAGE_KEY,
      JSON.stringify({ conversationId, token }));
  } catch { /* 存储不可用时本次会话仍可用（内存状态） */ }
}
export function clearVisitorToken() {
  try { localStorage.removeItem(VISITOR_TOKEN_STORAGE_KEY); } catch { /* 忽略 */ }
}

/* 嵌入访客窗（客户站点 iframe，/?juzhong-embed=1）：绝不带客服登录会话。
   同一浏览器若在客服域名登录过工作台，localStorage 里有会话令牌；
   带上它 getConversation 会走客服模式下发内部字段，令牌过期还会让
   访客聊天直接报错。嵌入模式一律以访客身份（visitorToken）访问。 */
export const IS_EMBED = typeof window !== "undefined"
  && new URLSearchParams(window.location.search).get("juzhong-embed") === "1";

const rawApi = createActionClient<typeof Actions>();
export const api = new Proxy(rawApi, {
  get(target, prop, receiver) {
    const value = Reflect.get(target, prop, receiver) as unknown;
    if (typeof value !== "function") return value;
    return (args: Record<string, unknown> = {}) =>
      (value as (a: Record<string, unknown>) => unknown)({
        sessionToken: IS_EMBED ? "" : storedSessionToken(),
        ...args,
        ...(IS_EMBED ? { sessionToken: "" } : {}),
      });
  },
}) as typeof rawApi;

// Re-exported for convenience so client code can do
//
//     import { api, type ApiResponse } from "./api";
//     type Article = ApiResponse<typeof api, "listArticles">["articles"][number];
//
// They are defined in "./sdk-client".
export type { ApiRequest, ApiResponse } from "./sdk-client";

/* ================= v1.8.0 增量同步层 =================
   轮询不再每次全量拉取：对话列表带 sinceUpdatedAt 只收变更行，
   对话详情带 sinceMessageId/sinceEventId 只收新消息/新事件，
   本地按 id 合并后返回与全量相同的形状，页面代码无感知。
   v3.9.6 起详情增量另带近 2 分钟内变更的旧消息（撤回/引用快照
   清空/重发成功/OCR 落库/附件清理），按 id 覆盖缓存，撤回内容
   不再残留到全量校准。每 30 秒强制全量校准一次（覆盖删除、
   占用状态随时间变化等增量带不到的变更）；老服务端不返回
   sync 字段时自动退回全量行为。 */
type ConvListResult = ApiResponse<typeof api, "listConversations">;
type ConvDetailResult = ApiResponse<typeof api, "getConversation">;
const FULL_REFRESH_MS = 30000;

type ListCache = {
  rows: Map<number, ConvListResult["conversations"][number]>;
  since: number;
  lastFull: number;
};
const listCaches = new Map<string, ListCache>();
/* v2.7.8：增量缓存设上限淘汰最旧——键含会话令牌/筛选组合，长期
   不刷新页面、切账号/切筛选会无界堆积（详情缓存还含全部消息）。
   Map 按插入序淘汰，超限删最旧的，行为口径不变（下次全量重拉）。 */
function capCache<K, V>(map: Map<K, V>, max: number) {
  while (map.size > max) {
    const oldest = map.keys().next().value as K;
    map.delete(oldest);
  }
}

export async function listConversationsSync(
  args: { bucket?: "mine" | "waiting" | "all" | "snoozed" | "closed"; tag?: string;
    starredOnly?: boolean; awaitingOnly?: boolean;
    /* v4.2.0：只看我关注的会话（服务端 followedOnly） */
    followedOnly?: boolean;
    sort?: "recent" | "waiting_longest";
    /* v3.0.6 搜索/渠道/演示开关服务端筛选，缓存键含三参 */
    search?: string; channel?: string; includeDemo?: boolean } = {},
): Promise<ConvListResult> {
  const bucket = args.bucket ?? "all";
  const tag = args.tag ?? "";
  const sort = args.sort ?? "recent";
  const search = args.search ?? "";
  const channel = args.channel ?? "all";
  const includeDemo = args.includeDemo ?? true;
  const key = `${storedSessionToken()}|${bucket}|${tag}|${args.starredOnly ? "starred" : ""}|${args.awaitingOnly ? "awaiting" : ""}|${args.followedOnly ? "followed" : ""}|${sort}|${search}|${channel}|${includeDemo ? "demo" : ""}`;
  let cache = listCaches.get(key);
  const full = !cache || Date.now() - cache.lastFull > FULL_REFRESH_MS;
  const res = await api.listConversations({
    bucket, tag, starredOnly: args.starredOnly ?? false,
    awaitingOnly: args.awaitingOnly ?? false,
    followedOnly: args.followedOnly ?? false, sort,
    search, channel, includeDemo,
    sinceUpdatedAt: full ? 0 : (cache?.since ?? 0),
    includeSearchText: full,
  });
  if (!res.sync) { // 老服务端：无增量协议，原样返回
    listCaches.delete(key);
    return res;
  }
  if (!full && res.sync.truncated) { // 变更太多被截断：强制全量重拉
    listCaches.delete(key);
    return listConversationsSync(args);
  }
  if (full || !cache) {
    cache = { rows: new Map(), since: 0, lastFull: Date.now() };
    listCaches.set(key, cache);
    capCache(listCaches, 20);
  }
  for (const id of res.removedIds ?? []) cache.rows.delete(id);
  for (const c of res.conversations) {
    const old = cache.rows.get(c.id);
    // 增量行不带 searchText：保留旧值并拼上最新消息，本地搜索不丢内容
    if (old && !c.searchText) {
      c.searchText = `${old.searchText} ${c.lastMessage}`.slice(-4000);
    }
    cache.rows.set(c.id, c);
  }
  cache.since = res.sync.serverTime;
  /* v2.9.7：增量合并后先按待处理优先保留 200 条再按展示序排，
     此前纯按最近更新截断，近期已关闭刷满后更早等待中被本地
     缓存挤掉（服务端优先窗口会被前端截断抵消）。 */
  const statusRank = (s: string) =>
    s === "waiting" ? 0 : s === "active" ? 1 : s === "bot" ? 2 : s === "snoozed" ? 3 : 4;
  const kept = [...cache.rows.values()]
    .sort((a, b) => Number(b.pinned) - Number(a.pinned)
      || statusRank(a.status) - statusRank(b.status)
      || (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : b.id - a.id))
    .slice(0, 200);
  const conversations = kept
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return Number(b.pinned) - Number(a.pinned);
      if (sort === "waiting_longest") {
        const aw = a.waitingSince, bw = b.waitingSince;
        if (aw && bw && aw !== bw) return aw < bw ? -1 : 1;
        if (aw && !bw) return -1;
        if (!aw && bw) return 1;
      }
      return a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : b.id - a.id;
    });
  return { conversations, removedIds: [], sync: res.sync,
    total: res.total, limit: res.limit, counts: res.counts };
}

type DetailCache = {
  messages: Map<number, ConvDetailResult["messages"][number]>;
  events: Map<number, ConvDetailResult["events"][number]>;
  lastMessageId: number;
  lastEventId: number;
  lastFull: number;
};
const detailCaches = new Map<string, DetailCache>();

export async function getConversationSync(
  id: number,
  visitorToken = "",
): Promise<ConvDetailResult> {
  const key = `${storedSessionToken()}|${visitorToken}|${id}`;
  let cache = detailCaches.get(key);
  const full = !cache || Date.now() - cache.lastFull > FULL_REFRESH_MS;
  const res = await api.getConversation({
    id,
    visitorToken,
    sinceMessageId: full ? 0 : (cache?.lastMessageId ?? 0),
    sinceEventId: full ? 0 : (cache?.lastEventId ?? 0),
  });
  if (!res.sync || !res.conversation) {
    detailCaches.delete(key);
    return res;
  }
  if (full || !cache) {
    cache = { messages: new Map(), events: new Map(), lastMessageId: 0, lastEventId: 0, lastFull: Date.now() };
    detailCaches.set(key, cache);
    capCache(detailCaches, 30);
  }
  for (const m of res.messages) cache.messages.set(m.id, m);
  for (const e of res.events) cache.events.set(e.id, e);
  // 展示只用最近 1000 条/100 条，缓存本体同样按 id 截断不无界增长
  // （事件下发为倒序，不能按插入序淘汰，会误删最新事件）
  for (const map of [cache.messages, cache.events] as const) {
    const max = map === cache.messages ? 1000 : 100;
    if (map.size > max) {
      const ids = [...map.keys()].sort((a, b) => a - b);
      for (const id of ids.slice(0, map.size - max)) map.delete(id);
    }
  }
  cache.lastMessageId = Math.max(cache.lastMessageId, res.sync.lastMessageId);
  cache.lastEventId = Math.max(cache.lastEventId, res.sync.lastEventId);
  const messages = [...cache.messages.values()].sort((a, b) => a.id - b.id).slice(-1000);
  const events = [...cache.events.values()].sort((a, b) => b.id - a.id).slice(0, 100);
  return { ...res, messages, events };
}

/* SSE 实时通知（服务端 SSE_ENABLED=true 才有；默认关时连接直接失败并关闭，
   轮询照常）。连上后收到 invalidate 立即刷新，轮询间隔可放宽（见 App）。 */
let sseConnected = false;
export function isSseConnected(): boolean { return sseConnected; }
export function connectSse(onInvalidate: () => void): () => void {
  const token = storedSessionToken();
  if (!token || typeof EventSource === "undefined") return () => {};
  /* v2.7.11：长期会话令牌不再拼进 /events URL（会进反代日志/历史）。
     先用请求头 POST /events/ticket 换 60 秒一次性订阅票，再带票订阅；
     票用过即废，断线重连必须换新票（不能靠 EventSource 同 URL 自动
     重连）。服务端未开 SSE 时换票 404，直接放弃走轮询不反复重试。 */
  let closed = false;
  let es: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  let hadConnected = false;
  /* 断线退避重连不设次数上限：服务重启/部署常超过旧版 3 次×3 秒窗口，
     放弃后实时通知要等刷新页面才恢复。3 秒起、翻倍、封顶 30 秒；
     期间轮询照常兜底，压力与轮询同量级。仅「SSE 未开启（404）/
     令牌失效（401）/跨站拒绝（403）」是确定性失败，停止重试；
     503（订阅票/连接数暂时满）与 5xx、网络错误都按暂时故障重试。 */
  const scheduleRetry = () => {
    if (closed) return;
    failures++;
    const delay = Math.min(30000, 3000 * 2 ** Math.min(failures - 1, 4));
    retryTimer = setTimeout(() => void connect(), delay);
  };
  const connect = async () => {
    if (closed) return;
    let ticket = "";
    try {
      const r = await fetch("./events/ticket", {
        method: "POST",
        headers: { "x-session-token": token },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) {
        sseConnected = false;
        if (r.status === 404 || r.status === 401 || r.status === 403) return;
        scheduleRetry();
        return;
      }
      const body = await r.json().catch(() => null) as { ticket?: unknown } | null;
      ticket = typeof body?.ticket === "string" ? body.ticket : "";
    } catch { /* 网络抖动/换票超时走下方重试 */ }
    if (closed) return;
    if (!ticket) { sseConnected = false; scheduleRetry(); return; }
    const source = new EventSource(`./events?ticket=${encodeURIComponent(ticket)}`);
    es = source;
    source.addEventListener("ready", () => {
      failures = 0;
      sseConnected = true;
      // 重连成功立即刷新一次，补上断线期间错过的变更通知
      if (hadConnected) onInvalidate();
      hadConnected = true;
    });
    source.addEventListener("invalidate", () => onInvalidate());
    source.onerror = () => {
      if (es !== source) return; // 同一连接重复 error 只排一次重连
      sseConnected = false;
      source.close();
      es = null;
      // 换新票重连，不让 EventSource 拿废票无限重连
      scheduleRetry();
    };
  };
  void connect();
  return () => {
    closed = true;
    sseConnected = false;
    if (retryTimer) clearTimeout(retryTimer);
    es?.close();
  };
}
