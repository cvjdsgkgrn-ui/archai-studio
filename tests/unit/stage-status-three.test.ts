import { describe, expect, it } from 'vitest';
import { countCompleted, isComplete, type StageStatus } from '../../packages/core/src/stage/status.js';

/**
 * 阶段状态三态的定点回归：done / pending / needs-human。
 *
 * 说明：status.ts 的常量数组 `STAGE_STATUSES` 只存在于模块内部、没有 export
 * （见 packages/core/src/stage/status.ts:3），因此这里无法直接断言该数组的内容。
 * 按预案退回到只测函数：用下面的 `satisfies Record<StageStatus, true>` 穷尽表
 * 在编译期钉住“StageStatus 恰好是这三个值”（少一个报缺属性，多一个报多余属性），
 * 再在运行时逐值断言 isComplete / countCompleted 的行为。
 *
 * 只测 @archai/core 的纯函数，不涉及 React。
 */

// 编译期穷尽：键必须正好覆盖 StageStatus 联合的每个成员，且不能有额外键。
const THREE_STATES = {
  done: true,
  pending: true,
  'needs-human': true,
} satisfies Record<StageStatus, true>;

describe('阶段状态三态语义（stage/status）', () => {
  it('状态恰好三个值：done / pending / needs-human', () => {
    expect(Object.keys(THREE_STATES).sort()).toEqual(['done', 'needs-human', 'pending']);
    expect(Object.keys(THREE_STATES)).toHaveLength(3);
  });

  describe('isComplete：只有 done 算完成', () => {
    it("isComplete('done') === true", () => {
      expect(isComplete('done')).toBe(true);
    });

    it("isComplete('pending') === false", () => {
      expect(isComplete('pending')).toBe(false);
    });

    it("isComplete('needs-human') === false", () => {
      expect(isComplete('needs-human')).toBe(false);
    });
  });

  describe('countCompleted：只数 done', () => {
    it("混合态 ['done','needs-human','pending','done'] 只计 2", () => {
      const list: readonly StageStatus[] = ['done', 'needs-human', 'pending', 'done'];
      expect(countCompleted(list)).toBe(2);
    });

    it('空数组返回 0', () => {
      expect(countCompleted([])).toBe(0);
    });

    it("needs-human 不能被当成完成：countCompleted(['needs-human']) === 0", () => {
      expect(countCompleted(['needs-human'])).toBe(0);
    });
  });
});
