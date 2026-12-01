import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../../packages/api/src/db/open.js';
import { ImageService } from '../../packages/api/src/modules/image/image.service.js';
import { createConfig, resolvePaths } from '../../packages/api/src/config.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-dup-'));
}

describe('图片去重的作用域', () => {
  let raw: ReturnType<typeof openDatabase>['raw'];
  let svc: ImageService;
  let projectId: number;
  let caseA: number;
  let caseB: number;

  beforeAll(() => {
    const dir = tempDir();
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = path.join(dir, 'archai.sqlite');
    const opened = openDatabase({ dataDir: dir });
    raw = opened.raw;
    svc = new ImageService(opened.db, createConfig(process.cwd()), resolvePaths(createConfig(process.cwd())));

    const p = raw
      .prepare("INSERT INTO projects (name, brief, site, site_data, status, archived, created_at) VALUES ('p','','','{}','active',0,'2026-01-01')")
      .run();
    projectId = Number(p.lastInsertRowid);
    const a = raw
      .prepare("INSERT INTO cases (project_id, title, content) VALUES (?, 'A', '')")
      .run(projectId);
    caseA = Number(a.lastInsertRowid);
    const b = raw
      .prepare("INSERT INTO cases (project_id, title, content) VALUES (?, 'B', '')")
      .run(projectId);
    caseB = Number(b.lastInsertRowid);
  });

  afterAll(() => {
    raw?.close();
  });

  it('同一案例内同一张图算重复', () => {
    const first = svc.add({ projectId, caseId: caseA, src: 'https://x.com/a.jpg' });
    expect(first.duplicate).toBe(false);
    const again = svc.add({ projectId, caseId: caseA, src: 'https://x.com/a.jpg' });
    expect(again.duplicate).toBe(true);
    expect(again.image.id).toBe(first.image.id);
  });

  it('不同案例引用同一张图是允许的（去重只在本案例内）', () => {
    const inA = svc.add({ projectId, caseId: caseA, src: 'https://x.com/shared.jpg' });
    const inB = svc.add({ projectId, caseId: caseB, src: 'https://x.com/shared.jpg' });
    expect(inA.duplicate).toBe(false);
    expect(inB.duplicate).toBe(false);
    expect(inB.image.id).not.toBe(inA.image.id);
    expect(inB.image.case_id).toBe(caseB);
  });

  it('URL 归一化后算同一张（查询串与 hash 不影响）', () => {
    const base = svc.add({ projectId, caseId: caseA, src: 'https://x.com/norm.jpg' });
    expect(base.duplicate).toBe(false);
    expect(svc.add({ projectId, caseId: caseA, src: 'https://x.com/norm.jpg?v=2' }).duplicate).toBe(true);
    expect(svc.add({ projectId, caseId: caseA, src: 'https://x.com/norm.jpg#frag' }).duplicate).toBe(true);
    // 大小写不同的 host 也归一
    expect(svc.add({ projectId, caseId: caseA, src: 'https://X.COM/norm.jpg' }).duplicate).toBe(true);
  });

  it('新图自动归类并给 sort 递增', () => {
    const list = svc.listByCase(caseA);
    const sorts = list.map((i) => i.sort);
    expect([...sorts].sort((a, b) => a - b)).toEqual(sorts);
    const plan = svc.add({ projectId, caseId: caseA, src: 'https://x.com/floor-plan-2f.jpg' });
    expect(plan.image.group_type).toBe('平面图');
  });
});
