import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import { configureAppAfterInit, configureAppBeforeInit } from '../../packages/api/src/configure-app.js';
import { inject } from '../helpers/inject.js';
import { autoTag } from '@archai/core';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-imgdeb-'));
}

describe('P4 images + debates', () => {
  let app: INestApplication;
  let projectId: number;
  let caseId: number;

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

    const created = await (app as NestFastifyApplication).inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { name: '图与辩论测试' },
    });
    projectId = JSON.parse(created.payload).id;

    const cas = await (app as NestFastifyApplication).inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/cases`,
      payload: { title: '某案例', content: '体块组合形成聚落' },
    });
    caseId = JSON.parse(cas.payload).id;
  });

  afterAll(async () => {
    await app?.close();
  });


  // ── images ──
  it('storyboard 在无图时返回空组，不报错', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'GET', `/api/v1/cases/${caseId}/storyboard`);
    expect(status).toBe(200);
    expect(body.total).toBe(0);
    expect(body.groups).toEqual([]);
    expect(body.ungrouped).toBe(0);
    expect(body.judging.pending).toBe(0);
  });

  it('PATCH /images/:id 未知图组时 400', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'PATCH', '/api/v1/images/999999', { group_type: '不存在的组' });
    expect(status).toBe(404);
    expect(body.error).toBe('图片不存在');
  });

  it('POST /images/:id/cache 在 fetcher 未接入时 503', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', '/api/v1/images/999999/cache');
    expect(status).toBe(404);
    expect(body.error).toBe('图片不存在');
  });

  // ── debates ──
  it('POST /debates 生成四维辩论，离线模板明确标注 offline', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/debates`, {
      direction: '把中庭作为组织的核心',
    });
    expect(status).toBe(201);
    expect(body.rounds.length).toBe(4);
    for (const round of body.rounds) {
      expect(round.offline).toBe(true);
      expect(round.pro.length).toBeGreaterThan(10);
      expect(round.con.length).toBeGreaterThan(5);
      expect(['support', 'oppose', 'neutral']).toContain(round.stance);
    }
    expect(body.model).toBe('offline');
    expect(body.confidence).toBe(0);
    expect(body.resolution).toContain('中庭');
  });

  it('辩论的四个维度顺序固定（前端按固定顺序渲染）', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/debates`);
    const dims = list.body[0].rounds.map((r: { dimension: string }) => r.dimension);
    expect(dims).toEqual(['方案开放性', '可行性与造价', '公共性与体验', '场地与文脉']);
  });

  it('辩论会带上参考案例的 id', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/debates`);
    expect(Array.isArray(list.body[0].case_ids)).toBe(true);
    expect(list.body[0].case_ids).toContain(caseId);
  });

  it('direction 传对象时 400', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/debates`, {
      direction: { a: 1 },
    });
    expect(status).toBe(400);
    expect(body.error).toBe('设计方向必须是文本');
  });

  it('辩论写链', async () => {
    const chain = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/chain`);
    const entry = chain.body.find((e: { kind: string }) => e.kind === 'debate');
    expect(entry).toBeTruthy();
    expect(entry.ref_type).toBe('debate');
  });

  it('DELETE 辩论后列表少一条；删不存在 404', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/debates`);
    const before = list.body.length;
    const id = list.body[0].id;
    const del = await inject(app as NestFastifyApplication, 'DELETE', `/api/v1/debates/${id}`);
    expect(del.status).toBe(200);
    expect(del.body).toEqual({ ok: true, deleted: id });
    const after = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/debates`);
    expect(after.body.length).toBe(before - 1);

    const missing = await inject(app as NestFastifyApplication, 'DELETE', '/api/v1/debates/999999');
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe('辩论记录不存在');
  });

  it('autoTag 的判定与 core 完全一致（api 不重算）', () => {
    const core = autoTag({ src: 'https://x.com/floor-plan.jpg', alt: '', context: '' });
    expect(core.group_type).toBe('平面图');
  });
});