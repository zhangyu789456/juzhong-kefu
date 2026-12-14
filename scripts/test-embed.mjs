#!/usr/bin/env bun
/** 一行嵌入 SDK（/embed.js + 悬浮样式 + iframe 访客窗）回归。临时目录跑，不碰生产数据。 */
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const check = (n, c, x = "") => { c ? (passed++, console.log(`  ✓ ${n}`)) : (failed++, console.log(`  ✗ ${n} ${x}`)); };

// 静态：嵌入模式剥离登录会话、访客窗与设置预览/复制在位、站内 SDK 保留
const app = readFileSync(join(ROOT, "client/src/App.tsx"), "utf8");
const apiTs = readFileSync(join(ROOT, "client/src/api.ts"), "utf8");
check("嵌入模式剥离 sessionToken", apiTs.includes("IS_EMBED") && apiTs.includes('sessionToken: ""'));
check("EmbedVisitor 访客窗在位", app.includes("function EmbedVisitor") && app.includes("juzhong-embed-host"));
check("未读上报宿主层", app.includes('event: "unread"') && app.includes("juzhong-embed-seen-"));
check("设置页嵌入分组+预览+复制", app.includes('key: "embed", label: "网站嵌入"')
  && app.includes("function EmbedSettings") && app.includes("复制嵌入代码")
  && app.includes("embedSnippet"));
check("站内 window.juzhong SDK 保留", app.includes("window.juzhong = entry")
  && app.includes("window.juzhongLink = entry") && app.includes('"juzhong:ready"'));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-embed-"));
