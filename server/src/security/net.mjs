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
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fe80') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('::ffff:')) return isBlockedIp(lower.slice(7));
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
async function readLimited(response, maxBytes) {
  const length = Number(response.headers.get('content-length') || 0);
  if (length && length > maxBytes) {
    throw new Error(`响应体超过 ${(maxBytes / 1024 / 1024).toFixed(1)} MB 上限`);
  }
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      try { await reader.cancel(); } catch { /* ignore */ }
      throw new Error(`响应体超过 ${(maxBytes / 1024 / 1024).toFixed(1)} MB 上限`);
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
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
    const timer = setTimeout(() => controller.abort(), timeoutMs);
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
      if (err.name === 'AbortError') throw new Error('请求超时');
      throw new Error(`请求失败：${err.message}`);
    } finally {
      clearTimeout(timer);
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new Error(`重定向缺少目标（${response.status}）`);
      if (i === redirects) throw new Error('重定向次数过多');
      url = await assertPublicUrl(new URL(location, url).href);
      continue;
    }

    const buffer = await readLimited(response, maxBytes);
    return {
      ok: response.ok,
      status: response.status,
      headers: response.headers,
      url: url.href,
      buffer,
      text: buffer.toString('utf8'),
    };
  }
  throw new Error('重定向次数过多');
}
