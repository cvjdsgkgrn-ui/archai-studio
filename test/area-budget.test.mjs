// 面积预算原型测试：任务书预填、300 座区间、含地下口径、缺口可见、几何铺满、确定性。
import test from 'node:test';
import assert from 'node:assert/strict';

const { parseBudgetHints, parseExplicitPrograms, buildAreaBudget, estimateBasement } = await import('../server/src/area-budget.mjs');

const DRILL = '城市街角综合文化建筑：含300座小剧场、100座黑匣子、排练厅、咖啡厅、室外檐下广场。约3500㎡，地下一层设备房+车库，地上四层。临街有高差约3m。';
const site = { width: 40, depth: 25, area: 1000 };
const hints = () => ({ ...parseBudgetHints(DRILL), basementGfa: 1000 });

test('任务书预填：读出 3500㎡ 总建面与地下一层，不把它当基地面积', () => {
  const parsed = parseBudgetHints(DRILL);
  assert.equal(parsed.totalGfa, 3500);
  assert.equal(parsed.maxFloors, 4);
  assert.equal(parsed.hasBasement, true);
  assert.equal(parsed.seats['小剧场'], 300);
  assert.equal(parsed.seats['黑匣子'], 100);
  assert.deepEqual(parsed.programs.map((p) => p.label), ['剧场', '黑匣子', '排练', '咖啡']);

  // 基地面积写在前面时跳过，仍取后面的总建面。
  const mixed = parseBudgetHints('基地面积 1000㎡，含 300 座剧场，约 3500㎡，地下一层车库，地上四层');
  assert.equal(mixed.totalGfa, 3500);

  // 功能面积不能被当成总建面。
  assert.equal(parseBudgetHints('咖啡厅 100㎡，排练厅 200㎡').totalGfa, null);
});

test('演练任务书下剧场落在 300 座的 550–900㎡ 区间', () => {
  const result = buildAreaBudget({ site, hints: hints() });
  const theater = result.zones.find((zone) => zone.label === '剧场');
  assert.ok(theater, '缺少剧场分区');
  assert.ok(theater.area >= 550 && theater.area <= 900, `剧场 ${theater.area}㎡ 不在 550–900`);
});

test('3500㎡ 是硬约束：地下 + 地上功能 + 未分配 = 3500，容量不是瓶颈', () => {
  const result = buildAreaBudget({ site, hints: hints() });
  assert.equal(result.budget.totalGfaRequired, 3500);
  assert.equal(result.budget.basementGfa, 1000);
  assert.equal(result.budget.aboveGroundTarget, 2500);
  assert.ok(Math.abs(result.budget.aboveGroundAchieved - 1404.9) < 1);
  assert.ok(Math.abs(result.budget.unassignedGfa - 1095.1) < 1);
  assert.equal(result.budget.overrunGfa, 0);
  assert.equal(result.budget.hardConstraintMet, true);
  assert.ok(result.budget.capacityGapGfa <= 0, '地上容量不应再报缺口');
  assert.match(result.analysis, /硬约束/);
  assert.match(result.analysis, /未分配 1095/);
  assert.match(result.analysis, /容量不是瓶颈/);
  assert.match(result.analysis, /半地下错层/);
});

test('容量不足时目标不缩水，只缩能落几何的部分，并标出低于下限的项', () => {
  const result = buildAreaBudget({ site, hints: hints() });
  const theater = result.budget.items.find((item) => item.label === '剧场');
  assert.equal(theater.targetFootprint, 727.5, '目标值被改写了');
  assert.ok(theater.drawnFootprint < theater.targetFootprint);
  const short = result.budget.items.filter((item) => !item.meetsMinimum).map((item) => item.label);
  assert.ok(short.includes('黑匣子'), '黑匣子低于下限应被标出');
  assert.match(result.analysis, /竖向叠放未建模/);
});

test('容量充足时按目标落几何，不再压到下限', () => {
  const result = buildAreaBudget({
    site: { width: 200, depth: 150, area: 30000 },
    hints: hints(),
  });
  const theater = result.zones.find((zone) => zone.label === '剧场');
  assert.ok(Math.abs(theater.area - 727.5) < 1, `剧场 ${theater.area}㎡ 未按目标落位`);
});

test('分区铺满基地、互不重叠，入口广场贴临街', () => {
  const result = buildAreaBudget({ site, hints: hints() });
  const total = result.zones.reduce((sum, zone) => sum + zone.area, 0);
  assert.ok(Math.abs(total - site.area) < site.area * 0.02, `面积合计 ${total} != ${site.area}`);

  for (const zone of result.zones) {
    assert.ok(zone.x >= 0 && zone.x + zone.w <= 100.01, `${zone.label} 超出东西边界`);
    assert.ok(zone.y >= 0 && zone.y + zone.h <= 100.01, `${zone.label} 超出南北边界`);
  }
  for (let i = 0; i < result.zones.length; i += 1) {
    for (let j = i + 1; j < result.zones.length; j += 1) {
      const a = result.zones[i];
      const b = result.zones[j];
      const overlapW = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const overlapH = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      assert.ok(overlapW <= 0.01 || overlapH <= 0.01, `${a.label} 与 ${b.label} 重叠`);
    }
  }
  const entry = result.zones.find((zone) => zone.kind === 'plaza');
  assert.ok(entry.y >= 85, '入口广场应在南侧');
});

