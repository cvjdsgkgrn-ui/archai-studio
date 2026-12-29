import { describe, expect, it } from 'vitest';
import {
  buildDeepenGeometry,
  clampBackcheckThresholds,
  evaluateModelBackcheck,
  renderModelBackcheckMarkdown,
  type MassingBlock,
  type ReadbackComponent,
} from '@archai/core';

function sampleGeometry(blocks?: MassingBlock[]) {
  const defaultBlocks: MassingBlock[] = [
    {
      id: 'b1',
      zone_id: 'z1',
      label: '观众厅',
      kind: 'volume',
      color: '#cbd8ec',
      ox: 0,
      oy: 0,
      w: 20,
      d: 10,
      mW: 20,
      mD: 10,
      mH: 7.2,
      layers: 2,
      floorH: 3.6,
      heights: [3.6, 3.6],
      baseElev: 0,
      slabThickness: 0.2,
      insets: [{ n: 0, s: 0, e: 0, w: 0 }, { n: 0, s: 0, e: 0, w: 0 }],
      levelId: 'L1',
      levelName: '±0.000',
    } as MassingBlock,
  ];
  return buildDeepenGeometry({
    projectId: 1,
    projectName: '测试项目',
    site: { width: 40, depth: 25, area: 1000 },
    blocks: blocks ?? defaultBlocks,
    levels: [{ id: 'L1', name: '±0.000', elevation: 0, kind: 'ground', note: '' }],
  });
}

function toReadback(geom: ReturnType<typeof sampleGeometry>): ReadbackComponent[] {
  return geom.components.map((c) => ({
    id: c.id,
    type: c.type,
    name: c.name,
    levelId: c.levelId,
    elevation: c.elevation,
    width: c.width,
    depth: c.depth,
    ...(c.heightZ !== undefined ? { heightZ: c.heightZ } : {}),
    ...(c.thickness !== undefined ? { thickness: c.thickness } : {}),
    origin: c.origin,
    area: c.area,
  }));
}

