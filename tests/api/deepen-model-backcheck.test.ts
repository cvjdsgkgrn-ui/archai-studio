import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import {
  configureAppAfterInit,
  configureAppBeforeInit,
} from '../../packages/api/src/configure-app.js';
import { inject } from '../helpers/inject.js';

describe('DeepenModelBackcheck API (#41/#46/#47 端到端闭环)', () => {
  let app: NestFastifyApplication;
  let projectId: number;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    configureAppBeforeInit(app);
    await app.init();
    configureAppAfterInit(app, { docs: false, serveStatic: false });
    await app.getHttpAdapter().getInstance().ready();

    const p = await inject(app, 'POST', '/api/v1/projects', {
      name: '深化回校测试项目',
      brief: '观众厅 400㎡，门厅 180㎡，基地 40×25m。',
      site: '40×25m',
      site_data: { width: 40, depth: 25, area: 1000 },
    });
    projectId = (p.body as { id: number }).id;

    const z = await inject(app, 'POST', `/api/v1/projects/${projectId}/zonings`, {
      brief: '观众厅 400㎡，门厅 180㎡',
      site: '40×25m',
      site_data: { width: 40, depth: 25, area: 1000 },
      name: '方案A',
    });
    await inject(app, 'POST', `/api/v1/projects/${projectId}/massings`, {
      zoning_id: (z.body as { id: number }).id,
    });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('geometry 返回带几何 archai-deepen/1，且 verify-model 完整一致通过为 done', async () => {
    const gRes = await inject(app, 'GET', `/api/v1/projects/${projectId}/deepen/geometry`);
    expect(gRes.status).toBe(200);
    const gBody = gRes.body as {
      ok: true;
      geometry: {
        schema: string;
        units: { length: string; upAxis: string };
        components: Array<Record<string, unknown>>;
      };
    };
    expect(gBody.ok).toBe(true);
    expect(gBody.geometry.schema).toBe('archai-deepen/1');
    expect(gBody.geometry.units.length).toBe('mm');
    expect(gBody.geometry.units.upAxis).toBe('Z');
    expect(gBody.geometry.components.length).toBeGreaterThan(0);

    const vRes = await inject(app, 'POST', `/api/v1/projects/${projectId}/deepen/verify-model`, {
      readback: gBody.geometry.components,
      elapsedMs: 1200,
    });
    expect(vRes.status).toBe(201);
    const vBody = vRes.body as {
      ok: true;
      verifiedAt: string;
      report: { verdict: string };
      escalation: { triggered: boolean; stageStatus: string };
    };
    expect(vBody.ok).toBe(true);
    expect(typeof vBody.verifiedAt).toBe('string');
    expect(vBody.report.verdict).toBe('pass');
    expect(vBody.escalation.stageStatus).toBe('done');
  });

  it('连续两轮回校失败 → needs-human + 写 chain_entries + autoDeepenPaused 熔断；再次通过恢复 done', async () => {
    const fail1 = await inject(app, 'POST', `/api/v1/projects/${projectId}/deepen/verify-model`, {
      readback: [],
      modelPath: 'C:\\ArchAI-Worker\\runs\\r1\\model.skp',
    });
    const f1 = fail1.body as { escalation: { stageStatus: string; consecutiveFailures: number; autoDeepenPaused: boolean } };
    expect(f1.escalation.stageStatus).toBe('needs-human');
    expect(f1.escalation.consecutiveFailures).toBe(1);
    expect(f1.escalation.autoDeepenPaused).toBe(false);

    const ov1 = await inject(app, 'GET', `/api/v1/projects/${projectId}/overview`);
    expect((ov1.body as { stages: Record<string, string> }).stages.deepen).toBe('needs-human');

    const fail2 = await inject(app, 'POST', `/api/v1/projects/${projectId}/deepen/verify-model`, {
      readback: [],
    });
    const f2 = fail2.body as { escalation: { consecutiveFailures: number; autoDeepenPaused: boolean } };
    expect(f2.escalation.consecutiveFailures).toBe(2);
    expect(f2.escalation.autoDeepenPaused).toBe(true);

    const chainRes = await inject(app, 'GET', `/api/v1/projects/${projectId}/chain`);
    const titles = ((chainRes.body as Array<{ title: string }>) ?? []).map((e) => e.title);
    expect(titles.some((t) => t.includes('转人工'))).toBe(true);

    // 重新提交完整正确模型 → 恢复 done
    const gRes = await inject(app, 'GET', `/api/v1/projects/${projectId}/deepen/geometry`);
    const comps = (gRes.body as { geometry: { components: Array<Record<string, unknown>> } }).geometry.components;
    const passRes = await inject(app, 'POST', `/api/v1/projects/${projectId}/deepen/verify-model`, {
      readback: comps,
    });
    expect((passRes.body as { escalation: { stageStatus: string } }).escalation.stageStatus).toBe('done');

    const ov2 = await inject(app, 'GET', `/api/v1/projects/${projectId}/overview`);
    expect((ov2.body as { stages: Record<string, string> }).stages.deepen).toBe('done');
  });

  it('worker 未启用时 worker-status / dispatch 诚实返回 ok:false 不 500', async () => {
    const st = await inject(app, 'GET', `/api/v1/projects/${projectId}/deepen/worker-status`);
    expect(st.status).toBe(200);
    expect((st.body as { ok: boolean; enabled: boolean }).ok).toBe(false);
    expect((st.body as { enabled: boolean }).enabled).toBe(false);

    const dp = await inject(app, 'POST', `/api/v1/projects/${projectId}/deepen/dispatch`, {
      target: 'headless',
    });
    expect(dp.status).toBe(201);
    expect((dp.body as { ok: boolean }).ok).toBe(false);
  });
});
