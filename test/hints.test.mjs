// 间距/日照/消防提示：只做几何估算，同输入同输出，且明确哪些留给人。
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  winterNoonAltitude, shadowFactor, solarHint, fireAccessHint, constraintHints, HUMAN_ONLY, FIRE_LANE_WIDTH,
} = await import('../server/src/services/hints.mjs');

test('冬至正午太阳高度角与影长系数', () => {
  // 北纬 31.3°：90 − 31.3 − 23.44 = 35.26°，影长系数 1/tan ≈ 1.41
  assert.equal(winterNoonAltitude(31.3), 35.26);
  assert.equal(shadowFactor(31.3), 1.41);
  // 南半球取绝对值，结果相同
  assert.equal(winterNoonAltitude(-31.3), 35.26);
  // 极圈内没有正午太阳，返回 null
  assert.equal(winterNoonAltitude(70), null);
  assert.equal(shadowFactor(70), null);
});

test('日照提示：18 m 体块在北纬 31.3° 投影约 25.4 m', () => {
  const hint = solarHint({
    site: { width: 40, depth: 25, setbacks: { north: 3 } },
    blocks: [{ ox: 0, oy: 0, mW: 30, mD: 18, mH: 18, baseElev: 0 }],
    latitude: 31.3,
  });
  assert.equal(hint.ok, false);
  assert.equal(hint.shadowLength, 25.4);
  assert.equal(hint.northGap, 3);
  assert.match(hint.message, /可能遮挡北侧用地/);
  assert.match(hint.message, /不替代日照分析/);
});

test('日照提示：间距足够时不报冲突', () => {
  const hint = solarHint({
    site: { width: 60, depth: 60, setbacks: { north: 30 } },
    blocks: [{ ox: 0, oy: 0, mW: 30, mD: 18, mH: 10, baseElev: 0 }],
    latitude: 31.3,
  });
  assert.equal(hint.ok, true);
  assert.ok(hint.shadowLength < hint.northGap);
});

test('消防提示：留得出 4 m 通道才算 ok，贴满红线则报冲突', () => {
  const roomy = fireAccessHint({ site: { width: 40, depth: 25 }, blocks: [{ ox: 0, oy: 0, mW: 30, mD: 18 }] });
  assert.equal(roomy.ok, true);
  assert.equal(roomy.widest, 10);
  assert.equal(roomy.required, FIRE_LANE_WIDTH);

  const tight = fireAccessHint({ site: { width: 40, depth: 25 }, blocks: [{ ox: 0, oy: 0, mW: 40, mD: 25 }] });
  assert.equal(tight.ok, false);
  assert.equal(tight.widest, 0);
  assert.match(tight.message, /可能需要借用市政道路/);
});

test('汇总：冲突只进 conflicts，「留给人」的项逐条写清理由', () => {
  const hints = constraintHints({
    site: { width: 40, depth: 25, setbacks: { north: 3 } },
    blocks: [{ ox: 0, oy: 0, mW: 40, mD: 25, mH: 18, baseElev: 0 }],
  });
  assert.ok(hints.conflicts.length >= 1, '应至少报一条冲突');
  assert.ok(hints.messages.length >= 1);
  assert.ok(HUMAN_ONLY.length >= 4);
  for (const item of HUMAN_ONLY) {
    assert.ok(item.item && item.why, '每条留给人项都要写清理由');
  }
  assert.match(HUMAN_ONLY.map((x) => x.item).join(' '), /防火间距/);
});
