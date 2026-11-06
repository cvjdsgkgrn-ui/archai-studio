// 设置与密钥分离存储：
// - settings.json 只放非敏感配置，随时可给前端看；
// - secrets.json 只放 API Key，权限 0600，任何接口都不回显。
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { paths } from '../config.mjs';
import { isPlainObject } from '../util.mjs';

const DEFAULTS = {
  ai: {
    provider: 'mock', // mock | openai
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
  ui: {
    theme: 'auto',
    density: 'comfortable',
    showGrid: true,
  },
  style: {
    enabledDims: [],
  },
};

let cache = null;

function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, data, mode) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, { encoding: 'utf8', mode });
  try { chmodSync(file, mode); } catch { /* ignore */ }
}

function merge(base, patch) {
  const out = { ...base };
  for (const [key, value] of Object.entries(patch || {})) {
    if (isPlainObject(value) && isPlainObject(base[key])) out[key] = merge(base[key], value);
    else if (value !== undefined) out[key] = value;
  }
  return out;
}

// 旧版把网关开关放在 ai.freeGateway 里，新版提到顶层 gateway。
// 不认这个旧结构的话，升级后本机免费网关会被静默关掉，
// AI 直接掉回离线示例，用户还以为是自己没配好。
function migrateLegacy(stored) {
  if (!isPlainObject(stored)) return {};
  const next = { ...stored };
  const legacy = stored.ai?.freeGateway;
  if (isPlainObject(legacy) && !isPlainObject(stored.gateway)) {
    next.gateway = {
      baseUrl: legacy.baseUrl || DEFAULTS.gateway.baseUrl,
      useGatewayKey: Boolean(legacy.useGatewayKey),
      model: legacy.model || '',
    };
  }
  if (isPlainObject(stored.ai)) {
    // apiKey 和 freeGateway 都不该留在设置文件里：前者是密钥，后者已被 gateway 取代。
    const { freeGateway, apiKey, ...rest } = stored.ai;
    next.ai = rest;
  }
  return next;
}

function load() {
  if (cache) return cache;
  const stored = readJson(paths.settings, {});
  const migrated = migrateLegacy(stored);

  // 旧版允许把明文 Key 写在 settings.json 里。搬到 secrets.json，
  // 同时把设置文件里的那份删掉，否则 /api/v1/settings 会把它原样吐出去。
  const legacyKey = typeof stored?.ai?.apiKey === 'string' ? stored.ai.apiKey.trim() : '';
  if (legacyKey) {
    const secrets = readJson(paths.secrets, {});
    if (!secrets.apiKey) writeJson(paths.secrets, { ...secrets, apiKey: legacyKey }, 0o600);
    writeJson(paths.settings, migrated, 0o600);
  }

  cache = merge(structuredClone(DEFAULTS), migrated);
  return cache;
}

export function getSettings() {
  return structuredClone(load());
}

// 内部使用：真实密钥，绝不返回给前端。
export function getApiKey() {
  if (process.env.ARCHAI_AI_KEY) return process.env.ARCHAI_AI_KEY.trim();
  const secrets = readJson(paths.secrets, {});
  return typeof secrets.apiKey === 'string' ? secrets.apiKey.trim() : '';
}

export function getGatewayKey() {
  const env = String(process.env.DSH_OPENAI_GATEWAY_API_KEY || '').trim();
  if (env) return env;
  const file = path.join(process.env.HOME || '', '.dsh', 'openai-gateway', 'api-key');
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    return '';
  }
}

