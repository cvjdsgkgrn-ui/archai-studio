/**
 * 解析库里存成 TEXT 的 JSON 列，解不开就用默认值。
 *
 * 这个「let 初值 + try/catch 双赋值」的写法在 P4 的五个 service 里出现过十次，
 * 每次都被 no-useless-assignment 抓一遍，且每处的默认值语义都可能不一致。
 * 收敛到一处才能保证「解不开就当空」是全站统一的。
 */
export function parseJsonColumn<T>(raw: unknown, fallback: T): T {
  try {
    const value = JSON.parse(String(raw ?? '')) as unknown;
    return (value ?? fallback) as T;
  } catch {
    return fallback;
  }
}
