// AI Provider 网关：统一各模块的 AI 调用接口。
// provider 通过设置或环境变量选中：
//   - mock    增强桩：按调用类型（signal 前缀）返回拟真占位，离线可跑
//   - openai  OpenAI 兼容接口直连（DeepSeek/OpenAI/本地多如 Ollama 等）：
//             baseUrl + apiKey + model 从设置读取
// 每个模块只需调用 build() 拿到 handle，再调用 generate/classify/complete。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';

// —— 本机 Our Free Model 网关接入（仅回环，安全）——
// 网关：dsh-our-free-model 插件在 127.0.0.1:8326 起的 OpenAI 兼容服务，
// 撒布 183 个免费模型（DeepSeek/Kimi 等）。网关 key 写在本机 0600 的
// ~/.dsh/openai-gateway/api-key（进程内只读，绝不回显、不落盘、不外发）。
const GATEWAY_FILE = path.join(homedir(), '.dsh', 'openai-gateway', 'api-key');

// 只读网关 key 文件（存在且非空则返回，绝不 echo 内容）。
export function gatewayKeyFile() {
  const fromEnv = String(process.env.DSH_OPENAI_GATEWAY_API_KEY || '').trim();
  if (fromEnv !== '') return fromEnv;
  try {
    const raw = readFileSync(GATEWAY_FILE, 'utf8').trim();
    return raw !== '' ? raw : null;
  } catch { return null; }
}

// 拉取网关 /v1/models，返回 { ok, models, error }。key 仅进程内使用。
export async function fetchGatewayModels(baseUrl) {
  const url = (baseUrl || 'http://127.0.0.1:8326/v1').replace(/\/+$/, '') + '/models';
  const key = gatewayKeyFile();
  if (!key) return { ok: false, error: '未读取到本地网关 key（~/​.dsh/openai-gateway/api-key 缺失）' };
  try {
    const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + key } });
    const data = await res.json();
    if (!res.ok) return { ok: false, error: data?.error?.message || `HTTP ${res.status}` };
    const list = (data?.data || data?.models || []).map((m) => typeof m === 'string' ? { id: m } : { id: m?.id || m?.name || '?', ...(m?.status ? { status: m.status } : {}) });
    return { ok: true, models: list, count: list.length };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

let mockCounter = 0;

// 各 AI 任务类型的拟真占位模板（signal 常以任务名或模块名开头）
const MOCK_TEMPLATES = {
  debate: (sig) =>
    `【mock辩论】围绕「${sig}」，甲方倾向从「公共性/可行性/场地文脉」权衡；建议先保功能完整再控造价——结构占位，接真实模型后产出正反论点。`,
  style: (sig) =>
    `【mock风格】结合任务书倾向「${sig}」，建议深化方向：主材料呼应乡土、体量与自然咬合、留足庭院灰空间——结构占位。`,
  memo: (sig) =>
    `【mock备忘】根据你最近的备忘（${sig}），建议下一步把「方向性结论」先落成草图给对方看，再谈细节——结构占位。`,
  generate: (sig) => `【mock#${++mockCounter}】${sig}。未连接真实模型，返回结构占位。`,
};

function mockReply(signal) {
  const sig = signal || '';
  const lower = sig.toLowerCase();
  let match =
    Object.keys(MOCK_TEMPLATES).find((k) => {
      if (k === 'generate') return false;
      return lower.includes(k) || lower.startsWith(k);
    }) || 'generate';
  if (match === 'generate' && (lower === 'pro' || lower === 'con' || lower.startsWith('pro ') || lower.startsWith('con '))) {
    match = 'debate';
  }
  return MOCK_TEMPLATES[match](sig);
}

// ---------- OpenAI 兼容直连 ----------
async function openaiChat(prompt, signal, cfg) {
  const url = (cfg.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '') + '/chat/completions';
  // 本地网关（Our Free Model）：自动用本机网关 key，绝不回显
  const useGatewayKey = cfg.gatewayKey && cfg.baseUrl && cfg.baseUrl.includes('127.0.0.1:8326');
  const key = useGatewayKey ? (gatewayKeyFile() || '') : (cfg.apiKey || process.env.ARCHAI_AI_KEY || '');
  if (!key) {
    return `【未配置 API Key】provider=openai 但 ARCHAI_AI_KEY / settings.apiKey 为空，已回退见下方占位。请求意图：${signal || prompt}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs || 30000);
  try {
    // 本地免费模型多为推理模型（reasoning 消耗大），max_tokens 给足以免只见思考不见正文
    // 深度推理模型（如 v4-pro）思考更长，默认值常被截断，按模型兜底放大
    const deepReasoning = /v4[-_.]?pro|deepseek-v4-pro/i.test(cfg.model || '');
    const maxTokens = cfg.maxTokens || (deepReasoning ? 2048 : (useGatewayKey ? 1024 : 512));
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify({
        model: cfg.model || 'gpt-4o-mini',
        temperature: cfg.temperature ?? 0.7,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: '你是资深建筑设计师助理，回答简洁、有洞察、直接可用。' },
          { role: 'user', content: `意图信号：${signal || ''}\n${prompt}` },
        ],
      }),
    });
    const data = await res.json();
    if (!res.ok) return `【AI 请求失败 ${res.status}】${data?.error?.message || '未知错误'}（已回退占位）`;
    const msg = data?.choices?.[0]?.message || {};
    // 推理模型：content 可能为空而 reasoning_content 有值，回退展示思考摘要
    const text = (msg?.content || msg?.reasoning_content || '').trim();
    return text || '（模型未返回内容）';
  } catch (e) {
    if (e.name === 'AbortError') return '【AI 请求超时】（已回退占位）';
    return `【AI 连接失败】${e.message}（已回退占位）`;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- 统一 handle ----------
export function build({ provider = '', cfg } = {}) {
  // provider 优先级：显式 > settings.ai.provider
  const settings = cfg?.ai || {};
  const useProvider = provider || settings.provider || process.env.ARCHAI_PROVIDER || 'mock';

  const base = {
    provider: useProvider,
    model: useProvider === 'mock' ? 'mock' : (settings.model || process.env.ARCHAI_MODEL || 'gpt-4o-mini'),
    async generate(prompt, { signal } = {}) {
      if (useProvider === 'openai') {
        const fg = settings.freeGateway || {};
        const text = await openaiChat(prompt, signal || '', {
          baseUrl: settings.baseUrl, apiKey: settings.apiKey, model: this.model,
          temperature: settings.temperature, timeoutMs: settings.timeoutMs,
          gatewayKey: fg.useGatewayKey, maxTokens: fg.maxTokens,
        });
        return text;
      }
      return mockReply(signal && signal.length ? signal : (prompt || 'generate').slice(0, 60));
    },
    async classify(prompt) {
      if (useProvider === 'openai') {
        const out = await this.generate(prompt, { signal: 'classify: 请对以下内容分类，返回 JSON' });
        try { return JSON.parse(out); } catch { return JSON.stringify({ ok: true, label: out, confidence: 0.5, note: out }); }
      }
      return JSON.stringify({ ok: true, label: '中性', confidence: 0.5, note: mockReply('classify') });
    },
    async complete(partial) {
      const t = await this.generate(partial, { signal: 'complete' });
      return t;
    },
  };
  return base;
}

export function defaultAi(settings) {
  return build({ cfg: settings ? { ai: settings.ai } : undefined });
}