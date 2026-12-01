import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import { configureAppAfterInit, configureAppBeforeInit } from '../../packages/api/src/configure-app.js';
import { inject } from '../helpers/inject.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-meta-'));
}

describe('P4 /meta 完整性与静态托管', () => {
  let app: INestApplication;
  let clientDir: string;

  beforeAll(async () => {
    const dir = tempDir();
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = path.join(dir, 'archai.sqlite');
    process.env.ARCHAI_SETTINGS = path.join(dir, 'settings.json');

    // 造一个最小前端产物目录
    clientDir = path.join(dir, 'client');
    mkdirSync(path.join(clientDir, 'assets'), { recursive: true });
    writeFileSync(path.join(clientDir, 'index.html'), '<!doctype html><div id="root"></div>', 'utf8');
    writeFileSync(path.join(clientDir, 'assets', 'app-abc123.js'), 'console.log("hi")', 'utf8');
    writeFileSync(path.join(clientDir, 'favicon.ico'), 'icon', 'utf8');
    process.env.ARCHAI_CLIENT_DIR = clientDir;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    // 复用线上同一份装配（含前缀、错误过滤器与静态托管），
    // 否则测的是「测试里的装配」，线上少一行就测不出来。
    configureAppBeforeInit(app as NestFastifyApplication);
    await app.init();
    configureAppAfterInit(app as NestFastifyApplication, { docs: false, clientDir });
    await (app as NestFastifyApplication).getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.ARCHAI_CLIENT_DIR;
  });


  // ── /meta 完整性 ──
  it('/meta 返回全部 10 个维度表，一项都不能少', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'GET', '/api/v1/meta');
    expect(status).toBe(200);
    const required = [
      'version',
      'stages',
      'styleDims',
      'shapeDims',
      'functionDims',
      'zoneKinds',
      'componentTypes',
      'imageGroups',
      'chainKinds',
      'assetKinds',
      'debateDimensions',
    ];
    for (const key of required) {
      expect(body, `缺少 ${key}`).toHaveProperty(key);
    }
  });

  it('每个维度表都非空，且元素带 key/label（或纯 label）', async () => {
    const { body } = await inject(app as NestFastifyApplication, 'GET', '/api/v1/meta');
    // 前端直接遍历这些数组建下拉框，空数组＝整片空白且不报错
    expect(body.stages.length).toBeGreaterThan(0);
    expect(body.styleDims.length).toBeGreaterThan(0);
    expect(body.shapeDims.length).toBe(4);
    expect(body.functionDims.length).toBe(4);
    expect(body.zoneKinds.length).toBe(5);
    expect(body.componentTypes.length).toBeGreaterThan(0);
    expect(body.imageGroups.length).toBe(5);
    expect(body.chainKinds.length).toBe(8);
    expect(body.assetKinds.length).toBe(5);
    expect(body.debateDimensions.length).toBe(4);

    for (const dim of body.zoneKinds) {
      expect(typeof dim.key).toBe('string');
      expect(typeof dim.label).toBe('string');
    }
    for (const dim of body.debateDimensions) {
      expect(typeof dim.key).toBe('string');
      expect(typeof dim.hint).toBe('string');
    }
  });

  it('shapeDims/functionDims 是标签字符串数组（前端按值匹配分类结果）', async () => {
    const { body } = await inject(app as NestFastifyApplication, 'GET', '/api/v1/meta');
    for (const label of body.shapeDims) expect(typeof label).toBe('string');
    for (const label of body.functionDims) expect(typeof label).toBe('string');
    // 与分类器写库的值必须同一套
    expect(body.shapeDims).toContain('大体块');
    expect(body.functionDims).toContain('公共空间串联');
  });

  it('imageGroups 的 label 与自动归类的 group_type 同一套', async () => {
    const { body } = await inject(app as NestFastifyApplication, 'GET', '/api/v1/meta');
    const labels = body.imageGroups.map((g: { label: string }) => g.label);
    expect(labels).toEqual(['场地图', '体块图', '平面图', '空间图', '细部图']);
  });

  it('/health 含 ok/version/uptime/ai/db/dataDir', async () => {
    const { body } = await inject(app as NestFastifyApplication, 'GET', '/api/v1/health');
    expect(body.ok).toBe(true);
    expect(typeof body.version).toBe('string');
    expect(typeof body.uptime).toBe('number');
    expect(body.db).toBe('sqlite');
    expect(typeof body.dataDir).toBe('string');
    // AI 未接入时明确报 mock + offline，不假装已配置
    expect(body.ai.provider).toBe('mock');
    expect(body.ai.offline).toBe(true);
  });

  // ── 静态托管 ──
  it('GET / 返回 index.html（no-store）', async () => {
    const { status, headers, payload } = await inject(app as NestFastifyApplication, 'GET', '/');
    expect(status).toBe(200);
    expect(headers['content-type']).toContain('text/html');
    expect(headers['cache-control']).toBe('no-store');
    expect(payload).toContain('<div id="root">');
  });

  it('带 hash 的产物可长缓存', async () => {
    const { status, headers, payload } = await inject(app as NestFastifyApplication, 'GET', '/assets/app-abc123.js');
    expect(status).toBe(200);
    expect(headers['content-type']).toContain('text/javascript');
    expect(headers['cache-control']).toContain('immutable');
    expect(payload).toContain('console.log');
  });

  it('前端路由回退到 index.html', async () => {
    const { status, payload } = await inject(app as NestFastifyApplication, 'GET', '/projects/42/zoning');
    expect(status).toBe(200);
    expect(payload).toContain('<div id="root">');
  });

  it('缺失的静态资源是真 404，不回退成 HTML', async () => {
    const { status, payload } = await inject(app as NestFastifyApplication, 'GET', '/assets/missing-xyz.js');
    expect(status).toBe(404);
    // 关键：不能返回 index.html。否则浏览器报 Unexpected token '<'
    expect(payload).not.toContain('<div id="root">');
  });

  it('/api/ 下的未知路径是 JSON 404，不回退 HTML', async () => {
    const { status, body, headers } = await inject(app as NestFastifyApplication, 'GET', '/api/v1/nope');
    expect(status).toBe(404);
    expect(headers['content-type']).toContain('application/json');
    expect(body.code).toBe('not_found');
  });

  it('路径穿越被拒（../ 不能读到数据目录）', async () => {
    for (const url of [
      '/../archai.sqlite',
      '/..%2Farchai.sqlite',
      '/assets/../../archai.sqlite',
    ]) {
      const { status, payload } = await inject(app as NestFastifyApplication, 'GET', url);
      // 要么 404，要么回退到 index.html —— 绝不能返回 sqlite 内容
      expect(payload).not.toContain('SQLite format');
      expect([200, 404]).toContain(status);
    }
  });
});