test('同输入同输出：两次调用结果完全一致', () => {
  const a = buildAreaBudget({ site, hints: hints() });
  const b = buildAreaBudget({ site, hints: hints() });
  assert.deepEqual(a, b);
});

test('容量介于目标与下限之间时，落位合计不超过可建基底', () => {
  // 50×25m：可建基底 1062.5㎡，剧场目标 727.5 与下限 555 之间正好卡住。
  const result = buildAreaBudget({
    site: { width: 50, depth: 25, area: 1250 },
    hints: hints(),
  });
  const built = result.zones
    .filter((zone) => zone.kind === 'volume' || zone.kind === 'support')
    .reduce((sum, zone) => sum + zone.area, 0);
  assert.ok(built <= result.info.buildableArea + 1, `落位 ${built}㎡ 超过可建基底 ${result.info.buildableArea}㎡`);
  const theater = result.zones.find((zone) => zone.label === '剧场');
  assert.ok(theater.area >= 550, `剧场 ${theater.area}㎡ 被压到下限以下`);
});

test('没给地下面积时按取证默认值估：18 位 × 32㎡ + 设备 280 + 辅助 94 = 950', () => {
  const parsed = parseBudgetHints(DRILL);
  const result = buildAreaBudget({ site, hints: parsed });
  assert.equal(result.budget.basementGfa, 950);
  assert.equal(result.budget.aboveGroundTarget, 2550);
  assert.equal(result.budget.basement.parkingSpaces, 18);
  assert.match(result.analysis, /地下 950/);
});

test('功能目标超过硬约束时明确报超出，不偷偷缩放', () => {
  const result = buildAreaBudget({
    site,
    hints: { ...hints(), totalGfa: 1200, basementGfa: 1000 },
  });
  assert.equal(result.budget.aboveGroundTarget, 200);
  assert.ok(Math.abs(result.budget.aboveGroundAchieved - 1404.9) < 1);
  assert.ok(Math.abs(result.budget.overrunGfa - 1204.9) < 1);
  assert.equal(result.budget.hardConstraintMet, false);
  assert.match(result.analysis, /超出硬约束 1204/);
});

test('地下估算：车位数 × 单车位面积 + 设备房 + 辅助', () => {
  const basement = estimateBasement({ parkingSpaces: 18, areaPerSpace: 32, equipmentGfa: 280, auxGfa: 94 });
  assert.equal(basement.garageGfa, 576);
  assert.equal(basement.totalGfa, 950);
});

test('地面配套进分析句，且人防按地上建面估（不是含地下的总建面）', () => {
  // 回归：这两条曾经断链——services.messages 算出来了却没拼进 analysis；
  // 人防还按含地下的总建面估，得到 70–350 而不是 51–255。
  const result = buildAreaBudget({
    site: { width: 40, depth: 25, area: 1000 },
    hints: { ...hints(), basementGfa: 950 },
  });
  assert.match(result.analysis, /非机动车约 \d+ 位/, '分析句应含非机动车');
  assert.match(result.analysis, /人防可能占用/, '分析句应含人防');
  assert.match(result.analysis, /需要坡道|未建模/, '分析句应含坡道提示');

  // 地上目标 2550 × 2%–10% = 51–255
  assert.equal(result.budget.services.defense.min, 51);
  assert.equal(result.budget.services.defense.max, 255);
  assert.match(result.analysis, /人防可能占用 51–255/);
});

test('任务书写明的功能面积直接进预算，不再只认关键词表', () => {
  const text = '总建筑面积 3500 ㎡，地上 3 层。门厅 320㎡、观众厅 620㎡、主舞台 400㎡、排练厅 200㎡、咖啡 120㎡、办公 140㎡、卸货仓储 110㎡、卫生间 90㎡。';
  const parsed = parseExplicitPrograms(text);
  assert.deepEqual(parsed.map((p) => p.label), ['门厅', '观众厅', '主舞台', '排练厅', '咖啡', '办公', '卸货仓储', '卫生间']);
  assert.equal(parsed.find((p) => p.label === '观众厅').area, 620);

  // 场地与总面积不能被当成功能
  assert.deepEqual(parseExplicitPrograms('用地面积 1200 平方米，建筑面积 2000 平方米'), []);
  // 只有「座」没有面积的仍然走面积库
  assert.deepEqual(parseExplicitPrograms('含300座小剧场、排练厅'), []);
});

test('写明面积的功能按单层落位，不再按面积库猜层数', () => {
  const result = buildAreaBudget({
    site: { width: 85.54, depth: 53.46, area: 4574.3 },
    hints: {
      totalGfa: 3500,
      maxFloors: 3,
      programs: [{ label: '观众厅', area: 620 }, { label: '门厅', area: 320 }],
    },
  });
  const hall = result.budget.items.find((item) => item.label === '观众厅');
  assert.equal(hall.targetFootprint, 620, '目标占地应等于写明面积');
  assert.equal(hall.floors, 1, '写明面积的功能默认单层');
});

test('未分配面积是空地，不进体块', () => {
  const result = buildAreaBudget({
    site: { width: 85.54, depth: 53.46, area: 4574.3 },
    hints: { totalGfa: 3500, maxFloors: 3, programs: [{ label: '门厅', area: 320 }] },
  });
  const spare = result.zones.find((zone) => zone.label === '未分配面积');
  assert.ok(spare, '容量富余时应有未分配面积');
  assert.notEqual(spare.kind, 'support', '未分配面积不能是可建体量');
});

