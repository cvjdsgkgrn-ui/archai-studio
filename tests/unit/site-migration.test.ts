import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { access, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createConfig } from '../../packages/api/src/config.js';
import { openDatabase } from '../../packages/api/src/db/open.js';
import { projects, sites } from '../../packages/api/src/db/schema.js';
import { SiteAssetService } from '../../packages/api/src/modules/site/site-asset.service.js';
import { SiteMigrationService } from '../../packages/api/src/modules/site/site-migration.service.js';
import { SiteLayerSchema } from '@archai/core';

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-site-migrate-'));
}

describe('WO-1.3 旧 inline 底图迁移', () => {
  it('把 layers 里的 vectors 写成资产，替换成 assetId 并清空 inline 几何', async () => {
    const dir = tempDir();
    const config = createConfig(dir);
    const opened = openDatabase({ dataDir: config.dataDir });
    const db = opened.db;
    db.insert(projects).values({ name: '旧项目' }).run();

    const layer = SiteLayerSchema.parse({
      id: 'dxf-legacy',
      kind: 'dxf',
      name: '旧 DXF',
      vectors: [
        {
          type: 'line',
          layer: 'A-WALL',
          points: [{ x: 0, y: 0 }, { x: 10, y: 0 }],
          closed: false,
          elevation: null,
        },
        {
          type: 'polyline',
          layer: 'A-GRID',
          points: [{ x: 0, y: 0 }, { x: 0, y: 5 }],
          closed: false,
          elevation: null,
        },
      ],
      vectorLayers: [
        { name: 'A-WALL', color: 7, visible: true, entityCount: 1, bounds: null },
        { name: 'A-GRID', color: 7, visible: false, entityCount: 1, bounds: null },
      ],
      vectorSource: { format: 'dxf', units: 'm', unitScale: 1, counts: [], warnings: [] },
      entityCount: 2,
    });
    db.insert(sites)
      .values({
        project_id: 1,
        boundary: JSON.stringify([{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 40 }, { x: 0, y: 40 }]),
        layers: JSON.stringify([layer]),
        revision: 7,
        updated_at: '2026-01-01T00:00:00.000Z',
      })
      .run();

    const assets = new SiteAssetService(db, config);
    const migration = new SiteMigrationService(db, assets);
    const report = await migration.migrate();
    expect(report.migrated).toBe(1);
    expect(report.failed).toBe(0);
    expect(report.layers).toEqual(['1:dxf-legacy']);

    const row = db.select().from(sites).get()!;
    const migrated = (JSON.parse(row.layers!) as Array<Record<string, unknown>>)[0]!;
    expect(migrated.assetId).toEqual(expect.any(String));
    expect(migrated.assetChecksum).toHaveLength(64);
    expect(migrated.vectors).toEqual([]);
    expect(migrated.entityCount).toBe(2);
    expect((migrated.vectorLayers as Array<{ bounds: { width: number } }>)[0]!.bounds.width).toBe(10);
    expect(row.revision).toBe(8);

    const stored = await assets.read(1, String(migrated.assetId));
    expect(stored.asset.layerId).toBe('dxf-legacy');
    expect(stored.asset.entities).toHaveLength(2);
    await expect(
      access(path.join(config.dataDir, 'site-assets', '1', `${String(migrated.assetId)}.json.gz`)),
    ).resolves.toBeUndefined();

    // 再跑一次必须幂等：已经有 assetId 的图层只跳过，不会再生成资产。
    const second = await migration.migrate();
    expect(second.migrated).toBe(0);
    expect(second.skipped).toBe(1);

    opened.raw.close();
    await rm(dir, { recursive: true, force: true });
  });
});
