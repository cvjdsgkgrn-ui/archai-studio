// AI 接入层：mock（离线可用）/ OpenAI 兼容接口 / 本机免费模型网关。
// 约定：密钥只在进程内使用，logger 与接口都不得输出。
import { getAccountToken, getApiKey, getGatewayKey, getSettings } from './services/settings.mjs';
import { extractJson, truncate } from './util.mjs';

export class AiError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
    this.code = 'ai_error';
  }
}

export function resolveAiConfig(settings = getSettings()) {
  const ai = settings.ai || {};
  const gateway = settings.gateway || {};
  const account = settings.account || {};
  const useGateway = Boolean(gateway.useGatewayKey);
  // 三种出口：离线 / 自己填的 OpenAI 兼容接口 / 账号额度（走我们的网关）
  const provider = ai.provider === 'openai' ? 'openai' : ai.provider === 'account' ? 'account' : 'mock';

  if (provider === 'account') {
    // baseUrl 固定用配置里的官方地址，忽略 ai.baseUrl：
    // 用户改了地址就等于绕开计费，这一项不该由前端决定。
    return {
      provider,
      baseUrl: String(account.baseUrl || 'https://api.archaistudio.cn/v1').replace(/\/+$/, ''),
      // ai.model 默认值是 openai 的 gpt-4o-mini，账号模式下那个模型不存在。
      // 只有用户显式改成别的名字才用它，否则按网关的默认模型走。
      model: ai.model && ai.model !== 'gpt-4o-mini' ? ai.model : 'deepseek-flash',
      apiKey: getAccountToken(),
      temperature: ai.temperature ?? 0.7,
      timeoutMs: ai.timeoutMs || 30000,
      maxTokens: ai.maxTokens || 1200,
      viaGateway: false,
      viaAccount: true,
    };
  }

  const baseUrl = (useGateway ? gateway.baseUrl : ai.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = (useGateway ? gateway.model || ai.model : ai.model) || 'gpt-4o-mini';
  const key = useGateway ? getGatewayKey() : getApiKey();
  return {
    provider,
    baseUrl,
    model,
    apiKey: key,
    temperature: ai.temperature ?? 0.7,
    timeoutMs: ai.timeoutMs || 30000,
    maxTokens: ai.maxTokens || 1200,
    viaGateway: useGateway,
    viaAccount: false,
  };
}

export function aiStatus(settings = getSettings()) {
  const cfg = resolveAiConfig(settings);
  return {
    provider: cfg.provider,
    model: cfg.provider === 'mock' ? 'offline-mock' : cfg.model,
    hasKey: Boolean(cfg.apiKey),
    viaGateway: cfg.viaGateway,
    viaAccount: Boolean(cfg.viaAccount),
    ready: cfg.provider === 'mock' || Boolean(cfg.apiKey),
  };
}

// 离线桩：按任务类型给出可读的占位内容，明确标注非真实模型输出。
function mockReply(task, prompt) {
  const gist = truncate(String(prompt || '').replace(/\s+/g, ' ').trim(), 80);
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
    default:
      return `${head} ${gist}`;
  }
}

async function chat(cfg, { prompt, system, task = 'generate', signal }) {
  if (!cfg.apiKey) {
    throw new AiError('尚未配置 API Key，请到设置页填写，或改用离线模式');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: cfg.temperature,
        max_tokens: cfg.maxTokens,
        messages: [
          { role: 'system', content: system || '你是资深建筑设计师的助理：回答具体、可执行，不写空话。' },
          { role: 'user', content: prompt },
        ],
      }),
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = null; }
    if (!res.ok) {
      const detail = data?.error?.message || truncate(text, 200) || `HTTP ${res.status}`;
      // 额度类错误单独成句：用户看到「402」不知道怎么处理。
      const code = data?.error?.code || '';
      if (res.status === 402 || code === 'quota_exceeded') {
        // 网关的 detail 已经是给人看的话，直接透传，别再套前缀
        throw new AiError(detail, 402);
      }
      if (res.status === 429 && code === 'daily_cap') {
        throw new AiError(`今日额度已用完：${detail}。明天再试，或升级套餐。`, 429);
      }
      if (res.status === 429 && code === 'concurrency_limit') {
        throw new AiError('同时进行的请求太多，请等上一个完成后再点。', 429);
      }
      if (res.status === 401) {
        throw new AiError('账号令牌无效或已失效，请到「设置 → 账号」重新输入激活码。', 401);
      }
      throw new AiError(`AI 请求失败（${res.status}）：${detail}`);
    }
    const message = data?.choices?.[0]?.message || {};
    const content = String(message.content || message.reasoning_content || '').trim();
    if (!content) throw new AiError('AI 未返回内容');
    return content;
  } catch (err) {
    if (err instanceof AiError) throw err;
    if (err.name === 'AbortError') throw new AiError('AI 请求超时，可在设置里调大超时时间');
    throw new AiError(`AI 连接失败：${err.message}`);
  } finally {
    clearTimeout(timer);
  }
}

