import { describe, expect, it } from 'vitest';
import {
  DxfParseError,
  parseDxf,
  vectorToWorld,
  worldToVector,
} from '@archai/core';

type Pair = [number, string];

function dxf(pairs: Pair[]): string {
  return [...pairs, [0, 'EOF'] as Pair].map(([code, value]) => `${code}\n${value}`).join('\n');
}

function sampleDxf(unitCode = 4): string {
  return dxf([
    [0, 'SECTION'], [2, 'HEADER'],
    [9, '$INSUNITS'], [70, String(unitCode)],
    [9, '$MEASUREMENT'], [70, '1'],
    [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'TABLES'],
    [0, 'TABLE'], [2, 'LAYER'], [70, '3'],
    [0, 'LAYER'], [2, 'A-WALL'], [70, '0'], [62, '3'], [6, 'CONTINUOUS'],
    [0, 'LAYER'], [2, 'A-HIDDEN'], [70, '0'], [62, '-2'], [6, 'CONTINUOUS'],
    [0, 'LAYER'], [2, '0'], [70, '0'], [62, '7'], [6, 'CONTINUOUS'],
    [0, 'ENDTAB'],
    [0, 'ENDSEC'],
    [0, 'SECTION'], [2, 'ENTITIES'],
    [0, 'LINE'], [8, 'A-WALL'], [10, '0'], [20, '0'], [30, '1'], [11, '100'], [21, '100'], [31, '1'],
    [0, 'LWPOLYLINE'], [8, 'A-WALL'], [90, '3'], [70, '1'], [38, '5'],
    [10, '0'], [20, '0'], [10, '10'], [20, '0'], [10, '10'], [20, '10'],
    [0, 'POLYLINE'], [8, 'A-WALL'], [70, '1'], [30, '2'],
    [0, 'VERTEX'], [8, 'A-WALL'], [10, '0'], [20, '0'],
    [0, 'VERTEX'], [8, 'A-WALL'], [10, '5'], [20, '5'],
    [0, 'VERTEX'], [8, 'A-WALL'], [10, '0'], [20, '10'],
    [0, 'SEQEND'],
    [0, 'CIRCLE'], [8, 'A-HIDDEN'], [10, '50'], [20, '50'], [40, '5'],
    [0, 'ARC'], [8, '0'], [10, '0'], [20, '0'], [40, '10'], [50, '0'], [51, '90'],
    [0, 'POINT'], [8, '0'], [10, '2'], [20, '3'],
    [0, 'INSERT'], [8, '0'], [2, 'BLOCK'], [10, '0'], [20, '0'],
    [0, 'ENDSEC'],
  ]);
}

