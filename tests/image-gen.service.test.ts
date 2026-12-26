import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppPaths } from '../packages/api/src/config.js';
import { ImageGenService } from '../packages/api/src/modules/ai/image-gen.service.js';
import { SettingsService } from '../packages/api/src/modules/settings/settings.service.js';

function makeTempPaths(): { dir: string; paths: AppPaths } {
  const dir = mkdtempSync(path.join(tmpdir(), 'archai-img-gen-'));
  return {
    dir,
    paths: {
      dataDir: dir,
      db: path.join(dir, 'archai.sqlite'),
      uploads: path.join(dir, 'uploads'),
      cache: path.join(dir, 'cache'),
      settings: path.join(dir, 'settings.json'),
      secrets: path.join(dir, 'secrets.json'),
      backups: path.join(dir, 'backups'),
    },
  };
}

describe('ImageGenService & SettingsService.imageGen', () => {
  let tmpDir = '';
  let settings: SettingsService;

  beforeEach(() => {
    const made = makeTempPaths();
    tmpDir = made.dir;
    settings = new SettingsService(made.paths);
  });

  afterEach(() => {
    if (tmpDir) rmSync(tmpDir, { recursive: true, force: true });
  });

  it('将生图 API 密钥写入 secrets.json 且 publicView 不回显明文', () => {
    const view = settings.update({
      imageGen: {
        provider: 'openai',
        baseUrl: 'https://api.example.com/v1',
        model: 'gpt-image-1',
        size: '1536x1024',
        quality: 'high',
        useReferenceImage: true,
        reuseAiKey: false,
        apiKey: 'sk-image-secret-123456',
      },
    });

    const ig = view.imageGen as Record<string, unknown>;
    expect(ig.provider).toBe('openai');
    expect(ig.model).toBe('gpt-image-1');
    expect(ig.hasKey).toBe(true);
    expect(ig.apiKey).toBeUndefined();

    const rawSettings = readFileSync(settings.settingsFile(), 'utf8');
    expect(rawSettings).not.toContain('sk-image-secret-123456');
    expect(settings.imageGenApiKey()).toBe('sk-image-secret-123456');
  });

  it('OpenAI 协议在 /images/edits 返回 404 时自动回退到 /images/generations', async () => {
    settings.update({
      ai: { provider: 'openai', apiKey: 'sk-chat-reused-key' },
      imageGen: {
        provider: 'openai',
        baseUrl: 'https://proxy.example.com/v1',
        model: 'dall-e-3',
        useReferenceImage: true,
        reuseAiKey: true,
      },
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{ b64_json: 'iVBORw0KGgo=', revised_prompt: 'modern architecture render' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const svc = new ImageGenService(settings, fetchMock as unknown as typeof fetch);
    expect(svc.status().ready).toBe(true);

    const out = await svc.renderImage({
      prompt: '现代建筑黄金时刻渲染',
      referenceImageBase64: 'AAAA',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://proxy.example.com/v1/images/edits');
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      'https://proxy.example.com/v1/images/generations',
    );
    expect(out.imageBase64).toBe('iVBORw0KGgo=');
    expect(out.usedReferenceImage).toBe(false);
    expect(out.fallbackNote).toContain('回退');
  });

  it('Gemini 协议携带 3D 视口底图 inlineData 并解析返回图像', async () => {
    settings.update({
      imageGen: {
        provider: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        model: 'gemini-2.5-flash-image',
        useReferenceImage: true,
        apiKey: 'AIzaTestSecretKey999',
      },
    });

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: '已按建筑透视生成写实效果图' },
                  { inlineData: { mimeType: 'image/png', data: 'R0lGODlhAQAB' } },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const svc = new ImageGenService(settings, fetchMock as unknown as typeof fetch);
    const out = await svc.renderImage({
      prompt: '滨水文化馆蓝调黄昏效果图',
      referenceImageBase64: 'data:image/png;base64,BBBB',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/models/gemini-2.5-flash-image:generateContent');
    const parsedBody = JSON.parse(String(init.body)) as {
      contents: { parts: { inlineData?: { data: string } }[] }[];
    };
    expect(parsedBody.contents[0]?.parts[1]?.inlineData?.data).toBe('BBBB');
    expect(out.imageBase64).toBe('R0lGODlhAQAB');
    expect(out.usedReferenceImage).toBe(true);
    expect(out.revisedPrompt).toBe('已按建筑透视生成写实效果图');
  });
});
