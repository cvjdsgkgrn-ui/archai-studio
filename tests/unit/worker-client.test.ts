import { describe, expect, it, vi } from 'vitest';
import { isAllowedWorkerUrl, workerRequest } from '../../packages/api/src/common/worker-client.js';

describe('worker-client (#42 窄客户端安全边界)', () => {
  it('只放行 10.10.0.0/24、192.168.0.0/16 与 127.0.0.1', () => {
    expect(isAllowedWorkerUrl('http://10.10.0.2:8765').ok).toBe(true);
    expect(isAllowedWorkerUrl('http://192.168.31.89:8765').ok).toBe(true);
    expect(isAllowedWorkerUrl('http://127.0.0.1:8765').ok).toBe(true);

    expect(isAllowedWorkerUrl('http://8.8.8.8:8765').ok).toBe(false);
    expect(isAllowedWorkerUrl('http://10.0.0.5:8765').ok).toBe(false);
    expect(isAllowedWorkerUrl('https://evil.example.com:8765').ok).toBe(false);
    expect(isAllowedWorkerUrl('http://127.0.0.2:8765').ok).toBe(false);
    expect(isAllowedWorkerUrl('file:///etc/passwd').ok).toBe(false);
    expect(isAllowedWorkerUrl('http://user:pass@127.0.0.1:8765').ok).toBe(false);
  });

  it('缺少 Bearer token 时直接拒绝，不发起请求', async () => {
    const fetchMock = vi.fn();
    const res = await workerRequest(
      { url: 'http://192.168.31.89:8765', token: '' },
      '/health',
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(res.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('带令牌且命中私网白名单时发送 redirect:error + Authorization Bearer', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, mode: 'headless' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const res = await workerRequest<{ ok: boolean; mode: string }>(
      { url: 'http://192.168.31.89:8765/', token: 'secret-tok' },
      '/health',
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.data.mode).toBe('headless');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://192.168.31.89:8765/health',
      expect.objectContaining({
        redirect: 'error',
        headers: expect.objectContaining({ Authorization: 'Bearer secret-tok' }),
      }),
    );
  });
});
