import { afterAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DeepenGeometrySchema,
  buildDeepenGeometry,
  fromPythonShape,
  renderDeepenGeometryMarkdown,
  type MassingBlock,
} from '@archai/core';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '../../scripts/deepen-export.mjs');
const TMP_DIR = mkdtempSync(join(tmpdir(), 'archai-deepen-geom-'));

afterAll(() => {
  rmSync(TMP_DIR, { recursive: true, force: true });
});

function makeBlock(overrides: Partial<MassingBlock> = {}): MassingBlock {
  return {
    id: 'b1',
    zone_id: 'z1',
    label: '观众厅',
    kind: 'volume',
    color: '#cbd8ec',
    ox: 2,
    oy: 3,
    w: 20,
    d: 15,
    mW: 20,
    mD: 15,
    mH: 7.2,
    layers: 2,
    floorH: 3.6,
    heights: [3.6, 3.6],
    baseElev: 0,
    slabThickness: 0.2,
    insets: [{ n: 0, s: 0, e: 0, w: 0 }, { n: 1, s: 1, e: 1, w: 1 }],
    levelId: 'L1',
    levelName: '±0.000',
    ...overrides,
  } as MassingBlock;
}

describe('buildDeepenGeometry', () => {
  it('确定性投影：整数 mm、Z-up、逐层退台楼板与稳定 id', () => {
    const input = {
      projectId: 3,
      projectName: '街角小剧场',
      zoningId: 10,
      massingId: 20,
      site: { width: 40, depth: 25, area: 1000 },
      blocks: [makeBlock()],
      levels: [{ id: 'L1', name: '±0.000', elevation: 0, kind: 'ground' as const, note: '' }],
    };
    const doc1 = buildDeepenGeometry(input);
    const doc2 = buildDeepenGeometry(input);

    expect(JSON.stringify(doc1)).toBe(JSON.stringify(doc2));
    expect(DeepenGeometrySchema.safeParse(doc1).success).toBe(true);
    expect(doc1.schema).toBe('archai-deepen/1');
    expect(doc1.units).toEqual({ length: 'mm', area: 'm2', angle: 'deg', upAxis: 'Z' });
    expect(doc1.provenance).toBe('unverified');

    const slab0 = doc1.components.find((c) => c.id === 'b1.slab.0')!;
    const slab1 = doc1.components.find((c) => c.id === 'b1.slab.1')!;
    const mass = doc1.components.find((c) => c.id === 'b1.mass')!;

    expect(slab0.width).toBe(20000);
    expect(slab0.depth).toBe(15000);
    expect(slab1.width).toBe(18000);
    expect(slab1.depth).toBe(13000);
    expect(slab1.elevation).toBe(3600);
    expect(mass.heightZ).toBe(7200);
    expect(mass.origin).toEqual([2000, 3000, 0]);
    expect(doc1.components.every((c) => c.type === 'mass' || c.type === 'slab')).toBe(true);

    // 同一份数据渲染 Markdown，数字必须一致
    const md = renderDeepenGeometryMarkdown(doc1);
    expect(md).toContain('b1.mass');
    expect(md).toContain('18000');
    expect(md).toContain('3600');
  });

  it('地下体块照常逐层出板且标高为负', () => {
    const doc = buildDeepenGeometry({
      projectId: 5,
      site: { width: 40, depth: 25, area: 1000 },
      blocks: [makeBlock({ id: 'u1', label: '地下排练', baseElev: -4.2, levelId: 'B1', layers: 1, heights: [4.2], mH: 4.2 })],
      levels: [{ id: 'B1', name: '-4.200', elevation: -4.2, kind: 'below', note: '' }],
    });
    const slab0 = doc.components.find((c) => c.id === 'u1.slab.0')!;
    expect(slab0.elevation).toBe(-4200);
    expect(slab0.origin[2]).toBe(-4200);
  });

  it('fromPythonShape 往返无损并通过 CLI --from-bridge', () => {
    const geom = buildDeepenGeometry({
      projectId: 7,
      projectName: '往返测试',
      site: { width: 40, depth: 25, area: 1000 },
      blocks: [makeBlock()],
      levels: [{ id: 'L1', name: '±0.000', elevation: 0, kind: 'ground', note: '' }],
    });
    const instruction = fromPythonShape(geom);
    expect(instruction.version).toBe('archai-deepen/1');
    expect(instruction.projectId).toBe('7');
    expect(instruction.blocks).toHaveLength(1);
    expect(instruction.blocks[0]!.floors).toHaveLength(2);

    const file = join(TMP_DIR, 'geom.json');
    writeFileSync(file, JSON.stringify(geom, null, 2), 'utf8');
    const res = spawnSync(process.execPath, [SCRIPT, file, '--from-bridge', '--check'], {
      encoding: 'utf8',
    });
    expect(res.status, `stdout=${res.stdout}\nstderr=${res.stderr}`).toBe(0);
    expect(res.stdout).toBe('');
  });
});
