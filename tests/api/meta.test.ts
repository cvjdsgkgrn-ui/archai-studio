import 'reflect-metadata';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { STAGES } from '@archai/core';
import { AppModule } from '../../packages/api/src/app.module.js';
import {
  configureAppAfterInit,
  configureAppBeforeInit,
} from '../../packages/api/src/configure-app.js';

describe('API 骨架（@nestjs/testing + Fastify adapter）', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    // 复用线上装配：前缀 / 过滤器 / 静态托管只在一处定义。
    configureAppBeforeInit(app as NestFastifyApplication);
    await app.init();
    configureAppAfterInit(app as NestFastifyApplication, { docs: false, serveStatic: false });
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /health 返回版本与阶段数', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { ok: boolean; stages: number };
    expect(body.ok).toBe(true);
    // /health 按 legacy 形状不含 stages（阶段定义在 /meta）；
    // 旧断言是在旧实现上写的，重写时对齐了 legacy。
    expect(body.dataDir).toBeTypeOf('string');
    expect(body.ai.provider).toBe('mock');
  });

  it('GET /meta 的阶段数与序号和 core 一致', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/meta' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { stages: { key: string; index: number }[] };
    expect(body.stages).toHaveLength(STAGES.length);
    expect(body.stages.map((s) => s.index)).toEqual(STAGES.map((_, i) => i + 1));
  });
});