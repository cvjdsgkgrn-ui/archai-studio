// 发行版必须堵住的两条路：DNS 重绑定与跨站写入。
// 服务只监听 127.0.0.1，但攻击页面仍然能让浏览器把请求发过来。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import os from 'node:os';
import path from 'node:path';

const dataDir = mkdtempSync(path.join(os.tmpdir(), 'archai-guard-'));
process.env.ARCHAI_DATA_DIR = dataDir;

const { startServer } = await import('../server/src/app.mjs');
const server = startServer({ port: 0, host: '127.0.0.1' });
await new Promise((resolve, reject) => {
  if (server.listening) return resolve();
  server.once('listening', resolve);
  server.once('error', reject);
  return undefined;
});
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

after(() => new Promise((resolve) => server.close(resolve)));

function call(pathname, { method = 'GET', body, headers = {} } = {}) {
  const opts = { method, headers: { ...headers } };
  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  return fetch(base + pathname, opts);
}

test('正常访问放行', async () => {
  const res = await call('/api/v1/health');
  assert.equal(res.status, 200);
});

test('localhost 这种回环名也放行', async () => {
  const res = await call('/api/v1/health', { headers: { Host: `localhost:${port}` } });
  assert.equal(res.status, 200);
});

// fetch 不允许改 Host，重绑定这条必须用原始 http 请求发。
function rawCall({ method = 'GET', host, pathname, body }) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        method,
        path: pathname,
        headers: {
          Host: host,
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode, data: text ? JSON.parse(text) : null });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('DNS 重绑定：陌生 Host 读接口被拒', async () => {
  // 攻击者的域名解析到 127.0.0.1 后，浏览器认为是同源，会原样发 Host
  const res = await rawCall({ host: 'evil.example.com', pathname: '/api/v1/health' });
  assert.equal(res.status, 403);
  assert.equal(res.data.code, 'not_local');
});

test('DNS 重绑定：陌生 Host 连写也拒', async () => {
  const res = await rawCall({ method: 'POST', host: 'evil.example.com', pathname: '/api/v1/projects', body: { name: 'rebind' } });
  assert.equal(res.status, 403);
});

test('带端口的回环 Host 照常放行', async () => {
  const res = await rawCall({ host: `127.0.0.1:${port}`, pathname: '/api/v1/health' });
  assert.equal(res.status, 200);
});

test('跨站写入：Origin 不是本机就拒', async () => {
  const res = await call('/api/v1/projects', {
    method: 'POST',
    headers: { Origin: 'https://evil.example.com' },
    body: { name: 'csrf' },
  });
  assert.equal(res.status, 403);
  const data = await res.json();
  assert.equal(data.code, 'not_local');
});

test('同源写入放行', async () => {
  const res = await call('/api/v1/projects', {
    method: 'POST',
    headers: { Origin: base },
    body: { name: 'same-origin' },
  });
  assert.equal(res.status, 200);
});

test('没有 Origin 的脚本请求放行（curl / 桌面壳）', async () => {
  const res = await call('/api/v1/projects', { method: 'POST', body: { name: 'cli' } });
  assert.equal(res.status, 200);
});

test('GET 不要求 Origin：不带 Origin 的读取照常', async () => {
  const res = await call('/api/v1/projects');
  assert.equal(res.status, 200);
});
