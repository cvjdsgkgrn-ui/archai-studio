import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, copyFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import { configureAppAfterInit, configureAppBeforeInit } from '../../packages/api/src/configure-app.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-e2e-'));
}

const realDb = path.join(process.cwd(), 'server/data/archai.sqlite');

describe('P4 端到端 · 真实 HTTP 形状', () => {
  let app: INestApplication;
  let dir: string;

  beforeAll(async () => {
    dir = tempDir();
    const copy = path.join(dir, 'archai.sqlite');
    if (existsSync(realDb)) copyFileSync(realDb, copy);
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = copy;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    // 复用线上同一份装配，避免「测试自己的装配」与线上漂移。
    configureAppBeforeInit(app as NestFastifyApplication);
    await app.init();
    configureAppAfterInit(app as NestFastifyApplication, { docs: false, serveStatic: false });
    await (app as NestFastifyApplication).getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  const get = async (url: string) => {
    const res = await (app as NestFastifyApplication).inject({ method: 'GET', url });
    return { status: res.statusCode, body: res.payload ? JSON.parse(res.payload) : null };
  };

  it('GET /projects 返回数组，字段与 legacy 一致', async () => {
    const { status, body } = await get('/api/v1/projects');
    expect(status).toBe(200);
    expect(Array.isArray(body)).toBe(true);
    if (body.length) {
      expect(body[0]).toHaveProperty('id');
      expect(body[0]).toHaveProperty('name');
      expect(body[0]).toHaveProperty('site_data');
      expect(typeof body[0].case_count).toBe('number');
    }
  });

  it('GET /projects/:id 不存在时 404，message 与 legacy 同文案', async () => {
    const { status, body } = await get('/api/v1/projects/999999');
    expect(status).toBe(404);
    // legacy 形状：{ error, code }，不是 { statusCode, message }
    expect(body.error).toBe('项目不存在');
    expect(body.code).toBe('error');
  });

  it('GET /projects/:id/overview 有 project/counts/latest/stages 四块', async () => {
    const list = await get('/api/v1/projects');
    if (!list.body.length) return;
    const id = list.body[0].id;
    const { status, body } = await get(`/api/v1/projects/${id}/overview`);
    expect(status).toBe(200);
    expect(body).toHaveProperty('project');
    expect(body).toHaveProperty('counts');
    expect(body).toHaveProperty('latest');
    expect(body).toHaveProperty('stages');
    for (const k of ['zoning', 'massing', 'debate', 'style']) {
      expect(body.latest).toHaveProperty(k);
    }
    for (const k of ['brief', 'cases', 'debate', 'zoning', 'massing', 'style', 'chain', 'assets']) {
      expect(typeof body.stages[k]).toBe('boolean');
    }
  });

  it('POST /projects 建出项目并按 schema 返回', async () => {
    const res = await (app as NestFastifyApplication).inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { name: 'E2E 项目', brief: '任务书', site: '基地' },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.name).toBe('E2E 项目');
    expect(body.site_data).toEqual({});
  });

  it('POST /projects 名称为空时 400，文案一致', async () => {
    const res = await (app as NestFastifyApplication).inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { name: '   ' },
    });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.payload).error).toBe('项目名称不能为空');
  });

  it('PATCH 只改给的字段', async () => {
    const created = await (app as NestFastifyApplication).inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { name: '原名', brief: '原任务书' },
    });
    const id = JSON.parse(created.payload).id;
    const patched = await (app as NestFastifyApplication).inject({
      method: 'PATCH',
      url: `/api/v1/projects/${id}`,
      payload: { name: '新名' },
    });
    const body = JSON.parse(patched.payload);
    expect(body.name).toBe('新名');
    expect(body.brief).toBe('原任务书');
  });

  it('DELETE 后 GET 404', async () => {
    const created = await (app as NestFastifyApplication).inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { name: '待删' },
    });
    const id = JSON.parse(created.payload).id;
    const del = await (app as NestFastifyApplication).inject({
      method: 'DELETE',
      url: `/api/v1/projects/${id}`,
    });
    expect(del.statusCode).toBe(200);
    expect(JSON.parse(del.payload)).toEqual({ ok: true, deleted: id });
    const after = await get(`/api/v1/projects/${id}`);
    expect(after.status).toBe(404);
  });

  it('/health 与 /meta 仍然可用（回归）', async () => {
    const health = await get('/api/v1/health');
    expect(health.status).toBe(200);
    const meta = await get('/api/v1/meta');
    expect(meta.status).toBe(200);
  });
});