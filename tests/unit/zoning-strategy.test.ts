import { describe, expect, it } from 'vitest';
import { buildStrategicZones } from '../../packages/api/src/modules/zoning/zoning-strategy.js';

function rectsOverlap(
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
): boolean {
  const eps = 1e-4;
  return a.x < b.x + b.w - eps && a.x + a.w > b.x + eps && a.y < b.y + b.h - eps && a.y + a.h > b.y + eps;
}

const sampleSiteData = {
  brief_spec: {
    programs: [
      { name: '主阅览大厅', area: 900, count: 1, floors: 2 },
      { name: '少儿活动室', area: 420, count: 1, floors: 2 },
      { name: '社区展厅', area: 500, count: 1, floors: 1 },
      { name: '设备与后勤', area: 300, count: 1, floors: 1 },
    ],
  },
  debateDecisions: [
    {
      direction: '以中心中庭串联公共流线',
      resolution: '首层开放中庭连接阅读与展示',
      spacePrinciples: ['中心共享中庭串联南北'],
      hardConstraints: ['退南侧红线不小于 5m'],
    },
  ],
};

describe('zoning-strategy 多策略与任务书承接引擎', () => {
  it('rule 策略或无结构化任务书的 auto 策略退回 null 交由 core planZones 处理', () => {
    expect(buildStrategicZones({ strategy: 'rule', siteArea: 2400, siteData: sampleSiteData })).toBeNull();
    expect(buildStrategicZones({ strategy: 'auto', siteArea: 2400, siteData: {} })).toBeNull();
  });

  it('auto 策略承接第 2 阶段任务书并结合第 4 阶段决策自动选择中庭串联，且返回 programBindings', () => {
    const res = buildStrategicZones({
      strategy: 'auto',
      siteArea: 2400,
      siteData: sampleSiteData,
    });
    expect(res).not.toBeNull();
    expect(res!.strategyKey).toBe('atrium');
    expect(res!.zones.some((z) => z.label === '共享中庭')).toBe(true);
    expect(res!.analysis).toContain('阶段 2 任务书');
    expect(res!.analysis).toContain('阶段 4 锁定决策');
    expect(res!.programBindings['主阅览大厅']).toEqual(['prog-1']);
    expect(res!.programBindings['社区展厅']).toEqual(['prog-3']);
  });

  it('brief / atrium / courtyard / linear / cluster / campus 六种策略生成的分区均满足零重叠且落在 0-100 范围内', () => {
    for (const strategy of ['brief', 'atrium', 'courtyard', 'linear', 'cluster', 'campus'] as const) {
      const res = buildStrategicZones({
        strategy,
        siteArea: 3200,
        siteData: sampleSiteData,
      });
      expect(res).not.toBeNull();
      const zones = res!.zones;
      expect(zones.length).toBeGreaterThanOrEqual(4);
      for (const z of zones) {
        expect(z.x).toBeGreaterThanOrEqual(0);
        expect(z.y).toBeGreaterThanOrEqual(0);
        expect(z.x + z.w).toBeLessThanOrEqual(100.05);
        expect(z.y + z.h).toBeLessThanOrEqual(100.05);
        expect(z.area).toBeGreaterThan(0);
      }
      for (let i = 0; i < zones.length; i += 1) {
        for (let j = i + 1; j < zones.length; j += 1) {
          expect(rectsOverlap(zones[i]!, zones[j]!)).toBe(false);
        }
      }
      if (strategy === 'cluster' || strategy === 'campus') {
        expect(zones.some((z) => Array.isArray(z.polygon) && z.polygon.length >= 5)).toBe(true);
        const total = zones.reduce((s, z) => s + z.area, 0);
        expect(total / 3200).toBeLessThan(0.72);
      }
    }
  });
});
