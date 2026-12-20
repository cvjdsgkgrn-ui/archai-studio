import { describe, expect, it } from 'vitest';
import { SvgParseError, parseSvg } from '@archai/core';

describe('SVG 矢量底图解析', () => {
  it('按物理单位与 viewBox 换算 unitScale，并把 Y 轴翻成向上', () => {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="50mm" viewBox="0 0 100 50">
        <rect x="10" y="10" width="20" height="10" stroke="#dc2626" />
      </svg>
    `;
    const result = parseSvg(svg);
    expect(result.units).toBe('mm');
    expect(result.unitScale).toBeCloseTo(0.001, 8);
    expect(result.source.format).toBe('svg');
    expect(result.entities).toHaveLength(1);
    const rect = result.entities[0]!;
    expect(rect.closed).toBe(true);
    // y=10 (top) -> 50 - 10 = 40; y=20 (bottom) -> 50 - 20 = 30
    expect(rect.points).toEqual([
      { x: 10, y: 40 },
      { x: 30, y: 40 },
      { x: 30, y: 30 },
      { x: 10, y: 30 },
    ]);
    expect(result.bounds).toEqual({
      minX: 10,
      minY: 30,
      maxX: 30,
      maxY: 40,
      width: 20,
      height: 10,
    });
  });

  it('支持 <g> 图层分组、inkscape:label、隐藏层与嵌套 transform', () => {
    const svg = `
      <svg viewBox="0 0 100 100">
        <g id="roads" inkscape:label="道路红线" transform="translate(10, 20)" stroke="#2563eb">
          <line x1="0" y1="0" x2="30" y2="0" />
        </g>
        <g id="hidden-notes" display="none">
          <rect x="0" y="0" width="10" height="10" />
        </g>
      </svg>
    `;
    const result = parseSvg(svg);
    expect(result.layers.find((l) => l.name === '道路红线')).toMatchObject({
      visible: true,
      color: 5,
      entityCount: 1,
    });
    expect(result.layers.find((l) => l.name === 'hidden-notes')).toMatchObject({
      visible: false,
      entityCount: 1,
    });
    const line = result.entities.find((e) => e.layer === '道路红线')!;
    expect(line.points).toEqual([
      { x: 10, y: 80 },
      { x: 40, y: 80 },
    ]);
  });

  it('解析 path 命令（M/L/H/V/Z/C/Q/A 含紧凑 flag）与基本图形', () => {
    const svg = `
      <svg viewBox="0 0 200 200">
        <path d="M10 10 L50 10 H70 V40 Z" />
        <path d="M0 100 C20 80 40 80 60 100 Q80 120 100 100 a10,10 0 0120,0" />
        <circle cx="150" cy="50" r="10" />
        <ellipse cx="150" cy="150" rx="20" ry="10" />
        <polyline points="0,0 10,20 30,20" />
        <polygon points="5,5 15,5 10,15" />
      </svg>
    `;
    const result = parseSvg(svg);
    expect(result.entities).toHaveLength(6);
    expect(result.entities[0]!.closed).toBe(true);
    expect(result.entities[1]!.points.length).toBeGreaterThan(25);
    expect(result.entities[2]!.closed).toBe(true);
    expect(result.entities[3]!.closed).toBe(true);
    expect(result.entities[4]!.closed).toBe(false);
    expect(result.entities[5]!.closed).toBe(true);
  });

  it('剥离 script / style / defs / foreignObject，不产生脏几何', () => {
    const svg = `
      <svg viewBox="0 0 100 100">
        <script>alert("xss")</script>
        <defs><rect x="0" y="0" width="99" height="99" /></defs>
        <foreignObject width="50" height="50"><div xmlns="http://www.w3.org/1999/xhtml">hi</div></foreignObject>
        <line x1="0" y1="0" x2="10" y2="10" />
        <text x="5" y="5">label</text>
      </svg>
    `;
    const result = parseSvg(svg);
    expect(result.entities).toHaveLength(1);
    expect(result.entities[0]!.type).toBe('line');
    expect(result.source.warnings.join(' ')).toContain('TEXT');
  });

  it('无 <svg> 根节点时抛出 SvgParseError', () => {
    expect(() => parseSvg('<html><body>not svg</body></html>')).toThrow(SvgParseError);
  });

  it('顶点总量超预算时丢弃超限实体并记录 warning', () => {
    const svg = `
      <svg viewBox="0 0 100 100">
        <line x1="0" y1="0" x2="10" y2="0" />
        <line x1="0" y1="10" x2="10" y2="10" />
        <line x1="0" y1="20" x2="10" y2="20" />
      </svg>
    `;
    const result = parseSvg(svg, { maxTotalPoints: 4 });
    expect(result.entities).toHaveLength(2);
    expect(result.source.warnings.join(' ')).toContain('顶点总数');
  });
});
