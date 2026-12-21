/**
 * 聚众客服一行嵌入 SDK（/embed.js，runner 动态下发）。
 *
 * 客户站点只需一行：
 *   <script src="https://客服域名/embed.js" data-channel-id="渠道ID"></script>
 * 可选 data-* 覆盖后台「设置 → 网站嵌入」的默认样式：
 *   data-style="circle|pill|icon-text"  悬浮按钮样式（圆形/胶囊/图标+文字）
 *   data-position="bottom-right|bottom-left"
 *   data-color="#2563eb"  主题色（按钮+聊天窗顶栏）
 *   data-label="在线客服"  胶囊/图标+文字的文案
 *   data-offset-x / data-offset-y  距边距离 px（0–80）
 *   data-visitor-name / data-member-id / data-contact / data-routing
 *   data-identity-timestamp / data-identity-signature
 *     访客身份签名（v4.4.0）：商家服务端对
 *     "juzhong-identity-v1\n<memberId>\n<visitorName>\n<contact>\n<unix秒>"
 *     做 HMAC-SHA256 hex，开启身份验证后带会员标识建
 *     会话必填（5 分钟窗口）；也可运行时
 *     jz.identify({id, profile:{name, contact}, signature, timestamp})。
 *     签名密钥只放商家服务端，绝不写进页面。
 *   data-language="zh-CN|en|zh-TW|ja|ko|es|fr|de"  data-form="1"（先填表单再开聊，默认点开直聊）
 *   data-presend="预填消息"  data-auto-open="1"（进页自动展开）
 *   data-hide="1"（不显示悬浮按钮，只留 window.juzhong 命令）
 *   data-proactive-delay="30"  停留主动邀请延迟秒（0=关闭，0–600）
 *   data-proactive-text="您好，有什么可以帮您？"  主动邀请气泡文案（≤60 字）
 *   data-context-card='{"type":"product","title":"...","priceCents":9900}'
 *     带上下文咨询（v2.8.5）：把当前商品/订单卡片带进对话；
 *     也可运行时 jz.setContext(card) / jz.sendCard(card, "一句话")。
 *     卡片协议：product{title,priceCents,imageUrl,url,sku,stockLabel,
 *     attributes[{label,value}]} / order{orderNo,title,amountCents,
 *     statusLabel,logisticsLabel,items[{name,qty,priceCents}],url}，
 *     金额整数分，链接只认 http/https，服务端校验后落库。
 *
 * 主动邀请（v2.6.0）：页面停留达到延迟且未打开过聊天、未关闭过气泡、
 * 无未读/邀请气泡在显时，弹一次气泡；点击打开聊天，点 × 关闭后本
 * 会话不再弹（sessionStorage 按站点域名+渠道记忆，防串站）。
 *
 * 悬浮层跑在 Shadow DOM 里，客户站点 CSS 污染不进来、我们的样式也不外泄；
 * 聊天窗是 iframe（/?juzhong-embed=1），访客会话/令牌都在客服域名下，
 * 与宿主页面隔离。未读角标/新消息气泡/客服邀请经 postMessage 上报宿主层，
 * 宿主层只认本 iframe 且 origin 与脚本域名一致的消息。
 *
 * window.juzhong / window.juzhongLink 与站内 SDK 同一契约：
 * open/close/toggle/identify/reset/setPresend/setLocale/setColorScheme/
 * setRouting/setContext/sendCard/registerQuickReply/registerComposerAction/setPickerData/
 * openPicker/on/off/heartbeatNow/isOpen/state + juzhong:ready 事件。
 *
 * 视觉量测（visual_reference_first_build，2026-12-14 实看参考图）：
 * Intercom 官方帮助截图 / Crisp 官网图：圆形启动钮约 56px、距边约 20px、
 * 面板宽 340–400px、圆角 16–18px、面板底边在启动钮上方约 12px、
 * 柔和多层阴影；同类产品公开示意图的通行形态为蓝顶栏+右下圆钮，本实现为原创。
 * 本实现取原创参数：钮 56px（胶囊高 52px）、面板 380×min(600px,100dvh-116px)、
 * 圆角 16px、距边默认 20px、移动端（≤640px）展开全屏。文案/图标/代码原创。
 */

