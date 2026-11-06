// 网络访问边界：只允许公网 http(s)，阻断回环/内网/链路本地地址与超限响应。
// 目的：抓案例网页时不被诱导访问本机服务或内网资源（SSRF）。
import { lookup } from 'node:dns/promises';
import net from 'node:net';

const BLOCKED_V4 = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

function v4ToInt(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

// 把 IPv6 展开成 8 组 16 位整数。fe80::/10 这类前缀不能用字符串前缀判断：
// fe80 只是这个网段的第一个 /16，febf 同样是链路本地地址。
function v6Groups(ip) {
  let text = String(ip).toLowerCase();
  let tail = [];
  const v4 = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  if (v4) {
    const value = v4ToInt(v4[1]);
    if (value === null) return null;
    tail = [(value >>> 16) & 0xffff, value & 0xffff];
    // 去掉内嵌 IPv4 后面那个冒号，但 '::a.b.c.d' 里的 '::' 要留着
    const head = text.slice(0, v4.index);
    text = head.endsWith('::') ? head : head.replace(/:$/, '');
  }
  const [left = '', right] = text.split('::');
  const head = left ? left.split(':') : [];
  const rest = right ? right.split(':') : [];
  const fill = 8 - head.length - rest.length - tail.length;
  if (fill < 0) return null;
  const groups = [...head, ...Array(fill).fill('0'), ...rest, ...tail];
  if (groups.length !== 8) return null;
  const nums = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    nums.push(Number.parseInt(group, 16));
  }
  return nums;
}

function v4OfGroups(hi, lo) {
  return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
}

export function isBlockedIp(ip) {
  const kind = net.isIP(ip);
  if (kind === 4) {
    const value = v4ToInt(ip);
    if (value === null) return true;
    return BLOCKED_V4.some(([base, bits]) => {
      const baseValue = v4ToInt(base);
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      return (value & mask) === (baseValue & mask);
    });
  }
  if (kind === 6) {
    const nums = v6Groups(ip);
    if (!nums) return true; // 解析不了就按不安全处理
    if (nums.every((n) => n === 0)) return true; // ::
    if (nums.slice(0, 7).every((n) => n === 0) && nums[7] === 1) return true; // ::1
    if ((nums[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 链路本地
    if ((nums[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 唯一本地
    if ((nums[0] & 0xff00) === 0xff00) return true; // ff00::/8 组播
    if (nums[0] === 0x2001 && nums[1] === 0x0db8) return true; // 2001:db8::/32 文档地址
    if (nums[0] === 0x0100 && nums.slice(1, 4).every((n) => n === 0)) return true; // 100::/64 丢弃段
    // ::ffff:a.b.c.d（映射）与 ::a.b.c.d（兼容形式）：把后缀取出来按 IPv4 判，
    // 否则 ::ffff:127.0.0.1 会被当成普通 IPv6 地址放行。
    const embedded = nums.slice(0, 5).every((n) => n === 0) && (nums[5] === 0xffff || nums[5] === 0);
    if (embedded) return isBlockedIp(v4OfGroups(nums[6], nums[7]));
    // NAT64：64:ff9b::/96 会把后缀当 IPv4 转发出去
    if (nums[0] === 0x0064 && nums[1] === 0xff9b && nums.slice(2, 6).every((n) => n === 0)) {
      return isBlockedIp(v4OfGroups(nums[6], nums[7]));
    }
    return false;
  }
  return true;
}

export async function assertPublicUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('URL 格式无效');
  }
  if (!/^https?:$/.test(url.protocol)) throw new Error('只支持 http / https 链接');
  if (url.username || url.password) throw new Error('链接不能包含账号密码');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) throw new Error('链接缺少域名');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('不允许访问本机或内网域名');
  }
  const literal = net.isIP(host);
  if (literal) {
    if (isBlockedIp(host)) throw new Error('不允许访问本机或内网地址');
    return url;
  }
  let records;
  try {
    records = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error('域名解析失败');
  }
  if (!records.length) throw new Error('域名解析失败');
  if (records.some((r) => isBlockedIp(r.address))) {
    throw new Error('该域名解析到内网地址，已阻止');
  }
  return url;
}

// 带限流读取响应体，防止超大页面/图片占满内存。
// signal 同时约束读流过程：只给 fetch 设超时的话，正文阶段可以一直被吊着。
export async function readLimited(response, maxBytes, signal) {
  const length = Number(response.headers.get('content-length') || 0);
  if (length && length > maxBytes) {
    throw new Error(`响应体超过 ${(maxBytes / 1024 / 1024).toFixed(1)} MB 上限`);
  }
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  let finished = false;
  let onAbort = null;
  const aborted = new Promise((_, reject) => {
    if (!signal) return; // 不接 signal 时这个 Promise 永远不会 settle
    onAbort = () => { if (!finished) reject(new Error('请求超时')); };
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    while (true) {
      const { done, value } = await Promise.race([reader.read(), aborted]);
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        try { await reader.cancel(); } catch { /* ignore */ }
        throw new Error(`响应体超过 ${(maxBytes / 1024 / 1024).toFixed(1)} MB 上限`);
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  } finally {
    finished = true;
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}

export async function safeFetch(rawUrl, {
  timeoutMs = 12000,
  maxBytes = 6 * 1024 * 1024,
  accept = '*/*',
  redirects = 3,
  headers = {},
} = {}) {
  let url = await assertPublicUrl(rawUrl);
  for (let i = 0; i <= redirects; i += 1) {
    const controller = new AbortController();
    // 计时器要盖住整个「请求 + 读正文」过程，不能拿到响应头就清掉：
    // 否则对方以极慢速度吐字节，连接可以一直挂着。
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response;
      try {
        response = await fetch(url, {
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'ArchAI-Studio/1.0 (+local research tool)',
            Accept: accept,
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
            ...headers,
          },
        });
      } catch (err) {
        if (controller.signal.aborted) throw new Error('请求超时');
        throw new Error(`请求失败：${err.message}`);
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) throw new Error(`重定向缺少目标（${response.status}）`);
        if (i === redirects) throw new Error('重定向次数过多');
        // 不读就跳转的话，把这个响应体关掉，免得连接一直占着
        try { await response.body?.cancel(); } catch { /* ignore */ }
        url = await assertPublicUrl(new URL(location, url).href);
        continue;
      }

      const buffer = await readLimited(response, maxBytes, controller.signal);
      return {
        ok: response.ok,
        status: response.status,
        headers: response.headers,
        url: url.href,
        buffer,
        text: buffer.toString('utf8'),
      };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('重定向次数过多');
}
