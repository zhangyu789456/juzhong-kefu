/* v3.8.4 审计/售卖回归：多设备退出不误下线
   （改前实测：同一账号两台设备登录、设为忙碌后一台退出，
   另一台会话仍有效、成员页 loggedIn=true，坐席却被无条件
   置离线、忙碌状态丢失、上下线记录误记「退出登录」——
   自动分配按离线排除不再派单，且坐席位被腾出、他人占位
   后两边可同时接待绕过授权坐席上限。现 logout 只删本
   会话，同账号仍有未过期会话时保留原在线/忙碌状态，
   最后一个会话退出才离线腾位；强制下线删全部会话后
   离线原路径不变。）
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行
   （需先 bun run build 生成当前 server.bundle.mjs）。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
const CUR = JSON.parse(read("package.json")).version;
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("  ✓", name); }
  else { fail++; console.log("  ✗", name, String(extra).slice(0, 900)); }
};
const appSrc = read("client/src/App.tsx");
const actSrc = read("server/src/actions.ts");
check("版本 3.8.4 多处一致", CUR === "3.8.4"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.8<em>.4</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.8.4）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("logout 说明明示多设备口径",
  actSrc.includes("其他设备仍有未过期会话时保留坐席在线/忙碌状态不误下线"));
check("logout 按未过期剩余会话判定离线",
  actSrc.includes("gt(schema.sessions.expiresAt, new Date())")
  && actSrc.includes("if (!remaining.length)"));

const work = mkdtempSync(join(tmpdir(), "juzhong-v384-"));
const port = 38400 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
const proc = spawn("bun", ["server.bundle.mjs"], {
  cwd: root,
  env: { ...process.env, PORT: String(port), DATA_DIR: join(work, "data"),
    INITIAL_ADMIN_PASSWORD: "TestPass123!",
    RATE_LIMIT_AUTH_PER_MIN: "1000",
    RATE_LIMIT_VISITOR_PER_MIN: "1000",
    RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000" },
  stdio: ["ignore", "pipe", "pipe"],
});
const action = async (name, args) => {
  const r = await fetch(`${base}/actions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const dataOf = (res) => res.body.data ?? {};
const errOf = (res) => String(res.body.error ?? "");
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return first;
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    const relogin = dataOf(await action("login",
      { account, password: "AgentPass456!" }));
    /* 改密保留当前会话：退出初始会话，只留重登会话，
       免得后续两设备计数多出一个残留会话。 */
    await action("logout", { sessionToken: first.sessionToken });
    return relogin;
  }
  return first;
};

