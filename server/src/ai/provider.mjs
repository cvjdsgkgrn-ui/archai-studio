// AI Provider 网关：统一各模块的 AI 调用接口。
// provider 通过环境变量启用：ARCHAI_PROVIDER=mock（默认）| deepseek
// 每个模块只需调用 build() 拿到 handle，再按需调用具体方法。
//
// mock：增强桩。按调用类型（signal 前缀）返回更拟真的结构化占位，
//       让全流程在无网络时也有可读输出；接入真实模型后无缝替换。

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
  // 按关键词选模板，否则落到通用 generate
  let match =
    Object.keys(MOCK_TEMPLATES).find((k) => {
      if (k === 'generate') return false;
      return lower.includes(k) || lower.startsWith(k);
    }) || 'generate';
  // 正反论点（pro/con）归属辩论模板
  if (match === 'generate' && (lower === 'pro' || lower === 'con' || lower.startsWith('pro ') || lower.startsWith('con '))) {
    match = 'debate';
  }
  return MOCK_TEMPLATES[match](sig);
}

// ---------- 统一 handle ----------
export function build({ provider = process.env.ARCHAI_PROVIDER || 'mock', model } = {}) {
  if (provider === 'deepseek') {
    // 未来接入：在下方补一个真实实现分支（OpenAI 兼容 fetch），
    // 用环境变量 ARCHAI_AI_KEY / ARCHAI_AI_URL 配置，保持 mock 兜底。
    throw new Error(
      'deepseek provider 尚未实现。当前请用 ARCHAI_PROVIDER=mock；' +
        '接真实模型时在此文件补 deepseek 分支并在 index.mjs 设环境变量。'
    );
  }
  const base = {
    provider,
    model: model || 'mock',
    async generate(prompt, { signal } = {}) {
      return mockReply(signal && signal.length ? signal : (prompt || 'generate').slice(0, 60));
    },
    async classify(prompt) {
      // 返回结构化 JSON 字符串（启发式降级也在各模块内）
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