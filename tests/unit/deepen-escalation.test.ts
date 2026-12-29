import { describe, expect, it } from 'vitest';
import {
  ESCALATION_COMPONENT_LIMIT_MS,
  ESCALATION_ROUND_LIMIT_MS,
  buildDeepenGeometry,
  evaluateEscalation,
  evaluateModelBackcheck,
  type MassingBlock,
} from '@archai/core';

function baseReport(fail = false) {
  const frozen = buildDeepenGeometry({
    projectId: 1,
    site: { width: 40, depth: 25, area: 1000 },
    blocks: [
      {
        id: 'b1',
        zone_id: 'z1',
        label: '门厅',
        kind: 'volume',
        color: '#cbd8ec',
        ox: 0,
        oy: 0,
        w: 10,
        d: 10,
        mW: 10,
        mD: 10,
        mH: 3.6,
        layers: 1,
        floorH: 3.6,
        heights: [3.6],
        baseElev: 0,
        slabThickness: 0.2,
        insets: [{ n: 0, s: 0, e: 0, w: 0 }],
        levelId: 'L1',
        levelName: '±0.000',
      } as MassingBlock,
    ],
    levels: [{ id: 'L1', name: '±0.000', elevation: 0, kind: 'ground', note: '' }],
  });
  const readback = fail
    ? []
    : frozen.components.map((c) => ({
        id: c.id,
        type: c.type,
        name: c.name,
        elevation: c.elevation,
        width: c.width,
        depth: c.depth,
        ...(c.heightZ !== undefined ? { heightZ: c.heightZ } : {}),
        ...(c.thickness !== undefined ? { thickness: c.thickness } : {}),
        origin: c.origin,
      }));
  const res = evaluateModelBackcheck({ frozen, readback });
  if (!res.ok) throw new Error('expected ok');
  return res;
}

describe('evaluateEscalation (#41 转人工双阈值与熔断)', () => {
  it('质量通过且未超时 → done，无留痕', () => {
    const dec = evaluateEscalation({
      projectId: 1,
      report: baseReport(false),
      elapsedMs: 1200,
      maxComponentElapsedMs: 600,
    });
    expect(dec.triggered).toBe(false);
    expect(dec.stageStatus).toBe('done');
    expect(dec.autoDeepenPaused).toBe(false);
    expect(dec.chainEntry).toBeNull();
  });

  it('单构件 > 15 分钟 或 整轮 > 2 小时 → 即使几何通过也转 needs-human', () => {
    const byComp = evaluateEscalation({
      projectId: 1,
      report: baseReport(false),
      maxComponentElapsedMs: ESCALATION_COMPONENT_LIMIT_MS + 1,
    });
    expect(byComp.triggered).toBe(true);
    expect(byComp.stageStatus).toBe('needs-human');
    expect(byComp.reasons[0]).toContain('15 分钟');

    const byRound = evaluateEscalation({
      projectId: 1,
      report: baseReport(false),
      elapsedMs: ESCALATION_ROUND_LIMIT_MS + 1,
    });
    expect(byRound.triggered).toBe(true);
    expect(byRound.reasons[0]).toContain('2 小时');
  });

  it('连续 2 轮触发 → autoDeepenPaused 熔断，并生成人工作业单与思维链条目', () => {
    const first = evaluateEscalation({
      projectId: 1,
      report: baseReport(true),
      priorConsecutiveFailures: 0,
      modelPath: 'C:\\ArchAI-Worker\\runs\\r1\\model.skp',
    });
    expect(first.consecutiveFailures).toBe(1);
    expect(first.autoDeepenPaused).toBe(false);
    expect(first.chainEntry?.body).toContain('model.skp');
    expect(first.manualWorkOrderMd).toContain('人工作业单');

    const second = evaluateEscalation({
      projectId: 1,
      report: baseReport(true),
      priorConsecutiveFailures: first.consecutiveFailures,
    });
    expect(second.consecutiveFailures).toBe(2);
    expect(second.autoDeepenPaused).toBe(true);
    expect(second.chainEntry?.title).toContain('暂停自动深化');

    const recovered = evaluateEscalation({
      projectId: 1,
      report: baseReport(false),
      priorConsecutiveFailures: second.consecutiveFailures,
    });
    expect(recovered.stageStatus).toBe('done');
    expect(recovered.consecutiveFailures).toBe(0);
    expect(recovered.autoDeepenPaused).toBe(false);
  });
});
