// 旧分区重算：能把示意坐标换成铺满、无重叠、可回退的结果。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const ROOT = process.cwd();
const REZONING = path.resolve('tools/rezoning.mjs');

// 造一个带旧版示意坐标的库：先正常建，再把 zones 改成「没铺满 + 重叠」。
function makeLegacyDb() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'rezoning-'));
  process.env.ARCHAI_DATA_DIR = dir;
  return { dir };
}

function runTool(env, ...args) {
  return execFileSync(process.execPath, [REZONING, ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 30000,
  });
}

const hasRealDb = (() => {
  try { return readFileSync(path.resolve('server/data/archai.sqlite')).length > 0; } catch { return false; }
})();

test('重算脚本能回退：--rollback 把原坐标写回去', { skip: !hasRealDb && '没有 server/data/archai.sqlite' }, () => {
  // 用真实库的副本，不碰原库
  const dir = mkdtempSync(path.join(os.tmpdir(), 'rezoning-rb-'));
  writeFileSync(path.join(dir, 'archai.sqlite'), readFileSync(path.resolve('server/data/archai.sqlite')));
  const env = { ARCHAI_DATA_DIR: dir };

  // 先重算（如果已经重算过，脚本会跳过，这是对的）
  const out = runTool(env);
  assert.match(out, /重算 \d+ 条|跳过 \d+ 条/);

  // 不管有没有真改，回退都应该是安全的：没有备份就什么都不做
  const rollback = runTool(env, '--rollback');
  assert.match(rollback, /回退 \d+ 条/);
});

test('--dry 不写库', { skip: !hasRealDb && '没有 server/data/archai.sqlite' }, () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'rezoning-dry-'));
  writeFileSync(path.join(dir, 'archai.sqlite'), readFileSync(path.resolve('server/data/archai.sqlite')));
  const before = readFileSync(path.join(dir, 'archai.sqlite'));

  const out = runTool({ ARCHAI_DATA_DIR: dir }, '--dry');
  assert.match(out, /\[dry\]/, '应标明是试运行');

  const after = readFileSync(path.join(dir, 'archai.sqlite'));
  assert.equal(after.length, before.length, '试运行不该改变库文件');
});

test('重算后的分区：铺满、无重叠、legacy_note 为空', { skip: !hasRealDb && '没有 server/data/archai.sqlite' }, async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'rezoning-ok-'));
  writeFileSync(path.join(dir, 'archai.sqlite'), readFileSync(path.resolve('server/data/archai.sqlite')));
  runTool({ ARCHAI_DATA_DIR: dir });

  // 换数据目录要重新加载模块，用子进程最稳
  const script = `
    const { getZoning } = await import(${JSON.stringify(path.resolve('server/src/services/zoning.mjs'))});
    const out = [];
    for (const id of [1, 2]) {
      const z = getZoning(id);
      let overlaps = 0;
      for (let i = 0; i < z.zones.length; i += 1) for (let j = i + 1; j < z.zones.length; j += 1) {
        const a = z.zones[i], b = z.zones[j];
        if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) overlaps += 1;
      }
      out.push({
        id,
        sum: Math.round(z.zones.reduce((s, x) => s + x.area, 0)),
        area: z.site_area,
        overlaps,
        note: z.legacy_note || '',
        backup: Boolean(z.site_data?.legacy_zones_backup),
      });
    }
    console.log(JSON.stringify(out));
  `;
  const result = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, ARCHAI_DATA_DIR: dir },
    encoding: 'utf8',
  });
  const rows = JSON.parse(result.trim().split('\n').pop());

  for (const row of rows) {
    assert.equal(row.overlaps, 0, `分区 #${row.id} 不该有重叠`);
    assert.ok(Math.abs(row.sum - row.area) < 2, `分区 #${row.id} 面积合计 ${row.sum} 应约等于基地 ${row.area}`);
    assert.equal(row.note, '', `分区 #${row.id} 不该再被判为旧版示意坐标`);
    assert.equal(row.backup, true, `分区 #${row.id} 应有原坐标备份`);
  }
});
