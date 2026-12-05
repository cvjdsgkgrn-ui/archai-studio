// 深化指令的稳定序列化：先按 schema 校验收紧，再以确定的键序重新输出。
// 用途是逐字节比对（快照、缓存键、幂等校验）：同一个输入无论字段书写顺序如何，
// 都必须得到完全相同的字符串。
import { DeepenInstructionSchema } from './deepen.js';

/**
 * 递归把对象键按字典序重排；数组保持原顺序，因为顺序本身是语义（楼层按建造顺序）。
 * 用 Object.fromEntries 落键，避免 "__proto__" 这类键改写原型而不是成为自有属性。
 */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(source)
        .sort()
        .map((key) => [key, sortKeys(source[key])]),
    );
  }
  return value;
}

/**
 * 解析一条深化指令并返回稳定序列化结果。
 * 非法输入直接抛 ZodError（与 parse 一致）；合法输入连调两次结果逐字节相同。
 */
export function roundtrip(instruction: unknown): string {
  const parsed = DeepenInstructionSchema.parse(instruction);
  return JSON.stringify(sortKeys(parsed));
}
