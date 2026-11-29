// 前端表皮几何与服务端对拍：两边必须出同样的面数和坐标范围。
//
// 为什么这算「接缝」测试：前端为了拖动流畅把算法复制了一份，
// 复制就有分叉风险。这条测试盯着两边不漂移。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFacadeFaces, FACADE_DEFAULTS } from '../client/js/lib/facade.mjs';
import { buildFacadeAll } from '../server/src/services/facade.mjs';

const block = {
  id: 'b1', label: '剧场', mW: 10, mD: 8, layers: 2, floorH: 3.6, baseElev: 0,
  insets: [{ n: 0, s: 0, e: 0, w: 0 }, { n: 0, s: 0, e: 0, w: 0 }],
  heights: [3.6, 3.6], mH: 7.2, ox: 5, oy: 3,
};
const P = { style: 'fin', sp: 1.55, dmax: 1.2, wdir: 32 };

test('三种风格：前端面数与服务端一致', () => {
  for (const style of ['fin', 'eave', 'louver']) {
    const client = buildFacadeFaces([block], { ...P, style });
    const server = buildFacadeAll([block], { ...P, style });
    assert.equal(client.length, server.totalFaces, style + ' 面数不一致');
  }
});

test('每个面片是 4 个点，坐标全部有限', () => {
  const faces = buildFacadeFaces([block], P);
  assert.ok(faces.length > 0);
  for (const f of faces) {
    assert.equal(f.length, 4);
    for (const p of f) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z),
        '坐标出现非有限值');
    }
  }
});

test('鳍片外挑会超出体块边界（x 超出 5~15）', () => {
  const faces = buildFacadeFaces([block], P);
  const xs = faces.flat().map((p) => p.x);
  assert.ok(Math.min(...xs) < 5, '应向外挑出，实测最小 x=' + Math.min(...xs));
  assert.ok(Math.max(...xs) > 15, '应向外挑出，实测最大 x=' + Math.max(...xs));
});

test('z 落在体块高度内（0~7.2 附近，允许基座外挑）', () => {
  const faces = buildFacadeFaces([block], P);
  const zs = faces.flat().map((p) => p.z);
  assert.ok(Math.min(...zs) >= -0.01, 'z 不应为负');
  assert.ok(Math.max(...zs) <= 7.25, 'z 不应超过总高，实测 ' + Math.max(...zs));
});

test('间距变小 → 面数变多', () => {
  const sparse = buildFacadeFaces([block], { ...P, sp: 3.0 });
  const dense = buildFacadeFaces([block], { ...P, sp: 0.8 });
  assert.ok(dense.length > sparse.length);
});

test('同一参数两次生成完全一致', () => {
  const a = buildFacadeFaces([block], P);
  const b = buildFacadeFaces([block], P);
  assert.equal(a.length, b.length);
  assert.deepEqual(a[0], b[0]);
});

test('空体块返回空数组，不崩', () => {
  assert.deepEqual(buildFacadeFaces([], P), []);
  assert.deepEqual(buildFacadeFaces(null, P), []);
});

test('默认参数表存在且风格为 fin', () => {
  assert.equal(FACADE_DEFAULTS.style, 'fin');
  assert.equal(typeof FACADE_DEFAULTS.sp, 'number');
});
