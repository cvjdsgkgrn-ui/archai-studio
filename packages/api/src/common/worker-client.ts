// Windows 建模 Worker 专用窄客户端（#42）。
//
// 安全边界（与 net-guard.ts 的 safeFetch 彻底分离，绝不放宽公网抓取的 SSRF 防护）：
//   1. 仅允许显式私网/本机 IPv4 字面量：10.10.0.0/24（WireGuard）、192.168.0.0/16（LAN）、127.0.0.1（本机自测）。
//      拒绝一切域名、公网 IP、IPv6、非 http/https 协议。
//   2. 强制要求非空 Bearer 令牌。
//   3. redirect: 'error' 禁止跟随任何重定向，防止私网跳公网或 SSRF。
//   4. 强制 AbortSignal 硬超时。
export interface WorkerClientConfig {
  url: string;
  token: string;
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 60_000;

function parseIpv4(host: string): [number, number, number, number] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] as [
    number,
    number,
    number,
    number,
  ];
  if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return parts;
}

/** 判断目标 URL 是否落在允许的 Worker 私网白名单内。 */
export function isAllowedWorkerUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Worker URL 格式不合法' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Worker URL 仅允许 http:// 或 https://' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Worker URL 不允许嵌入凭据' };
  }
  const octets = parseIpv4(parsed.hostname);
  if (!octets) {
    return { ok: false, error: `Worker 仅允许 IPv4 私网字面量（10.10.0.0/24、192.168.0.0/16、127.0.0.1），拒绝：${parsed.hostname}` };
  }
  const [a, b, c] = octets;
  const isWg = a === 10 && b === 10 && c === 0;
  const isLan = a === 192 && b === 168;
  const isLoopback = a === 127 && b === 0 && c === 0 && octets[3] === 1;
  if (!isWg && !isLan && !isLoopback) {
    return { ok: false, error: `Worker 地址不在允许网段内（仅允许 10.10.0.0/24、192.168.0.0/16、127.0.0.1）：${parsed.hostname}` };
  }
  return { ok: true, url: parsed };
}

export async function workerRequest<T = Record<string, unknown>>(
  config: WorkerClientConfig,
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; fetchImpl?: typeof fetch } = {},
): Promise<{ ok: true; status: number; data: T } | { ok: false; status?: number; error: string }> {
  const checked = isAllowedWorkerUrl(config.url);
  if (!checked.ok) return { ok: false, error: checked.error };

  const token = String(config.token ?? '').trim();
  if (!token) {
    return { ok: false, error: '未配置 Worker 访问令牌（Authorization Bearer 必填）' };
  }

  const base = checked.url.origin + checked.url.pathname.replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const targetUrl = `${base}${cleanPath}`;
  const timeoutMs = Math.min(300_000, Math.max(2000, Number(config.timeoutMs) || DEFAULT_TIMEOUT_MS));
  const fetcher = options.fetchImpl ?? fetch;

  try {
    const res = await fetcher(targetUrl, {
      method: options.method ?? 'GET',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text.slice(0, 500) };
    }

    if (!res.ok) {
      const errMsg =
        parsed && typeof parsed === 'object' && typeof (parsed as { error?: unknown }).error === 'string'
          ? (parsed as { error: string }).error
          : `Worker HTTP ${res.status}`;
      return { ok: false, status: res.status, error: errMsg };
    }
    return { ok: true, status: res.status, data: parsed as T };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `连接 Windows Worker 失败：${message}` };
  }
}
