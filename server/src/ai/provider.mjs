// AI Provider 网关：统一各模块的 AI 调用接口。
// provider 通过设置或环境变量选中：
//   - mock    增强桩：按调用类型（signal 前缀）返回拟真占位，离线可跑
//   - openai  OpenAI 兼容接口直连（DeepSeek/OpenAI/本地多如 Ollama 等）：
//             baseUrl + apiKey + model 从设置读取
// 每个模块只需调用 build() 拿到 handle，再调用 generate/classify/complete。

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
  const key = cfg.apiKey || process.env.ARCHAI_AI_KEY || '';
  if (!key) {
    return `【未配置 API Key】provider=openai 但 ARCHAI_AI_KEY / settings.apiKey 为空，已回退见下方占位。请求意图：${signal || prompt}`;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs || 30000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify({
        model: cfg.model || 'gpt-4o-mini',
        temperature: cfg.temperature ?? 0.7,
        messages: [
          { role: 'system', content: '你是资深建筑设计师助理，回答简洁、有洞察、直接可用。' },
          { role: 'user', content: `意图信号：${signal || ''}\n${prompt}` },
        ],
      }),
    });
    const data = await res.json();
    if (!res.ok) return `【AI 请求失败 ${res.status}】${data?.error?.message || '未知错误'}（已回退占位）`;
    return data?.choices?.[0]?.message?.content?.trim() || '（模型未返回内容）';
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
        const text = await openaiChat(prompt, signal || '', {
          baseUrl: settings.baseUrl, apiKey: settings.apiKey, model: this.model,
          temperature: settings.temperature, timeoutMs: settings.timeoutMs,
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