import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import { configureAppAfterInit, configureAppBeforeInit } from '../../packages/api/src/configure-app.js';
import { inject } from '../helpers/inject.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-three-'));
}

describe('P4 settings + assets + attachments', () => {
  let app: INestApplication;
  let dir: string;
  let projectId: number;

  beforeAll(async () => {
    dir = tempDir();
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
      payload: { name: '三件套测试' },
    });
    projectId = JSON.parse(created.payload).id;
  });

  afterAll(async () => {
    await app?.close();
  });


  // ── settings ──
  it('GET /settings 返回五块，且永远不含密钥', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'GET', '/api/v1/settings');
    expect(status).toBe(200);
    for (const key of ['ai', 'gateway', 'account', 'ui', 'style']) {
      expect(body).toHaveProperty(key);
    }
    expect(body.ai).toHaveProperty('hasKey');
    expect(body.gateway).toHaveProperty('hasKey');
    expect(body.account).toHaveProperty('hasToken');
    // 任何位置都不能出现 apiKey / token 的明文键
    const json = JSON.stringify(body);
    expect(json).not.toContain('apiKey');
    expect(json).not.toContain('accountToken');
  });

  it('PUT /settings 白名单：非法 provider 被回退，越界数值被夹紧', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'PUT', '/api/v1/settings', {
      ai: { provider: 'not-a-provider', temperature: 99, maxTokens: 99999, model: 123 },
      ui: { theme: 'dark', showGrid: false },
    });
    expect(status).toBe(200);
    expect(body.ai.provider).toBe('mock');
    expect(body.ai.temperature).toBe(2);
    expect(body.ai.maxTokens).toBe(8000);
    // 非字符串的 model 保留原值而不是写进数组
    expect(Array.isArray(body.ai.model)).toBe(false);
    expect(body.ui.theme).toBe('dark');
    expect(body.ui.showGrid).toBe(false);
  });

  it('PUT /settings 的 apiKey 落到 secrets.json，不回显', async () => {
    const secrets = path.join(dir, 'secrets.json');
    await inject(app as NestFastifyApplication, 'PUT', '/api/v1/settings', { ai: { apiKey: 'sk-test-123' } });
    expect(existsSync(secrets)).toBe(true);
    const parsed = JSON.parse(readFileSync(secrets, 'utf8')) as { apiKey?: string };
    expect(parsed.apiKey).toBe('sk-test-123');
    const after = await inject(app as NestFastifyApplication, 'GET', '/api/v1/settings');
    expect(after.body.ai.hasKey).toBe(true);
    expect(JSON.stringify(after.body)).not.toContain('sk-test-123');
    // settings.json 里不该有 apiKey
    const settingsRaw = readFileSync(path.join(dir, 'settings.json'), 'utf8');
    expect(settingsRaw).not.toContain('sk-test-123');
  });

  it('apiKey 传 *** 表示保持原值', async () => {
    await inject(app as NestFastifyApplication, 'PUT', '/api/v1/settings', { ai: { apiKey: 'sk-keep' } });
    await inject(app as NestFastifyApplication, 'PUT', '/api/v1/settings', { ai: { apiKey: '***' } });
    const parsed = JSON.parse(readFileSync(path.join(dir, 'secrets.json'), 'utf8')) as { apiKey?: string };
    expect(parsed.apiKey).toBe('sk-keep');
  });

  it('旧版 ai.freeGateway 迁移到顶层 gateway', async () => {
    // 直接写一份 v1 形状的 settings.json，再让服务重新读
    const settingsPath = path.join(dir, 'settings.json');
    writeFileSync(
      settingsPath,
      JSON.stringify({ ai: { freeGateway: { baseUrl: 'http://127.0.0.1:9999/v1', useGatewayKey: true } } }),
      'utf8',
    );
    // 换一个 dataDir 起一份新实例（缓存按实例存）
    const dir2 = tempDir();
    writeFileSync(
      path.join(dir2, 'settings.json'),
      JSON.stringify({ ai: { freeGateway: { baseUrl: 'http://127.0.0.1:9999/v1', useGatewayKey: true } } }),
      'utf8',
    );
    process.env.ARCHAI_DATA_DIR = dir2;
    process.env.ARCHAI_DB = path.join(dir2, 'archai.sqlite');
    process.env.ARCHAI_SETTINGS = path.join(dir2, 'settings.json');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app2 = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    configureAppBeforeInit(app2);
    await app2.init();
    configureAppAfterInit(app2, { docs: false, serveStatic: false });
    await app2.getHttpAdapter().getInstance().ready();
    const res = await app2.inject({ method: 'GET', url: '/api/v1/settings' });
    const body = JSON.parse(res.payload);
    expect(body.gateway.baseUrl).toBe('http://127.0.0.1:9999/v1');
    expect(body.gateway.useGatewayKey).toBe(true);
    await app2.close();
    // 恢复主实例的 env
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = path.join(dir, 'archai.sqlite');
    process.env.ARCHAI_SETTINGS = path.join(dir, 'settings.json');
  });

  // ── assets ──
  it('POST /assets 校验名称与类型', async () => {
    const empty = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/assets`, { name: '  ' });
    expect(empty.status).toBe(400);
    expect(empty.body.error).toBe('素材名称不能为空');

    const badKind = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/assets`, {
      name: 'x',
      kind: 'nonsense',
    });
    expect(badKind.status).toBe(400);
    expect(badKind.body.error).toBe('素材类型不在可选范围内');
  });

  it('POST /assets 登记成功并写链，tags 存成数组', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/assets`, {
      name: '参考立面图',
      kind: 'drawing',
      note: '南立面',
      tags: ['材料', '立面'],
    });
    expect(status).toBe(201);
    expect(body.name).toBe('参考立面图');
    expect(body.kind).toBe('drawing');
    expect(body.tags).toEqual(['材料', '立面']);

    const chain = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/chain`);
    const assetEntry = chain.body.find((e: { kind: string }) => e.kind === 'asset');
    expect(assetEntry).toBeTruthy();
    expect(assetEntry.ref_type).toBe('asset');
  });

  it('PATCH /assets 改类型时也校验，不静默换成别的', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/assets`);
    const id = list.body[0].id;
    const bad = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/assets/${id}`, { kind: 'nonsense' });
    expect(bad.status).toBe(400);
    const ok = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/assets/${id}`, { name: '改名后' });
    expect(ok.body.name).toBe('改名后');
    expect(ok.body.kind).toBe('drawing');
  });

  it('DELETE /assets 后列表少一条', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/assets`);
    const before = list.body.length;
    const id = list.body[0].id;
    const del = await inject(app as NestFastifyApplication, 'DELETE', `/api/v1/assets/${id}`);
    expect(del.status).toBe(200);
    const after = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/assets`);
    expect(after.body.length).toBe(before - 1);
  });

  // ── attachments ──
  it('POST /attachments 存盘 + 入库，返回的 url 指向上传的 id', async () => {
    const content = Buffer.from('门厅 320㎡\n观众厅 620㎡', 'utf8');
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/attachments`, {
      name: '任务书.txt',
      mime: 'text/plain',
      data: content.toString('base64'),
    });
    expect(status).toBe(201);
    expect(body.name).toBe('任务书.txt');
    expect(body.kind).toBe('text');
    expect(body.size).toBe(content.length);
    expect(body.url).toBe(`/api/v1/attachments/${body.id}/file`);
    // 不该暴露服务器路径
    expect(body).not.toHaveProperty('file');
  });

  it('POST /attachments 的大 base64 body 能过 Fastify 默认 1MB，实际按 uploadLimit 收口', async () => {
    // 1.2 MB 原始字节，base64 后约 1.6 MB；如果没接 bodyLimit，Fastify 会先 413。
    const content = Buffer.alloc(1_200_000, 0x41);
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/attachments`, {
      name: 'large.bin',
      mime: 'application/octet-stream',
      data: content.toString('base64'),
    });
    expect(status).toBe(201);
    expect((body as { size: number }).size).toBe(content.length);
    await inject(app as NestFastifyApplication, 'DELETE', `/api/v1/attachments/${(body as { id: number }).id}`);
  });

  it('POST /attachments 拒收 HTML / SVG / 脚本类', async () => {
    for (const [name, mime] of [
      ['x.html', 'text/html'],
      ['x.svg', 'image/svg+xml'],
      ['x.js', 'application/octet-stream'],
      ['x.css', 'text/css'],
    ] as const) {
      const res = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/attachments`, {
        name,
        mime,
        data: Buffer.from('x').toString('base64'),
      });
      expect(res.status, name).toBe(400);
      expect(res.body.error).toBe('出于安全考虑，不接受 HTML / SVG / 脚本类附件');
    }
  });

  it('POST /attachments 空内容 400', async () => {
    const res = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/attachments`, {
      name: 'empty.txt',
      mime: 'text/plain',
      data: '',
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('附件内容为空');
  });

  it('GET /attachments/:id/file 下载字节与上传一致', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/attachments`);
    const row = list.body[0];
    const res = await (app as NestFastifyApplication).inject({
      method: 'GET',
      url: `/api/v1/attachments/${row.id}/file`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    // 二进制响应不能用 res.payload（light-my-request 对它返回数组），
    // 要读 rawPayload（Buffer）。
    const bytes = Buffer.isBuffer(res.rawPayload) ? res.rawPayload : Buffer.from(res.rawPayload ?? []);
    expect(bytes.toString('utf8')).toContain('观众厅');
    // text/plain 走 inline，其他强制 attachment
    expect(String(res.headers['content-disposition'])).toContain('inline');
  });

  it('GET /attachments/:id/text 读文本类正文', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/attachments`);
    const textRow = list.body.find((a: { kind: string }) => a.kind === 'text');
    const { status, body } = await inject(app as NestFastifyApplication, 'GET', `/api/v1/attachments/${textRow.id}/text`);
    expect(status).toBe(200);
    expect(body.text).toContain('门厅');
  });

  it('GET /attachments/:id/text 对图片明确报需要 OCR，不吐乱码', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const up = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/attachments`, {
      name: 'x.png',
      mime: 'image/png',
      data: png.toString('base64'),
    });
    const res = await inject(app as NestFastifyApplication, 'GET', `/api/v1/attachments/${up.body.id}/text`);
    expect(res.status).toBe(422);
    expect(res.body.error).toContain('OCR');
  });

  it('DELETE /attachments 删库也删盘', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/attachments`);
    const row = list.body[0];
    const del = await inject(app as NestFastifyApplication, 'DELETE', `/api/v1/attachments/${row.id}`);
    expect(del.status).toBe(200);
    const after = await inject(app as NestFastifyApplication, 'GET', `/api/v1/attachments/${row.id}/file`);
    expect(after.status).toBe(404);
  });
});