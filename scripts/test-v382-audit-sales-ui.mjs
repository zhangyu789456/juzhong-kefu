/* v3.8.2 审计/UI/售卖回归：企业版不限坐席真不限
   （改前实测：临时测试密钥签发企业版授权 seatsUnlimited=true
   后 seatLimit 只有 50，保存 51 名坐席——哪怕全离线——设置
   接口参数校验直接拒绝「expected array to have <=50 items」，
   第 51 名客服连名单都进不去，与官网「企业版 39,800 元/
   不限坐席」对不上；在线满 50 时工作台/成员页/设置页假报
   坐席已满，超席加购签发也只能加到 50。现名单硬上限提到
   500 五处同值，不限档位一切坐席满判定认 seatsUnlimited
   放行，标准/专业与超席加购上限判定不变。）
   测试密钥对只在内存生成、只替换临时目录 bundle 副本里的
   公钥，私钥不落盘、绝不写入仓库；仓库 bundle 公钥不变。
   登录页未动；微信/QQ/在线支付未配置不变。用 bun 运行
   （需先 bun run build 生成当前 server.bundle.mjs）。
   注：旧回归脚本版本钉版断言（钉旧版本号）失效属已知
   问题，本脚本只钉当前版本。 */
import { spawn } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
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
check("版本 3.8.2 多处一致", CUR === "3.8.2"
  && read("server/src/update-core.ts").includes(`CURRENT_VERSION = "${CUR}"`)
  && read("website/index.html").includes(`v${CUR}`)
  && read("website/index.html").includes("v3.8<em>.2</em>")
  && read("README.md").includes(`## v${CUR} 发布说明`)
  && read("AGENTS.md").includes("（v3.8.2）")
  && actSrc.includes(`version: "${CUR}"`));
check("登录页尺寸定版未动", appSrc.includes("h-[330px]")
  && appSrc.includes("max-w-[420px]"));
check("定价口径未动", read("website/index.html").includes("9,800")
  && read("website/index.html").includes("19,800")
  && read("website/index.html").includes("39,800"));
check("坐席硬上限 500 五处同值",
  read("server/src/licence-core.ts").includes("SEAT_HARD_CAP = 500")
  && actSrc.includes("})).max(500)")
  && actSrc.includes("seatLimit: z.number().int().min(1).max(500)")
  && actSrc.includes("s.agents.length >= 500")
  && read("scripts/issue-licence.mjs").includes("seats > 500"));
check("不限档位坐席满判定全 bypass 接线",
  (actSrc.match(/seatsUnlimited && onlineSeats/g) ?? []).length >= 4
  && actSrc.includes("seatsUnlimited: s.licence.seatsUnlimited")
  && appSrc.includes("!settings.licence.seatsUnlimited && onlineSeats")
  && appSrc.includes("!form.licence.seatsUnlimited && onlineSeats")
  && appSrc.includes("accountsQ.data.seatsUnlimited"));

/* ---- 临时副本：测试公钥替换只发生在临时目录 ---- */
const work = mkdtempSync(join(tmpdir(), "juzhong-v382-"));
const dataDir = join(work, "data");
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const testPubB64 = publicKey.export({ type: "spki", format: "der" })
  .toString("base64");
const origPubB64 = read("server/src/licence-core.ts")
  .match(/"([A-Za-z0-9+/=]{40,})"/)?.[1] ?? "";
const repoBundle = read("server.bundle.mjs");
check("仓库 bundle 含内置公钥可定位", Boolean(origPubB64)
  && repoBundle.includes(origPubB64));
writeFileSync(join(work, "server.bundle.mjs"),
  repoBundle.replace(origPubB64, testPubB64));
symlinkSync(join(root, "migrations"), join(work, "migrations"));
symlinkSync(join(root, "public"), join(work, "public"));

const licenceCode = (tier, seats, id) => {
  const payload = {
    v: 1, licenceId: id, customer: "测试客户382有限公司", tier, seats,
    domain: "127.0.0.1", issuedAt: "2026-12-01T00:00:00.000Z",
    maintenanceUntil: "2027-12-01T00:00:00.000Z",
  };
  const buf = Buffer.from(JSON.stringify(payload), "utf8");
  return `JZKF1.${buf.toString("base64url")}.`
    + sign(null, buf, privateKey).toString("base64url");
};

