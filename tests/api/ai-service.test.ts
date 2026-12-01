import { describe, expect, it, beforeEach } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SettingsService } from '../../packages/api/src/modules/settings/settings.service.js';
import { AiService, extractJson, type ChatTransport } from '../../packages/api/src/modules/ai/ai.service.js';
import { aiStatus, resolveAiConfig } from '../../packages/api/src/modules/ai/ai.config.js';
import { createConfig, resolvePaths } from '../../packages/api/src/config.js';

function freshSettings(): SettingsService {
  const dir = mkdtempSync(path.join(tmpdir(), 'archai-ai-'));
  const config = createConfig(dir);
  const paths = { ...resolvePaths(config), settings: path.join(dir, 'settings.json') };
  return new SettingsService(paths);
}

/** 记录请求并返回预设响应的假传输层。 */
function fakeTransport(reply: { ok: boolean; status: number; text: string }): ChatTransport & { calls: { url: string; body: string; headers: Record<string, string> }[] } {
  const calls: { url: string; body: string; headers: Record<string, string> }[] = [];
  return {
    calls,
    async post(url, init) {
      calls.push({ url, body: init.body, headers: init.headers });
      return reply;
    },
  };
}

describe('AI 配置解析', () => {
  let settings: SettingsService;

  beforeEach(() => {
    settings = freshSettings();
  });

  it('默认是离线模式，status 带可照做的 hint', () => {
    const status = aiStatus(settings);
    expect(status.provider).toBe('mock');
    expect(status.model).toBe('offline-mock');
    expect(status.ready).toBe(true);
    expect(status.hint).toContain('离线模式');
  });

  it('openai 模式无 key 时 ready=false，hint 指向设置页', () => {
    settings.update({ ai: { provider: 'openai' } });
    const status = aiStatus(settings);
    expect(status.provider).toBe('openai');
    expect(status.hasKey).toBe(false);
    expect(status.ready).toBe(false);
    expect(status.hint).toContain('API Key');
  });

  it('有 key 时 ready=true，hint 为空', () => {
    settings.update({ ai: { provider: 'openai', apiKey: 'sk-test-123456' } });
    const status = aiStatus(settings);
    expect(status.hasKey).toBe(true);
    expect(status.ready).toBe(true);
    expect(status.hint).toBe('');
  });

  it('账号模式：忽略 ai.baseUrl，固定用配置里的官方地址', () => {
    settings.update({
      ai: { provider: 'account', baseUrl: 'https://evil.example.com/v1' },
      account: { baseUrl: 'https://api.archaistudio.cn/v1', token: 'tok-1' },
    });
    const cfg = resolveAiConfig(settings);
    // 改地址就等于绕开计费 —— 这一项不该由前端决定
    expect(cfg.baseUrl).toBe('https://api.archaistudio.cn/v1');
    expect(cfg.viaAccount).toBe(true);
    expect(cfg.apiKey).toBe('tok-1');
  });

  it('账号模式：ai.model 仍为 gpt-4o-mini 时改用网关默认模型', () => {
    settings.update({ ai: { provider: 'account' }, account: { token: 't' } });
    expect(resolveAiConfig(settings).model).toBe('deepseek-flash');
    settings.update({ ai: { provider: 'account', model: 'my-model' } });
    expect(resolveAiConfig(settings).model).toBe('my-model');
  });

  it('网关模式：用 gateway.baseUrl 与 gatewayKey', () => {
    settings.update({ ai: { provider: 'openai' }, gateway: { useGatewayKey: true, baseUrl: 'http://127.0.0.1:9999/v1', model: 'gw-model' } });
    const cfg = resolveAiConfig(settings);
    expect(cfg.baseUrl).toBe('http://127.0.0.1:9999/v1');
    expect(cfg.model).toBe('gw-model');
    expect(cfg.viaGateway).toBe(true);
  });

  it('baseUrl 末尾斜杠被清掉（否则会拼出 //chat/completions）', () => {
    settings.update({ ai: { provider: 'openai', baseUrl: 'https://x.com/v1///' } });
    expect(resolveAiConfig(settings).baseUrl).toBe('https://x.com/v1');
  });
});

