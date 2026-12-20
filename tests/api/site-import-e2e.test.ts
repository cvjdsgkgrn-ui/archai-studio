import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from '../../packages/api/src/app.module.js';
import {
  configureAppAfterInit,
  configureAppBeforeInit,
} from '../../packages/api/src/configure-app.js';
import { inject } from '../helpers/inject.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-site-import-'));
}

function dxf(): string {
  return [
    '0','SECTION','2','HEADER','9','$INSUNITS','70','6','0','ENDSEC',
    '0','SECTION','2','TABLES','0','TABLE','2','LAYER','70','2',
    '0','LAYER','2','A-WALL','70','0','62','7',
    '0','LAYER','2','A-GRID','70','1','62','-7',
    '0','ENDTAB','0','ENDSEC',
    '0','SECTION','2','ENTITIES',
    '0','LINE','8','A-WALL','10','0','20','0','11','10','21','0',
    '0','LWPOLYLINE','8','A-WALL','90','4','70','1',
    '10','0','20','0','10','10','20','0','10','10','20','5','10','0','20','5',
    '0','ENDSEC','0','EOF','',
  ].join('\n');
}

describe('WO-1.2 服务端 DXF import 与 asset API', () => {
  let app: NestFastifyApplication;
  let projectId: number;
  let attachmentId: number;

  beforeAll(async () => {
    const dir = tempDir();
    process.env.ARCHAI_DATA_DIR = dir;
    process.env.ARCHAI_DB = path.join(dir, 'archai.sqlite');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    configureAppBeforeInit(app);
    await app.init();
    configureAppAfterInit(app, { docs: false, serveStatic: false });
    await app.getHttpAdapter().getInstance().ready();

    const created = await inject(app, 'POST', '/api/v1/projects', {
      name: '导入测试',
      brief: '',
      site: '',
      site_data: { width: 60, depth: 40, north: 'up' },
    });
    projectId = (created.body as { id: number }).id;

    const uploaded = await inject(app, 'POST', `/api/v1/projects/${projectId}/attachments`, {
      name: 'import-test.dxf',
      mime: 'application/dxf',
      data: Buffer.from(dxf(), 'utf8').toString('base64'),
    });
    attachmentId = (uploaded.body as { id: number }).id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('服务端解析 DXF，site 只存 assetId 与图层元数据', async () => {
    const result = await inject(app, 'POST', `/api/v1/projects/${projectId}/site/layers/import`, {
      attachmentId,
      kind: 'dxf',
    });
    expect(result.status).toBe(201);
    const body = result.body as {
      layer: {
        id: string;
        assetId: string;
        assetChecksum: string;
        entityCount: number;
        vectors: unknown[];
        vectorLayers: { name: string; visible: boolean; bounds: { width: number } | null }[];
        transform: { scale: number; rotation: number; tx: number; ty: number };
      };
      report: { entityCount: number; pointCount: number; units: string; warnings: string[] };
    };
    expect(body.layer.assetId).toMatch(/[0-9a-f-]{36}/);
    expect(body.layer.assetChecksum).toHaveLength(64);
    expect(body.layer.entityCount).toBe(2);
    expect(body.layer.vectors).toEqual([]);
    expect(body.layer.transform).toEqual({ scale: 1, rotation: 0, tx: 25, ty: 17.5 });
    expect(body.report.pointCount).toBe(6);
    expect(body.report.units).toBe('m');
    expect(body.layer.vectorLayers.map((layer) => layer.name)).toEqual(['A-WALL', 'A-GRID']);
    expect(body.layer.vectorLayers[0]!.visible).toBe(true);
    expect(body.layer.vectorLayers[1]!.visible).toBe(false);
    expect(body.layer.vectorLayers[0]!.bounds?.width).toBe(10);

    const site = await inject(app, 'GET', `/api/v1/projects/${projectId}/site`);
    const siteBody = site.body as {
      revision: number;
      layers: { id: string; assetId: string; vectors: unknown[]; vectorLayers: unknown[] }[];
    };
    expect(siteBody.revision).toBe(2);
    expect(siteBody.layers).toHaveLength(1);
    expect(siteBody.layers[0]!.id).toBe(body.layer.id);
    expect(siteBody.layers[0]!.assetId).toBe(body.layer.assetId);
    expect(siteBody.layers[0]!.vectors).toEqual([]);
    expect(siteBody.layers[0]!.vectorLayers).toHaveLength(2);
  });

  it('资产接口返回源坐标几何，支持 ETag 304 和跨项目 404', async () => {
    const site = await inject(app, 'GET', `/api/v1/projects/${projectId}/site`);
    const layer = (site.body as { layers: { id: string }[] }).layers[0]!;
    const first = await inject(
      app,
      'GET',
      `/api/v1/projects/${projectId}/site/layers/${layer.id}/asset`,
    );
    expect(first.status).toBe(200);
    const asset = first.body as { format: string; entities: unknown[]; bounds: { width: number } };
    expect(asset.format).toBe('dxf');
    expect(asset.entities).toHaveLength(2);
    expect(asset.bounds.width).toBe(10);
    const etag = first.headers.etag;
    expect(typeof etag).toBe('string');

    const cached = await inject(
      app,
      'GET',
      `/api/v1/projects/${projectId}/site/layers/${layer.id}/asset`,
      undefined,
      { 'if-none-match': String(etag) },
    );
    expect(cached.status).toBe(304);
    expect(cached.payload).toBe('');

    const otherProject = await inject(app, 'GET', `/api/v1/projects/999/site/layers/${layer.id}/asset`);
    expect(otherProject.status).toBe(404);
  });

  it('登记 PDF 页、切页清配准并回收旧渲染图', async () => {
    const created = await inject(app, 'POST', '/api/v1/projects', {
      name: 'PDF 底图测试',
      brief: '',
      site: '',
      site_data: { width: 60, depth: 40, north: 'up' },
    });
    const pdfProjectId = (created.body as { id: number }).id;

    const pdfAttachment = await inject(
      app,
      'POST',
      `/api/v1/projects/${pdfProjectId}/attachments`,
      {
        name: 'site-plan.pdf',
        mime: 'application/pdf',
        data: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n').toString('base64'),
      },
    );
    const pdfId = (pdfAttachment.body as { id: number }).id;
    const firstRender = await inject(
      app,
      'POST',
      `/api/v1/projects/${pdfProjectId}/attachments`,
      {
        name: 'site-plan-p1.png',
        mime: 'image/png',
        data: Buffer.from('fake-png-1').toString('base64'),
      },
    );
    const firstRenderId = (firstRender.body as { id: number }).id;

    const imported = await inject(
      app,
      'POST',
      `/api/v1/projects/${pdfProjectId}/site/layers/pdf`,
      {
        attachmentId: pdfId,
        renderAttachmentId: firstRenderId,
        page: 1,
        pageCount: 5,
        width: 800,
        height: 600,
        pageRotation: 90,
        name: '首层总平面.pdf',
      },
    );
    expect(imported.status).toBe(201);
    const importedBody = imported.body as {
      layer: {
        id: string;
        kind: string;
        attachmentId: number;
        renderAttachmentId: number;
        page: number;
        pageCount: number;
        pageRotation: number;
        width: number;
        height: number;
        calibration: unknown;
        transform: { scale: number; tx: number; ty: number };
      };
    };
    expect(importedBody.layer.kind).toBe('pdf');
    expect(importedBody.layer.attachmentId).toBe(pdfId);
    expect(importedBody.layer.renderAttachmentId).toBe(firstRenderId);
    expect(importedBody.layer.page).toBe(1);
    expect(importedBody.layer.pageCount).toBe(5);
    expect(importedBody.layer.pageRotation).toBe(90);
    expect(importedBody.layer.calibration).toBeNull();
    expect(importedBody.layer.transform.scale).toBeGreaterThan(0);

    const badPage = await inject(
      app,
      'POST',
      `/api/v1/projects/${pdfProjectId}/site/layers/pdf`,
      {
        attachmentId: pdfId,
        renderAttachmentId: firstRenderId,
        page: 6,
        pageCount: 5,
        width: 800,
        height: 600,
        pageRotation: 0,
      },
    );
    expect(badPage.status).toBe(400);

    const secondRender = await inject(
      app,
      'POST',
      `/api/v1/projects/${pdfProjectId}/attachments`,
      {
        name: 'site-plan-p3.png',
        mime: 'image/png',
        data: Buffer.from('fake-png-3').toString('base64'),
      },
    );
    const secondRenderId = (secondRender.body as { id: number }).id;

    const switched = await inject(
      app,
      'POST',
      `/api/v1/projects/${pdfProjectId}/site/layers/${importedBody.layer.id}/pdf-page`,
      {
        renderAttachmentId: secondRenderId,
        page: 3,
        width: 900,
        height: 700,
        pageRotation: 0,
      },
    );
    expect(switched.status).toBe(201);
    const switchedBody = switched.body as {
      layer: { page: number; width: number; height: number; pageRotation: number; calibration: unknown };
    };
    expect(switchedBody.layer.page).toBe(3);
    expect(switchedBody.layer.width).toBe(900);
    expect(switchedBody.layer.height).toBe(700);
    expect(switchedBody.layer.pageRotation).toBe(0);
    expect(switchedBody.layer.calibration).toBeNull();

    const oldRender = await inject(
      app,
      'GET',
      `/api/v1/attachments/${firstRenderId}/file`,
    );
    expect(oldRender.status).toBe(404);

    const site = await inject(app, 'GET', `/api/v1/projects/${pdfProjectId}/site`);
    expect((site.body as { layers: unknown[] }).layers).toHaveLength(1);
  });

  it('删除图层后同步清掉资产引用', async () => {
    const site = await inject(app, 'GET', `/api/v1/projects/${projectId}/site`);
    const layer = (site.body as { layers: { id: string }[] }).layers[0]!;
    const updated = await inject(app, 'PATCH', `/api/v1/projects/${projectId}/site`, { layers: [] });
    expect(updated.status).toBe(200);
    expect((updated.body as { layers: unknown[] }).layers).toHaveLength(0);
    const asset = await inject(
      app,
      'GET',
      `/api/v1/projects/${projectId}/site/layers/${layer.id}/asset`,
    );
    expect(asset.status).toBe(404);
  });

  it('拒绝非 DXF 附件与空实体 DXF', async () => {
    const uploaded = await inject(app, 'POST', `/api/v1/projects/${projectId}/attachments`, {
      name: 'not-dxf.txt',
      mime: 'text/plain',
      data: Buffer.from('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n').toString('base64'),
    });
    const textId = (uploaded.body as { id: number }).id;
    const rejected = await inject(app, 'POST', `/api/v1/projects/${projectId}/site/layers/import`, {
      attachmentId: textId,
      kind: 'dxf',
    });
    expect(rejected.status).toBe(400);

    const empty = await inject(app, 'POST', `/api/v1/projects/${projectId}/attachments`, {
      name: 'empty.dxf',
      mime: 'application/dxf',
      data: Buffer.from('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n').toString('base64'),
    });
    const emptyId = (empty.body as { id: number }).id;
    const emptyImport = await inject(app, 'POST', `/api/v1/projects/${projectId}/site/layers/import`, {
      attachmentId: emptyId,
      kind: 'dxf',
    });
    expect(emptyImport.status).toBe(422);
  });

  it('服务端解析 SVG 矢量底图并独立落盘，且附件接口仍拒绝 .svg', async () => {
    const blockedAttachment = await inject(
      app,
      'POST',
      `/api/v1/projects/${projectId}/attachments`,
      {
        name: 'evil.svg',
        mime: 'image/svg+xml',
        data: Buffer.from('<svg><script>alert(1)</script></svg>', 'utf8').toString('base64'),
      },
    );
    expect(blockedAttachment.status).toBe(400);

    const svgText =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40m" height="20m" viewBox="0 0 40 20">' +
      '<script>alert(1)</script>' +
      '<g id="site-outline"><rect x="0" y="0" width="40" height="20" stroke="#dc2626" /></g>' +
      '</svg>';
    const imported = await inject(app, 'POST', `/api/v1/projects/${projectId}/site/layers/svg`, {
      svgText,
      name: '总图轮廓.svg',
    });
    expect(imported.status).toBe(201);
    const body = imported.body as {
      layer: {
        id: string;
        kind: string;
        attachmentId: number | null;
        assetId: string;
        entityCount: number;
        vectors: unknown[];
        vectorLayers: { name: string }[];
      };
      report: { entityCount: number; units: string; unitScale: number };
    };
    expect(body.layer.kind).toBe('svg');
    expect(body.layer.attachmentId).toBeNull();
    expect(body.layer.assetId).toMatch(/[0-9a-f-]{36}/);
    expect(body.layer.entityCount).toBe(1);
    expect(body.layer.vectors).toEqual([]);
    expect(body.layer.vectorLayers.map((l) => l.name)).toEqual(['site-outline']);
    expect(body.report.units).toBe('m');
    expect(body.report.unitScale).toBeCloseTo(1, 8);

    const assetResp = await inject(
      app,
      'GET',
      `/api/v1/projects/${projectId}/site/layers/${body.layer.id}/asset`,
    );
    expect(assetResp.status).toBe(200);
    const asset = assetResp.body as { format: string; entities: unknown[] };
    expect(asset.format).toBe('svg');
    expect(asset.entities).toHaveLength(1);

    const emptySvg = await inject(app, 'POST', `/api/v1/projects/${projectId}/site/layers/svg`, {
      svgText: '<svg viewBox="0 0 10 10"><script>alert(1)</script></svg>',
    });
    expect(emptySvg.status).toBe(422);
  });
});
