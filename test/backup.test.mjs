// 整库备份：桌面版的数据目录用户找不到，导出必须真的能恢复。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dataDir = mkdtempSync(path.join(os.tmpdir(), 'archai-backup-test-'));
process.env.ARCHAI_DATA_DIR = dataDir;

const { startServer } = await import('../server/src/app.mjs');
const server = startServer({ port: 0, host: '127.0.0.1' });
await new Promise((resolve, reject) => {
  if (server.listening) return resolve();
  server.once('listening', resolve);
  server.once('error', reject);
  return undefined;
});
const base = `http://127.0.0.1:${server.address().port}`;

after(() => new Promise((resolve) => server.close(resolve)));

async function post(pathname, body) {
  const res = await fetch(base + pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

test('备份是一个可解压的 zip，含数据库与恢复说明', async (t) => {
  await post('/api/v1/projects', { name: '备份用例' });
  // 附件目录可能还不存在，手动放一个进去验证会被打进去
  mkdirSync(path.join(dataDir, 'uploads'), { recursive: true });
  writeFileSync(path.join(dataDir, 'uploads', 'note.txt'), 'hello-attachment');

  const res = await fetch(base + '/api/v1/backup');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /application\/zip/);
  assert.match(res.headers.get('content-disposition') || '', /archai-backup-/);

  const buf = Buffer.from(await res.arrayBuffer());
  // zip 魔数 PK\x03\x04
  assert.equal(buf.subarray(0, 4).toString('latin1'), 'PK\u0003\u0004', '应是 zip');
  // store 模式：文件名与内容都在明文里
  const text = buf.toString('utf8');
  assert.ok(text.includes('archai.sqlite'), '应含数据库');
  assert.ok(text.includes('README.txt'), '应含恢复说明');
  assert.ok(text.includes('uploads/note.txt'), '应含附件');
  assert.ok(text.includes('hello-attachment'), '附件内容应原样');

  const readme = text.slice(text.indexOf('README.txt'), text.indexOf('README.txt') + 1200);
  assert.match(readme, /怎么恢复/, '说明里要有恢复步骤');
  assert.match(readme, /SHA-256/, '说明里要有校验值');
});

test('备份不含 API Key', async () => {
  writeFileSync(path.join(dataDir, 'secrets.json'), JSON.stringify({ openaiApiKey: 'sk-should-not-leak' }));
  const res = await fetch(base + '/api/v1/backup');
  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.toString('utf8');
  assert.ok(!text.includes('sk-should-not-leak'), '密钥不该进备份');
  assert.match(text, /没有放进备份/, '应说明密钥没进备份');
});
