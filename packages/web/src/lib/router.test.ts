import { afterEach, describe, expect, it, vi } from 'vitest';

const STORAGE_KEY = 'archai:stage:42';

afterEach(() => {
  localStorage.removeItem(STORAGE_KEY);
  vi.resetModules();
});

describe('router', () => {
  it('parseRoute 默认将未知或空 hash 回落到 projects', async () => {
    const { parseRoute } = await import('./router.js');
    expect(parseRoute('')).toEqual({ name: 'projects' });
    expect(parseRoute('#/')).toEqual({ name: 'projects' });
    expect(parseRoute('#/p/abc')).toEqual({ name: 'projects' });
  });

  it('未记录阶段时默认从第 1 阶段 site 开始', async () => {
    const { lastStage, parseRoute } = await import('./router.js');
    expect(lastStage(42)).toBe('site');
    expect(parseRoute('#/p/42')).toEqual({ name: 'project', projectId: 42, stage: 'site' });
  });

  it('rememberStage 后再次进入项目回到上次阶段', async () => {
    const { lastStage, parseRoute, rememberStage } = await import('./router.js');
    rememberStage(42, 'massing');
    expect(lastStage(42)).toBe('massing');
    expect(parseRoute('#/p/42')).toEqual({ name: 'project', projectId: 42, stage: 'massing' });
  });
});
