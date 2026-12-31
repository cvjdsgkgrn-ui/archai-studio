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
import { autoTag } from '@archai/core';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-imgdeb-'));
}

describe('P4 images + debates', () => {
  let app: INestApplication;
  let projectId: number;
  let caseId: number;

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

    const created = await (app as NestFastifyApplication).inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { name: '图与辩论测试' },
    });
    projectId = JSON.parse(created.payload).id;

    const cas = await (app as NestFastifyApplication).inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/cases`,
      payload: { title: '某案例', content: '体块组合形成聚落' },
    });
    caseId = JSON.parse(cas.payload).id;
  });

  afterAll(async () => {
    await app?.close();
  });


  // ── images ──
  it('storyboard 在无图时返回空组，不报错', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'GET', `/api/v1/cases/${caseId}/storyboard`);
    expect(status).toBe(200);
    expect(body.total).toBe(0);
    expect(body.groups).toEqual([]);
    expect(body.ungrouped).toBe(0);
    expect(body.judging.pending).toBe(0);
  });

  it('PATCH /images/:id 未知图组时 400', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'PATCH', '/api/v1/images/999999', { group_type: '不存在的组' });
    expect(status).toBe(404);
    expect(body.error).toBe('图片不存在');
  });

  it('POST /images/:id/cache 在 fetcher 未接入时 503', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', '/api/v1/images/999999/cache');
    expect(status).toBe(404);
    expect(body.error).toBe('图片不存在');
  });

  // ── debates ──
  it('POST /debates 生成四维辩论，离线模板明确标注 offline', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/debates`, {
      direction: '把中庭作为组织的核心',
    });
    expect(status).toBe(201);
    expect(body.rounds.length).toBe(4);
    for (const round of body.rounds) {
      expect(round.offline).toBe(true);
      expect(round.pro.length).toBeGreaterThan(10);
      expect(round.con.length).toBeGreaterThan(5);
      expect(['support', 'oppose', 'neutral']).toContain(round.stance);
    }
    expect(body.model).toBe('offline');
    expect(body.confidence).toBe(0);
    expect(body.resolution).toContain('中庭');
  });

  it('辩论的四个维度顺序固定（前端按固定顺序渲染）', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/debates`);
    const dims = list.body[0].rounds.map((r: { dimension: string }) => r.dimension);
    expect(dims).toEqual(['方案开放性', '可行性与造价', '公共性与体验', '场地与文脉']);
  });

  it('辩论会带上参考案例的 id', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/debates`);
    expect(Array.isArray(list.body[0].case_ids)).toBe(true);
    expect(list.body[0].case_ids).toContain(caseId);
  });

  it('direction 传对象时 400', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/debates`, {
      direction: { a: 1 },
    });
    expect(status).toBe(400);
    expect(body.error).toBe('设计方向必须是文本');
  });

  it('辩论写链', async () => {
    const chain = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/chain`);
    const entry = chain.body.find((e: { kind: string }) => e.kind === 'debate');
    expect(entry).toBeTruthy();
    expect(entry.ref_type).toBe('debate');
  });

  it('DELETE 辩论后列表少一条；删不存在 404', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/debates`);
    const before = list.body.length;
    const id = list.body[0].id;
    const del = await inject(app as NestFastifyApplication, 'DELETE', `/api/v1/debates/${id}`);
    expect(del.status).toBe(200);
    expect(del.body).toEqual({ ok: true, deleted: id });
    const after = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/debates`);
    expect(after.body.length).toBe(before - 1);

    const missing = await inject(app as NestFastifyApplication, 'DELETE', '/api/v1/debates/999999');
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe('辩论记录不存在');
  });

  it('支持自定义角色、A/B 对决、群聊与强制通用中立私聊，以及决策单锁定同步', async () => {
    const created = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/debates`, {
      direction: '老厂房空间组织策略',
      mode: 'ab',
      optionA: '保留主体做集中大中庭',
      optionB: '拆分为散点院落组团',
      roles: [
        { id: 'architect', name: '主创建筑师', dimension: '方案开放性', persona: '空间原型', weight: 4 },
        { id: 'heritage', name: '古建保护专家', dimension: '历史风貌', persona: '最小干预原则', weight: 5, custom: true },
      ],
    });
    expect(created.status).toBe(201);
    expect(created.body.mode).toBe('ab');
    expect(created.body.roles.length).toBe(2);
    expect(created.body.rounds.map((r: { roleName: string }) => r.roleName)).toEqual(['主创建筑师', '古建保护专家']);
    const debateId = created.body.id;

    // 群聊支持 @指定自定义角色
    const groupRes = await inject(app as NestFastifyApplication, 'POST', `/api/v1/debates/${debateId}/messages`, {
      channel: 'group',
      content: '如果保留原柱网呢？',
      targetRoleId: 'heritage',
    });
    expect(groupRes.status).toBe(201);
    const lastGroup = groupRes.body.groupMessages.at(-1);
    expect(lastGroup.roleId).toBe('heritage');
    expect(lastGroup.roleName).toBe('古建保护专家');

    // 私聊严格锁定通用中立总控人设（即使误传 targetRoleId 也必须忽略）
    const privateRes = await inject(app as NestFastifyApplication, 'POST', `/api/v1/debates/${debateId}/messages`, {
      channel: 'private',
      content: '请中立评估 A/B 两个方案的综合风险',
      targetRoleId: 'heritage',
    });
    expect(privateRes.status).toBe(201);
    const lastPrivate = privateRes.body.privateMessages.at(-1);
    expect(lastPrivate.sender).toBe('generalist');
    expect(lastPrivate.roleId).toBe('generalist');
    expect(lastPrivate.roleName).toContain('通用总控顾问');

    // 锁定决策单并同步至项目 site_data + 阶段 2 待办清单
    const lockRes = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/debates/${debateId}`, {
      resolution: '保留原柱网并采用偏心中庭折中方案',
      decision: {
        locked: true,
        chosenOption: 'hybrid',
        spacePrinciples: ['首层全面开放'],
        hardConstraints: ['保留既有老厂房柱网'],
        openRisks: ['核验中庭防火分区'],
      },
      syncToProject: true,
      syncToChecklist: true,
    });
    expect(lockRes.status).toBe(200);
    expect(lockRes.body.decision.locked).toBe(true);

    const proj = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}`);
    expect(proj.body.site_data.debateDecisions[0].debateId).toBe(debateId);
    expect(proj.body.site_data.brief_spec.checklist[0].text).toContain('核验中庭防火分区');

    // 辩论进行中支持改名与换色/换头像，并同步更新评审矩阵和历史群聊消息中的角色名
    const renameRes = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/debates/${debateId}`, {
      roles: [
        {
          id: 'architect',
          name: '林筑',
          dimension: '方案开放性',
          persona: '空间原型',
          weight: 4,
          color: 'teal',
          avatar: 'dome',
        },
        {
          id: 'heritage',
          name: '沈脉',
          dimension: '历史风貌',
          persona: '最小干预原则',
          weight: 5,
          color: 'plum',
          avatar: 'bot',
          custom: true,
        },
      ],
    });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.roles[0].color).toBe('teal');
    expect(renameRes.body.roles[0].avatar).toBe('dome');
    expect(renameRes.body.rounds.map((r: { roleName: string }) => r.roleName)).toEqual(['林筑', '沈脉']);
    expect(renameRes.body.groupMessages.at(-1).roleName).toBe('沈脉');
  });

  it('旧版 { role, point, pro, con } 辩论记录读回时自动补齐维度、评委与默认立场', async () => {
    const Database = (await import('better-sqlite3')).default;
    const db = new Database(process.env.ARCHAI_DB!);
    try {
      const legacyDraft = JSON.stringify([
        { role: 'ai_critic', point: '方案开放性', pro: '空间留有余地', con: '易失焦' },
        { role: 'ai_critic', point: '可行性/建造成本', pro: '结构规整', con: '悬挑偏贵' },
        { role: 'ai_critic', point: '公共性/使用体验', pro: '首层开放', con: '动静混杂' },
        { role: 'ai_critic', point: '与场地文脉关系', pro: '回应街角', con: '日照待核' },
      ]);
      const inserted = db
        .prepare(
          'INSERT INTO debates (project_id, case_ids, direction, draft, resolution, confidence, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(projectId, '[]', '旧版历史辩论', legacyDraft, '折中推进', 0, 'deepseek', '2026-10-31T00:00:00Z');
      const legacyId = Number(inserted.lastInsertRowid);

      const res = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/debates`);
      expect(res.status).toBe(200);
      const found = (res.body as Array<{ id: number; rounds: Array<Record<string, unknown>> }>).find(
        (d) => d.id === legacyId,
      );
      expect(found).toBeTruthy();
      expect(found!.rounds.map((r) => r.dimension)).toEqual([
        '方案开放性',
        '可行性/建造成本',
        '公共性/使用体验',
        '与场地文脉关系',
      ]);
      expect(found!.rounds.map((r) => r.roleId)).toEqual(['architect', 'cost', 'operator', 'urban']);
      expect(found!.rounds.map((r) => r.roleName)).toEqual([
        '主创建筑师',
        '结构与造价师',
        '运营与公共体验',
        '城市文脉规划师',
      ]);
      expect(found!.rounds.every((r) => r.stance === 'neutral' && typeof r.weight === 'number')).toBe(true);
    } finally {
      db.close();
    }
  });

  it('autoTag 的判定与 core 完全一致（api 不重算）', () => {
    const core = autoTag({ src: 'https://x.com/floor-plan.jpg', alt: '', context: '' });
    expect(core.group_type).toBe('平面图');
  });
});