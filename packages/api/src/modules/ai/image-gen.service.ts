// AI 建筑渲染生图服务：支持 OpenAI 兼容生图（/images/edits 图生图 + /images/generations 文生图）
// 与 Google Gemini 原生生图（:generateContent + responseModalities: ['IMAGE', 'TEXT']）。
// 密钥仅在服务端读取并用于上游请求头，错误文案一律脱敏，绝不回显给前端。
import { Inject, Injectable } from '@nestjs/common';
import { HttpError } from '../../common/http-error.js';
import { SETTINGS_DEFAULTS, type SettingsService } from '../settings/settings.service.js';
import { SETTINGS_SVC } from '../settings/settings.tokens.js';

export type ImageGenProvider = 'disabled' | 'openai' | 'gemini';

export interface ResolvedImageGenConfig {
  provider: ImageGenProvider;
  baseUrl: string;
  model: string;
  size: string;
  quality: string;
  useReferenceImage: boolean;
  reuseAiKey: boolean;
  timeoutMs: number;
  apiKey: string;
  hasOwnKey: boolean;
}

export interface ImageGenStatus {
  provider: ImageGenProvider;
  model: string;
  size: string;
  quality: string;
  useReferenceImage: boolean;
  reuseAiKey: boolean;
  hasKey: boolean;
  ready: boolean;
  hint: string;
}

export interface RenderImageInput {
  prompt: string;
  referenceImageBase64?: string;
  referenceMime?: string;
  size?: string;
  quality?: string;
}

export interface RenderImageResult {
  imageBase64: string;
  mime: string;
  model: string;
  provider: ImageGenProvider;
  usedReferenceImage: boolean;
  revisedPrompt?: string;
  fallbackNote?: string;
}

export type ImageGenFetch = typeof fetch;

type Json = Record<string, unknown>;

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function redact(text: string, apiKey: string): string {
  let out = String(text ?? '');
  if (apiKey) out = out.split(apiKey).join('***');
  return out
    .replace(/\bsk-[A-Za-z0-9_-]{6,}/g, 'sk-***')
    .replace(/\bAIza[A-Za-z0-9_-]{8,}/g, 'AIza***');
}

export function resolveImageGenConfig(settings: SettingsService): ResolvedImageGenConfig {
  const all = settings.all();
  const ig = (all.imageGen ?? SETTINGS_DEFAULTS.imageGen) as Json;
  const rawProvider = str(ig.provider, 'disabled');
  const provider: ImageGenProvider =
    rawProvider === 'openai' ? 'openai' : rawProvider === 'gemini' ? 'gemini' : 'disabled';
  const defaultBaseUrl =
    provider === 'gemini'
      ? 'https://generativelanguage.googleapis.com/v1beta'
      : 'https://api.openai.com/v1';
  const defaultModel = provider === 'gemini' ? 'gemini-2.5-flash-image' : 'gpt-image-1';
  const reuseAiKey = Boolean(ig.reuseAiKey);
  const ownKey = settings.imageGenApiKey();
  const apiKey = ownKey || (reuseAiKey ? settings.apiKey() : '');

  return {
    provider,
    baseUrl: str(ig.baseUrl, defaultBaseUrl).replace(/\/+$/, ''),
    model: str(ig.model, defaultModel),
    size: str(ig.size, '1536x1024'),
    quality: str(ig.quality, 'standard'),
    useReferenceImage: ig.useReferenceImage !== false,
    reuseAiKey,
    timeoutMs: Math.min(180000, Math.max(10000, Number(ig.timeoutMs) || 90000)),
    apiKey,
    hasOwnKey: Boolean(ownKey),
  };
}

export function imageGenStatus(settings: SettingsService): ImageGenStatus {
  const cfg = resolveImageGenConfig(settings);
  const hasKey = Boolean(cfg.apiKey);
  const ready = cfg.provider !== 'disabled' && hasKey;
  let hint = '';
  if (cfg.provider === 'disabled') {
    hint = '生图 API 尚未启用，请前往「设置 → AI 与模型 → 生图 API」开启并配置接口';
  } else if (!hasKey) {
    hint = '尚未配置生图 API Key，请在「设置 → AI 与模型 → 生图 API」填写密钥或勾选复用上方 AI Key';
  }
  return {
    provider: cfg.provider,
    model: cfg.model,
    size: cfg.size,
    quality: cfg.quality,
    useReferenceImage: cfg.useReferenceImage,
    reuseAiKey: cfg.reuseAiKey,
    hasKey,
    ready,
    hint,
  };
}

