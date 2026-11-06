// 无依赖的小工具：时间、截断、JSON 解析、对象清理。

export function nowIso() {
  return new Date().toISOString();
}

export function today() {
  return nowIso().slice(0, 10);
}

export function clamp(n, min, max) {
  const v = Number(n);
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

export function round(n, digits = 1) {
  const p = 10 ** digits;
  return Math.round((Number(n) || 0) * p) / p;
}

export function truncate(text, max = 4000) {
  const s = String(text ?? '');
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

export function parseJson(text, fallback = null) {
  if (text && typeof text === 'object') return text;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

// 模型返回常带 ```json 包裹或前后解释，这里尽量取出第一个 JSON 对象。
export function extractJson(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  const direct = parseJson(raw, undefined);
  if (direct !== undefined && direct !== null) return direct;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    const parsed = parseJson(fenced[1].trim(), undefined);
    if (parsed !== undefined && parsed !== null) return parsed;
  }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return parseJson(raw.slice(start, end + 1), null);
  }
  return null;
}

// 只保留允许的键，防止把前端多余字段写进库。
export function pick(source, keys) {
  const out = {};
  for (const key of keys) {
    if (source && Object.hasOwn(source, key)) out[key] = source[key];
  }
  return out;
}

export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// 文本类入参：只接受字符串 / 数字 / 布尔。对象和数组返回 null，
// 调用方据此回 400——否则 String({}) 会把 "[object Object]" 静默写进库。
export function asText(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return null;
}

export function safeFileName(name, fallback = 'file') {
  const base = String(name || '').trim().replace(/^.*[\\/]/, '');
  const cleaned = base.replace(/[^\w.\-\u4e00-\u9fa5]+/g, '_').slice(0, 120);
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : fallback;
}

export function extOf(name) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(String(name || ''));
  return m ? `.${m[1].toLowerCase()}` : '';
}

export function hashHex(input) {
  // 稳定短哈希（FNV-1a 32bit），仅用于去重键，不作安全用途。
  let h = 0x811c9dc5;
  const s = String(input);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function formatBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / 1024 / 1024).toFixed(1)} MB`;
}

export function csvEscape(value) {
  const s = String(value ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
