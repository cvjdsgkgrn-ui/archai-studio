import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, copyFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import { configureAppAfterInit, configureAppBeforeInit } from '../../packages/api/src/configure-app.js';
import { inject } from '../helpers/inject.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-massing-'));
}

const realDb = path.join(process.cwd(), 'server/data/archai.sqlite');

describe('P4 体块模块 · 端到端', () => {
  let app: INestApplication;
  let projectId: number;
  let zoningId: number;

  beforeAll(async () => {
    const dir = tempDir();
    const copy = path.join(dir, 'archai.sqlite');
    if (existsSync(realDb)) copyFileSync(realDb, copy);
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = copy;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    configureAppBeforeInit(app as NestFastifyApplication);
    await app.init();
    configureAppAfterInit(app as NestFastifyApplication, { docs: false, serveStatic: false });
    await (app as NestFastifyApplication).getHttpAdapter().getInstance().ready();

    const created = await (app as NestFastifyApplication).inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: {
        name: '体块测试项目',
        brief: '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。',
        site: '基地 60m×40m，南侧临街',
        site_data: { width: 60, depth: 40 },
      },
    });
    projectId = JSON.parse(created.payload).id;

    const zon = await (app as NestFastifyApplication).inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/zonings`,
      payload: {
        brief: '街角小剧场。观众厅 620㎡、门厅 320㎡、主舞台 400㎡、后台 180㎡。',
        site: '基地 60m×40m，南侧临街',
        site_data: { width: 60, depth: 40 },
      },
    });
    zoningId = JSON.parse(zon.payload).id;
  });

  afterAll(async () => {
    await app?.close();
  });


  it('POST 生成体块：blocks / rules / levels 三件都落库', async () => {
    const { status, body } = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/massings`, {
      zoning_id: zoningId,
      brief: '街角小剧场。观众厅 620㎡、门厅 320㎡。',
    });
    expect(status).toBe(201);
    expect(body.blocks.length).toBeGreaterThan(0);
    expect(body.levels.length).toBeGreaterThan(0);
    expect(body.rules.summary.gfa).toBeGreaterThan(0);
    expect(body.total_floor_area).toBe(body.rules.summary.gfa);
    expect(body.zoning_id).toBe(zoningId);
  });

  it('体块必有 levelId（挂上 Level 才能整层联动）', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/massings`);
    const blocks = list.body[0].blocks;
    for (const b of blocks) {
      expect(typeof b.levelId).toBe('string');
      expect(b.levelId.length).toBeGreaterThan(0);
    }
  });

  it('GET /obj 返回 text/plain 且含 site_boundary', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/massings`);
    const id = list.body[0].id;
    const res = await inject(app as NestFastifyApplication, 'GET', `/api/v1/massings/${id}/obj`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/plain');
    expect(res.payload).toContain('o site_boundary');
    expect(res.payload).toContain('# 单位：米');
  });

  it('GET /obj?mode=envelope 走包络（面数更少）', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/massings`);
    const id = list.body[0].id;
    const perFloor = await inject(app as NestFastifyApplication, 'GET', `/api/v1/massings/${id}/obj`);
    const envelope = await inject(app as NestFastifyApplication, 'GET', `/api/v1/massings/${id}/obj?mode=envelope`);
    expect(envelope.payload).toContain('整体包络');
    expect(envelope.payload.length).toBeLessThan(perFloor.payload.length + 200);
  });

  it('GET /dxf 是 2D 平面图：闭合 LWPOLYLINE、按楼层分图层、毫米单位', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/massings`);
    const id = list.body[0].id;
    const res = await inject(app as NestFastifyApplication, 'GET', `/api/v1/massings/${id}/dxf`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/dxf');

    // DXF 只做平面：三维在 IFC 与 .3dm 里表达（见 docs/research/2026-11-17-export-formats.md）。
    // 这条断言存在的意义是防止有人"顺手"把 3DFACE 加回来 —— 那会让两个格式都做半套。
    expect(res.payload).toContain('LWPOLYLINE');
    expect(res.payload).not.toContain('3DFACE');

    // 两个子类标记缺一不可：AutoCAD 能容忍，ezdxf 直接报 missing 'AcDbPolyline' subclass
    expect(res.payload).toContain('AcDbPolyline');
    expect(res.payload).toContain('AcDbEntity');

    // 图层按「类型-楼层」分组，四个楼板的矩形在 z=0 重叠，不分层平面图没法看
    expect(res.payload).toMatch(/A-MASS-F\d/);
    expect(res.payload).toMatch(/A-SLAB-F\d/);

    expect(res.payload).toContain('$INSUNITS');
    expect(res.payload).toContain('AC1015');
    // z 恒 0：elevation 与 thickness 都写 0，不做视觉挤出
    expect(res.payload).toContain('\n38\n0\n39\n0\n');
  });

  it('GET /ifc 返回 STEP，含 IFC4 与楼层', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/massings`);
    const id = list.body[0].id;
    const res = await inject(app as NestFastifyApplication, 'GET', `/api/v1/massings/${id}/ifc`);
    expect(res.status).toBe(200);
    expect(res.payload).toContain('ISO-10303-21');
    expect(res.payload).toContain("FILE_SCHEMA(('IFC4')");
    expect(res.payload).toContain('IFCBUILDINGSTOREY');
  });

  it('GET /axo 与 /section 都返回 SVG', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/massings`);
    const id = list.body[0].id;
    for (const url of [
      `/api/v1/massings/${id}/axo`,
      `/api/v1/massings/${id}/section`,
      `/api/v1/massings/${id}/section?dir=ew`,
    ]) {
      const res = await inject(app as NestFastifyApplication, 'GET', url);
      expect(res.status, url).toBe(200);
      expect(res.headers['content-type']).toContain('image/svg+xml');
      expect(res.payload).toContain('<svg');
    }
  });

  it('export-summary 三个口径都有数', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/massings`);
    const id = list.body[0].id;
    const { body } = await inject(app as NestFastifyApplication, 'GET', `/api/v1/massings/${id}/export-summary`);
    expect(body.dxf.faces).toBeGreaterThan(0);
    expect(body.ifc.slabs).toBeGreaterThan(0);
    expect(body.facade.totalFaces).toBeGreaterThan(0);
  });

  it('PATCH 改层数会重算 rules 与 levels', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/massings`);
    const row = list.body[0];
    const first = row.blocks[0];
    const patched = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/massings/${row.id}`, {
      blocks: [{ ...first, layers: 6 }],
    });
    expect(patched.status).toBe(200);
    expect(patched.body.blocks[0].layers).toBe(6);
    // 改层数后 GFA 必须跟着变（不是原样返回）
    expect(patched.body.rules.summary.gfa).not.toBe(row.rules.summary.gfa);
  });

  it('PATCH 传空 blocks 时 400，不让导出的模型变空', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/massings`);
    const id = list.body[0].id;
    const bad = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/massings/${id}`, { blocks: [] });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('至少要保留一个体块，否则导出的模型是空的');

    const notArray = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/massings/${id}`, { blocks: 'x' });
    expect(notArray.status).toBe(400);
    expect(notArray.body.error).toBe('体块数据必须是数组');
  });

  it('没有分区的项目生成体块时 400，文案说清缺什么', async () => {
    const created = await inject(app as NestFastifyApplication, 'POST', '/api/v1/projects', { name: '空项目' });
    const emptyId = JSON.parse(JSON.stringify(created.body)).id;
    const res = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${emptyId}/massings`, {});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('还没有分区，请先在「分区」里生成一版');
  });

  it('分区属于别的项目时 400', async () => {
    const other = await inject(app as NestFastifyApplication, 'POST', '/api/v1/projects', { name: '另一个项目' });
    const otherId = other.body.id;
    const res = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${otherId}/massings`, { zoning_id: zoningId });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('这个分区属于别的项目，不能在当前项目里生成体块');
  });

  it('不规则多边形分区生成体块后，OBJ/DXF 按真实 6 顶点多边形导出', async () => {
    const lZones = [
      {
        id: 'zl1',
        label: 'L形主楼',
        kind: 'volume',
        floors: 2,
        x: 0,
        y: 0,
        w: 50,
        h: 50,
        polygon: [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
          { x: 50, y: 25 },
          { x: 25, y: 25 },
          { x: 25, y: 50 },
          { x: 0, y: 50 },
        ],
      },
    ];
    const zRes = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/zonings/${zoningId}`, {
      zones: lZones,
    });
    expect(zRes.status).toBe(200);

    const mRes = await inject(app as NestFastifyApplication, 'POST', `/api/v1/projects/${projectId}/massings`, {
      zoning_id: zoningId,
      name: 'L形体块',
    });
    expect(mRes.status).toBe(201);
    expect(mRes.body.blocks[0].polygon).toHaveLength(6);

    const mId = mRes.body.id;
    const objRes = await inject(app as NestFastifyApplication, 'GET', `/api/v1/massings/${mId}/obj`);
    expect(objRes.status).toBe(200);
    expect(objRes.payload).toContain('多边形（6 顶点）');

    const dxfRes = await inject(app as NestFastifyApplication, 'GET', `/api/v1/massings/${mId}/dxf`);
    expect(dxfRes.status).toBe(200);
    expect(dxfRes.payload).toContain('90\n6\n70\n1');

    const ifcRes = await inject(app as NestFastifyApplication, 'GET', `/api/v1/massings/${mId}/ifc`);
    expect(ifcRes.status).toBe(200);
    expect(ifcRes.payload).toContain('IFCAREAMEASURE(');

    // 持久化 rotDeg 与 roof，并端到端验证 GET /massings/:id/3dm 返回有效 openNURBS 文件
    const patchedBlocks = mRes.body.blocks.map((b: Record<string, unknown>) => ({
      ...b,
      rotDeg: 25,
      roof: { type: 'gable', height: 3.2 },
    }));
    const pRes = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/massings/${mId}`, {
      blocks: patchedBlocks,
    });
    expect(pRes.status).toBe(200);
    expect(pRes.body.blocks[0].rotDeg).toBe(25);
    expect(pRes.body.blocks[0].roof).toEqual({ type: 'gable', height: 3.2 });

    const r3Res = await inject(app as NestFastifyApplication, 'GET', `/api/v1/massings/${mId}/3dm`);
    expect(r3Res.status).toBe(200);
    expect(String(r3Res.headers['content-type'])).toContain('application/octet-stream');
    expect(String(r3Res.headers['content-disposition'])).toContain(`massing-${mId}.3dm`);
    expect(r3Res.payload.slice(0, 32)).toContain('3D Geometry File Format');
  });

  it('POST /massings/:id/duplicate 复制草模分支，PATCH form_meta 持久保存且主推标记互斥', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/massings`);
    const src = list.body[0];
    const patch1 = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/massings/${src.id}`, {
      form_meta: {
        preset: 'terrace',
        preferred: true,
        designNotes: '主入口保留首层通高与南向露台',
        facade: { enabled: true, style: 'fin', spacing: 1.8, depth: 1.2 },
      },
    });
    expect(patch1.status).toBe(200);
    expect(patch1.body.rules.formMeta.preferred).toBe(true);
    expect(patch1.body.rules.formMeta.facade.style).toBe('fin');

    const dup = await inject(app as NestFastifyApplication, 'POST', `/api/v1/massings/${src.id}/duplicate`);
    expect(dup.status).toBe(201);
    expect(dup.body.id).not.toBe(src.id);
    expect(dup.body.name).toContain('副本');
    expect(dup.body.blocks).toHaveLength(src.blocks.length);
    // 副本不自动抢占主推标记，但保留表皮与形态备忘
    expect(dup.body.rules.formMeta.preferred).toBe(false);
    expect(dup.body.rules.formMeta.designNotes).toBe('主入口保留首层通高与南向露台');

    // 将副本设为主推时，原方案的主推标记应自动清零
    const promote = await inject(app as NestFastifyApplication, 'PATCH', `/api/v1/massings/${dup.body.id}`, {
      form_meta: { preferred: true },
    });
    expect(promote.status).toBe(200);
    expect(promote.body.rules.formMeta.preferred).toBe(true);
    const reloadedSrc = await inject(app as NestFastifyApplication, 'GET', `/api/v1/massings/${src.id}`);
    expect(reloadedSrc.body.rules.formMeta.preferred).toBe(false);
  });

  it('DELETE 后 GET 404，文案一致', async () => {
    const list = await inject(app as NestFastifyApplication, 'GET', `/api/v1/projects/${projectId}/massings`);
    const id = list.body[0].id;
    const del = await inject(app as NestFastifyApplication, 'DELETE', `/api/v1/massings/${id}`);
    expect(del.status).toBe(200);
    expect(del.body).toEqual({ ok: true, deleted: id });
    const after = await inject(app as NestFastifyApplication, 'GET', `/api/v1/massings/${id}`);
    expect(after.status).toBe(404);
    expect(after.body.error).toBe('体块模型不存在');
  });
});