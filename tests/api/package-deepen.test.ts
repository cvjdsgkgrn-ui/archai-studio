import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import { configureAppAfterInit, configureAppBeforeInit } from '../../packages/api/src/configure-app.js';
import { inject, zipEntryNames } from '../helpers/inject.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-deepenpkg-'));
}

function dxf(): string {
  return [
    '0','SECTION','2','ENTITIES',
    '0','LINE','8','A-WALL','10','0','20','0','11','10','21','0',
    '0','ENDSEC','0','EOF','',
  ].join('\n');
}

/**
 * 按本地文件头顺序读出每个条目的字节。
 *
 * 不用 zipEntryNames 的「全文扫 PK\x03\x04」：那只能拿名字，
 * 而这里要读 deepen.json / README.md 的正文。buildZip 是 store 模式，
 * 顺着 30 字节头 + 名字 + 数据往前走就是正确切法，也不会被正文里的 PK 字节骗到。
 */
function zipEntries(raw: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let pos = 0;
  while (pos + 30 <= raw.length) {
    if (raw[pos] !== 0x50 || raw[pos + 1] !== 0x4b || raw[pos + 2] !== 0x03 || raw[pos + 3] !== 0x04) break;
    const size = raw.readUInt32LE(pos + 18);
    const nameLen = raw.readUInt16LE(pos + 26);
    const extraLen = raw.readUInt16LE(pos + 28);
    const nameStart = pos + 30;
    const name = raw.subarray(nameStart, nameStart + nameLen).toString('utf8');
    const dataStart = nameStart + nameLen + extraLen;
    out.set(name, raw.subarray(dataStart, dataStart + size));
    pos = dataStart + size;
  }
  return out;
}

const BRIEF = '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。';
const SITE = '基地 60m×40m，南侧临街';

