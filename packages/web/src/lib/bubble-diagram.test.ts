import { describe, expect, it } from 'vitest';
import {
  relaxBubbleTopology,
  seedBubblesFromContext,
  solveBubblesToZones,
  type BubbleEdge,
  type BubbleNode,
} from './bubble-diagram.js';

describe('bubble-diagram', () => {
  it('支持不填面积的功能泡泡，自动均衡权重并求解出零重叠平面分区', () => {
    const nodes: BubbleNode[] = [
      { id: 'b1', label: '主展厅', area: 600, kind: 'volume', floors: 2, x: 25, y: 30, color: '#93c5fd' },
      { id: 'b2', label: '咖啡厅', area: null, kind: 'circulation', floors: 1, x: 75, y: 30, color: '#fcd34d' },
      { id: 'b3', label: '入口广场', area: null, kind: 'plaza', floors: 0, x: 50, y: 80, color: '#86efac' },
    ];
    const edges: BubbleEdge[] = [{ id: 'e1', fromId: 'b1', toId: 'b2', relation: 'strong' }];

    const solved = solveBubblesToZones(nodes, edges, 2400);
    expect(solved.zones).toHaveLength(3);
    expect(solved.programBindings['主展厅']).toEqual(['b1']);
    expect(solved.programBindings['咖啡厅']).toEqual(['b2']);
    expect(solved.analysis).toContain('强邻接');

    // 验证南侧泡泡（y=80）求解后的矩形中心仍在北侧泡泡（y=30）以南
    const plaza = solved.zones.find((z) => z.id === 'b3')!;
    const hall = solved.zones.find((z) => z.id === 'b1')!;
    expect(plaza.y + plaza.h / 2).toBeGreaterThan(hall.y + hall.h / 2);

    // 验证所有分区两两无重叠
    for (let i = 0; i < solved.zones.length; i += 1) {
      for (let j = i + 1; j < solved.zones.length; j += 1) {
        const a = solved.zones[i]!;
        const b = solved.zones[j]!;
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        expect(overlapX <= 0.01 || overlapY <= 0.01).toBe(true);
      }
    }
  });

  it('力学理顺会把强邻接泡泡拉近、把静噪隔离泡泡推远', () => {
    const nodes: BubbleNode[] = [
      { id: 'a', label: '大厅', area: 300, kind: 'circulation', floors: 1, x: 20, y: 50, color: '#93c5fd' },
      { id: 'b', label: '展厅', area: 300, kind: 'volume', floors: 2, x: 80, y: 50, color: '#86efac' },
      { id: 'c', label: '设备房', area: 200, kind: 'support', floors: 1, x: 30, y: 50, color: '#cbd5e1' },
    ];
    const edges: BubbleEdge[] = [
      { id: 'e1', fromId: 'a', toId: 'b', relation: 'strong' },
      { id: 'e2', fromId: 'a', toId: 'c', relation: 'avoid' },
    ];
    const relaxed = relaxBubbleTopology(nodes, edges, 60);
    const a = relaxed.find((n) => n.id === 'a')!;
    const b = relaxed.find((n) => n.id === 'b')!;
    const c = relaxed.find((n) => n.id === 'c')!;

    const distAB = Math.hypot(a.x - b.x, a.y - b.y);
    const distAC = Math.hypot(a.x - c.x, a.y - c.y);
    expect(distAB).toBeLessThan(60); // 从初始 60 拉近
    expect(distAC).toBeGreaterThan(15); // 从初始 10 推远
  });

  it('无任务书时也能给出默认初始泡泡种子，有任务书时优先承接任务书清单', () => {
    const fallback = seedBubblesFromContext(undefined, null);
    expect(fallback.nodes.length).toBeGreaterThanOrEqual(4);

    const fromBrief = seedBubblesFromContext(
      {
        id: 1,
        name: '文化馆',
        brief: '',
        site: '',
        archived: 0,
        created_at: null,
        updated_at: null,
        site_data: {
          brief_spec: {
            programs: [
              { name: '门厅', area: 250, floors: 1 },
              { name: '报告厅', area: 500, floors: 2 },
            ],
          },
        },
      },
      null,
    );
    expect(fromBrief.nodes.map((n) => n.label)).toEqual(['门厅', '报告厅']);
    expect(fromBrief.edges.length).toBe(1);
  });

  it('默认 organic 模式留出开放空间且 packed 模式仍可用', () => {
    const nodes: BubbleNode[] = [
      { id: 'n1', label: 'A', area: 300, kind: 'volume', floors: 2, x: 22, y: 28, color: '#93c5fd' },
      { id: 'n2', label: 'B', area: 300, kind: 'volume', floors: 2, x: 76, y: 30, color: '#86efac' },
      { id: 'n3', label: 'C', area: 200, kind: 'plaza', floors: 0, x: 50, y: 78, color: '#fcd34d' },
    ];
    const organic = solveBubblesToZones(nodes, [], 2400, { mode: 'organic' });
    const packed = solveBubblesToZones(nodes, [], 2400, { mode: 'packed' });
    const organicArea = organic.zones.reduce((s, z) => s + z.area, 0);
    const packedArea = packed.zones.reduce((s, z) => s + z.area, 0);
    expect(organicArea).toBeLessThan(packedArea);
    expect(organic.analysis).toContain('自由留白落位');
    expect(packed.analysis).toContain('铺满划分');
  });
});
