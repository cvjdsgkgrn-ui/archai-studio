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
    exec = new AgentToolExecutor(projects, zoning, massing, chain);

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
    expect(result.formats.length).toBe(4);
    for (const f of result.formats) {
      expect(f.use.length).toBeGreaterThan(3);
    }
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

  it('工具报错时原文返回，不改写', async () => {
    const out = await exec.run('get_project', { projectId: 999999 });
    expect(out.ok).toBe(false);
    expect((out.result as { error: string }).error).toBe('项目不存在');
  });
});
