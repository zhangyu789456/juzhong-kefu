/* 授权校验核心（v2.1.0）：离线 Ed25519 签名授权码。
   授权码 = JZKF1.<base64url(payload JSON)>.<base64url(Ed25519 签名)>
   payload: { v, licenceId, customer, tier, seats, domain, issuedAt, maintenanceUntil }
   tier: standard 标准版 / professional 专业版 / enterprise 企业版
   seats: 坐席上限，0 = 不限（企业版）。domain: 绑定域名（小写主机名，
   可带 *. 前缀表示子域名通配；空字符串 = 不绑域名，仅试用/内部码使用）。
   程序只内置公钥验签；签发私钥只在销售方本地（scripts/issue-licence.mjs
   读环境变量/本地文件），绝不进仓库与客户包。
   防篡改边界：独立部署客户持有程序，破解防不住；签名防的是随手改数字
   白嫖，配合编译版交付与授权协议使用。 */
import { createPublicKey, verify as cryptoVerify } from "node:crypto";

export const LICENCE_PUBLIC_KEY_PEM = [
  "-----BEGIN PUBLIC KEY-----",
  "MCowBQYDK2VwAyEAJA6N5lqHBKgBnXzfRENuiLGbOcaMF6M+MRhyNDUBplU=",
  "-----END PUBLIC KEY-----",
].join("\n");
export const LICENCE_KEY_ID = "licence-ed25519-1";
export const LICENCE_PREFIX = "JZKF1";

/* 档位与坐席（定价已批准：标准 5 / 专业 20 / 企业不限；超席加购由
   签发时把 seats 写大实现，不改档位） */
export const TIER_SEATS: Record<string, number> = {
  standard: 5, professional: 20, enterprise: 0,
};
export const TIER_LABELS: Record<string, string> = {
  trial: "试用版", standard: "标准版", professional: "专业版", enterprise: "企业版",
};
/* 无授权试用：全功能、5 坐席、7 天；到期后按标准版功能范围继续可用
   （不砖化客户系统），录入授权码即恢复对应档位。 */
export const TRIAL_SEATS = 5;
export const TRIAL_DAYS = 7;
/* 坐席名单硬上限与 agents 名单上限一致（500）；企业版不限时
   seatLimit 取此值作展示/兼容口径，坐席满判定另认 seatsUnlimited
   一律放行（v3.8.2：此前硬上限 50，企业版第 51 名坐席连离线
   名单都存不进去，与「不限坐席」售卖口径对不上）。 */
export const SEAT_HARD_CAP = 500;

export type LicenceTier = "standard" | "professional" | "enterprise";
export type LicencePayload = {
  v: 1;
  licenceId: string;
  customer: string;
  tier: LicenceTier;
  seats: number;
  domain: string;
  issuedAt: string;
  maintenanceUntil: string;
};

export type LicenceState = {
  /* trial 试用中 / trial_expired 试用到期 / active 授权有效 /
     maintenance_expired 维护到期（系统继续可用，停在线更新）/
     domain_mismatch 域名不符（授权不生效，按试用逻辑）/
     invalid 授权码无效（按试用逻辑） */
  status: "trial" | "trial_expired" | "active" | "maintenance_expired"
    | "domain_mismatch" | "invalid";
  tier: "trial" | LicenceTier;
  tierLabel: string;
  customer: string;
  licenceId: string;
  /* 有效坐席上限（enterprise 不限时为 SEAT_HARD_CAP，unlimited 标记展示） */
  seatLimit: number;
  seatsUnlimited: boolean;
  domain: string;
  issuedAt: string;
  maintenanceUntil: string;
  maintenanceActive: boolean;
  trialDaysLeft: number;
  /* 专业版功能是否可用（试用期全开；标准版/试用到期关闭） */
  proFeatures: boolean;
  message: string;
};

function b64urlDecode(s: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null;
  try { return Buffer.from(s, "base64url"); } catch { return null; }
}