describe('成果包 · 深化指令', () => {
  let app: NestFastifyApplication;
  /** 有体块的项目导出结果（三条断言共用一次导出）。 */
  let full: { names: string[]; entries: Map<string, Buffer>; readme: string };

  beforeAll(async () => {
    const dir = tempDir();
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = path.join(dir, 'archai.sqlite');
    process.env.ARCHAI_SETTINGS = path.join(dir, 'settings.json');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    configureAppBeforeInit(app);
    await app.init();
    configureAppAfterInit(app, { docs: false, serveStatic: false });
    await app.getHttpAdapter().getInstance().ready();

    full = await exportProject(await fullProject());
  });

  afterAll(async () => {
    await app?.close();
  });

  /** 建项目 + 导入一张 DXF 底图，返回 projectId。场地行由导入接口顺带初始化。 */
  async function baseProject(name: string): Promise<number> {
    const created = await inject(app, 'POST', '/api/v1/projects', {
      name,
      brief: BRIEF,
      site: SITE,
      site_data: { width: 60, depth: 40 },
    });
    expect(created.status).toBe(201);
    const projectId = (created.body as { id: number }).id;

    const uploaded = await inject(app, 'POST', `/api/v1/projects/${projectId}/attachments`, {
      name: 'base.dxf',
      mime: 'application/dxf',
      data: Buffer.from(dxf(), 'utf8').toString('base64'),
    });
    expect(uploaded.status).toBe(201);
    const attachmentId = (uploaded.body as { id: number }).id;

    const imported = await inject(app, 'POST', `/api/v1/projects/${projectId}/site/layers/import`, {
      attachmentId,
      kind: 'dxf',
    });
    expect(imported.status).toBe(201);
    return projectId;
  }

  async function zoning(projectId: number): Promise<number> {
    const res = await inject(app, 'POST', `/api/v1/projects/${projectId}/zonings`, {
      brief: BRIEF,
      site: SITE,
      site_data: { width: 60, depth: 40 },
    });
    expect(res.status).toBe(201);
    return (res.body as { id: number }).id;
  }

  /** 场地、分区、体块、风格都齐的项目：README 才可能落到「九阶段」那一支。 */
  async function fullProject(): Promise<number> {
    const projectId = await baseProject('深化包-全量');
    const zoningId = await zoning(projectId);
    const massing = await inject(app, 'POST', `/api/v1/projects/${projectId}/massings`, {
      zoning_id: zoningId,
      brief: BRIEF,
    });
    expect(massing.status).toBe(201);
    // 体块数必须 > 0，否则成果包不生成深化件，后面三条断言就失去前提。
    expect((massing.body as { blocks: unknown[] }).blocks.length).toBeGreaterThan(0);
    const style = await inject(app, 'POST', `/api/v1/projects/${projectId}/styles`, {});
    expect(style.status).toBe(201);
    return projectId;
  }

  /** 同上的完整度但不生成体块：用来验「没有体块就不出深化件」。 */
  async function bareProject(): Promise<number> {
    const projectId = await baseProject('深化包-无体块');
    await zoning(projectId);
    const style = await inject(app, 'POST', `/api/v1/projects/${projectId}/styles`, {});
    expect(style.status).toBe(201);
    return projectId;
  }

  async function exportProject(projectId: number) {
    const pkg = await inject(app, 'GET', `/api/v1/projects/${projectId}/package`);
    expect(pkg.status).toBe(200);
    const entries = zipEntries(pkg.raw);
    const names = zipEntryNames(pkg.raw);
    // 两个读法必须一致，否则说明有一边切错了
    expect([...entries.keys()]).toEqual(names);
    const readme = entries.get('README.md')?.toString('utf8') ?? '';
    expect(readme).toContain('## 缺失的件');
    return { names, entries, readme };
  }

  it('有体块的项目：zip 里有 deepen.json 与 deepen.md 两个条目', () => {
    expect(full.names).toContain('deepen.json');
    expect(full.names).toContain('deepen.md');
  });

  it('deepen.json 可 JSON.parse，version 是 archai-deepen/1', () => {
    const text = full.entries.get('deepen.json')?.toString('utf8') ?? '';
    const parsed = JSON.parse(text) as { version: string; blocks: unknown[] };
    expect(parsed.version).toBe('archai-deepen/1');
    expect(Array.isArray(parsed.blocks)).toBe(true);
    expect(parsed.blocks.length).toBeGreaterThan(0);
  });

  it('README 里含「九阶段」字样', () => {
    expect(full.readme).toContain('九阶段');
  });

  it('没有体块的项目：zip 里不含 deepen.json，缺件点名体块', async () => {
    const bare = await exportProject(await bareProject());
    expect(bare.names).not.toContain('deepen.json');
    expect(bare.names).not.toContain('deepen.md');
    expect(bare.readme).toContain('体块（先在第 5 步生成一版）');
  });

  it('没有体块的项目：README 应写「缺深化指令」', async () => {
    const bare = await exportProject(await bareProject());
    expect(bare.readme).toContain('缺深化指令');
  });

  it('有体块的项目：zip 打包 DXF、IFC4 与回校清单模板，并支持 columnGrid 参数', async () => {
    expect(full.names).toContain('model/massing.dxf');
    expect(full.names).toContain('model/massing.ifc');
    expect(full.names).toContain('deepen-checklist.json');

    const checklist = JSON.parse(
      full.entries.get('deepen-checklist.json')?.toString('utf8') ?? '{}',
    ) as {
      criteria: { code: string; expected: number }[];
      template: Record<string, number>;
    };
    expect(checklist.criteria.length).toBeGreaterThan(0);
    expect(checklist.template.total_qty).toBeGreaterThan(0);

    const pid = await fullProject();
    const resDefault = await inject(app, 'GET', `/api/v1/projects/${pid}/package`);
    const resDense = await inject(app, 'GET', `/api/v1/projects/${pid}/package?columnGrid=4,4`);
    expect(resDense.status).toBe(200);
    const defaultChecklist = JSON.parse(
      zipEntries(resDefault.raw).get('deepen-checklist.json')?.toString('utf8') ?? '{}',
    ) as { template: { total_qty: number } };
    const denseChecklist = JSON.parse(
      zipEntries(resDense.raw).get('deepen-checklist.json')?.toString('utf8') ?? '{}',
    ) as { template: { total_qty: number } };
    expect(denseChecklist.template.total_qty).toBeGreaterThan(defaultChecklist.template.total_qty);
  });
});
