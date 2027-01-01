// 设置与密钥分离存储：
// - settings.json 只放非敏感配置，随时可给前端看；
// - secrets.json 只放 API Key，权限 0600，任何接口都不回显。
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AppPaths } from '../../config.js';
import { HttpError, badRequest } from '../../common/http-error.js';
import { workerRequest } from '../../common/worker-client.js';
import { DEFAULT_BACKCHECK_THRESHOLDS, clampBackcheckThresholds } from '@archai/core';

export const SETTINGS_DEFAULTS = {
  ai: {
    provider: 'mock' as 'mock' | 'openai' | 'account',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    temperature: 0.7,
    timeoutMs: 30000,
    maxTokens: 1200,
  },
  gateway: {
    baseUrl: 'http://127.0.0.1:8326/v1',
    useGatewayKey: false,
    model: '',
  },
  // 账号模式：用登录/激活码换来的额度调网关服务。
  account: {
    baseUrl: 'https://api.archaistudio.cn/v1',
    token: '',
    plan: '',
    activatedAt: '',
    mode: 'guest' as 'guest' | 'gateway',
    email: '',
    displayName: '本地建筑师',
    machineId: '',
  },
  ui: {
    theme: 'light',
    density: 'comfortable',
    showGrid: true,
  },
  style: {
    enabledDims: [] as string[],
  },
  map: {
    customTileUrl: '',
  },
  imageGen: {
    provider: 'disabled' as 'disabled' | 'openai' | 'gemini',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-image-1',
    size: '1536x1024',
    quality: 'standard',
    useReferenceImage: true,
    reuseAiKey: false,
    timeoutMs: 90000,
  },
  // 六项判据回校容差（#47）：非法值由 clampBackcheckThresholds 夹紧，不原样落盘。
  backcheck: { ...DEFAULT_BACKCHECK_THRESHOLDS },
  // Windows 外部建模 Worker 连接配置（#42）：token 单独进 secrets.json，绝不回显。
  worker: {
    enabled: false,
    url: 'http://192.168.31.89:8765',
    timeoutMs: 60000,
  },
};

type Json = Record<string, unknown>;

function isPlainObject(value: unknown): value is Json {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readJson(file: string, fallback: Json): Json {
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Json;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, data: unknown, mode: number): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode });
  try {
    chmodSync(file, mode);
  } catch {
    /* chmod 失败不影响功能，权限按 umask 走 */
  }
}

function merge(base: Json, patch: Json): Json {
  const out: Json = { ...base };
  for (const [key, value] of Object.entries(patch || {})) {
    if (isPlainObject(value) && isPlainObject(base[key])) out[key] = merge(base[key] as Json, value);
    else if (value !== undefined) out[key] = value;
  }
  return out;
}

/**
 * 旧版把网关开关放在 ai.freeGateway 里，新版提到顶层 gateway。
 * 不认这个旧结构的话，升级后本机免费网关会被静默关掉，
 * AI 直接掉回离线示例，用户还以为是自己没配好。
 */
function migrateLegacy(stored: Json): Json {
  if (!isPlainObject(stored)) return {};
  const next: Json = { ...stored };
  const ai = stored.ai as Json | undefined;
  const legacy = ai?.freeGateway as Json | undefined;
  if (isPlainObject(legacy) && !isPlainObject(stored.gateway)) {
    next.gateway = {
      baseUrl: legacy.baseUrl || SETTINGS_DEFAULTS.gateway.baseUrl,
      useGatewayKey: Boolean(legacy.useGatewayKey),
      model: legacy.model || '',
    };
  }
  if (isPlainObject(ai)) {
    // apiKey 和 freeGateway 都不该留在设置文件里：前者是密钥，后者已被 gateway 取代。
    const { freeGateway: _fg, apiKey: _ak, ...rest } = ai;
    next.ai = rest;
  }
  return next;
}

export class SettingsService {
  private cache: Json | null = null;

  constructor(private readonly paths: AppPaths) {}

