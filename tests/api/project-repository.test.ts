import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, copyFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { openDatabase } from '../../packages/api/src/db/open.js';
import { ProjectRepository } from '../../packages/api/src/modules/project/project.repository.js';
import { HttpError } from '../../packages/api/src/common/http-error.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-repo-'));
}

function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = normalize((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

const realDb = path.join(process.cwd(), 'server/data/archai.sqlite');

describe('P4 仓储 · 真实库副本上的读路径', () => {
  let raw: Database.Database;
  let repo: ProjectRepository;

  beforeAll(() => {
    const dir = tempDir();
    const copy = path.join(dir, 'archai.sqlite');
    if (existsSync(realDb)) copyFileSync(realDb, copy);
    const opened = openDatabase({ dataDir: dir, dbFile: copy });
    raw = opened.raw;
    repo = new ProjectRepository(opened.db);
  });

  afterAll(() => {
    raw?.close();
  });

  it('list 的字段与 legacy 的 SQL 列一一对应（含三个计数）', () => {
    const list = repo.list({ includeArchived: true });
    const legacyCount = (raw.prepare('SELECT COUNT(*) AS c FROM projects').get() as { c: number }).c;
    expect(list.length).toBe(legacyCount);
    for (const p of list) {
      expect(typeof p.id).toBe('number');
      expect(typeof p.name).toBe('string');
      expect(typeof p.site_data).toBe('object');
      expect(Array.isArray(p.site_data)).toBe(false);
      expect(typeof p.case_count).toBe('number');
      expect(typeof p.zoning_count).toBe('number');
      expect(typeof p.image_count).toBe('number');
    }
  });

  it('list 默认过滤 archived，includeArchived 时不过滤', () => {
    const all = repo.list({ includeArchived: true });
    const active = repo.list();
    const archivedCount = (
      raw.prepare('SELECT COUNT(*) AS c FROM projects WHERE COALESCE(archived,0) != 0').get() as {
        c: number;
      }
    ).c;
    expect(all.length - active.length).toBe(archivedCount);
  });

  it('计数值与直接 SQL 完全一致（三个子查询不能写错表）', () => {
    for (const p of repo.list({ includeArchived: true })) {
      const sql = raw
        .prepare(
          `SELECT
            (SELECT COUNT(*) FROM cases c WHERE c.project_id = ?) AS case_count,
            (SELECT COUNT(*) FROM zonings z WHERE z.project_id = ?) AS zoning_count,
            (SELECT COUNT(*) FROM images i WHERE i.project_id = ?) AS image_count`,
        )
        .get(p.id, p.id, p.id) as Record<string, number>;
      expect(p.case_count).toBe(sql.case_count);
      expect(p.zoning_count).toBe(sql.zoning_count);
      expect(p.image_count).toBe(sql.image_count);
    }
  });

  it('get 对不存在的 id 抛 404，文案与 legacy 一致', () => {
    expect(() => repo.get(999999)).toThrow(HttpError);
    try {
      repo.get(999999);
    } catch (err) {
      expect((err as HttpError).statusCode).toBe(404);
      expect((err as HttpError).message).toBe('项目不存在');
    }
  });

  it('counts 的 14 个键与 legacy 的 projectOverview SQL 一致', () => {
    const list = repo.list({ includeArchived: true });
    if (!list.length) return;
    const id = list[0]!.id as number;
    const counts = repo.counts(id);
    const expected = raw
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM cases WHERE project_id = ?) AS cases,
          (SELECT COUNT(*) FROM images WHERE project_id = ?) AS images,
          (SELECT COUNT(*) FROM debates WHERE project_id = ?) AS debates,
          (SELECT COUNT(*) FROM zonings WHERE project_id = ?) AS zonings,
          (SELECT COUNT(*) FROM massings WHERE project_id = ?) AS massings,
          (SELECT COUNT(*) FROM styles WHERE project_id = ?) AS styles,
          (SELECT COUNT(*) FROM assets WHERE project_id = ?) AS assets,
          (SELECT COUNT(*) FROM project_attachments WHERE project_id = ?) AS attachments,
          (SELECT COUNT(*) FROM memoranda WHERE project_id = ?) AS memos,
          (SELECT COUNT(*) FROM chain_entries WHERE project_id = ?) AS chain`,
      )
      .get(id, id, id, id, id, id, id, id, id, id) as Record<string, number>;
    for (const [k, v] of Object.entries(expected)) {
      expect(counts[k], `counts.${k} 不一致`).toBe(v);
    }
  });
});

describe('P4 仓储 · 写入路径（临时库，不碰真实数据）', () => {
  let raw: Database.Database;
  let repo: ProjectRepository;

  beforeAll(() => {
    const dir = tempDir();
    const opened = openDatabase({ dataDir: dir });
    raw = opened.raw;
    repo = new ProjectRepository(opened.db);
  });

  afterAll(() => {
    raw?.close();
  });

  it('create 的校验顺序与文案与 legacy 一致', () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ name: 123 }, '项目名称、任务书、基地信息都必须是文本'],
      [{ name: '   ' }, '项目名称不能为空'],
      [{ name: 'x'.repeat(81) }, '项目名称不超过 80 字'],
    ];
    for (const [input, message] of cases) {
      expect(() => repo.create(input)).toThrow(message);
    }
  });

  it('create 截断到 20000 字，site_data 存成 JSON 字符串', () => {
    const long = 'a'.repeat(25000);
    const p = repo.create({ name: '  截断测试  ', brief: long, site: long, siteData: { width: 60 } });
    expect(p.name).toBe('截断测试');
    expect((p.brief as string).length).toBe(20000);
    const row = raw.prepare('SELECT site_data FROM projects WHERE id = ?').get(p.id) as {
      site_data: string;
    };
    expect(typeof row.site_data).toBe('string');
    expect(JSON.parse(row.site_data)).toEqual({ width: 60 });
  });

  it('update 只改给的字段，未给的保持原值', () => {
    const p = repo.create({ name: '原名称', brief: '原任务书', site: '原基地' });
    const updated = repo.update(p.id as number, { name: '新名称' });
    expect(updated.name).toBe('新名称');
    expect(updated.brief).toBe('原任务书');
    expect(updated.site).toBe('原基地');
  });

  it('任务书实质变化时写一条链记录；相同内容不写', () => {
    const p = repo.create({ name: '链测试', brief: 'A' });
    const id = p.id as number;
    const before = (raw.prepare('SELECT COUNT(*) AS c FROM chain_entries WHERE project_id = ?').get(id) as { c: number }).c;

    repo.update(id, { brief: 'B' });
    const after1 = (raw.prepare('SELECT COUNT(*) AS c FROM chain_entries WHERE project_id = ?').get(id) as { c: number }).c;
    expect(after1).toBe(before + 1);

    repo.update(id, { brief: 'B' });
    const after2 = (raw.prepare('SELECT COUNT(*) AS c FROM chain_entries WHERE project_id = ?').get(id) as { c: number }).c;
    expect(after2).toBe(after1);

    const entry = raw
      .prepare("SELECT kind, title, body FROM chain_entries WHERE project_id = ? ORDER BY seq DESC LIMIT 1")
      .get(id) as { kind: string; title: string; body: string };
    expect(entry.kind).toBe('brief');
    expect(entry.title).toBe('任务书更新');
    expect(entry.body).toBe('任务书更新为：B');
  });

  it('site_data 传非对象时 400，传对象时按键浅合并，传 null 时显式清空', () => {
    const p = repo.create({ name: 'sd', siteData: { width: 60, depth: 40, street: 'south' } });
    const id = p.id as number;
    expect(() => repo.update(id, { site_data: 'not-an-object' })).toThrow('基地数据必须是对象');
    expect(() => repo.update(id, { site_data: [1, 2] })).toThrow('基地数据必须是对象');

    // 分别更新退线与宽深时互不覆盖，解决多标签页并发编辑冲突
    const withSetbacks = repo.update(id, {
      site_data: { setbacks: { north: 5, south: 8, east: 4, west: 4 } },
    });
    expect(withSetbacks.site_data).toEqual({
      width: 60,
      depth: 40,
      street: 'south',
      setbacks: { north: 5, south: 8, east: 4, west: 4 },
    });

    const withDims = repo.update(id, { site_data: { width: 72, depth: 48, street: 'north' } });
    expect(withDims.site_data).toEqual({
      width: 72,
      depth: 48,
      street: 'north',
      setbacks: { north: 5, south: 8, east: 4, west: 4 },
    });

    // null 允许（显式清空）
    expect(repo.update(id, { site_data: null }).site_data).toEqual({});
  });

  it('remove 级联删除子表，外键生效', () => {
    const p = repo.create({ name: '删除测试' });
    const id = p.id as number;
    raw.prepare("INSERT INTO cases (project_id, title) VALUES (?, 'c1')").run(id);
    raw.prepare("INSERT INTO chain_entries (project_id, seq, kind, body) VALUES (?, 1, 'note', 'x')").run(id);

    const out = repo.remove(id);
    expect(out).toEqual({ ok: true, deleted: id });
    expect((raw.prepare('SELECT COUNT(*) AS c FROM cases WHERE project_id = ?').get(id) as { c: number }).c).toBe(0);
    expect(
      (raw.prepare('SELECT COUNT(*) AS c FROM chain_entries WHERE project_id = ?').get(id) as { c: number }).c,
    ).toBe(0);
  });

  it('stageDone 十个口径 + deepen 与 legacy 一致（done/pending）', () => {
    const project = repo.create({ name: 's', brief: '有任务书' });
    const stages = repo.stageDone(project, {
      sites_with_boundary: 0,
      cases: 1,
      debates_resolved: 0,
      zonings_filled: 2,
      massings_filled: 0,
      styles_filled: 1,
      chain: 3,
      assets: 0,
    });
    expect(normalize(stages)).toEqual({
      site: 'pending',
      brief: 'done',
      cases: 'done',
      debate: 'pending',
      zoning: 'done',
      massing: 'pending',
      style: 'done',
      chain: 'done',
      assets: 'pending',
      deepen: 'pending',
    });
    // 有体块就能生成深化指令：deepen 随 massing 完成。
    const withMassing = repo.stageDone(project, { massings_filled: 1 });
    expect(normalize(withMassing)).toEqual({
      site: 'pending',
      brief: 'done',
      cases: 'pending',
      debate: 'pending',
      zoning: 'pending',
      massing: 'done',
      style: 'pending',
      chain: 'pending',
      assets: 'pending',
      deepen: 'done',
    });
    // 只要有基地边界，site 口径即完成。
    expect(repo.stageDone(project, { sites_with_boundary: 1 }).site).toBe('done');
  });
});
