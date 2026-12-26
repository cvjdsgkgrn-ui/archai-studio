import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import {
  configureAppAfterInit,
  configureAppBeforeInit,
} from '../../packages/api/src/configure-app.js';
import { AI_SVC } from '../../packages/api/src/modules/ai/ai.tokens.js';

describe('Brief 文档导入与图片 OCR 接口（e2e）', () => {
  let app: NestFastifyApplication;
  let dir: string;
  let projectId: number;

  const mockAi = {
    isOffline: () => false,
    ocrImage: async () => ({
      text: '老厂房城市更新项目：主展厅 420㎡，咖啡书店 180㎡，限高 16m。',
      model: 'mock-vision-ocr',
    }),
  };

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'archai-brief-extract-'));
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = path.join(dir, 'archai.sqlite');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AI_SVC)
      .useValue(mockAi)
      .compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    configureAppBeforeInit(app);
    await app.init();
    configureAppAfterInit(app, { docs: false, serveStatic: false });
    await app.getHttpAdapter().getInstance().ready();

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { name: '任务书导入测试项目', brief: '' },
    });
    projectId = JSON.parse(created.payload).id;
  });

  afterAll(async () => {
    await app?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('POST /projects/:id/brief/extract 支持纯文本导入并归档为项目附件', async () => {
    const content = '文创办公复合空间：共享办公区 380㎡、会议室 3间 每间45㎡。';
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/brief/extract`,
      payload: {
        name: 'brief.txt',
        mime: 'text/plain',
        data: Buffer.from(content, 'utf8').toString('base64'),
      },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.engine).toBe('plain-text');
    expect(body.text).toBe(content);
    expect(body.attachment?.id).toBeTypeOf('number');
  });

  it('POST /projects/:id/brief/extract 遇到无文字层的扫描 PDF 时返回 needsPageOcr=true', async () => {
    const minimalEmptyPdf = '%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n';
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/brief/extract`,
      payload: {
        name: 'scan-brief.pdf',
        mime: 'application/pdf',
        data: Buffer.from(minimalEmptyPdf, 'utf8').toString('base64'),
      },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.engine).toBe('pdf-scan');
    expect(body.needsPageOcr).toBe(true);
    expect(body.text).toBe('');
  });

  it('POST /projects/:id/brief/extract 与 POST /attachments/:id/ocr 支持图片文字识别（Vision AI）', async () => {
    // 1x1 透明 PNG
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/brief/extract`,
      payload: {
        name: 'brief-photo.png',
        mime: 'image/png',
        data: pngBase64,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.engine).toBe('vision-ai');
    expect(body.model).toBe('mock-vision-ocr');
    expect(body.text).toContain('主展厅 420㎡');

    const attId = body.attachment.id as number;
    const ocrRes = await app.inject({
      method: 'POST',
      url: `/api/v1/attachments/${attId}/ocr`,
      payload: { hint: '建筑任务书面积表' },
    });
    expect(ocrRes.statusCode).toBe(201);
    const ocrBody = JSON.parse(ocrRes.payload);
    expect(ocrBody.engine).toBe('vision-ai');
    expect(ocrBody.text).toContain('咖啡书店 180㎡');
  });

  it('GET /attachments/ocr/status 返回当前可用 OCR 引擎与预检提示', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/attachments/ocr/status',
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.ready).toBe(true);
    expect(body.preferredEngine).toBe('vision-ai');
    expect(body.engines?.visionAi?.available).toBe(true);
    expect(typeof body.engines?.macosVision?.available).toBe('boolean');
    expect(typeof body.engines?.tesseract?.available).toBe('boolean');
    expect(typeof body.hint).toBe('string');
  });
});
