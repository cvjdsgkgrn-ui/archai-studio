// 深化指令的引用完整性校核：构件 id 必须在整条指令内唯一。
// 只读检查，不改指令；返回重复 id 列表（去重、按字典序排序）。
import type { DeepenInstruction } from './deepen.js';

/**
 * 遍历 blocks → floors → components，收集出现次数大于 1 的构件 id。
 * 返回的数组已去重并排序，便于直接展示与快照比对。
 */
export function checkComponentIds(instruction: DeepenInstruction): string[] {
  const counts = new Map<string, number>();

  for (const block of instruction.blocks) {
    for (const floor of block.floors) {
      for (const component of floor.components) {
        counts.set(component.id, (counts.get(component.id) ?? 0) + 1);
      }
    }
  }

  const duplicated: string[] = [];
  for (const [id, count] of counts) {
    if (count > 1) duplicated.push(id);
  }

  return duplicated.sort();
}
