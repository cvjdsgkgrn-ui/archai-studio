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

  it('会话持久化 + allowOfflineTools 离线确定性工具执行 + SSE 流 + 克隆项目', async () => {
    const createdProj = await inject(app as NestFastifyApplication, 'POST', '/api/v1/projects', {
      name: 'Agent 全流程项目',
      brief: '美术馆，展厅 800㎡，报告厅 240㎡，门厅 200㎡',
      site: '基地 60m×40m，南侧临街',
      site_data: { width: 60, depth: 40 },
    });
    expect(createdProj.status).toBe(201);
    const projectId = (createdProj.body as { id: number }).id;

    // 新建持久化会话
    const sessRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/sessions', {
      projectId,
      title: '新对话',
    });
    expect(sessRes.status).toBe(201);
    const sessionId = (sessRes.body as { id: number }).id;

    // 离线确定性工具路由：算分区 + 查进度 + 风格，同时持久化到会话
    const runRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/run', {
      projectId,
      sessionId,
      question: '这个项目现在缺什么，帮我算一版分区和风格',
      allowOfflineTools: true,
    });
    expect(runRes.status).toBe(201);
    const runBody = runRes.body as {
      model: string;
      sessionId: number;
      steps: { tool: string; ok: boolean }[];
      reply: string;
    };
    expect(runBody.model).toBe('offline-deterministic');
    expect(runBody.sessionId).toBe(sessionId);
    expect(runBody.steps.some((s) => s.tool === 'get_overview' && s.ok)).toBe(true);
    expect(runBody.steps.some((s) => s.tool === 'compute_zoning' && s.ok)).toBe(true);
    expect(runBody.steps.some((s) => s.tool === 'compute_style' && s.ok)).toBe(true);

    // 查回会话消息与自动命名标题
    const gotSess = await inject(app as NestFastifyApplication, 'GET', `/api/v1/agent/sessions/${sessionId}`);
    expect(gotSess.status).toBe(200);
    const detail = gotSess.body as { title: string; messages: { role: string }[] };
    expect(detail.title).toContain('这个项目现在缺什么');
    expect(detail.messages.map((m) => m.role)).toEqual(['user', 'assistant']);

    // SSE 流式执行
    const streamRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/stream', {
      projectId,
      sessionId,
      question: '算一下 24m 建筑冬至日照影长',
      allowOfflineTools: true,
    });
    expect(streamRes.status).toBe(200);
    expect(streamRes.payload).toContain('event: start');
    expect(streamRes.payload).toContain('event: step');
    expect(streamRes.payload).toContain('compute_shadow');
    expect(streamRes.payload).toContain('event: done');

    // 克隆项目
    const dupRes = await inject(
      app as NestFastifyApplication,
      'POST',
      `/api/v1/projects/${projectId}/duplicate`,
      {},
    );
    expect(dupRes.status).toBe(201);
    expect((dupRes.body as { name: string }).name).toContain('(副本)');
  });

  it('POST /agent/run 支持 attachmentIds 自动读取当前项目附件正文，并隔离跨项目附件', async () => {
    const p1Res = await inject(app as NestFastifyApplication, 'POST', '/api/v1/projects', {
      name: '附件读取项目 A',
    });
    const p2Res = await inject(app as NestFastifyApplication, 'POST', '/api/v1/projects', {
      name: '附件隔离项目 B',
    });
    const p1Id = (p1Res.body as { id: number }).id;
    const p2Id = (p2Res.body as { id: number }).id;

    const textContent = '屋顶需预留 300㎡ 公共观景平台，建筑限高 21m。';
    const upRes = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${p1Id}/attachments`, {
      name: '补充设计条件.txt',
      mime: 'text/plain',
      data: Buffer.from(textContent, 'utf8').toString('base64'),
    });
    expect(upRes.status).toBe(201);
    const attId = (upRes.body as { id: number }).id;

    // 当前项目：自动读取附件正文并在回复中回显摘要
    const runOk = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/run', {
      projectId: p1Id,
      question: '请先看看我刚上传的补充条件',
      attachmentIds: [attId],
      allowOfflineTools: true,
    });
    expect(runOk.status).toBe(201);
    const okReply = (runOk.body as { reply: string }).reply;
    expect(okReply).toContain('补充设计条件.txt');
    expect(okReply).toContain('300㎡ 公共观景平台');

    // 跨项目：拿项目 A 的附件 ID 在项目 B 里调用，不得泄露任何内容
    const runCross = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/run', {
      projectId: p2Id,
      question: '请先看看附件',
      attachmentIds: [attId],
      allowOfflineTools: true,
    });
    expect(runCross.status).toBe(201);
    const crossReply = (runCross.body as { reply: string }).reply;
    expect(crossReply).not.toContain('补充设计条件.txt');
    expect(crossReply).not.toContain('300㎡ 公共观景平台');
  });

  it('离线确定性路由支持指定纬度日照核算与体块形态直调（旋转/坡屋顶/退台）', async () => {
    const pRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/projects', {
      name: '离线体块联动项目',
      brief: '社区图书馆，阅览室 600㎡，门厅 180㎡',
      site: '基地 50m×40m，南侧临街',
      site_data: { width: 50, depth: 40 },
    });
    const projectId = (pRes.body as { id: number }).id;

    // 先生成分区与体块
    const zRes = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/zonings`, {});
    expect(zRes.status).toBe(201);
    const mRes = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/massings`, {});
    expect(mRes.status).toBe(201);
    const firstBlockId = ((mRes.body as { blocks: { id: string }[] }).blocks[0] ?? { id: 'b1' }).id;

    // 1. 指定纬度与总高核算冬至日照
    const solarRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/run', {
      projectId,
      question: `核算体块（id=${firstBlockId}，总高 15m，北纬 36°）的冬至日照影长`,
      allowOfflineTools: true,
    });
    expect(solarRes.status).toBe(201);
    const solarBody = solarRes.body as {
      reply: string;
      steps: { tool: string; args: Record<string, unknown>; ok: boolean }[];
    };
    const shadowStep = solarBody.steps.find((s) => s.tool === 'compute_shadow');
    expect(shadowStep?.ok).toBe(true);
    expect(shadowStep?.args.latitude).toBe(36);
    expect(shadowStep?.args.height).toBe(15);
    expect(solarBody.reply).toContain('北纬 36°');

    // 2. 指定 blockId 直接在离线路由调整体块旋转、双坡屋顶与退台
    const formRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/run', {
      projectId,
      question: `调整体块（id=${firstBlockId}）：旋转 15°，改为双坡屋顶 坡高 3m，退台 2m`,
      allowOfflineTools: true,
    });
    expect(formRes.status).toBe(201);
    const formBody = formRes.body as {
      reply: string;
      steps: { tool: string; args: Record<string, unknown>; ok: boolean }[];
    };
    const formStep = formBody.steps.find((s) => s.tool === 'save_massing_form');
    expect(formStep?.ok).toBe(true);
    expect(formStep?.args.blockId).toBe(firstBlockId);
    expect(formStep?.args.rotDeg).toBe(15);
    expect(formStep?.args.roofType).toBe('gable');
    expect(formStep?.args.roofHeight).toBe(3);
    expect(formStep?.args.setback).toBe(2);
    expect(formBody.reply).toContain('已更新 1 个体块形态并落库');

    // 3. 离线按方向独立退台 + 红线合规直查
    const dirRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/run', {
      projectId,
      question: `调整体块（id=${firstBlockId}）：南侧退台 3m，西侧退台 1.5m`,
      allowOfflineTools: true,
    });
    expect(dirRes.status).toBe(201);
    const dirStep = (
      dirRes.body as { steps: { tool: string; args: Record<string, unknown>; ok: boolean }[] }
    ).steps.find((s) => s.tool === 'save_massing_form');
    expect(dirStep?.ok).toBe(true);
    expect(dirStep?.args.setbackS).toBe(3);
    expect(dirStep?.args.setbackW).toBe(1.5);
    expect(dirStep?.args.setback).toBeUndefined();

    const massingId = (mRes.body as { id: number }).id;
    const checkRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/run', {
      projectId,
      question: `核验体块方案（massingId=${massingId}）是否越界或触及红线退线限制`,
      allowOfflineTools: true,
    });
    expect(checkRes.status).toBe(201);
    const checkBody = checkRes.body as {
      reply: string;
      steps: { tool: string; ok: boolean }[];
    };
    expect(checkBody.steps.some((s) => s.tool === 'check_constraints' && s.ok)).toBe(true);
    expect(checkBody.reply).toContain('红线与退线校核');

    // 4. 一键按超距自动退台纠偏组合指令：先落库分方向退台（含 massingId），再复核红线退线
    const fixRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/run', {
      projectId,
      question: `对体块（id=${firstBlockId}，massingId=${massingId}）按超距自动退台纠偏：南侧退台 2m、东侧退台 1.5m，并重新核验红线退线合规`,
      allowOfflineTools: true,
    });
    expect(fixRes.status).toBe(201);
    const fixSteps = (
      fixRes.body as { steps: { tool: string; args: Record<string, unknown>; ok: boolean }[] }
    ).steps;
    const formIdx = fixSteps.findIndex((s) => s.tool === 'save_massing_form');
    const checkIdx = fixSteps.findIndex((s) => s.tool === 'check_constraints');
    expect(formIdx).toBeGreaterThanOrEqual(0);
    expect(checkIdx).toBeGreaterThan(formIdx);
    expect(fixSteps[formIdx]?.ok).toBe(true);
    expect(fixSteps[formIdx]?.args.massingId).toBe(massingId);
    expect(fixSteps[formIdx]?.args.setbackS).toBe(2);
    expect(fixSteps[formIdx]?.args.setbackE).toBe(1.5);
    expect(fixSteps[checkIdx]?.ok).toBe(true);

    // 5. 首层越界一键平移收进可建区（fitInside=true）并复核红线退线
    const fitRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/run', {
      projectId,
      question: `对体块（id=${firstBlockId}，massingId=${massingId}）执行首层纠偏：平移收进可建区，并重新核验红线退线合规`,
      allowOfflineTools: true,
    });
    expect(fitRes.status).toBe(201);
    const fitSteps = (
      fitRes.body as { steps: { tool: string; args: Record<string, unknown>; ok: boolean }[] }
    ).steps;
    const fitFormIdx = fitSteps.findIndex((s) => s.tool === 'save_massing_form');
    const fitCheckIdx = fitSteps.findIndex((s) => s.tool === 'check_constraints');
    expect(fitFormIdx).toBeGreaterThanOrEqual(0);
    expect(fitCheckIdx).toBeGreaterThan(fitFormIdx);
    expect(fitSteps[fitFormIdx]?.ok).toBe(true);
    expect(fitSteps[fitFormIdx]?.args.fitInside).toBe(true);
    expect(fitSteps[fitFormIdx]?.args.massingId).toBe(massingId);
    expect(fitSteps[fitCheckIdx]?.ok).toBe(true);

    // 6. 深化回校超差诊断指令：离线路由自动提取柱网参数调用 get_deepen
    const deepenFixRes = await inject(app as NestFastifyApplication, 'POST', '/api/v1/agent/run', {
      projectId,
      question: `深化回校发现 1 项超差（柱网 6,8，massingId=${massingId}）：测试体块 构件数（期望 1，实测 2，偏差 +1 个）。请结合当前深化指令定位原因`,
      allowOfflineTools: true,
    });
    expect(deepenFixRes.status).toBe(201);
    const deepenStep = (
      deepenFixRes.body as { steps: { tool: string; args: Record<string, unknown>; ok: boolean }[] }
    ).steps.find((s) => s.tool === 'get_deepen');
    expect(deepenStep?.ok).toBe(true);
    expect(deepenStep?.args.columnGrid).toBe('6,8');
  });
});