export function parseLicenceCode(
  code: string,
): { ok: true; payload: LicencePayload } | { ok: false; message: string } {
  const trimmed = (code ?? "").trim().replace(/\s+/g, "");
  const parts = trimmed.split(".");
  if (parts.length !== 3 || parts[0] !== LICENCE_PREFIX) {
    return { ok: false, message: "授权码格式不正确，请粘贴完整的授权码" };
  }
  const payloadBuf = b64urlDecode(parts[1] ?? "");
  const sigBuf = b64urlDecode(parts[2] ?? "");
  if (!payloadBuf || !sigBuf || sigBuf.length !== 64) {
    return { ok: false, message: "授权码已损坏，请重新粘贴或联系销售方重新签发" };
  }
  let payload: LicencePayload;
  try { payload = JSON.parse(payloadBuf.toString("utf8")) as LicencePayload; }
  catch { return { ok: false, message: "授权码已损坏，请重新粘贴或联系销售方重新签发" }; }
  const validShape = payload && payload.v === 1
    && typeof payload.licenceId === "string" && payload.licenceId.length >= 4
    && typeof payload.customer === "string" && payload.customer.trim().length >= 1
    && (payload.tier === "standard" || payload.tier === "professional"
      || payload.tier === "enterprise")
    && Number.isInteger(payload.seats) && payload.seats >= 0 && payload.seats <= 1000
    && typeof payload.domain === "string"
    && typeof payload.issuedAt === "string"
    && typeof payload.maintenanceUntil === "string"
    && !Number.isNaN(Date.parse(payload.maintenanceUntil));
  if (!validShape) {
    return { ok: false, message: "授权码内容不完整，请联系销售方重新签发" };
  }
  let verified = false;
  try {
    verified = cryptoVerify(
      null, payloadBuf, createPublicKey(LICENCE_PUBLIC_KEY_PEM), sigBuf,
    );
  } catch { verified = false; }
  if (!verified) {
    return { ok: false, message: "授权码签名校验失败，该授权码无效或已被篡改" };
  }
  return { ok: true, payload };
}

/* 域名匹配：精确主机名，或 *.example.com 通配子域名（不含裸域本身）。
   本机/内网主机（localhost、127.*、192.168.*、10.*、172.16-31.*、*.local）
   视为试用环境，跳过域名校验，方便客户先在本机验货再绑正式域名。 */
/* v3.2.0：授权域名全角/尾点写法与半角主机名同一身份——客户从
   中文文档复制 ｋｅｆｕ．ｅｘａｍｐｌｅ．ｃｏｍ 或浏览器带 FQDN
   尾点访问时，此前域名不符误判授权未生效。只折全角 ASCII 并去
   单个尾点，www 与裸域仍是不同主机、不合并。 */
