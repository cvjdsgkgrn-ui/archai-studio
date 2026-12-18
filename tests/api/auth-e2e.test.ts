import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import { configureAppAfterInit, configureAppBeforeInit } from '../../packages/api/src/configure-app.js';
import { inject } from '../helpers/inject.js';

function startMockGateway(): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const body = chunks.length ? (JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>) : {};
      const send = (status: number, payload: unknown) => {
        const text = JSON.stringify(payload);
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(text);
      };

      if (req.url === '/v1/account/send-code' && req.method === 'POST') {
        return send(200, { ok: true, sent: false, devCode: '654321' });
      }
      if (req.url === '/v1/account/register' && req.method === 'POST') {
        if (body.code !== '654321') {
          return send(400, { error: { message: '验证码不正确', code: 'code_wrong' } });
        }
        return send(200, { token: 'sk-test-registered-token', balance: 0, plan: 'free', status: 'active' });
      }
      if (req.url === '/v1/account/login' && req.method === 'POST') {
        if (body.password !== 'secret1234') {
          return send(401, { error: { message: '邮箱或密码不正确', code: 'bad_credentials' } });
        }
        return send(200, { token: 'sk-test-login-token', balance: 250, plan: 'pro', status: 'active' });
      }
      if (req.url === '/v1/account/redeem' && req.method === 'POST') {
        return send(200, { key: 'sk-test-redeem-key', quota: 500, plan: 'studio', userId: 7 });
      }
      if (req.url === '/v1/account/me' && req.method === 'GET') {
        if (req.headers.authorization !== 'Bearer sk-test-login-token' && req.headers.authorization !== 'Bearer sk-test-registered-token' && req.headers.authorization !== 'Bearer sk-test-redeem-key') {
          return send(401, { error: { message: '令牌无效' } });
        }
        return send(200, { plan: 'pro', balance: 250, status: 'active', dailyCap: 100, dailyUsed: 12, maxConcurrency: 3 });
      }
      return send(404, { error: { message: 'not found' } });
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        resolve({ server, url: `http://127.0.0.1:${addr.port}/v1` });
      }
    });
  });
}

describe('Auth 模块（对接 ArchAI 网关 + 游客模式）', () => {
  let app: INestApplication;
  let gw: { server: Server; url: string };

  beforeAll(async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'archai-auth-'));
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = path.join(dir, 'archai.sqlite');
    process.env.ARCHAI_SETTINGS = path.join(dir, 'settings.json');
    process.env.ARCHAI_SECRETS = path.join(dir, 'secrets.json');

    gw = await startMockGateway();

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    configureAppBeforeInit(app as NestFastifyApplication);
    await app.init();
    configureAppAfterInit(app as NestFastifyApplication, { docs: false, serveStatic: false });
    await (app as NestFastifyApplication).getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
    gw?.server.close();
  });

  it('初始为本机游客模式且不回显 token', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'GET', '/api/v1/auth/session');
    expect(status).toBe(200);
    const s = body as { mode: string; loggedIn: boolean; displayName: string; hasToken: boolean };
    expect(s.mode).toBe('guest');
    expect(s.loggedIn).toBe(false);
    expect(s.hasToken).toBe(false);
    expect(s.displayName).toBe('本地建筑师');
  });

  it('支持验证码发送、注册（校验同意条款）、登录并同步查询钱包余额', async () => {
    const badReg = await inject(app as NestFastifyApplication, 'POST', '/api/v1/auth/register', {
      email: 'architect@example.com',
      password: 'secret1234',
      code: '654321',
      termsAccepted: false,
      gatewayUrl: gw.url,
    });
    expect(badReg.status).toBe(400);

    const codeRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/auth/send-code', {
      email: 'architect@example.com',
      gatewayUrl: gw.url,
    });
    expect(codeRes.status).toBe(201);
    expect((codeRes.body as { devCode?: string }).devCode).toBe('654321');

    const regRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/auth/register', {
      email: 'architect@example.com',
      password: 'secret1234',
      code: '654321',
      termsAccepted: true,
      displayName: '张工',
      gatewayUrl: gw.url,
    });
    expect(regRes.status).toBe(201);
    expect((regRes.body as { loggedIn: boolean; hasToken: boolean; displayName: string }).loggedIn).toBe(true);
    expect((regRes.body as { hasToken: boolean }).hasToken).toBe(true);
    expect((regRes.body as { displayName: string }).displayName).toBe('张工');

    const loginRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/auth/login', {
      email: 'architect@example.com',
      password: 'secret1234',
      gatewayUrl: gw.url,
    });
    expect(loginRes.status).toBe(201);
    const logged = loginRes.body as {
      loggedIn: boolean;
      wallet: { balance: number; dailyUsed: number; plan: string };
    };
    expect(logged.loggedIn).toBe(true);
    expect(logged.wallet.balance).toBe(250);
    expect(logged.wallet.dailyUsed).toBe(12);
    expect(logged.wallet.plan).toBe('pro');

    // /health 与 /settings 同步体现已接入，且绝不泄露 token 明文
    const health = await inject(app as NestFastifyApplication, 'GET', '/api/v1/health');
    expect((health.body as { ai: { offline: boolean; provider: string } }).ai.offline).toBe(false);
    expect((health.body as { ai: { provider: string } }).ai.provider).toBe('account');
    expect(JSON.stringify(loginRes.body)).not.toContain('sk-test-login-token');
  });

  it('激活码兑换与退出登录切回游客保留安全边界', async () => {
    const redeemRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/auth/redeem', {
      code: 'ARCHAI-2026-VIP',
      gatewayUrl: gw.url,
    });
    expect(redeemRes.status).toBe(201);
    expect((redeemRes.body as { loggedIn: boolean }).loggedIn).toBe(true);

    const profRes = await inject(app as NestFastifyApplication, 'PATCH', '/api/v1/auth/profile', {
      displayName: '林工工作室',
    });
    expect(profRes.status).toBe(200);
    expect((profRes.body as { displayName: string }).displayName).toBe('林工工作室');

    const outRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/auth/logout');
    expect(outRes.status).toBe(201);
    const out = outRes.body as { mode: string; loggedIn: boolean; hasToken: boolean };
    expect(out.mode).toBe('guest');
    expect(out.loggedIn).toBe(false);
    expect(out.hasToken).toBe(false);
  });
});
