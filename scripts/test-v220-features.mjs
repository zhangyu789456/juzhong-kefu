#!/usr/bin/env bun
/**
 * 聚众客服 v2.2.0 功能线回归：客户自定义字段 + 客户管理/画像、
 * 工作时间/排班（非工作时间留言转工单、坐席上下线记录）、
 * 会话批量操作（权限口径/部分失败）、专业版分档拦截、迁移重启幂等。
 * 用法：先 bun run build，再 bun scripts/test-v220-features.mjs
 * 全部在临时数据目录跑，不碰真实 data/。切勿对生产库执行。
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Database } from "bun:sqlite";
import { connect } from "node:net";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed = 0, failed = 0;
function check(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v220-"));
const port = 33600 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${port}`;
let proc = null;
function spawnServer() {
  proc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
    cwd: ROOT,
    env: { ...process.env, INITIAL_ADMIN_PASSWORD: "admin123456", HEALTH_DETAIL_TOKEN: "test-health-token", PORT: String(port), HOST: "127.0.0.1", DATA_DIR: dataDir },
    stdout: "pipe", stderr: "pipe",
  });
  for (const stream of [proc.stdout, proc.stderr]) {
    void (async () => {
      const reader = stream.getReader();
      for (;;) { const { done } = await reader.read(); if (done) break; }
    })();
  }
}
async function waitHealth() {
  const deadline = Date.now() + 20000;
  for (;;) {
    try { const r = await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } }); if (r.ok) return; } catch { /* 未起来 */ }
    if (Date.now() > deadline) throw new Error("服务启动超时");
    await Bun.sleep(200);
  }
}
async function action(name, args = {}) {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error || `${name} 失败`);
  // v2.7.4 修订号乐观并发：保存成功后回填新修订号，模拟正常客户端
  // 刷新基线（同一 settings 对象连存多次不再被误判过期）
  if (name === "saveSettings" && args.settings && body.data?.settingsRevision != null) {
    args.settings.settingsRevision = body.data.settingsRevision;
  }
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
  spawnServer();
  await waitHealth();

  const login = await action("login", { account: "admin", password: "admin123456" });
  check("管理员登录", login.ok === true);
  await action("changeAccountPassword", {
    sessionToken: login.sessionToken, currentPassword: "admin123456",
    newPassword: "admin-pass-220", confirmPassword: "admin-pass-220",
  });
  const admin = login.sessionToken;

  // 普通客服账号（小王）
  await action("createAccount", {
    sessionToken: admin, account: "13800009999", name: "小王",
    role: "agent", password: "agent-pass-220",
  });
  const agentLogin = await action("login", { account: "13800009999", password: "agent-pass-220" });
  await action("changeAccountPassword", {
    sessionToken: agentLogin.sessionToken, currentPassword: "agent-pass-220",
    newPassword: "agent-pass-221", confirmPassword: "agent-pass-221",
  });
  const agent = agentLogin.sessionToken;
  check("普通客服登录", agentLogin.ok === true);

  /* ---- 坐席上下线记录 ---- */
  await action("setMyPresence", { sessionToken: agent, presence: "offline" });
  await action("setMyPresence", { sessionToken: agent, presence: "online" });
  await action("setMyPresence", { sessionToken: agent, presence: "busy" });
  const presence = await action("listPresenceEvents", { sessionToken: admin, agentName: "小王" });
  check("上下线记录落库（离线/在线/忙碌）",
    presence.items.length >= 3
    && presence.items[0].presence === "busy"
    && presence.items.some((e) => e.presence === "offline" && e.source === "manual"),
    JSON.stringify(presence.items.slice(0, 3)));
  const xiaowangSummary = presence.summary.find((s) => s.agentName === "小王");
  check("上下线汇总含当前状态与今日时长",
    xiaowangSummary?.currentPresence === "busy"
    && typeof xiaowangSummary.todayMinutes === "number");
  await expectFail("普通客服不能看上下线记录",
    action("listPresenceEvents", { sessionToken: agent }), "管理员");
  await action("setMyPresence", { sessionToken: agent, presence: "online" });

  /* ---- 客户自定义字段定义 ---- */
  const company = await action("saveCustomerFieldDef", {
    sessionToken: admin, name: "公司", type: "text",
  });
  const level = await action("saveCustomerFieldDef", {
    sessionToken: admin, name: "客户等级", type: "select", options: ["A级", "B级", "C级"],
  });
  const amount = await action("saveCustomerFieldDef", {
    sessionToken: admin, name: "年采购额", type: "number",
  });
  check("管理员定义文本/单选/数字字段", company.id > 0 && level.id > 0 && amount.id > 0);
  await expectFail("字段名重复被拒",
    action("saveCustomerFieldDef", { sessionToken: admin, name: "公司", type: "text" }), "已有");
  await expectFail("单选无选项被拒",
    action("saveCustomerFieldDef", { sessionToken: admin, name: "行业", type: "select", options: [] }),
    "至少需要一个选项");
  await expectFail("普通客服不能定义字段",
    action("saveCustomerFieldDef", { sessionToken: agent, name: "备注2", type: "text" }), "管理员");

  /* ---- 客户聚合 / 填写 / 搜索 / 筛选 ---- */
  const v1 = await action("visitorStart", {
    visitorName: "张三", contact: "13800002222", memberId: "M-2201", channel: "网站",
  });
  const v2 = await action("visitorStart", {
    visitorName: "张三", contact: "13800002222", memberId: "M-2201", channel: "网站",
  });
  const v3 = await action("visitorStart", {
    visitorName: "李四", contact: "13900003333", channel: "网站",
  });
  await action("setCustomerFieldValues", {
    sessionToken: agent, conversationId: v1.id,
    values: [
      { fieldId: company.id, value: "示例科技" },
      { fieldId: level.id, value: "A级" },
      { fieldId: amount.id, value: "120000" },
    ],
  });
  const filled = await action("getCustomerFieldValues", {
    sessionToken: admin, conversationId: v2.id,
  });
  check("字段值按客户聚合（同客户另一会话可见）",
    filled.customerKey === "member:m-2201"
    && filled.values[String(company.id)] === "示例科技"
    && filled.values[String(level.id)] === "A级"
    && filled.values[String(amount.id)] === "120000",
    JSON.stringify(filled));
  await expectFail("单选值不在选项内被拒",
    action("setCustomerFieldValues", {
      sessionToken: admin, conversationId: v1.id,
      values: [{ fieldId: level.id, value: "S级" }],
    }), "请选择已有选项");
  await expectFail("数字字段填非数字被拒",
    action("setCustomerFieldValues", {
      sessionToken: admin, conversationId: v1.id,
      values: [{ fieldId: amount.id, value: "很多" }],
    }), "需填写数字");
  await expectFail("已有填写值不能改字段类型",
    action("saveCustomerFieldDef", {
      sessionToken: admin, id: company.id, name: "公司", type: "number",
    }), "不能修改类型");

  const bySearch = await action("listCustomers", { sessionToken: admin, search: "示例科技" });
  check("客户搜索命中字段值且聚合会话数",
    bySearch.total === 1 && bySearch.items[0].name === "张三"
    && bySearch.items[0].conversationCount === 2,
    JSON.stringify(bySearch.items[0]));
  const byField = await action("listCustomers", {
    sessionToken: admin, fieldId: level.id, fieldValue: "A级",
  });
  check("按单选字段筛选客户",
    byField.total === 1 && byField.items[0].customerKey === "member:m-2201");
  const byNumber = await action("listCustomers", {
    sessionToken: admin, fieldId: amount.id, fieldValue: "120000",
  });
  check("按数字字段筛选客户", byNumber.total === 1);
  const allCustomers = await action("listCustomers", { sessionToken: admin });
  check("客户列表含李四（按联系方式聚合）",
    allCustomers.items.some((c) => c.customerKey === "contact:13900003333"));

  /* ---- 客户详情画像 ---- */
  await action("updateConversation", {
    sessionToken: admin, id: v1.id, tags: "重点客户,VIP",
  });
  await action("updateConversation", {
    id: v2.id, visitorToken: v2.visitorToken, status: "closed",
  });
  await action("updateConversation", {
    id: v2.id, visitorToken: v2.visitorToken, satisfaction: 5,
    satisfactionComment: "处理很及时",
  });
  const ticket = await action("saveTicket", {
    sessionToken: admin, title: "张三的售后问题", description: "需要跟进",
    contact: "13800002222", conversationId: v1.id,
  });
  const profile = await action("getCustomerProfile", {
    sessionToken: admin, customerKey: "member:m-2201",
  });
  check("画像汇总会话/工单/满意度/标签",
    profile.customer?.conversationCount === 2
    && profile.ticketCount >= 1
    && profile.customer.avgSatisfaction === 5
    && profile.customer.tags.includes("重点客户")
    && profile.conversations.length === 2
    && profile.tickets.some((t) => t.id === ticket.id),
    JSON.stringify(profile.customer));

  /* ---- 工作时间：工作时间内正常 ---- */
  const settings1 = (await action("getSettings", { sessionToken: admin })).settings;
  const allDays = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
    weekday, enabled: true, start: "00:00", end: "23:59",
  }));
  await action("saveSettings", {
    sessionToken: admin,
    settings: {
      ...settings1,
      workHours: {
        enabled: true, timezone: "UTC",
        offHoursMessage: "当前不在工作时间内，留言将自动生成工单。",
        days: allDays,
      },
    },
  });
  const inStatus = await action("getWorkHoursStatus", {});
  check("工作时间内状态判定", inStatus.workHours.enabled && inStatus.workHours.inHours,
    JSON.stringify(inStatus.workHours));
  const vIn = await action("visitorStart", { visitorName: "王五", channel: "网站" });
  check("工作时间内开启对话无非工作提示", vIn.workHours.inHours === true);
  const inSend = await action("visitorSend", {
    conversationId: vIn.id, visitorToken: vIn.visitorToken, body: "你好，想咨询一下",
  });
  check("工作时间内发消息不转工单", inSend.offHours === false && inSend.ticketId === null);

  /* ---- 工作时间：非工作时间提示 + 留言转工单 ---- */
  const todayUtc = new Date().getUTCDay();
  const settings2 = (await action("getSettings", { sessionToken: admin })).settings;
  await action("saveSettings", {
    sessionToken: admin,
    settings: {
      ...settings2,
      workHours: {
        ...settings2.workHours,
        days: allDays.map((d) => ({ ...d, enabled: d.weekday !== todayUtc })),
      },
    },
  });
  const offStatus = await action("getWorkHoursStatus", {});
  check("非工作时间状态判定与下次时间",
    offStatus.workHours.enabled && !offStatus.workHours.inHours
    && offStatus.workHours.message.includes("不在工作时间")
    && offStatus.workHours.nextOpenLabel.length > 0,
    JSON.stringify(offStatus.workHours));
  const vOff = await action("visitorStart", {
    visitorName: "赵六", contact: "13700004444", channel: "网站",
  });
  check("非工作时间开启对话返回提示状态", vOff.workHours.inHours === false);
  const offDetail = await action("getConversation", { sessionToken: admin, id: vOff.id });
  check("访客端收到非工作时间系统提示",
    offDetail.messages.some((m) => m.sender === "system" && m.body.includes("工单")),
    JSON.stringify(offDetail.messages.map((m) => m.body)));
  const offSend1 = await action("visitorSend", {
    conversationId: vOff.id, visitorToken: vOff.visitorToken, body: "我的订单还没发货，麻烦看下",
  });
  check("非工作时间留言自动转工单",
    offSend1.offHours === true && offSend1.ticketId > 0 && offSend1.status === "waiting",
    JSON.stringify(offSend1));
  const offSend2 = await action("visitorSend", {
    conversationId: vOff.id, visitorToken: vOff.visitorToken, body: "订单号是 22001",
  });
  check("后续留言追加同一工单不重复建单", offSend2.ticketId === offSend1.ticketId);
  const tickets = await action("listTickets", { sessionToken: admin });
  const offTicket = tickets.items.find((t) => t.id === offSend1.ticketId);
  check("工单来源标记与留言内容完整",
    offTicket?.source === "off_hours"
    && offTicket.description.includes("还没发货")
    && offTicket.description.includes("22001"),
    JSON.stringify(offTicket));
  // 已有客服接待中不受非工作时间影响
  await action("updateConversation", {
    sessionToken: admin, id: vOff.id, status: "active", intent: "accept",
  });
  const activeSend = await action("visitorSend", {
    conversationId: vOff.id, visitorToken: vOff.visitorToken, body: "在吗，我补充一下地址",
  });
  check("接待中会话非工作时间照常对话",
    activeSend.offHours === false && activeSend.status === "active");
  await expectFail("非法时区保存被拒", (async () => {
    const st = (await action("getSettings", { sessionToken: admin })).settings;
    return action("saveSettings", {
      sessionToken: admin,
      settings: { ...st, workHours: { ...st.workHours, timezone: "Not/AZone" } },
    });
  })(), "时区不合法");
  await expectFail("开始不早于结束保存被拒", (async () => {
    const st = (await action("getSettings", { sessionToken: admin })).settings;
    return action("saveSettings", {
      sessionToken: admin,
      settings: {
        ...st,
        workHours: {
          ...st.workHours,
          days: st.workHours.days.map((d) => ({ ...d, enabled: true, start: "18:00", end: "09:00" })),
        },
      },
    });
  })());

  /* ---- 会话批量操作 ---- */
  // 关闭工作时间，回到全天接待，避免批量用例受非工作时间影响
  const settings3 = (await action("getSettings", { sessionToken: admin })).settings;
  await action("saveSettings", {
    sessionToken: admin,
    settings: { ...settings3, workHours: { ...settings3.workHours, enabled: false } },
  });
  async function makeConv(name, acceptBy) {
    const v = await action("visitorStart", { visitorName: name, channel: "网站" });
    if (acceptBy) {
      await action("updateConversation", {
        sessionToken: acceptBy, id: v.id, status: "active", intent: "accept",
      });
    }
    return v;
  }
  const b1 = await makeConv("批量甲", admin);
  const b2 = await makeConv("批量乙", admin);
  const b3 = await makeConv("批量丙", agent);
  const b4 = await makeConv("批量丁", null);
  const agentBatch = await action("batchUpdateConversations", {
    sessionToken: agent, ids: [b1.id, b3.id], action: "addTags", tags: "已跟进",
  });
  check("普通客服批量只能操作自己接待的会话",
    agentBatch.succeeded.length === 1 && agentBatch.succeeded[0] === b3.id
    && agentBatch.failed.length === 1 && agentBatch.failed[0].id === b1.id,
    JSON.stringify(agentBatch));
  const adminTags = await action("batchUpdateConversations", {
    sessionToken: admin, ids: [b1.id, b2.id], action: "addTags", tags: "已跟进，VIP",
  });
  check("管理员批量打标签", adminTags.succeeded.length === 2 && adminTags.failed.length === 0);
  const adminTags2 = await action("batchUpdateConversations", {
    sessionToken: admin, ids: [b1.id], action: "addTags", tags: "VIP",
  });
  const b1Detail = await action("getConversation", { sessionToken: admin, id: b1.id });
  check("批量标签合并去重",
    adminTags2.succeeded.length === 1
    && b1Detail.conversation.tags.split(",").filter((x) => x === "VIP").length === 1
    && b1Detail.conversation.tags.includes("已跟进"),
    b1Detail.conversation.tags);
  await expectFail("批量打标签为空被拒",
    action("batchUpdateConversations", {
      sessionToken: admin, ids: [b1.id], action: "addTags", tags: "  ",
    }), "请填写");
  const adminClose = await action("batchUpdateConversations", {
    sessionToken: admin, ids: [b1.id, b2.id, b4.id], action: "close",
  });
  check("管理员批量关闭（含未分配会话）",
    adminClose.succeeded.length === 3 && adminClose.failed.length === 0,
    JSON.stringify(adminClose));
  const closedList = await action("listConversations", {
    sessionToken: admin, bucket: "closed",
  });
  check("批量关闭后会话进入已关闭",
    [b1.id, b2.id, b4.id].every((id) =>
      closedList.conversations.some((c) => c.id === id && c.status === "closed")));
  const agentClose = await action("batchUpdateConversations", {
    sessionToken: agent, ids: [b3.id, b1.id], action: "close",
  });
  check("普通客服批量关闭自己会话成功、他人失败",
    agentClose.succeeded.includes(b3.id)
    && agentClose.failed.some((f) => f.id === b1.id),
    JSON.stringify(agentClose));
  const reclose = await action("batchUpdateConversations", {
    sessionToken: admin, ids: [b1.id], action: "close",
  });
  check("重复关闭已关闭会话报失败原因",
    reclose.succeeded.length === 0 && reclose.failed[0].reason.includes("已关闭"));


  /* ---- v2.2.0 UI+安全性能线：越权/注入/IDOR 与聚合上限回归 ---- */
  await expectFail("未登录不能读客户列表",
    action("listCustomers", {}), "登录");
  await expectFail("未登录不能批量操作",
    action("batchUpdateConversations", { ids: [b3.id], action: "close" }), "登录");
  await expectFail("伪造不存在的客户标识被拒",
    action("getCustomerFieldValues", { sessionToken: admin, customerKey: "member:NOPE-404" }),
    "客户不存在");
  await expectFail("有会员标识的客户不能用联系方式标识冒充定位",
    action("setCustomerFieldValues", {
      sessionToken: admin, customerKey: "contact:13800002222",
      values: [{ fieldId: company.id, value: "冒充公司" }],
    }), "客户不存在");
  await expectFail("同一字段重复提交被拒",
    action("setCustomerFieldValues", {
      sessionToken: admin, conversationId: v1.id,
      values: [
        { fieldId: company.id, value: "甲公司" },
        { fieldId: company.id, value: "乙公司" },
      ],
    }), "重复提交");
  await expectFail("删除已有客户在用的单选选项被拒",
    action("saveCustomerFieldDef", {
      sessionToken: admin, id: level.id, name: "客户等级",
      type: "select", options: ["B级", "C级"],
    }), "已有客户填写");
  const region = await action("saveCustomerFieldDef", {
    sessionToken: admin, name: "Region", type: "text",
  });
  await expectFail("字段名大小写不敏感防重",
    action("saveCustomerFieldDef", { sessionToken: admin, name: "region", type: "text" }),
    "已有");
  await action("deleteCustomerFieldDef", { sessionToken: admin, id: region.id });
  const disabledField = await action("saveCustomerFieldDef", {
    sessionToken: admin, name: "停用字段", type: "text", enabled: false,
  });
  await expectFail("停用字段不能绕过界面直接写入",
    action("setCustomerFieldValues", {
      sessionToken: admin, conversationId: v1.id,
      values: [{ fieldId: disabledField.id, value: "偷偷写" }],
    }), "已停用");
  await action("deleteCustomerFieldDef", { sessionToken: admin, id: disabledField.id });
  await expectFail("批量单个标签超长被拒",
    action("batchUpdateConversations", {
      sessionToken: admin, ids: [b3.id], action: "addTags", tags: "标".repeat(31),
    }), "30 字");
  const ssrf = await action("testHttpTool", {
    sessionToken: admin,
    tool: {
      id: "ssrf-probe", name: "探针", description: "",
      url: "https://[::ffff:7f00:1]/admin", method: "GET",
      authType: "none", authValue: "", hasAuth: false, params: [], enabled: true,
    },
  });
  check("SSRF：IPv6 映射回环地址（十六进制组）被拒",
    ssrf.ok === false && ssrf.error.includes("公网"), JSON.stringify(ssrf));

  /* 聚合上限：2100 条最新演示会话不能把真实客户挤出客户列表；
     6000 条字段值计数不封顶；1100 张新工单不漏查客户旧工单 */
  {
    const seedDb = new Database(join(dataDir, "juzhong.db"));
    const nowMs = Date.now();
    const insDemo = seedDb.prepare(
      "INSERT INTO conversations (visitor_name,channel,status,is_demo,created_at,updated_at) VALUES (?,'网站','closed',1,?,?)");
    const insVal = seedDb.prepare(
      "INSERT INTO customer_field_values (customer_key,field_id,value,updated_by,updated_at) VALUES (?,?,?,'test',?)");
    const insTicket = seedDb.prepare(
      "INSERT INTO tickets (title,contact,status,is_demo,created_at,updated_at) VALUES (?,'19900000000','待处理',0,?,?)");
    seedDb.exec("BEGIN");
    for (let i = 0; i < 2100; i++) insDemo.run(`演示${i}`, nowMs + i, nowMs + 100000 + i);
    for (let i = 0; i < 6000; i++) insVal.run(`member:BENCH-${i}`, company.id, `公司${i}`, nowMs);
    for (let i = 0; i < 1100; i++) insTicket.run(`无关工单${i}`, nowMs + i, nowMs + 200000 + i);
    seedDb.exec("COMMIT");
    const demoBatchId = Number(seedDb.query(
      "SELECT id FROM conversations WHERE is_demo=1 ORDER BY id DESC LIMIT 1").get().id);
    seedDb.close();
    const afterDemo = await action("listCustomers", { sessionToken: admin, search: "张三" });
    check("演示会话占满上限时真实客户仍在列表",
      afterDemo.total === 1 && afterDemo.items[0].customerKey === "member:m-2201",
      JSON.stringify(afterDemo.total));
    const defsCount = await action("listCustomerFieldDefs", { sessionToken: admin });
    check("字段已填客户数超过 5000 不封顶",
      (defsCount.items.find((d) => d.id === company.id)?.valueCount ?? 0) >= 6001,
      JSON.stringify(defsCount.items.find((d) => d.id === company.id)));
    const profile2 = await action("getCustomerProfile", {
      sessionToken: admin, customerKey: "member:m-2201",
    });
    check("工单量大时画像仍查到客户关联工单",
      profile2.tickets.some((t) => t.id === ticket.id) && profile2.ticketCount >= 1);
    const demoBatch = await action("batchUpdateConversations", {
      sessionToken: admin, ids: [demoBatchId], action: "close",
    });
    check("演示会话不能批量操作",
      demoBatch.succeeded.length === 0
      && demoBatch.failed[0].reason.includes("演示"), JSON.stringify(demoBatch));
    const cleanDb = new Database(join(dataDir, "juzhong.db"));
    cleanDb.exec("DELETE FROM customer_field_values WHERE customer_key LIKE 'member:BENCH-%'");
    cleanDb.exec("DELETE FROM conversations WHERE is_demo=1");
    cleanDb.exec("DELETE FROM tickets WHERE title LIKE '无关工单%'");
    cleanDb.close();
  }

  /* ---- 字段删除 ---- */
  const deleted = await action("deleteCustomerFieldDef", {
    sessionToken: admin, id: amount.id,
  });
  check("删除字段同时删除填写值", deleted.ok && deleted.deletedValues >= 1);
  const defsAfter = await action("listCustomerFieldDefs", { sessionToken: admin });
  check("删除后字段列表更新",
    !defsAfter.items.some((d) => d.id === amount.id)
    && defsAfter.items.find((d) => d.id === company.id)?.valueCount === 1);

  /* ---- 专业版分档：试用到期按标准版 ---- */
  const db = new Database(join(dataDir, "juzhong.db"));
  const row = db.query("SELECT data FROM settings WHERE id=1").get();
  const data = JSON.parse(row.data);
  data.trialStartedAt = new Date(Date.now() - 8 * 86400000).toISOString();
  db.query("UPDATE settings SET data=? WHERE id=1").run(JSON.stringify(data));
  db.close();
  const lic = (await action("getLicence", { sessionToken: admin })).licence;
  check("试用到期进入标准版范围", lic.status === "trial_expired" && !lic.proFeatures);
  await expectFail("标准版不能定义客户字段",
    action("saveCustomerFieldDef", { sessionToken: admin, name: "行业", type: "text" }), "专业版");
  await expectFail("标准版不能填写客户字段",
    action("setCustomerFieldValues", {
      sessionToken: admin, conversationId: v1.id,
      values: [{ fieldId: company.id, value: "新公司" }],
    }), "专业版");
  await expectFail("标准版不能按字段筛选",
    action("listCustomers", { sessionToken: admin, fieldId: level.id, fieldValue: "A级" }),
    "专业版");
  const standardList = await action("listCustomers", { sessionToken: admin, search: "张三" });
  check("标准版客户列表可用且存量字段值只读可见",
    standardList.total === 1
    && standardList.items[0].fieldValues[String(company.id)] === "示例科技");
  const standardFieldSearch = await action("listCustomers", {
    sessionToken: admin, search: "示例科技",
  });
  check("标准版不能用关键词搜索绕过按字段筛选",
    standardFieldSearch.total === 0, JSON.stringify(standardFieldSearch.total));
  const standardBatch = await action("batchUpdateConversations", {
    sessionToken: admin, ids: [b4.id], action: "addTags", tags: "标准版可用",
  });
  check("批量操作全档位可用", standardBatch.succeeded.length === 1);
  const standardWh = await action("getWorkHoursStatus", {});
  check("工作时间状态全档位可读", typeof standardWh.workHours.inHours === "boolean");

  /* ---- 旧客户端兼容：saveSettings 不带 workHours 不重置排班 ---- */
  const settings4 = (await action("getSettings", { sessionToken: admin })).settings;
  const saved4 = await action("saveSettings", {
    sessionToken: admin,
    settings: { ...settings4, workHours: { ...settings4.workHours, enabled: true } },
  });
  settings4.settingsRevision = saved4.settingsRevision; // v2.7.4 回填新修订号
  const { workHours: _drop, ...withoutWorkHours } = settings4;
  await action("saveSettings", { sessionToken: admin, settings: withoutWorkHours });
  const preserved = await action("getWorkHoursStatus", {});
  check("旧客户端保存设置不重置工作时间排班", preserved.workHours.enabled === true);

  /* ---- 重启幂等：迁移不重复执行、数据保留 ---- */
  proc.kill("SIGTERM");
  await Promise.race([proc.exited, Bun.sleep(5000)]);
  spawnServer();
  await waitHealth();
  const relogin = await action("login", { account: "admin", password: "admin-pass-220" });
  check("重启后可登录（迁移幂等）", relogin.ok === true);
  const defsRestart = await action("listCustomerFieldDefs", {
    sessionToken: relogin.sessionToken,
  });
  check("重启后字段定义与填写值保留",
    defsRestart.items.some((d) => d.name === "公司" && d.valueCount === 1));
  const presenceRestart = await action("listPresenceEvents", {
    sessionToken: relogin.sessionToken, agentName: "小王",
  });
  check("重启后上下线记录保留", presenceRestart.items.length >= 3);

  /* ---- 慢客户端：请求体 trickle 超时断开（独立实例短超时） ---- */
  {
    const slowDir = mkdtempSync(join(tmpdir(), "juzhong-v220-slow-"));
    const slowPort = port + 700;
    const slowProc = Bun.spawn(["bun", join(ROOT, "server.bundle.mjs")], {
      cwd: ROOT,
      env: { ...process.env, INITIAL_ADMIN_PASSWORD: "admin123456", HEALTH_DETAIL_TOKEN: "test-health-token", PORT: String(slowPort), HOST: "127.0.0.1",
        DATA_DIR: slowDir, BODY_READ_TIMEOUT_MS: "1000",
        SOCKET_IDLE_TIMEOUT_SEC: "5",
      },
      stdout: "ignore", stderr: "ignore",
    });
    try {
      const deadline = Date.now() + 20000;
      for (;;) {
        try {
          const r = await fetch(`http://127.0.0.1:${slowPort}/health`, { headers: { "x-health-token": "test-health-token" } });
          if (r.ok) {
            const h = await r.json();
            check("health 含锁队列状态", typeof h.locks?.queued === "number");
            break;
          }
        } catch { /* 未起来 */ }
        if (Date.now() > deadline) throw new Error("慢客户端测试服务启动超时");
        await Bun.sleep(200);
      }
      const resp = await new Promise((resolve) => {
        const sock = connect(slowPort, "127.0.0.1", () => {
          sock.write("POST /actions HTTP/1.1\r\nhost: 127.0.0.1\r\n"
            + "content-type: application/json\r\ncontent-length: 200\r\n\r\n"
            + '{"action":"login"');
          // 之后不再发数据，模拟 trickle 慢客户端
        });
        let buf = "";
        const timer = setTimeout(() => { sock.destroy(); resolve(buf); }, 6000);
        sock.on("data", (d) => { buf += d.toString(); });
        sock.on("close", () => { clearTimeout(timer); resolve(buf); });
        sock.on("error", () => { clearTimeout(timer); resolve(buf); });
      });
      check("慢客户端请求体超时返回 408 并断开", resp.includes("408"),
        resp.slice(0, 120));
    } finally {
      slowProc.kill("SIGTERM");
      await Promise.race([slowProc.exited, Bun.sleep(3000)]);
      try { slowProc.kill("SIGKILL"); } catch { /* 已退出 */ }
      rmSync(slowDir, { recursive: true, force: true });
    }
  }

  console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
  if (failed > 0) process.exitCode = 1;
} finally {
  if (proc) {
    proc.kill("SIGTERM");
    await Promise.race([proc.exited, Bun.sleep(5000)]);
    try { proc.kill("SIGKILL"); } catch { /* 已退出 */ }
  }
  rmSync(dataDir, { recursive: true, force: true });
}
