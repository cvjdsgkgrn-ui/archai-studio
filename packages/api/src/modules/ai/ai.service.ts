// AI 服务：OpenAI 兼容接口的唯一出口。
//
// 三条约定：
//   1. **密钥只在进程内使用**：logger 与任何响应都不得输出（错误详情要脱敏）
//   2. **离线模式不编造结构化输出**：json 请求返回 null，交给上层走规则兜底
//   3. **错误分类到可操作的粒度**：402/429/401 各有各的下一步，不是一句「请求失败」
import { Injectable, Inject } from '@nestjs/common';
import { SETTINGS_SVC } from '../settings/settings.tokens.js';
import type { SettingsService } from '../settings/settings.service.js';
import { aiStatus, resolveAiConfig, type AiStatus, type ResolvedAiConfig } from './ai.config.js';
import { HttpError } from '../../common/http-error.js';

export type AiTask = 'generate' | 'classify' | 'debate' | 'memo' | 'style' | 'agent' | 'test';

export interface GenerateInput {
  prompt: string;
  system?: string;
  task?: AiTask;
  json?: boolean;
}

/** 网络实现可替换：测试不必起网络，也不必消耗额度。 */
export interface ChatTransport {
  post(
    url: string,
    init: { headers: Record<string, string>; body: string; signal: AbortSignal },
  ): Promise<{ ok: boolean; status: number; text: string }>;
}

const offlineTransport: ChatTransport = {
  async post() {
    throw new HttpError(503, '离线模式不发网络请求');
  },
};

/** 从任意文本里捞出第一个完整的 JSON 对象/数组。模型常包围栏或加前言。 */
export function extractJson(text: string): unknown {
  const raw = String(text ?? '').trim();
  const candidates: string[] = [raw];
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) candidates.push(fenced[1].trim());
  const braced = raw.match(/\{[\s\S]*\}/);
  if (braced) candidates.push(braced[0]);
  const bracketed = raw.match(/\[[\s\S]*\]/);
  if (bracketed) candidates.push(bracketed[0]);
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      /* 试下一个候选 */
    }
  }
  return null;
}

/** 错误详情里可能出现 key 片段（有的网关会回显），一律抹掉。 */
function redact(text: string, apiKey: string): string {
  let out = String(text ?? '');
  if (apiKey) out = out.split(apiKey).join('***');
  return out.replace(/\bsk-[A-Za-z0-9_-]{6,}/g, 'sk-***');
}

@Injectable()
export class AiService {
  constructor(
    @Inject(SETTINGS_SVC) private readonly settings: SettingsService,
    private readonly transport: ChatTransport = offlineTransport,
  ) {}

  status(): AiStatus {
    return aiStatus(this.settings);
  }

  config(): ResolvedAiConfig {
    return resolveAiConfig(this.settings);
  }

  isOffline(): boolean {
    return resolveAiConfig(this.settings).provider === 'mock';
  }

  modelName(): string {
    const cfg = resolveAiConfig(this.settings);
    return cfg.provider === 'mock' ? 'offline-mock' : cfg.model;
  }

  async generate(input: GenerateInput): Promise<string | null> {
    const cfg = resolveAiConfig(this.settings);
    if (cfg.provider === 'mock') {
      // 结构化输出在离线模式下不编造：上层必须自己走规则/启发式兜底。
      if (input.json) return null;
      return this.mockReply(input.task ?? 'generate', input.prompt);
    }
    const text = await this.chat(cfg, input);
    if (!input.json) return text;
    const parsed = extractJson(text);
    if (parsed === null) throw new HttpError(502, 'AI 返回的不是有效 JSON');
    return typeof parsed === 'string' ? parsed : JSON.stringify(parsed);
  }

  /** 结构化请求：解析失败返回 null 而不是抛错，方便上层退回规则路径。 */
  async generateJson(input: Omit<GenerateInput, 'json'>): Promise<unknown> {
    const cfg = resolveAiConfig(this.settings);
    if (cfg.provider === 'mock') return null;
    const text = await this.chat(cfg, input);
    return extractJson(text);
  }