  private load(): Json {
    if (this.cache) return this.cache;
    const stored = readJson(this.paths.settings, {});
    const migrated = migrateLegacy(stored);

    // 旧版允许把明文 Key 写在 settings.json 里。搬到 secrets.json，
    // 同时把设置文件里的那份删掉，否则 /api/v1/settings 会把它原样吐出去。
    const storedAi = stored.ai as Json | undefined;
    const legacyKey = typeof storedAi?.apiKey === 'string' ? (storedAi.apiKey as string).trim() : '';
    if (legacyKey) {
      const secrets = readJson(this.paths.secrets, {});
      if (!secrets.apiKey) writeJson(this.paths.secrets, { ...secrets, apiKey: legacyKey }, 0o600);
      writeJson(this.paths.settings, migrated, 0o600);
    }

    this.cache = merge(structuredClone(SETTINGS_DEFAULTS) as unknown as Json, migrated);
    return this.cache;
  }

  all(): Json {
    return structuredClone(this.load());
  }

  /** 内部使用：真实密钥，绝不返回给前端。 */
  apiKey(): string {
    if (process.env.ARCHAI_AI_KEY) return process.env.ARCHAI_AI_KEY.trim();
    const secrets = readJson(this.paths.secrets, {});
    return typeof secrets.apiKey === 'string' ? secrets.apiKey.trim() : '';
  }

  /** 内部使用：生图 API 独立密钥，绝不返回给前端。 */
  imageGenApiKey(): string {
    if (process.env.ARCHAI_IMAGE_KEY) return process.env.ARCHAI_IMAGE_KEY.trim();
    const secrets = readJson(this.paths.secrets, {});
    return typeof secrets.imageGenApiKey === 'string' ? secrets.imageGenApiKey.trim() : '';
  }

  /** 账号模式的令牌：环境变量优先（便于测试），其次 secrets.json。 */
  accountToken(): string {
    if (process.env.ARCHAI_ACCOUNT_TOKEN) return process.env.ARCHAI_ACCOUNT_TOKEN.trim();
    const secrets = readJson(this.paths.secrets, {});
    return typeof secrets.accountToken === 'string' ? secrets.accountToken.trim() : '';
  }

  /** Windows 建模 Worker 令牌：环境变量优先，其次 secrets.json（0600），绝不回显。 */
  workerToken(): string {
    if (process.env.ARCHAI_WORKER_TOKEN) return process.env.ARCHAI_WORKER_TOKEN.trim();
    const secrets = readJson(this.paths.secrets, {});
    return typeof secrets.workerToken === 'string' ? secrets.workerToken.trim() : '';
  }

  /** 本机稳定标识（用于激活码绑定），首次读取时生成并写入 settings.json。 */
  machineId(): string {
    const cur = this.load();
    const account = (cur.account ?? {}) as Json;
    const existing = typeof account.machineId === 'string' ? account.machineId.trim() : '';
    if (existing) return existing;
    const generated = `archai-${randomUUID()}`;
    this.update({ account: { machineId: generated } });
    return generated;
  }

  gatewayKey(): string {
    const env = String(process.env.DSH_OPENAI_GATEWAY_API_KEY || '').trim();
    if (env) return env;
    const file = path.join(process.env.HOME || '', '.dsh', 'openai-gateway', 'api-key');
    try {
      return readFileSync(file, 'utf8').trim();
    } catch {
      return '';
    }
  }

