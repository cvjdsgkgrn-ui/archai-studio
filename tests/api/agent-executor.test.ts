import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../packages/api/src/db/open.js';
import { ProjectRepository } from '../../packages/api/src/modules/project/project.repository.js';
import { ZoningService } from '../../packages/api/src/modules/zoning/zoning.service.js';
import { MassingService } from '../../packages/api/src/modules/massing/massing.service.js';
import { ChainService } from '../../packages/api/src/modules/project/chain.service.js';
import { StyleService } from '../../packages/api/src/modules/style/style.service.js';
import { AssetService } from '../../packages/api/src/modules/asset/asset.service.js';
import { DebateService } from '../../packages/api/src/modules/debate/debate.service.js';
import { AgentToolExecutor } from '../../packages/api/src/modules/agent/agent-tool.executor.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-agent-'));
}

describe('Agent 工具执行器', () => {
  let raw: ReturnType<typeof openDatabase>['raw'];
  let exec: AgentToolExecutor;
  let projectId: number;

  beforeAll(() => {
    const dir = tempDir();
    process.env.ARCHAI_DATA_DIR = dir;
    const opened = openDatabase({ dataDir: dir });
    raw = opened.raw;
    const projects = new ProjectRepository(opened.db);
    const chain = new ChainService(opened.db);
    const zoning = new ZoningService(opened.db, chain);
    const massing = new MassingService(opened.db, zoning, chain);
    const styles = new StyleService(opened.db, chain);
    const assets = new AssetService(opened.db, chain);
    const debates = new DebateService(opened.db, chain);
    exec = new AgentToolExecutor(projects, zoning, massing, chain, {
      styles,
      assets,
      debates,
      db: opened.db,
    });

    const p = projects.create({
      name: 'Agent 测试项目',
      brief: '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡。基地 60×40 m。',
      site: '基地 60m×40m，南侧临街',
      siteData: { width: 60, depth: 40 },
    });
    projectId = Number(p.id);
  });

  afterAll(() => {
    raw?.close();
  });

  it('闸门拒绝未知工具，且不执行任何东西', async () => {
    const out = await exec.run('drop_table', {});
    expect(out.ok).toBe(false);
    expect((out.result as { error: string }).error).toContain('没有名为「drop_table」的工具');
  });

  it('只读模式下写操作被拒', async () => {
    const out = await exec.run('save_zoning', { projectId }, { allowWrite: false });
    expect(out.ok).toBe(false);
    expect((out.result as { error: string }).error).toContain('只读模式');
    // 关键：被拒时真的没写库
    const count = raw.prepare('SELECT COUNT(*) AS c FROM zonings WHERE project_id = ?').get(projectId) as { c: number };
    expect(count.c).toBe(0);
  });

  it('list_projects 只读，返回 id / name / hasBrief', async () => {
    const out = await exec.run('list_projects', {});
    expect(out.ok).toBe(true);
    const list = out.result as { id: number; name: string; hasBrief: boolean }[];
    expect(list.length).toBe(1);
    expect(list[0]!.name).toBe('Agent 测试项目');
    expect(list[0]!.hasBrief).toBe(true);
  });

  it('compute_zoning 不写库（这是 compute 档的核心约定）', async () => {
    const before = raw.prepare('SELECT COUNT(*) AS c FROM zonings').get() as { c: number };
    const out = await exec.run('compute_zoning', { projectId });
    expect(out.ok).toBe(true);
    const after = raw.prepare('SELECT COUNT(*) AS c FROM zonings').get() as { c: number };
    expect(after.c).toBe(before.c);

    const result = out.result as { saved: boolean; zones: { label: string }[]; site: { w: number } };
    expect(result.saved).toBe(false);
    expect(result.zones.length).toBeGreaterThan(0);
    expect(result.site.w).toBe(60);
  });

  it('save_zoning 写库并返回 id', async () => {
    const out = await exec.run('save_zoning', { projectId, name: 'Agent 保存的分区' });
    expect(out.ok).toBe(true);
    const result = out.result as { zoningId: number; zones: { id: string }[] };
    expect(result.zoningId).toBeGreaterThan(0);
    expect(result.zones.length).toBeGreaterThan(0);
    const row = raw.prepare('SELECT name FROM zonings WHERE id = ?').get(result.zoningId) as { name: string };
    expect(row.name).toBe('Agent 保存的分区');
  });

  it('compute_massing 不写库，save_massing 才写', async () => {
    const before = raw.prepare('SELECT COUNT(*) AS c FROM massings').get() as { c: number };
    const computed = await exec.run('compute_massing', { projectId });
    expect(computed.ok).toBe(true);
    expect((computed.result as { saved: boolean }).saved).toBe(false);
    const mid = raw.prepare('SELECT COUNT(*) AS c FROM massings').get() as { c: number };
    expect(mid.c).toBe(before.c);

    const saved = await exec.run('save_massing', { projectId });
    expect(saved.ok).toBe(true);
    const after = raw.prepare('SELECT COUNT(*) AS c FROM massings').get() as { c: number };
    expect(after.c).toBe(before.c + 1);
  });

  it('inspect_exports 报真实面数，且每个格式带「给谁用」', async () => {
    const list = await exec.run('list_projects', {});
    expect(list.ok).toBe(true);
    const massings = raw.prepare('SELECT id FROM massings ORDER BY id DESC LIMIT 1').get() as { id: number };
    const out = await exec.run('inspect_exports', { projectId, massingId: massings.id });
    expect(out.ok).toBe(true);
    const result = out.result as { formats: { format: string; use: string }[] };
    expect(result.formats.length).toBe(6);
    expect(result.formats.map((f) => f.format)).toEqual(
      expect.arrayContaining(['OBJ', 'DXF', 'IFC4', '3DM', 'GLB/GLTF', 'SVG']),
    );
    for (const f of result.formats) {
      expect(f.use.length).toBeGreaterThan(3);
    }
  });

  it('save_massing_form 修改旋转角、坡屋顶、底标高与退台并落库', async () => {
    const massings = raw.prepare('SELECT id FROM massings ORDER BY id DESC LIMIT 1').get() as { id: number };
    const out = await exec.run('save_massing_form', {
      projectId,
      massingId: massings.id,
      rotDeg: 30,
      roofType: 'gable',
      roofHeight: 3.5,
      baseElev: 0.6,
      setback: 2,
    });
    expect(out.ok).toBe(true);
    const result = out.result as {
      saved: boolean;
      updatedBlocks: number;
      blocks: {
        rotDeg: number;
        baseElev: number;
        hasSetback: boolean;
        roof: { type: string; height: number };
      }[];
    };
    expect(result.saved).toBe(true);
    expect(result.updatedBlocks).toBeGreaterThan(0);
    expect(result.blocks[0]?.rotDeg).toBe(30);
    expect(result.blocks[0]?.baseElev).toBe(0.6);
    expect(result.blocks[0]?.hasSetback).toBe(true);
    expect(result.blocks[0]?.roof).toEqual({ type: 'gable', height: 3.5 });

    // 按方向独立退台（仅改南侧与西侧，保留或覆盖指定边）
    const dirOut = await exec.run('save_massing_form', {
      projectId,
      massingId: massings.id,
      setbackS: 3.5,
      setbackW: 1.5,
    });
    expect(dirOut.ok).toBe(true);
    const dirResult = dirOut.result as {
      saved: boolean;
      blocks: { insets: { n: number; s: number; e: number; w: number }[] }[];
    };
    expect(dirResult.saved).toBe(true);
    const upperInset = dirResult.blocks[0]?.insets[1] ?? dirResult.blocks[0]?.insets[0];
    expect(upperInset?.s).toBe(3.5);
    expect(upperInset?.w).toBe(1.5);

    // 显式平移/缩放 + fitInside 按项目退线自动收进可建区
    raw
      .prepare('UPDATE projects SET site_data = ? WHERE id = ?')
      .run(
        JSON.stringify({ width: 60, depth: 40, setbacks: { north: 5, south: 8, east: 10, west: 5 } }),
        projectId,
      );
    const pushedOut = await exec.run('save_massing_form', {
      projectId,
      massingId: massings.id,
      ox: 35,
      oy: 22,
      mW: 20,
      mD: 15,
    });
    expect(pushedOut.ok).toBe(true);
    const pushedBlock = (
      pushedOut.result as { blocks: { ox: number; oy: number; mW: number; mD: number }[] }
    ).blocks[0]!;
    expect(pushedBlock.ox).toBe(35);
    expect(pushedBlock.oy).toBe(22);
    expect(pushedBlock.mW).toBe(20);
    expect(pushedBlock.mD).toBe(15);

    const fitted = await exec.run('save_massing_form', {
      projectId,
      massingId: massings.id,
      fitInside: true,
    });
    expect(fitted.ok).toBe(true);
    const fittedRes = fitted.result as {
      saved: boolean;
      fittedToBuildable: { x: number; y: number; w: number; d: number; area: number };
      blocks: { ox: number; oy: number; mW: number; mD: number }[];
    };
    expect(fittedRes.saved).toBe(true);
    expect(fittedRes.fittedToBuildable).toEqual({ x: 5, y: 5, w: 45, d: 27, area: 1215 });
    const fb = fittedRes.blocks[0]!;
    // 可建区为 x=[5, 50], y=[5, 32]，20×15 体块应被收进到 ox<=30, oy<=17
    expect(fb.ox).toBeLessThanOrEqual(30);
    expect(fb.oy).toBeLessThanOrEqual(17);
    expect(fb.ox).toBeGreaterThanOrEqual(5);
    expect(fb.oy).toBeGreaterThanOrEqual(5);
  });

  it('inspect_exports 拒绝跨项目访问', async () => {
    const other = raw
      .prepare("INSERT INTO projects (name,brief,site,site_data,status,archived,created_at) VALUES ('other','','','{}','active',0,'2026-01-01')")
      .run();
    const massings = raw.prepare('SELECT id FROM massings ORDER BY id DESC LIMIT 1').get() as { id: number };
    const out = await exec.run('inspect_exports', { projectId: Number(other.lastInsertRowid), massingId: massings.id });
    expect((out.result as { error?: string }).error).toContain('别的项目');
  });

  it('check_constraints 带免责声明，且真的检查越界', async () => {
    const massings = raw.prepare('SELECT id FROM massings ORDER BY id DESC LIMIT 1').get() as { id: number };
    const out = await exec.run('check_constraints', {
      projectId,
      massingId: massings.id,
      setbacks: '四周退线 30m',
    });
    expect(out.ok).toBe(true);
    const result = out.result as { disclaimer: string; movedOut: number; ok: boolean };
    // 30m 退线把 60×40 的基地收到极小，体块必然越界
    expect(result.disclaimer).toContain('不构成规范合规判定');
    expect(result.movedOut).toBeGreaterThan(0);
    expect(result.ok).toBe(false);
  });

  it('append_note 写链并返回 seq', async () => {
    const out = await exec.run('append_note', { projectId, title: '结论', body: '先确认退线' });
    expect(out.ok).toBe(true);
    const result = out.result as { entryId: number; seq: number };
    expect(result.entryId).toBeGreaterThan(0);
    expect(result.seq).toBeGreaterThan(0);
    const row = raw.prepare('SELECT kind, body FROM chain_entries WHERE id = ?').get(result.entryId) as {
      kind: string;
      body: string;
    };
    expect(row.kind).toBe('note');
    expect(row.body).toBe('先确认退线');
  });

  it('save_style 将风格评估落库并写入思维链', async () => {
    const out = await exec.run('save_style', { projectId });
    expect(out.ok).toBe(true);
    const result = out.result as { saved: boolean; styleId: number; dims: unknown[] };
    expect(result.saved).toBe(true);
    expect(result.styleId).toBeGreaterThan(0);
    expect(result.dims.length).toBeGreaterThan(0);
    const count = raw.prepare('SELECT COUNT(*) AS c FROM styles WHERE project_id = ?').get(projectId) as { c: number };
    expect(count.c).toBe(1);
  });

  it('save_asset 与 list_assets 闭环读写第 9 阶段素材', async () => {
    const created = await exec.run('save_asset', {
      projectId,
      name: '剧场声学剖面参考.pdf',
      kind: 'reference',
      note: '观演厅混响时间对标',
    });
    expect(created.ok).toBe(true);
    const cRes = created.result as { saved: boolean; assetId: number; name: string };
    expect(cRes.saved).toBe(true);
    expect(cRes.assetId).toBeGreaterThan(0);

    const listed = await exec.run('list_assets', { projectId });
    expect(listed.ok).toBe(true);
    const items = listed.result as { id: number; name: string; kind: string }[];
    expect(items.some((a) => a.id === cRes.assetId && a.name === '剧场声学剖面参考.pdf')).toBe(true);
  });

  it('get_deepen 基于最新体块返回第 10 阶段构件与回校清单摘要', async () => {
    const out = await exec.run('get_deepen', { projectId, columnGrid: '8,8' });
    expect(out.ok).toBe(true);
    const result = out.result as {
      ok: boolean;
      blocks: number;
      floors: number;
      totalComponents: number;
      checklistCount: number;
    };
    expect(result.ok).toBe(true);
    expect(result.blocks).toBeGreaterThan(0);
    expect(result.floors).toBeGreaterThan(0);
    expect(result.totalComponents).toBeGreaterThan(0);
    expect(result.checklistCount).toBeGreaterThan(0);
  });

  it('save_debate 发起并落库第 4 阶段辩论，get_debate 可读回最新记录', async () => {
    const saved = await exec.run('save_debate', {
      projectId,
      direction: '沿街架空与内院退台组合',
    });
    expect(saved.ok).toBe(true);
    const sRes = saved.result as {
      saved: boolean;
      debateId: number;
      direction: string;
      rounds: number;
      resolution: string;
    };
    expect(sRes.saved).toBe(true);
    expect(sRes.debateId).toBeGreaterThan(0);
    expect(sRes.direction).toBe('沿街架空与内院退台组合');
    expect(sRes.rounds).toBeGreaterThanOrEqual(4);
    expect(sRes.resolution.length).toBeGreaterThan(0);

    const latest = await exec.run('get_debate', { projectId });
    expect(latest.ok).toBe(true);
    expect((latest.result as { debateId: number }).debateId).toBe(sRes.debateId);
  });

  it('save_deepen_check 计算回校复核并归档到 backcheck_runs', async () => {
    const deepen = await exec.run('get_deepen', { projectId, columnGrid: '8,8' });
    expect(deepen.ok).toBe(true);
    const sample = (deepen.result as { criteriaSample: { code?: string; label: string; expected: number }[] })
      .criteriaSample;
    expect(sample.length).toBeGreaterThan(0);
    const first = sample[0]!;
    const key = first.code ?? first.label;

    const checked = await exec.run('save_deepen_check', {
      projectId,
      measured: JSON.stringify({ [key]: first.expected }),
      columnGrid: '8,8',
    });
    expect(checked.ok).toBe(true);
    const cRes = checked.result as {
      ok: boolean;
      saved: boolean;
      archived: boolean;
      summary: { total: number; pass: number; fail: number; unanswered: number };
    };
    expect(cRes.ok).toBe(true);
    expect(cRes.saved).toBe(true);
    expect(cRes.archived).toBe(true);
    expect(cRes.summary.total).toBe(1);
    expect(cRes.summary.pass).toBe(1);
    expect(cRes.summary.fail).toBe(0);

    const count = raw
      .prepare('SELECT COUNT(*) AS c FROM backcheck_runs WHERE project_id = ?')
      .get(projectId) as { c: number };
    expect(count.c).toBe(1);

    const bad = await exec.run('save_deepen_check', { projectId, measured: 'not-json' });
    expect(bad.ok).toBe(true);
    expect((bad.result as { error?: string }).error).toContain('JSON 对象');
  });

  it('工具报错时原文返回，不改写', async () => {
    const out = await exec.run('get_project', { projectId: 999999 });
    expect(out.ok).toBe(false);
    expect((out.result as { error: string }).error).toBe('项目不存在');
  });
});