describe('DXF 解析', () => {
  it('读取 $INSUNITS 并给出 mm 到 m 的换算', () => {
    const result = parseDxf(sampleDxf(4));
    expect(result.units).toBe('mm');
    expect(result.unitScale).toBeCloseTo(0.001, 8);
    expect(result.source.units).toBe('mm');
    expect(result.source.unitScale).toBeCloseTo(0.001, 8);
  });

  it('解析 LINE / LWPOLYLINE / POLYLINE / CIRCLE / ARC / POINT 和图层表', () => {
    const result = parseDxf(sampleDxf(6));
    expect(result.entities.map((entity) => entity.type)).toEqual([
      'line', 'polyline', 'polyline', 'polyline', 'polyline', 'point',
    ]);
    expect(result.source.counts).toEqual(
      expect.arrayContaining([
        { type: 'LINE', count: 1 },
        { type: 'LWPOLYLINE', count: 1 },
        { type: 'POLYLINE', count: 1 },
        { type: 'CIRCLE', count: 1 },
        { type: 'ARC', count: 1 },
        { type: 'POINT', count: 1 },
        { type: 'INSERT', count: 1 },
      ]),
    );
    expect(result.bounds.minX).toBe(0);
    expect(result.bounds.minY).toBe(0);
    expect(result.bounds.maxX).toBeGreaterThanOrEqual(100);
    expect(result.bounds.maxY).toBeGreaterThanOrEqual(100);
  });

  it('保留 DXF 图层颜色和关闭状态，并统计每个图层的实体数', () => {
    const result = parseDxf(sampleDxf(6));
    const wall = result.layers.find((layer) => layer.name === 'A-WALL');
    const hidden = result.layers.find((layer) => layer.name === 'A-HIDDEN');
    expect(wall).toMatchObject({ color: 3, visible: true, entityCount: 3 });
    expect(hidden).toMatchObject({ color: -2, visible: false, entityCount: 1 });
    expect(result.layers.find((layer) => layer.name === '0')).toMatchObject({
      color: 7,
      entityCount: 2,
    });
  });

  it('INSERT 不展开，但明确写进 warnings 和 counts', () => {
    const result = parseDxf(sampleDxf(6));
    expect(result.source.warnings.join(' ')).toContain('INSERT');
    expect(result.source.counts).toEqual(
      expect.arrayContaining([{ type: 'INSERT', count: 1 }]),
    );
  });

  it('未声明单位时按 1 图形单位 = 1 m 并提示核对比例', () => {
    const result = parseDxf(sampleDxf(0));
    expect(result.units).toBe('unitless');
    expect(result.unitScale).toBe(1);
    expect(result.source.warnings.join(' ')).toContain('$INSUNITS');
  });

  it('坏组码直接失败，不返回半份几何', () => {
    expect(() => parseDxf('0\nSECTION\n2\nENTITIES\nBAD\nLINE')).toThrow(DxfParseError);
  });

  it('bulge 在解析阶段展开成折线', () => {
    const result = parseDxf(dxf([
      [0, 'SECTION'], [2, 'ENTITIES'],
      [0, 'LWPOLYLINE'], [8, '0'], [70, '0'],
      [10, '0'], [20, '0'], [42, '1'],
      [10, '100'], [20, '0'],
      [0, 'ENDSEC'],
    ]));
    expect(result.entities).toHaveLength(1);
    const points = result.entities[0]!.points;
    expect(points.length).toBeGreaterThan(20);
    expect(points[0]).toEqual({ x: 0, y: 0 });
    expect(points.at(-1)).toEqual({ x: 100, y: 0 });
    expect(Math.min(...points.map((point) => point.y))).toBeLessThan(-40);
  });

  it('闭合 LWPOLYLINE 的末边 bulge 也要展开，而不是用直线封口', () => {
    const result = parseDxf(dxf([
      [0, 'SECTION'], [2, 'ENTITIES'],
      [0, 'LWPOLYLINE'], [8, '0'], [70, '1'],
      [10, '0'], [20, '0'],
      [10, '100'], [20, '0'],
      [10, '100'], [20, '100'], [42, '1'],
      [0, 'ENDSEC'],
    ]));
    expect(result.entities).toHaveLength(1);
    const entity = result.entities[0]!;
    expect(entity.closed).toBe(true);
    // 末边是 (100,100)->(0,0) 的圆弧；至少要展开出中间点，不能只剩 3 个角点。
    expect(entity.points.length).toBeGreaterThan(3);
    expect(entity.points[0]).toEqual({ x: 0, y: 0 });
    // 闭合路径不重复首点；最后一点应在从 (100,100) 回 (0,0) 的弧上，不能是原点。
    expect(entity.points.at(-1)).not.toEqual({ x: 0, y: 0 });
  });

  it('冻结图层（flags bit 1）不显示，关闭颜色仍按负色处理', () => {
    const result = parseDxf(dxf([
      [0, 'SECTION'], [2, 'TABLES'],
      [0, 'TABLE'], [2, 'LAYER'], [70, '1'],
      [0, 'LAYER'], [2, 'A-FROZEN'], [70, '1'], [62, '3'],
      [0, 'LAYER'], [2, 'A-OFF'], [70, '0'], [62, '-2'],
      [0, 'ENDTAB'],
      [0, 'ENDSEC'],
      [0, 'SECTION'], [2, 'ENTITIES'],
      [0, 'POINT'], [8, 'A-FROZEN'], [10, '0'], [20, '0'],
      [0, 'POINT'], [8, 'A-OFF'], [10, '1'], [20, '1'],
      [0, 'ENDSEC'],
    ]));
    expect(result.layers.find((layer) => layer.name === 'A-FROZEN')?.visible).toBe(false);
    expect(result.layers.find((layer) => layer.name === 'A-OFF')?.visible).toBe(false);
  });

  it('顶点总量超过预算时整条实体丢弃并给出 warning', () => {
    const result = parseDxf(
      dxf([
        [0, 'SECTION'], [2, 'ENTITIES'],
        [0, 'LINE'], [8, '0'], [10, '0'], [20, '0'], [11, '1'], [21, '0'],
        [0, 'LINE'], [8, '0'], [10, '2'], [20, '0'], [11, '3'], [21, '0'],
        [0, 'LINE'], [8, '0'], [10, '4'], [20, '0'], [11, '5'], [21, '0'],
        [0, 'ENDSEC'],
      ]),
      { maxTotalPoints: 4 },
    );
    expect(result.entities).toHaveLength(2);
    expect(result.source.warnings.join(' ')).toContain('顶点总数');
  });
});

describe('矢量图层变换', () => {
    const layer = {
      width: 1,
      height: 1,
      transform: { scale: 0.001, rotation: 90, tx: 10, ty: 20 },
      vectors: [],
    };
  it('矢量源坐标按 y 向上的顺时针旋转映射到世界', () => {
    expect(vectorToWorld({ x: 1, y: 0 }, layer).x).toBeCloseTo(10, 8);
    expect(vectorToWorld({ x: 1, y: 0 }, layer).y).toBeCloseTo(19.999, 8);
  });

  it('worldToVector 是 vectorToWorld 的逆变换', () => {
    const source = { x: 12.5, y: -3.25 };
    const world = vectorToWorld(source, layer);
    expect(worldToVector(world, layer).x).toBeCloseTo(source.x, 8);
    expect(worldToVector(world, layer).y).toBeCloseTo(source.y, 8);
  });
});
