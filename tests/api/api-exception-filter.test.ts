import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpException, type ArgumentsHost } from '@nestjs/common';
import { ApiExceptionFilter } from '../../packages/api/src/common/api-exception.filter.js';
import { ApiError, ERROR_CODES } from '../../packages/api/src/common/error-envelope.js';

// 过滤器只做「异常 → 响应」的映射，这里直接喂异常、看 mock reply 收到的 status/body。
// 不起完整 Nest 应用：e2e 已覆盖真实链路，这里锁的是映射分支本身。

interface Captured {
  status?: number;
  body?: unknown;
}

/** 只实现 filter 用到的 status().send() 两段，status 返回自身以便链式调用。 */
function mockHost(captured: Captured): ArgumentsHost {
  const reply = {
    status(code: number) {
      captured.status = code;
      return reply;
    },
    send(body: unknown) {
      captured.body = body;
      return reply;
    },
  };
  return {
    switchToHttp: () => ({ getResponse: () => reply }),
  } as unknown as ArgumentsHost;
}

const filter = new ApiExceptionFilter();

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ApiExceptionFilter · 三类异常的响应映射', () => {
  it('ApiError(status 400, field=name) → 400，响应体保留 field', () => {
    const captured: Captured = {};
    filter.catch(
      new ApiError(ERROR_CODES.invalid_input, '名称不能为空', { status: 400, field: 'name' }),
      mockHost(captured),
    );

    expect(captured.status).toBe(400);
    expect(captured.body).toEqual({
      error: { code: 'invalid_input', message: '名称不能为空', field: 'name' },
    });
  });

  it('普通 Error → 500 固定文案，响应里没有原始 message 与堆栈', () => {
    const captured: Captured = {};
    const boom = new Error('SQLITE_ERROR: no such table: projects');
    // filter 会把原始异常写进日志，测试里静音，只断言响应。
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    filter.catch(boom, mockHost(captured));

    expect(captured.status).toBe(500);
    expect(captured.body).toEqual({ error: { code: 'internal', message: 'Internal error' } });

    const json = JSON.stringify(captured.body);
    expect(json).not.toContain('SQLITE_ERROR');
    expect(json).not.toContain('stack');
    expect(json).not.toContain('api-exception-filter.test.ts');
  });

  it('HttpException(404) → code 为 http_404', () => {
    const captured: Captured = {};
    filter.catch(new HttpException('项目不存在', 404), mockHost(captured));

    expect(captured.status).toBe(404);
    expect(captured.body).toEqual({ error: { code: 'http_404', message: '项目不存在' } });
  });
});
