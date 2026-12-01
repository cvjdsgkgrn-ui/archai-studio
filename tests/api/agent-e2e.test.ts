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
import { AGENT_TOOLS } from '@archai/core';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-agentapi-'));
}

describe('P5 Agent API', () => {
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


  it('GET /agent/tools 返回工具清单 + forbidden 说明 + AI 状态', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'GET', '/api/v1/agent/tools');
    expect(status).toBe(200);
    const tools = (body as { tools: { name: string; tier: string; description: string }[] }).tools;
    // 数量从 core 读，不写死：写死会让每加一个工具都要改测试，
    // 而真正该断言的是「接口返回的就是 core 里那一份」。
    expect(tools.length).toBe(AGENT_TOOLS.length);
    expect(tools.map((t: { name: string }) => t.name)).toEqual(AGENT_TOOLS.map((t) => t.name));
    for (const t of tools) {
      expect(['read', 'compute', 'write-data']).toContain(t.tier);
      expect(t.description.length).toBeGreaterThan(10);
    }
    // forbidden 要能原样展示给用户：解释「为什么没有这些工具」
    const forbidden = (body as { forbidden: { what: string; reason: string }[] }).forbidden;
    expect(forbidden.length).toBeGreaterThan(0);
    for (const f of forbidden) {
      expect(f.what.length).toBeGreaterThan(0);
      expect(f.reason.length).toBeGreaterThan(10);
    }
    // AI 状态要带 hint
    const ai = (body as { ai: { provider: string; hint: string } }).ai;
    expect(ai.provider).toBe('mock');
    expect(ai.hint).toContain('离线');
  });

  it('GET /agent/tools 不含任何工具实现（只返回契约）', async () => {
    const { body } = await inject(app as NestFastifyApplication, 'GET', '/api/v1/agent/tools');
    const text = JSON.stringify(body);
    expect(text).not.toContain('useFactory');
    expect(text).not.toContain('dispatch');
  });

  it('POST /agent/run 在离线模式下明确说不操作工具，不假装跑过', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/run', {
      question: '帮我排一下功能分区',
    });
    expect(status).toBe(201);
    const result = body as { reply: string; steps: unknown[]; offline: boolean; model: string };
    expect(result.offline).toBe(true);
    expect(result.model).toBe('offline-mock');
    // 离线桩不应产生任何工具调用
    expect(result.steps).toEqual([]);
    expect(result.reply).toContain('离线模式不能操作工具');
    expect(result.reply).toContain('配置 API Key');
  });

  it('POST /agent/run 空问题返回 400，且保留原文', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/run', { question: '   ' });
    expect(status).toBe(400);
    // 通用「服务器内部错误」会让前端无从提示，必须给出可照做的原文
    expect((body as { error: string }).error).toBe('问题不能为空');
  });
});