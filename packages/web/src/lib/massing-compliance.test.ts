import { describe, expect, it } from 'vitest';
import type { MassingBlock } from './types.js';
import {
  buildComplianceFixPrompt,
  evaluateMassingCompliance,
  formatComplianceBadge,
  resolveMassingSetbacks,
} from './massing-compliance.js';

function makeBlock(overrides: Partial<MassingBlock> = {}): MassingBlock {
  return {
    id: 'b1',
    label: '主展厅',
    kind: 'volume',
    color: '#a3b9dc',
    note: '',
    ox: 10,
    oy: 10,
    mW: 20,
    mD: 15,
    layers: 3,
    floorH: 4,
    heights: [4, 4, 4],
    mH: 12,
    baseElev: 0,
    ...overrides,
  };
}

describe('massing-compliance', () => {
  it('优先从 site_data 读取退线，其次从场地/任务书文本解析', () => {
    expect(
      resolveMassingSetbacks(
        { site_data: { setbacks: { north: 5, south: 8, east: 3, west: 3 } } },
        80,
        60,
      ),
    ).toEqual({ north: 5, south: 8, east: 3, west: 3 });

    expect(
      resolveMassingSetbacks(
        { site: '临主干道，南侧退线 6m，东侧退线 4m', brief: '' },
        80,
        60,
      ),
    ).toEqual({ north: 0, south: 6, east: 4, west: 0 });

    expect(resolveMassingSetbacks({ site: '无退线说明', brief: '' }, 80, 60)).toBeNull();
  });

  it('体块超出可建退线但未越红线时标记为 setback，并返回越界方向与超距', () => {
    const setbacks = resolveMassingSetbacks(
      { site_data: { setbacks: { north: 5, south: 6, east: 4, west: 4 } } },
      60,
      40,
    );
    // 可建区：x=[4, 56], y=[5, 34]；体块南边到 y=36，超出南侧退线 2m 但仍在场地 y<=40 内
    const res = evaluateMassingCompliance([makeBlock({ ox: 10, oy: 21, mW: 20, mD: 15 })], {
      siteW: 60,
      siteD: 40,
      setbacks,
    });

    expect(res.redlineCount).toBe(0);
    expect(res.setbackCount).toBe(1);
    expect(res.byId.b1?.status).toBe('setback');
    expect(res.byId.b1?.violatedSides).toEqual(['south']);
    expect(res.byId.b1?.maxOverrunMeters).toBe(2);
    expect(formatComplianceBadge(res.byId.b1)).toBe('超出南侧退线 2 m');
  });

  it('体块旋转后角点冲出多边形场地红线时标记为 redline', () => {
    const boundary = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 40 },
      { x: 0, y: 40 },
    ];
    // 贴近东侧边界旋转 25°，角点冲出 x=60
    const res = evaluateMassingCompliance(
      [makeBlock({ ox: 42, oy: 10, mW: 18, mD: 18, rotDeg: 25 })],
      { siteW: 60, siteD: 40, siteBoundary: boundary },
    );

    expect(res.redlineCount).toBe(1);
    expect(res.byId.b1?.status).toBe('redline');
    expect(res.byId.b1?.outsideRedline).toBe(true);
    expect(formatComplianceBadge(res.byId.b1)).toContain('超出场地红线');
  });

  it('识别体块是否带退台收进，且完全合规时返回 ok', () => {
    const setbacks = resolveMassingSetbacks(
      { site_data: { setbacks: { north: 4, south: 4, east: 4, west: 4 } } },
      60,
      40,
    );
    const res = evaluateMassingCompliance(
      [
        makeBlock({
          ox: 10,
          oy: 10,
          mW: 20,
          mD: 15,
          insets: [
            { n: 0, s: 0, e: 0, w: 0 },
            { n: 0, s: 2, e: 0, w: 0 },
            { n: 0, s: 2, e: 0, w: 0 },
          ],
        }),
      ],
      { siteW: 60, siteD: 40, setbacks },
    );

    expect(res.redlineCount).toBe(0);
    expect(res.setbackCount).toBe(0);
    expect(res.byId.b1?.status).toBe('ok');
    expect(res.byId.b1?.hasFormSetback).toBe(true);
    expect(formatComplianceBadge(res.byId.b1)).toBeNull();
    expect(buildComplianceFixPrompt({ id: 'b1', label: '主展厅' }, res.byId.b1, 21)).toBeNull();
  });

  it('按多方向超距生成可直接执行的 Agent 自动退台纠偏指令', () => {
    const setbacks = resolveMassingSetbacks(
      { site_data: { setbacks: { north: 5, south: 6, east: 4, west: 4 } } },
      60,
      40,
    );
    // 可建区 x=[4,56], y=[5,34]；体块东边到 57.3（超 1.3m），南边到 36.2（超 2.2m）
    const res = evaluateMassingCompliance([makeBlock({ ox: 37.3, oy: 21.2, mW: 20, mD: 15 })], {
      siteW: 60,
      siteD: 40,
      setbacks,
    });
    expect(res.byId.b1?.overrunBySide).toEqual({ east: 1.3, south: 2.2 });
    expect(res.byId.b1?.groundFloorViolation).toBe(true);
    const prompt = buildComplianceFixPrompt({ id: 'b1', label: '主展厅' }, res.byId.b1, 21);
    expect(prompt).toContain('id=b1');
    expect(prompt).toContain('massingId=21');
    expect(prompt).toContain('平移收进可建区');
    expect(prompt).toContain('南侧退台 2.2m');
    expect(prompt).toContain('东侧退台 1.3m');
    expect(prompt).toContain('红线退线合规');
  });
});
