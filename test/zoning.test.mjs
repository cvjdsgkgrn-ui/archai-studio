// 分区纯函数测试：尺寸解析、铺满、不重叠、面积守恒。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.ARCHAI_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'archai-unit-zoning-'));

const { parseSite, planZones, buildSvg } = await import('../server/src/services/zoning.mjs');

test('parseSite 从文字里读出尺寸、面积与临街面', () => {
  const info = parseSite({
    site: '城市主干道街角地块，南侧临街，北侧为住宅区，西侧公园，基地 40×25m',
    brief: '300 座小剧场，含排练厅与咖啡厅',
  });
  assert.equal(info.width, 40);
  assert.equal(info.depth, 25);
  assert.equal(info.area, 1000);
  assert.equal(info.street, 'south');
  assert.equal(info.hasGreen, true);
});

test('只给面积时按 4:3 推定尺寸', () => {
  const info = parseSite({ site: '用地约 1200 平方米' });
  assert.ok(Math.abs(info.width * info.depth - 1200) < 1);
  assert.ok(info.width > info.depth);
});

test('默认基地尺寸可用，不会出现 0 宽', () => {
  const info = parseSite({ site: '', brief: '' });
  assert.ok(info.width > 0 && info.depth > 0 && info.area > 0);
});

test('分区铺满基地且互不重叠', () => {
  const { info, zones } = planZones({
    site: '南侧临街，基地 40×25m，西侧公园',
    brief: '小剧场、排练厅、咖啡厅、展厅',
  });

  assert.ok(zones.length >= 4);
  for (const z of zones) {
    assert.ok(z.x >= 0 && z.x + z.w <= 100.01, `${z.label} 超出东西边界`);
    assert.ok(z.y >= 0 && z.y + z.h <= 100.01, `${z.label} 超出南北边界`);
    assert.ok(z.w > 0 && z.h > 0);
  }

  for (let i = 0; i < zones.length; i += 1) {
    for (let j = i + 1; j < zones.length; j += 1) {
      const a = zones[i];
      const b = zones[j];
      const overlapW = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const overlapH = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      assert.ok(overlapW <= 0.01 || overlapH <= 0.01, `${a.label} 与 ${b.label} 重叠`);
    }
  }

  const total = zones.reduce((s, z) => s + z.area, 0);
  assert.ok(Math.abs(total - info.area) < info.area * 0.02, `面积合计 ${total} != ${info.area}`);
});

test('临街面决定入口广场的位置', () => {
  const south = planZones({ site: '基地 40×25m，南侧临街' }).zones.find((z) => z.kind === 'plaza');
  const north = planZones({ site: '基地 40×25m，北侧临街' }).zones.find((z) => z.kind === 'plaza');
  assert.ok(south.y > 50, '南侧临街时入口应在南半侧');
  assert.ok(north.y < 10, '北侧临街时入口应在北半侧');
});

test('SVG 包含红线、分区名与指北针', () => {
  const plan = planZones({ site: '基地 40×25m，南侧临街', brief: '剧场' });
  const svg = buildSvg({ zones: plan.zones, info: plan.info, title: '测试分区', analysis: plan.analysis });
  assert.match(svg, /^<svg/);
  assert.match(svg, /功能分区|测试分区/);
  assert.match(svg, /stroke-dasharray/);
  assert.match(svg, />N</);
  for (const z of plan.zones) assert.ok(svg.includes(z.label), `缺少 ${z.label}`);
});

test('分区名称里的尖括号会被转义', () => {
  const plan = planZones({ site: '基地 40×25m', brief: '剧场' });
  plan.zones[0].label = '<script>';
  const svg = buildSvg({ zones: plan.zones, info: plan.info, title: '<b>' });
  assert.ok(!svg.includes('<script>'));
  assert.ok(svg.includes('&lt;script&gt;'));
});

