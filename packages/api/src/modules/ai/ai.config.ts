// AI 配置解析：三种出口（离线 / 自填 OpenAI 兼容 / 账号额度）。
//
// 这一层只做「决定用哪个地址、哪个模型、哪把钥匙」，不发请求 ——
// 所以它可以被完整单测，不需要网络。
import type { SettingsService } from '../settings/settings.service.js';

export type AiProvider = 'mock' | 'openai' | 'account';

export interface ResolvedAiConfig {
  provider: AiProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  temperature: number;
  timeoutMs: number;
  maxTokens: number;
  viaGateway: boolean;
  viaAccount: boolean;
}

export interface AiStatus {
  provider: AiProvider;
  model: string;
  hasKey: boolean;
  viaGateway: boolean;
  viaAccount: boolean;
  ready: boolean;
  /** 未就绪时给用户一句能照做的话，而不是只说 ready:false。 */
  hint: string;
}

type Json = Record<string, unknown>;

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function num(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function normalizeBaseUrl(raw: string): string {
  return raw
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/models$/i, '');
}

export function resolveAiConfig(settings: SettingsService): ResolvedAiConfig {
  const all = settings.all();
  const ai = (all.ai ?? {}) as Json;
  const gateway = (all.gateway ?? {}) as Json;
  const account = (all.account ?? {}) as Json;

  const raw = str(ai.provider, 'mock');
  const provider: AiProvider = raw === 'openai' ? 'openai' : raw === 'account' ? 'account' : 'mock';
  const useGateway = Boolean(gateway.useGatewayKey);

  if (provider === 'account') {
    // baseUrl 固定用配置里的官方地址，忽略 ai.baseUrl：
    // 用户改了地址就等于绕开计费，这一项不该由前端决定。
    return {
      provider,
      baseUrl: normalizeBaseUrl(str(account.baseUrl, 'https://api.archaistudio.cn/v1')),
      // ai.model 默认值是 openai 的 gpt-4o-mini，账号模式下那个模型不存在。
      // 只有用户显式改成别的名字才用它，否则按网关的默认模型走。
      model: ai.model && ai.model !== 'gpt-4o-mini' ? String(ai.model) : 'deepseek-flash',
      apiKey: settings.accountToken(),
      temperature: Number(ai.temperature ?? 0.7),
      timeoutMs: num(ai.timeoutMs, 30000),
      maxTokens: num(ai.maxTokens, 1200),
      viaGateway: false,
      viaAccount: true,
    };
  }

  const baseUrl = normalizeBaseUrl(
    useGateway
      ? str(gateway.baseUrl, 'http://127.0.0.1:8326/v1')
      : str(ai.baseUrl, 'https://api.openai.com/v1'),
  );
  const model = (useGateway ? str(gateway.model) || str(ai.model) : str(ai.model)) || 'gpt-4o-mini';

  return {
    provider,
    baseUrl,
    model,
    apiKey: useGateway ? settings.gatewayKey() : settings.apiKey(),
    temperature: Number(ai.temperature ?? 0.7),
    timeoutMs: num(ai.timeoutMs, 30000),
    maxTokens: num(ai.maxTokens, 1200),
    viaGateway: useGateway,
    viaAccount: false,
  };
}

export function aiStatus(settings: SettingsService): AiStatus {
  const cfg = resolveAiConfig(settings);
  const hasKey = Boolean(cfg.apiKey);
  const ready = cfg.provider === 'mock' || hasKey;
  return {
    provider: cfg.provider,
    model: cfg.provider === 'mock' ? 'offline-mock' : cfg.model,
    hasKey,
    viaGateway: cfg.viaGateway,
    viaAccount: cfg.viaAccount,
    ready,
    hint:
      cfg.provider === 'mock'
        ? '当前是离线模式：所有 AI 功能走本地规则或示例，不产生真实模型输出'
        : hasKey
          ? ''
          : cfg.viaAccount
            ? '账号令牌为空，请到「设置 → 账号」输入激活码'
            : 'API Key 为空，请到「设置 → AI」填写或改用离线模式',
  };
}
