/* v2.8.3 回归：工单负责人权限口径（管理员/负责人/未认领可处理，
   他人已认领普通客服全拒、管理员可转交）+ 跨锁条件更新（并发认领
   只成一人）+ 成员改名同步（agentName/assignee/owner/坐席/技能组）
   + 账号查询去 limit500（505 个填充账号后查重/改删/列表不漏）。
   登录页未动。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { readFileSync as __rfs287 } from "node:fs";
const CUR = JSON.parse(__rfs287(new URL("../package.json", import.meta.url), "utf8")).version; // v2.8.7 起当前版本以 package.json 为准，防升版假失败

const root = new URL("..", import.meta.url).pathname;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 300)); }
};
const dataDir = mkdtempSync(join(tmpdir(), "juzhong-v283-"));
const port = 28300 + Math.floor(Math.random() * 2000);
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
const errOf = (res) => (typeof res.body.error === "string" ? res.body.error : res.body.error?.message) ?? res.body.message ?? "";
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return "";
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    return dataOf(await action("login",
      { account, password: "AgentPass456!" })).sessionToken ?? "";
  }
  return first.sessionToken;
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动且版本（当前版本）", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = await loginAs("admin", "TestPass123!");
  check("管理员登录", Boolean(admin));

  for (const [email, name] of [["jia@example.com", "客服甲"], ["yi@example.com", "客服乙"]]) {
    const add = await action("createAccount", {
      sessionToken: admin, account: email, name, role: "agent",
      password: "AgentPass123!",
    });
    check(`添加${name}`, !add.body.error, JSON.stringify(add.body));
  }
  const jia = await loginAs("jia@example.com", "AgentPass123!");
  const yi = await loginAs("yi@example.com", "AgentPass123!");
  check("甲乙登录", Boolean(jia && yi));

  /* ---- 工单负责人权限口径 ---- */
  const t1 = dataOf(await action("saveTicket", {
    sessionToken: admin, title: "负责人权限工单", agentName: "我",
  })).id;
  const claim1 = await action("claimTicket",
    { sessionToken: jia, id: t1, agentName: "客服甲" });
  check("甲认领工单", dataOf(claim1).owner === "客服甲", JSON.stringify(claim1.body));
  const yiEdit = await action("saveTicket", {
    sessionToken: yi, id: t1, title: "乙改标题", agentName: "客服乙",
  });
  check("他人已认领：乙编辑被拒", errOf(yiEdit).includes("只有负责人或管理员"),
    JSON.stringify(yiEdit.body));
  const yiStatus = await action("updateTicketStatus", {
    sessionToken: yi, id: t1, status: "处理中", agentName: "客服乙",
  });
  check("他人已认领：乙改状态被拒", errOf(yiStatus).includes("只有负责人或管理员"),
    JSON.stringify(yiStatus.body));
  const yiNote = await action("addTicketNote", {
    sessionToken: yi, id: t1, agentName: "客服乙", body: "乙备注",
  });
  check("他人已认领：乙备注被拒", errOf(yiNote).includes("只有负责人或管理员"),
    JSON.stringify(yiNote.body));
  const yiTransfer = await action("transferTicket", {
    sessionToken: yi, id: t1, agentName: "客服乙", toAgent: "客服乙",
  });
  check("他人已认领：乙转交被拒", errOf(yiTransfer).includes("只有负责人或管理员"),
    JSON.stringify(yiTransfer.body));
  const jiaNote = await action("addTicketNote", {
    sessionToken: jia, id: t1, agentName: "客服甲", body: "甲备注",
  });
  check("负责人备注放行", dataOf(jiaNote).ok === true, JSON.stringify(jiaNote.body));
  const adminEdit = await action("saveTicket", {
    sessionToken: admin, id: t1, title: "负责人权限工单（管理员改）", agentName: "我",
  });
  check("管理员编辑他人工单放行", dataOf(adminEdit).id === t1,
    JSON.stringify(adminEdit.body));
  const adminTransfer = await action("transferTicket", {
    sessionToken: admin, id: t1, agentName: "我", toAgent: "客服乙",
  });
  check("管理员转交他人卡住的工单", dataOf(adminTransfer).owner === "客服乙",
    JSON.stringify(adminTransfer.body));
  const yiStatus2 = await action("updateTicketStatus", {
    sessionToken: yi, id: t1, status: "处理中", agentName: "客服乙",
  });
  check("转交后新负责人改状态放行", dataOf(yiStatus2).status === "处理中",
    JSON.stringify(yiStatus2.body));

  const t2 = dataOf(await action("saveTicket", {
    sessionToken: admin, title: "未认领工单", agentName: "我",
  })).id;
  const yiEditFree = await action("saveTicket", {
    sessionToken: yi, id: t2, title: "未认领工单（乙编辑）", agentName: "客服乙",
  });
  check("未认领工单普通客服可编辑", dataOf(yiEditFree).id === t2,
    JSON.stringify(yiEditFree.body));

  /* ---- 并发认领只成一人（条件更新） ---- */
  const t3 = dataOf(await action("saveTicket", {
    sessionToken: admin, title: "并发认领工单", agentName: "我",
  })).id;
  const [c1, c2] = await Promise.all([
    action("claimTicket", { sessionToken: jia, id: t3, agentName: "客服甲" }),
    action("claimTicket", { sessionToken: yi, id: t3, agentName: "客服乙" }),
  ]);
  const claimOk = [c1, c2].filter((r) => dataOf(r).ok === true).length;
  check("并发认领只成一人", claimOk === 1,
    JSON.stringify([c1.body, c2.body]));

  /* ---- 改名同步 agentName/assignee/owner/坐席/技能组 ---- */
  const conv = dataOf(await action("visitorStart",
    { visitorName: "改名访客", channel: "网站" }));
  const send = await action("agentSend", {
    sessionToken: jia, conversationId: conv.id, body: "您好，我来处理",
    agentName: "客服甲",
  });
  check("甲回复接入会话", dataOf(send).ok === true, JSON.stringify(send.body));
  const t4 = dataOf(await action("saveTicket", {
    sessionToken: admin, title: "改名同步工单", agentName: "我",
  })).id;
  await action("claimTicket", { sessionToken: jia, id: t4, agentName: "客服甲" });
  const group = dataOf(await action("createSkillGroup",
    { sessionToken: admin, name: "改名组" })).item;
  await action("addGroupMember",
    { sessionToken: admin, groupId: group.id, agentName: "客服甲" });

  const accounts1 = dataOf(await action("listAccounts", { sessionToken: admin })).items;
  const jiaRow = accounts1.find((a) => a.name === "客服甲");
  const yiRow = accounts1.find((a) => a.name === "客服乙");
  const clash = await action("updateAccount", {
    sessionToken: admin, id: yiRow.id, name: "小王", role: "agent",
    phone: "", email: "yi@example.com",
  });
  check("改名撞他人坐席被拒", errOf(clash).includes("已被其他客服使用"),
    JSON.stringify(clash.body));
  const renamed = await action("updateAccount", {
    sessionToken: admin, id: jiaRow.id, name: "客服甲新", role: "agent",
    phone: "", email: "jia@example.com",
  });
  check("管理员改名成功", dataOf(renamed).ok === true, JSON.stringify(renamed.body));
  const accounts2 = dataOf(await action("listAccounts", { sessionToken: admin })).items;
  const jiaNew = accounts2.find((a) => a.id === jiaRow.id);
  check("改名同步 agentName", jiaNew?.name === "客服甲新"
    && jiaNew?.agentName === "客服甲新", JSON.stringify(jiaNew));
  const convDetail = dataOf(await action("getConversation",
    { sessionToken: admin, id: conv.id }));
  check("改名同步会话 assignee",
    convDetail.conversation?.assignee === "客服甲新",
    JSON.stringify(convDetail.conversation));
  const tickets = dataOf(await action("listTickets", { sessionToken: admin })).items;
  check("改名同步工单 owner",
    tickets.find((t) => t.id === t4)?.owner === "客服甲新",
    JSON.stringify(tickets.find((t) => t.id === t4)));
  const settings = dataOf(await action("getSettings",
    { sessionToken: admin })).settings;
  check("改名同步坐席名单", settings.agents.some((a) => a.name === "客服甲新")
    && !settings.agents.some((a) => a.name === "客服甲"),
    JSON.stringify(settings.agents.map((a) => a.name)));
  const groups = dataOf(await action("listSkillGroups",
    { sessionToken: admin })).items;
  check("改名同步技能组成员",
    groups.find((g) => g.id === group.id)?.members?.includes("客服甲新"),
    JSON.stringify(groups));
  const jiaAfter = await loginAs("jia@example.com", "AgentPass456!");
  const noteAfter = await action("addTicketNote", {
    sessionToken: jiaAfter, id: t4, agentName: "客服甲新", body: "改名后备注",
  });
  check("改名后负责人权限仍有效", dataOf(noteAfter).ok === true,
    JSON.stringify(noteAfter.body));

  /* ---- 账号查询去 limit500 ---- */
  const db = new Database(join(dataDir, "juzhong.db"));
  const now = Date.now();
  const insert = db.prepare(
    `INSERT INTO accounts (username, name, email, role, password_hash,
       must_change_password, enabled, agent_name, created_at, updated_at)
     VALUES (?, ?, ?, 'agent', 'x', 0, 1, ?, ?, ?)`);
  db.transaction(() => {
    for (let i = 1; i <= 505; i++) {
      insert.run(`filler${i}@example.com`, `填充${i}`,
        `filler${i}@example.com`, `填充${i}`, now, now);
    }
  })();
  const filler505 = db.query(
    "SELECT id FROM accounts WHERE name = '填充505'").get();
  const filler504 = db.query(
    "SELECT id FROM accounts WHERE name = '填充504'").get();
  const filler503 = db.query(
    "SELECT id FROM accounts WHERE name = '填充503'").get();
  db.close();
  const accounts3 = dataOf(await action("listAccounts", { sessionToken: admin })).items;
  check("成员列表超 500 不截断", accounts3.length > 505
    && accounts3.some((a) => a.name === "填充505"),
    `len=${accounts3.length}`);
  const dupName = await action("createAccount", {
    sessionToken: admin, account: "newguy@example.com", name: "填充505",
    role: "agent", password: "AgentPass123!",
  });
  check("超 500 后同名查重不漏", errOf(dupName).includes("姓名已被使用"),
    JSON.stringify(dupName.body));
  const upd505 = await action("updateAccount", {
    sessionToken: admin, id: filler505.id, name: "填充505改", role: "agent",
    phone: "", email: "filler505@example.com",
  });
  check("超 500 后成员可改", dataOf(upd505).ok === true,
    JSON.stringify(upd505.body));
  const dis504 = await action("setAccountEnabled", {
    sessionToken: admin, id: filler504.id, enabled: false,
  });
  check("超 500 后成员可停用", dataOf(dis504).ok === true,
    JSON.stringify(dis504.body));
  const del503 = await action("deleteAccount", {
    sessionToken: admin, id: filler503.id,
  });
  check("超 500 后成员可删", dataOf(del503).ok === true,
    JSON.stringify(del503.body));

  /* ---- 静态口径 ---- */
  const actionsSrc = readFileSync(join(root, "server/src/actions.ts"), "utf8");
  check("账号查询无全表 limit(500)",
    !actionsSrc.includes("from(schema.accounts).limit(500)"));
  check("工单权限 helper 与前端同口径",
    actionsSrc.includes("assertTicketOwnerAccess")
    && readFileSync(join(root, "client/src/App.tsx"), "utf8")
      .includes("canHandleTicket"));
} finally {
  await stopServer();
  rmSync(dataDir, { recursive: true, force: true });
}
console.log(`\nv2.8.3 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
