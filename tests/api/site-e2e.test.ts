import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import {
  configureAppAfterInit,
  configureAppBeforeInit,
} from '../../packages/api/src/configure-app.js';
import { inject } from '../helpers/inject.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-site-'));
}

describe('S0 场地模块 · 端到端', () => {
  let app: INestApplication;
  let projectId: number;

  beforeAll(async () => {
    const dir = tempDir();
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = path.join(dir, 'archai.sqlite');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    configureAppBeforeInit(app as NestFastifyApplication);
    await app.init();
    configureAppAfterInit(app as NestFastifyApplication, { docs: false, serveStatic: false });
    await (app as NestFastifyApplication).getHttpAdapter().getInstance().ready();

    const created = await inject(app as NestFastifyApplication, 'POST', '/api/v1/projects', {
      name: '场地测试项目',
      brief: '街角小剧场。',
      site: '基地 60×40 m，南侧临街。',
      site_data: { width: 60, depth: 40, north: 'up' },
    });
    projectId = (created.body as { id: number }).id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('旧项目首次读取自动迁移成 60×40 矩形场地', async () => {
    const { status, body } = await inject(
      app as NestFastifyApplication,
      'GET',
      `/api/v1/projects/${projectId}/site`,
    );
    expect(status).toBe(200);
    const site = body as {
      boundary: { x: number; y: number }[];
      area: number;
      perimeter: number;
      revision: number;
      north_angle: number;
      extent: { x: number; y: number }[] | null;
    };
    expect(site.boundary).toHaveLength(4);
    expect(site.area).toBe(2400);
    expect(site.perimeter).toBe(200);
    expect(site.revision).toBe(1);
    expect(site.north_angle).toBe(0);
    // 没显式保存图框时返回 null，前端用 defaultExtent 自动外扩。
    expect(site.extent).toBeNull();
  });

  it('PATCH 不规则五边形：面积按顶点算，revision +1，写链记录', async () => {
    const boundary = [
      { x: 0, y: 0 },
      { x: 30, y: 0 },
      { x: 42, y: 18 },
      { x: 18, y: 26 },
      { x: 0, y: 12 },
    ];
    const { status, body } = await inject(
      app as NestFastifyApplication,
      'PATCH',
      `/api/v1/projects/${projectId}/site`,
      {
        boundary,
        name: '不规则场地',
      },
    );
    expect(status).toBe(200);
    const site = body as {
      boundary: { x: number; y: number }[];
      area: number;
      revision: number;
      name: string;
    };
    expect(site.boundary).toHaveLength(5);
    expect(site.area).toBeCloseTo(762, 2);
    expect(site.revision).toBe(2);
    expect(site.name).toBe('不规则场地');

    const chain = await inject(
      app as NestFastifyApplication,
      'GET',
      `/api/v1/projects/${projectId}/chain`,
    );
    const entries = (chain.body as { ref_type: string; title: string }[]).filter(
      (entry) => entry.ref_type === 'site',
    );
    expect(entries.length).toBeGreaterThan(0);
    expect(entries[0]!.title).toBe('更新场地边界');
  });

  it('自交边界返回 400，不落库', async () => {
    const before = await inject(
      app as NestFastifyApplication,
      'GET',
      `/api/v1/projects/${projectId}/site`,
    );
    const beforeRevision = (before.body as { revision: number }).revision;
    const { status } = await inject(
      app as NestFastifyApplication,
      'PATCH',
      `/api/v1/projects/${projectId}/site`,
      {
        boundary: [
          { x: 0, y: 0 },
          { x: 10, y: 10 },
          { x: 10, y: 0 },
          { x: 0, y: 10 },
        ],
      },
    );
    expect(status).toBe(400);
    const after = await inject(
      app as NestFastifyApplication,
      'GET',
      `/api/v1/projects/${projectId}/site`,
    );
    expect((after.body as { revision: number }).revision).toBe(beforeRevision);
  });

  it('GET 返回持久化后的不规则边界，而不是每次重置', async () => {
    const { body } = await inject(
      app as NestFastifyApplication,
      'GET',
      `/api/v1/projects/${projectId}/site`,
    );
    expect((body as { boundary: unknown[] }).boundary).toHaveLength(5);
    expect((body as { revision: number }).revision).toBe(2);
  });

  it('不存在的项目返回 404，不建孤儿 site', async () => {
    const { status } = await inject(
      app as NestFastifyApplication,
      'GET',
      '/api/v1/projects/999999/site',
    );
    expect(status).toBe(404);
  });

  it('显式图框保存后原样返回；传 null 回到自动外扩', async () => {
    const explicit = [
      { x: -10, y: -10 },
      { x: 70, y: -10 },
      { x: 70, y: 50 },
      { x: -10, y: 50 },
    ];
    const saved = await inject(
      app as NestFastifyApplication,
      'PATCH',
      `/api/v1/projects/${projectId}/site`,
      { extent: explicit },
    );
    expect(saved.status).toBe(200);
    expect((saved.body as { extent: unknown[] | null }).extent).toHaveLength(4);

    const reset = await inject(
      app as NestFastifyApplication,
      'PATCH',
      `/api/v1/projects/${projectId}/site`,
      { extent: null },
    );
    expect(reset.status).toBe(200);
    expect((reset.body as { extent: unknown[] | null }).extent).toBeNull();
  });

  it('底图图层保存像素尺寸、变换与配准记录，revision +1', async () => {
    const layer = {
      id: 'base-1',
      kind: 'raster',
      name: '总平面.png',
      url: '/api/v1/attachments/1/file',
      attachmentId: 1,
      width: 1200,
      height: 800,
      transform: { scale: 0.1, rotation: 12, tx: -20, ty: 80 },
      opacity: 0.55,
      visible: true,
      locked: false,
      zIndex: 0,
      calibration: {
        points: [
          { x: 100, y: 200 },
          { x: 900, y: 200 },
        ],
        distance: 80,
        bearing: 0,
      },
    };
    const { status, body } = await inject(
      app as NestFastifyApplication,
      'PATCH',
      `/api/v1/projects/${projectId}/site`,
      { layers: [layer] },
    );
    expect(status).toBe(200);
    const site = body as {
      layers: { width: number; height: number; calibration: unknown; locked: boolean }[];
      revision: number;
    };
    expect(site.layers).toHaveLength(1);
    expect(site.layers[0]!.width).toBe(1200);
    expect(site.layers[0]!.height).toBe(800);
    expect(site.layers[0]!.locked).toBe(false);
    expect(site.layers[0]!.calibration).not.toBeNull();
    expect(site.revision).toBeGreaterThan(2);

    const chain = await inject(
      app as NestFastifyApplication,
      'GET',
      `/api/v1/projects/${projectId}/chain`,
    );
    const entries = (chain.body as { ref_type: string; title: string }[]).filter(
      (entry) => entry.ref_type === 'site',
    );
    expect(entries.at(-1)!.title).toBe('更新底图图层');
  });

  it('底图图层像素尺寸非法时返回 400，不把坏数据写进库', async () => {
    const { status } = await inject(
      app as NestFastifyApplication,
      'PATCH',
      `/api/v1/projects/${projectId}/site`,
      {
        layers: [
          {
            id: 'bad-base',
            kind: 'raster',
            width: 0,
            height: 100,
          },
        ],
      },
    );
    expect(status).toBe(400);
  });

  it('DXF 矢量图层保存单位、实体与 CAD 图层显隐，revision +1', async () => {
    const layer = {
      id: 'dxf-1',
      kind: 'dxf',
      name: '总图.dxf',
      url: '/api/v1/attachments/1/file',
      attachmentId: 1,
      width: 1,
      height: 1,
      transform: { scale: 0.001, rotation: 0, tx: 0, ty: 0 },
      opacity: 0.82,
      visible: true,
      locked: false,
      zIndex: 1,
      vectors: [
        {
          type: 'polyline',
          layer: 'A-WALL',
          points: [
            { x: 0, y: 0 },
            { x: 1000, y: 0 },
            { x: 1000, y: 500 },
          ],
          closed: true,
          elevation: null,
        },
      ],
      vectorLayers: [
        { name: 'A-WALL', color: 3, visible: true, entityCount: 1 },
        { name: 'A-GRID', color: 5, visible: false, entityCount: 0 },
      ],
      vectorSource: {
        format: 'dxf',
        units: 'mm',
        unitScale: 0.001,
        counts: [{ type: 'LWPOLYLINE', count: 1 }],
        warnings: ['DXF 含 1 个 INSERT 图块，当前不展开。'],
      },
    };
    const { status, body } = await inject(
      app as NestFastifyApplication,
      'PATCH',
      `/api/v1/projects/${projectId}/site`,
      { layers: [layer] },
    );
    expect(status).toBe(200);
    const site = body as {
      layers: {
        vectors: { type: string; layer: string; points: unknown[] }[];
        vectorLayers: { name: string; visible: boolean }[];
        vectorSource: { units: string; unitScale: number } | null;
      }[];
      revision: number;
    };
    expect(site.layers).toHaveLength(1);
    expect(site.layers[0]!.vectors).toHaveLength(1);
    expect(site.layers[0]!.vectors[0]).toMatchObject({
      type: 'polyline',
      layer: 'A-WALL',
    });
    expect(site.layers[0]!.vectorLayers.find((item) => item.name === 'A-GRID')?.visible).toBe(false);
    expect(site.layers[0]!.vectorSource?.units).toBe('mm');
    expect(site.layers[0]!.vectorSource?.unitScale).toBe(0.001);
    expect(site.revision).toBeGreaterThan(2);
  });

  it('名称可以清空，不把空字符串当成 null 拒绝', async () => {
    const { status, body } = await inject(
      app as NestFastifyApplication,
      'PATCH',
      `/api/v1/projects/${projectId}/site`,
      { name: '' },
    );
    expect(status).toBe(200);
    expect((body as { name: string }).name).toBe('');
  });

  it('大矢量 PATCH 的 body 不被普通 JSON 的 1–2MB 限制挡住', async () => {
    const oneEntity = Array.from({ length: 10000 }, (_, index) => ({ x: index, y: index }));
    const vectors = Array.from({ length: 5 }, () => ({
      type: 'polyline' as const,
      layer: '0',
      points: oneEntity,
      closed: false,
      elevation: null,
    }));
    const layer = {
      id: 'big-vectors',
      kind: 'dxf',
      name: '大矢量.dxf',
      url: '/api/v1/attachments/1/file',
      attachmentId: 1,
      width: 1,
      height: 1,
      transform: { scale: 1, rotation: 0, tx: 0, ty: 0 },
      vectors,
      vectorLayers: [{ name: '0', color: 7, visible: true, entityCount: 5 }],
      vectorSource: {
        format: 'dxf',
        units: 'm',
        unitScale: 1,
        counts: [{ type: 'LWPOLYLINE', count: 5 }],
        warnings: [],
      },
    };
    const { status, body } = await inject(
      app as NestFastifyApplication,
      'PATCH',
      `/api/v1/projects/${projectId}/site`,
      { layers: [layer] },
    );
    expect(status).toBe(200);
    expect((body as { layers: { vectors: unknown[] }[] }).layers[0]!.vectors).toHaveLength(5);
  });

  it('重复的底图图层 id 被拒绝，避免 React key 和后端更新同时命中两条', async () => {
    const layer = {
      id: 'dup-base',
      kind: 'raster',
      name: '重复.png',
      url: '/api/v1/attachments/1/file',
      attachmentId: 1,
      width: 100,
      height: 100,
      transform: { scale: 1, rotation: 0, tx: 0, ty: 0 },
    };
    const { status } = await inject(
      app as NestFastifyApplication,
      'PATCH',
      `/api/v1/projects/${projectId}/site`,
      { layers: [layer, { ...layer, name: '重复2.png' }] },
    );
    expect(status).toBe(400);
  });

  it('启用 ARCHAI_ADMIN_TOKEN 后，site-map/config、site-map/test 与 settings 写入受管理员鉴权保护', async () => {
    const prev = process.env.ARCHAI_ADMIN_TOKEN;
    process.env.ARCHAI_ADMIN_TOKEN = 'e2e-admin-secret';
    try {
      const cfg = await inject(app as NestFastifyApplication, 'GET', '/api/v1/site-map/config');
      expect(cfg.status).toBe(200);
      expect((cfg.body as { adminRequired: boolean }).adminRequired).toBe(true);

      const lanTile = ['http:', '', '192.168.1.20:8080', 'tiles', '{z}', '{x}', '{y}.png'].join('/');
      const noToken = await inject(app as NestFastifyApplication, 'PUT', '/api/v1/site-map/config', {
        customTileUrl: lanTile,
      });
      expect(noToken.status).toBe(401);

      const badToken = await inject(
        app as NestFastifyApplication,
        'PUT',
        '/api/v1/site-map/config',
        { customTileUrl: lanTile },
        { 'x-archai-admin-token': 'wrong' },
      );
      expect(badToken.status).toBe(403);

      const okSave = await inject(
        app as NestFastifyApplication,
        'PUT',
        '/api/v1/site-map/config',
        { customTileUrl: lanTile },
        { 'x-archai-admin-token': 'e2e-admin-secret' },
      );
      expect(okSave.status).toBe(200);
      expect((okSave.body as { activeSource: string }).activeSource).toBe('settings');

      const testBlocked = await inject(app as NestFastifyApplication, 'POST', '/api/v1/site-map/test', {
        source: 'custom',
      });
      expect(testBlocked.status).toBe(401);

      const settingsBlocked = await inject(app as NestFastifyApplication, 'PUT', '/api/v1/settings', {
        map: { customTileUrl: '' },
      });
      expect(settingsBlocked.status).toBe(401);

      const settingsOk = await inject(
        app as NestFastifyApplication,
        'PUT',
        '/api/v1/settings',
        { map: { customTileUrl: '' } },
        { authorization: 'Bearer e2e-admin-secret' },
      );
      expect(settingsOk.status).toBe(200);
    } finally {
      if (prev === undefined) delete process.env.ARCHAI_ADMIN_TOKEN;
      else process.env.ARCHAI_ADMIN_TOKEN = prev;
    }
  });
});