function stripDataUrlPrefix(raw?: string): { base64: string; mime?: string } {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { base64: '' };
  const match = trimmed.match(/^data:([^;]+);base64,([\s\S]+)$/);
  if (match) return { mime: match[1], base64: match[2]!.trim() };
  return { base64: trimmed };
}

@Injectable()
export class ImageGenService {
  constructor(
    @Inject(SETTINGS_SVC) private readonly settings: SettingsService,
    private readonly fetchImpl: ImageGenFetch = fetch,
  ) {}

  status(): ImageGenStatus {
    return imageGenStatus(this.settings);
  }

  async renderImage(input: RenderImageInput): Promise<RenderImageResult> {
    const prompt = String(input.prompt ?? '').trim();
    if (!prompt) throw new HttpError(400, '渲染提示词不能为空');

    const cfg = resolveImageGenConfig(this.settings);
    if (cfg.provider === 'disabled') {
      throw new HttpError(
        400,
        '生图 API 尚未启用，请前往「设置 → AI 与模型 → 生图 API」选择接口并保存',
      );
    }
    if (!cfg.apiKey) {
      throw new HttpError(
        400,
        '生图 API Key 为空，请前往「设置 → AI 与模型 → 生图 API」填写密钥或勾选复用上方 AI Key',
      );
    }

    const size = str(input.size, cfg.size);
    const quality = str(input.quality, cfg.quality);
    const parsedRef = stripDataUrlPrefix(input.referenceImageBase64);
    const refMime = input.referenceMime || parsedRef.mime || 'image/png';
    const refBase64 = cfg.useReferenceImage ? parsedRef.base64 : '';

    if (cfg.provider === 'gemini') {
      return this.renderViaGemini(cfg, prompt, refBase64, refMime);
    }
    return this.renderViaOpenAi(cfg, prompt, size, quality, refBase64, refMime);
  }

