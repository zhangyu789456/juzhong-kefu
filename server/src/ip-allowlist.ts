/* 客服登录 IP 白名单（v4.4.3）：管理员/客服登录与工作台
   使用只认白名单 IP（单个 IP 或 CIDR 网段，IPv4/IPv6），
   访客咨询不受影响。此前密码泄露或员工离职后在任何网络
   都能登录工作台看全部客户对话，只能靠改密码/停用账号，
   办公室固定出口 IP 的团队无法把登录面收窄到公司网络。
   本模块为保存校验（actions）与分发层拦截（runner）共用
   的唯一判定口径，禁止两处各写一份匹配逻辑漂移。 */

export interface ParsedIp {
  version: 4 | 6;
  value: bigint;
  bits: 32 | 128;
}

/* 解析单个 IP（不带网段）。IPv4 认四段十进制（拒绝前导零
   写法防八进制歧义）；IPv6 认 :: 压缩与内嵌 IPv4 尾段
   （::ffff:1.2.3.4），zone id（%eth0）不认。认不出回 null。 */
export function parseIp(raw: string): ParsedIp | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s.includes(":")) {
    if (s.includes("%")) return null;
    let rest = s;
    let v4Tail: bigint | null = null;
    if (rest.includes(".")) {
      const idx = rest.lastIndexOf(":");
      const v4 = parseIpv4(rest.slice(idx + 1));
      if (v4 === null) return null;
      v4Tail = v4;
      rest = rest.slice(0, idx + 1) + "0:0";
    }
    const halves = rest.split("::");
    if (halves.length > 2) return null;
    const parseGroups = (part: string): number[] | null => {
      if (!part) return [];
      const out: number[] = [];
      for (const g of part.split(":")) {
        if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
        out.push(parseInt(g, 16));
      }
      return out;
    };
    let groups: number[];
    if (halves.length === 2) {
      const left = parseGroups(halves[0] ?? "");
      const right = parseGroups(halves[1] ?? "");
      if (!left || !right) return null;
      const missing = 8 - left.length - right.length;
      if (missing < 1) return null;
      groups = [...left, ...Array(missing).fill(0), ...right];
    } else {
      const all = parseGroups(rest);
      if (!all || all.length !== 8) return null;
      groups = all;
    }
    let value = 0n;
    for (const g of groups) value = (value << 16n) | BigInt(g);
    if (v4Tail !== null) value = (value & ~0xffffffffn) | v4Tail;
    /* IPv4 映射地址 ::ffff:a.b.c.d 按 IPv4 判定：反代/双栈
       监听下同一来源可能以映射形式出现，白名单填 IPv4
       须能命中，不让管理员填两份。 */
    if ((value >> 32n) === 0xffffn) {
      return { version: 4, value: value & 0xffffffffn, bits: 32 };
    }
    return { version: 6, value, bits: 128 };
  }
  const v4 = parseIpv4(s);
  return v4 === null ? null : { version: 4, value: v4, bits: 32 };
}

function parseIpv4(s: string): bigint | null {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const p of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    value = (value << 8n) | BigInt(n);
  }
  return value;
}

export interface AllowlistEntry {
  /* 规范写法（落库展示用）：单 IP 原样小写，CIDR 为
     网络地址/前缀长（主机位清零后的规范网段） */
  text: string;
  version: 4 | 6;
  network: bigint;
  prefix: number;
  bits: 32 | 128;
}

function formatIpv4(value: bigint): string {
  return [24n, 16n, 8n, 0n].map((sh) => String((value >> sh) & 0xffn)).join(".");
}

function formatIpv6(value: bigint): string {
  const groups: number[] = [];
  for (let i = 7; i >= 0; i--) {
    groups.push(Number((value >> BigInt(i * 16)) & 0xffffn));
  }
  /* 最长连续零段（>=2）压缩为 ::，与常见写法一致 */
  let bestStart = -1, bestLen = 0, curStart = -1, curLen = 0;
  groups.forEach((g, i) => {
    if (g === 0) {
      if (curStart < 0) { curStart = i; curLen = 1; } else curLen++;
      if (curLen > bestLen) { bestStart = curStart; bestLen = curLen; }
    } else { curStart = -1; curLen = 0; }
  });
  const hex = groups.map((g) => g.toString(16));
  if (bestLen < 2) return hex.join(":");
  const left = hex.slice(0, bestStart).join(":");
  const right = hex.slice(bestStart + bestLen).join(":");
  return `${left}::${right}`;
}

export function formatIp(ip: ParsedIp): string {
  return ip.version === 4 ? formatIpv4(ip.value) : formatIpv6(ip.value);
}

/* 解析一条白名单（单 IP 或 CIDR）。全放行网段 0.0.0.0/0、
   ::/0 拒绝——开了等于没开，保存时明示而不是假装受限。 */
export function parseAllowlistEntry(raw: string): AllowlistEntry | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  const slash = s.indexOf("/");
  if (slash < 0) {
    const ip = parseIp(s);
    if (!ip) return null;
    return { text: formatIp(ip), version: ip.version,
      network: ip.value, prefix: ip.bits, bits: ip.bits };
  }
  if (s.indexOf("/", slash + 1) >= 0) return null;
  const ip = parseIp(s.slice(0, slash));
  const prefixText = s.slice(slash + 1);
  if (!ip || !/^(0|[1-9]\d{0,2})$/.test(prefixText)) return null;
  const prefix = Number(prefixText);
  if (prefix > ip.bits) return null;
  if (prefix === 0) return null;
  const hostBits = BigInt(ip.bits - prefix);
  const network = (ip.value >> hostBits) << hostBits;
  const netIp: ParsedIp = { version: ip.version, value: network, bits: ip.bits };
  return { text: `${formatIp(netIp)}/${prefix}`, version: ip.version,
    network, prefix, bits: ip.bits };
}

/* 校验+规范化整份白名单：认不出的条目点名拒绝（整包不
   保存），规范写法去重，上限 50 条。返回规范文本数组。 */
export function normalizeStaffIpAllowlist(
  entries: readonly string[],
): { list: string[] } | { error: string } {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const raw of entries) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const parsed = parseAllowlistEntry(trimmed);
    if (!parsed) {
      return { error: `客服登录 IP 白名单「${trimmed.slice(0, 64)}」不是有效的 IP 或 CIDR 网段（全放行网段 0.0.0.0/0、::/0 不接受，开了等于没开），请改成如 203.0.113.8 或 203.0.113.0/24 后再保存` };
    }
    if (seen.has(parsed.text)) continue;
    seen.add(parsed.text);
    list.push(parsed.text);
  }
  if (list.length > 50) {
    return { error: `客服登录 IP 白名单最多 50 条，当前 ${list.length} 条，请合并网段后再保存` };
  }
  return { list };
}

export function ipMatchesAllowlist(ipText: string, list: readonly string[]): boolean {
  const ip = parseIp(ipText);
  if (!ip) return false;
  for (const raw of list) {
    const entry = parseAllowlistEntry(raw);
    if (!entry || entry.version !== ip.version) continue;
    const hostBits = BigInt(entry.bits - entry.prefix);
    if ((ip.value >> hostBits) === (entry.network >> hostBits)) return true;
  }
  return false;
}