  /** 设置更新只接受白名单字段；apiKey 单独处理。 */
  update(patch: Json): Json {
    const current = this.load();
    const allowed: Json = {};
    // 字符串字段不能原样落盘：传个 [] 或 {} 会写进 settings.json，
    // 之后 AI 请求体里的 model 变成数组，接口一直 400，而设置页看起来一切正常。
    const asString = (value: unknown, fallback: unknown, max = 400): string =>
      typeof value === 'string' ? value.trim().slice(0, max) : String(fallback ?? '');

    const curAi = current.ai as Json;
    const curGw = current.gateway as Json;
    const curAcc = current.account as Json;
    const curUi = current.ui as Json;

    if (isPlainObject(patch.ai)) {
      const ai = patch.ai;
      const next: Json = {};
      for (const key of ['provider', 'baseUrl', 'model', 'temperature', 'timeoutMs', 'maxTokens']) {
        if (ai[key] !== undefined) next[key] = ai[key];
      }
      if (next.provider && !['mock', 'openai', 'account'].includes(String(next.provider))) {
        next.provider = curAi.provider;
      }
      if (next.baseUrl !== undefined) next.baseUrl = asString(next.baseUrl, curAi.baseUrl) || curAi.baseUrl;
      if (next.model !== undefined) next.model = asString(next.model, curAi.model, 120);
      if (next.temperature !== undefined) {
        next.temperature = Math.min(2, Math.max(0, Number(next.temperature) || 0));
      }
      if (next.timeoutMs !== undefined) {
        next.timeoutMs = Math.min(120000, Math.max(3000, Number(next.timeoutMs) || 30000));
      }
      if (next.maxTokens !== undefined) {
        next.maxTokens = Math.min(8000, Math.max(128, Number(next.maxTokens) || 1200));
      }
      allowed.ai = next;
    }
    if (isPlainObject(patch.gateway)) {
      const gw = patch.gateway;
      const next: Json = {};
      for (const key of ['baseUrl', 'useGatewayKey', 'model']) {
        if (gw[key] !== undefined) next[key] = gw[key];
      }
      if (next.useGatewayKey !== undefined) next.useGatewayKey = Boolean(next.useGatewayKey);
      if (next.baseUrl !== undefined) next.baseUrl = asString(next.baseUrl, curGw.baseUrl) || curGw.baseUrl;
      if (next.model !== undefined) next.model = asString(next.model, curGw.model, 120);
      allowed.gateway = next;
    }
    if (isPlainObject(patch.account)) {
      const acc = patch.account;
      const next: Json = {};
      if (acc.baseUrl !== undefined) {
        next.baseUrl = asString(acc.baseUrl, curAcc.baseUrl) || curAcc.baseUrl;
      }
      if (acc.plan !== undefined) next.plan = asString(acc.plan, '', 40);
      if (acc.activatedAt !== undefined) next.activatedAt = asString(acc.activatedAt, '', 40);
      if (acc.mode === 'guest' || acc.mode === 'gateway') next.mode = acc.mode;
      if (acc.email !== undefined) next.email = asString(acc.email, '', 120);
      if (acc.displayName !== undefined) next.displayName = asString(acc.displayName, '', 40) || '本地建筑师';
      if (acc.machineId !== undefined) next.machineId = asString(acc.machineId, '', 80);
      allowed.account = next;
    }
    if (isPlainObject(patch.ui)) {
      const ui = patch.ui;
      const next: Json = {};
      for (const key of ['theme', 'density', 'showGrid']) {
        if (ui[key] !== undefined) next[key] = ui[key];
      }
      for (const key of ['theme', 'density']) {
        if (next[key] !== undefined) next[key] = asString(next[key], curUi[key], 20) || curUi[key];
      }
      if (next.showGrid !== undefined) next.showGrid = Boolean(next.showGrid);
      allowed.ui = next;
    }
    if (isPlainObject(patch.style)) {
      const style = patch.style;
      const next: Json = {};
      if (Array.isArray(style.enabledDims)) {
        next.enabledDims = style.enabledDims.filter((d): d is string => typeof d === 'string').slice(0, 20);
      }
      allowed.style = next;
    }
    if (isPlainObject(patch.map)) {
      const map = patch.map;
      const curMap = (current.map ?? {}) as Json;
      const next: Json = {};
      if (map.customTileUrl !== undefined) {
        next.customTileUrl = asString(map.customTileUrl, curMap.customTileUrl, 400);
      }
      allowed.map = next;
    }
    if (isPlainObject(patch.imageGen)) {
      const ig = patch.imageGen;
      const curIg = (current.imageGen ?? SETTINGS_DEFAULTS.imageGen) as Json;
      const next: Json = {};
      if (ig.provider !== undefined) {
        next.provider = ['disabled', 'openai', 'gemini'].includes(String(ig.provider))
          ? String(ig.provider)
          : curIg.provider;
      }
      if (ig.baseUrl !== undefined) {
        next.baseUrl = asString(ig.baseUrl, curIg.baseUrl, 400) || curIg.baseUrl;
      }
      if (ig.model !== undefined) {
        next.model = asString(ig.model, curIg.model, 120);
      }
      if (ig.size !== undefined) {
        next.size = asString(ig.size, curIg.size, 32) || curIg.size;
      }
      if (ig.quality !== undefined) {
        next.quality = asString(ig.quality, curIg.quality, 24) || curIg.quality;
      }
      if (ig.useReferenceImage !== undefined) {
        next.useReferenceImage = Boolean(ig.useReferenceImage);
      }
      if (ig.reuseAiKey !== undefined) {
        next.reuseAiKey = Boolean(ig.reuseAiKey);
      }
      if (ig.timeoutMs !== undefined) {
        next.timeoutMs = Math.min(180000, Math.max(10000, Number(ig.timeoutMs) || 90000));
      }
      allowed.imageGen = next;
    }
    if (isPlainObject(patch.backcheck)) {
      const curBc = (current.backcheck ?? SETTINGS_DEFAULTS.backcheck) as Json;
      const mergedInput = { ...curBc, ...patch.backcheck };
      allowed.backcheck = clampBackcheckThresholds(mergedInput) as unknown as Json;
    }
    if (isPlainObject(patch.worker)) {
      const w = patch.worker;
      const curW = (current.worker ?? SETTINGS_DEFAULTS.worker) as Json;
      const next: Json = {};
      if (w.enabled !== undefined) next.enabled = Boolean(w.enabled);
      if (w.url !== undefined) next.url = asString(w.url, curW.url, 300) || curW.url;
      if (w.timeoutMs !== undefined) {
        next.timeoutMs = Math.min(300000, Math.max(3000, Number(w.timeoutMs) || 60000));
      }
      allowed.worker = next;
    }

    const next = merge(current, allowed);
    writeJson(this.paths.settings, next, 0o600);
    this.cache = next;

    // 账号 token 也进 secrets.json：它不是配置，是凭据。
    if (isPlainObject(patch.account) && Object.hasOwn(patch.account, 'token')) {
      const value = patch.account.token;
      const secrets = readJson(this.paths.secrets, {});
      if (value === null || value === '') {
        delete secrets.accountToken;
        writeJson(this.paths.secrets, secrets, 0o600);
      } else if (typeof value === 'string' && value.trim()) {
        secrets.accountToken = value.trim();
        writeJson(this.paths.secrets, secrets, 0o600);
      }
    }

    // 只有明确传入新的非占位字符串才改写密钥；传 null 表示清除。
    if (isPlainObject(patch.ai) && Object.hasOwn(patch.ai, 'apiKey')) {
      const value = patch.ai.apiKey;
      const secrets = readJson(this.paths.secrets, {});
      if (value === null || value === '') {
        delete secrets.apiKey;
        writeJson(this.paths.secrets, secrets, 0o600);
      } else if (typeof value === 'string' && value !== '***' && !value.startsWith('***')) {
        secrets.apiKey = value.trim();
        writeJson(this.paths.secrets, secrets, 0o600);
      }
      // 值等于 *** 时视为「保持原密钥」，什么都不做。
    }

    if (isPlainObject(patch.imageGen) && Object.hasOwn(patch.imageGen, 'apiKey')) {
      const value = patch.imageGen.apiKey;
      const secrets = readJson(this.paths.secrets, {});
      if (value === null || value === '') {
        delete secrets.imageGenApiKey;
        writeJson(this.paths.secrets, secrets, 0o600);
      } else if (typeof value === 'string' && value !== '***' && !value.startsWith('***')) {
        secrets.imageGenApiKey = value.trim();
        writeJson(this.paths.secrets, secrets, 0o600);
      }
    }
    if (isPlainObject(patch.worker) && Object.hasOwn(patch.worker, 'token')) {
      const value = patch.worker.token;
      const secrets = readJson(this.paths.secrets, {});
      if (value === null || value === '') {
        delete secrets.workerToken;
        writeJson(this.paths.secrets, secrets, 0o600);
      } else if (typeof value === 'string' && value !== '***' && !value.startsWith('***')) {
        secrets.workerToken = value.trim();
        writeJson(this.paths.secrets, secrets, 0o600);
      }
    }
    return this.publicView();
  }

