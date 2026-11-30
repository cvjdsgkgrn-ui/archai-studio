// 本机服务的访问边界。
//
// 服务默认只监听 127.0.0.1，但「只监听回环」不等于「只有本机能用」：
// 1. DNS 重绑定：攻击者域名先解析到自己的 IP，再改解析到 127.0.0.1。
//    浏览器认为是同源，于是把响应原样交给攻击页面的脚本 —— 用户的项目全被读走。
//    堵的办法是校验 Host 头：真浏览器访问本机时 Host 只会是回环名或本机 IP。
// 2. 跨站写入：别的页面直接 fetch 本机端口，Host 是对的但 Origin 不对。
//    对非 GET 请求校验 Origin，只放行同源与本机无 Origin 的场景（curl / 桌面壳）。
import { config } from '../config.mjs';

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const LOOPBACK_RE = /^(?:127\.(?:\d{1,3}\.){2}\d{1,3}|::1|0\.0\.0\.0)$/;

// 允许的 host 名（不含端口）。监听 0.0.0.0 时用户可以自己指定额外名字。
function allowedHosts() {
  const set = new Set(LOOPBACK_NAMES);
  // ARCHAI_ALLOWED_HOSTS=nas.local,192.168.1.20
  for (const item of String(process.env.ARCHAI_ALLOWED_HOSTS || '').split(',')) {
    const host = item.trim().toLowerCase();
    if (host) set.add(host);
  }
  const boundHost = String(config.host || '').toLowerCase();
  if (boundHost && !boundHost.includes(':')) set.add(boundHost);
  return set;
}

export function hostnameOf(value) {
  const text = String(value || '').trim().toLowerCase();
  if (!text) return '';
  try {
    // IPv6 字面量带方括号时 URL 才能正确解析
    return new URL('http://' + text).hostname.toLowerCase();
  } catch {
    return text;
  }
}

/**
 * 请求是不是来自本机可信前端。
 * 返回 null 表示放行，返回字符串表示拒绝原因（直接作为错误消息）。
 */
export function rejectReason(req) {
  const allowed = allowedHosts();
  const host = hostnameOf(req.headers.host);
  // 没有 Host 头（HTTP/1.0 或裸 socket）只能是本机脚本，放行：没有浏览器参与就没有重绑定。
  if (host && !allowed.has(host) && !LOOPBACK_RE.test(host)) {
    return `不接受来自 ${host} 的访问。这个服务只给本机用，请用 http://127.0.0.1:${config.port} 打开。`;
  }
  // 非 GET 才查 Origin：GET 不带 Origin 是常态，且读响应需要 CORS 放行，跨站读不到数据。
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
  const origin = req.headers.origin;
  if (!origin) return null; // curl、桌面壳、老浏览器
  let originHost;
  try {
    originHost = hostnameOf(new URL(String(origin)).host);
  } catch {
    return '请求来源无效。';
  }
  if (!allowed.has(originHost) && !LOOPBACK_RE.test(originHost)) {
    return '跨站写入被拒绝：这个接口只接受本机页面的请求。';
  }
  return null;
}
