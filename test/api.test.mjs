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
