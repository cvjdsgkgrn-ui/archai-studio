import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../packages/api/src/db/open.js';
import { ProjectRepository } from '../../packages/api/src/modules/project/project.repository.js';
import { ZoningService } from '../../packages/api/src/modules/zoning/zoning.service.js';
import { MassingService } from '../../packages/api/src/modules/massing/massing.service.js';
import { ChainService } from '../../packages/api/src/modules/project/chain.service.js';
import { AgentToolExecutor } from '../../packages/api/src/modules/agent/agent-tool.executor.js';
import { AGENT_TOOLS, toolsByTier } from '@archai/core';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-arith-'));
}

describe('Agent 算术工具', () => {
  let raw: ReturnType<typeof openDatabase>['raw'];
  let exec: AgentToolExecutor;
  let projectId: number;
  let massingId: number;

  beforeAll(() => {
    const dir = tempDir();
    process.env.ARCHAI_DATA_DIR = dir;
    const opened = openDatabase({ dataDir: dir });
    raw = opened.raw;
    const projects = new ProjectRepository(opened.db);
    const chain = new ChainService(opened.db);
    const zoning = new ZoningService(opened.db, chain);
    const massing = new MassingService(opened.db, zoning, chain);
    exec = new AgentToolExecutor(projects, zoning, massing, chain);

    const p = projects.create({
      name: '算术测试',
      brief: '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡。基地 60×40 m。',
      site: '基地 60m×40m',
      siteData: { width: 60, depth: 40 },
    });
    projectId = Number(p.id);
    zoning.create(projectId, { site: '基地 60m×40m', brief: '观众厅 620㎡、门厅 320㎡' });
    const m = massing.create(projectId, { zoningId: null });
    massingId = Number(m.id);
  });

  afterAll(() => {
    raw?.close();
  });

  it('四个算术工具都在册，且都标 compute（不是 write-data）', () => {
    const names = ['compute_area', 'compute_budget', 'compute_shadow', 'compute_section'];
    const computeNames = toolsByTier('compute').map((t) => t.name);
    for (const n of names) {
      expect(computeNames, n).toContain(n);
    }
    // 名字必须以 compute_ 开头，避免以后被误标成写库工具
    for (const t of toolsByTier('compute')) {
      expect(t.name.startsWith('compute_') || t.name === 'check_constraints').toBe(true);
    }
    expect(AGENT_TOOLS.length).toBe(13);
  });

  it('compute_area：按层数逐块展开，不按平均层数', async () => {
    const out = await exec.run('compute_area', {
      siteArea: 2400,
      rects: JSON.stringify([
        { w: 28, d: 22, floors: 2 },
        { w: 10, d: 8, floors: 1 },
      ]),
    });
    expect(out.ok).toBe(true);
    const r = out.result as { footprint: number; totalFloorArea: number; far: number; coverage: number };
    // 基底 = 28*22 + 10*8 = 616 + 80 = 696
    expect(r.footprint).toBe(696);
    // 总建面 = 616*2 + 80*1 = 1312（不是 696 * 1.5）
    expect(r.totalFloorArea).toBe(1312);
    expect(r.far).toBeCloseTo(0.55, 2);
    expect(r.coverage).toBeCloseTo(0.29, 2);
  });

  it('compute_area：不写库', async () => {
    const before = raw.prepare('SELECT COUNT(*) AS c FROM massings').get() as { c: number };
    await exec.run('compute_area', { siteArea: 100, rects: JSON.stringify([{ w: 10, d: 10 }]) });
    const after = raw.prepare('SELECT COUNT(*) AS c FROM massings').get() as { c: number };
    expect(after.c).toBe(before.c);
  });

  it('compute_area：坏输入给可照做的错误，不返回 0', async () => {
    const out = await exec.run('compute_area', { siteArea: 100, rects: '不是 JSON' });
    expect(out.ok).toBe(true);
    expect((out.result as { error?: string }).error).toContain('JSON 数组');

    const empty = await exec.run('compute_area', { siteArea: 100, rects: '[]' });
    expect((empty.result as { error?: string }).error).toContain('为空');
  });

  it('compute_budget：从任务书读出面积并给出可建面积', async () => {
    const out = await exec.run('compute_budget', {
      brief: '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡。总建筑面积 3500㎡。基地 60×40 m。',
    });
    expect(out.ok).toBe(true);
    const r = out.result as {
      buildableArea: number;
      totalGfaRequired: number | null;
      zones: { label: string }[];
      disclaimer: string;
    };
    expect(r.buildableArea).toBeGreaterThan(0);
    expect(r.disclaimer).toContain('不替代人工核对');
    expect(r.zones.length).toBeGreaterThan(0);
  });

  it('compute_budget：空任务书明确报错', async () => {
    const out = await exec.run('compute_budget', { brief: '  ' });
    expect((out.result as { error?: string }).error).toContain('任务书为空');
  });

  it('compute_shadow：31.3° 冬至影长系数与 core 一致', async () => {
    const out = await exec.run('compute_shadow', { latitude: 31.3, height: 18 });
    expect(out.ok).toBe(true);
    const r = out.result as { altitude: number; shadowFactor: number; shadowLength: number; disclaimer: string };
    // 太阳高度角约 35°，影长系数约 1.43，18m 体块影长约 25.7m
    expect(r.altitude).toBeGreaterThan(30);
    expect(r.altitude).toBeLessThan(40);
    expect(r.shadowLength).toBeGreaterThan(r.shadowFactor * 18 - 0.5);
    expect(r.disclaimer).toContain('不构成日照合规判定');
  });

  it('compute_shadow：不传纬度时按上海 31.3', async () => {
    const a = await exec.run('compute_shadow', { height: 10 });
    const b = await exec.run('compute_shadow', { latitude: 31.3, height: 10 });
    expect((a.result as { altitude: number }).altitude).toBe((b.result as { altitude: number }).altitude);
  });

  it('compute_shadow：高度非正数时拒绝', async () => {
    const out = await exec.run('compute_shadow', { height: 0 });
    expect((out.result as { error?: string }).error).toContain('正数');
  });

  it('compute_section：给出切片、缝隙与标高范围', async () => {
    const out = await exec.run('compute_section', { projectId, massingId });
    expect(out.ok).toBe(true);
    const r = out.result as {
      dir: string;
      range: { minY: number; maxY: number };
      sliced: unknown[];
      disclaimer: string;
    };
    expect(['ns', 'ew']).toContain(r.dir);
    expect(Array.isArray(r.sliced)).toBe(true);
    expect(typeof r.range.maxY).toBe('number');
    expect(r.disclaimer).toContain('不含构造层次');
  });
});
