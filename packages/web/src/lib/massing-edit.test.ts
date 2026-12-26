import { describe, expect, it } from 'vitest';
import {
  alignBlocks,
  computeLiveMetrics,
  createNewBlock,
  distributeBlocks,
  duplicateBlock,
  ensureBlockPolygon,
  insertPolygonVertex,
  moveBlock,
  movePolygonVertex,
  nudgeBlockRotation,
  pushPullBlockHeight,
  removePolygonVertex,
  resizeBlockEdge,
  snapValue,
} from './massing-edit.js';
import type { MassingBlock } from './types.js';

function sampleBlock(over: Partial<MassingBlock> = {}): MassingBlock {
  return {
    id: 'b1',
    label: '主展厅',
    kind: 'volume',
    mW: 20,
    mD: 12,
    ox: 10,
    oy: 8,
    layers: 3,
    floorH: 4,
    heights: [4, 4, 4],
    mH: 12,
    baseElev: 0,
    color: '#a3b9dc',
    note: '',
    ...over,
  };
}

describe('massing-edit 三维直接塑形纯函数', () => {
  it('snapValue 按指定网格吸附并支持自由模式', () => {
    expect(snapValue(10.34, 0.5)).toBe(10.5);
    expect(snapValue(10.34, 1)).toBe(10);
    expect(snapValue(10.34, 0)).toBe(10.34);
  });

  it('moveBlock 平移矩形与多边形体块并夹紧在基地红线内', () => {
    const polyBlock = sampleBlock({
      polygon: [
        { x: 10, y: 8 },
        { x: 30, y: 8 },
        { x: 30, y: 20 },
        { x: 10, y: 20 },
      ],
    });
    const moved = moveBlock(polyBlock, 5.2, 3.8, 60, 40, 0.5);
    expect(moved.ox).toBe(15);
    expect(moved.oy).toBe(12);
    expect(moved.polygon?.[0]).toEqual({ x: 15, y: 12 });

    const clamped = moveBlock(polyBlock, 100, -50, 60, 40, 1);
    expect(clamped.ox).toBe(40);
    expect(clamped.oy).toBe(0);
  });

  it('resizeBlockEdge 拉伸四边并保持最小 2m 且同步映射多边形', () => {
    const b = sampleBlock();
    const wider = resizeBlockEdge(b, 'east', 4.3, 60, 40, 0.5);
    expect(wider.mW).toBe(24.5);
    expect(wider.ox).toBe(10);

    const westPull = resizeBlockEdge(b, 'west', -2, 60, 40, 0.5);
    expect(westPull.ox).toBe(8);
    expect(westPull.mW).toBe(22);

    const minClamped = resizeBlockEdge(b, 'south', -50, 60, 40, 0.5);
    expect(minClamped.mD).toBe(2);
  });

  it('pushPullBlockHeight 支持按层增减与连续调层高两种模式', () => {
    const b = sampleBlock();
    const taller = pushPullBlockHeight(b, 8.2, 'layers');
    expect(taller.layers).toBe(5);
    expect(taller.mH).toBe(20);

    const tallerFloor = pushPullBlockHeight(b, 3, 'floorH');
    expect(tallerFloor.layers).toBe(3);
    expect(tallerFloor.floorH).toBe(5);
    expect(tallerFloor.mH).toBe(15);
  });

  it('createNewBlock、duplicateBlock 与 computeLiveMetrics 准确联动', () => {
    const b1 = sampleBlock();
    const b2 = createNewBlock([b1], 60, 40);
    expect(b2.mW).toBeGreaterThanOrEqual(4);
    expect(b2.layers).toBe(3);

    const copy = duplicateBlock(b1, 60, 40);
    expect(copy.id).not.toBe(b1.id);
    expect(copy.ox).toBe(12);

    const metrics = computeLiveMetrics([b1], 2400);
    expect(metrics.footprint).toBe(240);
    expect(metrics.gfa).toBe(720);
    expect(metrics.far).toBe(0.3);
    expect(metrics.maxHeight).toBe(12);
  });

  it('ensureBlockPolygon、movePolygonVertex、insertPolygonVertex 与 removePolygonVertex 协同塑形', () => {
    const rect = sampleBlock();
    const poly = ensureBlockPolygon(rect);
    expect(poly.polygon).toEqual([
      { x: 10, y: 8 },
      { x: 30, y: 8 },
      { x: 30, y: 20 },
      { x: 10, y: 20 },
    ]);

    // 边 1（东边）中点加点
    const added = insertPolygonVertex(poly, 1);
    expect(added.polygon).toHaveLength(5);
    expect(added.polygon?.[2]).toEqual({ x: 30, y: 14 });

    // 把新增顶点往里拖出凹口，包围盒与吸附同步更新
    const concave = movePolygonVertex(added, 2, 22.3, 14.2, 60, 40, 0.5);
    expect(concave.polygon?.[2]).toEqual({ x: 22.5, y: 14 });
    expect(concave.mW).toBe(20);
    expect(concave.mD).toBe(12);

    // 往外拖大轮廓，同步更新 ox/oy/mW/mD
    const stretched = movePolygonVertex(concave, 1, 36, 4, 60, 40, 1);
    expect(stretched.oy).toBe(4);
    expect(stretched.mW).toBe(26);
    expect(stretched.mD).toBe(16);

    // 删除顶点：5 → 4 → 3 → 拒绝继续删（保底 ≥ 3 顶点）
    const d4 = removePolygonVertex(stretched, 2);
    expect(d4.polygon).toHaveLength(4);
    const d3 = removePolygonVertex(d4, 0);
    expect(d3.polygon).toHaveLength(3);
    const d2 = removePolygonVertex(d3, 0);
    expect(d2).toBe(d3);
  });

  it('movePolygonVertex 拒绝退化为面积或宽深不足 2m 的无效轮廓', () => {
    const tri = sampleBlock({
      polygon: [
        { x: 10, y: 10 },
        { x: 12, y: 10 },
        { x: 12, y: 12 },
      ],
      ox: 10,
      oy: 10,
      mW: 2,
      mD: 2,
    });
    const collapsed = movePolygonVertex(tri, 0, 11.5, 10, 60, 40, 0.5);
    expect(collapsed).toBe(tri);
  });

  it('nudgeBlockRotation 按增量旋转并折返在 (-180, 180] 区间', () => {
    const b = sampleBlock({ rotDeg: 170 });
    expect(nudgeBlockRotation(b, 15).rotDeg).toBe(-175);
    expect(nudgeBlockRotation(sampleBlock({ rotDeg: -175 }), -10).rotDeg).toBe(175);
    expect(nudgeBlockRotation(b, 0)).toBe(b);
  });

  it('alignBlocks 支持多选体块按西/东/中轴与北/南对齐并保持在场地内', () => {
    const b1 = sampleBlock({ id: 'b1', ox: 4, oy: 6, mW: 10, mD: 10 });
    const b2 = sampleBlock({ id: 'b2', ox: 20, oy: 18, mW: 14, mD: 8 });
    const b3 = sampleBlock({ id: 'b3', ox: 40, oy: 2, mW: 8, mD: 8 });

    const westAligned = alignBlocks([b1, b2, b3], ['b1', 'b2'], 'west', 60, 40, 0.5);
    expect(westAligned[0]?.ox).toBe(4);
    expect(westAligned[1]?.ox).toBe(4);
    expect(westAligned[2]?.ox).toBe(40); // 未选中不受影响

    const northAligned = alignBlocks([b1, b2, b3], ['b1', 'b2'], 'north', 60, 40, 0.5);
    expect(northAligned[0]?.oy).toBe(6);
    expect(northAligned[1]?.oy).toBe(6);

    const centerXAligned = alignBlocks([b1, b2], ['b1', 'b2'], 'centerX', 60, 40, 0.5);
    // b1..b2 外接框 x=[4, 34]，中轴 19 -> b1 ox=14 (w=10), b2 ox=12 (w=14)
    expect(centerXAligned[0]?.ox).toBe(14);
    expect(centerXAligned[1]?.ox).toBe(12);
  });

  it('distributeBlocks 对 3 个及以上体块保持首尾固定、中间等间距分布', () => {
    const b1 = sampleBlock({ id: 'b1', ox: 0, oy: 5, mW: 10, mD: 8 });
    const b2 = sampleBlock({ id: 'b2', ox: 12, oy: 5, mW: 10, mD: 8 });
    const b3 = sampleBlock({ id: 'b3', ox: 40, oy: 5, mW: 10, mD: 8 });
    // 总跨度 0..50，总宽 30，净间距 (50-30)/2 = 10 -> b2 应移至 ox=20
    const distX = distributeBlocks([b1, b2, b3], ['b1', 'b2', 'b3'], 'x', 60, 40, 0.5);
    expect(distX[0]?.ox).toBe(0);
    expect(distX[1]?.ox).toBe(20);
    expect(distX[2]?.ox).toBe(40);
  });
});