  publicView(): Json {
    const s = this.all();
    const ai = (s.ai ?? {}) as Json;
    const gateway = (s.gateway ?? {}) as Json;
    const account = (s.account ?? {}) as Json;
    const imageGen = (s.imageGen ?? SETTINGS_DEFAULTS.imageGen) as Json;
    const backcheck = clampBackcheckThresholds((s.backcheck ?? SETTINGS_DEFAULTS.backcheck) as Json);
    const worker = (s.worker ?? SETTINGS_DEFAULTS.worker) as Json;
    // 无论 AI 配置从哪来，密钥永远不出现在响应里，只回一个 hasKey 布尔值。
    const { apiKey: _omit, ...aiPublic } = ai;
    const { apiKey: _omitIg, ...imageGenPublic } = imageGen;
    const { token: _omitWt, ...workerPublic } = worker;
    return {
      ai: { ...aiPublic, hasKey: Boolean(this.apiKey()) },
      gateway: { ...gateway, hasKey: Boolean(this.gatewayKey()) },
      account: { ...account, hasToken: Boolean(this.accountToken()), baseUrl: account.baseUrl || '' },
      ui: s.ui,
      style: s.style,
      map: s.map,
      imageGen: { ...imageGenPublic, hasKey: Boolean(this.imageGenApiKey()) },
      backcheck,
      worker: { ...workerPublic, hasToken: Boolean(this.workerToken()) },
    };
  }