const port = 38200 + Math.floor(Math.random() * 40);
const base = `http://127.0.0.1:${port}`;
let proc = null;
const startServer = () => {
  proc = spawn("bun", ["server.bundle.mjs"], {
    cwd: work,
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir,
      INITIAL_ADMIN_PASSWORD: "TestPass123!",
      RATE_LIMIT_AUTH_PER_MIN: "1000",
      RATE_LIMIT_VISITOR_PER_MIN: "1000",
      RATE_LIMIT_VISITOR_SENSITIVE_PER_MIN: "1000" },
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
const errOf = (res) => String(res.body.error ?? "");
const loginAs = async (account, password) => {
  const first = dataOf(await action("login", { account, password }));
  if (!first.sessionToken) return first;
  if (first.user?.mustChangePassword) {
    await action("changeAccountPassword", {
      sessionToken: first.sessionToken, currentPassword: password,
      newPassword: "AgentPass456!", confirmPassword: "AgentPass456!",
    });
    return dataOf(await action("login",
      { account, password: "AgentPass456!" }));
  }
  return first;
};

try {
  startServer();
  const health = await waitHealth();
  check("服务启动版本一致", health?.ok && health?.version === CUR,
    JSON.stringify(health));
  const adminLogin = await loginAs("admin", "TestPass123!");
  const admin = adminLogin.sessionToken;
  check("管理员登录", Boolean(admin));
  const S = { sessionToken: admin };

  /* A 企业版授权：不限标记 + 名单硬上限 500 */
  const actEnt = await action("activateLicence",
    { ...S, code: licenceCode("enterprise", 0, "LIC-TEST-382-ENT") });
  const entLic = dataOf(actEnt).licence ?? {};
  check("企业版授权不限且上限展示 500",
    entLic.status === "active" && entLic.seatsUnlimited === true
    && entLic.seatLimit === 500, JSON.stringify(entLic));

  /* B 500 名坐席全在线保存成功（改前 51 名全离线都被拒） */
  const settings = dataOf(await action("getSettings", S)).settings;
  const existing = settings.agents.map((a) => ({
    ...a, presence: "online", online: true, enabled: true, capacity: 5,
  }));
  const extra = Array.from(
    { length: 500 - existing.length }, (_, i) => ({
      name: `坐席382_${i + 1}`, group: "", online: true, account: "",
      presence: "online", enabled: true, capacity: 5,
    }));
  const saved500 = await action("saveSettings",
    { ...S, settings: { ...settings, agents: [...existing, ...extra] } });
  const after500 = dataOf(await action("getSettings", S)).settings;
  const online500 = after500.agents
    .filter((a) => a.enabled && a.presence !== "offline").length;
  check("企业版 500 名坐席全在线保存成功",
    saved500.status === 200 && after500.agents.length === 500
    && online500 === 500,
    JSON.stringify([saved500.status, errOf(saved500),
      after500.agents.length, online500]));

  /* C 名单满 500 时新成员无坐席行：登录不报坐席满、可被指派
        （不限档位 bypass；改前 50 在线即坐席已满拒绝） */
  await action("createAccount", { ...S, account: "extra382@example.com",
    name: "额外382", role: "agent", password: "InitPass456!" });
  const extraLogin = await loginAs("extra382@example.com", "InitPass456!");
  check("名单满时新成员登录不报坐席已满",
    Boolean(extraLogin.sessionToken) && extraLogin.seatFull === false,
    JSON.stringify(extraLogin).slice(0, 400));
  const vs = dataOf(await action("visitorStart", { visitorName: "访客382" }));
  const assigned = await action("updateConversation",
    { ...S, id: vs.id, status: "active", assignee: "额外382" });
  const conv = dataOf(await action("getConversation",
    { ...S, id: vs.id })).conversation ?? {};
  check("不限档位无坐席行客服可被指派新对话",
    assigned.status === 200 && conv.assignee === "额外382"
    && conv.status === "active",
    JSON.stringify([assigned.status, errOf(assigned), conv.assignee]));

  /* D 成员页用量下发不限标记 */
  const la = dataOf(await action("listAccounts", S));
  check("listAccounts 下发 seatsUnlimited 且在线 500",
    la.seatsUnlimited === true && la.onlineSeats === 500
    && la.seatLimit === 500,
    JSON.stringify([la.seatsUnlimited, la.onlineSeats, la.seatLimit]));

  /* E 专业版超席加购 60 坐席：上限判定不变（改前加购封顶 50） */
  const actPro = await action("activateLicence",
    { ...S, code: licenceCode("professional", 60, "LIC-TEST-382-PRO") });
  const proLic = dataOf(actPro).licence ?? {};
  check("专业版超席加购 60 坐席生效",
    proLic.status === "active" && proLic.seatsUnlimited === false
    && proLic.seatLimit === 60, JSON.stringify(proLic));
  const cur = dataOf(await action("getSettings", S)).settings;
  const save61 = await action("saveSettings", { ...S, settings: {
    ...cur,
    agents: cur.agents.map((a, i) => i < 61
      ? { ...a, presence: "online", online: true }
      : { ...a, presence: "offline", online: false }),
  } });
  check("专业版 61 人在线保存被坐席上限拒绝",
    errOf(save61).includes("坐席已满"),
    JSON.stringify([save61.status, errOf(save61)]));
  const cur2 = dataOf(await action("getSettings", S)).settings;
  const save60 = await action("saveSettings", { ...S, settings: {
    ...cur2,
    agents: cur2.agents.map((a, i) => i < 60
      ? { ...a, presence: "online", online: true }
      : { ...a, presence: "offline", online: false }),
  } });
  check("专业版 60 人在线保存成功（原路径不回退）",
    save60.status === 200, errOf(save60));

  /* F 仓库 bundle 公钥未被测试替换污染 */
  check("仓库 bundle 公钥未被测试替换污染",
    read("server.bundle.mjs").includes(origPubB64)
    && !read("server.bundle.mjs").includes(testPubB64));
} finally {
  await stopServer();
  rmSync(work, { recursive: true, force: true });
}
console.log(`\nv3.8.2 回归：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
