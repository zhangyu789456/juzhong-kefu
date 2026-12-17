#!/usr/bin/env bun
/** v2.6.0 回归（health 版本随当前版）：访客意图自动打标 + 悬浮停留主动邀请。
    临时目录起服务（server.bundle.mjs），不碰生产数据；
    含旧 settings 兼容（删字段重启）与 embed.js 假 DOM 运行时验证。 */
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
const check = (n, c, x = "") => { c ? (passed++, console.log(`  ✓ ${n}`)) : (failed++, console.log(`  ✗ ${n} ${x}`)); };

// 静态：管理端开关/字段/预览/代码生成与调研文档在位
const app = readFileSync(join(ROOT, "client/src/App.tsx"), "utf8");
check("设置页意图打标开关", app.includes('aria-label="访客意图自动打标"') && app.includes("intentAutoTag"));
check("网站嵌入主动邀请字段", app.includes('aria-label="主动邀请延迟秒数"')
  && app.includes('aria-label="主动邀请文案"') && app.includes("主动邀请气泡预览"));
check("生成代码含 data-proactive-*", app.includes("data-proactive-delay") && app.includes("data-proactive-text"));
check("调研文档存在且如实标注未跑引擎", existsSync(join(ROOT, "docs/RESEARCH-20261214.md"))
  && readFileSync(join(ROOT, "docs/RESEARCH-20261214.md"), "utf8").includes("未真正跑"));

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v260-"));
const port = 36200 + Math.floor(Math.random() * 400);
const base = `http://127.0.0.1:${port}`;
let proc = null;
function startServer() {
  proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
    cwd: ROOT,
    env: { ...process.env, INITIAL_ADMIN_PASSWORD: "admin123456", HEALTH_DETAIL_TOKEN: "test-health-token", PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir },
    stdout: "pipe", stderr: "pipe",
  });
  for (const s of [proc.stdout, proc.stderr]) void (async () => {
    const r = s.getReader(); for (;;) { const { done } = await r.read(); if (done) break; }
  })();
}
async function stopServer() {
  if (!proc) return;
  proc.kill("SIGTERM");
  await Promise.race([proc.exited, Bun.sleep(5000)]);
  try { proc.kill("SIGKILL"); } catch {}
  proc = null;
}
async function waitHealth() {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } }); if (r.ok) return await r.json(); } catch {}
    await Bun.sleep(200);
  }
  return null;
}
async function action(name, args = {}) {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const errOf = (r) => r.status !== 200 || Boolean(r.body.error);
const splitTags = (t) => String(t || "").split(/[,，、\s]+/).filter(Boolean);

try {
  startServer();
  const health = await waitHealth();
  check("health version=当前版本", health?.version === CUR, JSON.stringify(health?.version));

  // embed.js 默认烘焙 + 主动邀请逻辑
  const embedJs = await (await fetch(`${base}/embed.js`)).text();
  let syntaxOk = true;
  try { new Function(embedJs); } catch (e) { syntaxOk = false; console.log("    语法错误:", e.message); }
  check("embed.js 语法合法", syntaxOk);
  check("embed.js 烘焙默认延迟 30/默认文案", embedJs.includes('"proactiveDelaySec":30')
    && embedJs.includes("您好，有什么可以帮您？"));
  for (const [name, needle] of [
    ["data-proactive-delay 覆盖", "ds.proactiveDelay"],
    ["data-proactive-text 覆盖", "ds.proactiveText"],
    ["关闭记忆 sessionStorage", "sessionStorage"],
    ["记忆 key 带域名+渠道", "juzhong-proactive-dismissed:"],
    ["打开过不再弹守卫", "openedOnce"],
    ["只弹一次守卫", "proactiveShown"],
  ]) check(`embed.js 含${name}`, embedJs.includes(needle));

  // 管理员登录 + 默认设置
  const login = await action("login", { account: "admin", password: "admin123456" });
  const admin = login.body.data?.sessionToken || "";
  check("管理员登录", Boolean(admin), JSON.stringify(login.body).slice(0, 200));
  await action("changeAccountPassword", {
    sessionToken: admin, currentPassword: "admin123456",
    newPassword: "TestPass123!", confirmPassword: "TestPass123!",
  });
  const gs = await action("getSettings", { sessionToken: admin });
  const settings0 = gs.body.data?.settings;
  check("默认 intentAutoTag=true", settings0?.intentAutoTag === true, JSON.stringify(settings0?.intentAutoTag));
  check("默认 embed 主动邀请 30 秒/默认文案", settings0?.embed?.proactiveDelaySec === 30
    && settings0?.embed?.proactiveText === "您好，有什么可以帮您？",
    JSON.stringify(settings0?.embed));
  const vc = await action("getVisitorConfig");
  check("公开配置含主动邀请默认", vc.body.data?.embed?.proactiveDelaySec === 30
    && vc.body.data?.embed?.proactiveText === "您好，有什么可以帮您？");

  async function tagsOf(convId) {
    const list = await action("listConversations", { sessionToken: admin, bucket: "all" });
    const row = (list.body.data?.conversations ?? []).find((c) => c.id === convId);
    return row?.tags ?? null;
  }
  async function visitorChat(name, bodies) {
    const start = await action("visitorStart", { visitorName: name });
    const id = start.body.data?.id, tok = start.body.data?.visitorToken;
    for (const body of bodies) {
      const sent = await action("visitorSend", { conversationId: id, body, visitorToken: tok });
      if (errOf(sent)) throw new Error(`visitorSend 失败: ${JSON.stringify(sent.body).slice(0, 200)}`);
    }
    return { id, tok };
  }

  // 命中打标 + 去重 + 上限 3
  const a = await visitorChat("意图访客A", ["我要退款"]);
  check("首条「我要退款」打 意图:退款", splitTags(await tagsOf(a.id)).includes("意图:退款"),
    await tagsOf(a.id));
  const sendA2 = await action("visitorSend", { conversationId: a.id, body: "退款进度怎么样了", visitorToken: a.tok });
  check("再次退款消息发送成功", !errOf(sendA2));
  const tagsA2 = splitTags(await tagsOf(a.id));
  check("意图标签去重", tagsA2.filter((t) => t === "意图:退款").length === 1, tagsA2.join(","));
  await action("visitorSend", { conversationId: a.id, body: "发票和物流也帮我看下", visitorToken: a.tok });
  const tagsA3 = splitTags(await tagsOf(a.id));
  check("多意图合并（物流+发票）", tagsA3.includes("意图:物流") && tagsA3.includes("意图:发票"),
    tagsA3.join(","));
  await action("visitorSend", { conversationId: a.id, body: "价格多少钱，我要投诉", visitorToken: a.tok });
  const tagsA4 = splitTags(await tagsOf(a.id));
  check("意图标签上限 3 个", tagsA4.filter((t) => t.startsWith("意图:")).length === 3
    && !tagsA4.includes("意图:价格咨询") && !tagsA4.includes("意图:投诉"), tagsA4.join(","));

  // 标签筛选可筛意图标签
  const filtered = await action("listConversations", { sessionToken: admin, bucket: "all", tag: "意图:退款" });
  check("按 意图:退款 筛选命中会话", (filtered.body.data?.conversations ?? []).some((c) => c.id === a.id));

  // 人工标签保留（合并不覆盖）
  const bStart = await action("visitorStart", { visitorName: "意图访客B" });
  const bId = bStart.body.data?.id, bTok = bStart.body.data?.visitorToken;
  const setManual = await action("updateConversation", { sessionToken: admin, id: bId, tags: "VIP" });
  check("人工标签设置成功", !errOf(setManual), JSON.stringify(setManual.body).slice(0, 200));
  await action("visitorSend", { conversationId: bId, body: "我要退款", visitorToken: bTok });
  const tagsB = splitTags(await tagsOf(bId));
  check("人工标签保留且意图合并", tagsB.includes("VIP") && tagsB.includes("意图:退款"), tagsB.join(","));

  // 不命中不打标
  const c = await visitorChat("意图访客C", ["你好，在吗"]);
  const tagsC = splitTags(await tagsOf(c.id));
  check("不命中不打意图标签", !tagsC.some((t) => t.startsWith("意图:")), tagsC.join(","));

  // 英文关键词
  const d = await visitorChat("Intent Visitor D", ["I need a refund, where is my parcel?"]);
  const tagsD = splitTags(await tagsOf(d.id));
  check("英文 refund/parcel 命中", tagsD.includes("意图:退款") && tagsD.includes("意图:物流"),
    tagsD.join(","));

  // 开关关闭不打 + 旧客户端不带字段保留原值
  const gsNow = (await action("getSettings", { sessionToken: admin })).body.data.settings;
  const off = await action("saveSettings", {
    sessionToken: admin, settings: { ...gsNow, intentAutoTag: false },
  });
  check("关闭意图打标保存成功", !errOf(off), JSON.stringify(off.body).slice(0, 200));
  const e = await visitorChat("意图访客E", ["我要退款"]);
  check("开关关闭不打标", !splitTags(await tagsOf(e.id)).includes("意图:退款"), await tagsOf(e.id));
  const legacy = { ...(await action("getSettings", { sessionToken: admin })).body.data.settings };
  delete legacy.intentAutoTag;
  const legacySave = await action("saveSettings", { sessionToken: admin, settings: legacy });
  check("旧客户端无 intentAutoTag 保存成功", !errOf(legacySave), JSON.stringify(legacySave.body).slice(0, 200));
  const afterLegacy = (await action("getSettings", { sessionToken: admin })).body.data.settings;
  check("旧客户端保存保留 intentAutoTag=false", afterLegacy.intentAutoTag === false);
  await action("saveSettings", { sessionToken: admin, settings: { ...afterLegacy, intentAutoTag: true } });

  // 主动邀请设置保存 + 烘焙 + 旧客户端 embed 缺字段保留 + 非法值拒绝
  const gsEmbed = (await action("getSettings", { sessionToken: admin })).body.data.settings;
  const saveEmbed = await action("saveSettings", {
    sessionToken: admin,
    settings: { ...gsEmbed, embed: { ...gsEmbed.embed, proactiveDelaySec: 5, proactiveText: "需要帮忙吗？点我聊聊" } },
  });
  check("保存主动邀请延迟/文案", !errOf(saveEmbed), JSON.stringify(saveEmbed.body).slice(0, 200));
  const embed2 = await (await fetch(`${base}/embed.js`)).text();
  check("embed.js 烘焙新延迟/文案", embed2.includes('"proactiveDelaySec":5')
    && embed2.includes("需要帮忙吗？点我聊聊"));
  const vc2 = await action("getVisitorConfig");
  check("公开配置同步主动邀请", vc2.body.data?.embed?.proactiveDelaySec === 5
    && vc2.body.data?.embed?.proactiveText === "需要帮忙吗？点我聊聊");
  const gsEmbed2 = (await action("getSettings", { sessionToken: admin })).body.data.settings;
  const oldEmbed = { ...gsEmbed2.embed };
  delete oldEmbed.proactiveDelaySec; delete oldEmbed.proactiveText;
  const oldEmbedSave = await action("saveSettings", {
    sessionToken: admin, settings: { ...gsEmbed2, embed: oldEmbed },
  });
  check("旧客户端 embed 缺主动字段保存成功", !errOf(oldEmbedSave),
    JSON.stringify(oldEmbedSave.body).slice(0, 200));
  const afterOldEmbed = (await action("getSettings", { sessionToken: admin })).body.data.settings;
  check("旧客户端保存保留主动邀请原值", afterOldEmbed.embed.proactiveDelaySec === 5
    && afterOldEmbed.embed.proactiveText === "需要帮忙吗？点我聊聊",
    JSON.stringify(afterOldEmbed.embed));
  const badDelay = await action("saveSettings", {
    sessionToken: admin,
    settings: { ...afterOldEmbed, embed: { ...afterOldEmbed.embed, proactiveDelaySec: 601 } },
  });
  check("延迟 601 被拒", errOf(badDelay));
  const badText = await action("saveSettings", {
    sessionToken: admin,
    settings: { ...afterOldEmbed, embed: { ...afterOldEmbed.embed, proactiveText: "x".repeat(61) } },
  });
  check("文案 61 字被拒", errOf(badText));

  // 旧 settings 兼容：删 intentAutoTag 与 embed 主动字段后重启 → 默认开/30 秒
  await stopServer();
  {
    const db = new Database(join(dataDir, "juzhong.db"));
    const row = db.query("SELECT data FROM settings WHERE id=1").get();
    const raw = JSON.parse(row.data);
    delete raw.intentAutoTag;
    if (raw.embed) { delete raw.embed.proactiveDelaySec; delete raw.embed.proactiveText; }
    db.query("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify(raw));
    db.close();
  }
  startServer();
  const health2 = await waitHealth();
  check("旧 settings 重启 health 当前版本", health2?.version === CUR);
  const login2 = await action("login", { account: "admin", password: "TestPass123!" });
  const admin2 = login2.body.data?.sessionToken || "";
  check("重启后管理员登录", Boolean(admin2), JSON.stringify(login2.body).slice(0, 200));
  const gsOld = (await action("getSettings", { sessionToken: admin2 })).body.data.settings;
  check("旧 settings intentAutoTag 默认开", gsOld.intentAutoTag === true);
  check("旧 settings 主动邀请默认 30/默认文案", gsOld.embed.proactiveDelaySec === 30
    && gsOld.embed.proactiveText === "您好，有什么可以帮您？", JSON.stringify(gsOld.embed));
  const f = await visitorChat("意图访客F", ["我要退款"]);
  const listF = await action("listConversations", { sessionToken: admin2, bucket: "all" });
  const rowF = (listF.body.data?.conversations ?? []).find((x) => x.id === f.id);
  check("旧 settings 下意图打标仍生效", splitTags(rowF?.tags).includes("意图:退款"), rowF?.tags);

  // embed.js 假 DOM 运行时：停留弹一次 / 关闭记忆 / 0 关闭 / 打开过不弹 / 未读气泡优先
  const embedFinal = await (await fetch(`${base}/embed.js`)).text();
  class El {
    constructor(tag) {
      this.tagName = tag; this.children = []; this.style = {}; this.dataset = {};
      this._cls = new Set(); this._listeners = {}; this.textContent = ""; this._html = "";
      this._qs = {};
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
    querySelector(sel) { return (this._qs[sel] ??= new El(sel)); }
  }
  function runEmbed({ dataset, store }) {
    const body = new El("body");
    const timers = [];
    const fakeSetTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
    const fakeClearTimeout = (id) => { if (timers[id - 1]) timers[id - 1].cleared = true; };
    const location = {
      origin: "https://shop.example", href: "https://shop.example/item/1",
      hostname: "shop.example",
    };
    const winListeners = {};
    const fakeWin = {
      location,
      addEventListener: (n, f) => { (winListeners[n] ??= []).push(f); },
      dispatchEvent: () => true,
    };
    const fakeDoc = {
      currentScript: { src: `${base}/embed.js`, dataset },
      createElement: (t) => new El(t), body, documentElement: new El("html"),
      title: "客户商城", addEventListener: () => {}, querySelectorAll: () => [],
    };
    const sessionStorage = {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
    };
    class FakeCustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } }
    let err = "";
    try {
      new Function("window", "document", "location", "CustomEvent", "sessionStorage", "setTimeout", "clearTimeout", embedFinal)(
        fakeWin, fakeDoc, location, FakeCustomEvent, sessionStorage, fakeSetTimeout, fakeClearTimeout);
    } catch (e2) { err = e2.message; }
    const parts = body.children[0]?.shadow?.children ?? [];
    return {
      err, timers, winListeners, fakeWin,
      bubble: parts.find((x) => x.classList.contains("jz-bubble")),
      iframe: parts.find((x) => x.tagName === "iframe"),
      launcher: parts.find((x) => x.tagName === "button"),
      proactiveTimer: timers.find((t) => t.ms === 5000),
    };
  }
  {
    const store = {};
    const r = runEmbed({ dataset: { channelId: "ch-9", proactiveDelay: "5", proactiveText: "停留邀请文案" }, store });
    check("主动邀请运行时无报错", !r.err, r.err);
    check("按 data-proactive-delay=5 排定时器", Boolean(r.proactiveTimer),
      JSON.stringify(r.timers.map((t) => t.ms)));
    check("延迟未到气泡未弹", r.bubble?.style.display !== "block");
    r.proactiveTimer?.fn();
    check("停留达延迟弹气泡且文案正确", r.bubble?.style.display === "block"
      && r.bubble?.querySelector("span").textContent === "停留邀请文案",
      `${r.bubble?.style.display} ${r.bubble?.querySelector("span").textContent}`);
    r.proactiveTimer?.fn();
    check("重复触发仍只弹一次（文案不变）", r.bubble?.querySelector("span").textContent === "停留邀请文案");
    r.bubble?.dispatch("click", { target: { className: "jz-bubble-x" } });
    check("点 × 关闭气泡", r.bubble?.style.display === "none");
    check("关闭记忆写入 sessionStorage（域名+渠道 key）",
      store["juzhong-proactive-dismissed:shop.example:ch-9"] === "1", JSON.stringify(store));
    const r2 = runEmbed({ dataset: { channelId: "ch-9", proactiveDelay: "5" }, store });
    check("同会话关闭过不再排主动邀请", !r2.proactiveTimer,
      JSON.stringify(r2.timers.map((t) => t.ms)));
    const r3 = runEmbed({ dataset: { channelId: "ch-other", proactiveDelay: "5" }, store });
    check("换渠道不串记忆（仍可弹）", Boolean(r3.proactiveTimer));
  }
  {
    const r = runEmbed({ dataset: { channelId: "ch-0", proactiveDelay: "0" }, store: {} });
    check("data-proactive-delay=0 关闭主动邀请", !r.timers.some((t) => t.ms === 0)
      && r.timers.every((t) => t.ms === 900), JSON.stringify(r.timers.map((t) => t.ms)));
  }
  {
    const r = runEmbed({ dataset: { channelId: "ch-open", proactiveDelay: "5", proactiveText: "不应出现" }, store: {} });
    r.launcher?.dispatch("click"); // 打开聊天
    r.launcher?.dispatch("click"); // 收起
    r.proactiveTimer?.fn();
    check("打开过聊天后不再弹主动邀请", r.bubble?.style.display !== "block");
  }
  {
    const r = runEmbed({ dataset: { channelId: "ch-unread", proactiveDelay: "5", proactiveText: "不应覆盖" }, store: {} });
    for (const f of r.winListeners.message ?? []) {
      f({ origin: base, source: r.iframe.contentWindow,
        data: { type: "juzhong-embed", event: "unread", count: 1, preview: "客服新消息" } });
    }
    check("未读气泡先显", r.bubble?.style.display === "block"
      && r.bubble?.querySelector("span").textContent === "客服新消息");
    r.proactiveTimer?.fn();
    check("已有气泡在显时主动邀请不重复弹", r.bubble?.querySelector("span").textContent === "客服新消息");
  }
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.6.0 回归测试：${passed} 通过，${failed} 失败`);
process.exit(failed ? 1 : 0);
