import { describe, expect, it } from 'vitest';
import {
  buildAxo,
  buildFacade,
  buildObjEnvelope,
  buildObjPerFloor,
  buildRules,
  buildSection,
  deriveBlocks,
  ensureCcw,
  footprintOf,
  gfaOf,
  insetPolygon,
  normalizeBlocks,
  polygonArea,
  signedPolygonArea,
  sliceBlocks,
  toDxf,
  toIfc,
  triangulatePolygon,
} from '@archai/core';

/** L 形 6 顶点多边形（米制，外接框 [0, 20] × [0, 20]，切掉右上 10×10，真实面积 300 ㎡）。 */
const L_POLY_M = [
  { x: 0, y: 0 },
  { x: 20, y: 0 },
  { x: 20, y: 10 },
  { x: 10, y: 10 },
  { x: 10, y: 20 },
  { x: 0, y: 20 },
];

describe('多边形体块 · 挤压、退台与导出', () => {
  it('耳切三角化对凹 L 形多边形精确守恒面积且无翻转三角形', () => {
    // 故意传顺时针输入，验证 ensureCcw 会翻转回正面积
    const cw = [...L_POLY_M].reverse();
    expect(signedPolygonArea(cw)).toBeLessThan(0);

    const ccw = ensureCcw(cw);
    expect(signedPolygonArea(ccw)).toBeCloseTo(300, 4);

    const tris = triangulatePolygon(ccw);
    expect(tris.length).toBe(ccw.length - 2);

    let sum = 0;
    for (const [a, b, c] of tris) {
      const p1 = ccw[a]!;
      const p2 = ccw[b]!;
      const p3 = ccw[c]!;
      const area = ((p2.x - p1.x) * (p3.y - p1.y) - (p2.y - p1.y) * (p3.x - p1.x)) / 2;
      expect(area).toBeGreaterThan(0);
      sum += area;
    }
    expect(sum).toBeCloseTo(300, 4);
  });

  it('deriveBlocks 与 normalizeBlocks 透传多边形分区并保持矩形无 polygon 字段', () => {
    const zoning = {
      site_w: 60,
      site_d: 40,
      site_area: 2400,
      zones: [
        {
          id: 'z-l',
          label: '主剧场',
          kind: 'volume',
          floors: 2,
          x: 0,
          y: 0,
          w: 50,
          h: 50,
          // 0–100 坐标下的 L 形（对应米制 30×20 外接框切掉 15×10 = 450 ㎡）
          polygon: [
            { x: 0, y: 0 },
            { x: 50, y: 0 },
            { x: 50, y: 25 },
            { x: 25, y: 25 },
            { x: 25, y: 50 },
            { x: 0, y: 50 },
          ],
        },
        {
          id: 'z-rect',
          label: '辅助用房',
          kind: 'support',
          floors: 1,
          x: 60,
          y: 50,
          w: 30,
          h: 40,
        },
      ],
    };

    const derived = deriveBlocks(zoning);
    const blocks = normalizeBlocks(derived.blocks, derived.site);
    expect(blocks).toHaveLength(2);

    const lBlock = blocks[0]!;
    expect(lBlock.polygon).toBeDefined();
    expect(lBlock.polygon!.length).toBe(6);
    expect(polygonArea(lBlock.polygon!)).toBeCloseTo(450, 1);

    const rectBlock = blocks[1]!;
    expect('polygon' in rectBlock).toBe(false);
  });

  it('逐层退台按真实多边形缩放并精确计算 footprint / GFA / FAR', () => {
    const site = { width: 40, depth: 40, area: 1600 };
    const block = normalizeBlocks(
      [
        {
          id: 'b1',
          label: 'L形展厅',
          kind: 'volume',
          mW: 20,
          mD: 20,
          ox: 0,
          oy: 0,
          layers: 2,
          floorH: 4,
          insets: [
            { n: 0, s: 0, e: 0, w: 0 },
            { n: 2, s: 2, e: 2, w: 2 },
          ],
          polygon: L_POLY_M,
        },
      ],
      site,
    )[0]!;

    const fp0 = footprintOf(block, 0);
    const fp1 = footprintOf(block, 1);
    expect(fp0.area).toBeCloseTo(300, 1);
    expect(fp0.polygon).toHaveLength(6);

    // 二层四边各收进 2m：20×20 → 16×16，面积缩为 300 × (16/20)^2 = 192 ㎡
    expect(fp1.area).toBeCloseTo(192, 1);
    expect(fp1.polygon).toHaveLength(6);

    const directInset = insetPolygon(
      L_POLY_M,
      { ox: 0, oy: 0, mW: 20, mD: 20 },
      { n: 2, s: 2, e: 2, w: 2 },
    );
    expect(polygonArea(directInset)).toBeCloseTo(192, 1);

    const gfa = gfaOf(block);
    expect(gfa.prism).toBeCloseTo(600, 1);
    expect(gfa.actual).toBeCloseTo(492, 1);
    expect(gfa.setback).toBe(true);

    const rules = buildRules([block], site, 'L形测试');
    expect(rules.summary.footprint).toBeCloseTo(300, 1);
    expect(rules.summary.gfa).toBeCloseTo(492, 1);
    expect(rules.summary.far).toBeCloseTo(492 / 1600, 2);
  });

  it('OBJ（逐层与包络）、轴测 SVG 与 DXF 均按多边形真实轮廓输出', () => {
    const site = { width: 40, depth: 40, area: 1600 };
    const block = normalizeBlocks(
      [
        {
          id: 'b1',
          label: 'L形展厅',
          kind: 'volume',
          mW: 20,
          mD: 20,
          ox: 0,
          oy: 0,
          layers: 2,
          floorH: 4,
          insets: [
            { n: 0, s: 0, e: 0, w: 0 },
            { n: 2, s: 2, e: 2, w: 2 },
          ],
          polygon: L_POLY_M,
        },
      ],
      site,
    )[0]!;

    // 1. 逐层 OBJ：site_boundary 4 点 + 每层 12 点 × 2 层 = 28 顶点；每层 4+4 盖面 + 6 侧面 = 14 面 × 2 层 = 28 面
    const obj = buildObjPerFloor([block], site, 'L形测试');
    const vLines = obj.split('\n').filter((l) => l.startsWith('v '));
    const fLines = obj.split('\n').filter((l) => l.startsWith('f '));
    expect(vLines).toHaveLength(4 + 12 * 2);
    expect(fLines).toHaveLength(14 * 2);
    expect(obj).toContain('多边形（6 顶点）');
    for (const fl of fLines) {
      const idxs = fl.slice(2).trim().split(/\s+/).map(Number);
      for (const idx of idxs) {
        expect(idx).toBeGreaterThanOrEqual(5);
        expect(idx).toBeLessThanOrEqual(vLines.length);
      }
    }

    // 2. 包络 OBJ：site_boundary 4 点 + 12 点 = 16 顶点，14 面
    const env = buildObjEnvelope([block], site, 'L形测试');
    expect(env.split('\n').filter((l) => l.startsWith('v '))).toHaveLength(4 + 12);
    expect(env.split('\n').filter((l) => l.startsWith('f '))).toHaveLength(14);

    // 3. 轴测 SVG：无 NaN，含顶面多边形
    const axo = buildAxo([block], site, 'L形测试');
    expect(axo).toContain('<svg');
    expect(axo).not.toContain('NaN');
    expect(axo).toContain('L形展厅 · 2F');

    // 4. DXF：输出 6 顶点闭合 LWPOLYLINE（90\n6），z 恒 0
    const dxf = toDxf({ blocks: [block] }, { w: 40, d: 40 });
    expect(dxf).toContain('AcDbPolyline');
    expect(dxf).toContain('90\n6\n70\n1\n38\n0\n39\n0');
    expect(dxf).toContain('A-MASS-F1');
    expect(dxf).toContain('A-MASS-F2');
  });

  it('IFC4 对多边形体块输出闭合 7 点 IFCPOLYLINE 与真实逐层面积', () => {
    const site = { width: 40, depth: 40, area: 1600 };
    const block = normalizeBlocks(
      [
        {
          id: 'b1',
          label: 'L形展厅',
          kind: 'volume',
          mW: 20,
          mD: 20,
          ox: 0,
          oy: 0,
          layers: 2,
          floorH: 4,
          insets: [
            { n: 0, s: 0, e: 0, w: 0 },
            { n: 2, s: 2, e: 2, w: 2 },
          ],
          polygon: L_POLY_M,
        },
      ],
      site,
    )[0]!;

    const ifc = toIfc({ blocks: [block] }, { name: 'L形IFC' });
    const polyLines = ifc.split('\n').filter((l) => l.includes('IFCPOLYLINE('));
    expect(polyLines).toHaveLength(2);
    // 6 顶点闭合多边形在 STEP IFCPOLYLINE 中应包含 7 个点引用（首尾闭合）
    for (const pl of polyLines) {
      const refs = pl.match(/#\d+/g) ?? [];
      // 含行首实体号 #N + 7 个点引用 = 8 个 #数字
      expect(refs).toHaveLength(8);
    }
    expect(ifc).toContain('IFCAREAMEASURE(300.0000)');
    expect(ifc).toContain('IFCAREAMEASURE(192.0000)');
  });

  it('剖面切线对 L 形与 U 形体块精确求交（不按外接矩形多画实体）', () => {
    const site = { width: 40, depth: 40, area: 1600 };
    const lBlock = normalizeBlocks(
      [
        {
          id: 'b-l',
          label: 'L形主楼',
          kind: 'volume',
          mW: 20,
          mD: 20,
          ox: 0,
          oy: 0,
          layers: 1,
          floorH: 4,
          polygon: L_POLY_M,
        },
      ],
      site,
    )[0]!;

    // x = 5 切在 L 形左翼，进深应为 20 m
    const leftCut = sliceBlocks([lBlock], site, { direction: 'ns', axis: 'x', at: 5 });
    expect(leftCut[0]!.slices).toHaveLength(1);
    expect(leftCut[0]!.slices[0]!.x0).toBeCloseTo(0, 2);
    expect(leftCut[0]!.slices[0]!.x1).toBeCloseTo(20, 2);

    // x = 15 切在 L 形右翼（右上角已切掉），进深只能是 10 m，不能按外接框给 20 m
    const rightCut = sliceBlocks([lBlock], site, { direction: 'ns', axis: 'x', at: 15 });
    expect(rightCut[0]!.slices).toHaveLength(1);
    expect(rightCut[0]!.slices[0]!.x0).toBeCloseTo(0, 2);
    expect(rightCut[0]!.slices[0]!.x1).toBeCloseTo(10, 2);

    // U 形体块（中间 [6, 14] × [6, 20] 为内院）：沿 y = 12 横切应切出左右两翼两段实体
    const uPoly = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 14, y: 20 },
      { x: 14, y: 6 },
      { x: 6, y: 6 },
      { x: 6, y: 20 },
      { x: 0, y: 20 },
    ];
    const uBlock = normalizeBlocks(
      [
        {
          id: 'b-u',
          label: 'U形院落',
          kind: 'volume',
          mW: 20,
          mD: 20,
          ox: 0,
          oy: 0,
          layers: 2,
          floorH: 3.6,
          polygon: uPoly,
        },
      ],
      site,
    )[0]!;

    const uSlices = sliceBlocks([uBlock], site, { direction: 'ew', axis: 'z', at: 12 });
    // 2 层 × 每层 2 翼 = 4 段剖面实体
    expect(uSlices[0]!.slices).toHaveLength(4);
    const f1Spans = uSlices[0]!.slices.filter((s) => s.floor === 1);
    expect(f1Spans.map((s) => [s.x0, s.x1])).toEqual([
      [0, 6],
      [14, 20],
    ]);

    const sec = buildSection([uBlock], site, 'U形剖面', {
      direction: 'ew',
      cut: { direction: 'ew', axis: 'z', at: 12 },
    });
    expect(sec.svg).toContain('<svg');
    expect(sec.svg).not.toContain('NaN');
  });

  it('参数化表皮沿多边形真实外墙边生成（不包在虚空缺角上）', () => {
    const site = { width: 40, depth: 40, area: 1600 };
    const block = normalizeBlocks(
      [
        {
          id: 'b-l',
          label: 'L形展厅',
          kind: 'volume',
          mW: 20,
          mD: 20,
          ox: 0,
          oy: 0,
          layers: 1,
          floorH: 4,
          polygon: L_POLY_M,
        },
      ],
      site,
    )[0]!;

    const facade = buildFacade(block, { style: 'fin', sp: 2, dmax: 0.8 });
    expect(facade.facesCount).toBeGreaterThan(0);

    // 确认没有任何表皮顶点跑到被切掉的右上虚空角 (x > 13 && y > 13)
    const phantomHits = facade.faces.flat().filter((pt) => pt.x > 13 && pt.y > 13);
    expect(phantomHits).toHaveLength(0);

    // 确认内凹折角边 (x = 10, y ∈ [10, 20] 或 y = 10, x ∈ [10, 20]) 上确实生成了鳍片
    const innerEdgeHits = facade.faces
      .flat()
      .filter((pt) => (Math.abs(pt.x - 10) < 1 && pt.y > 11) || (Math.abs(pt.y - 10) < 1 && pt.x > 11));
    expect(innerEdgeHits.length).toBeGreaterThan(0);
  });
});
