import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { BackcheckModule } from '../../packages/api/src/modules/backcheck/backcheck.module.js';
import {
  configureAppAfterInit,
  configureAppBeforeInit,
} from '../../packages/api/src/configure-app.js';
import type { BackcheckResponse } from '../../packages/api/src/modules/backcheck/backcheck.types.js';
import { inject } from '../helpers/inject.js';

/**
 * BackcheckController 的 HTTP 层测试。
 *
 * 控制器不碰库、不依赖其它模块，所以这里只挂 BackcheckModule、不启 AppModule：
 * 请求仍走真实的 Nest 前缀、过滤器与 Fastify 适配器，400 的报文也就是前端
 * 实际收到的 { error: 'criteria 不能为空' }。
 *
 * 成功状态码是 Nest 对 @Post 的默认 201（控制器没有 @HttpCode 覆盖，
 * 见 docs/backcheck-api.md），不是 200。
 */

describe('BackcheckController · POST /backcheck', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [BackcheckModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    configureAppBeforeInit(app);
    await app.init();
    configureAppAfterInit(app, { docs: false, serveStatic: false });
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('criteria 为空数组时返回 400，文案与契约一致', async () => {
    const { status, body } = await inject(app, 'POST', '/api/v1/backcheck', { criteria: [] });

    expect(status).toBe(400);
    expect(body).toMatchObject({ error: 'criteria 不能为空' });
  });

  it('合法入参返回 201，rows 与 criteria 一一对应', async () => {
    const criteria = [
      { label: '绿地率', expected: 100, actual: 103, kind: 'pct', unit: '%' },
      { label: '檐口标高', expected: 1000, actual: 1020, kind: 'abs', unit: 'mm' },
    ];

    const { status, body } = await inject(app, 'POST', '/api/v1/backcheck', { criteria });
    const res = body as BackcheckResponse;

    expect(status).toBe(201);
    expect(Array.isArray(res.rows)).toBe(true);
    expect(res.rows).toHaveLength(criteria.length);
    expect(res.rows.map((row) => row.label)).toEqual(['绿地率', '檐口标高']);
    expect(res.rows.map((row) => row.verdict)).toEqual(['ok', 'ok']);
    // pct 行没有专属小数位配置，按默认两位输出；mm 行取整
    expect(res.rows.map((row) => row.delta)).toEqual(['+3.00%', '+20 mm']);
    expect(res.summary).toEqual({ pass: true, failCount: 0, warnCount: 0 });
  });

  it('一项超出容差时，该行 fail 且 summary.pass 为 false', async () => {
    const criteria = [
      { label: '绿地率', expected: 100, actual: 102, kind: 'pct', unit: '%' },
      { label: '层高', expected: 3000, actual: 3080, kind: 'abs', unit: 'mm' },
    ];

    const { status, body } = await inject(app, 'POST', '/api/v1/backcheck', { criteria });
    const res = body as BackcheckResponse;

    expect(status).toBe(201);
    expect(res.rows.map((row) => row.verdict)).toEqual(['ok', 'fail']);
    expect(res.rows[1].delta).toBe('+80 mm');
    expect(res.summary).toEqual({ pass: false, failCount: 1, warnCount: 0 });
  });
});
