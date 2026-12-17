/* v2.8.2 回归：渠道级独立配置（窗口/欢迎语/AI/分配、旧客户端保存
   不冲掉）+ 微信客服接口层（未配置诚实标注、凭据不回读、回调
   验签解密、测试连接未配置不发请求）+ 心跳签名（签发/冒充拒绝/
   邀请回应须出示）。真实企业微信连通需资质凭据，本地只验证接口层
   与未配置口径，不为测试假装接通。 */
import { spawn } from "node:child_process";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败

const root = new URL("..", import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, extra); }
};
const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v282-"));
const port = 28200 + Math.floor(Math.random() * 2000);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!" },
    stdio: ["ignore", "pipe", "pipe"],
  });
};
const stopServer = async () => {
  if (!proc) return;
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  proc = null;
};
const waitHealth = async () => {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return await r.json(); }
    catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
};
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (res) => res.body.data ?? {};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动且版本（当前版本）", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const t0 = dataOf(await action("login",
    { account: "admin", password: "TestPass123!" })).sessionToken;
  await action("changeAccountPassword", {
    sessionToken: t0, currentPassword: "TestPass123!",
    newPassword: "TestPass456!", confirmPassword: "TestPass456!",
  });
  const admin = dataOf(await action("login",
    { account: "admin", password: "TestPass456!" })).sessionToken;
  check("管理员登录", Boolean(admin));

  /* ---- 渠道级独立配置 ---- */
  const s0 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("渠道默认独立配置为空/inherit",
    s0.channels.length === 5
    && s0.channels.every((c) => c.aiMode === "inherit" && c.welcome === ""));
  const channels = s0.channels.map((c) => c.name === "公众号" ? {
    ...c, windowTitle: "公众号客服", widgetColor: "#07c160",
    welcome: "公众号专属欢迎语", offlineMessage: "公众号人工接待中，请稍候",
    aiMode: "off", assignGroup: "售后组",
  } : c);
  const save1 = await action("saveSettings",
    { sessionToken: admin, settings: { ...s0, channels } });
  check("保存渠道独立配置", save1.status === 200, JSON.stringify(save1.body));
  const cfg = dataOf(await action("getVisitorConfig", { channel: "公众号" }));
  check("访客配置按渠道下发窗口/欢迎语/主题色",
    cfg.windowTitle === "公众号客服" && cfg.welcome === "公众号专属欢迎语"
    && cfg.widgetColor === "#07c160", JSON.stringify(cfg));
  const cfgWeb = dataOf(await action("getVisitorConfig", { channel: "网站" }));
  check("未配渠道回退全局", cfgWeb.welcome === s0.welcome
    && cfgWeb.windowTitle === s0.brandName);
  // 公众号 AI 关闭：建会话直接 waiting + 渠道离线提示 + 分配技能组
  const start = dataOf(await action("visitorStart", {
    visitorName: "渠道访客", channel: "公众号",
  }));
  const detail = dataOf(await action("getConversation", {
    sessionToken: admin, id: start.id,
  }));
  check("渠道 AI 关闭建会话转人工+渠道提示+分配组",
    detail.conversation?.status === "waiting"
    && detail.conversation?.routingGroup === "售后组"
    && detail.messages.some((m) => m.body.includes("公众号人工接待中")),
    JSON.stringify(detail.conversation));
  // 旧客户端保存（channels 只带 name/enabled、无微信客服字段）不冲掉
  const s1 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  const legacy = { ...s1, channels: s1.channels.map(
    (c) => ({ name: c.name, enabled: c.enabled })) };
  delete legacy.wechatKfEnabled; delete legacy.wechatKfCorpId;
  delete legacy.wechatKfSecret; delete legacy.wechatKfToken;
  delete legacy.wechatKfEncodingAesKey; delete legacy.wechatKfOpenKfid;
  const save2 = await action("saveSettings",
    { sessionToken: admin, settings: legacy });
  const s2 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("旧客户端保存保留渠道独立配置",
    save2.status === 200
    && s2.channels.find((c) => c.name === "公众号")?.welcome === "公众号专属欢迎语"
    && s2.channels.find((c) => c.name === "公众号")?.aiMode === "off",
    JSON.stringify(save2.body));

  /* ---- 微信客服接口层：未配置诚实标注 ---- */
  const st0 = dataOf(await action("getWechatKfStatus", { sessionToken: admin }));
  check("微信客服未配置状态+缺项",
    st0.status === "disabled" && st0.configured === false
    && st0.missing.length === 5 && st0.callbackPath === "/wechat-kf/callback",
    JSON.stringify(st0));
  const test0 = dataOf(await action("testWechatKfConnection",
    { sessionToken: admin }));
  check("未配置测试连接如实回报不假装",
    test0.ok === false && test0.status === "disabled");
  const cb0 = await fetch(`${base}/wechat-kf/callback?msg_signature=x&timestamp=1&nonce=2&echostr=3`);
  check("未配置回调 503", cb0.status === 503, String(cb0.status));

  // 填齐假凭据：状态=已配置未验证，密钥不回读，回调验签解密真实走通
  const aesKey43 = randomBytes(32).toString("base64").replace(/=+$/, "").slice(0, 43);
  const s3 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  const save3 = await action("saveSettings", { sessionToken: admin, settings: {
    ...s3, wechatKfEnabled: true, wechatKfCorpId: "ww-test-corp",
    wechatKfSecret: "fake-secret-value", wechatKfToken: "fake-token",
    wechatKfEncodingAesKey: aesKey43, wechatKfOpenKfid: "wk-test-kfid",
  } });
  check("保存微信客服凭据", save3.status === 200, JSON.stringify(save3.body));
  const s4 = dataOf(await action("getSettings", { sessionToken: admin })).settings;
  check("微信客服密钥不回读只给 has 标记",
    s4.wechatKfSecret === "" && s4.hasWechatKfSecret === true
    && s4.wechatKfToken === "" && s4.hasWechatKfToken === true
    && s4.wechatKfEncodingAesKey === "" && s4.hasWechatKfEncodingAesKey === true
    && s4.wechatKfCorpId === "ww-test-corp");
  const st1 = dataOf(await action("getWechatKfStatus", { sessionToken: admin }));
  check("凭据填齐报已配置未验证",
    st1.status === "configured" && st1.missing.length === 0
    && st1.message.includes("尚未验证"), JSON.stringify(st1));
  // 按企业微信公开协议在测试侧加密 echostr，验服务端验签+解密
  const key = Buffer.from(`${aesKey43}=`, "base64");
  const plainMsg = "echo-hello-282";
  const lenBuf = Buffer.alloc(4); lenBuf.writeUInt32BE(Buffer.byteLength(plainMsg));
  let plain = Buffer.concat([randomBytes(16), lenBuf,
    Buffer.from(plainMsg), Buffer.from("ww-test-corp")]);
  const pad = 32 - (plain.length % 32);
  plain = Buffer.concat([plain, Buffer.alloc(pad, pad)]);
  const cipher = createCipheriv("aes-256-cbc", key, key.subarray(0, 16));
  cipher.setAutoPadding(false);
  const encrypt = Buffer.concat([cipher.update(plain), cipher.final()])
    .toString("base64");
  const ts = "1700000000", nonce = "nonce282";
  const sig = createHash("sha1")
    .update(["fake-token", ts, nonce, encrypt].sort().join("")).digest("hex");
  const cb1 = await fetch(`${base}/wechat-kf/callback?msg_signature=${sig}`
    + `&timestamp=${ts}&nonce=${nonce}&echostr=${encodeURIComponent(encrypt)}`);
  check("回调 GET 验签解密回 echostr",
    cb1.status === 200 && (await cb1.text()) === plainMsg, String(cb1.status));
  const cb2 = await fetch(`${base}/wechat-kf/callback?msg_signature=${"0".repeat(40)}`
    + `&timestamp=${ts}&nonce=${nonce}&echostr=${encodeURIComponent(encrypt)}`);
  check("回调签名错误 403", cb2.status === 403, String(cb2.status));

  /* ---- 心跳签名 ---- */
  const vid = `v282-${Date.now()}`;
  const beat1 = dataOf(await action("visitorHeartbeat", {
    visitorId: vid, url: "https://example.com/", title: "首页",
  }));
  check("首次心跳签发令牌", Boolean(beat1.heartbeatToken));
  const beatNoToken = await action("visitorHeartbeat", {
    visitorId: vid, url: "https://example.com/", title: "首页",
  });
  check("冒充心跳无令牌 401", beatNoToken.status === 401,
    JSON.stringify(beatNoToken));
  const beatWrong = await action("visitorHeartbeat", {
    visitorId: vid, heartbeatToken: "wrong-token",
    url: "https://example.com/", title: "首页",
  });
  check("心跳错令牌 401", beatWrong.status === 401);
  const beat2 = await action("visitorHeartbeat", {
    visitorId: vid, heartbeatToken: beat1.heartbeatToken,
    url: "https://example.com/pricing", title: "价格",
  });
  check("带令牌心跳正常", beat2.status === 200
    && dataOf(beat2).heartbeatToken === beat1.heartbeatToken);
  // 邀请回应须出示心跳令牌
  const invite = dataOf(await action("inviteVisitor",
    { sessionToken: admin, visitorId: vid }));
  check("客服发出邀请", Boolean(invite.inviteId), JSON.stringify(invite));
  const respNoToken = await action("respondInvite", {
    inviteId: invite.inviteId, visitorId: vid, response: "declined",
  });
  check("冒充回应邀请无令牌拒绝", respNoToken.status === 401,
    JSON.stringify(respNoToken));
  const respOk = await action("respondInvite", {
    inviteId: invite.inviteId, visitorId: vid,
    heartbeatToken: beat1.heartbeatToken, response: "declined",
  });
  check("带令牌回应邀请正常", respOk.status === 200
    && dataOf(respOk).ok === true, JSON.stringify(respOk.body));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.8.2 渠道接口回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