export async function generate({ prompt, system, task = 'generate', json = false } = {}) {
  const settings = getSettings();
  const cfg = resolveAiConfig(settings);
  if (cfg.provider === 'mock') {
    // 结构化输出在离线模式下不编造，交给上层走规则/启发式兜底。
    if (json) return null;
    return mockReply(task, prompt);
  }
  const text = await chat(cfg, { prompt, system, task });
  if (!json) return text;
  const parsed = extractJson(text);
  if (!parsed) throw new AiError('AI 返回的不是有效 JSON');
  return parsed;
}

export async function testConnection(overrides = {}) {
  const settings = getSettings();
  if (overrides && Object.keys(overrides).length) {
    // 连接测试使用表单值，但绝不应写盘
    settings.ai = { ...settings.ai, ...(overrides.ai || {}) };
    if (overrides.gateway) settings.gateway = { ...settings.gateway, ...overrides.gateway };
    if (overrides.apiKey) settings.ai = { ...settings.ai, apiKey: overrides.apiKey };
  }
  const cfg = resolveAiConfig(settings);
  if (cfg.provider === 'mock') {
    return { ok: true, provider: 'mock', model: 'offline-mock', message: '当前为离线模式：所有生成使用本地占位内容，不会调用外部接口。' };
  }
  if (overrides.apiKey) cfg.apiKey = overrides.apiKey;
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(cfg.timeoutMs, 20000));
  try {
    const res = await fetch(`${cfg.baseUrl}/models`, {
      headers: { Authorization: `Bearer ${cfg.apiKey}` },
      signal: controller.signal,
    });
    if (res.ok) {
      return { ok: true, provider: cfg.provider, model: cfg.model, ms: Date.now() - started, message: `连通正常，模型 ${cfg.model}` };
    }
    // 某些兼容服务没有 /models，退一步发一次最小对话请求
    const reply = await chat(cfg, { prompt: '回复“ok”两个字符即可。', system: '只回复 ok。' });
    return { ok: true, provider: cfg.provider, model: cfg.model, ms: Date.now() - started, message: `连通正常，模型返回：${truncate(reply, 20)}` };
  } catch (err) {
    const message = err.name === 'AbortError' ? '连接超时' : `无法连接：${err.message}`;
    return { ok: false, provider: cfg.provider, model: cfg.model, error: message };
  } finally {
    clearTimeout(timer);
  }
}

export async function listGatewayModels() {
  const settings = getSettings();
  const baseUrl = (settings.gateway?.baseUrl || 'http://127.0.0.1:8326/v1').replace(/\/+$/, '');
  const key = getGatewayKey();
  if (!key) {
    return { ok: false, models: [], error: '未找到本机网关密钥（~/.dsh/openai-gateway/api-key）' };
  }
  try {
    const res = await fetch(`${baseUrl}/models`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, models: [], error: data?.error?.message || `HTTP ${res.status}` };
    const list = (data.data || data.models || []).map((m) => (typeof m === 'string' ? m : m?.id || m?.name)).filter(Boolean);
    return { ok: true, models: list, count: list.length };
  } catch (err) {
    return { ok: false, models: [], error: `网关不可用：${err.message}` };
  }
}
