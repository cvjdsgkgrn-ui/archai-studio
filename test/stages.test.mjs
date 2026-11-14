// 阶段完成口径单测：只测 stageDone 纯函数，不碰 HTTP。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ARCHAI_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'archai-stages-'));

const { stageDone } = await import('../server/src/services/projects.mjs');

const zero = {
  cases: 0,
  debates_resolved: 0,
  zonings_filled: 0,
  massings_filled: 0,
  styles_filled: 0,
  chain: 0,
  assets: 0,
};

test('任务书正文非空才算完成', () => {
  assert.equal(stageDone({ brief: '' }, zero).brief, false);
  assert.equal(stageDone({ brief: '   ' }, zero).brief, false);
  assert.equal(stageDone({ brief: '写清楚基地与任务' }, zero).brief, true);
});

test('辩论必须有收敛结论，只有记录不算完成', () => {
  const withDrafts = { ...zero, debates: 3, debates_resolved: 0 };
  assert.equal(stageDone({ brief: 'x' }, withDrafts).debate, false);
  assert.equal(stageDone({ brief: 'x' }, { ...zero, debates_resolved: 1 }).debate, true);
});

test('分区、体块、风格都要有实质内容，空记录不算完成', () => {
  assert.equal(stageDone({ brief: 'x' }, { ...zero, zonings: 2, zonings_filled: 0 }).zoning, false);
  assert.equal(stageDone({ brief: 'x' }, { ...zero, massings: 2, massings_filled: 0 }).massing, false);
  assert.equal(stageDone({ brief: 'x' }, { ...zero, styles: 2, styles_filled: 0 }).style, false);
  assert.equal(stageDone({ brief: 'x' }, { ...zero, zonings_filled: 1 }).zoning, true);
  assert.equal(stageDone({ brief: 'x' }, { ...zero, massings_filled: 1 }).massing, true);
  assert.equal(stageDone({ brief: 'x' }, { ...zero, styles_filled: 1 }).style, true);
});

test('八项全齐时都为真，全空时都为假', () => {
  const none = stageDone({ brief: '' }, zero);
  for (const key of Object.keys(none)) assert.equal(none[key], false, key);

  const all = stageDone({ brief: '任务' }, {
    cases: 1,
    debates_resolved: 1,
    zonings_filled: 1,
    massings_filled: 1,
    styles_filled: 1,
    chain: 1,
    assets: 1,
  });
  for (const key of Object.keys(all)) assert.equal(all[key], true, key);
});
