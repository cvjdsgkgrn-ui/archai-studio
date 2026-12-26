import { afterEach, describe, expect, it } from 'vitest';
import {
  ADMIN_TOKEN_HEADER,
  assertAdminAccess,
  isAdminAuthRequired,
  isLoopbackIp,
} from '../../packages/api/src/common/admin-guard.js';

describe('AdminGuard / assertAdminAccess', () => {
  const prevToken = process.env.ARCHAI_ADMIN_TOKEN;

  afterEach(() => {
    if (prevToken === undefined) delete process.env.ARCHAI_ADMIN_TOKEN;
    else process.env.ARCHAI_ADMIN_TOKEN = prevToken;
  });

  it('未配置 ARCHAI_ADMIN_TOKEN 时仅放行本机回环地址，拒绝非回环来源', () => {
    delete process.env.ARCHAI_ADMIN_TOKEN;
    expect(isAdminAuthRequired()).toBe(false);
    expect(isLoopbackIp('127.0.0.1')).toBe(true);
    expect(isLoopbackIp('::1')).toBe(true);
    expect(isLoopbackIp('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackIp('192.168.1.25')).toBe(false);

    expect(() => assertAdminAccess({ ip: '127.0.0.1', headers: {} })).not.toThrow();
    expect(() => assertAdminAccess({ ip: '::1', headers: {} })).not.toThrow();
    expect(() => assertAdminAccess({ ip: '192.168.1.25', headers: {} })).toThrow(/ARCHAI_ADMIN_TOKEN/);
  });

  it('配置 ARCHAI_ADMIN_TOKEN 后：缺令牌 401，错令牌 403，正确令牌放行', () => {
    process.env.ARCHAI_ADMIN_TOKEN = 'secret-admin-token-42';
    expect(isAdminAuthRequired()).toBe(true);

    try {
      assertAdminAccess({ ip: '127.0.0.1', headers: {} });
      expect.unreachable('应抛出 401');
    } catch (err) {
      expect((err as { statusCode?: number }).statusCode).toBe(401);
    }

    try {
      assertAdminAccess({
        ip: '127.0.0.1',
        headers: { [ADMIN_TOKEN_HEADER]: 'wrong-token' },
      });
      expect.unreachable('应抛出 403');
    } catch (err) {
      expect((err as { statusCode?: number }).statusCode).toBe(403);
    }

    expect(() =>
      assertAdminAccess({
        ip: '192.168.1.88',
        headers: { [ADMIN_TOKEN_HEADER]: 'secret-admin-token-42' },
      }),
    ).not.toThrow();

    expect(() =>
      assertAdminAccess({
        ip: '10.0.0.5',
        headers: { authorization: 'Bearer secret-admin-token-42' },
      }),
    ).not.toThrow();
  });
});