describe('evaluateModelBackcheck (#47 六项判据)', () => {
  it('完全一致时六项全过、总判定 pass、警告为 0，且重复调用逐字节相同', () => {
    const frozen = sampleGeometry();
    const readback = toReadback(frozen);
    const r1 = evaluateModelBackcheck({ frozen, readback });
    const r2 = evaluateModelBackcheck({ frozen, readback });
    expect(r1.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;
    expect(r1.verdict).toBe('pass');
    expect(r1.warningCount).toBe(0);
    expect(r1.frozen.criteria.every((c) => c.pass)).toBe(true);
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
  });

  it('面积超 5% → 判据 1 fail；调宽容差至 10% → pass 且报告头部带快照', () => {
    const frozen = sampleGeometry();
    const readback = toReadback(frozen).map((c) =>
      c.id === 'b1.mass' ? { ...c, width: 21500, area: 215 } : c,
    );
    const strict = evaluateModelBackcheck({ frozen, readback });
    const loose = evaluateModelBackcheck({ frozen, readback, thresholds: { areaPct: 10 } });
    expect(strict.ok && loose.ok).toBe(true);
    if (!strict.ok || !loose.ok) return;
    expect(strict.frozen.criteria[0]!.pass).toBe(false);
    expect(loose.frozen.criteria[0]!.pass).toBe(true);
    expect(renderModelBackcheckMarkdown(loose)).toContain('面积 ±10%');
  });

  it('标高 ±40mm pass、±60mm fail（±0.000 附近用绝对容差，不除零）', () => {
    const frozen = sampleGeometry();
    const ok40 = evaluateModelBackcheck({
      frozen,
      readback: toReadback(frozen).map((c) => (c.id === 'b1.slab.0' ? { ...c, elevation: 40 } : c)),
    });
    const fail60 = evaluateModelBackcheck({
      frozen,
      readback: toReadback(frozen).map((c) => (c.id === 'b1.slab.0' ? { ...c, elevation: 60 } : c)),
    });
    if (!ok40.ok || !fail60.ok) throw new Error('unexpected');
    expect(ok40.frozen.criteria[2]!.pass).toBe(true);
    expect(fail60.frozen.criteria[2]!.pass).toBe(false);
  });

  it('缺失与多出均计入判据 4 与需重画比例', () => {
    const frozen = sampleGeometry(); // 3 个构件
    const missing = toReadback(frozen).filter((c) => c.id !== 'b1.slab.1');
    const rMiss = evaluateModelBackcheck({ frozen, readback: missing });
    if (!rMiss.ok) throw new Error('unexpected');
    expect(rMiss.missingCount).toBe(1);
    expect(rMiss.frozen.criteria[3]!.pass).toBe(false);
    expect(rMiss.redrawRatio).toBeCloseTo(1 / 3, 2);
    expect(rMiss.frozen.criteria[5]!.pass).toBe(false);

    const extra: ReadbackComponent[] = [
      ...toReadback(frozen),
      { id: 'helper.line', type: 'mass', elevation: 0, width: 1000, depth: 1000, heightZ: 1000 },
    ];
    const rExtra = evaluateModelBackcheck({ frozen, readback: extra });
    if (!rExtra.ok) throw new Error('unexpected');
    expect(rExtra.extraCount).toBe(1);
    expect(rExtra.frozen.criteria[3]!.pass).toBe(false);
    expect(rExtra.frozen.criteria[5]!.pass).toBe(false);
  });

  it('命名/材质/分组警告只 warn 不 fail，且超 10 条截断显示「还有 N 条」', () => {
    const blocks = Array.from({ length: 5 }, (_, i) => ({
      id: `b${i + 1}`,
      zone_id: `z${i + 1}`,
      label: `体块${i + 1}`,
      kind: 'volume' as const,
      color: '#cbd8ec',
      ox: i * 10,
      oy: 0,
      w: 6,
      d: 6,
      mW: 6,
      mD: 6,
      mH: 7.2,
      layers: 2,
      floorH: 3.6,
      heights: [3.6, 3.6],
      baseElev: 0,
      slabThickness: 0.2,
      insets: [{ n: 0, s: 0, e: 0, w: 0 }, { n: 0, s: 0, e: 0, w: 0 }],
      levelId: 'L1',
      levelName: '±0.000',
    })) as MassingBlock[];
    const frozen = sampleGeometry(blocks);
    const readback = toReadback(frozen).map((c) => ({ ...c, name: '改名', material: '' }));
    const r = evaluateModelBackcheck({ frozen, readback });
    if (!r.ok) throw new Error('unexpected');
    expect(r.verdict).toBe('warn');
    expect(r.warningCount).toBe(30);
    expect(r.warningsPreview).toHaveLength(10);
    expect(r.warningsOverflow).toBe(20);
    expect(renderModelBackcheckMarkdown(r)).toContain('还有 20 条');
  });

  it('两列并排：冻结列过、当前列不过 → fail 且说明「模型对得上当时的计划，但分区或体块已改」', () => {
    const frozen = sampleGeometry();
    const readback = toReadback(frozen);
    const current = sampleGeometry([
      {
        id: 'b1',
        zone_id: 'z1',
        label: '观众厅',
        kind: 'volume',
        color: '#cbd8ec',
        ox: 0,
        oy: 0,
        w: 25,
        d: 10,
        mW: 25,
        mD: 10,
        mH: 7.2,
        layers: 2,
        floorH: 3.6,
        heights: [3.6, 3.6],
        baseElev: 0,
        slabThickness: 0.2,
        insets: [{ n: 0, s: 0, e: 0, w: 0 }, { n: 0, s: 0, e: 0, w: 0 }],
        levelId: 'L1',
        levelName: '±0.000',
      } as MassingBlock,
    ]);
    const r = evaluateModelBackcheck({ frozen, readback, current });
    if (!r.ok) throw new Error('unexpected');
    expect(r.planChanged).toBe(true);
    expect(r.verdict).toBe('fail');
    expect(r.reason).toContain('模型对得上当时的计划，但分区或体块已改');
  });

  it('边界：空指令返回 ok:false；空读回正常出报告且全部缺失；阈值夹紧非法值', () => {
    const empty = sampleGeometry([]);
    expect(evaluateModelBackcheck({ frozen: empty, readback: [] })).toEqual({
      ok: false,
      note: '没有可回校的指令',
    });

    const frozen = sampleGeometry();
    const rEmptyReadback = evaluateModelBackcheck({ frozen, readback: [] });
    if (!rEmptyReadback.ok) throw new Error('unexpected');
    expect(rEmptyReadback.verdict).toBe('fail');
    expect(rEmptyReadback.missingCount).toBe(frozen.components.length);

    expect(clampBackcheckThresholds({ areaPct: 999, elevationMm: 1, redrawPct: -5 })).toEqual({
      areaPct: 50,
      heightPct: 5,
      coveragePct: 5,
      elevationMm: 5,
      redrawPct: 1,
    });
  });
});
