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

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-sm-'));
}

describe('P4 style + memoranda', () => {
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
      payload: {
        name: '风格与备忘测试',
        brief: '现代简约的几何体量，青砖木构回应乡土在地，参数化曲面幕墙表皮，中庭庭院组织公共空间。',
        site: '南侧临街，西侧有河',
      },
    });
    projectId = JSON.parse(created.payload).id;
  });

  afterAll(async () => {
    await app?.close();
  });


  // ── style ──
  it('POST /styles 出六维分数，leading 非空，写链', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/styles`, {});
    expect(status).toBe(201);
    expect(Array.isArray(body.dims)).toBe(true);
    expect(body.dims.length).toBe(6);
    expect(body.leading.length).toBeGreaterThan(0);
    expect(body.mode).toBe('rule');
    expect(body.suggestion.length).toBeGreaterThan(10);

    const chain = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/chain`);
    const entry = chain.body.find((e: { kind: string }) => e.kind === 'style');
    expect(entry).toBeTruthy();
    expect(entry.ref_type).toBe('style');
  });

  it('分数与 core 的 scoreStyle 完全一致（api 层不重算）', async () => {
    const { scoreStyle } = await import('@archai/core');
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/styles`);
    const row = list.body[0];
    const expected = scoreStyle({
      brief: '现代简约的几何体量，青砖木构回应乡土在地，参数化曲面幕墙表皮，中庭庭院组织公共空间。',
      site: '南侧临街，西侧有河',
      cases: [],
    });
    expect(row.dims).toEqual(expected.dims);
    expect(row.leading).toEqual(expected.leading);
  });

  it('只给两个维度时只算两维（enabledDims 生效）', async () => {
    const { body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/styles`, {
      enabledDims: ['现代简约', '绿色低碳'],
    });
    expect(body.dims.length).toBe(2);
    expect(body.dims.map((d: { label: string }) => d.label).sort()).toEqual(
      ['现代简约', '绿色低碳'].sort(),
    );
  });

  it('列表按 id 倒序；删除不存在时 404', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/styles`);
    const ids = list.body.map((s: { id: number }) => s.id);
    expect([...ids].sort((a, b) => b - a)).toEqual(ids);

    const missing = await inject(app as NestFastifyApplication, 'DELETE', '/api/v1/styles/999999');
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe('风格记录不存在');
  });

  it('DELETE 后列表少一条', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/styles`);
    const before = list.body.length;
    const id = list.body[0].id;
    const del = await inject(app as NestFastifyApplication, 'DELETE', `/api/v1/styles/${id}`);
    expect(del.status).toBe(200);
    const after = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/styles`);
    expect(after.body.length).toBe(before - 1);
  });

  // ── memoranda ──
  it('POST /memoranda 校验文案与 legacy 一致', async () => {
    const empty = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/memoranda`, { content: '   ' });
    expect(empty.status).toBe(400);
    expect(empty.body.error).toBe('备忘内容不能为空');

    const notText = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/memoranda`, { content: 123 });
    expect(notText.status).toBe(400);
    expect(notText.body.error).toBe('备忘内容必须是文本');

    const tooLong = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/memoranda`, {
      content: 'x'.repeat(4001),
    });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error).toBe('单条备忘不超过 4000 字');
  });

  it('POST /memoranda 落库并按时间正序返回', async () => {
    await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/memoranda`, {
      content: '先确认退线',
      pinned: true,
    });
    await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/memoranda`, { content: '舞台净高要 12m' });
    const { body } = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/memoranda`);
    expect(body.length).toBe(2);
    expect(body[0].content).toBe('先确认退线');
    expect(body[0].pinned).toBe(1);
    expect(body[1].role).toBe('user');
  });

  it('PATCH 改内容与置顶', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/memoranda`);
    const id = list.body[1].id;
    const { status, body } = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/memoranda/${id}`, {
      content: '舞台净高改为 14m',
      pinned: true,
    });
    expect(status).toBe(200);
    expect(body.content).toBe('舞台净高改为 14m');
    expect(body.pinned).toBe(1);

    const empty = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/memoranda/${id}`, { content: '   ' });
    expect(empty.status).toBe(400);
    expect(empty.body.error).toBe('备忘内容不能为空');
  });

  it('POST /memoranda/ask 已接通 AiService：离线模式下先落库提问再写入离线示例回答', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/memoranda/ask`, {
      content: '这个体量还能怎么收？',
    });
    expect(status).toBe(201);
    expect(body.offline).toBe(true);
    expect(body.question?.role).toBe('user');
    expect(body.question?.content).toBe('这个体量还能怎么收？');
    expect(body.answer?.role).toBe('ai');
    expect(String(body.answer?.content ?? '')).toContain('离线示例');

    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/memoranda`);
    expect(
      list.body.some(
        (m: { content: string; role: string }) => m.role === 'user' && m.content === '这个体量还能怎么收？',
      ),
    ).toBe(true);
    expect(list.body.some((m: { role: string }) => m.role === 'ai')).toBe(true);
  });

  it('DELETE 备忘后列表少一条；删不存在 404', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/memoranda`);
    const before = list.body.length;
    const id = list.body[0].id;
    const del = await inject(app as NestFastifyApplication, 'DELETE', `/api/v1/memoranda/${id}`);
    expect(del.status).toBe(200);
    const after = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/memoranda`);
    expect(after.body.length).toBe(before - 1);

    const missing = await inject(app as NestFastifyApplication, 'DELETE', '/api/v1/memoranda/999999');
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe('备忘不存在');
  });
});