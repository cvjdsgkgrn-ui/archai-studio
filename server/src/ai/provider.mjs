// AI Provider 网关：统一各模块的 AI 调用接口，当前用 mock 桩实现。
// provider 通过环境变量启用：ARCHAI_PROVIDER=mock（默认）| deepseek
// 每个模块只需调用 build() 拿到 handle，再按需调用具体方法。

let mockCounter = 0;

function mockReply(signal) {
  mockCounter += 1;
  return `【mock#${mockCounter}】${signal || 'ok'}。未连接真实模型，返回结构占位。`;
}

// ---------- 统一 handle ----------
export function build({ provider = process.env.ARCHAI_PROVIDER || 'mock', model } = {}) {
  if (provider === 'deepseek') {
    // 未来接入：使用 deepseek 账号路由 / OpenAI 兼容接口
    throw new Error('deepseek provider 尚未实现，当前请用 ARCHAI_PROVIDER=mock');
  }
  const base = {
    provider,
    model: model || 'mock',
    async generate(prompt, { signal } = {}) {
      return mockReply(prompt && signal ? `${signal}` : 'generate');
    },
    async classify(prompt) {
      // 返回结构化 JSON 字符串
      return JSON.stringify({ ok: true, label: '中性', confidence: 0.5, note: mockReply('classify') });
    },
    async complete(partial) {
      return mockReply('complete:' + partial);
    },
  };
  return base;
}

export function defaultAi() {
  return build();
}