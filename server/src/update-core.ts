/* 在线更新共享核心（纯逻辑，无宿主能力）：版本、地址校验、向更新服务查新版。
   动作层与宿主层共用同一份，避免版本号与校验规则两处漂移。 */
export const CURRENT_VERSION = "4.9.19";

/* 验签公钥为内置信任锚，绝不从网络取；部署方可用环境变量覆盖（宿主层读取） */
export const UPDATE_PUBLIC_KEY_PEM = [
  "-----BEGIN PUBLIC KEY-----",
  "MCowBQYDK2VwAyEAPRRiXHdl8LA+bchosWLatfpk/zwuo2v0ASodZB3Kdfk=",
  "-----END PUBLIC KEY-----",
].join("\n");
export const UPDATE_KEY_ID = "ed25519-1";
export const UPDATE_MAX_PACKAGE_BYTES = 200 * 1024 * 1024;
export const UPDATE_CHECK_FAILED = "检查更新失败，请确认更新服务地址可访问后重试";

export type UpdateSettingsFields = {
  updateServerUrl: string;
  updateChannel: "stable" | "beta";
  updateAutoInstall: boolean;
};

export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/* 更新地址校验：loopback（localhost / 127.0.0.0/8 / ::1）允许 http，
   其余必须 https；拒绝内网段与带用户名密码的地址。 */
export function validateUpdateUrl(
  raw: string,
): { ok: true; url: URL } | { ok: false; message: string } {
  let url: URL;
  try { url = new URL(raw); }
  catch { return { ok: false, message: "更新服务地址不合法，请在设置中填写完整的更新服务地址" }; }
  if (url.username || url.password) {
    return { ok: false, message: "更新服务地址不能包含用户名密码，请填写不带账号密码的地址" };
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const loopback = host === "localhost" || host === "::1"
    || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
  const privateHost = /^10\./.test(host) || /^192\.168\./.test(host)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    || host.endsWith(".local") || host.endsWith(".internal")
    || host.endsWith(".localhost")
    || /^169\.254\./.test(host) || host === "0.0.0.0" || /^0\./.test(host)
    || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) // CGNAT
    || /^192\.0\.[02]\./.test(host) || /^198\.(18|19)\./.test(host)
    || /^198\.51\.100\./.test(host) || /^203\.0\.113\./.test(host)
    || /^(22[4-9]|2[3-5]\d)\./.test(host) // 组播/保留
    || host.startsWith("fe80:") || /^f[cd][0-9a-f]{2}:/.test(host)
    || host.startsWith("ff") && host.includes(":") // IPv6 组播
    || host.startsWith("::ffff:"); // IPv4 映射形式一律拒，防绕过字面校验
  if (privateHost && !loopback) {
    return { ok: false, message: "更新服务地址不能是内网地址，请填写公网更新服务地址（本机调试可用 localhost）" };
  }
  if (loopback) {
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { ok: false, message: "更新服务地址必须是 http 或 https 地址" };
    }
  } else if (url.protocol !== "https:") {
    return { ok: false, message: "更新服务地址必须是 https 地址（本机 localhost 调试可使用 http）" };
  }
  return { ok: true, url };
}

export type UpdateCheckOutcome =
  | { kind: "error"; message: string }
  | { kind: "up_to_date"; latestVersion: string; message: string }
  | {
      kind: "update_available"; latestVersion: string; notes: string[];
      forced: boolean; downloadUrl: string; sha256: string; size: number;
      signature: string; keyId: string; channel: string;
    };
export type AvailableUpdate = Extract<UpdateCheckOutcome, { kind: "update_available" }>;

/* 向更新服务查新版；灰度分桶由服务端按 instance 决定，客户端只传实例 id。
   返回字段缺失/非法一律判 error，不把半成品当有更新。 */
