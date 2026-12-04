import { describe, expect, it } from 'vitest';
import { ApiError, ERROR_CODES, toEnvelope } from '../../packages/api/src/common/error-envelope.js';

// 信封是对外契约：调用方只按 error.code 分支，绝不解析 message 文案。
// 这里锁两件事——ApiError 的字段原样带出；其余一切折成 internal 且不外泄细节。

describe('错误信封 · ApiError 的字段透出', () => {
  it('带 field 的 ApiError，envelope 里保留 field', () => {
    const envelope = toEnvelope(
      new ApiError(ERROR_CODES.invalid_input, '标题不能为空', { field: 'title' }),
    );
    expect(envelope.error).toEqual({
      code: 'invalid_input',
      message: '标题不能为空',
      field: 'title',
    });
  });

  it('没给 field 时不凭空造一个 field 键', () => {
    const envelope = toEnvelope(new ApiError(ERROR_CODES.not_found, '项目不存在'));
    expect(envelope.error).toEqual({ code: 'not_found', message: '项目不存在' });
    expect('field' in envelope.error).toBe(false);
  });
});

describe('错误信封 · 普通 Error 的降级', () => {
  it('只回 internal + 固定文案，不带原始 message', () => {
    const envelope = toEnvelope(new Error('SQLITE_ERROR: no such table: projects'));
    expect(envelope).toEqual({ error: { code: 'internal', message: 'Internal error' } });
    expect(envelope.error.code).toBe('internal');
    expect(envelope.error.message).toBe('Internal error');
  });

  it('键集合固定：没有 stack、没有 detail', () => {
    const boom = new Error('内部细节不该出现在响应里');
    const envelope = toEnvelope(boom);
    expect(Object.keys(envelope.error).sort()).toEqual(['code', 'message']);

    const json = JSON.stringify(envelope);
    expect(json).not.toContain('stack');
    expect(json).not.toContain('内部细节不该出现在响应里');
    // 堆栈里的文件路径同样不能漏出去
    expect(json).not.toContain('error-envelope.test.ts');
  });
});

describe('错误信封 · 非 Error 输入同样安全降级', () => {
  it('字符串不是 Error，走 internal 兜底', () => {
    expect(toEnvelope('boom')).toEqual({
      error: { code: 'internal', message: 'Internal error' },
    });
    expect(toEnvelope('')).toEqual({ error: { code: 'internal', message: 'Internal error' } });
  });

  it('undefined / null 也能安全降级', () => {
    expect(toEnvelope(undefined)).toEqual({
      error: { code: 'internal', message: 'Internal error' },
    });
    expect(toEnvelope(null)).toEqual({ error: { code: 'internal', message: 'Internal error' } });
  });

  it('长得像 ApiError 的普通对象不算 ApiError，不会漏出内部字段', () => {
    const fake = { code: 'invalid_input', message: '伪造文案', field: 'title', status: 400 };
    expect(toEnvelope(fake)).toEqual({ error: { code: 'internal', message: 'Internal error' } });
  });
});

describe('ApiError · 默认 status 映射', () => {
  it('invalid_input=400 / not_found=404 / internal=500', () => {
    expect(new ApiError(ERROR_CODES.invalid_input, '参数不合法').status).toBe(400);
    expect(new ApiError(ERROR_CODES.not_found, '项目不存在').status).toBe(404);
    expect(new ApiError(ERROR_CODES.internal, '服务端故障').status).toBe(500);
  });
});
