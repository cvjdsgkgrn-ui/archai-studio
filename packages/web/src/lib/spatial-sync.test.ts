import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getSpatialSync,
  patchSpatialSync,
  resetSpatialSync,
  subscribeSpatialSync,
  useSpatialSync,
} from './spatial-sync.js';

describe('spatial-sync', () => {
  beforeEach(() => {
    resetSpatialSync();
  });

  it('按项目隔离状态，且相同值 patch 不触发监听', () => {
    const listener1 = vi.fn();
    const listener2 = vi.fn();
    const unsub1 = subscribeSpatialSync(1, listener1);
    const unsub2 = subscribeSpatialSync(2, listener2);

    patchSpatialSync(1, { activeFloor: 3, selectedBlockId: 'b1' });
    expect(getSpatialSync(1)).toEqual({
      activeFloor: 3,
      elevationDir: 'south',
      selectedBlockId: 'b1',
      liveCutOffsetM: null,
    });
    expect(getSpatialSync(2).activeFloor).toBe(1);
    expect(listener1).toHaveBeenCalledTimes(1);
    expect(listener2).not.toHaveBeenCalled();

    // 相同值不应重复广播
    patchSpatialSync(1, { activeFloor: 3, selectedBlockId: 'b1' });
    expect(listener1).toHaveBeenCalledTimes(1);

    unsub1();
    unsub2();
    patchSpatialSync(1, { elevationDir: 'east' });
    expect(listener1).toHaveBeenCalledTimes(1);
  });

  it('夹紧楼层下限 >= 1 与剖切标高 [0.3, 6.0]', () => {
    patchSpatialSync(7, { activeFloor: 0, liveCutOffsetM: 0.1 });
    expect(getSpatialSync(7).activeFloor).toBe(1);
    expect(getSpatialSync(7).liveCutOffsetM).toBe(0.3);

    patchSpatialSync(7, { activeFloor: 2.6, liveCutOffsetM: 9.5 });
    expect(getSpatialSync(7).activeFloor).toBe(3);
    expect(getSpatialSync(7).liveCutOffsetM).toBe(6);

    patchSpatialSync(7, { liveCutOffsetM: null });
    expect(getSpatialSync(7).liveCutOffsetM).toBeNull();
  });

  it('useSpatialSync 在 patch 与切换 projectId 时立即同步', () => {
    patchSpatialSync(10, { elevationDir: 'west', activeFloor: 2 });
    const { result, rerender } = renderHook(({ pid }) => useSpatialSync(pid), {
      initialProps: { pid: 10 },
    });

    expect(result.current.elevationDir).toBe('west');
    expect(result.current.activeFloor).toBe(2);

    act(() => {
      patchSpatialSync(10, { selectedBlockId: 'b_tower' });
    });
    expect(result.current.selectedBlockId).toBe('b_tower');

    rerender({ pid: 20 });
    expect(result.current.elevationDir).toBe('south');
    expect(result.current.activeFloor).toBe(1);
    expect(result.current.selectedBlockId).toBeNull();
  });
});