export async function fetchUpdateCheck(
  config: { serverUrl: string; channel: string }, instanceId: string,
): Promise<UpdateCheckOutcome> {
  const base = config.serverUrl.replace(/\/+$/, "");
  const query = new URLSearchParams({
    product: "server", channel: config.channel, platform: "all",
    current: CURRENT_VERSION, instance: instanceId,
  });
  let data: Record<string, unknown>;
  try {
    /* v2.7.10：手动跟随重定向并逐跳复检——此前 fetch 自动跟随，
       公网更新服务 302 到 http://169.254.169.254/ 等内网地址时
       服务端照样去请求（SSRF），与 HTTP 工具/验证码同口径。 */
    let checkUrl = `${base}/api/updates/check?${query.toString()}`;
    let res: Response | null = null;
    for (let hop = 0; hop <= 3; hop++) {
      if (!validateUpdateUrl(checkUrl).ok) return { kind: "error", message: UPDATE_CHECK_FAILED };
      res = await fetch(checkUrl, {
        headers: { Accept: "application/json" },
        redirect: "manual", signal: AbortSignal.timeout(10000),
      });
      if (![301, 302, 303, 307, 308].includes(res.status)) break;
      const loc = res.headers.get("location");
      if (!loc || hop === 3) return { kind: "error", message: UPDATE_CHECK_FAILED };
      checkUrl = new URL(loc, checkUrl).toString();
    }
    if (!res) return { kind: "error", message: UPDATE_CHECK_FAILED };
    if (!res.ok) return { kind: "error", message: UPDATE_CHECK_FAILED };
    /* v2.7.7：流式限读 512KB，旧实现 text() 全量进内存后才查大小，
       异常更新服务超大响应可打爆内存 */
    let text: string;
    if (!res.body) {
      text = await res.text();
      if (text.length > 512 * 1024) return { kind: "error", message: UPDATE_CHECK_FAILED };
    } else {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 512 * 1024) {
          await reader.cancel().catch(() => {});
          return { kind: "error", message: UPDATE_CHECK_FAILED };
        }
        chunks.push(value);
      }
      const out = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) { out.set(c, off); off += c.byteLength; }
      text = new TextDecoder().decode(out);
    }
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object") return { kind: "error", message: UPDATE_CHECK_FAILED };
    data = parsed as Record<string, unknown>;
  } catch { return { kind: "error", message: UPDATE_CHECK_FAILED }; }
  const latestVersion = typeof data.latestVersion === "string" ? data.latestVersion.trim() : "";
  if (data.ok !== true || !/^\d+\.\d+\.\d+$/.test(latestVersion)
    || typeof data.updateAvailable !== "boolean") {
    return { kind: "error", message: UPDATE_CHECK_FAILED };
  }
  if (!data.updateAvailable || compareVersions(latestVersion, CURRENT_VERSION) <= 0) {
    return {
      kind: "up_to_date", latestVersion,
      message: typeof data.message === "string" && data.message ? data.message : "已是最新版本",
    };
  }
  const sha256 = typeof data.sha256 === "string" ? data.sha256.trim() : "";
  const signature = typeof data.signature === "string" ? data.signature.trim() : "";
  const downloadUrl = typeof data.downloadUrl === "string" ? data.downloadUrl.trim() : "";
  const size = typeof data.size === "number" ? data.size : NaN;
  if (!/^[0-9a-fA-F]{64}$/.test(sha256) || !signature || !downloadUrl
    || !Number.isFinite(size) || size <= 0) {
    return { kind: "error", message: UPDATE_CHECK_FAILED };
  }
  const notes = Array.isArray(data.changelog)
    ? data.changelog.filter((n): n is string => typeof n === "string").slice(0, 20) : [];
  return {
    kind: "update_available", latestVersion, notes,
    forced: data.forced === true, downloadUrl, sha256, size, signature,
    keyId: typeof data.keyId === "string" ? data.keyId : "",
    channel: typeof data.channel === "string" && data.channel ? data.channel : config.channel,
  };
}