  private async renderViaOpenAi(
    cfg: ResolvedImageGenConfig,
    prompt: string,
    size: string,
    quality: string,
    refBase64: string,
    refMime: string,
  ): Promise<RenderImageResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
    try {
      let fallbackNote: string | undefined;
      let usedReferenceImage = false;
      let res: Response;

      if (refBase64) {
        const bytes = Buffer.from(refBase64, 'base64');
        const form = new FormData();
        form.append('image', new Blob([bytes], { type: refMime }), 'viewport.png');
        form.append('model', cfg.model);
        form.append('prompt', prompt);
        if (size) form.append('size', size);
        if (quality && !cfg.model.startsWith('dall-e-2')) form.append('quality', quality);

        res = await this.fetchImpl(`${cfg.baseUrl}/images/edits`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${cfg.apiKey}` },
          body: form,
          signal: controller.signal,
        });

        if (res.status === 404 || res.status === 405 || res.status === 501) {
          fallbackNote = '当前接口不支持图生图（/images/edits），已自动回退为文生图（/images/generations）';
          res = await this.postOpenAiGenerations(cfg, prompt, size, quality, controller.signal);
        } else {
          usedReferenceImage = true;
        }
      } else {
        res = await this.postOpenAiGenerations(cfg, prompt, size, quality, controller.signal);
      }

      const text = await res.text();
      let data: Json | null = null;
      try {
        data = JSON.parse(text) as Json;
      } catch {
        data = null;
      }
      if (!res.ok) {
        throw this.mapError(res.status, data, text, cfg.apiKey);
      }

      const items = Array.isArray(data?.data) ? (data.data as Json[]) : [];
      const first = items[0];
      if (!first) {
        throw new HttpError(502, '生图接口未返回图片数据（data 为空）');
      }

      const revisedPrompt = typeof first.revised_prompt === 'string' ? first.revised_prompt : undefined;
      if (typeof first.b64_json === 'string' && first.b64_json.trim()) {
        return {
          imageBase64: first.b64_json.trim(),
          mime: 'image/png',
          model: cfg.model,
          provider: cfg.provider,
          usedReferenceImage,
          revisedPrompt,
          fallbackNote,
        };
      }
      if (typeof first.url === 'string' && first.url.trim()) {
        const downloaded = await this.fetchImpl(first.url.trim(), { signal: controller.signal });
        if (!downloaded.ok) {
          throw new HttpError(502, `生图结果下载失败（HTTP ${downloaded.status}）`);
        }
        const buf = Buffer.from(await downloaded.arrayBuffer());
        const mime = downloaded.headers.get('content-type')?.split(';')[0]?.trim() || 'image/png';
        return {
          imageBase64: buf.toString('base64'),
          mime,
          model: cfg.model,
          provider: cfg.provider,
          usedReferenceImage,
          revisedPrompt,
          fallbackNote,
        };
      }

      throw new HttpError(502, '生图接口返回格式不包含 b64_json 或 url');
    } catch (err) {
      if (err instanceof HttpError) throw err;
      const e = err as Error;
      if (e.name === 'AbortError') {
        throw new HttpError(504, 'AI 生图超时，请在设置中调大超时时间后重试');
      }
      throw new HttpError(502, `AI 生图连接失败：${redact(e.message, cfg.apiKey)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  private async postOpenAiGenerations(
    cfg: ResolvedImageGenConfig,
    prompt: string,
    size: string,
    quality: string,
    signal: AbortSignal,
  ): Promise<Response> {
    const body: Json = {
      model: cfg.model,
      prompt,
      size,
      n: 1,
    };
    if (quality && !cfg.model.startsWith('dall-e-2')) body.quality = quality;
    if (!cfg.model.startsWith('gpt-image')) body.response_format = 'b64_json';

    return this.fetchImpl(`${cfg.baseUrl}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(body),
      signal,
    });
  }

  private async renderViaGemini(
    cfg: ResolvedImageGenConfig,
    prompt: string,
    refBase64: string,
    refMime: string,
  ): Promise<RenderImageResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
    try {
      const parts: Json[] = [{ text: prompt }];
      if (refBase64) {
        parts.push({
          inlineData: {
            mimeType: refMime,
            data: refBase64,
          },
        });
      }

      const url = `${cfg.baseUrl}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
      const res = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': cfg.apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseModalities: ['IMAGE', 'TEXT'],
          },
        }),
        signal: controller.signal,
      });

      const text = await res.text();
      let data: Json | null = null;
      try {
        data = JSON.parse(text) as Json;
      } catch {
        data = null;
      }
      if (!res.ok) {
        throw this.mapError(res.status, data, text, cfg.apiKey);
      }

      const candidates = Array.isArray(data?.candidates) ? (data.candidates as Json[]) : [];
      const content = (candidates[0]?.content ?? {}) as Json;
      const resParts = Array.isArray(content.parts) ? (content.parts as Json[]) : [];

      let imageBase64 = '';
      let mime = 'image/png';
      const texts: string[] = [];

      for (const part of resParts) {
        const inline = (part.inlineData ?? part.inline_data) as
          | { data?: string; mimeType?: string; mime_type?: string }
          | undefined;
        if (inline?.data && !imageBase64) {
          imageBase64 = inline.data.trim();
          mime = inline.mimeType || inline.mime_type || 'image/png';
        }
        if (typeof part.text === 'string' && part.text.trim()) {
          texts.push(part.text.trim());
        }
      }

      if (!imageBase64) {
        throw new HttpError(502, 'Gemini 接口未返回图像数据，请确认所选模型支持生图输出');
      }

      return {
        imageBase64,
        mime,
        model: cfg.model,
        provider: cfg.provider,
        usedReferenceImage: Boolean(refBase64),
        revisedPrompt: texts.length ? texts.join('\n') : undefined,
      };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      const e = err as Error;
      if (e.name === 'AbortError') {
        throw new HttpError(504, 'AI 生图超时，请在设置中调大超时时间后重试');
      }
      throw new HttpError(502, `Gemini 生图连接失败：${redact(e.message, cfg.apiKey)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  private mapError(
    status: number,
    data: Json | null,
    rawText: string,
    apiKey: string,
  ): HttpError {
    const errorObj = (data?.error ?? {}) as { message?: string };
    const detail = redact(errorObj.message || rawText.slice(0, 220) || `HTTP ${status}`, apiKey);
    if (status === 401 || status === 403) {
      return new HttpError(status, `生图 API 鉴权失败，请检查密钥：${detail}`);
    }
    if (status === 429) {
      return new HttpError(429, `生图 API 触发限流或额度不足：${detail}`);
    }
    return new HttpError(502, `生图 API 请求失败（${status}）：${detail}`);
  }
}
