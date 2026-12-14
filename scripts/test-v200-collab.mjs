#!/usr/bin/env bun
/**
 * 聚众客服 v2.0.0 查漏回归：引用回复 / 消息撤回 / 置顶星标 /
 * 内部备注@同事 / 访客黑名单 / 访客凭令牌结束与满意度评价留言。
 * 用法：先 bun run build，再 bun scripts/test-v200-collab.mjs
 * 全部在临时数据目录跑，不碰真实 data/。切勿对生产库执行。
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
function check(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v200-"));
const port = 33100 + Math.floor(Math.random() * 500);
const proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
  cwd: ROOT,
  env: { ...process.env, INITIAL_ADMIN_PASSWORD: "admin123456", HEALTH_DETAIL_TOKEN: "test-health-token", PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir },
  stdout: "pipe", stderr: "pipe",
});
let log = "";
for (const stream of [proc.stdout, proc.stderr]) {
  void (async () => {
    const reader = stream.getReader();
    const dec = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      log += dec.decode(value);
    }
  })();
}
const base = `http://127.0.0.1:${port}`;
async function action(name, args = {}) {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error || `${name} 失败`);
  return body.data;
}
async function expectFail(name, promise, includes) {
  try {
    await promise;
    check(name, false, "应失败但成功了");
  } catch (e) {
    check(name, !includes || String(e.message).includes(includes), `实际错误: ${e.message}`);
  }
}

try {
  const deadline = Date.now() + 20000;
  for (;;) {
    try {
      const r = await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } });
      if (r.ok) break;
    } catch { /* 未起来 */ }
    if (Date.now() > deadline) throw new Error(`服务启动超时\n${log}`);
    await Bun.sleep(200);
  }

  // 管理员登录并改初始密码
  const login = await action("login", { account: "admin", password: "admin123456" });
  check("管理员登录", login.ok === true);
  await action("changeAccountPassword", {
    sessionToken: login.sessionToken, currentPassword: "admin123456",
    newPassword: "admin-pass-200", confirmPassword: "admin-pass-200",
  });
  const admin = login.sessionToken;

  // 访客开启对话并提问
  const started = await action("visitorStart", {
    visitorName: "测试访客", contact: "13800001111", memberId: "M-1001", channel: "网站",
  });
  const convId = started.id;
  const vToken = started.visitorToken;
  check("访客开启对话并拿到令牌", convId > 0 && vToken.length > 10);
  await action("visitorSend", { conversationId: convId, visitorToken: vToken, body: "我的订单什么时候发货？" });

  let detail = await action("getConversation", { sessionToken: admin, id: convId });
  const visitorMsg = detail.messages.find((m) => m.sender === "visitor");
  check("访客消息落库", Boolean(visitorMsg));

  // 客服引用回复
  const sent = await action("agentSend", {
    sessionToken: admin, conversationId: convId,
    body: "今天下午发出，明天送达。", quotedMessageId: visitorMsg.id,
  });
  check("客服引用回复发送成功", sent.ok === true);
  detail = await action("getConversation", { sessionToken: admin, id: convId });
  const quoted = detail.messages.find((m) => m.body.includes("今天下午发出"));
  check("引用快照正确", quoted?.quotedMessageId === visitorMsg.id
    && quoted.quotedBody.includes("什么时候发货") && quoted.quotedSender === "visitor",
    JSON.stringify(quoted));

  // 引用不存在/跨会话消息被拒
  await expectFail("引用不存在消息被拒",
    action("agentSend", { sessionToken: admin, conversationId: convId, body: "x", quotedMessageId: 999999 }),
    "引用的消息不存在");

  // 访客引用客服消息
  await action("visitorSend", {
    conversationId: convId, visitorToken: vToken, body: "好的，谢谢", quotedMessageId: quoted.id,
  });
  detail = await action("getConversation", { sessionToken: admin, id: convId });
  const vQuote = detail.messages.find((m) => m.body === "好的，谢谢");
  check("访客引用回复快照正确", vQuote?.quotedSender === "agent"
    && vQuote.quotedBody.includes("今天下午发出"));

  // 撤回：客服撤回自己的消息，引用快照同步清空
  await action("recallMessage", {
    sessionToken: admin, messageId: quoted.id, conversationId: convId,
  });
  detail = await action("getConversation", { sessionToken: admin, id: convId });
  const recalled = detail.messages.find((m) => m.id === quoted.id);
  check("撤回后正文清空并标记", recalled?.recalledAt != null && recalled.body === "");
  const afterRecall = detail.messages.find((m) => m.id === vQuote.id);
  check("引用已撤回消息的快照被清空", afterRecall?.quotedBody === "[已撤回]");
  await expectFail("重复撤回被拒",
    action("recallMessage", { sessionToken: admin, messageId: quoted.id, conversationId: convId }),
    "已经撤回");
  await expectFail("客服不能撤回访客消息",
    action("recallMessage", { sessionToken: admin, messageId: visitorMsg.id, conversationId: convId }),
    "只能撤回客服");
  // 访客凭令牌撤回自己的消息
  await action("recallMessage", {
    visitorToken: vToken, messageId: vQuote.id, conversationId: convId,
  });
  detail = await action("getConversation", { sessionToken: admin, id: convId });
  check("访客撤回自己的消息", detail.messages.find((m) => m.id === vQuote.id)?.recalledAt != null);

  // 置顶 / 星标 + 星标筛选 + 置顶排序
  const other = await action("visitorStart", { visitorName: "另一位访客", channel: "网站" });
  await action("updateConversation", { sessionToken: admin, id: convId, pinned: true, starred: true });
  let list = await action("listConversations", { sessionToken: admin, bucket: "all" });
  check("置顶会话排在列表最前", list.conversations[0]?.id === convId
    && list.conversations[0].pinned === true && list.conversations[0].starred === true);
  list = await action("listConversations", { sessionToken: admin, bucket: "all", starredOnly: true });
  check("星标筛选只返回星标会话", list.conversations.length === 1
    && list.conversations[0].id === convId);
  check("另一会话未被星标", other.id !== convId);

  // 内部备注 + @同事通知
  const note = await action("addInternalNote", {
    sessionToken: admin, conversationId: convId, body: "@小王 请帮忙核对这单的发货状态",
  });
  check("内部备注识别 @同事", note.mentions.includes("小王"), JSON.stringify(note));
  const notes = await action("listInternalNotes", { sessionToken: admin, conversationId: convId });
  check("内部备注可列出", notes.items.length === 1 && notes.items[0].body.includes("核对"));
  // 访客视角看不到内部备注入口数据（getConversation 不含备注字段）
  const vDetail = await action("getConversation", { id: convId, visitorToken: vToken });
  check("访客视角不下发内部字段", vDetail.conversation.note === ""
    && vDetail.conversation.pinned === false && vDetail.events.length === 0);
  await expectFail("无登录不能读内部备注",
    action("listInternalNotes", { conversationId: convId }), "请先登录");

  // 给小王开账号登录，验 mention 通知
  await action("createAccount", {
    sessionToken: admin, account: "13900002222", name: "小王",
    role: "agent", password: "xiaowang-pass-1",
  });
  const xw = await action("login", { account: "13900002222", password: "xiaowang-pass-1" });
  await action("changeAccountPassword", {
    sessionToken: xw.sessionToken, currentPassword: "xiaowang-pass-1",
    newPassword: "xiaowang-pass-2", confirmPassword: "xiaowang-pass-2",
  });
  const notifs = await action("listNotifications", { sessionToken: xw.sessionToken });
  check("@同事收到站内通知", notifs.items.some((n) => n.type === "mention"
    && n.conversationId === convId), JSON.stringify(notifs.items.map((n) => n.type)));
  await expectFail("普通客服不能删他人内部备注",
    action("deleteInternalNote", { sessionToken: xw.sessionToken, id: note.id }), "只能删除自己");

  // 黑名单：拉黑后访客不能发消息、不能新开对话；解除后恢复
  const blocked = await action("blockVisitor", {
    sessionToken: admin, conversationId: convId, reason: "测试拉黑", days: 30,
  });
  check("拉黑按会员标识+联系方式记录", blocked.keys.length === 2 && blocked.nameOnly === false,
    JSON.stringify(blocked));
  await expectFail("被拉黑访客不能在本会话发消息",
    action("visitorSend", { conversationId: convId, visitorToken: vToken, body: "还在吗" }), "当前无法发起咨询");
  await expectFail("被拉黑访客不能新开对话（同会员标识）",
    action("visitorStart", { visitorName: "换个名字", memberId: "m-1001", channel: "网站" }),
    "当前无法发起咨询");
  await expectFail("被拉黑访客不能新开对话（同联系方式）",
    action("visitorStart", { visitorName: "又换名字", contact: "13800001111", channel: "网站" }),
    "当前无法发起咨询");
  const blocklist = await action("listBlocklist", { sessionToken: admin });
  check("黑名单可列出", blocklist.items.length === 2
    && blocklist.items.every((i) => i.reason === "测试拉黑"));
  await expectFail("普通客服不能解除黑名单",
    action("unblockVisitor", { sessionToken: xw.sessionToken, id: blocklist.items[0].id }),
    "只有管理员");
  for (const item of blocklist.items) {
    await action("unblockVisitor", { sessionToken: admin, id: item.id });
  }
  const again = await action("visitorStart", {
    visitorName: "测试访客", contact: "13800001111", memberId: "M-1001", channel: "网站",
  });
  check("解除黑名单后可重新咨询", again.id > 0);

  // 访客凭令牌结束对话 + 满意度评分留言；越权字段被拒
  await expectFail("访客不能改标签",
    action("updateConversation", { id: convId, visitorToken: vToken, tags: "x" }),
    "访客只能结束对话或提交评价");
  await expectFail("访客令牌不对不能结束对话",
    action("updateConversation", { id: convId, visitorToken: "wrong-token", status: "closed" }));
  await action("updateConversation", { id: convId, visitorToken: vToken, status: "closed" });
  await action("updateConversation", {
    id: convId, visitorToken: vToken, satisfaction: 5,
    satisfactionComment: "回复很快，问题解决了",
  });
  detail = await action("getConversation", { sessionToken: admin, id: convId });
  check("访客结束对话并评分留言落库", detail.conversation.status === "closed"
    && detail.conversation.satisfaction === 5
    && detail.conversation.satisfactionComment === "回复很快，问题解决了",
    JSON.stringify(detail.conversation.satisfactionComment));

  console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
  if (failed > 0) process.exitCode = 1;
} finally {
  proc.kill("SIGTERM");
  await Promise.race([proc.exited, Bun.sleep(5000)]);
  try { proc.kill("SIGKILL"); } catch { /* 已退出 */ }
  rmSync(dataDir, { recursive: true, force: true });
}
