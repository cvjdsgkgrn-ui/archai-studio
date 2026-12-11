import { describe, expect, it } from 'vitest';
import { ApiError, ERROR_CODES, toEnvelope } from '../../packages/api/src/common/error-envelope.js';

// 契约：每个对外 code 都必须有明确的 HTTP 状态，且只能落在 400/404/409/500。
// 这里用一张显式期望表锁住映射——新增 code 不登记，本文件先红。

const ALLOWED_STATUSES = [400, 404, 409, 500];

const EXPECTED_STATUS: Record<string, number> = {
  [ERROR_CODES.invalid_input]: 400,
  [ERROR_CODES.not_found]: 404,
  [ERROR_CODES.conflict]: 409,
  [ERROR_CODES.internal]: 500,
};

const codes = Object.values(ERROR_CODES);

describe('ERROR_CODES · 每个 code 都有 HTTP 状态', () => {
  it('期望表覆盖且仅覆盖 ERROR_CODES 的全部 code', () => {
    expect(Object.keys(EXPECTED_STATUS).sort()).toEqual([...codes].sort());
  });

  it('每个 code 的 ApiError 状态与期望一致，且属于 400/404/409/500', () => {
    for (const code of codes) {
      const err = new ApiError(code, `错误：${code}`);
      expect(err.status, `code=${code}`).toBe(EXPECTED_STATUS[code]);
      expect(ALLOWED_STATUSES, `code=${code}`).toContain(err.status);
    }
  });

  it('未登记的 code 走 400 兜底，不会误报成服务端故障', () => {
    expect(new ApiError('unregistered_code', '未知错误').status).toBe(400);
  });
});

describe('toEnvelope · 每个 code 的信封结构完整', () => {
  it('都返回 { error: { code, message } }，code 不被降级，且可 JSON 序列化', () => {
    for (const code of codes) {
      const message = `错误：${code}`;
      const envelope = toEnvelope(new ApiError(code, message));

      expect(envelope, `code=${code}`).toEqual({ error: { code, message } });
      expect(Object.keys(envelope), `code=${code}`).toEqual(['error']);
      expect(Object.keys(envelope.error).sort(), `code=${code}`).toEqual(['code', 'message']);
      expect(typeof envelope.error.message, `code=${code}`).toBe('string');
      expect(envelope.error.message.length, `code=${code}`).toBeGreaterThan(0);
      expect(JSON.parse(JSON.stringify(envelope)), `code=${code}`).toEqual(envelope);
    }
  });
});
