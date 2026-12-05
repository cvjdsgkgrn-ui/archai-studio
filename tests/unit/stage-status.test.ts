import { describe, expect, it } from 'vitest';
import { countCompleted, isComplete, type StageStatus } from '../../packages/core/src/stage/status.js';

describe('阶段完成判定（stage/status）', () => {
  describe('isComplete 三态', () => {
    it('done 算完成', () => {
      expect(isComplete('done')).toBe(true);
    });

    it('pending 不算完成', () => {
      expect(isComplete('pending')).toBe(false);
    });

    it('needs-human 不算完成', () => {
      expect(isComplete('needs-human')).toBe(false);
    });
  });

  describe('countCompleted', () => {
    it('混合数组只数 done', () => {
      const list: StageStatus[] = ['done', 'pending', 'done', 'needs-human', 'done'];
      expect(countCompleted(list)).toBe(3);
    });

    it('全 needs-human 时返回 0', () => {
      expect(countCompleted(['needs-human', 'needs-human', 'needs-human'])).toBe(0);
    });

    it('空数组返回 0', () => {
      expect(countCompleted([])).toBe(0);
    });
  });

  it('拼错的字符串在类型层被拒', () => {
    // @ts-expect-error 'doned' 不是 StageStatus，类型层必须拒绝
    expect(isComplete('doned')).toBe(false);
  });
});
