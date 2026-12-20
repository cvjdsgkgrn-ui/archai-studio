import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, copyFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import { configureAppAfterInit, configureAppBeforeInit } from '../../packages/api/src/configure-app.js';
import { inject } from '../helpers/inject.js';
import { buildSvg, zoneFillNote } from '@archai/core';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-zoning-'));
}

const realDb = path.join(process.cwd(), 'server/data/archai.sqlite');

describe('P4 分区模块 · 端到端', () => {
  let app: INestApplication;
  let projectId: number;

  beforeAll(async () => {
    const dir = tempDir();
    const copy = path.join(dir, 'archai.sqlite');
    if (existsSync(realDb)) copyFileSync(realDb, copy);
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = copy;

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
        name: '分区测试项目',
        brief: '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡。基地 60×40 m。',
        site: '基地 60m×40m，南侧临街',
        site_data: { width: 60, depth: 40 },
      },
    });
    projectId = JSON.parse(created.payload).id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('POST 生成分区：落库、出图、写链三件事都做到', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/zonings`, {
      brief: '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡。',
      site: '基地 60m×40m，南侧临街',
      site_data: { width: 60, depth: 40 },
    });
    expect(status).toBe(201);
    expect(body.id).toBeGreaterThan(0);
    expect(body.zones.length).toBeGreaterThan(1);
    expect(body.svg).toContain('<svg');
    expect(body.revision).toBe(1);
    expect(body.site_w).toBe(60);
    expect(body.site_d).toBe(40);
    // 竖向信息与基地一起落库，体块阶段要读
    expect(body.site_data).toBeTypeOf('object');
  });

  it('生成分区会在思维链留一条 zoning 记录', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/chain`);
    expect(status).toBe(200);
    const zoningEntries = body.filter((e: { kind: string }) => e.kind === 'zoning');
    expect(zoningEntries.length).toBeGreaterThan(0);
    expect(zoningEntries[0].ref_type).toBe('zoning');
    expect(zoningEntries[0].ref_id).toBeGreaterThan(0);
    // seq 连续
    const seqs = body.map((e: { seq: number }) => e.seq);
    expect(seqs).toEqual([...seqs].sort((a: number, b: number) => a - b));
  });

  it('GET 单条时会按当前数据重画 SVG（不返回库里的旧图）', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/zonings`);
    const id = list.body[0].id;
    const { body } = await inject(app as NestFastifyApplication, 'GET', `/api/v1/zonings/${id}`);
    const expected = buildSvg({
      zones: body.zones,
      info: { width: body.site_w, depth: body.site_d, area: body.site_area },
      title: body.name,
      analysis: body.analysis || '',
    });
    expect(body.svg).toBe(expected);
  });

  it('GET /zonings/:id/svg 返回 image/svg+xml', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/zonings`);
    const id = list.body[0].id;
    const res = await (app as NestFastifyApplication).inject({
      method: 'GET',
      url: `/api/v1/zonings/${id}/svg`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('image/svg+xml');
    expect(res.payload).toContain('<svg');
  });

  it('PATCH 改 zones 会 revision +1，且 zones 被归一化', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/zonings`);
    const row = list.body[0];
    const patched = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/zonings/${row.id}`, {
      zones: [{ label: '改造后的厅', x: 5, y: 5, w: 40, h: 30 }],
    });
    expect(patched.status).toBe(200);
    expect(patched.body.revision).toBe(2);
    expect(patched.body.zones).toHaveLength(1);
    // 归一化补了 id / kind / floors / color
    expect(patched.body.zones[0].id).toBeTruthy();
    expect(patched.body.zones[0].floors).toBe(1);
    expect(patched.body.zones[0].kind).toBe('volume');
  });

  it('PATCH 传非数组 zones 时 400，文案与 legacy 一致', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/zonings`);
    const id = list.body[0].id;
    const bad = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/zonings/${id}`, { zones: 'not-an-array' });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('分区数据必须是数组');

    const badItem = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/zonings/${id}`, { zones: [null] });
    expect(badItem.status).toBe(400);
    expect(badItem.body.error).toBe('分区数据里有一项不是有效对象');
  });

  it('面积口径：显式给就用；只有尺寸真变了才重算', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/zonings`);
    const row = list.body[0];
    // 带上同样的宽高 + 一个非矩形面积，不该被拉回 w×d
    const kept = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/zonings/${row.id}`, {
      site_w: row.site_w,
      site_d: row.site_d,
      site_area: 6000,
    });
    expect(kept.body.site_area).toBe(6000);

    // 改了宽，按新宽重算
    const resized = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/zonings/${row.id}`, { site_w: 50 });
    expect(resized.body.site_area).toBe(Math.round(50 * row.site_d * 10) / 10);
  });

  it('duplicate 拷贝当前这份，不是重新生成', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/zonings`);
    const row = list.body[0];
    const dup = await inject(app as NestFastifyApplication, 'POST', `/api/v1/zonings/${row.id}/duplicate`);
    expect(dup.status).toBe(201);
    expect(dup.body.name).toBe(`${row.name} 副本`);
    expect(dup.body.zones.length).toBe(row.zones.length);
    expect(dup.body.revision).toBe(1);
    expect(dup.body.project_id).toBe(projectId);
  });

  it('DELETE 后 GET 404，文案一致', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/zonings`);
    const id = list.body[0].id;
    const del = await inject(app as NestFastifyApplication, 'DELETE', `/api/v1/zonings/${id}`);
    expect(del.status).toBe(200);
    expect(del.body).toEqual({ ok: true, deleted: id });
    const after = await inject(app as NestFastifyApplication, 'GET', `/api/v1/zonings/${id}`);
    expect(after.status).toBe(404);
    expect(after.body.error).toBe('分区不存在');
  });

  it('列表按 id 倒序，新的在前', async () => {
    const { body } = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/zonings`);
    const ids = body.map((z: { id: number }) => z.id);
    expect([...ids].sort((a, b) => b - a)).toEqual(ids);
  });

  it('legacy_note 对越界/重叠的旧分区给出提示', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/zonings`);
    const row = list.body[0];
    // 手写两份重叠的分区
    const patched = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/zonings/${row.id}`, {
      zones: [
        { label: 'A', x: 0, y: 0, w: 60, h: 40 },
        { label: 'B', x: 0, y: 0, w: 60, h: 40 },
      ],
      site_area: 1000,
    });
    const note = zoneFillNote(patched.body.zones, 1000);
    expect(patched.body.legacy_note).toBe(note);
  });

  it('第 1 阶段场地修改后，空参生成分区直接沿用场地边界尺寸与净面积', async () => {
    const pRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/projects', {
      name: '场地联动项目',
      brief: '小剧场。观众厅 400㎡。',
      site: '基地 60×40m，南侧临街',
      site_data: { width: 60, depth: 40 },
    });
    const pid = (pRes.body as { id: number }).id;

    // 显式更新第 1 阶段场地为 50×30（1500 ㎡）
    const sitePatch = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/projects/${pid}/site`, {
      boundary: [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 50, y: 30 },
        { x: 0, y: 30 },
      ],
    });
    expect(sitePatch.status).toBe(200);

    const zRes = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${pid}/zonings`, {});
    expect(zRes.status).toBe(201);
    expect(zRes.body.site_w).toBe(50);
    expect(zRes.body.site_d).toBe(30);
    expect(zRes.body.site_area).toBe(1500);
  });

  it('不规则 L 形场地生成分区时自动裁剪并保留多边形与净面积', async () => {
    const pRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/projects', {
      name: 'L形场地项目',
      brief: '社区文化中心。展厅 400㎡、阅览 300㎡、咖啡 150㎡。',
      site: 'L 形地块，南侧临街',
      site_data: {},
    });
    const pid = (pRes.body as { id: number }).id;

    // 60×40 外接框去掉右上 30×20，净面积 1800 ㎡
    const lBoundary = [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 20 },
      { x: 30, y: 20 },
      { x: 30, y: 40 },
      { x: 0, y: 40 },
    ];
    const sitePatch = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/projects/${pid}/site`, {
      boundary: lBoundary,
    });
    expect(sitePatch.status).toBe(200);

    const zRes = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${pid}/zonings`, {});
    expect(zRes.status).toBe(201);
    expect(zRes.body.site_w).toBe(60);
    expect(zRes.body.site_d).toBe(40);
    expect(zRes.body.site_area).toBe(1800);
    expect(zRes.body.analysis).toContain('不规则场地红线');
    expect(zRes.body.svg).toContain('<polygon points=');
    const hasPoly = (zRes.body.zones as { polygon?: unknown[] }[]).some(
      (z) => Array.isArray(z.polygon) && z.polygon.length >= 3,
    );
    expect(hasPoly).toBe(true);
  });
});