const port = 36000 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
const proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
  cwd: ROOT,
  env: { ...process.env, INITIAL_ADMIN_PASSWORD: "admin123456", HEALTH_DETAIL_TOKEN: "test-health-token", PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir },
  stdout: "pipe", stderr: "pipe",
});
for (const s of [proc.stdout, proc.stderr]) void (async () => {
  const r = s.getReader(); for (;;) { const { done } = await r.read(); if (done) break; }
})();
async function action(name, args = {}) {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
try {
  let health = null;
  for (let i = 0; i < 100 && !health; i++) {
    try { const r = await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } }); if (r.ok) health = await r.json(); } catch {}
    if (!health) await Bun.sleep(200);
  }
  check("health ok", Boolean(health?.ok), JSON.stringify(health));

  // /embed.js 下发
  const embedRes = await fetch(`${base}/embed.js`);
  const embedJs = await embedRes.text();
  check("/embed.js 200 + JS 类型", embedRes.status === 200
    && (embedRes.headers.get("content-type") || "").includes("javascript"),
    `${embedRes.status} ${embedRes.headers.get("content-type")}`);
  check("/embed.js no-cache（改样式即生效）",
    (embedRes.headers.get("cache-control") || "").includes("no-cache"));
  let syntaxOk = true;
  try { new Function(embedJs); } catch (e) { syntaxOk = false; console.log("    语法错误:", e.message); }
  check("/embed.js 语法合法", syntaxOk);
  for (const [name, needle] of [
    ["Shadow DOM 隔离", "attachShadow"],
    ["三种按钮样式", "jz-circle"],
    ["胶囊样式", "jz-pill"],
    ["图标+文字样式", "jz-icon-text"],
    ["左右位置", "bottom-left"],
    ["未读角标", "jz-badge"],
    ["新消息气泡", "jz-bubble"],
    ["iframe 访客窗", "params.set(\"juzhong-embed\", \"1\")"],
    ["移动端全屏", "max-width:640px"],
    ["postMessage 只认本 iframe+origin", "e.source !== iframe.contentWindow"],
    ["window.juzhong 命令对象", "window.juzhong = entry"],
    ["juzhong:ready 事件", "juzhong:ready"],
    ["data-* 覆盖", "ds.style"],
  ]) check(`embed.js 含${name}`, embedJs.includes(needle));
  check("embed.js 默认圆钮右下", embedJs.includes('"style":"circle"')
    && embedJs.includes('"position":"bottom-right"'));

  // embed.js 运行时（假 DOM 执行）：悬浮钮渲染、点击展开、未读角标、命令对象
  {
    class El {
      constructor(tag) {
        this.tagName = tag; this.children = []; this.style = {}; this.dataset = {};
        this._cls = new Set(); this._listeners = {}; this.textContent = ""; this._html = "";
        const self = this;
        this.classList = {
          add: (c) => self._cls.add(c), remove: (c) => self._cls.delete(c),
          contains: (c) => self._cls.has(c),
        };
        if (tag === "iframe") this.contentWindow = { postMessage() {} };
      }
      set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
      get className() { return [...this._cls].join(" "); }
      set innerHTML(v) { this._html = v; }
      get innerHTML() { return this._html; }
      appendChild(c) { this.children.push(c); return c; }
      setAttribute() {}
      addEventListener(n, f) { (this._listeners[n] ??= []).push(f); }
      dispatch(n, e = {}) { for (const f of this._listeners[n] ?? []) f(e); }
      attachShadow() { this.shadow = new El("shadow"); return this.shadow; }
      querySelector() { return new El("q"); }
    }
    const body = new El("body");
    const docListeners = {};
    const fakeDoc = {
      currentScript: { src: `${base}/embed.js`, dataset: { style: "pill", label: "咨询客服", channelId: "ch-1" } },
      createElement: (t) => new El(t), body, documentElement: new El("html"),
      title: "客户商城", addEventListener: (n, f) => { (docListeners[n] ??= []).push(f); },
      querySelectorAll: () => [],
    };
    const winListeners = {};
    const fakeWin = {
      location: { origin: "https://shop.example", href: "https://shop.example/item/1" },
      addEventListener: (n, f) => { (winListeners[n] ??= []).push(f); },
      dispatchEvent: () => true,
    };
    class FakeCustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } }
    let runtimeErr = "";
    try {
      new Function("window", "document", "location", "CustomEvent", embedJs)(
        fakeWin, fakeDoc, fakeWin.location, FakeCustomEvent);
    } catch (e) { runtimeErr = e.message; }
    check("embed.js 运行时无报错", !runtimeErr, runtimeErr);
    const host = body.children[0];
    const parts = host?.shadow?.children ?? [];
    const iframe = parts.find((x) => x.tagName === "iframe");
    const launcher = parts.find((x) => x.tagName === "button");
    check("悬浮钮按 data-style=pill 渲染", Boolean(launcher?.classList.contains("jz-pill")),
      launcher?.className);
    check("悬浮钮文案来自 data-label", launcher?.children.some((c) => c.textContent === "咨询客服"));
    launcher?.dispatch("click");
    check("点击展开 iframe 面板", Boolean(iframe?.classList.contains("jz-open")));
    check("iframe 指向访客窗且带渠道/来源", String(iframe?.src).includes("juzhong-embed=1")
      && String(iframe?.src).includes("channelId=ch-1")
      && String(iframe?.src).includes(encodeURIComponent("https://shop.example/item/1")),
      iframe?.src);
    // 关闭后收到未读 → 角标
    launcher?.dispatch("click");
    for (const f of winListeners.message ?? []) {
      f({ origin: base, source: iframe.contentWindow,
        data: { type: "juzhong-embed", event: "unread", count: 3, preview: "您好，在的" } });
    }
    const badge = launcher?.children.find((c) => c.classList.contains("jz-badge"));
    check("未读角标显示 3", badge?.textContent === "3" && badge?.style.display === "block",
      `${badge?.textContent} ${badge?.style.display}`);
    // 伪造来源消息被拒
    for (const f of winListeners.message ?? []) {
      f({ origin: "https://evil.example", source: iframe.contentWindow,
        data: { type: "juzhong-embed", event: "unread", count: 99 } });
    }
    check("伪造 origin 消息不改角标", badge?.textContent === "3");
    let jzRef = null;
    fakeWin.juzhong?.((jz) => { jzRef = jz; });
    check("window.juzhong 命令对象可用", Boolean(jzRef && typeof jzRef.open === "function"
      && typeof jzRef.identify === "function" && fakeWin.juzhongLink === fakeWin.juzhong));
    jzRef?.open();
    check("jz.open() 展开且清角标", Boolean(iframe?.classList.contains("jz-open"))
      && badge?.style.display === "none" && jzRef.isOpen === true);
    jzRef?.close();
    check("jz.close() 收起", !iframe?.classList.contains("jz-open") && jzRef.isOpen === false);
  }

  // frame 头：工作台禁嵌、嵌入访客窗放行
  const home = await fetch(`${base}/`);
  check("工作台 XFO SAMEORIGIN", home.headers.get("x-frame-options") === "SAMEORIGIN");
  check("工作台 frame-ancestors self",
    (home.headers.get("content-security-policy") || "").includes("frame-ancestors 'self'"));
  const frame = await fetch(`${base}/?juzhong-embed=1`);
  check("嵌入访客窗 frame-ancestors *",
    (frame.headers.get("content-security-policy") || "").includes("frame-ancestors *"),
    frame.headers.get("content-security-policy"));
  check("嵌入访客窗无 XFO", !frame.headers.get("x-frame-options"),
    frame.headers.get("x-frame-options"));
  check("嵌入访客窗返回前端页", frame.status === 200
    && (await frame.text()).includes("data-generated-space-root"));

  // 公开访客配置：无密钥
  const vc = await action("getVisitorConfig");
  const cfg = vc.body.data ?? {};
  check("getVisitorConfig 未登录可读", vc.status === 200 && Boolean(cfg.brandName), JSON.stringify(vc.body).slice(0, 200));
  check("getVisitorConfig 含悬浮默认样式", cfg.embed?.style === "circle"
    && cfg.embed?.position === "bottom-right" && cfg.embed?.label === "在线客服");
  const cfgText = JSON.stringify(cfg);
  check("getVisitorConfig 不泄露密钥字段",
    !/Secret|AppKey|apiKey|PasswordHash|licenceCode|Token/.test(cfgText), cfgText.slice(0, 300));

  // iframe 访客流：建会话 → 发消息 → 凭令牌读回
  const start = await action("visitorStart", { visitorName: "嵌入访客", sourcePage: "https://shop.example/item" });
  const convId = start.body.data?.id, vtok = start.body.data?.visitorToken;
  check("visitorStart 建会话+令牌", Boolean(convId && vtok), JSON.stringify(start.body).slice(0, 200));
  const sent = await action("visitorSend", { conversationId: convId, body: "你好，想问下价格", visitorToken: vtok });
  check("visitorSend 成功", sent.status === 200 && !sent.body.error, JSON.stringify(sent.body).slice(0, 200));
  const detail = await action("getConversation", { id: convId, visitorToken: vtok });
  const msgs = detail.body.data?.messages ?? [];
  check("访客凭令牌读回对话", msgs.some((m) => m.body.includes("想问下价格")));
  check("访客模式不下发内部字段", detail.body.data?.conversation?.note === ""
    && detail.body.data?.conversation?.contact === "");

  // 管理员改悬浮样式 → 设置回读 + embed.js 烘焙 + 公开配置同步
  const login = await action("login", { account: "admin", password: "admin123456" });
  const session = login.body.data?.sessionToken ?? "";
  check("管理员登录", Boolean(session), JSON.stringify(login.body).slice(0, 200));
  await action("changeAccountPassword", {
    sessionToken: session, currentPassword: "admin123456",
    newPassword: "TestPass123!", confirmPassword: "TestPass123!",
  });
  const gs = await action("getSettings", { sessionToken: session });
  const settings = gs.body.data?.settings;
  check("getSettings 含 embed 默认", settings?.embed?.style === "circle");
  const saved = await action("saveSettings", {
    sessionToken: session,
    settings: {
      ...settings,
      embed: { style: "pill", position: "bottom-left", color: "#7c3aed", label: "咨询客服", offsetX: 28, offsetY: 32 },
    },
  });
  check("saveSettings 保存悬浮样式", saved.status === 200 && !saved.body.error, JSON.stringify(saved.body).slice(0, 200));
  const embed2 = await (await fetch(`${base}/embed.js`)).text();
  check("embed.js 烘焙新样式", embed2.includes('"style":"pill"')
    && embed2.includes('"position":"bottom-left"')
    && embed2.includes("#7c3aed") && embed2.includes("咨询客服")
    && embed2.includes('"offsetX":28'));
  const vc2 = await action("getVisitorConfig");
  check("公开配置同步新样式", vc2.body.data?.embed?.style === "pill"
    && vc2.body.data?.embed?.color === "#7c3aed");

  // 旧客户端不带 embed 保存：保留原样式不重置
  const gs2 = await action("getSettings", { sessionToken: session });
  const legacy = { ...gs2.body.data.settings };
  delete legacy.embed;
  const savedLegacy = await action("saveSettings", { sessionToken: session, settings: legacy });
  check("旧客户端无 embed 保存成功", savedLegacy.status === 200 && !savedLegacy.body.error,
    JSON.stringify(savedLegacy.body).slice(0, 200));
  const vc3 = await action("getVisitorConfig");
  check("旧客户端保存不重置悬浮样式", vc3.body.data?.embed?.style === "pill"
    && vc3.body.data?.embed?.label === "咨询客服");

  // 非法样式被校验拒绝
  const bad = await action("saveSettings", {
    sessionToken: session,
    settings: { ...gs2.body.data.settings, embed: { style: "triangle", position: "bottom-right", color: "", label: "x", offsetX: 20, offsetY: 20 } },
  });
  check("非法按钮样式被拒", bad.status !== 200 || Boolean(bad.body.error), JSON.stringify(bad.body).slice(0, 200));
} finally {
  proc.kill();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\n嵌入 SDK 测试：${passed} 通过，${failed} 失败`);
process.exit(failed ? 1 : 0);
