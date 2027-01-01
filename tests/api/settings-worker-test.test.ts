import { createServer, type Server } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../packages/api/src/app.module.js';
import { configureAppAfterInit, configureAppBeforeInit } from '../../packages/api/src/configure-app.js';
import { inject } from '../helpers/inject.js';

const TEST_TOKEN = 'unit-test-worker-token-never-echo-9f8e7d6c';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-worker-test-'));
}

describe('POST /api/v1/settings/worker/test', () => {
  let app: INestApplication;
  let mockWorker: Server;
  let mockWorkerUrl: string;

  beforeAll(async () => {
    const dir = tempDir();
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = path.join(dir, 'archai.sqlite');
    process.env.ARCHAI_SETTINGS = path.join(dir, 'settings.json');

    mockWorker = createServer((req, res) => {
      res.setHeader('content-type', 'application/json; charset=utf-8');
      if (req.url !== '/health') {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: 'not_found' }));
        return;
      }
      if (req.headers.authorization !== `Bearer ${TEST_TOKEN}`) {
        res.statusCode = 403;
        res.end(JSON.stringify({ error: 'forbidden' }));
        return;
      }
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          ok: true,
          python: '3.12.10',
          sketchupRunning: true,
          targets: ['headless', 'sketchup'],
        }),
      );
    });
    await new Promise<void>((resolve) => mockWorker.listen(0, '127.0.0.1', () => resolve()));
    const addr = mockWorker.address();
    if (!addr || typeof addr === 'string') throw new Error('mock worker listen failed');
    mockWorkerUrl = `http://127.0.0.1:${addr.port}`;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    configureAppBeforeInit(app as NestFastifyApplication);
    await app.init();
    configureAppAfterInit(app as NestFastifyApplication, { docs: false, serveStatic: false });
    await (app as NestFastifyApplication).getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => mockWorker.close(() => resolve()));
  });

  it('拒绝公网域名，不发起出站请求', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', '/api/v1/settings/worker/test', {
      url: 'https://example.com',
      token: TEST_TOKEN,
    });
    expect(status).toBe(201);
    expect(body.ok).toBe(false);
    expect(String(body.error)).toContain('IPv4 私网');
  });

  it('缺少令牌时返回 ok: false', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', '/api/v1/settings/worker/test', {
      url: mockWorkerUrl,
    });
    expect(status).toBe(201);
    expect(body.ok).toBe(false);
    expect(String(body.error)).toContain('令牌');
  });

  it('正确令牌连通 loopback Worker 返回状态与耗时，且响应不泄漏令牌', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', '/api/v1/settings/worker/test', {
      url: mockWorkerUrl,
      token: TEST_TOKEN,
      timeoutMs: 3000,
    });
    expect(status).toBe(201);
    expect(body.ok).toBe(true);
    expect(body.status).toBe(200);
    expect(body.latencyMs).toBeGreaterThanOrEqual(0);
    expect(body.worker?.sketchupRunning).toBe(true);
    expect(body.worker?.python).toBe('3.12.10');
    expect(JSON.stringify(body)).not.toContain(TEST_TOKEN);
  });

  it('错误令牌返回 ok: false 与 status: 403', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', '/api/v1/settings/worker/test', {
      url: mockWorkerUrl,
      token: 'wrong-token-value',
    });
    expect(status).toBe(201);
    expect(body.ok).toBe(false);
    expect(body.status).toBe(403);
    expect(JSON.stringify(body)).not.toContain('wrong-token-value');
  });
});