// 设置更新只接受白名单字段；apiKey 单独处理。
export function updateSettings(patch) {
  const current = load();
  const allowed = {};
  // 字符串字段不能原样落盘：传个 [] 或 {} 会写进 settings.json，
  // 之后 AI 请求体里的 model 变成数组，接口一直 400，而设置页看起来一切正常。
  const asString = (value, fallback, max = 400) => (
    typeof value === 'string' ? value.trim().slice(0, max) : fallback
  );
  if (isPlainObject(patch.ai)) {
    const ai = patch.ai;
    allowed.ai = {};
    for (const key of ['provider', 'baseUrl', 'model', 'temperature', 'timeoutMs', 'maxTokens']) {
      if (ai[key] !== undefined) allowed.ai[key] = ai[key];
    }
    if (allowed.ai.provider && !['mock', 'openai'].includes(allowed.ai.provider)) {
      allowed.ai.provider = current.ai.provider;
    }
    if (allowed.ai.baseUrl !== undefined) allowed.ai.baseUrl = asString(allowed.ai.baseUrl, current.ai.baseUrl) || current.ai.baseUrl;
    if (allowed.ai.model !== undefined) allowed.ai.model = asString(allowed.ai.model, current.ai.model, 120);
    if (allowed.ai.temperature !== undefined) {
      allowed.ai.temperature = Math.min(2, Math.max(0, Number(allowed.ai.temperature) || 0));
    }
    if (allowed.ai.timeoutMs !== undefined) {
      allowed.ai.timeoutMs = Math.min(120000, Math.max(3000, Number(allowed.ai.timeoutMs) || 30000));
    }
    if (allowed.ai.maxTokens !== undefined) {
      allowed.ai.maxTokens = Math.min(8000, Math.max(128, Number(allowed.ai.maxTokens) || 1200));
    }
  }
  if (isPlainObject(patch.gateway)) {
    allowed.gateway = {};
    for (const key of ['baseUrl', 'useGatewayKey', 'model']) {
      if (patch.gateway[key] !== undefined) allowed.gateway[key] = patch.gateway[key];
    }
    if (allowed.gateway.useGatewayKey !== undefined) allowed.gateway.useGatewayKey = Boolean(allowed.gateway.useGatewayKey);
    if (allowed.gateway.baseUrl !== undefined) allowed.gateway.baseUrl = asString(allowed.gateway.baseUrl, current.gateway.baseUrl) || current.gateway.baseUrl;
    if (allowed.gateway.model !== undefined) allowed.gateway.model = asString(allowed.gateway.model, current.gateway.model, 120);
  }
  if (isPlainObject(patch.ui)) {
    allowed.ui = {};
    for (const key of ['theme', 'density', 'showGrid']) {
      if (patch.ui[key] !== undefined) allowed.ui[key] = patch.ui[key];
    }
    for (const key of ['theme', 'density']) {
      if (allowed.ui[key] !== undefined) allowed.ui[key] = asString(allowed.ui[key], current.ui[key], 20) || current.ui[key];
    }
    if (allowed.ui.showGrid !== undefined) allowed.ui.showGrid = Boolean(allowed.ui.showGrid);
  }
  if (isPlainObject(patch.style)) {
    allowed.style = {};
    if (Array.isArray(patch.style.enabledDims)) {
      allowed.style.enabledDims = patch.style.enabledDims.filter((d) => typeof d === 'string').slice(0, 20);
    }
  }

  const next = merge(current, allowed);
  writeJson(paths.settings, next, 0o600);
  cache = next;

  // 只有明确传入新的非占位字符串才改写密钥；传 null 表示清除。
  if (isPlainObject(patch.ai) && Object.hasOwn(patch.ai, 'apiKey')) {
    const value = patch.ai.apiKey;
    if (value === null || value === '') {
      const secrets = readJson(paths.secrets, {});
      delete secrets.apiKey;
      writeJson(paths.secrets, secrets, 0o600);
    } else if (typeof value === 'string' && value !== '***' && !value.startsWith('***')) {
      writeJson(paths.secrets, { apiKey: value.trim() }, 0o600);
    }
    // 值等于 *** 时视为「保持原密钥」，什么都不做。
  }
  return getPublicSettings();
}

export function getPublicSettings() {
  const s = getSettings();
  // 无论 AI 配置从哪来，密钥永远不出现在响应里，只回一个 hasKey 布尔值。
  const { apiKey, ...aiPublic } = s.ai || {};
  return {
    ai: { ...aiPublic, hasKey: Boolean(getApiKey()) },
    gateway: { ...s.gateway, hasKey: Boolean(getGatewayKey()) },
    ui: s.ui,
    style: s.style,
  };
}

export function settingsFile() {
  return paths.settings;
}
