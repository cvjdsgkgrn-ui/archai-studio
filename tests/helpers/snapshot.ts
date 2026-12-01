/**
 * 快照编解码与指纹：采集端（scripts/freeze-parity-fixtures.mjs）与测试端共用同一份。
 *
 * 为什么必须共用：指纹算法只要两侧差一个字符，比对就永远不等 ——
 * 而这种「不等」看起来像实现变了，实际是工具不一致。这类假阳性会让人
 * 把真问题当成噪音忽略掉。
 *
 * JSON 表示不了 NaN / Infinity / undefined（会变成 null），所以特殊值走显式标记：
 * 一个真正的 NaN 和一个 null 如果在快照里长得一样，快照测试就是自我安慰。
 */
type Marker = { __t: 'nan' | 'inf' | '-inf' | 'undef' };

function isMarker(value: unknown): value is Marker {
  return Boolean(value && typeof value === 'object' && '__t' in (value as Record<string, unknown>));
}

/** 特殊值编码（采集端写入用）。 */
export function encodeSpecial(value: unknown): unknown {
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return { __t: 'nan' };
    if (value === Infinity) return { __t: 'inf' };
    if (value === -Infinity) return { __t: '-inf' };
    return value;
  }
  if (value === undefined) return { __t: 'undef' };
  if (Array.isArray(value)) return value.map(encodeSpecial);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = encodeSpecial((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/** 特殊值解码（比对前还原）。 */
export function decodeSpecial(value: unknown): unknown {
  if (isMarker(value)) {
    switch (value.__t) {
      case 'nan':
        return Number.NaN;
      case 'inf':
        return Number.POSITIVE_INFINITY;
      case '-inf':
        return Number.NEGATIVE_INFINITY;
      case 'undef':
        return undefined;
    }
  }
  if (Array.isArray(value)) return value.map(decodeSpecial);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>)) {
      out[key] = decodeSpecial((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/** 深排序 + 特殊值编码。写快照前的标准形态。 */
export function canonical(value: unknown): unknown {
  return encodeSpecial(value);
}

/** 内容指纹：内容变一位，指纹就变；不存全部数据也能锁住一致性。 */
export function digestOf(value: unknown): { length: number; fnv1a: string } {
  const s = JSON.stringify(canonical(value));
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return { length: s.length, fnv1a: h.toString(16) };
}
