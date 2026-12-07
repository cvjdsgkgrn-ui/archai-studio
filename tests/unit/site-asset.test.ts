import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { access, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createConfig } from '../../packages/api/src/config.js';
import { openDatabase } from '../../packages/api/src/db/open.js';
import { projects } from '../../packages/api/src/db/schema.js';
import { SiteAssetService } from '../../packages/api/src/modules/site/site-asset.service.js';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-site-asset-'));
}

const SAMPLE = {
  layerId: 'dxf-1',
  units: 'm',
  unitScale: 1,
  bounds: { minX: 0, minY: 0, maxX: 10, maxY: 5, width: 10, height: 5 },
  vectorLayers: [
    {
      name: 'A-WALL',
      color: 3,
      visible: true,
      entityCount: 2,
      bounds: { minX: 0, minY: 0, maxX: 10, maxY: 5, width: 10, height: 5 },
    },
  ],
  vectorSource: {
    format: 'dxf' as const,
    units: 'm',
    unitScale: 1,
    counts: [
      { type: 'LINE', count: 1 },
      { type: 'LWPOLYLINE', count: 1 },
    ],
    warnings: [],
  },
  entities: [
    {
      type: 'line' as const,
      layer: 'A-WALL',
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      closed: false,
      elevation: null,
    },
    {
      type: 'polyline' as const,
      layer: 'A-WALL',
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 5 },
        { x: 0, y: 5 },
      ],
      closed: true,
      elevation: null,
    },
  ],
};

describe('底图资产存储', () => {
  it('保存、读取、校验与删除资产文件', async () => {
    const dir = tempDir();
    const config = createConfig(dir);
    const opened = openDatabase({ dataDir: config.dataDir });
    const db = opened.db;
    db.insert(projects).values({ name: '资产测试' }).run();
    const service = new SiteAssetService(db, config);

    const saved = await service.save(1, SAMPLE);
    expect(saved.entityCount).toBe(2);
    expect(saved.pointCount).toBe(6);
    expect(saved.checksum).toHaveLength(64);
    expect(saved.vectorLayers[0]!.bounds?.width).toBe(10);

    const stored = await service.read(1, saved.assetId);
    expect(stored.asset.layerId).toBe('dxf-1');
    expect(stored.asset.entities).toHaveLength(2);
    expect(stored.checksum).toBe(saved.checksum);
    expect(stored.byteSize).toBeGreaterThan(0);

    const file = path.join(
      config.dataDir,
      'site-assets',
      '1',
      `${saved.assetId}.json.gz`,
    );
    await expect(access(file)).resolves.toBeUndefined();

    expect(await service.delete(1, saved.assetId)).toBe(true);
    await expect(service.read(1, saved.assetId)).rejects.toMatchObject({ statusCode: 404 });
    await expect(access(file)).rejects.toThrow();

    opened.raw.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('跨项目读取资产返回 404，不把其他项目几何暴露出去', async () => {
    const dir = tempDir();
    const config = createConfig(dir);
    const opened = openDatabase({ dataDir: config.dataDir });
    const db = opened.db;
    db.insert(projects).values([{ name: '项目 A' }, { name: '项目 B' }]).run();
    const service = new SiteAssetService(db, config);
    const saved = await service.save(1, SAMPLE);

    await expect(service.read(2, saved.assetId)).rejects.toMatchObject({ statusCode: 404 });
    expect(service.findForLayer(2, 'dxf-1')).toBeNull();
    expect(service.findForLayer(1, 'dxf-1')?.id).toBe(saved.assetId);

    opened.raw.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('项目删除时清掉整目录，不留下孤儿 gzip', async () => {
    const dir = tempDir();
    const config = createConfig(dir);
    const opened = openDatabase({ dataDir: config.dataDir });
    const db = opened.db;
    db.insert(projects).values({ name: '删除项目' }).run();
    const service = new SiteAssetService(db, config);
    const saved = await service.save(1, SAMPLE);
    const folder = path.join(config.dataDir, 'site-assets', '1');

    await service.deleteProject(1);
    await expect(service.read(1, saved.assetId)).rejects.toMatchObject({ statusCode: 404 });
    await expect(access(folder)).rejects.toThrow();

    opened.raw.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('资产文件损坏时拒绝返回，不把坏几何画到画布上', async () => {
    const dir = tempDir();
    const config = createConfig(dir);
    const opened = openDatabase({ dataDir: config.dataDir });
    const db = opened.db;
    db.insert(projects).values({ name: '损坏测试' }).run();
    const service = new SiteAssetService(db, config);
    const saved = await service.save(1, SAMPLE);
    const file = path.join(
      config.dataDir,
      'site-assets',
      '1',
      `${saved.assetId}.json.gz`,
    );
    await writeFile(file, Buffer.from('not a gzip'));

    // gzip 本身就会失败；关键是 API 不能把异常当成成功返回。
    await expect(service.read(1, saved.assetId)).rejects.toBeTruthy();
    const raw = await readFile(file);
    expect(raw.toString()).toBe('not a gzip');

    opened.raw.close();
    await rm(dir, { recursive: true, force: true });
  });
});
