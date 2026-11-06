// API 集成测试：真实 HTTP 服务 + 临时数据目录，覆盖关键边界。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = mkdtempSync(path.join(os.tmpdir(), 'archai-api-'));
process.env.ARCHAI_DATA_DIR = dataDir;
delete process.env.ARCHAI_AI_KEY;

const { startServer } = await import('../server/src/app.mjs');
const server = startServer({ port: 0, host: '127.0.0.1' });
await new Promise((resolve, reject) => {
  if (server.listening) return resolve();
  server.once('listening', resolve);
  server.once('error', reject);
  return undefined;
});
const base = `http://127.0.0.1:${server.address().port}`;

async function call(pathname, { method = 'GET', body, raw = false, headers = {} } = {}) {
  const opts = { method, headers: { ...headers } };
  if (body !== undefined) {
    if (Buffer.isBuffer(body) || typeof body === 'string') {
      opts.body = body;
    } else {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
  }
  const res = await fetch(base + pathname, opts);
  if (raw) return res;
  const data = await res.json().catch(() => null);
  return { status: res.status, data, headers: res.headers };
}

test('ArchAI API 全流程', async (t) => {
  await t.test('健康检查与元数据', async () => {
    const health = await call('/api/v1/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.ai.provider, 'mock');
    const meta = await call('/api/v1/meta');
    assert.equal(meta.data.stages.length, 8);
    assert.ok(meta.data.styleDims.some((d) => d.label === '参数化表达'));
  });

  await t.test('静态首页与安全头', async () => {
    const res = await call('/', { raw: true });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-security-policy') || '', /default-src 'self'/);
    const html = await res.text();
    assert.match(html, /ArchAI Studio/);
  });

  let projectId;
  await t.test('创建与更新项目', async () => {
    const created = await call('/api/v1/projects', {
      method: 'POST',
      body: { name: '测试剧场', brief: '300 座剧场与排练厅', site: '南侧临街，基地 40×25m' },
    });
    assert.equal(created.status, 200);
    assert.equal(created.data.name, '测试剧场');
    projectId = created.data.id;

    const updated = await call(`/api/v1/projects/${projectId}`, {
      method: 'PATCH',
      body: { name: '测试剧场 2', site_data: { width: 40, depth: 25, street: 'south' } },
    });
    assert.equal(updated.data.name, '测试剧场 2');
    assert.equal(updated.data.site_data.width, 40);

    const overview = await call(`/api/v1/projects/${projectId}/overview`);
    assert.equal(overview.data.counts.cases, 0);
    assert.equal(overview.data.stages.brief, true);
  });

  let zoningId;
  await t.test('生成分区：铺满、不重叠、有 SVG', async () => {
    const res = await call(`/api/v1/projects/${projectId}/zonings`, { method: 'POST', body: {} });
    assert.equal(res.status, 200);
    const { zones, svg } = res.data;
    zoningId = res.data.id;
    assert.ok(zones.length >= 4);
    assert.ok(svg.startsWith('<svg'));
    const area = zones.reduce((s, z) => s + z.area, 0);
    assert.ok(Math.abs(area - res.data.site_area) < res.data.site_area * 0.03);
  });

  await t.test('分区可编辑，版本号递增', async () => {
    const before = await call(`/api/v1/zonings/${zoningId}`);
    const zones = before.data.zones.map((z, i) => (i === 0 ? { ...z, label: '主入口广场', w: z.w - 2 } : z));
    const res = await call(`/api/v1/zonings/${zoningId}`, { method: 'PATCH', body: { zones } });
    assert.equal(res.status, 200);
    assert.equal(res.data.revision, before.data.revision + 1);
    assert.equal(res.data.zones[0].label, '主入口广场');
  });

  await t.test('改基地尺寸会落库，面积与图纸都按新基地重算', async () => {
    const created = await call(`/api/v1/projects/${projectId}/zonings`, { method: 'POST', body: {} });
    const { id } = created.data;
    // 客户端会把旧面积一起带回来，服务端不应采信它
    const zones = created.data.zones.map((z) => ({ ...z, area: 999 }));
    const res = await call(`/api/v1/zonings/${id}`, {
      method: 'PATCH',
      body: { zones, site_w: 100, site_d: 80, site_area: 8000 },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.site_w, 100);
    assert.equal(res.data.site_d, 80);
    assert.equal(res.data.site_area, 8000);
    assert.notEqual(res.data.svg, created.data.svg, 'SVG 没有按新基地重画');

    const reread = await call(`/api/v1/zonings/${id}`);
    assert.equal(reread.data.site_w, 100, '基地宽度没有落库');
    assert.equal(reread.data.site_d, 80, '基地进深没有落库');
    assert.equal(reread.data.site_area, 8000, '基地面积没有落库');
    const sum = reread.data.zones.reduce((s, z) => s + z.area, 0);
    assert.ok(Math.abs(sum - 8000) < 8000 * 0.03, `分区面积合计 ${sum} 与新基地不符`);
    assert.ok(reread.data.zones.every((z) => z.area !== 999), '客户端带来的旧面积被写库了');

    // 只改宽高、不填面积：面积要按新尺寸重算，不能沿用上一个基地的面积
    const resized = await call(`/api/v1/zonings/${id}`, {
      method: 'PATCH',
      body: { zones: reread.data.zones, site_w: 60, site_d: 50 },
    });
    assert.equal(resized.status, 200);
    assert.equal(resized.data.site_area, 3000, '改尺寸后面积没有跟着重算');
    assert.equal(resized.data.zones.reduce((s, z) => s + z.area, 0).toFixed(0), '3000');
  });

  await t.test('保存分区：缺层数回到 1，重复 id 拆开，weight 不丢', async () => {
    const created = await call(`/api/v1/projects/${projectId}/zonings`, { method: 'POST', body: {} });
    const zones = [
      { id: 'dup', label: '甲', kind: 'volume', x: 0, y: 0, w: 50, h: 50, weight: 26 },
      { id: 'dup', label: '乙', kind: 'volume', x: 50, y: 0, w: 50, h: 50 },
      { label: '丙', kind: 'plaza', x: 0, y: 50, w: 50, h: 50 },
    ];
    const res = await call(`/api/v1/zonings/${created.data.id}`, { method: 'PATCH', body: { zones } });
    assert.equal(res.status, 200);
    const saved = res.data.zones;
    assert.equal(saved[0].id, 'dup');
    assert.notEqual(saved[1].id, 'dup', '重复 id 没有拆开');
    assert.equal(saved[0].floors, 1, '缺省层数被存成了 0');
    assert.equal(saved[2].floors, 1);
    assert.equal(saved[0].weight, 26, 'weight 在保存时丢失');
  });

  await t.test('保存分区：越界的位置被尺寸夹回红线内', async () => {
    const created = await call(`/api/v1/projects/${projectId}/zonings`, { method: 'POST', body: {} });
    const res = await call(`/api/v1/zonings/${created.data.id}`, {
      method: 'PATCH',
      body: { zones: [{ id: 'oob', label: '越界分区', kind: 'volume', x: 95, y: 92, w: 40, h: 30, floors: 2 }] },
    });
    assert.equal(res.status, 200);
    const z = res.data.zones[0];
    assert.ok(z.x + z.w <= 100.01, `x=${z.x} + w=${z.w} 画到红线外了`);
    assert.ok(z.y + z.h <= 100.01, `y=${z.y} + h=${z.h} 画到红线外了`);
    assert.equal(z.x, 60, '越界的 x 没有按宽度夹回');
    assert.equal(z.y, 70, '越界的 y 没有按进深夹回');
  });

  await t.test('非矩形基地：只改分区不会把面积拉回宽×进深', async () => {
    const created = await call(`/api/v1/projects/${projectId}/zonings`, { method: 'POST', body: {} });
    const { id } = created.data;
    const first = await call(`/api/v1/zonings/${id}`, {
      method: 'PATCH',
      body: { zones: created.data.zones, site_w: 100, site_d: 50, site_area: 6000 },
    });
    assert.equal(first.data.site_area, 6000);
    // 客户端每次保存都会把当前宽高一起带上：尺寸没变就该沿用 6000，而不是重算成 5000
    const again = await call(`/api/v1/zonings/${id}`, {
      method: 'PATCH',
      body: { zones: first.data.zones, site_w: 100, site_d: 50 },
    });
    assert.equal(again.data.site_area, 6000, '尺寸没变却把面积改成了宽×进深');
    // 真的改了尺寸才重算
    const resized = await call(`/api/v1/zonings/${id}`, {
      method: 'PATCH',
      body: { zones: again.data.zones, site_w: 80, site_d: 50 },
    });
    assert.equal(resized.data.site_area, 4000, '改了宽度面积没有跟着重算');
  });

  await t.test('复制分区：复制的是当前内容，不是重新生成', async () => {
    const created = await call(`/api/v1/projects/${projectId}/zonings`, { method: 'POST', body: {} });
    const { id } = created.data;
    // 先改成一个明显区别于规则生成的结果
    const edited = (await call(`/api/v1/zonings/${id}`, {
      method: 'PATCH',
      body: {
        zones: [
          { id: 'keep', label: '我改过的厅', kind: 'volume', x: 0, y: 0, w: 70, h: 60, floors: 3, weight: 40 },
          { id: 'keep2', label: '我改过的院', kind: 'landscape', x: 70, y: 0, w: 30, h: 60 },
        ],
        site_w: 90,
        site_d: 70,
      },
    })).data;

    const dup = await call(`/api/v1/zonings/${id}/duplicate`, { method: 'POST' });
    assert.equal(dup.status, 200);
    assert.notEqual(dup.data.id, id);
    assert.equal(dup.data.revision, 1, '副本的版本号应为 1');
    assert.match(dup.data.name, /副本$/);
    assert.equal(dup.data.site_w, 90, '副本没有带上基地宽度');
    assert.equal(dup.data.site_d, 70, '副本没有带上基地进深');
    assert.deepEqual(
      dup.data.zones.map((z) => [z.id, z.label, z.kind, z.w, z.h, z.floors]),
      edited.zones.map((z) => [z.id, z.label, z.kind, z.w, z.h, z.floors]),
      '副本的分区与源分区不一致（被重新生成了）',
    );

    // 副本要独立：改副本不能影响源
    await call(`/api/v1/zonings/${dup.data.id}`, {
      method: 'PATCH',
      body: { zones: dup.data.zones.map((z, i) => (i === 0 ? { ...z, label: '只改副本' } : z)) },
    });
    const src = await call(`/api/v1/zonings/${id}`);
    assert.equal(src.data.zones[0].label, '我改过的厅', '改副本影响了源分区');
  });

  let massingId;
  await t.test('体块生成：位置来自分区，OBJ 不叠在原点', async () => {
    const res = await call(`/api/v1/projects/${projectId}/massings`, {
      method: 'POST',
      body: { zoning_id: zoningId },
    });
    assert.equal(res.status, 200);
    massingId = res.data.id;
    assert.ok(res.data.blocks.length > 0);

    const objRes = await call(`/api/v1/massings/${massingId}/obj`, { raw: true });
    assert.equal(objRes.status, 200);
    const obj = await objRes.text();
    const xs = obj.split('\n').filter((l) => l.startsWith('v ')).map((l) => Number(l.split(/\s+/)[1]));
    const zs = obj.split('\n').filter((l) => l.startsWith('v ')).map((l) => Number(l.split(/\s+/)[3]));
    assert.ok(new Set(xs).size > 2, 'x 坐标没有变化，说明体块叠在一起');
    assert.ok(new Set(zs).size > 2, 'z 坐标没有变化');
    assert.match(obj, /f \d+ \d+ \d+ \d+/);
  });

  await t.test('体块修改后重算规则', async () => {
    const current = await call(`/api/v1/massings/${massingId}`);
    const blocks = current.data.blocks.map((b, i) => (i === 0 ? { ...b, layers: 9, floorH: 4 } : b));
    const res = await call(`/api/v1/massings/${massingId}`, { method: 'PATCH', body: { blocks } });
    assert.equal(res.status, 200);
    const first = res.data.blocks[0];
    assert.equal(first.layers, 9);
    assert.equal(first.mH, 36);
    assert.ok(res.data.rules.summary.gfa > 0);
  });

  await t.test('删掉分区后，由它生成的体块仍可编辑与导出', async () => {
    const z = await call(`/api/v1/projects/${projectId}/zonings`, { method: 'POST', body: {} });
    const m = await call(`/api/v1/projects/${projectId}/massings`, {
      method: 'POST',
      body: { zoning_id: z.data.id },
    });
    assert.equal(m.status, 200);
    const mid = m.data.id;

    const del = await call(`/api/v1/zonings/${z.data.id}`, { method: 'DELETE' });
    assert.equal(del.status, 200);

    const after = await call(`/api/v1/massings/${mid}`);
    assert.equal(after.status, 200, '分区删了，体块就读不到了');
    assert.ok(after.data.blocks.length > 0);

    const renamed = await call(`/api/v1/massings/${mid}`, { method: 'PATCH', body: { name: '孤儿体块' } });
    assert.equal(renamed.status, 200, '分区删了，体块就改不动了');
    assert.equal(renamed.data.name, '孤儿体块');

    const obj = await call(`/api/v1/massings/${mid}/obj`, { raw: true });
    assert.equal(obj.status, 200, '分区删了，体块就导不出了');

    // 基地尺寸要知道从哪儿来：分区没了就取生成时存进 rules.site 的那一份，
    // 不能退回 80×60，否则红线、轴测底图和容积率全按假基地算
    const rulesRes = await call(`/api/v1/massings/${mid}/rules`, { raw: true });
    const rules = JSON.parse(await rulesRes.text());
    assert.equal(rules.site.width, z.data.site_w, '导出规则用了默认基地宽度');
    assert.equal(rules.site.depth, z.data.site_d, '导出规则用了默认基地进深');
    const verts = (await obj.text()).split('\n')
      .filter((line) => line.startsWith('v '))
      .slice(0, 4)
      .map((line) => line.split(/\s+/).slice(1).map(Number));
    assert.deepEqual(verts, [
      [0, 0, 0],
      [z.data.site_w, 0, 0],
      [z.data.site_w, 0, z.data.site_d],
      [0, 0, z.data.site_d],
    ], 'OBJ 的基地边界不是这个分区的尺寸');
  });

  await t.test('不能用别的项目的分区生成体块', async () => {
    const other = await call('/api/v1/projects', {
      method: 'POST',
      body: { name: '另一个项目', brief: '小展厅', site: '基地 30×20m' },
    });
    assert.equal(other.status, 200);
    const z = await call(`/api/v1/projects/${other.data.id}/zonings`, { method: 'POST', body: {} });
    assert.equal(z.status, 200);
    const res = await call(`/api/v1/projects/${projectId}/massings`, {
      method: 'POST',
      body: { zoning_id: z.data.id },
    });
    assert.equal(res.status, 400, '跨项目的分区没有被拒绝');
    assert.match(res.data.message || res.data.error || '', /别的项目/);
  });

  await t.test('密钥：只写不读，*** 不会覆盖已保存的 Key', async () => {
    const saved = await call('/api/v1/settings', {
      method: 'PUT',
      body: { ai: { provider: 'openai', baseUrl: 'https://example.com/v1', model: 'test', apiKey: 'sk-unit-test' } },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.ai.hasKey, true);
    assert.ok(!JSON.stringify(saved.data).includes('sk-unit-test'));
    // 不只是「值被掩盖」：这个字段本身就不该出现在响应里
    assert.ok(!Object.hasOwn(saved.data.ai, 'apiKey'), '响应里不应有 apiKey 字段');

    const reloaded = await call('/api/v1/settings');
    assert.ok(!Object.hasOwn(reloaded.data.ai, 'apiKey'), 'GET 也不应返回 apiKey 字段');

    const masked = await call('/api/v1/settings', { method: 'PUT', body: { ai: { apiKey: '***' } } });
    assert.equal(masked.data.ai.hasKey, true);
    assert.ok(readFileSync(path.join(dataDir, 'secrets.json'), 'utf8').includes('sk-unit-test'));

    const cleared = await call('/api/v1/settings', { method: 'PUT', body: { ai: { apiKey: null, provider: 'mock' } } });
    assert.equal(cleared.data.ai.hasKey, false);
  });

  await t.test('请求体超过上限返回 413', async () => {
    const huge = JSON.stringify({ name: 'x', brief: 'a'.repeat(3 * 1024 * 1024) });
    const res = await call('/api/v1/projects', {
      method: 'POST',
      body: huge,
      headers: { 'Content-Type': 'application/json' },
    });
    assert.equal(res.status, 413);
    assert.match(res.data.error, /上限/);
  });

  await t.test('抓取接口拦截本机地址', async () => {
    const res = await call(`/api/v1/projects/${projectId}/cases/fetch`, {
      method: 'POST',
      body: { url: 'http://127.0.0.1:4310/api/v1/health' },
    });
    assert.equal(res.status, 400);
    assert.match(res.data.error, /内网|本机/);
  });

  await t.test('附件上传与下载', async () => {
    const upload = await call(`/api/v1/projects/${projectId}/attachments?name=note.txt`, {
      method: 'POST',
      body: Buffer.from('任务书要点\n', 'utf8'),
      headers: { 'Content-Type': 'text/plain' },
    });
    assert.equal(upload.status, 200);
    assert.equal(upload.data.kind, 'text');
    assert.ok(!('file' in upload.data), '不应暴露服务器文件路径');

    const file = await call(`/api/v1/attachments/${upload.data.id}/file`, { raw: true });
    assert.equal(file.status, 200);
    assert.equal(await file.text(), '任务书要点\n');

    const text = await call(`/api/v1/attachments/${upload.data.id}/text`, { raw: true });
    assert.equal(text.status, 200);
    assert.equal(await text.text(), '任务书要点\n');
  });

  await t.test('二进制附件不能当文本读', async () => {
    const up = await call(`/api/v1/projects/${projectId}/attachments?name=data.bin`, {
      method: 'POST',
      body: Buffer.from([0, 1, 2, 3, 255, 254]),
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    assert.equal(up.status, 200);
    const res = await call(`/api/v1/attachments/${up.data.id}/text`);
    assert.equal(res.status, 400, '二进制附件被当成文本读出来了');
    assert.match(res.data.error, /文本类/);
  });

  await t.test('伪装成二进制流的 SVG 附件也会被拒', async () => {
    // 只查 Content-Type 能被绕过：下载接口是按文件名后缀推 MIME 的，
    // 所以 .svg 必须在入库时就被挡掉。
    const res = await call(`/api/v1/projects/${projectId}/attachments?name=evil.svg`, {
      method: 'POST',
      body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', 'utf8'),
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    assert.equal(res.status, 400);
    assert.match(res.data.error, /SVG/);
  });

  await t.test('备忘录可记录并支持离线提问', async () => {
    const note = await call(`/api/v1/projects/${projectId}/memoranda`, { method: 'POST', body: { content: '入口要不要下沉？' } });
    assert.equal(note.status, 200);
    const ask = await call(`/api/v1/projects/${projectId}/memoranda/ask`, { method: 'POST', body: { content: '怎么判断？' } });
    assert.equal(ask.status, 200);
    assert.equal(ask.data.offline, true);
    assert.ok(ask.data.answer.content.length > 0);
  });

  await t.test('思维链记录与导出', async () => {
    const chain = await call(`/api/v1/projects/${projectId}/chain`);
    assert.ok(chain.data.entries.length >= 2);
    const md = await call(`/api/v1/projects/${projectId}/chain/export`, { raw: true });
    assert.equal(md.status, 200);
    assert.match(md.headers.get('content-type') || '', /markdown/);
    assert.match(await md.text(), /设计思维链/);
  });

  await t.test('新增案例：返回时分类已经落库，改链接会同步来源域名', async () => {
    const res = await call(`/api/v1/projects/${projectId}/cases`, {
      method: 'POST',
      body: { title: '某美术馆', content: '单一体块，中庭串联公共空间' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.category_shape, '大体块', '分类没有在返回前完成');
    assert.equal(res.data.category_function, '公共空间串联');

    const patched = await call(`/api/v1/cases/${res.data.id}`, {
      method: 'PATCH',
      body: { url: 'https://www.archdaily.com/123' },
    });
    assert.equal(patched.data.url, 'https://www.archdaily.com/123');
    assert.equal(patched.data.source, 'www.archdaily.com', '换了链接，来源域名还是旧的');
  });

  await t.test('脏入参返回 400，而不是 500', async () => {
    // 数组里混进 null：归一化时会读 z.label，直接 TypeError → 500
    const zonesNull = await call(`/api/v1/zonings/${zoningId}`, { method: 'PATCH', body: { zones: [null] } });
    assert.equal(zonesNull.status, 400);
    const zonesStr = await call(`/api/v1/zonings/${zoningId}`, { method: 'PATCH', body: { zones: 'nope' } });
    assert.equal(zonesStr.status, 400);

    const blocksNull = await call(`/api/v1/massings/${massingId}`, { method: 'PATCH', body: { blocks: [null] } });
    assert.equal(blocksNull.status, 400);
    const blocksEmpty = await call(`/api/v1/massings/${massingId}`, { method: 'PATCH', body: { blocks: [] } });
    assert.equal(blocksEmpty.status, 400, '清空所有体块会导出一个空模型');
    // 拒绝之后原数据必须还在
    const still = await call(`/api/v1/massings/${massingId}`);
    assert.ok(still.data.blocks.length > 0);
  });

  await t.test('文件名带裸百分号也能传上去', async () => {
    // decodeURIComponent('100%') 会抛 URIError，旧实现整个上传变成 500
    const res = await call(`/api/v1/projects/${projectId}/attachments`, {
      method: 'POST',
      body: Buffer.from('x', 'utf8'),
      headers: { 'Content-Type': 'text/plain', 'x-file-name': '100%' },
    });
    assert.equal(res.status, 200);
    assert.ok(res.data.name.startsWith('100'), `文件名被吃掉了：${res.data.name}`);
  });

  await t.test('文本字段传对象返回 400', async () => {
    const project = await call(`/api/v1/projects/${projectId}`, { method: 'PATCH', body: { name: { a: 1 } } });
    assert.equal(project.status, 400);
    const cas = await call(`/api/v1/projects/${projectId}/cases`, { method: 'POST', body: { title: { x: 1 } } });
    assert.equal(cas.status, 400);
    const memo = await call(`/api/v1/projects/${projectId}/memoranda`, { method: 'POST', body: { content: { a: 1 } } });
    assert.equal(memo.status, 400);
    // 基地数据被静默换成 {} 的话，分区页会退回 80×60，用户看不出数据丢了
    const siteData = await call(`/api/v1/projects/${projectId}`, { method: 'PATCH', body: { site_data: 'oops' } });
    assert.equal(siteData.status, 400);
  });

  await t.test('设置里的字符串字段不会被写成数组', async () => {
    await call('/api/v1/settings', { method: 'PUT', body: { ai: { model: [], baseUrl: {}, provider: 'mock' } } });
    const after = await call('/api/v1/settings');
    assert.equal(typeof after.data.ai.model, 'string', 'model 被写成了数组，请求体里会一直是非法值');
    assert.equal(typeof after.data.ai.baseUrl, 'string');
  });

  await t.test('素材类型非法与删除不存在的风格', async () => {
    const asset = await call(`/api/v1/projects/${projectId}/assets`, { method: 'POST', body: { name: '素材', kind: 'bogus' } });
    assert.equal(asset.status, 400);
    const del = await call('/api/v1/styles/999999', { method: 'DELETE' });
    assert.equal(del.status, 404);
  });

  await t.test('删除项目级联清理', async () => {
    const res = await call(`/api/v1/projects/${projectId}`, { method: 'DELETE' });
    assert.equal(res.status, 200);
    const gone = await call(`/api/v1/projects/${projectId}`);
    assert.equal(gone.status, 404);
  });

  await t.test('未知接口返回 404 JSON', async () => {
    const res = await call('/api/v1/not-exist');
    assert.equal(res.status, 404);
    assert.ok(res.data.error);
  });
});

after(() => new Promise((resolve) => server.close(resolve)));
