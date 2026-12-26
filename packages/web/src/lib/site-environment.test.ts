import { describe, expect, it } from 'vitest';
import {
  buildArchitecturalRenderPrompt,
  buildInitialSiteEnvironment,
  createSiteEnvItem,
  generateSiteEnvironmentPreset,
  isPointClearOfBlocks,
  RENDER_ATMOSPHERE_META,
  type SiteEnvPresetId,
} from './site-environment.js';
import type { Massing, MassingBlock } from './types.js';

const BLOCKS: MassingBlock[] = [
  {
    id: 'b1',
    label: '主展厅',
    kind: 'volume',
    color: '#a3b9dc',
    note: '',
    ox: 20,
    oy: 15,
    mW: 30,
    mD: 20,
    layers: 3,
    floorH: 4,
    heights: [4, 4, 4],
    mH: 12,
    baseElev: 0,
    rotDeg: 0,
    roof: { type: 'flat', height: 0 },
  },
];

const MASSING: Massing = {
  id: 21,
  project_id: 9,
  zoning_id: 5,
  name: '文化中心主推草模',
  revision: 2,
  created_at: '2026-12-26T00:00:00Z',
  levels: [],
  total_floor_area: 1800,
  rules: { site: { width: 80, depth: 60, area: 4800 } },
  blocks: BLOCKS,
};

describe('site-environment', () => {
  it('校验点位是否避开建筑底面轮廓与安全退距', () => {
    expect(isPointClearOfBlocks(30, 25, BLOCKS, 2.4)).toBe(false);
    expect(isPointClearOfBlocks(18.5, 20, BLOCKS, 2.4)).toBe(false);
    expect(isPointClearOfBlocks(5, 5, BLOCKS, 2.4)).toBe(true);
    expect(isPointClearOfBlocks(75, 55, BLOCKS, 2.4)).toBe(true);
  });

  it('三套智能场地布景预设均可生成非空配景且点状植物与路灯不穿模', () => {
    const presets: SiteEnvPresetId[] = ['park', 'urban-plaza', 'waterfront'];
    for (const preset of presets) {
      const env = generateSiteEnvironmentPreset(80, 60, BLOCKS, preset);
      expect(env.enabled).toBe(true);
      expect(env.preset).toBe(preset);
      expect(env.items.length).toBeGreaterThan(6);

      for (const item of env.items) {
        if (
          item.kind === 'tree-broadleaf' ||
          item.kind === 'tree-conifer' ||
          item.kind === 'shrub' ||
          item.kind === 'lamp'
        ) {
          expect(isPointClearOfBlocks(item.x, item.y, BLOCKS, 1.5)).toBe(true);
        }
      }
    }

    const urban = generateSiteEnvironmentPreset(80, 60, BLOCKS, 'urban-plaza');
    expect(urban.items.some((i) => i.kind === 'road')).toBe(true);
    expect(urban.items.some((i) => i.kind === 'plaza')).toBe(true);

    const water = generateSiteEnvironmentPreset(80, 60, BLOCKS, 'waterfront');
    expect(water.items.some((i) => i.kind === 'water')).toBe(true);
    expect(water.atmosphere).toBe('golden-hour');
  });

  it('手动新增配景构件自动避开建筑体块，且可持久化回填', () => {
    const tree = createSiteEnvItem('tree-broadleaf', 80, 60, BLOCKS, 2);
    expect(tree.kind).toBe('tree-broadleaf');
    expect(isPointClearOfBlocks(tree.x, tree.y, BLOCKS, 2.0)).toBe(true);

    const saved = buildInitialSiteEnvironment({
      site_data: {
        siteEnvironment: {
          version: 1,
          enabled: true,
          preset: 'park',
          atmosphere: 'dusk-blue',
          items: [tree],
        },
      },
    });
    expect(saved.enabled).toBe(true);
    expect(saved.atmosphere).toBe('dusk-blue');
    expect(saved.items).toHaveLength(1);

    const fallback = buildInitialSiteEnvironment(null);
    expect(fallback.enabled).toBe(false);
    expect(fallback.atmosphere).toBe('default');
    expect(fallback.items).toHaveLength(0);
  });

  it('组装照片级效果图 AI 深化提示词时完整携带氛围、配景与材质上下文', () => {
    const env = generateSiteEnvironmentPreset(80, 60, BLOCKS, 'waterfront');
    const prompt = buildArchitecturalRenderPrompt('滨江艺术馆', MASSING, env, {
      exteriorWallName: '浅灰清水混凝土',
      accentName: '阳极氧化香槟铝格栅',
      terraceFinishName: '防腐木露台铺装',
    });

    expect(prompt).toContain('滨江艺术馆');
    expect(prompt).toContain('文化中心主推草模');
    expect(prompt).toContain(RENDER_ATMOSPHERE_META['golden-hour'].label);
    expect(prompt).toContain('镜面水景倒影');
    expect(prompt).toContain('浅灰清水混凝土');
    expect(prompt).toContain('防腐木露台铺装');
  });
});