export type EmbedDefaults = {
  brandName: string;
  channelId: string;
  widgetColor: string;
  style: "circle" | "pill" | "icon-text";
  position: "bottom-right" | "bottom-left";
  color: string;
  label: string;
  offsetX: number;
  offsetY: number;
  proactiveDelaySec: number;
  proactiveText: string;
};

export const EMBED_FALLBACK: EmbedDefaults = {
  brandName: "聚众客服", channelId: "", widgetColor: "#2563eb",
  style: "circle", position: "bottom-right", color: "",
  label: "在线客服", offsetX: 20, offsetY: 20,
  proactiveDelaySec: 30, proactiveText: "您好，有什么可以帮您？",
};

const HEX = /^#[0-9a-fA-F]{6}$/;
export function sanitizeEmbedDefaults(raw: unknown): EmbedDefaults {
  const s = (raw ?? {}) as Record<string, any>;
  const e = (s.embed ?? {}) as Record<string, any>;
  const clamp = (v: unknown, dflt: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(80, Math.round(n))) : dflt;
  };
  return {
    brandName: String(s.brandName || EMBED_FALLBACK.brandName).slice(0, 40),
    channelId: String(s.channelId || "").slice(0, 80),
    widgetColor: HEX.test(String(s.widgetColor || "")) ? String(s.widgetColor) : EMBED_FALLBACK.widgetColor,
    style: ["circle", "pill", "icon-text"].includes(e.style) ? e.style : "circle",
    position: e.position === "bottom-left" ? "bottom-left" : "bottom-right",
    color: HEX.test(String(e.color || "")) ? String(e.color) : "",
    label: String(e.label || EMBED_FALLBACK.label).trim().slice(0, 12) || EMBED_FALLBACK.label,
    offsetX: clamp(e.offsetX, 20),
    offsetY: clamp(e.offsetY, 20),
    // 主动邀请：旧 settings 无字段按默认 30 秒；显式 0 是关闭，不回落默认
    proactiveDelaySec: e.proactiveDelaySec === undefined || e.proactiveDelaySec === null || e.proactiveDelaySec === ""
      ? EMBED_FALLBACK.proactiveDelaySec
      : Number.isFinite(Number(e.proactiveDelaySec))
        ? Math.max(0, Math.min(600, Math.round(Number(e.proactiveDelaySec))))
        : EMBED_FALLBACK.proactiveDelaySec,
    proactiveText: String(e.proactiveText || "").trim().slice(0, 60) || EMBED_FALLBACK.proactiveText,
  };
}

