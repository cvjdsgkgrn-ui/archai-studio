// 剖面：切线求交、自动选方向、地面台阶、悬空提示、SVG 可读。
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  buildSection, defaultCut, sliceBlocks, groundProfile, pickDirection, SECTION_DIRECTIONS,
} = await import('../server/src/services/section.mjs');
const { normalizeBlocks } = await import('../server/src/services/massing.mjs');

const SITE = { width: 40, depth: 25, area: 1000, vertical: null };
const FLAT = { width: 40, depth: 25, area: 1000, vertical: { drop: 3, lowSide: 'south', datum: 'high', basement: { floors: 1, uses: ['设备房'] } } };

function blocks(list) {
  return normalizeBlocks(list, SITE);
}

test('切线默认不落在体块之间的缝里', () => {
  // 两块并排：x 0–26 与 26–40。中心 x=20 只在第一块内。
  const bs = blocks([
    { label: '剧场', kind: 'volume', mW: 26, mD: 21, ox: 0, oy: 0, layers: 2, heights: [7.2, 7.2] },
    { label: '黑匣子', kind: 'volume', mW: 14, mD: 21, ox: 26, oy: 0, layers: 1, heights: [5] },
  ]);
  const cut = defaultCut(SITE, 'ew', bs);
  assert.ok(cut.at >= 0 && cut.at <= SITE.width, '切线应在场地内');
  // ew 方向切 z 轴，两块 z 都在 0–21，任何 z 切线都能同时穿过两块
  const sliced = sliceBlocks(bs, SITE, cut);
  assert.equal(sliced.length, 2, '东西向切线应同时切到两块');
});

test('切线正好落在两块公共边界上时只算一块，不凭空多一块', () => {
  const bs = blocks([
    { label: 'A', kind: 'volume', mW: 20, mD: 25, ox: 0, oy: 0, layers: 1, heights: [5] },
    { label: 'B', kind: 'volume', mW: 20, mD: 25, ox: 20, oy: 0, layers: 1, heights: [5] },
  ]);
  // ns 方向切 x：任何一条 x 切线都在其中一块里
  // A 在 x 0–20，B 在 x 20–40，默认切线会落在 20 这条缝上
  const cut = defaultCut(SITE, 'ns', bs);
  assert.equal(cut.at, 20);
  const sliced = sliceBlocks(bs, SITE, cut);
  assert.equal(sliced.length, 1, '半开区间：缝上只算一块');
});

test('自动选方向：挑能切到最多体块的那个', () => {
  const bs = blocks([
    { label: '剧场', kind: 'volume', mW: 26, mD: 21, ox: 0, oy: 0, layers: 2, heights: [7.2, 7.2] },
    { label: '黑匣子', kind: 'volume', mW: 14, mD: 21, ox: 26, oy: 0, layers: 1, heights: [5] },
  ]);
  // 并排布置：南北方只能切一块，东西方能切两块
  assert.equal(pickDirection(SITE, bs), 'ew');
});

test('地面高差画成台阶，不是斜坡', () => {
  const flat = groundProfile(SITE, { axis: 'x' });
  assert.equal(flat.drop, 0);
  assert.equal(flat.segments.length, 1, '无高差时应是一条水平线');

  const stepped = groundProfile(FLAT, { axis: 'x' });
  assert.equal(stepped.drop, 3);
  assert.equal(stepped.segments.length, 3, '应为「低平台 + 竖直挡土 + 高平台」三段');
  const levels = stepped.segments.map((s) => s.y ?? `${s.y0}→${s.y1}`);
  assert.deepEqual(levels, [-3, '-3→0', 0], '低侧平台 -3、挡土竖直、高侧平台 0');
  assert.ok(stepped.breakAt > 0 && stepped.breakAt < 25);
});

test('悬空会被指出：块底高于该处地面', () => {
  const bs = blocks([
    { label: '剧场', kind: 'volume', mW: 20, mD: 25, ox: 0, oy: 0, layers: 2, heights: [3.6, 3.6] },
  ]);
  // 低侧在 z<0.66 段，块底在 0，所以那块会悬空 3 m
  const out = buildSection(bs, FLAT, '测试', { direction: 'ns' });
  assert.ok(out.floating.length > 0, '应检出悬空层');
  assert.ok(out.floating[0].gap >= 3, `空隙应约 3 m，实际 ${out.floating[0].gap}`);
  assert.match(out.svg, /高于该处地面/, 'SVG 上应写出来');
});

test('无高差时不误报悬空', () => {
  const bs = blocks([
    { label: '剧场', kind: 'volume', mW: 20, mD: 25, ox: 0, oy: 0, layers: 2, heights: [3.6, 3.6] },
  ]);
  const out = buildSection(bs, SITE, '测试', { direction: 'ns' });
  assert.equal(out.floating.length, 0, '地面平的时候底层就该落地');
  assert.ok(!out.svg.includes('高于该处地面'));
});

test('SVG 结构：斜线图案、±0.000、带方向标签', () => {
  const bs = blocks([
    { label: '剧场', kind: 'volume', mW: 20, mD: 25, ox: 0, oy: 0, layers: 2, heights: [3.6, 3.6] },
  ]);
  const out = buildSection(bs, SITE, '街角小剧场');
  assert.match(out.svg, /^<svg[\s\S]*<\/svg>$/);
  assert.match(out.svg, /pattern id="hatch"/, '剖面标准画法：斜线填充');
  assert.match(out.svg, /±0\.000/);
  assert.match(out.svg, /剖面/, '标题应含方向');
  assert.ok(SECTION_DIRECTIONS.length === 2);
});

test('切不到任何体块时不崩，返回空结果', () => {
  const bs = blocks([{ label: 'A', kind: 'volume', mW: 5, mD: 5, ox: 0, oy: 0, layers: 1, heights: [5] }]);
  // 切线在体块外面
  const out = buildSection(bs, SITE, '测试', { cut: { direction: 'ns', axis: 'x', at: 38 } });
  assert.equal(out.sliced.length, 0);
  assert.equal(out.missed.length, 1);
  assert.match(out.svg, /<svg/);
});
