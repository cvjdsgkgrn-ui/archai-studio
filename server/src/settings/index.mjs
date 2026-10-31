// 应用设置：读写 server/data/settings.json，与默认值深度合并。
// 用途：AI 接入（provider/接口/Key/模型/采样）、通用行为偏好。
// 运行时可改，不依赖重启。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path, { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ARCHAI_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const FILE = process.env.ARCHAI_SETTINGS || path.join(DATA_DIR, 'settings.json');

// 默认设置（配置缺失时的兜底）
const DEFAULTS = {
  ai: {
    provider: 'mock',        // mock | openai
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',              // 不落盘明文密钥风险：见 README 边界说明（建议用环境变量 ARCHAI_AI_KEY 覆盖）
    model: 'gpt-4o-mini',
    temperature: 0.7,
    timeoutMs: 30000,
    // 本机免费模型网关接入（Our Free Model：127.0.0.1:8326）
    freeGateway: {
      baseUrl: 'http://127.0.0.1:8326/v1',
      useGatewayKey: false,   // true=自动用 ~/.dsh/openai-gateway/api-key（仅进程内）
      model: '',              // 留空=未选，从 /api/ai-models 拉清单选
      maxTokens: 0,           // 0=由 provider 按模型自动判定（flash 1024 / pro 2048）
    },
  },
  general: {
    locale: 'zh',            // 输出语言偏好（zh/en）
    theme: 'auto',           // 界面主题（预留）
  },
  style: {
    // 风格探索：可启用的维度子集（改出可勾选），空数组=全部维度
    enabledDims: [],
  },
};

function loadFile() {
  if (!existsSync(FILE)) return {};
  try { return JSON.parse(readFileSync(FILE, 'utf-8')); } catch { return {}; }
}

// 深度合并对象（target 用 defaults 补缺失键）
function merge(base, patch) {
  const out = { ...base };
  for (const k of Object.keys(patch || {})) {
    const pv = patch[k];
    if (pv !== null && typeof pv === 'object' && !Array.isArray(pv) && base[k] && typeof base[k] === 'object') {
      out[k] = merge(base[k], pv);
    } else if (pv !== undefined && !(typeof pv === 'string' && pv === '')) {
      out[k] = pv;
    }
  }
  return out;
}

export function getSettings() {
  return merge(DEFAULTS, loadFile());
}

export function defaultSettings() {
  return JSON.parse(JSON.stringify(DEFAULTS));
}

// 局部更新：只覆盖传入的键，返回更新后的完整设置
export function updateSettings(patch) {
  const cur = loadFile();
  const merged = merge(cur, patch);
  try { writeFileSync(FILE, JSON.stringify(merged, null, 2)); } catch (e) { throw new Error('无法写入设置：' + e.message); }
  return merge(DEFAULTS, merged);
}

export function settingsFile() {
  return FILE;
}