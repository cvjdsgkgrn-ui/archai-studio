// 风格证据：离线路径每个维度带原文片段，且来源可读；没有文本依据时明说中性。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ARCHAI_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'archai-unit-style-'));

const { scoreStyle } = await import('../server/src/services/style.mjs');

test('离线风格：每个命中维度带来源与原文片段', () => {
  const result = scoreStyle({
    brief: '现代简约的清水混凝土，木构庭院，强调公共空间与温暖人文。',
    site: '南侧临街，西侧公园。',
  });
  const modern = result.dims.find((dim) => dim.label === '现代简约');
  assert.ok(modern, '缺少现代简约维度');
  assert.ok(modern.evidence.length > 0, '现代简约没有依据');
  assert.equal(modern.basis, 'keyword');
  assert.ok(modern.evidence.some((item) => item.source === '任务书' && item.text.includes('现代')));

  const space = result.dims.find((dim) => dim.label === '空间营造');
  assert.ok(space.evidence.some((item) => item.text.includes('公共空间')));
});

test('没有文本依据时保持中性，并说明原因', () => {
  const result = scoreStyle({ brief: '', site: '', cases: [] });
  for (const dim of result.dims) {
    assert.equal(dim.score, 3);
    assert.equal(dim.basis, 'none');
    assert.equal(dim.evidence.length, 0);
  }
  assert.match(result.note, /没有出现明显的风格线索/);
});