  settingsFile(): string {
    return this.paths.settings;
  }

  /**
   * 自动扫描 OpenAI 兼容或 Gemini 原生接口下的可用模型列表。
   * 支持容错：自动剥离误粘贴的 /chat/completions 或 /models 后缀，并在缺少 /v1 时自动回退探测。
   */
  async scanModels(input: Json): Promise<{
    ok: true;
    resolvedBaseUrl: string;
    models: { id: string; ownedBy?: string }[];
    latencyMs: number;
  }> {
    const target = input.target === 'imageGen' ? 'imageGen' : 'ai';
    const provider = input.provider === 'gemini' ? 'gemini' : 'openai';
    const current = this.all();
    const fallbackBase =
      target === 'imageGen'
        ? String((current.imageGen as Json | undefined)?.baseUrl ?? SETTINGS_DEFAULTS.imageGen.baseUrl)
        : String((current.ai as Json | undefined)?.baseUrl ?? SETTINGS_DEFAULTS.ai.baseUrl);

    const rawBase = typeof input.baseUrl === 'string' && input.baseUrl.trim() ? input.baseUrl.trim() : fallbackBase;
    const cleanBase = rawBase
      .replace(/\/+$/, '')
      .replace(/\/chat\/completions$/i, '')
      .replace(/\/images\/generations$/i, '')
      .replace(/\/models$/i, '');

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(cleanBase);
    } catch {
      throw badRequest('Base URL 格式不正确，请以 http:// 或 https:// 开头');
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw badRequest('Base URL 仅支持 http 或 https 协议');
    }

    const rawKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
    const reuseAi = Boolean(input.reuseAiKey) || Boolean((current.imageGen as Json | undefined)?.reuseAiKey);
    const resolvedKey =
      rawKey && !rawKey.startsWith('***')
        ? rawKey
        : target === 'imageGen'
          ? this.imageGenApiKey() || (reuseAi ? this.apiKey() : '')
          : this.apiKey();

    const redact = (text: string): string => {
      let out = String(text ?? '');
      if (resolvedKey) out = out.split(resolvedKey).join('***');
      return out.replace(/\bsk-[A-Za-z0-9_-]{6,}/g, 'sk-***');
    };

