import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { DbModule } from '../../packages/api/src/modules/db/db.module.js';
import { DeepenModule } from '../../packages/api/src/modules/deepen/deepen.module.js';
import {
  configureAppAfterInit,
  configureAppBeforeInit,
} from '../../packages/api/src/configure-app.js';
import { inject } from '../helpers/inject.js';

/**
 * DeepenController 的 HTTP 层测试。
 *
 * 控制器现在注入 DB_HANDLE（DeepenModule 没有 imports MassingModule），
 * 直接 new 会报 Nest can't resolve dependencies。这里按 backcheck 的写法挂
 * 整个 DeepenModule；DB_HANDLE 由 @Global 的 DbModule 提供，一并导入。
 *
 * 库由 tests/setup.ts 指向每个 worker 的临时库，可能是空的，所以断言只写
 * 「有数据 / 没数据都成立」的形状：不存在的项目给 404 或 ok:false，
 * 已有项目给 200 或 404，markdown 恒为 200 text。
 */

describe('DeepenController · GET /projects/:id/deepen', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [DbModule, DeepenModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    configureAppBeforeInit(app);
    await app.init();
    configureAppAfterInit(app, { docs: false, serveStatic: false });
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('不存在的项目返回 404 或带 ok:false 的结构，不是 500', async () => {
    const { status, body } = await inject(app, 'GET', '/api/v1/projects/999/deepen');

    expect(status === 404 || (body as { ok?: boolean } | null)?.ok === false).toBe(true);
  });

  it('项目 3 返回 200 或 404（200 时 ok 取决于体块是否存在）', async () => {
    const { status } = await inject(app, 'GET', '/api/v1/projects/3/deepen');

    expect([200, 404]).toContain(status);
  });

  it('markdown 返回 200，Content-Type 为 text', async () => {
    const { status, headers, payload } = await inject(
      app,
      'GET',
      '/api/v1/projects/3/deepen/markdown',
    );

    expect(status).toBe(200);
    expect(String(headers['content-type'] ?? '')).toContain('text');
    expect(payload.trim().length).toBeGreaterThan(0);
  });
});
