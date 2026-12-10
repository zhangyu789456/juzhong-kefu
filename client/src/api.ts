// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. `createActionClient` returns a proxy that POSTs `{action, args}`
// to `./actions` and returns the typed response.
//
// `import type { Actions }` is type-only by design: the client bundle never
// pulls in any server runtime (bun:sqlite, file APIs, etc.). With
// `verbatimModuleSyntax: true`, dropping `type` is a compile error.

import type { Actions } from "../../server/src/actions";
import { createActionClient } from "@hatch/space-sdk/client";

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

const rawApi = createActionClient<typeof Actions>();
export const api = new Proxy(rawApi, {
  get(target, prop, receiver) {
    const value = Reflect.get(target, prop, receiver) as unknown;
    if (typeof value !== "function") return value;
    return (args: Record<string, unknown> = {}) =>
      (value as (a: Record<string, unknown>) => unknown)({
        sessionToken: storedSessionToken(),
        ...args,
      });
  },
}) as typeof rawApi;

// Re-exported for convenience so client code can do
//
//     import { api, type ApiResponse } from "./api";
//     type Article = ApiResponse<typeof api, "listArticles">["articles"][number];
//
// They are also available directly from "@hatch/space-sdk/client".
export type { ApiRequest, ApiResponse } from "@hatch/space-sdk/client";
