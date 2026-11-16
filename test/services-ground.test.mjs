// 地面配套：非机动车按配建换算、人防只估不画、坡道只提示、落位不占建筑基底。
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  bikeDemand, civilDefenseEstimate, bikeZone, rampNote, serviceHints,
  BIKE_RATE, BIKE_AREA_PER_SLOT, CIVIL_DEFENSE_RATIO,
} = await import('../server/src/services/services-ground.mjs');

test('非机动车：3500㎡ 按上海口径 ≈ 386 位、579–695㎡', () => {
  const demand = bikeDemand({ totalGfa: 3500 });
  assert.equal(demand.ok, true);
  assert.equal(demand.internal, Math.round(35 * BIKE_RATE.internal));  // 123
  assert.equal(demand.external, Math.round(35 * BIKE_RATE.external));  // 263
  assert.equal(demand.slots, 386);
  assert.equal(demand.area.min, Math.round(386 * BIKE_AREA_PER_SLOT.min * 10) / 10);
  assert.equal(demand.area.max, Math.round(386 * BIKE_AREA_PER_SLOT.max * 10) / 10);
  assert.match(demand.note, /DG\/TJ 08-7-2014/);
});

test('非机动车：没有总建面就明说算不出，不返回 0 位', () => {
  const demand = bikeDemand({});
  assert.equal(demand.ok, false);
  assert.match(demand.skipped, /无法按配建指标换算/);
});

test('人防：按地上 2–10% 粗估，并写明需当地核定', () => {
  const defense = civilDefenseEstimate({ aboveGroundGfa: 2550 });
  assert.equal(defense.ok, true);
  assert.equal(defense.min, Math.round(2550 * CIVIL_DEFENSE_RATIO.min * 10) / 10);
  assert.equal(defense.max, Math.round(2550 * CIVIL_DEFENSE_RATIO.max * 10) / 10);
  assert.match(defense.note, /不画进几何/);
});

test('落位：开放空间不够时按 70% 切并说明不够', () => {
  const demand = bikeDemand({ totalGfa: 3500 });
  const tight = bikeZone({ demand, openArea: 150 });
  assert.equal(tight.fits, false);
  assert.equal(tight.allocated, 105, '150 × 0.7');
  assert.match(tight.note, /放不下/);

  const roomy = bikeZone({ demand, openArea: 1000 });
  assert.equal(roomy.fits, true);
  assert.equal(roomy.allocated, demand.area.max);
  assert.match(roomy.note, /可全部落在地面开放空间/);
});

test('坡道：有地下室且有车位才提示，否则沉默', () => {
  assert.equal(rampNote({ parkingSpaces: 18, hasBasement: true }).needed, true);
  assert.match(rampNote({ parkingSpaces: 18, hasBasement: true }).note, /未建模/);
  assert.equal(rampNote({ parkingSpaces: 18, hasBasement: false }).needed, false);
  assert.equal(rampNote({ parkingSpaces: 0, hasBasement: true }).needed, false);
});

test('汇总：三条消息都在，「留给人」逐条写理由', () => {
  const hints = serviceHints({
    totalGfa: 3500, aboveGroundGfa: 2550, openArea: 150, parkingSpaces: 18, hasBasement: true,
  });
  const text = hints.messages.join('\n');
  assert.match(text, /非机动车约 386 位/);
  assert.match(text, /人防可能占用/);
  assert.match(text, /需要坡道/);
  assert.ok(hints.humanOnly.length >= 4);
  for (const item of hints.humanOnly) assert.ok(item.length > 10, '每条都要写清理由');
});
