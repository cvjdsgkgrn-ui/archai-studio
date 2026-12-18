import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import { configureAppAfterInit, configureAppBeforeInit } from '../../packages/api/src/configure-app.js';
import { inject, zipEntryNames } from '../helpers/inject.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-pkgtest-'));
}

function dxf(): string {
  return [
    '0','SECTION','2','ENTITIES',
    '0','LINE','8','A-WALL','10','0','20','0','11','10','21','0',
    '0','ENDSEC','0','EOF','',
  ].join('\n');
}

describe('备份与成果包', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const dir = tempDir();
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = path.join(dir, 'archai.sqlite');
    process.env.ARCHAI_SETTINGS = path.join(dir, 'settings.json');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    configureAppBeforeInit(app as NestFastifyApplication);
    await app.init();
    configureAppAfterInit(app as NestFastifyApplication, { docs: false, serveStatic: false });
    await (app as NestFastifyApplication).getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
  });



  it('GET /backup 返回可用的 zip，且不含 secrets', async () => {
    const res = await inject(app as NestFastifyApplication, 'GET', '/api/v1/backup');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/zip');
    // 文件名按 RFC 5987 双写：ASCII 兜底 + filename* 才是中文正确形式
    expect(String(res.headers['content-disposition'])).toContain('filename*=UTF-8');
    expect(String(res.headers['x-backup-notes'])).toContain('API%20Key');

    // 二进制要读 rawPayload 而不是 payload（light-my-request 对非 JSON 的行为）
    const raw = res.raw;
    expect(raw.length).toBeGreaterThan(1000);
    // zip 魔数 PK\\x03\\x04
    expect(raw[0]).toBe(0x50);
    expect(raw[1]).toBe(0x4b);
    const names = zipEntryNames(raw);
    expect(names).toContain('README.md');
    expect(names).toContain('archai.sqlite');
    // 关键：条目里绝不能有密钥文件。
    // 注意不能对整份字节做 text 搜索 —— README 正文里写着「包里没有 secrets.json」，
    // 那个词本来就会出现。必须查条目名。
    expect(names).not.toContain('secrets.json');
    expect(names).not.toContain('settings.json');
    expect(names.filter((n) => /secret|token|key/i.test(n))).toEqual([]);

    const checked = await inject(app as NestFastifyApplication, 'POST', '/api/v1/backup/check', {
      dataBase64: raw.toString('base64'),
    });
    expect(checked.statusCode).toBe(201);
    const checkBody = checked.body as { ok: boolean; problems: string[]; sqliteBytes: number };
    expect(checkBody.ok).toBe(true);
    expect(checkBody.problems).toEqual([]);
    expect(checkBody.sqliteBytes).toBeGreaterThan(0);

    const badCheck = await inject(app as NestFastifyApplication, 'POST', '/api/v1/backup/check', {
      dataBase64: Buffer.from('not-a-zip').toString('base64'),
    });
    expect(badCheck.statusCode).toBe(201);
    expect((badCheck.body as { ok: boolean }).ok).toBe(false);
  });

  it('POST /backup/restore 安全还原数据库与底图资产，并在还原前自动保护备份', async () => {
    const p1 = await inject(app as NestFastifyApplication, 'POST', '/api/v1/projects', {
      name: '快照前项目',
      brief: '应被还原回来',
    });
    expect(p1.statusCode).toBe(201);
    const snap = await inject(app as NestFastifyApplication, 'GET', '/api/v1/backup');
    expect(snap.statusCode).toBe(200);

    // 破坏性写入：再新建一个项目，然后用旧备份还原，它应当消失。
    const p2 = await inject(app as NestFastifyApplication, 'POST', '/api/v1/projects', {
      name: '快照后新增项目',
      brief: '还原后不应存在',
    });
    expect(p2.statusCode).toBe(201);

    // 非法备份必须 400 拒绝，且不改活库。
    const badRestore = await inject(app as NestFastifyApplication, 'POST', '/api/v1/backup/restore', {
      dataBase64: Buffer.from('corrupt').toString('base64'),
    });
    expect(badRestore.statusCode).toBe(400);

    const restored = await inject(app as NestFastifyApplication, 'POST', '/api/v1/backup/restore', {
      dataBase64: snap.raw.toString('base64'),
    });
    expect(restored.statusCode).toBe(201);
    const rBody = restored.body as {
      ok: boolean;
      safetyBackup: string;
      restored: { projects: number };
    };
    expect(rBody.ok).toBe(true);
    expect(existsSync(rBody.safetyBackup)).toBe(true);

    const list = await inject(app as NestFastifyApplication, 'GET', '/api/v1/projects');
    expect(list.statusCode).toBe(200);
    const names = (list.body as { name: string }[]).map((p) => p.name);
    expect(names).toContain('快照前项目');
    expect(names).not.toContain('快照后新增项目');
  });

  it('备份包含 site-assets，成果包包含场地索引与底图文件', async () => {
    const created = await inject(app as NestFastifyApplication, 'POST', '/api/v1/projects', {
      name: '带底图项目',
      brief: '测试成果包',
    });
    const projectId = (created.body as { id: number }).id;

    const uploaded = await inject(
      app as NestFastifyApplication,
      'POST',
      `/api/v1/projects/${projectId}/attachments`,
      {
        name: 'base.dxf',
        mime: 'application/dxf',
        data: Buffer.from(dxf(), 'utf8').toString('base64'),
      },
    );
    const attachmentId = (uploaded.body as { id: number }).id;
    const imported = await inject(
      app as NestFastifyApplication,
      'POST',
      `/api/v1/projects/${projectId}/site/layers/import`,
      { attachmentId, kind: 'dxf' },
    );
    expect(imported.status).toBe(201);
    const layer = (imported.body as { layer: { id: string; assetId: string } }).layer;

    const backup = await inject(app as NestFastifyApplication, 'GET', '/api/v1/backup');
    expect(backup.statusCode).toBe(200);
    const backupNames = zipEntryNames(backup.raw);
    expect(backupNames).toContain(`site-assets/${projectId}/${layer.assetId}.json.gz`);
    expect(decodeURIComponent(String(backup.headers['x-backup-notes']))).toContain('底图资产');

    const pkg = await inject(
      app as NestFastifyApplication,
      'GET',
      `/api/v1/projects/${projectId}/package`,
    );
    expect(pkg.statusCode).toBe(200);
    const names = zipEntryNames(pkg.raw);
    expect(names).toContain('site/site.json');
    expect(names).toContain(`site/assets/${layer.id}.json.gz`);
    expect(names).toContain(`site/files/${layer.id}-source.dxf`);
    expect(decodeURIComponent(String(pkg.headers['x-package-files']))).toContain('site/site.json');
  });

  it('GET /projects/:id/package 缺件时点名，不静默跳过', async () => {
    const created = await inject(
      app as NestFastifyApplication,
      'POST',
      '/api/v1/projects',
      { name: '空项目', brief: '' },
      { host: '127.0.0.1:4399' },
    );
    const projectId = (created.body as { id: number }).id;
    const res = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/package`);
    expect(res.statusCode).toBe(200);
    const missing = decodeURIComponent(String(res.headers['x-package-missing']));
    expect(missing).toContain('功能分区');
    expect(missing).toContain('体块');
    expect(missing).toContain('风格评估');

    const names = zipEntryNames(res.raw);
    expect(names).toContain('README.md');
    expect(names).toContain('indicators.csv');
  });

  it('GET /projects/999999/package 未知项目 404', async () => {
    const res = await inject(app as NestFastifyApplication, 'GET', '/api/v1/projects/999999/package');
    expect(res.statusCode).toBe(404);
    const body = res.body as { error: string };
    expect(body.error).toBe('项目不存在');
  });

  it('GET /update/check 检查不到时返回结构化结果而非 500', async () => {
    const res = await inject(app as NestFastifyApplication, 'GET', '/api/v1/update/check');
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload) as {
      current: string;
      latest: string;
      hasUpdate: boolean;
      error?: string;
    };
    // 网络不通时 error 有值、hasUpdate 为 false；通时 error 为空。两种都必须 200。
    expect(typeof body.current).toBe('string');
    expect(typeof body.hasUpdate).toBe('boolean');
    if (body.error) expect(body.hasUpdate).toBe(false);
  });
});