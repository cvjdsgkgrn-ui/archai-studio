import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import { configureAppAfterInit, configureAppBeforeInit } from '../../packages/api/src/configure-app.js';
import { hostnameOf, rejectReason } from '../../packages/api/src/common/localhost-guard.js';
import { inject } from '../helpers/inject.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-guard-new-'));
}

describe('本机访问边界', () => {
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

  /** 守卫测试主要看头，所以把 headers 提前到第二个参数更顺手。 */
  const call = (url: string, headers: Record<string, string> = {}, method = 'GET', payload?: unknown) =>
    inject(app as NestFastifyApplication, method, url, payload, headers);

  it('正常访问放行', async () => {
    const res = await call('/api/v1/health', { host: '127.0.0.1:4399' });
    expect(res.status).toBe(200);
  });

  it('localhost 这种回环名也放行', async () => {
    const res = await call('/api/v1/health', { host: 'localhost:4399' });
    expect(res.status).toBe(200);
  });

  it('IPv6 回环放行', async () => {
    const res = await call('/api/v1/health', { host: '[::1]:4399' });
    expect(res.status).toBe(200);
  });

  it('DNS 重绑定：陌生 Host 读接口被拒', async () => {
    const res = await call('/api/v1/health', { host: 'evil.example.com' });
    expect(res.status).toBe(403);
    const body = res.body as { error: string; code: string };
    expect(body.code).toBe('forbidden_host');
    expect(body.error).toContain('evil.example.com');
    expect(body.error).toContain('只给本机用');
  });

  it('DNS 重绑定：陌生 Host 连写也拒', async () => {
    const res = await call('/api/v1/projects', { host: 'evil.example.com', 'content-type': 'application/json' }, 'POST', {
      name: 'x',
    });
    expect(res.status).toBe(403);
  });

  it('跨站写入：Host 对但 Origin 陌生，POST 被拒', async () => {
    const res = await call(
      '/api/v1/projects',
      { host: '127.0.0.1:4399', origin: 'https://evil.example.com', 'content-type': 'application/json' },
      'POST',
      { name: 'x' },
    );
    expect(res.status).toBe(403);
    const body = res.body as { error: string };
    expect(body.error).toContain('跨站写入被拒绝');
  });

  it('跨站读取：GET 不查 Origin（读响应需要 CORS，跨站读不到）', async () => {
    const res = await call('/api/v1/health', { host: '127.0.0.1:4399', origin: 'https://evil.example.com' });
    expect(res.status).toBe(200);
  });

  it('无 Origin 的 POST 放行（curl / 桌面壳）', async () => {
    const res = await call(
      '/api/v1/projects',
      { host: '127.0.0.1:4399', 'content-type': 'application/json' },
      'POST',
      { name: 'curl 建的' },
    );
    expect(res.status).toBe(201);
  });

  it('同源 Origin 的 POST 放行', async () => {
    const res = await call(
      '/api/v1/projects',
      { host: '127.0.0.1:4399', origin: 'http://127.0.0.1:4399', 'content-type': 'application/json' },
      'POST',
      { name: '同源建的' },
    );
    expect(res.status).toBe(201);
  });

  it('ARCHAI_ALLOWED_HOSTS 可加白名单', () => {
    process.env.ARCHAI_ALLOWED_HOSTS = 'nas.local,192.168.1.20';
    expect(rejectReason({ headers: { host: 'nas.local:4399' }, method: 'GET' })).toBeNull();
    expect(rejectReason({ headers: { host: '192.168.1.20:4399' }, method: 'GET' })).toBeNull();
    expect(rejectReason({ headers: { host: 'other.local' }, method: 'GET' })).toContain('不接受');
    delete process.env.ARCHAI_ALLOWED_HOSTS;
  });

  it('没有 Host 头时放行（裸 socket / HTTP/1.0）', () => {
    expect(rejectReason({ headers: {}, method: 'GET' })).toBeNull();
    expect(rejectReason({ headers: {}, method: 'POST' })).toBeNull();
  });

  it('hostnameOf 处理端口与 IPv6 方括号', () => {
    expect(hostnameOf('127.0.0.1:4399')).toBe('127.0.0.1');
    expect(hostnameOf('LocalHost:80')).toBe('localhost');
    expect(hostnameOf('[::1]:4399')).toBe('[::1]');
    expect(hostnameOf('')).toBe('');
  });
});