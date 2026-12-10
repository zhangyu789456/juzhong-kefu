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