/** 生成 embed.js 全文。defaults 为后台保存的样式，data-* 在浏览器端覆盖。 */
export function embedScript(defaults: EmbedDefaults): string {
  // JSON 内嵌：转义 </script 与行分隔符，防品牌名等字段冲破脚本
  const baked = JSON.stringify(defaults)
    .replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  return `/* 聚众客服一行嵌入 SDK —— <script src="/embed.js" data-channel-id="..."></script> */
(function () {
  "use strict";
  if (window.__juzhongEmbedLoaded) return;
  window.__juzhongEmbedLoaded = true;
  var DEFAULTS = ${baked};
  var script = document.currentScript;
  if (!script || !script.src) {
    var all = document.querySelectorAll('script[src*="/embed.js"]');
    script = all[all.length - 1];
  }
  var ds = (script && script.dataset) || {};
  var origin = "";
  try { origin = new URL(script.src).origin; } catch (e) { origin = location.origin; }
  var HEX = /^#[0-9a-fA-F]{6}$/;
  function clamp(v, d) { var n = Number(v); return isFinite(n) ? Math.max(0, Math.min(80, Math.round(n))) : d; }
  function clampDelay(v, d) {
    if (v === undefined || v === null || v === "") return d;
    var n = Number(v);
    return isFinite(n) ? Math.max(0, Math.min(600, Math.round(n))) : d;
  }
  var cfg = {
    channelId: ds.channelId || DEFAULTS.channelId || "",
    style: ["circle", "pill", "icon-text"].indexOf(ds.style) >= 0 ? ds.style : DEFAULTS.style,
    position: ds.position === "bottom-left" || ds.position === "bottom-right" ? ds.position : DEFAULTS.position,
    color: HEX.test(ds.color || "") ? ds.color : (DEFAULTS.color || DEFAULTS.widgetColor),
    label: (ds.label || DEFAULTS.label || "在线客服").slice(0, 12),
    offsetX: clamp(ds.offsetX, DEFAULTS.offsetX),
    offsetY: clamp(ds.offsetY, DEFAULTS.offsetY),
    hide: ds.hide === "1" || ds.hide === "true",
    autoOpen: ds.autoOpen === "1" || ds.autoOpen === "true",
    form: ds.form === "1" || ds.form === "true",
    language: ds.language || "",
    visitorName: ds.visitorName || "",
    memberId: ds.memberId || "",
    contact: ds.contact || "",
    identityTimestamp: ds.identityTimestamp || "",
    identitySignature: ds.identitySignature || "",
    routing: ds.routing || "",
    presend: ds.presend || "",
    proactiveDelay: clampDelay(ds.proactiveDelay, DEFAULTS.proactiveDelaySec),
    proactiveText: (ds.proactiveText || DEFAULTS.proactiveText || "您好，有什么可以帮您？").slice(0, 60)
  };
  /* 多语言（v2.8.0）：悬浮层默认文案随 data-language 本地化；
     商家自填的 label/proactiveText 原样保留，不覆盖。 */
  var lang = (function (v) {
    v = String(v || "").toLowerCase().replace(/_/g, "-");
    if (v.indexOf("zh-tw") === 0 || v.indexOf("zh-hk") === 0 || v.indexOf("zh-mo") === 0 || v.indexOf("hant") >= 0) return "zh-TW";
    if (v.indexOf("zh") === 0) return "zh-CN";
    var two = v.slice(0, 2);
    return ["en", "ja", "ko", "es", "fr", "de"].indexOf(two) >= 0 ? two : "zh-CN";
  })(cfg.language);
  var LANG_TEXT = {
    "zh-CN": { label: "在线客服", open: "打开在线客服", close: "收起在线客服", collapse: "收起", dismiss: "关闭提示", proactive: "您好，有什么可以帮您？" },
    en: { label: "Chat", open: "Open live chat", close: "Close live chat", collapse: "Close", dismiss: "Dismiss", proactive: "Hi, how can we help?" },
    "zh-TW": { label: "線上客服", open: "開啟線上客服", close: "收起線上客服", collapse: "收起", dismiss: "關閉提示", proactive: "您好，有什麼可以幫您？" },
    ja: { label: "チャット", open: "チャットを開く", close: "チャットを閉じる", collapse: "閉じる", dismiss: "閉じる", proactive: "こんにちは。何かお手伝いできますか？" },
    ko: { label: "상담", open: "상담 열기", close: "상담 닫기", collapse: "닫기", dismiss: "닫기", proactive: "안녕하세요. 무엇을 도와드릴까요?" },
    es: { label: "Chat", open: "Abrir chat", close: "Cerrar chat", collapse: "Cerrar", dismiss: "Descartar", proactive: "Hola, ¿en qué podemos ayudarle?" },
    fr: { label: "Chat", open: "Ouvrir le chat", close: "Fermer le chat", collapse: "Fermer", dismiss: "Ignorer", proactive: "Bonjour, comment pouvons-nous vous aider ?" },
    de: { label: "Chat", open: "Chat öffnen", close: "Chat schließen", collapse: "Schließen", dismiss: "Schließen", proactive: "Hallo, wie können wir helfen?" }
  };
  var lt = LANG_TEXT[lang];
  if (!ds.label && cfg.label === "在线客服") cfg.label = lt.label;
  if (!ds.proactiveText && cfg.proactiveText === "您好，有什么可以帮您？") cfg.proactiveText = lt.proactive;
  var left = cfg.position === "bottom-left";
  var side = left ? "left" : "right";

  /* ---------- 悬浮层（Shadow DOM 隔离宿主 CSS） ---------- */
  var host = document.createElement("div");
  host.id = "juzhong-embed-host";
  host.style.cssText = "position:fixed;z-index:2147483000;inset:auto 0 0 0;height:0;";
  var root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
  /* 主题色可为任意浅色：前景按相对亮度取白或深墨，与访客窗 onColor 同口径 */
  var fg = (function (hex) {
    function lum(h) {
      var v = [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16) / 255; })
        .map(function (c) { return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
      return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    }
    function ratio(a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
    return ratio("#ffffff", hex) >= ratio("#16233f", hex) ? "#ffffff" : "#16233f";
  })(cfg.color);
  var chatIcon = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3C6.9 3 3 6.6 3 11.1c0 2.5 1.2 4.8 3.2 6.3-.2 1.2-.7 2.5-1.6 3.6 2-.2 3.9-1 5.2-2 .7.2 1.4.3 2.2.3 5.1 0 9-3.6 9-8.1S17.1 3 12 3Z" fill="' + fg + '"/><circle cx="8.2" cy="11.2" r="1.35" fill="COLOR"/><circle cx="12" cy="11.2" r="1.35" fill="COLOR"/><circle cx="15.8" cy="11.2" r="1.35" fill="COLOR"/></svg>';
  var closeIcon = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="' + fg + '" stroke-width="2.4" stroke-linecap="round"/></svg>';
  var style = document.createElement("style");
  style.textContent = [
    ":host{all:initial}",
    "*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif}",
    ".jz-launcher{position:fixed;bottom:" + cfg.offsetY + "px;" + side + ":" + cfg.offsetX + "px;border:0;cursor:pointer;color:" + fg + ";background:" + cfg.color + ";display:flex;align-items:center;justify-content:center;gap:8px;box-shadow:0 6px 20px rgba(15,23,42,.28),0 2px 6px rgba(15,23,42,.18);transition:transform .18s ease,box-shadow .18s ease;padding:0}",
    ".jz-launcher:hover{transform:translateY(-2px);box-shadow:0 10px 26px rgba(15,23,42,.32),0 3px 8px rgba(15,23,42,.2)}",
    ".jz-launcher:active{transform:translateY(0) scale(.97)}",
    ".jz-launcher:focus-visible{outline:3px solid " + cfg.color + "66;outline-offset:2px}",
    ".jz-circle{width:56px;height:56px;border-radius:50%}",
    ".jz-pill{height:52px;border-radius:999px;padding:0 22px;font-size:15px;font-weight:600;letter-spacing:.02em}",
    ".jz-icon-text{height:56px;border-radius:16px;padding:0 18px;font-size:15px;font-weight:600}",
    ".jz-badge{position:absolute;top:-4px;" + (left ? "left" : "right") + ":-4px;min-width:20px;height:20px;padding:0 5px;border-radius:999px;background:#c81e1e;color:#fff;font-size:12px;font-weight:700;line-height:20px;text-align:center;border:2px solid #fff;display:none}",
    ".jz-wrap{position:relative;display:flex}",
    ".jz-panel{position:fixed;bottom:" + (cfg.offsetY + 68) + "px;" + side + ":" + cfg.offsetX + "px;width:min(380px,calc(100vw - 24px));height:min(600px,calc(100dvh - 116px));border:0;border-radius:16px;box-shadow:0 18px 50px rgba(15,23,42,.30),0 4px 14px rgba(15,23,42,.18);background:#fff;opacity:0;transform:translateY(14px) scale(.98);transform-origin:bottom " + side + ";pointer-events:none;transition:opacity .2s ease,transform .2s ease}",
    ".jz-panel.jz-open{opacity:1;transform:none;pointer-events:auto}",
    ".jz-bubble{position:fixed;bottom:" + (cfg.offsetY + 68) + "px;" + side + ":" + cfg.offsetX + "px;max-width:min(280px,calc(100vw - 100px));background:#fff;color:#16233f;border:1px solid rgba(15,23,42,.08);border-radius:12px;box-shadow:0 12px 34px rgba(15,23,42,.22);padding:11px 42px 11px 14px;font-size:14px;line-height:1.5;cursor:pointer;display:none;text-align:left}",
    ".jz-bubble b{display:block;font-size:13px;margin-bottom:1px}",
    ".jz-bubble span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;color:#475569}",
    ".jz-bubble-x{position:absolute;top:0;right:2px;min-width:36px;min-height:36px;border:0;background:none;color:#64748b;font-size:16px;line-height:1;cursor:pointer;padding:4px}",
    ".jz-bubble-x:focus-visible{outline:2px solid #2563eb;outline-offset:1px;border-radius:6px}",
    "@media (max-width:640px){.jz-panel{inset:0;width:100vw;height:100dvh;border-radius:0;transform:translateY(24px)}.jz-panel.jz-open{transform:none}}",
    "@media (prefers-reduced-motion:reduce){.jz-launcher,.jz-panel{transition:none}}"
  ].join("\\n");
  root.appendChild(style);

  var bubble = document.createElement("div");
  bubble.className = "jz-bubble";
  bubble.setAttribute("role", "button");
  bubble.innerHTML = "<b></b><span></span><button class='jz-bubble-x' aria-label='" + lt.dismiss + "'>×</button>";
  root.appendChild(bubble);

  var iframe = document.createElement("iframe");
  iframe.className = "jz-panel";
  iframe.title = DEFAULTS.brandName || "在线客服";
  iframe.setAttribute("allow", "camera; microphone; autoplay; clipboard-write");
  iframe.setAttribute("aria-hidden", "true");
  root.appendChild(iframe);

  var launcher = document.createElement("button");
  launcher.type = "button";
  launcher.className = "jz-launcher " + (cfg.style === "pill" ? "jz-pill" : cfg.style === "icon-text" ? "jz-icon-text" : "jz-circle");
  launcher.setAttribute("aria-label", lt.open);
  launcher.setAttribute("aria-expanded", "false");
  if (cfg.hide) launcher.style.display = "none";
  var wrap = document.createElement("span");
  wrap.className = "jz-wrap";
  var iconSpan = document.createElement("span");
  iconSpan.style.display = "flex";
  var labelSpan = document.createElement("span");
  labelSpan.textContent = cfg.label;
  var badge = document.createElement("span");
  badge.className = "jz-badge";
  wrap.appendChild(iconSpan);
  launcher.appendChild(wrap);
  if (cfg.style !== "circle") launcher.appendChild(labelSpan);
  launcher.appendChild(badge);
  root.appendChild(launcher);
  function paintLauncher(open) {
    iconSpan.innerHTML = open ? closeIcon : chatIcon.split("COLOR").join(cfg.color);
    if (cfg.style !== "circle") labelSpan.textContent = open ? lt.collapse : cfg.label;
    launcher.setAttribute("aria-label", open ? lt.close : lt.open);
    launcher.setAttribute("aria-expanded", open ? "true" : "false");
  }
  paintLauncher(false);
  (document.body || document.documentElement).appendChild(host);

  /* ---------- iframe 访客页（延迟预载：未读/邀请要在打开前就能收到） ---------- */
  var params = new URLSearchParams();
  params.set("juzhong-embed", "1");
  if (cfg.channelId) params.set("channelId", cfg.channelId);
  if (cfg.visitorName) params.set("name", cfg.visitorName);
  if (cfg.memberId) params.set("memberId", cfg.memberId);
  if (cfg.contact) params.set("contact", cfg.contact);
  if (cfg.identityTimestamp) params.set("identityTimestamp", cfg.identityTimestamp);
  if (cfg.identitySignature) params.set("identitySignature", cfg.identitySignature);
  if (cfg.routing) params.set("routing", cfg.routing);
  if (cfg.language) params.set("locale", cfg.language);
  if (cfg.color) params.set("color", cfg.color);
  if (cfg.form) params.set("form", "1");
  if (cfg.presend) params.set("presend", cfg.presend);
  params.set("parentOrigin", location.origin);
  params.set("source", location.href.slice(0, 500));
  params.set("title", (document.title || "").slice(0, 200));
  var iframeReady = false;
  var pendingToFrame = [];
  function loadFrame() {
    if (iframe.src) return;
    iframe.src = origin + "/?" + params.toString();
  }
  function postToFrame(msg) {
    if (!iframeReady || !iframe.contentWindow) { pendingToFrame.push(msg); loadFrame(); return; }
    iframe.contentWindow.postMessage(Object.assign({ type: "juzhong-embed-host" }, msg), origin);
  }
  if (window.requestIdleCallback) requestIdleCallback(loadFrame, { timeout: 2500 });
  else setTimeout(loadFrame, 900);

  /* ---------- 状态 / 事件 ---------- */
  var isOpen = false;
  var unread = 0;
  var handlers = {};
  function emit(name, detail) {
    (handlers[name] || []).slice().forEach(function (h) { try { h(detail); } catch (e) {} });
  }
  function setBadge(n) {
    unread = Math.max(0, n | 0);
    badge.textContent = unread > 99 ? "99+" : String(unread);
    badge.style.display = unread > 0 && !isOpen ? "block" : "none";
  }
  /* 主动邀请（v2.6.0）：停留达延迟弹一次；打开过聊天/关过气泡/
     已有未读或邀请气泡在显时不弹。关闭记忆按站点域名+渠道存
     sessionStorage（本会话有效，换站/换渠道不串）。 */
  var openedOnce = false;
  var proactiveShown = false;
  var proactiveTimer = null;
  var proactiveKey = "juzhong-proactive-dismissed:" + location.hostname + ":" + (cfg.channelId || "default");
  function proactiveDismissed() {
    try { return sessionStorage.getItem(proactiveKey) === "1"; } catch (e) { return false; }
  }
  function markProactiveDismissed() {
    try { sessionStorage.setItem(proactiveKey, "1"); } catch (e) {}
    if (proactiveTimer) { clearTimeout(proactiveTimer); proactiveTimer = null; }
  }
  function showBubble(title, text) {
    if (isOpen) return;
    bubble.querySelector("b").textContent = title;
    bubble.querySelector("span").textContent = text;
    bubble.style.display = "block";
  }
  function hideBubble() { bubble.style.display = "none"; }
  bubble.addEventListener("click", function (e) {
    if (e.target && e.target.className === "jz-bubble-x") {
      hideBubble();
      markProactiveDismissed();
      return;
    }
    openChat();
  });
  if (cfg.proactiveDelay > 0 && !cfg.hide && !cfg.autoOpen && !proactiveDismissed()) {
    proactiveTimer = setTimeout(function () {
      proactiveTimer = null;
      if (isOpen || openedOnce || proactiveShown || proactiveDismissed()) return;
      if (bubble.style.display === "block") return;
      proactiveShown = true;
      showBubble(DEFAULTS.brandName || "在线客服", cfg.proactiveText);
      emit("proactive:shown", cfg.proactiveText);
    }, cfg.proactiveDelay * 1000);
  }

  function openChat() {
    loadFrame();
    openedOnce = true;
    if (proactiveTimer) { clearTimeout(proactiveTimer); proactiveTimer = null; }
    if (isOpen) return;
    isOpen = true;
    hideBubble();
    setBadge(0);
    iframe.classList.add("jz-open");
    iframe.setAttribute("aria-hidden", "false");
    paintLauncher(true);
    postToFrame({ event: "open" });
    emit("chat:open", "");
    emit("launcher:click", "");
  }
  function closeChat() {
    if (!isOpen) return;
    isOpen = false;
    iframe.classList.remove("jz-open");
    iframe.setAttribute("aria-hidden", "true");
    paintLauncher(false);
    postToFrame({ event: "close" });
    emit("chat:close", "");
  }
  launcher.addEventListener("click", function () { isOpen ? closeChat() : openChat(); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && isOpen) closeChat();
  });

  window.addEventListener("message", function (e) {
    if (e.origin !== origin) return;
    if (!iframe.contentWindow || e.source !== iframe.contentWindow) return;
    var d = e.data || {};
    if (d.type !== "juzhong-embed") return;
    if (d.event === "ready") {
      iframeReady = true;
      pendingToFrame.splice(0).forEach(function (m) { postToFrame(m); });
      if (ds.contextCard) {
        try { postToFrame({ event: "context", card: JSON.parse(ds.contextCard) }); }
        catch (e) { /* 卡片 JSON 不合法时忽略，不挡聊天 */ }
      }
      if (isOpen) postToFrame({ event: "open" });
      if (cfg.autoOpen) openChat();
      return;
    }
    if (d.event === "unread") {
      setBadge(d.count || 0);
      if (!isOpen && d.preview) showBubble(d.title || DEFAULTS.brandName || "在线客服", d.preview);
      emit("unread", String(d.count || 0));
      return;
    }
    if (d.event === "invite") {
      setBadge(Math.max(unread, 1));
      showBubble("客服邀请", (d.agentName || "客服") + " 邀请您开始对话，点击接入");
      emit("invite:received", d.agentName || "");
      return;
    }
    if (d.event === "close") { closeChat(); return; }
    if (d.event === "open") { openChat(); return; }
    /* 其余访客页事件原样转发给 jz.on 订阅者（message/incoming 等） */
    if (d.event) emit(d.event, d.detail || "");
  });

  /* ---------- window.juzhong 命令对象（与站内 SDK 同契约） ---------- */
  var jz = {
    identify: function (a) {
      postToFrame({ event: "identify", id: (a && a.id) || "",
        name: (a && a.profile && a.profile.name) || "",
        contact: (a && a.profile && a.profile.contact) || "",
        signature: (a && a.signature) || "",
        timestamp: (a && a.timestamp) || 0 });
      emit("user:identified", (a && a.id) || "");
    },
    reset: function () { postToFrame({ event: "reset" }); emit("user:reset", ""); },
    open: openChat,
    close: closeChat,
    toggle: function () { isOpen ? closeChat() : openChat(); },
    setLocale: function (l) { postToFrame({ event: "locale", locale: l }); },
    setColorScheme: function (s) { postToFrame({ event: "scheme", scheme: s }); },
    setRouting: function (g) { postToFrame({ event: "routing", routing: g }); },
    setContext: function (card) {
      postToFrame({ event: "context", card: card });
      emit("context:set", card && card.type === "order" ? (card.orderNo || "") : ((card && card.title) || ""));
    },
    sendCard: function (card, text) {
      openChat();
      postToFrame({ event: "send-card", card: card, text: text || "" });
      emit("card:send", card && card.type === "order" ? (card.orderNo || "") : ((card && card.title) || ""));
    },
    registerComposerAction: function (a) { postToFrame({ event: "composer-action", action: a }); },
    registerQuickReply: function (a) { postToFrame({ event: "quick-reply", reply: a }); },
    setPresend: function (a) { postToFrame({ event: "presend", text: (a && a.text) || "" }); },
    setPickerData: function (type, items) { postToFrame({ event: "picker-data", pickerType: type, items: items }); },
    openPicker: function (type) { openChat(); postToFrame({ event: "picker-open", pickerType: type }); emit("picker:request", type); },
    on: function (event, handler) { (handlers[event] = handlers[event] || []).push(handler); },
    off: function (event, handler) {
      var arr = handlers[event] || [];
      handlers[event] = arr.filter(function (h) { return h !== handler; });
    },
    heartbeatNow: function () { postToFrame({ event: "heartbeat-now" }); },
    get isOpen() { return isOpen; },
    get state() { return isOpen ? "open" : "closed"; }
  };
  var queue = (window.juzhong && window.juzhong.q) || [];
  var entry = function (cb) { cb(jz); };
  window.juzhong = entry;
  window.juzhongLink = entry;
  queue.forEach(function (cb) { try { cb(jz); } catch (e) {} });
  window.dispatchEvent(new CustomEvent("juzhong:ready", { detail: jz }));
})();
`;
}
