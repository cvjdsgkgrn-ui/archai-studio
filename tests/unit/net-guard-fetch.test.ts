import { describe, expect, it } from 'vitest';
import { assertPublicUrl, isBlockedIp, safeFetch } from '../../packages/api/src/common/net-guard.js';

describe('SSRF 守卫 · 实际拦截行为', () => {
  it('回环地址在 URL 层面就被拒（不发任何请求）', async () => {
    for (const url of [
      'http://127.0.0.1:4399/api/v1/health',
      'http://localhost/',
      'http://[::1]/',
      'http://192.168.1.1/',
      'http://169.254.169.254/latest/meta-data/',
    ]) {
      await expect(assertPublicUrl(url), url).rejects.toThrow(/不允许访问/);
    }
  });

  it('非 http(s) 协议被拒', async () => {
    for (const url of ['file:///etc/passwd', 'ftp://x.com/a', 'gopher://x.com/']) {
      await expect(assertPublicUrl(url), url).rejects.toThrow(/只支持 http/);
    }
  });

  it('带账号密码的链接被拒（可能被用来做欺骗性重定向）', async () => {
    await expect(assertPublicUrl('https://user:pass@example.com/')).rejects.toThrow(/不能包含账号密码/);
  });

  it('.local / .internal 域名被拒', async () => {
    for (const url of ['http://printer.local/', 'http://svc.internal/', 'http://x.localhost/']) {
      await expect(assertPublicUrl(url), url).rejects.toThrow(/不允许访问本机或内网/);
    }
  });

  it('格式错误的 URL 被拒', async () => {
    await expect(assertPublicUrl('not a url')).rejects.toThrow(/URL 格式无效/);
    await expect(assertPublicUrl('')).rejects.toThrow();
  });

  it('safeFetch 对回环地址直接抛错，不发出请求', async () => {
    await expect(safeFetch('http://127.0.0.1:1/')).rejects.toThrow(/不允许访问/);
  });

  it('IPv6 映射与 NAT64 形式的内网地址被拒', () => {
    expect(isBlockedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedIp('::ffff:192.168.0.1')).toBe(true);
    expect(isBlockedIp('64:ff9b::10.0.0.1')).toBe(true);
  });
});