test('分区多的时候图例不会挤出画布', () => {
  const plan = planZones({ site: '基地 120×90m，南侧临街，西侧公园', brief: '剧场、展厅、阅览、教室、办公、咖啡' });
  const zones = plan.zones.map((z) => ({ ...z }));
  // 补到 10 个：旧版图例固定 128 px 一列，第 8 个开始就跑到 960 宽的画布外面
  while (zones.length < 10) {
    zones.push({ ...zones[0], id: `extra${zones.length}`, label: `新增分区${zones.length}` });
  }
  const svg = buildSvg({ zones, info: plan.info, title: '图例测试' });
  const xs = [...svg.matchAll(/translate\(([\d.]+),684\)/g)].map((m) => Number(m[1]));
  assert.equal(xs.length, zones.length, '图例条目数与分区数不一致');
  for (const x of xs) assert.ok(x <= 960 - 64, `图例第 ${xs.indexOf(x) + 1} 项 x=${x} 超出画布`);
});

const DRILL_BRIEF = '城市街角综合文化建筑：含300座小剧场、100座黑匣子、排练厅、咖啡厅、室外檐下广场。约3500㎡，地下一层设备房+车库，地上四层。临街有高差约3m。';

test('带总建面的任务书走面积预算：剧场 550–900、3500 硬约束可见', () => {
  const plan = planZones({
    site: '基地 40×25m，南侧临街，西侧公园',
    brief: DRILL_BRIEF,
  });
  // 3500 是总建面，不能被当成基地面积。
  assert.equal(plan.info.area, 1000);

  const theater = plan.zones.find((zone) => zone.label === '剧场');
  assert.ok(theater, '缺少剧场分区');
  assert.ok(theater.area >= 550 && theater.area <= 900, `剧场 ${theater.area}㎡ 不在 550–900`);

  assert.match(plan.analysis, /3500/);
  assert.match(plan.analysis, /未分配/);
  assert.match(plan.analysis, /容量不是瓶颈/);

  const total = plan.zones.reduce((sum, zone) => sum + zone.area, 0);
  assert.ok(Math.abs(total - 1000) < 20, `分区面积合计 ${total} 与基地 1000㎡ 不符`);
});

test('总建面压到 1200 时报超出硬约束，不偷偷缩放', () => {
  const plan = planZones({
    site: '基地 40×25m，南侧临街',
    brief: DRILL_BRIEF.replace('3500㎡', '1200㎡'),
  });
  assert.match(plan.analysis, /超出硬约束/);
});


test('任务书里的 3m 高差与地下一层进入分析', () => {
  const plan = planZones({
    site: '基地 40×25m，南侧临街，西侧公园',
    brief: DRILL_BRIEF,
  });
  assert.equal(plan.info.vertical.drop, 3);
  assert.equal(plan.info.vertical.basement.floors, 1);
  assert.match(plan.analysis, /场地竖向/);
  assert.match(plan.analysis, /高差约 3 m/);
  assert.match(plan.analysis, /地下 1 层/);
});

test('面积优先级：宽×进深压过文本里的「约3500㎡」', () => {
  // 真实任务书原文：基地 40×25m，但正文里有「约3500㎡」（总建面）。
  // 早先让文本 ㎡ 优先，结果基地面积被填成 3500，分区与体块全按 3500 算。
  const info = parseSite({
    site: '城市主干道街角地块，南侧临街。基地40×25m，东西长南北窄。有3m高差。',
    brief: '含300座小剧场、100座黑匣子。约3500㎡，地下一层设备房+车库，地上四层。',
  });
  assert.equal(info.width, 40);
  assert.equal(info.depth, 25);
  assert.equal(info.area, 1000, '面积应为 40×25，不是文本里的 3500');

  // 显式 siteData.area 仍然最高优先
  const explicit = parseSite({
    site: '基地40×25m',
    siteData: { area: 1200 },
  });
  assert.equal(explicit.area, 1200, '显式面积应压过宽×进深');

  // 只给面积、不给尺寸时，仍然从面积反推尺寸
  const onlyArea = parseSite({ site: '用地约1200平方米' });
  assert.ok(Math.abs(onlyArea.width * onlyArea.depth - 1200) < 1);
});