try {
  let health = null;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`${base}/health`);
      if (r.ok) { health = await r.json(); break; }
    } catch { /* 未就绪 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const admin = (await loginAs("admin", "TestPass123!")).sessionToken;
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };
  const seatOf = async (name) => {
    const r = dataOf(await action("listAccounts", S));
    return { row: (r.items ?? []).find((x) => x.name === name),
      onlineSeats: r.onlineSeats };
  };

  /* 建普通客服，两台设备登录 */
  const created = await action("createAccount", { ...S,
    account: "13800000384", name: "客服384", role: "agent",
    password: "InitPass123!" });
  check("建客服成员", created.status === 200 && Boolean(dataOf(created).user),
    JSON.stringify([created.status, errOf(created)]));
  const devA = (await loginAs("13800000384", "InitPass123!")).sessionToken;
  const devB = (await loginAs("13800000384", "AgentPass456!")).sessionToken;
  check("同一账号两台设备登录令牌不同",
    Boolean(devA) && Boolean(devB) && devA !== devB);
  let seat = await seatOf("客服384");
  check("两台登录坐席在线", seat.row?.presence === "online"
    && seat.row?.loggedIn === true, JSON.stringify(seat));

  /* A 一台退出：另一台仍登录，忙碌状态保留、不误下线
        （改前：presence=offline、忙碌丢失、误记退出） */
  await action("setMyPresence", { sessionToken: devB, presence: "busy" });
  seat = await seatOf("客服384");
  check("设为忙碌", seat.row?.presence === "busy", JSON.stringify(seat));
  const seatsBefore = seat.onlineSeats;
  const outA = await action("logout", { sessionToken: devA });
  check("设备A退出成功", outA.status === 200 && dataOf(outA).ok === true,
    JSON.stringify([outA.status, errOf(outA)]));
  const sessA = dataOf(await action("getSession", { sessionToken: devA }));
  const sessB = dataOf(await action("getSession", { sessionToken: devB }));
  check("设备A会话失效、设备B会话仍有效",
    sessA.user === null && sessB.user?.name === "客服384",
    JSON.stringify([sessA.user, sessB.user?.name]));
  seat = await seatOf("客服384");
  check("一台退出后坐席仍忙碌不误下线",
    seat.row?.presence === "busy" && seat.row?.loggedIn === true,
    JSON.stringify(seat));
  check("一台退出不腾出坐席位", seat.onlineSeats === seatsBefore,
    JSON.stringify([seatsBefore, seat.onlineSeats]));
  const ev1 = dataOf(await action("listPresenceEvents",
    { ...S, agentName: "客服384", search: "", limit: 50 }));
  check("一台退出不误记退出下线记录",
    !(ev1.items ?? []).some(
      (e) => e.presence === "offline" && e.source === "logout"),
    JSON.stringify((ev1.items ?? []).map(
      (e) => [e.agentName, e.presence, e.source])));

  /* B 最后一个会话退出：离线腾位、记退出记录（原路径） */
  await action("logout", { sessionToken: devB });
  const sessB2 = dataOf(await action("getSession", { sessionToken: devB }));
  seat = await seatOf("客服384");
  check("最后会话退出坐席离线腾位",
    sessB2.user === null && seat.row?.presence === "offline"
    && seat.row?.loggedIn === false
    && seat.onlineSeats === seatsBefore - 1,
    JSON.stringify([sessB2.user, seat, seatsBefore]));
  const ev2 = dataOf(await action("listPresenceEvents",
    { ...S, agentName: "客服384", search: "", limit: 50 }));
  check("最后会话退出记退出下线记录",
    (ev2.items ?? []).some(
      (e) => e.presence === "offline" && e.source === "logout"),
    JSON.stringify((ev2.items ?? []).map(
      (e) => [e.agentName, e.presence, e.source])));

  /* C 强制下线原路径不变：删全部会话后离线 */
  const devC = (await loginAs("13800000384", "AgentPass456!")).sessionToken;
  const devD = (await loginAs("13800000384", "AgentPass456!")).sessionToken;
  seat = await seatOf("客服384");
  check("重新两台登录坐席在线", seat.row?.presence === "online",
    JSON.stringify(seat));
  const agentId = seat.row?.id;
  const forced = await action("forceOfflineAccount", { ...S, id: agentId });
  seat = await seatOf("客服384");
  const sessC = dataOf(await action("getSession", { sessionToken: devC }));
  const sessD = dataOf(await action("getSession", { sessionToken: devD }));
  check("强制下线全部会话失效且坐席离线",
    forced.status === 200 && sessC.user === null && sessD.user === null
    && seat.row?.presence === "offline" && seat.row?.loggedIn === false,
    JSON.stringify([forced.status, errOf(forced), seat]));

  /* D 无效令牌退出不误伤他人坐席 */
  const adminSeatBefore = await seatOf("管理员");
  const bogus = await action("logout",
    { sessionToken: "bogus-token-384" });
  const adminSeatAfter = await seatOf("管理员");
  check("无效令牌退出幂等且不改管理员坐席",
    bogus.status === 200 && dataOf(bogus).ok === true
    && adminSeatAfter.row?.presence === adminSeatBefore.row?.presence,
    JSON.stringify([bogus.status, adminSeatBefore, adminSeatAfter]));
} finally {
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r)).catch(() => {});
  rmSync(work, { recursive: true, force: true });
}
console.log(`\nv3.8.4 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
