// 版本比较：纯函数，无 IO。
//
// 放在 core 是因为它同时被「检查更新」和「数据库版本闸门」用，
// 两处各写一份就会对同一个版本串给出不同结论。
export type VersionOrder = 1 | 0 | -1;

/**
 * 语义化版本比较。返回 1 表示 a 更新，-1 表示 b 更新，0 相同。
 *
 * 三条刻意的宽容：
 *   1. 允许 `v` 前缀（GitHub tag 常带）
 *   2. 段数不同时短的补 0（1.2 == 1.2.0）
 *   3. 解析不出的段当 0 —— **不抛错**：版本串来自网络，坏数据不该让检查更新整块崩掉
 */
export function compareVersion(a: string | null | undefined, b: string | null | undefined): VersionOrder {
  const parts = (input: string | null | undefined): number[] =>
    String(input ?? '0')
      .replace(/^v/i, '')
      .split('.')
      .map((x) => Number.parseInt(x, 10) || 0);

  const pa = parts(a);
  const pb = parts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}
