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
import { heuristicClassify } from '@archai/core';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-case-'));
}

describe('P4 案例模块 · 端到端', () => {
  let app: INestApplication;
  let projectId: number;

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
      payload: { name: '案例测试' },
    });
    projectId = JSON.parse(created.payload).id;
  });

  afterAll(async () => {
    await app?.close();
  });


  it('POST /cases 校验文案与 legacy 一致', async () => {
    const empty = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/cases`, { title: '  ' });
    expect(empty.status).toBe(400);
    expect(empty.body.error).toBe('案例标题不能为空');

    const notText = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/cases`, {
      title: 'x',
      content: { a: 1 },
    });
    expect(notText.status).toBe(400);
    expect(notText.body.error).toBe('案例的标题、链接、正文、备注都必须是文本');
  });

  it('POST /cases 落库并自动分类（关键词路径）', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/cases`, {
      title: '某美术馆',
      url: 'https://example.com/gallery',
      content: '单一体块的整体盒子，封闭立面，中庭串联公共空间。',
    });
    expect(status).toBe(201);
    expect(body.title).toBe('某美术馆');
    expect(body.source).toBe('example.com');
    expect(body.tags).toEqual([]);
    expect(body.category_shape).toBe('大体块');
    expect(body.category_function).toBe('公共空间串联');
    expect(body.image_count).toBe(0);
  });

  it('分类结果与 core 的 heuristicClassify 完全一致（api 不重算）', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/cases`);
    const row = list.body[0];
    const expected = heuristicClassify(row.content, row.title);
    expect(row.category_shape).toBe(expected.shape);
    expect(row.category_function).toBe(expected.function);
  });

  it('无关键词线索时两项都「待定」，不硬套', async () => {
    const { body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/cases`, {
      title: '无关内容',
      content: '这是一段完全没有任何建筑术语的文字。',
    });
    expect(body.category_shape).toBe('待定');
    expect(body.category_function).toBe('待定');
  });

  it('classify=false 时不自动分类', async () => {
    const { body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/cases`, {
      title: '未分类案例',
      content: '曲面异形，中庭共享',
      classify: false,
    });
    expect(body.category_shape).toBe('');
    expect(body.category_function).toBe('');
  });

  it('POST /cases/:id/classify 可重新分类', async () => {
    const created = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/cases`, {
      title: '待分类',
      content: '格栅框架幕墙线条',
      classify: false,
    });
    expect(created.body.category_shape).toBe('');
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/cases/${created.body.id}/classify`);
    expect(status).toBe(201);
    expect(body.category_shape).toBe('线条/框架');
    expect(body.classification.via).toBe('heuristic');
  });

  it('GET /cases 按 id 倒序，含 image_count', async () => {
    const { body } = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/cases`);
    const ids = body.map((c: { id: number }) => c.id);
    expect([...ids].sort((a, b) => b - a)).toEqual(ids);
    for (const c of body) {
      expect(typeof c.image_count).toBe('number');
    }
  });

  it('PATCH 换链接会同步 source；非法字段 400', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/cases`);
    const id = list.body[0].id;
    const { body } = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/cases/${id}`, { url: 'https://other.site/x' });
    expect(body.source).toBe('other.site');

    const bad = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/cases/${id}`, { title: [] });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('案例的标题、链接、正文、备注都必须是文本');
  });

  it('PATCH 清空标题时 400', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/cases`);
    const id = list.body[0].id;
    const bad = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/cases/${id}`, { title: '   ' });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('案例标题不能为空');
  });

  it('POST /cases/fetch 拒绝内网地址（SSRF 守卫），不假装成功', async () => {
    // 抓取已经接入，但必须过安全网：内网地址一律拒
    for (const url of ['http://127.0.0.1:4399/api/v1/health', 'http://192.168.1.1/', 'http://localhost/']) {
      const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/cases/fetch`, { url });
      expect(status, url).toBe(400);
      expect(body.error).toMatch(/不允许访问本机或内网/);
    }
    // 被拒时不该静默建出一条空案例
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/cases`);
    expect(list.body.every((c: { title: string }) => c.title !== '')).toBe(true);
  });

  it('DELETE 案例后列表少一条；删不存在 404', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/cases`);
    const before = list.body.length;
    const id = list.body[0].id;
    const del = await inject(app as NestFastifyApplication, 'DELETE', `/api/v1/cases/${id}`);
    expect(del.status).toBe(200);
    const after = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/cases`);
    expect(after.body.length).toBe(before - 1);

    const missing = await inject(app as NestFastifyApplication, 'DELETE', '/api/v1/cases/999999');
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe('案例不存在');
  });

  it('新增案例写链', async () => {
    const chain = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/chain`);
    const entries = chain.body.filter((e: { kind: string }) => e.kind === 'case');
    expect(entries.length).toBeGreaterThan(0);
    expect(entries[0].ref_type).toBe('case');
  });
});