function foldDomain(v: string): string {
  /* v3.2.1：复制域名常带零宽/BOM/NBSP，与半角主机名同一身份。 */
  return v.replace(/[\u00AD\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, "")
    .replace(/[\uFF01-\uFF5E]/g,
      (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/[\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/g, " ")
    .trim().toLowerCase().replace(/\.$/, "");
}
export function isLocalHost(host: string): boolean {
  const h = foldDomain(host).replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "::1" || h.endsWith(".local")
    || /^127\./.test(h) || /^192\.168\./.test(h) || /^10\./.test(h)
    || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || !h.includes(".");
}
export function domainMatches(licenceDomain: string, host: string): boolean {
  const want = foldDomain(licenceDomain);
  if (!want) return true;
  const h = foldDomain(host ?? "").replace(/:\d+$/, "");
  if (!h || isLocalHost(h)) return true;
  if (want.startsWith("*.")) {
    const suffix = want.slice(1); // ".example.com"
    return h.endsWith(suffix) && h.length > suffix.length;
  }
  return h === want;
}

/* 由已存授权码 + 试用起始时间 + 当前请求域名，推导当前授权状态。
   每次读取都重新验签推导，改数据库里的档位/坐席字段不生效。 */
export function deriveLicenceState(opts: {
  licenceCode: string;
  trialStartedAt: string;
  host?: string;
  now?: Date;
}): LicenceState {
  const now = opts.now ?? new Date();
  const trialStart = Date.parse(opts.trialStartedAt || "");
  const trialEnd = Number.isNaN(trialStart)
    ? now.getTime() + TRIAL_DAYS * 86400000
    : trialStart + TRIAL_DAYS * 86400000;
  const trialDaysLeft = Math.max(0, Math.ceil((trialEnd - now.getTime()) / 86400000));
  const trialActive = now.getTime() < trialEnd;

  const trialState = (
    status: LicenceState["status"], message: string,
  ): LicenceState => ({
    status,
    tier: "trial",
    tierLabel: TIER_LABELS.trial ?? "试用版",
    customer: "",
    licenceId: "",
    seatLimit: TRIAL_SEATS,
    seatsUnlimited: false,
    domain: "",
    issuedAt: "",
    maintenanceUntil: "",
    maintenanceActive: false,
    trialDaysLeft,
    proFeatures: trialActive,
    message,
  });

  const code = (opts.licenceCode ?? "").trim();
  if (!code) {
    return trialActive
      ? trialState("trial", `试用中：全功能开放，${TRIAL_SEATS} 坐席，还剩 ${trialDaysLeft} 天。录入授权码后按购买档位生效。`)
      : trialState("trial_expired", "试用期已结束：当前按标准版功能范围运行（5 坐席），录入授权码后恢复对应档位与功能。");
  }
  const parsed = parseLicenceCode(code);
  if (!parsed.ok) {
    return trialState("invalid", `${parsed.message}。当前按试用模式运行，请在设置中重新录入有效授权码。`);
  }
  const p = parsed.payload;
  if (!domainMatches(p.domain, opts.host ?? "")) {
    return {
      ...trialState("domain_mismatch",
        `授权码绑定域名为 ${p.domain}，与当前访问域名不一致，授权未生效。换域名请联系销售方重新签发。`),
      customer: p.customer, licenceId: p.licenceId, domain: p.domain,
      issuedAt: p.issuedAt, maintenanceUntil: p.maintenanceUntil,
    };
  }
  const maintenanceActive = now.getTime() <= Date.parse(p.maintenanceUntil);
  /* v2.9.0：seats=0 只对企业版表示不限；标准/专业版误签 0 时按
     档位默认坐席生效，不白送不限坐席（签发工具已拦截，此为纵深）。 */
  const unlimited = p.seats === 0 && p.tier === "enterprise";
  const effectiveSeats = p.seats === 0 && !unlimited
    ? (TIER_SEATS[p.tier] ?? TRIAL_SEATS) : p.seats;
  return {
    status: maintenanceActive ? "active" : "maintenance_expired",
    tier: p.tier,
    tierLabel: TIER_LABELS[p.tier] ?? p.tier,
    customer: p.customer,
    licenceId: p.licenceId,
    seatLimit: unlimited ? SEAT_HARD_CAP : Math.min(effectiveSeats, SEAT_HARD_CAP),
    seatsUnlimited: unlimited,
    domain: p.domain,
    issuedAt: p.issuedAt,
    maintenanceUntil: p.maintenanceUntil,
    maintenanceActive,
    trialDaysLeft,
    proFeatures: p.tier !== "standard",
    message: maintenanceActive
      ? `${TIER_LABELS[p.tier]}授权有效，维护期至 ${p.maintenanceUntil.slice(0, 10)}。`
      : `维护期已于 ${p.maintenanceUntil.slice(0, 10)} 到期：系统继续可用，在线更新已停止，续费后恢复更新。`,
  };
}

/* 专业版功能清单（标准版/试用到期时服务端拦截、前端置灰） */
export const PRO_FEATURES = [
  "skillGroups", "calls", "funds", "triggers", "visitorMonitor", "aiQa",
  // v2.2.0：客户自定义字段与深度画像属 CRM 型高级能力，归专业版；
  // 标准版保留基础客户列表/会员等级/标签，存量字段值只读可见不扣数据。
  // 工作时间/排班与会话批量操作为基础运营能力，全档位可用。
  "customerFields",
  // v4.4.9：周期工单属自动化能力（同触发器），归专业版；
  // 标准版/试用到期存量计划保留不生成，升级后恢复。
  "recurringTickets",
] as const;
export type ProFeature = (typeof PRO_FEATURES)[number];
export const PRO_FEATURE_LABELS: Record<ProFeature, string> = {
  skillGroups: "技能组转接",
  calls: "语音/视频通话",
  funds: "红包转账与交易资金",
  triggers: "自动化触发器",
  visitorMonitor: "实时访客监控",
  aiQa: "AI 质检与洞察",
  customerFields: "客户自定义字段与深度画像",
  recurringTickets: "周期工单自动化",
};
/* 在线更新唯一门控口径（v3.8.5）：维护期内或试用中才可检查/下载/
   安装更新；维护到期、试用到期、授权无效/域名不符一律停止在线
   更新（系统继续可用）。手动检查、立即更新与定时检查共用本判定，
   禁止任一入口漏拦（此前定时检查不查授权，维护/试用到期后仍
   向更新服务查询、下载，开自动安装时凌晨还会自动装）。 */
export function licenceAllowsOnlineUpdate(state: LicenceState): boolean {
  return state.maintenanceActive || state.status === "trial";
}

export function assertProFeature(state: LicenceState, feature: ProFeature): void {
  if (!state.proFeatures) {
    throw new Error(
      `「${PRO_FEATURE_LABELS[feature]}」为专业版功能，当前${state.tierLabel}未包含，升级专业版后可用`,
    );
  }
}
