import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../packages/api/src/db/open.js';
import { ProjectRepository } from '../../packages/api/src/modules/project/project.repository.js';
import { ChainService } from '../../packages/api/src/modules/project/chain.service.js';
import { SiteService } from '../../packages/api/src/modules/site/site.service.js';
import { ZoningService } from '../../packages/api/src/modules/zoning/zoning.service.js';
import { MassingService } from '../../packages/api/src/modules/massing/massing.service.js';
import { AgentToolExecutor } from '../../packages/api/src/modules/agent/agent-tool.executor.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-stale-'));
}

describe('跨阶段过期状态联动（site / brief → zoning → massing → deepen）', () => {
  let raw: ReturnType<typeof openDatabase>['raw'];
  let projects: ProjectRepository;
  let sites: SiteService;
  let zoning: ZoningService;
  let massing: MassingService;
  let exec: AgentToolExecutor;
  let projectId: number;

  beforeAll(() => {
    const dir = tempDir();
    process.env.ARCHAI_DATA_DIR = dir;
    const opened = openDatabase({ dataDir: dir });
    raw = opened.raw;
    projects = new ProjectRepository(opened.db);
    const chain = new ChainService(opened.db);
    sites = new SiteService(opened.db, chain);
    zoning = new ZoningService(opened.db, chain);
    massing = new MassingService(opened.db, zoning, chain);
    exec = new AgentToolExecutor(projects, zoning, massing, chain, { sites, db: opened.db });

    const p = projects.create({
      name: '跨阶段同步测试',
      brief: '社区文化中心。展厅 500㎡、阅览室 300㎡。基地 50×40 m。',
      site: '基地 50m×40m，南侧临街',
      siteData: { width: 50, depth: 40 },
    });
    projectId = Number(p.id);

    sites.update(projectId, {
      boundary: [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 50, y: 40 },
        { x: 0, y: 40 },
      ],
    });
    const z = zoning.create(projectId, { name: '初始分区' });
    const m = massing.create(projectId, { zoningId: z.id });

    // 将初始基线时间戳拨回 1 分钟前，确保后续修改产生严格递增的先后顺序
    const baseTs = '2026-01-01T00:00:00.000Z';
    raw.prepare('UPDATE sites SET updated_at = ?, created_at = ? WHERE project_id = ?').run(baseTs, baseTs, projectId);
    raw.prepare('UPDATE zonings SET updated_at = ?, created_at = ? WHERE id = ?').run(baseTs, baseTs, z.id);
    raw.prepare('UPDATE massings SET updated_at = ?, created_at = ? WHERE id = ?').run(baseTs, baseTs, m.id);
  });

  afterAll(() => {
    raw?.close();
  });

  it('上下游时间戳一致时无过期阶段', () => {
    const p = projects.get(projectId);
    const counts = projects.counts(projectId);
    const stale = projects.staleStages(projectId, counts);
    const stages = projects.stageDone(p, counts, stale);

    expect(stale).toEqual({});
    expect(stages.site).toBe('done');
    expect(stages.brief).toBe('done');
    expect(stages.zoning).toBe('done');
    expect(stages.massing).toBe('done');
    expect(stages.deepen).toBe('done');
  });

  it('更新场地红线与任务书后，下游 zoning / massing / deepen 降级为 needs-human 且 Agent get_overview 透出原因', async () => {
    sites.update(projectId, {
      boundary: [
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 40 },
        { x: 0, y: 40 },
      ],
    });
    projects.update(projectId, {
      brief: '社区文化中心升级版。展厅 700㎡、阅览室 400㎡。基地 60×40 m。',
    });

    const p = projects.get(projectId);
    const counts = projects.counts(projectId);
    const stale = projects.staleStages(projectId, counts);
    const stages = projects.stageDone(p, counts, stale);

    expect(stale.zoning?.reasons).toEqual(expect.arrayContaining(['场地红线已更新', '任务书已更新']));
    expect(stale.massing?.reasons).toEqual(expect.arrayContaining(['场地红线已更新', '任务书已更新']));
    expect(stale.deepen?.reasons).toEqual(['上游体块待同步']);
    expect(stages.zoning).toBe('needs-human');
    expect(stages.massing).toBe('needs-human');
    expect(stages.deepen).toBe('needs-human');

    const ov = await exec.run('get_overview', { projectId });
    expect(ov.ok).toBe(true);
    const res = ov.result as { staleStages: string[] };
    expect(res.staleStages.length).toBe(3);
    expect(res.staleStages.some((s) => s.includes('分区') && s.includes('场地红线已更新'))).toBe(true);
  });

  it('下游依次重新生成后，过期状态逐级清零，并在体块更新后触发深化需重回校提示', () => {
    // 1. 重算分区 → zoning 恢复 done，massing 仍因功能分区已更新而待同步
    const z2 = zoning.create(projectId, { name: '同步后分区' });
    const z2Ts = '2026-06-01T00:01:00.000Z';
    raw.prepare('UPDATE zonings SET updated_at = ?, created_at = ? WHERE id = ?').run(z2Ts, z2Ts, z2.id);
    raw.prepare('UPDATE sites SET updated_at = ? WHERE project_id = ?').run('2026-06-01T00:00:00.000Z', projectId);
    raw.prepare("UPDATE chain_entries SET created_at = ? WHERE project_id = ? AND kind = 'brief'").run(
      '2026-06-01T00:00:00.000Z',
      projectId,
    );

    const afterZoning = projects.staleStages(projectId, projects.counts(projectId));
    expect(afterZoning.zoning).toBeUndefined();
    expect(afterZoning.massing?.reasons).toContain('功能分区已更新');
    expect(afterZoning.deepen?.reasons).toEqual(['上游体块待同步']);

    // 2. 重算体块 → massing 与 deepen 全部恢复 done
    const m2 = massing.create(projectId, { zoningId: z2.id });
    const m2Ts = '2026-06-01T00:02:00.000Z';
    raw.prepare('UPDATE massings SET updated_at = ?, created_at = ? WHERE id = ?').run(m2Ts, m2Ts, m2.id);

    const afterMassing = projects.staleStages(projectId, projects.counts(projectId));
    expect(afterMassing).toEqual({});

    // 3. 写入一条旧回校记录后，再次修改体块 → deepen 提示需重新回校
    raw
      .prepare('INSERT INTO backcheck_runs (project_id, payload, created_at) VALUES (?, ?, ?)')
      .run(projectId, JSON.stringify({ ok: true, summary: { total: 1, pass: 1, fail: 0, unanswered: 0 } }), '2026-06-01 00:02:30');
    raw.prepare('UPDATE massings SET updated_at = ? WHERE id = ?').run('2026-06-01T00:03:00.000Z', m2.id);

    const afterMassingEdit = projects.staleStages(projectId, projects.counts(projectId));
    expect(afterMassingEdit.massing).toBeUndefined();
    expect(afterMassingEdit.deepen?.reasons).toEqual(['体块已更新，需重新回校']);
  });
});