describe('AI 服务行为', () => {
  it('离线模式 json 请求返回 null，不编造结构化输出', async () => {
    const settings = freshSettings();
    const ai = new AiService(settings);
    expect(await ai.generate({ prompt: 'x', json: true })).toBeNull();
    // 非 json 请求给明确标注的示例
    const text = await ai.generate({ prompt: 'x', task: 'memo' });
    expect(text).toContain('离线示例');
    expect(text).toContain('未连接真实模型');
  });

  it('离线模式的 agent 任务明确说不操作工具', async () => {
    const settings = freshSettings();
    const ai = new AiService(settings);
    const text = await ai.generate({ prompt: '排一下分区', task: 'agent' });
    expect(text).toContain('离线模式不能操作工具');
  });

  it('请求体带 system / temperature / max_tokens，URL 正确', async () => {
    const settings = freshSettings();
    settings.update({ ai: { provider: 'openai', apiKey: 'sk-abc123456', temperature: 0.3, maxTokens: 500 } });
    const transport = fakeTransport({ ok: true, status: 200, text: JSON.stringify({ choices: [{ message: { content: '答复' } }] }) });
    const ai = new AiService(settings, transport);
    const out = await ai.generate({ prompt: '你好', system: '你是助手' });
    expect(out).toBe('答复');
    expect(transport.calls).toHaveLength(1);
    expect(transport.calls[0]!.url).toBe('https://api.openai.com/v1/chat/completions');
    const body = JSON.parse(transport.calls[0]!.body) as {
      model: string;
      temperature: number;
      max_tokens: number;
      messages: { role: string; content: string }[];
    };
    expect(body.temperature).toBe(0.3);
    expect(body.max_tokens).toBe(500);
    expect(body.messages[0]).toEqual({ role: 'system', content: '你是助手' });
    expect(body.messages[1]).toEqual({ role: 'user', content: '你好' });
  });

  it('Authorization 头带 key', async () => {
    const settings = freshSettings();
    settings.update({ ai: { provider: 'openai', apiKey: 'sk-secret-999' } });
    const transport = fakeTransport({ ok: true, status: 200, text: '{"choices":[{"message":{"content":"ok"}}]}' });
    const ai = new AiService(settings, transport);
    await ai.generate({ prompt: 'x' });
    expect(transport.calls[0]!.headers.Authorization).toBe('Bearer sk-secret-999');
  });

  it('401 → 提示重新输入激活码', async () => {
    const settings = freshSettings();
    settings.update({ ai: { provider: 'account' }, account: { token: 'bad' } });
    const transport = fakeTransport({ ok: false, status: 401, text: '{"error":{"message":"invalid token"}}' });
    const ai = new AiService(settings, transport);
    await expect(ai.generate({ prompt: 'x' })).rejects.toThrow('账号令牌无效或已失效');
  });

  it('402 → 透传网关文案，不再套前缀', async () => {
    const settings = freshSettings();
    settings.update({ ai: { provider: 'account' }, account: { token: 't' } });
    const transport = fakeTransport({ ok: false, status: 402, text: '{"error":{"message":"额度不足，剩余 0"}}' });
    const ai = new AiService(settings, transport);
    await expect(ai.generate({ prompt: 'x' })).rejects.toThrow('额度不足，剩余 0');
  });

  it('429 daily_cap → 提示明天再试或升级', async () => {
    const settings = freshSettings();
    settings.update({ ai: { provider: 'account' }, account: { token: 't' } });
    const transport = fakeTransport({ ok: false, status: 429, text: '{"error":{"message":"cap","code":"daily_cap"}}' });
    const ai = new AiService(settings, transport);
    await expect(ai.generate({ prompt: 'x' })).rejects.toThrow('今日额度已用完');
  });

  it('429 concurrency_limit → 提示等上一个完成', async () => {
    const settings = freshSettings();
    settings.update({ ai: { provider: 'account' }, account: { token: 't' } });
    const transport = fakeTransport({ ok: false, status: 429, text: '{"error":{"message":"busy","code":"concurrency_limit"}}' });
    const ai = new AiService(settings, transport);
    await expect(ai.generate({ prompt: 'x' })).rejects.toThrow('同时进行的请求太多');
  });

  it('错误详情里的 key 被脱敏（有的网关会回显）', async () => {
    const settings = freshSettings();
    settings.update({ ai: { provider: 'openai', apiKey: 'sk-leak-abcdef123456' } });
    const transport = fakeTransport({
      ok: false,
      status: 500,
      text: JSON.stringify({ error: { message: 'bad key sk-leak-abcdef123456 in request' } }),
    });
    const ai = new AiService(settings, transport);
    await expect(ai.generate({ prompt: 'x' })).rejects.toThrow(/(?!.*sk-leak-abcdef123456).*/);
    try {
      await ai.generate({ prompt: 'x' });
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).not.toContain('sk-leak-abcdef123456');
      expect(msg).toContain('***');
    }
  });

  it('空内容 → 502，不返回空串', async () => {
    const settings = freshSettings();
    settings.update({ ai: { provider: 'openai', apiKey: 'sk-x123456' } });
    const transport = fakeTransport({ ok: true, status: 200, text: '{"choices":[{"message":{"content":""}}]}' });
    const ai = new AiService(settings, transport);
    await expect(ai.generate({ prompt: 'x' })).rejects.toThrow('AI 未返回内容');
  });

  /** 把「模型回的文本」包成 OpenAI 兼容响应体。 */
  const wrap = (content: string): string => JSON.stringify({ choices: [{ message: { content } }] });

  it('json 请求：能从围栏里解析出对象', async () => {
    const settings = freshSettings();
    settings.update({ ai: { provider: 'openai', apiKey: 'sk-x123456' } });
    const transport = fakeTransport({
      ok: true,
      status: 200,
      text: wrap('这里是结果：\n\n\u0060\u0060\u0060json\n{"shape":"大体块"}\n\u0060\u0060\u0060'),
    });
    const ai = new AiService(settings, transport);
    const out = await ai.generateJson({ prompt: 'x' });
    expect(out).toEqual({ shape: '大体块' });
  });

  it('json 请求解析失败返回 null，让上层退回规则路径', async () => {
    const settings = freshSettings();
    settings.update({ ai: { provider: 'openai', apiKey: 'sk-x123456' } });
    const transport = fakeTransport({
      ok: true,
      status: 200,
      text: JSON.stringify({ choices: [{ message: { content: '完全不是 JSON' } }] }),
    });
    const ai = new AiService(settings, transport);
    expect(await ai.generateJson({ prompt: 'x' })).toBeNull();
  });
});

describe('extractJson', () => {
  it('裸 JSON', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
  });
  it('围栏 JSON', () => {
    expect(extractJson('前言\n\u0060\u0060\u0060json\n{"a":2}\n\u0060\u0060\u0060\n后语')).toEqual({ a: 2 });
  });
  it('前后带话的 JSON', () => {
    expect(extractJson('结果是 {"a":3} 就这样')).toEqual({ a: 3 });
  });
  it('数组', () => {
    expect(extractJson('[1,2,3]')).toEqual([1, 2, 3]);
  });
  it('非 JSON 返回 null', () => {
    expect(extractJson('没有 json')).toBeNull();
    expect(extractJson('')).toBeNull();
  });
});