  /**
   * 视觉 OCR：把图片（data URL）发给 OpenAI 兼容多模态模型，忠实提取文字、房间清单与指标。
   * 离线模式下返回 null，由上层决定是否回退本地 tesseract 或提示用户。
   */
  async ocrImage(dataUrl: string, hint?: string): Promise<{ text: string; model: string } | null> {
    const cfg = resolveAiConfig(this.settings);
    if (cfg.provider === 'mock') return null;
    if (!cfg.apiKey) {
      throw new HttpError(
        502,
        cfg.viaAccount
          ? '账号令牌为空，请到「设置 → 账号」输入激活码'
          : '尚未配置 API Key，请到设置页填写，或改用本地 OCR / 粘贴文字',
      );
    }
    const prompt = [
      '请准确识别并提取这张图片中的全部文字内容，优先保留建筑设计任务书中的项目名称、功能房间名称、数量、面积数值（㎡）、容积率/建筑密度/限高/退线等规划指标和表格结构。',
      hint?.trim() ? `补充上下文：${hint.trim()}` : '',
      '要求：只输出识别出的纯文本（按原段落/条目换行），不要添加任何解释、前缀或编造未在图中出现的数据。',
    ]
      .filter(Boolean)
      .join('\n');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.max(cfg.timeoutMs, 30000));
    try {
      const res = await this.transport.post(`${cfg.baseUrl}/chat/completions`, {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model: cfg.model,
          temperature: 0.1,
          max_tokens: Math.max(cfg.maxTokens, 2048),
          messages: [
            {
              role: 'system',
              content: '你是精准的建筑设计文档 OCR 识别引擎，只忠实转录图片中的文字与数字。',
            },
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                { type: 'image_url', image_url: { url: dataUrl } },
              ],
            },
          ],
        }),
        signal: controller.signal,
      });

      let data: Record<string, unknown> | null = null;
      try {
        data = JSON.parse(res.text) as Record<string, unknown>;
      } catch {
        data = null;
      }
      if (!res.ok) throw this.mapError(res.status, data, res.text, cfg.apiKey);

      const choices = (data?.choices ?? []) as {
        message?: { content?: string; reasoning_content?: string };
      }[];
      const message = choices[0]?.message ?? {};
      const content = String(message.content ?? message.reasoning_content ?? '').trim();
      if (!content) throw new HttpError(502, '视觉模型未返回识别文字');
      return { text: content, model: cfg.model };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      const e = err as Error;
      if (e.name === 'AbortError') throw new HttpError(504, '图片 OCR 识别超时，请重试或调大超时时间');
      throw new HttpError(502, `图片 OCR 失败：${redact(e.message, cfg.apiKey)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  private async chat(cfg: ResolvedAiConfig, input: GenerateInput): Promise<string> {
    if (!cfg.apiKey) {
      throw new HttpError(502, cfg.viaAccount ? '账号令牌为空，请到「设置 → 账号」输入激活码' : '尚未配置 API Key，请到设置页填写，或改用离线模式');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
    try {
      const res = await this.transport.post(`${cfg.baseUrl}/chat/completions`, {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model: cfg.model,
          temperature: cfg.temperature,
          max_tokens: cfg.maxTokens,
          messages: [
            {
              role: 'system',
              content: input.system || '你是资深建筑设计师的助理：回答具体、可执行，不写空话。',
            },
            { role: 'user', content: input.prompt },
          ],
        }),
        signal: controller.signal,
      });

      let data: Record<string, unknown> | null = null;
      try {
        data = JSON.parse(res.text) as Record<string, unknown>;
      } catch {
        data = null;
      }
      if (!res.ok) throw this.mapError(res.status, data, res.text, cfg.apiKey);

      const choices = (data?.choices ?? []) as { message?: { content?: string; reasoning_content?: string } }[];
      const message = choices[0]?.message ?? {};
      const content = String(message.content ?? message.reasoning_content ?? '').trim();
      if (!content) throw new HttpError(502, 'AI 未返回内容');
      return content;
    } catch (err) {
      if (err instanceof HttpError) throw err;
      const e = err as Error;
      if (e.name === 'AbortError') throw new HttpError(504, 'AI 请求超时，可在设置里调大超时时间');
      throw new HttpError(502, `AI 连接失败：${redact(e.message, cfg.apiKey)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * 错误分类到「用户下一步能做什么」的粒度。
   * 一律透传网关给的人类可读文案，只在外面补一句动作提示。
   */
  private mapError(
    status: number,
    data: Record<string, unknown> | null,
    rawText: string,
    apiKey: string,
  ): HttpError {
    const errorObj = (data?.error ?? {}) as { message?: string; code?: string };
    const detail = redact(errorObj.message || rawText.slice(0, 200) || `HTTP ${status}`, apiKey);
    const code = String(errorObj.code ?? '');

    if (status === 402 || code === 'quota_exceeded') return new HttpError(402, detail);
    if (status === 429 && code === 'daily_cap') {
      return new HttpError(429, `今日额度已用完：${detail}。明天再试，或升级套餐。`);
    }
    if (status === 429 && code === 'concurrency_limit') {
      return new HttpError(429, '同时进行的请求太多，请等上一个完成后再点。');
    }
    if (status === 401) return new HttpError(401, '账号令牌无效或已失效，请到「设置 → 账号」重新输入激活码。');
    return new HttpError(502, `AI 请求失败（${status}）：${detail}`);
  }

  /** 离线桩：明确标注非真实模型输出，不伪装成答案。 */
  private mockReply(task: AiTask, prompt: string): string {
    const gist = String(prompt ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const head = '（离线示例，未连接真实模型）';
    switch (task) {
      case 'memo':
        return `${head} 已记录你的问题。建议先把结论压成一句话，再补三条支撑：场地条件、功能取舍、造价/规范风险。当前上下文：${gist}`;
      case 'debate':
        return `${head} 这一条论点需要结合基地与任务书的具体条件来支撑；先把可控变量（面积、退距、层数）列清楚，再判断该方向是否值得推进。`;
      case 'style':
        return `${head} 建议用一组对照模型验证体量与材料，先定主调，再决定是否引入第二种语言。`;
      case 'classify':
        return `${head} 分类需要真实模型或人工判断。`;
      case 'agent':
        return `${head} 离线模式不能操作工具。要真正生成产物体，请在「设置 → AI」配置 API Key 或切换账号模式。`;
      default:
        return `${head} ${gist}`;
    }
  }
}