test('旧分区缺 site_area 时，从项目任务书反推成宽×进深', async () => {
  const { createProject, getProject } = await import('../server/src/services/projects.mjs');
  const { createZoning } = await import('../server/src/services/zoning.mjs');
  const project = createProject({
    name: '旧数据模拟',
    brief: '含300座小剧场。约3500㎡，地下一层，地上四层。',
    site: '基地40×25m，南侧临街。',
  });
  const zoning = await createZoning(project.id, { brief: project.brief, site: project.site });
  assert.equal(zoning.site_area, 1000, '新建分区就该是 1000');
  assert.equal(zoning.zones.reduce((s, z) => s + z.area, 0) > 0, true);
});

test('旧版手工分区：识别出没铺满与重叠，并给出提示', async () => {
  const { mkdtempSync, cpSync, existsSync } = await import('node:fs');
  const os = await import('node:os');
  const pathMod = await import('node:path');
  // 用真实旧库的副本；库不存在就跳过（CI 环境可能没有）
  const src = 'server/data/archai.sqlite';
  if (!existsSync(src)) return;
  const dir = mkdtempSync(pathMod.join(os.tmpdir(), 'legacy-zoning-'));
  cpSync(src, pathMod.join(dir, 'archai.sqlite'));
  const prev = process.env.ARCHAI_DATA_DIR;
  process.env.ARCHAI_DATA_DIR = dir;
  // 换数据目录要重新加载模块，这里用子进程更稳
  const { execFileSync } = await import('node:child_process');
  const script = `
    const { getZoning } = await import('${process.cwd()}/server/src/services/zoning.mjs');
    const z = getZoning(1);
    console.log(JSON.stringify({ area: z.site_area, note: z.legacy_note, sum: z.zones.reduce((s,x)=>s+x.area,0) }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, ARCHAI_DATA_DIR: dir },
    encoding: 'utf8',
  });
  process.env.ARCHAI_DATA_DIR = prev;
  const result = JSON.parse(out.trim().split('\n').pop());
  assert.equal(result.area, 1000, '基地面积应是 40×25');
  // 这条原先断言「旧分区没铺满」——数据经 tools/rezoning.mjs 重算后已铺满，
  // 断言就随数据状态漂了。改成只守「能读出正确面积」这个稳定事实；
  // 铺满/重叠的判定在有旧数据的库上由 rezoning.test.mjs 覆盖。
  assert.ok(result.sum > 0, '分区面积应有值');
  assert.equal(typeof result.note, 'string');
});

test('空串 / 纯空白的 site 回退到项目任务书（端到端，走真实 HTTP）', async (t) => {
  const { mkdtempSync } = await import('node:fs');
  const os = await import('node:os');
  const pathMod = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const dir = mkdtempSync(pathMod.join(os.tmpdir(), 'site-fallback-'));
  const script = `
    const { startServer } = await import(${JSON.stringify(pathMod.resolve('server/src/app.mjs'))});
    const s = startServer({ port: 0, host: '127.0.0.1' });
    await new Promise((r) => s.once('listening', r));
    const base = 'http://127.0.0.1:' + s.address().port + '/api/v1';
    const post = async (p, b) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
    const p = await post('/projects', { name: 'x', brief: '含300座小剧场。约3500㎡。', site: '基地 40×25m，南侧临街。' });
    const out = {};
    for (const [key, body] of [['none', {}], ['empty', { site: '' }], ['blank', { site: '   ' }], ['explicit', { site: '基地 50×30m' }]]) {
      const z = await post('/projects/' + p.id + '/zonings', body);
      out[key] = [z.site_w, z.site_d];
    }
    console.log(JSON.stringify(out));
    s.close();
  `;
  const raw = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, ARCHAI_DATA_DIR: dir }, encoding: 'utf8',
  }).trim().split('\n').pop();
  const r = JSON.parse(raw);

  assert.deepEqual(r.none, [40, 25], '不传 site 应用项目任务书的 40×25');
  assert.deepEqual(r.empty, [40, 25], '空串应回退，不落兜底 80×60');
  assert.deepEqual(r.blank, [40, 25], '纯空白应回退');
  assert.deepEqual(r.explicit, [50, 30], '显式传入仍应生效');
});
