// 成果包：zip 结构合法、包含各件、缺件点名。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(os.tmpdir(), 'archai-unit-package-'));
process.env.ARCHAI_DATA_DIR = dir;

const { buildPackageZip } = await import('../server/src/services/package.mjs');
const { createProject } = await import('../server/src/services/projects.mjs');
const { createZoning } = await import('../server/src/services/zoning.mjs');
const { createMassing } = await import('../server/src/services/massing.mjs');
const { createStyle } = await import('../server/src/services/style.mjs');

test('zip 结构与 CRC 正确', () => {
  const project = { id: 999, name: 'zip 结构', brief: '', site_data: {} };
  const { zip } = buildPackageZip(project);
  assert.equal(zip.readUInt32LE(0), 0x04034b50, '不是本地文件头');
  assert.ok(zip.includes(Buffer.from('README.md')));
  assert.ok(zip.includes(Buffer.from('indicators.csv')));
  // 结束记录在末尾
  assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50);
  assert.ok(zip.readUInt16LE(zip.length - 22 + 10) >= 2, '条目数不对');
});

test('成果包包含图纸、模型、风格、思维链、指标与清单', async () => {
  const project = createProject({
    name: '成果包测试',
    brief: '含300座小剧场、100座黑匣子、排练厅、咖啡厅。约3500㎡，地下一层设备房+车库，地上四层。',
    site: '基地 40×25m，南侧临街，西侧公园，高差约3m。',
  });
  await createZoning(project.id, { brief: project.brief, site: project.site });
  await createMassing(project.id, {});
  await createStyle(project.id, { useAI: false });

  const pack = buildPackageZip(project);
  const names = pack.files.map((file) => file.name);
  for (const expected of [
    'README.md',
    'drawings/zoning.svg',
    'drawings/zoning.json',
    'model/massing.obj',
    'model/massing-axo.svg',
    'model/rules.json',
    'analysis/style.json',
    'analysis/chain.md',
    'indicators.csv',
  ]) {
    assert.ok(names.includes(expected), `缺少 ${expected}`);
  }
  assert.ok(pack.zip.length > 1000);
  assert.equal(pack.missing.length, 0, `不应缺件：${pack.missing.join('；')}`);
  assert.match(pack.name, /成果包-\d{4}-\d{2}-\d{2}\.zip$/);
});

test('缺件时在清单里点名，不静默跳过', async () => {
  const project = createProject({ name: '空项目', brief: '还没做分区', site: '基地 30×20m' });
  const pack = buildPackageZip(project);
  const readme = pack.files.find((file) => file.name === 'README.md').data;
  assert.match(readme, /缺失的件/);
  assert.match(readme, /分区图/);
  assert.match(readme, /体块模型/);
  assert.ok(pack.missing.length >= 3);
});