    const parseModels = (payload: unknown): { id: string; ownedBy?: string }[] => {
      if (!payload || typeof payload !== 'object') return [];
      const rawList = Array.isArray(payload)
        ? payload
        : Array.isArray((payload as Json).data)
          ? ((payload as Json).data as unknown[])
          : Array.isArray((payload as Json).models)
            ? ((payload as Json).models as unknown[])
            : [];
      const seen = new Set<string>();
      const out: { id: string; ownedBy?: string }[] = [];
      for (const item of rawList) {
        let id = '';
        let ownedBy: string | undefined;
        if (typeof item === 'string') {
          id = item.trim();
        } else if (item && typeof item === 'object') {
          const obj = item as Json;
          const rawId = typeof obj.id === 'string' ? obj.id : typeof obj.name === 'string' ? obj.name : '';
          id = rawId.trim().replace(/^models\//, '');
          if (typeof obj.owned_by === 'string' && obj.owned_by.trim()) {
            ownedBy = obj.owned_by.trim();
          } else if (typeof obj.displayName === 'string' && obj.displayName.trim()) {
            ownedBy = obj.displayName.trim();
          }
        }
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push(ownedBy ? { id, ownedBy } : { id });
      }
      return out.sort((a, b) => a.id.localeCompare(b.id));
    };

    const candidates: string[] = [cleanBase];
    if (provider !== 'gemini' && !/\/v\d+(?:beta)?$/i.test(cleanBase)) {
      candidates.push(`${cleanBase}/v1`);
    }

    const started = Date.now();
    let lastError: HttpError | null = null;

    for (const candidateBase of candidates) {
      const endpoint = `${candidateBase}/models`;
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (resolvedKey) {
        if (provider === 'gemini') {
          headers['x-goog-api-key'] = resolvedKey;
        } else {
          headers.Authorization = `Bearer ${resolvedKey}`;
        }
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const res = await fetch(endpoint, { method: 'GET', headers, signal: controller.signal });
        const text = await res.text();
        let data: unknown = null;
        try {
          data = text ? (JSON.parse(text) as unknown) : null;
        } catch {
          data = null;
        }

        if (!res.ok) {
          const errObj = (data && typeof data === 'object' ? (data as Json).error : null) as Json | string | null;
          const detail = redact(
            typeof errObj === 'string'
              ? errObj
              : typeof errObj?.message === 'string'
                ? errObj.message
                : text.slice(0, 180) || `HTTP ${res.status}`,
          );
          if (res.status === 401 || res.status === 403) {
            throw new HttpError(res.status, `认证失败（${res.status}）：请检查 API Key 是否有效。${detail}`);
          }
          if (res.status === 404 && candidateBase !== candidates[candidates.length - 1]) {
            lastError = new HttpError(404, `接口返回 404（${endpoint}）：${detail}`);
            continue;
          }
          throw new HttpError(502, `扫描模型失败（${res.status}）：${detail}`);
        }

        const models = parseModels(data);
        if (!models.length && candidateBase !== candidates[candidates.length - 1]) {
          lastError = new HttpError(502, `接口已连通但未解析出模型列表（${endpoint}）`);
          continue;
        }
        return {
          ok: true,
          resolvedBaseUrl: candidateBase,
          models,
          latencyMs: Date.now() - started,
        };
      } catch (err) {
        if (err instanceof HttpError) {
          if (err.statusCode === 401 || err.statusCode === 403) throw err;
          lastError = err;
          continue;
        }
        const e = err as Error;
        if (e.name === 'AbortError') {
          throw new HttpError(504, `连接 ${candidateBase} 超时（12s），请检查网络或代理设置`);
        }
        throw new HttpError(502, `无法连接到 ${candidateBase}：${redact(e.message || '网络不可达')}`);
      } finally {
        clearTimeout(timer);
      }
    }

    throw lastError ?? new HttpError(502, '扫描模型失败，请检查 Base URL 与 API Key');
  }

  /**
   * 探测 Windows 建模 Worker 连通性与 SketchUp 运行状态。
   * 复用窄客户端 workerRequest（仅私网 IPv4 白名单 + 强制 Bearer + 禁重定向），绝不回显令牌。
   */
  async testWorker(body: Record<string, unknown> = {}): Promise<{
    ok: boolean;
    url: string;
    latencyMs: number;
    status?: number;
    worker?: Record<string, unknown>;
    error?: string;
  }> {
    const curW = (this.all().worker ?? SETTINGS_DEFAULTS.worker) as Json;
    const rawUrl =
      typeof body.url === 'string' && body.url.trim()
        ? body.url.trim()
        : String(curW.url || 'http://192.168.31.89:8765');
    const presentedToken =
      typeof body.token === 'string' && body.token.trim() && body.token.trim() !== '***'
        ? body.token.trim()
        : this.workerToken();
    const rawTimeout = Number(body.timeoutMs);
    const timeoutMs = Number.isFinite(rawTimeout)
      ? Math.min(15_000, Math.max(2_000, Math.round(rawTimeout)))
      : 5_000;

    const started = Date.now();
    const res = await workerRequest<Record<string, unknown>>(
      { url: rawUrl, token: presentedToken, timeoutMs },
      '/health',
      { method: 'GET' },
    );
    const latencyMs = Date.now() - started;

    if (res.ok) {
      return {
        ok: true,
        url: rawUrl,
        latencyMs,
        status: res.status,
        worker: res.data,
      };
    }
    return {
      ok: false,
      url: rawUrl,
      latencyMs,
      ...(res.status !== undefined ? { status: res.status } : {}),
      error: res.error,
    };
  }
}
