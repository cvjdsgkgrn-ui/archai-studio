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

describe('案例多源初筛、批量采纳与结构化档案接口（e2e）', () => {
  let app: NestFastifyApplication;
  let dir: string;
  let projectId: number;

  beforeAll(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'archai-case-discover-'));
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = path.join(dir, 'archai.sqlite');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    configureAppBeforeInit(app);
    await app.init();
    configureAppAfterInit(app, { docs: false, serveStatic: false });
    await app.getHttpAdapter().getInstance().ready();

    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { name: '案例爬虫测试项目', brief: '' },
    });
    projectId = JSON.parse(created.payload).id;
  });

  afterAll(async () => {
    await app?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('POST /projects/:id/cases/discover 返回候选初筛池且不污染正式案例表', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/cases/discover`,
      payload: {
        keywordsZh: ['老厂房改造', '书店咖啡', '城市更新'],
        keywordsEn: ['industrial adaptive reuse', 'bookstore cafe'],
        sources: ['builtin'],
      },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.candidates.length).toBeGreaterThan(0);
    expect(body.sourceStatuses[0]?.sourceId).toBe('builtin');

    // 确认未直接写入正式 cases 表
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/cases`,
    });
    expect(JSON.parse(listRes.payload)).toHaveLength(0);
  });

  it('POST /projects/:id/cases/adopt 批量采纳入库并自动去重，支持 PATCH 合并 external_meta', async () => {
    const discoverRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/cases/discover`,
      payload: {
        keywordsZh: ['工业改造', '展厅'],
        keywordsEn: ['adaptive reuse'],
        sources: ['builtin'],
      },
    });
    const firstCandidate = JSON.parse(discoverRes.payload).candidates[0];

    const adoptRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/cases/adopt`,
      payload: { candidates: [firstCandidate] },
    });
    expect(adoptRes.statusCode).toBe(201);
    const adoptBody = JSON.parse(adoptRes.payload);
    expect(adoptBody.adopted).toHaveLength(1);
    expect(adoptBody.skipped).toBe(0);
    const caseId = adoptBody.adopted[0].id as number;

    // 重复采纳同一候选应自动跳过
    const adoptAgain = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/cases/adopt`,
      payload: { candidates: [firstCandidate] },
    });
    const againBody = JSON.parse(adoptAgain.payload);
    expect(againBody.adopted).toHaveLength(0);
    expect(againBody.skipped).toBe(1);

    // PATCH 合并结构化拆解字段
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/cases/${caseId}`,
      payload: {
        external_meta: { takeaways: '把保留构筑物放在主入口广场轴线上' },
      },
    });
    expect(patchRes.statusCode).toBe(200);
    const updated = JSON.parse(patchRes.payload);
    expect(updated.external_meta?.takeaways).toBe('把保留构筑物放在主入口广场轴线上');
    expect(updated.external_meta?.architect).toBeTruthy();
  });
});
