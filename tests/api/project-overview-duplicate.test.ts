import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../packages/api/src/db/open.js';
import { ProjectRepository } from '../../packages/api/src/modules/project/project.repository.js';
import { ChainService } from '../../packages/api/src/modules/project/chain.service.js';
import { SiteService } from '../../packages/api/src/modules/site/site.service.js';
import { CaseService } from '../../packages/api/src/modules/case/case.service.js';
import { DebateService } from '../../packages/api/src/modules/debate/debate.service.js';
import { ZoningService } from '../../packages/api/src/modules/zoning/zoning.service.js';
import { MassingService } from '../../packages/api/src/modules/massing/massing.service.js';
import { StyleService } from '../../packages/api/src/modules/style/style.service.js';
import { AssetService } from '../../packages/api/src/modules/asset/asset.service.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-dup-'));
}

describe('Overview latest 产物聚合与项目全阶段克隆', () => {
  let raw: ReturnType<typeof openDatabase>['raw'];
  let projects: ProjectRepository;
  let sites: SiteService;
  let casesSvc: CaseService;
  let debatesSvc: DebateService;
  let zoningSvc: ZoningService;
  let massingSvc: MassingService;
  let styleSvc: StyleService;
  let assetSvc: AssetService;
  let srcId: number;
  let srcCaseId: number;
  let srcZoningId: number;

  beforeAll(async () => {
    const dir = tempDir();
    process.env.ARCHAI_DATA_DIR = dir;
    const opened = openDatabase({ dataDir: dir });
    raw = opened.raw;
    projects = new ProjectRepository(opened.db);
    const chain = new ChainService(opened.db);
    sites = new SiteService(opened.db, chain);
    casesSvc = new CaseService(opened.db, chain);
    debatesSvc = new DebateService(opened.db, chain);
    zoningSvc = new ZoningService(opened.db, chain);
    massingSvc = new MassingService(opened.db, zoningSvc, chain);
    styleSvc = new StyleService(opened.db, chain);
    assetSvc = new AssetService(opened.db, chain);

    const p = projects.create({
      name: '昆曲剧场基准方案',
      brief: '江南水乡昆曲剧场。观众厅 650㎡、前厅 300㎡、排练厅 260㎡。基地 60×40 m。',
      site: '基地 60m×40m，南侧临河',
      siteData: { width: 60, depth: 40 },
    });
    srcId = Number(p.id);

    sites.update(srcId, {
      boundary: [
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 40 },
        { x: 0, y: 40 },
      ],
    });
    const c = await casesSvc.create(srcId, {
      title: '乌镇大剧院',
      content: '双莲造型与临水挑檐',
      classify: true,
    });
    srcCaseId = c.id;
    await debatesSvc.create(srcId, { direction: '坡屋顶连廊串联庭院', caseIds: [srcCaseId] });
    const z = zoningSvc.create(srcId, { name: '分区 A' });
    srcZoningId = z.id;
    massingSvc.create(srcId, { zoningId: srcZoningId });
    styleSvc.create(srcId);
    assetSvc.create(srcId, { name: '坡屋顶节点大样.dwg', kind: 'drawing' });
  });

  afterAll(() => {
    raw?.close();
  });

  it('latestArtifacts 返回真实的最新分区、体块、辩论与风格，空项目返回全 null', () => {
    const latest = projects.latestArtifacts(srcId);
    expect(latest.zoning).not.toBeNull();
    expect(latest.zoning?.id).toBe(srcZoningId);
    expect(Number(latest.zoning?.zone_count)).toBeGreaterThan(0);

    expect(latest.massing).not.toBeNull();
    expect(Number(latest.massing?.total_floor_area)).toBeGreaterThan(0);
    expect(Array.isArray(latest.massing?.blocks)).toBe(true);

    expect(latest.debate).not.toBeNull();
    expect(latest.debate?.direction).toBe('坡屋顶连廊串联庭院');
    expect(Array.isArray(latest.debate?.rounds)).toBe(true);
    expect((latest.debate?.rounds as unknown[]).length).toBeGreaterThan(0);
    expect(latest.debate?.mode).toBe('single');

    expect(latest.style).not.toBeNull();
    expect(Array.isArray(latest.style?.dims)).toBe(true);

    // 兼容历史 v1 数组格式 debates.draft
    const legacyProj = projects.create({ name: '历史辩论兼容项目' });
    raw
      .prepare(
        `INSERT INTO debates (project_id, case_ids, direction, draft, resolution, confidence, model, created_at)
         VALUES (?, '[]', '旧版数组草稿', ?, '旧版结论', 0.8, 'offline', ?)`,
      )
      .run(
        Number(legacyProj.id),
        JSON.stringify([{ dimension: '空间', pro: '通透', con: '造价高', stance: 'support', weight: 4 }]),
        new Date().toISOString(),
      );
    const legacyLatest = projects.latestArtifacts(Number(legacyProj.id));
    expect(Array.isArray(legacyLatest.debate?.rounds)).toBe(true);
    expect((legacyLatest.debate?.rounds as unknown[]).length).toBe(1);
    expect(legacyLatest.debate?.mode).toBe('single');

    const empty = projects.create({ name: '空项目' });
    expect(projects.latestArtifacts(Number(empty.id))).toEqual({
      zoning: null,
      massing: null,
      debate: null,
      style: null,
    });
  });

  it('duplicate 完整复制全阶段产物并正确重映射外键，且副本初始无过期告警', () => {
    const copy = projects.duplicate(srcId, '昆曲剧场对比方案 B');
    const copyId = Number(copy.id);

    expect(copy.name).toBe('昆曲剧场对比方案 B');
    const counts = projects.counts(copyId);
    expect(counts.sites_with_boundary).toBe(1);
    expect(counts.cases).toBe(1);
    expect(counts.debates_resolved).toBe(1);
    expect(counts.zonings_filled).toBe(1);
    expect(counts.massings_filled).toBe(1);
    expect(counts.styles_filled).toBe(1);
    expect(counts.assets).toBe(1);

    const copyLatest = projects.latestArtifacts(copyId);
    const copyCases = casesSvc.list(copyId);
    expect(copyCases[0]!.id).not.toBe(srcCaseId);
    expect(copyLatest.debate?.case_ids).toEqual([copyCases[0]!.id]);

    expect(copyLatest.zoning?.id).not.toBe(srcZoningId);
    expect(copyLatest.massing?.zoning_id).toBe(copyLatest.zoning?.id);
    expect(projects.staleStages(copyId, counts)).toEqual({});
  });
});
