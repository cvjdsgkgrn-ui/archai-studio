// 表皮生成的接缝测试：验「参数真的有效」和「不炸」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFacade, buildFacadeAll, facadeToObj, facadeSummary, normalizeParams, DEFAULTS } from '../server/src/services/facade.mjs';

const block = {
  id: 'b1', label: '剧场', mW: 10, mD: 8, layers: 2, floorH: 3.6, baseElev: 0,
  insets: [{ n: 0, s: 0, e: 0, w: 0 }, { n: 0, s: 0, e: 0, w: 0 }],
  heights: [3.6, 3.6], mH: 7.2, ox: 5, oy: 3,
};

test('参数归一化：越界值被夹紧，缺省补默认', () => {
  const p = normalizeParams({ sp: 0.01, dmax: 999, wdir: 720, style: 'bogus' });
  assert.equal(p.sp, 0.3, 'sp 下限 0.3');
  assert.equal(p.dmax, 6, 'dmax 上限 6');
  assert.equal(p.wdir, 360, 'wdir 夹到 360');
  assert.equal(p.style, DEFAULTS.style, '未知风格退回默认');
});

test('三种风格都能生成面片', () => {
  for (const style of ['fin', 'eave', 'louver']) {
    const r = buildFacade(block, { style });
    assert.ok(r.facesCount > 0, style + ' 应生成面片，实际 ' + r.facesCount);
    assert.equal(r.style, style);
  }
});

test('鳍片间距变小 → 面片变多', () => {
  const sparse = buildFacade(block, { sp: 3.0 });
  const dense = buildFacade(block, { sp: 0.8 });
  assert.ok(dense.facesCount > sparse.facesCount,
    '密应多于疏：' + dense.facesCount + ' vs ' + sparse.facesCount);
});

test('波纹方向改变会改变几何', () => {
  const a = buildFacade(block, { wdir: 0 });
  const b = buildFacade(block, { wdir: 90 });
  const sa = JSON.stringify(a.faces[0]);
  const sb = JSON.stringify(b.faces[0]);
  assert.notEqual(sa, sb, 'wdir 应影响坐标');
});

test('同一参数两次生成完全一致（确定性）', () => {
  const a = buildFacade(block, { sp: 1.2, wdir: 45 });
  const b = buildFacade(block, { sp: 1.2, wdir: 45 });
  assert.equal(a.facesCount, b.facesCount);
  assert.deepEqual(a.faces[0], b.faces[0]);
});

test('面片是四边形，坐标有限', () => {
  const r = buildFacade(block, {});
  for (const f of r.faces.slice(0, 50)) {
    assert.equal(f.length, 4, '应为四边形');
    for (const pt of f) {
      for (const k of ['x', 'y', 'z']) {
        assert.ok(Number.isFinite(pt[k]), k + ' 必须是有限数，实际 ' + pt[k]);
      }
    }
  }
});

test('多体块共用一套波场：总面片等于各块之和', () => {
  const b2 = { ...block, id: 'b2', label: '黑匣子', ox: 20, mW: 6 };
  const all = buildFacadeAll([block, b2], {});
  const one = buildFacade(block, {});
  const two = buildFacade(b2, {});
  assert.equal(all.totalFaces, one.facesCount + two.facesCount);
  assert.equal(all.blocks, 2);
});

test('OBJ 导出：顶点与面配平', () => {
  const { obj, faces } = facadeToObj([block], { sp: 2.0 }, 'test');
  const vCount = (obj.match(/^v /gm) || []).length;
  const fCount = (obj.match(/^f /gm) || []).length;
  assert.equal(fCount, faces, 'f 行数应等于面片数');
  assert.equal(vCount, faces * 4, '每面四个独立顶点');
  assert.ok(obj.includes('v '));
});

test('基座压边：贴地部分外挑不小于 bo', () => {
  const r = buildFacade(block, { bh: 0.85, bo: 0.5, dmin: 0, dmax: 0.1, style: 'fin' });
  // 找最低的一段外侧面，它的外挑应 >= bo
  const low = r.faces.find((f) => Math.abs(f[0].z) < 0.01);
  assert.ok(low, '应有贴地面片');
  // 内点 x=5，外点应 >= 5.5（沿法向挑 0.5）
  const xs = low.map((p) => p.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) >= 0.49, '底面外挑应达到 bo');
});

test('摘要不返回全部点，只给计数', () => {
  const s = facadeSummary([block], {});
  assert.equal(typeof s.totalFaces, 'number');
  assert.equal(s.blocks, 1);
  assert.ok(Array.isArray(s.perBlock));
  assert.equal(s.perBlock[0].label, '剧场');
  // 10×8 的两层块，默认参数下 284 片：不写死具体值，只验证「是一个合理的量级」
  assert.ok(s.totalFaces > 100, '面片太少，几何可能没生成：' + s.totalFaces);
  assert.ok(s.totalFaces < 100000, '面片过多，参数可能爆炸：' + s.totalFaces);
});